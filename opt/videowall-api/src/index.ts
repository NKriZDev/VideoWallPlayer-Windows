import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import jwt from "jsonwebtoken";
import { nanoid } from "nanoid";
import Busboy from "busboy";
import type { FileInfo } from "busboy";
import mime from "mime-types";
import { prisma } from "./db.js";
import { config } from "./config.js";
import { findUser, findUserByTenant, isAdminUser, loadUsers, saveUsers } from "./users.js";
import { ensureStorageDirs, getPreviewPath, getThumbPath, getVideoPath } from "./storage.js";
import { generateThumbnail, generateWebPreviewDetailed, probeDurationSeconds } from "./utils/ffmpeg.js";
import { sha256String } from "./utils/hash.js";
import { requireAdmin, requireAuth, requireDeviceAuth, signToken, signVideoAccessToken, verifyVideoAccessToken, type AuthedRequest, type DeviceAuthedRequest } from "./auth.js";
import { ensureTenant, ensureTenantSettings } from "./tenant.js";
import { getActiveRule, validateSchedules, type DeviceConfig } from "./utils/schedule.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet());
const corsOrigin = (config.corsOrigin || "*").trim();
const allowedOrigins = corsOrigin === "*" ? true : corsOrigin.split(",").map((value) => value.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: false }));
app.use(morgan("combined"));
app.use(express.json({ limit: "2mb" }));

const authLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 30 });
const uploadLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: 60 });

const allowedExtensions = new Set([".mp4", ".mkv", ".mov", ".avi", ".wmv", ".webm"]);
const previewInflight = new Map<string, Promise<boolean>>();

type DeviceRow = {
  id: string;
  name: string;
  createdAt: Date;
  lastSeen: Date | null;
  lastSyncAt: Date | null;
  appVersion: string | null;
  hostname: string | null;
  diskFreeBytes: bigint | null;
  currentActiveRule: string | null;
};

type VideoRow = {
  id: string;
  tenantId: string;
  filename: string;
  ext: string;
  sizeBytes: bigint;
  sha256: string;
  durationSec: number | null;
  createdAt: Date;
};

type DeviceVideoAssignmentRow = {
  deviceId: string;
  videoId: string;
};

function buildInlineContentDisposition(filename: string): string {
  const raw = (filename ?? "").toString();
  const withoutControls = raw.replace(/[\u0000-\u001F\u007F]/g, "");
  const withoutQuotes = withoutControls.replace(/[\\"]/g, "");
  const trimmed = withoutQuotes.trim() || "download";

  const asciiFallbackBase = trimmed
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .trim()
    .replace(/\s+/g, " ");
  const asciiFallback = (asciiFallbackBase || "download").slice(0, 150);

  const encoded = encodeURIComponent(trimmed);
  return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

function normalizeUploadFilename(value: string): string {
  const raw = (value ?? "").trim();

  let decoded = raw;
  try {
    const candidate = Buffer.from(raw, "latin1").toString("utf8");
    const looksMojibake = /[ÃÂØÙ]/.test(raw);
    if (looksMojibake && candidate && !candidate.includes("\uFFFD")) {
      decoded = candidate;
    }
  } catch {
    // ignore
  }

  const trimmed = decoded.trim();
  const normalized = trimmed ? trimmed.normalize("NFC") : "upload";
  const cleaned = normalized.replace(/[\u0000-\u001F\u007F]/g, "");
  const safe = cleaned.trim() || "upload";
  return safe.slice(0, 255);
}

function bigintToNumber(value: bigint | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }
  return Number(value);
}

async function getUsageBytes(tenantId: string): Promise<number> {
  const result = await prisma.video.aggregate({
    where: { tenantId },
    _sum: { sizeBytes: true },
  });
  return bigintToNumber(result._sum.sizeBytes);
}

function buildDeviceConfig(settings: { defaultVideosRoot: string; fallbackFolder: string; audioEnabled: boolean; orientation: string }): DeviceConfig {
  return {
    DefaultVideosRoot: settings.defaultVideosRoot,
    FallbackFolder: settings.fallbackFolder,
    AudioEnabled: settings.audioEnabled,
    Orientation: settings.orientation === "Landscape" ? "Landscape" : "Portrait",
    EventsEnabled: true,
    FallbackVideoIds: [],
    Schedules: [],
    Events: [],
  };
}

app.post("/auth/login", authLimiter, async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!username || !password) {
    return res.status(400).json({ error: "Missing credentials" });
  }

  const record = findUser(username);
  if (!record) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const ok = await bcrypt.compare(password, record.passwordHash);
  if (!ok) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  await ensureTenant(record.tenantId);
  await ensureTenantSettings(record.tenantId);
  await prisma.userAccount.upsert({
    where: { username },
    update: { tenantId: record.tenantId },
    create: { username, tenantId: record.tenantId },
  });

  const token = signToken({ username: record.username, tenantId: record.tenantId });
  return res.json({
    token,
    tenantId: record.tenantId,
    username: record.username,
    isAdmin: isAdminUser(record),
  });
});

app.post("/auth/logout", (_req, res) => {
  res.json({ ok: true });
});

app.get("/admin/users", requireAuth, requireAdmin, (_req: AuthedRequest, res) => {
  const users = loadUsers().map((user) => ({
    username: user.username,
    tenantId: user.tenantId,
    quotaBytes: user.quotaBytes ?? null,
    deviceLimit: user.deviceLimit ?? null,
    isAdmin: isAdminUser(user),
  }));
  res.json(users);
});

app.post("/admin/users", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const { username, password, tenantId, quotaBytes, deviceLimit, isAdmin } = req.body ?? {};
  if (!username || !password || !tenantId) {
    return res.status(400).json({ error: "Missing username, password, or tenantId" });
  }

  const users = loadUsers();
  if (users.some((u) => u.username === username)) {
    return res.status(400).json({ error: "User already exists" });
  }

  const quota = typeof quotaBytes === "number" && Number.isFinite(quotaBytes) ? quotaBytes : undefined;
  const limit = typeof deviceLimit === "number" && Number.isFinite(deviceLimit) ? deviceLimit : undefined;
  const passwordHash = await bcrypt.hash(String(password), 10);
  users.push({
    username: String(username),
    passwordHash,
    tenantId: String(tenantId),
    quotaBytes: quota,
    deviceLimit: limit,
    isAdmin: Boolean(isAdmin),
  });
  saveUsers(users);

  await ensureTenant(String(tenantId));
  await ensureTenantSettings(String(tenantId));
  await prisma.userAccount.upsert({
    where: { username: String(username) },
    update: { tenantId: String(tenantId) },
    create: { username: String(username), tenantId: String(tenantId) },
  });

  res.json({ ok: true });
});

app.patch("/admin/users/:username", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const users = loadUsers();
  const user = users.find((u) => u.username === target);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  const { tenantId, quotaBytes, deviceLimit, isAdmin } = req.body ?? {};
  if (typeof tenantId === "string" && tenantId.trim()) {
    user.tenantId = tenantId.trim();
    await ensureTenant(user.tenantId);
    await ensureTenantSettings(user.tenantId);
    await prisma.userAccount.upsert({
      where: { username: user.username },
      update: { tenantId: user.tenantId },
      create: { username: user.username, tenantId: user.tenantId },
    });
  }

  if (quotaBytes === null) {
    delete user.quotaBytes;
  } else if (typeof quotaBytes === "number" && Number.isFinite(quotaBytes)) {
    user.quotaBytes = quotaBytes;
  }

  if (deviceLimit === null) {
    delete user.deviceLimit;
  } else if (typeof deviceLimit === "number" && Number.isFinite(deviceLimit)) {
    user.deviceLimit = deviceLimit;
  }

  if (typeof isAdmin === "boolean") {
    user.isAdmin = isAdmin;
  }

  saveUsers(users);
  res.json({ ok: true });
});

app.put("/admin/users/:username/password", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const { password } = req.body ?? {};
  if (!password) {
    return res.status(400).json({ error: "Missing password" });
  }
  const users = loadUsers();
  const user = users.find((u) => u.username === target);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  user.passwordHash = await bcrypt.hash(String(password), 10);
  saveUsers(users);
  res.json({ ok: true });
});

app.delete("/admin/users/:username", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const users = loadUsers();
  const filtered = users.filter((u) => u.username !== target);
  if (filtered.length === users.length) {
    return res.status(404).json({ error: "User not found" });
  }
  saveUsers(filtered);
  try {
    await prisma.userAccount.delete({ where: { username: target } });
  } catch {
    // ignore missing user account
  }
  res.json({ ok: true });
});

app.get("/admin/users/:username/devices", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const user = findUser(target);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  const devices = await prisma.device.findMany({ where: { tenantId: user.tenantId }, orderBy: { createdAt: "desc" } });
  res.json(devices);
});

app.delete("/admin/users/:username/devices/:deviceId", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const user = findUser(target);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  const device = await prisma.device.findUnique({ where: { id: req.params.deviceId } });
  if (!device || device.tenantId !== user.tenantId) {
    return res.status(404).json({ error: "Device not found" });
  }
  await prisma.device.delete({ where: { id: device.id } });
  res.json({ ok: true });
});

app.delete("/admin/users/:username/devices", requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
  const target = req.params.username;
  const user = findUser(target);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  const result = await prisma.device.deleteMany({ where: { tenantId: user.tenantId } });
  res.json({ ok: true, deleted: result.count });
});

app.get("/me/summary", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const [devices, videos, usageBytes] = await Promise.all([
    prisma.device.findMany({ where: { tenantId } }),
    prisma.video.count({ where: { tenantId } }),
    getUsageBytes(tenantId),
  ]);

  const user = findUserByTenant(tenantId);
  const quotaBytes = user?.quotaBytes ?? 1024 * 1024 * 1024;
  const deviceLimit = typeof user?.deviceLimit === "number" ? user.deviceLimit : null;
  const now = Date.now();
  const online = devices.filter((d: DeviceRow) => d.lastSeen && now - d.lastSeen.getTime() < 2 * 60 * 60 * 1000).length;

  res.json({
    devices: devices.length,
    devicesOnline: online,
    videos,
    usedBytes: usageBytes,
    quotaBytes,
    deviceLimit,
  });
});

app.get("/me/settings", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const settings = await ensureTenantSettings(tenantId);
  res.json(settings);
});

app.put("/me/settings", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { defaultVideosRoot, fallbackFolder, audioEnabled, orientation } = req.body ?? {};
  const settings = await prisma.tenantSettings.upsert({
    where: { tenantId },
    update: {
      defaultVideosRoot,
      fallbackFolder,
      audioEnabled: Boolean(audioEnabled),
      orientation: orientation === "Landscape" ? "Landscape" : "Portrait",
    },
    create: {
      tenantId,
      defaultVideosRoot: defaultVideosRoot || "C:\\videos",
      fallbackFolder: fallbackFolder || "C:\\videos\\fallback",
      audioEnabled: Boolean(audioEnabled),
      orientation: orientation === "Landscape" ? "Landscape" : "Portrait",
    },
  });
  res.json(settings);
});

app.post("/videos/upload", requireAuth, uploadLimiter, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const users = loadUsers();
  const user = users.find((u) => u.tenantId === tenantId);
  const quotaBytes = user?.quotaBytes ?? 1024 * 1024 * 1024;
  const usedBytes = await getUsageBytes(tenantId);
  const remaining = quotaBytes - usedBytes;
  if (remaining <= 0) {
    return res.status(400).json({ error: "Quota exceeded" });
  }

  const fileSizeLimit = Math.min(config.maxUploadBytes, remaining);

  const busboy = Busboy({
    headers: req.headers,
    limits: { fileSize: fileSizeLimit },
    defParamCharset: "utf8",
  } as any);

  let uploadError: string | null = null;
  let responseSent = false;
  let fileHandled = false;
  const sendError = (status: number, message: string) => {
    uploadError = message;
    if (!responseSent) {
      responseSent = true;
      res.status(status).json({ error: message });
    }
  };

  busboy.on("error", () => {
    sendError(400, "Malformed upload");
  });
  req.on("aborted", () => {
    uploadError = "Client aborted";
  });

  busboy.on("file", async (_field: string, file: NodeJS.ReadableStream, info: FileInfo) => {
    if (responseSent) {
      file.resume();
      return;
    }

    const filename = normalizeUploadFilename(info.filename || "upload");
    const ext = path.extname(filename).toLowerCase();
    if (!allowedExtensions.has(ext)) {
      uploadError = "Unsupported file type";
      file.resume();
      return;
    }

    fileHandled = true;
    const videoId = nanoid();
    const { videosDir, thumbsDir } = ensureStorageDirs(tenantId);
    const tempPath = path.join(videosDir, `${videoId}.upload`);
    const finalPath = getVideoPath(tenantId, videoId, ext.slice(1));
    const hash = crypto.createHash("sha256");
    let sizeBytes = 0;

    const writeStream = fs.createWriteStream(tempPath);
    writeStream.on("error", () => {
      try {
        file.unpipe(writeStream);
      } catch {
        // ignore
      }
      try {
        writeStream.destroy();
      } catch {
        // ignore
      }
      file.resume();
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
      sendError(500, "Failed to write upload");
    });
    file.on("data", (data: Buffer) => {
      sizeBytes += data.length;
      hash.update(data);
    });

    file.on("limit", () => {
      uploadError = "File too large or quota exceeded";
      file.unpipe(writeStream);
      writeStream.destroy();
      file.resume();
    });

    file.pipe(writeStream);

    writeStream.on("close", async () => {
      try {
        if (uploadError) {
          if (fs.existsSync(tempPath)) {
            fs.unlinkSync(tempPath);
          }
          sendError(400, uploadError);
          return;
        }

        if (sizeBytes > remaining) {
          if (fs.existsSync(tempPath)) {
            fs.unlinkSync(tempPath);
          }
          sendError(400, "Quota exceeded");
          return;
        }

        fs.renameSync(tempPath, finalPath);
        const sha256 = hash.digest("hex");
        const mimeType = mime.lookup(ext) || "application/octet-stream";
        const durationSec = await probeDurationSeconds(finalPath);
        const thumbPath = path.join(thumbsDir, `${videoId}.jpg`);
        await generateThumbnail(finalPath, thumbPath);

        const video = await prisma.video.create({
          data: {
            id: videoId,
            tenantId,
            filename,
            ext: ext.slice(1),
            sizeBytes: BigInt(sizeBytes),
            sha256,
            mimeType,
            durationSec: durationSec ?? null,
          },
        });

        if (!responseSent) {
          responseSent = true;
          return res.json({
            id: video.id,
            filename: video.filename,
            sizeBytes: Number(video.sizeBytes),
          });
        }
      } catch {
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
        sendError(500, "Upload processing failed");
      }
    });
  });

  busboy.on("finish", () => {
    if (uploadError && !responseSent) {
      responseSent = true;
      res.status(400).json({ error: uploadError });
      return;
    }
    if (!fileHandled && !responseSent) {
      responseSent = true;
      res.status(400).json({ error: "No file uploaded" });
    }
  });

  req.pipe(busboy);
});

app.get("/videos", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const videos = await prisma.video.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } });
  const items = videos.map((video: VideoRow) => ({
    id: video.id,
    filename: video.filename,
    ext: video.ext,
    sizeBytes: Number(video.sizeBytes),
    sha256: video.sha256,
    durationSec: video.durationSec,
    createdAt: video.createdAt,
    thumbUrl: `${config.baseUrl}/videos/${video.id}/thumb`,
    fileUrl: `${config.baseUrl}/videos/${video.id}/file`,
  }));
  res.json(items);
});

app.get("/videos/:id/thumb", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).send("Not found");
  }
  const thumbPath = getThumbPath(tenantId, video.id);
  if (!fs.existsSync(thumbPath)) {
    return res.status(204).end();
  }
  res.sendFile(thumbPath);
});

app.get("/videos/:id/access-token", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const token = signVideoAccessToken({ tenantId, videoId: video.id });
  res.json({ token });
});

app.get("/videos/:id/file", async (req: AuthedRequest, res) => {
  const queryToken = typeof req.query.accessToken === "string" ? req.query.accessToken : null;
  const videoAccess = queryToken ? verifyVideoAccessToken(queryToken) : null;
  const header = req.headers.authorization;

  let tenantId: string | null = null;
  if (videoAccess && videoAccess.videoId === req.params.id) {
    tenantId = videoAccess.tenantId;
  } else if (header && header.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(header.slice("Bearer ".length), config.jwtSecret) as { tenantId?: string };
      tenantId = decoded?.tenantId ?? null;
    } catch {
      tenantId = null;
    }
  }

  if (!tenantId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const filePath = getVideoPath(tenantId, video.id, video.ext);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "File missing" });
  }

  const contentType = (mime.lookup(filePath) as string) || "application/octet-stream";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", buildInlineContentDisposition(video.filename));
  res.setHeader("Accept-Ranges", "bytes");

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      return res.status(416).end();
    }

    const startRaw = match[1] ? Number(match[1]) : 0;
    const endRaw = match[2] ? Number(match[2]) : fileSize - 1;
    const start = Number.isFinite(startRaw) ? startRaw : 0;
    const end = Number.isFinite(endRaw) ? endRaw : fileSize - 1;

    if (start < 0 || end < start || start >= fileSize) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      return res.status(416).end();
    }

    const chunkEnd = Math.min(end, fileSize - 1);
    const chunkSize = chunkEnd - start + 1;

    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${chunkEnd}/${fileSize}`);
    res.setHeader("Content-Length", String(chunkSize));

    const stream = fs.createReadStream(filePath, { start, end: chunkEnd });
    stream.on("error", () => {
      res.destroy();
    });
    return stream.pipe(res);
  }

  res.setHeader("Content-Length", String(fileSize));
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    res.destroy();
  });
  return stream.pipe(res);
});

app.get("/videos/:id/preview", async (req: AuthedRequest, res) => {
  const queryToken = typeof req.query.accessToken === "string" ? req.query.accessToken : null;
  const videoAccess = queryToken ? verifyVideoAccessToken(queryToken) : null;
  const header = req.headers.authorization;

  let tenantId: string | null = null;
  if (videoAccess && videoAccess.videoId === req.params.id) {
    tenantId = videoAccess.tenantId;
  } else if (header && header.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(header.slice("Bearer ".length), config.jwtSecret) as { tenantId?: string };
      tenantId = decoded?.tenantId ?? null;
    } catch {
      tenantId = null;
    }
  }

  if (!tenantId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }

  const sourcePath = getVideoPath(tenantId, video.id, video.ext);
  if (!fs.existsSync(sourcePath)) {
    return res.status(404).json({ error: "File missing" });
  }

  ensureStorageDirs(tenantId);
  const previewPath = getPreviewPath(tenantId, video.id);

  if (!fs.existsSync(previewPath)) {
    const key = `${tenantId}:${video.id}`;

    if (!previewInflight.has(key)) {
      const running = (async () => {
        const tempPath = `${previewPath}.tmp.mp4`;
        try {
          const legacyTempPath = `${previewPath}.tmp`;
          for (const candidate of [tempPath, legacyTempPath]) {
            if (fs.existsSync(candidate)) {
              fs.unlinkSync(candidate);
            }
          }
        } catch {
          // ignore
        }

        const result = await generateWebPreviewDetailed(sourcePath, tempPath);
        if (!result.ok) {
          for (const failure of result.failures) {
            console.log(
              `Preview transcode failed encoder=${failure.encoder} code=${String(failure.code)} stderr=${failure.stderrTail.slice(-800)}`
            );
          }
          try {
            const legacyTempPath = `${previewPath}.tmp`;
            for (const candidate of [tempPath, legacyTempPath]) {
              if (fs.existsSync(candidate)) {
                fs.unlinkSync(candidate);
              }
            }
          } catch {
            // ignore
          }
          return false;
        }

        try {
          fs.renameSync(tempPath, previewPath);
          return true;
        } catch {
          try {
            if (fs.existsSync(tempPath)) {
              fs.unlinkSync(tempPath);
            }
          } catch {
            // ignore
          }
          return false;
        }
      })().finally(() => {
        previewInflight.delete(key);
      });

      previewInflight.set(key, running);
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Retry-After", "2");
    return res.status(202).json({ status: "generating" });
  }

  const contentType = "video/mp4";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", buildInlineContentDisposition(`${video.filename}.preview.mp4`));
  res.setHeader("Accept-Ranges", "bytes");

  const stat = fs.statSync(previewPath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      return res.status(416).end();
    }

    const startRaw = match[1] ? Number(match[1]) : 0;
    const endRaw = match[2] ? Number(match[2]) : fileSize - 1;
    const start = Number.isFinite(startRaw) ? startRaw : 0;
    const end = Number.isFinite(endRaw) ? endRaw : fileSize - 1;

    if (start < 0 || end < start || start >= fileSize) {
      res.setHeader("Content-Range", `bytes */${fileSize}`);
      return res.status(416).end();
    }

    const chunkEnd = Math.min(end, fileSize - 1);
    const chunkSize = chunkEnd - start + 1;

    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${chunkEnd}/${fileSize}`);
    res.setHeader("Content-Length", String(chunkSize));

    const stream = fs.createReadStream(previewPath, { start, end: chunkEnd });
    stream.on("error", () => {
      res.destroy();
    });
    return stream.pipe(res);
  }

  res.setHeader("Content-Length", String(fileSize));
  const stream = fs.createReadStream(previewPath);
  stream.on("error", () => {
    res.destroy();
  });
  return stream.pipe(res);
});

app.head("/videos/:id/preview", async (req: AuthedRequest, res) => {
  const queryToken = typeof req.query.accessToken === "string" ? req.query.accessToken : null;
  const videoAccess = queryToken ? verifyVideoAccessToken(queryToken) : null;
  const header = req.headers.authorization;

  let tenantId: string | null = null;
  if (videoAccess && videoAccess.videoId === req.params.id) {
    tenantId = videoAccess.tenantId;
  } else if (header && header.startsWith("Bearer ")) {
    try {
      const decoded = jwt.verify(header.slice("Bearer ".length), config.jwtSecret) as { tenantId?: string };
      tenantId = decoded?.tenantId ?? null;
    } catch {
      tenantId = null;
    }
  }

  if (!tenantId) {
    return res.status(401).end();
  }

  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).end();
  }

  const sourcePath = getVideoPath(tenantId, video.id, video.ext);
  if (!fs.existsSync(sourcePath)) {
    return res.status(404).end();
  }

  ensureStorageDirs(tenantId);
  const previewPath = getPreviewPath(tenantId, video.id);

  if (!fs.existsSync(previewPath)) {
    const key = `${tenantId}:${video.id}`;

    if (!previewInflight.has(key)) {
      const running = (async () => {
        const tempPath = `${previewPath}.tmp.mp4`;
        try {
          const legacyTempPath = `${previewPath}.tmp`;
          for (const candidate of [tempPath, legacyTempPath]) {
            if (fs.existsSync(candidate)) {
              fs.unlinkSync(candidate);
            }
          }
        } catch {
          // ignore
        }

        const result = await generateWebPreviewDetailed(sourcePath, tempPath);
        if (!result.ok) {
          for (const failure of result.failures) {
            console.log(
              `Preview transcode failed encoder=${failure.encoder} code=${String(failure.code)} stderr=${failure.stderrTail.slice(-800)}`
            );
          }
          try {
            const legacyTempPath = `${previewPath}.tmp`;
            for (const candidate of [tempPath, legacyTempPath]) {
              if (fs.existsSync(candidate)) {
                fs.unlinkSync(candidate);
              }
            }
          } catch {
            // ignore
          }
          return false;
        }

        try {
          fs.renameSync(tempPath, previewPath);
          return true;
        } catch {
          try {
            if (fs.existsSync(tempPath)) {
              fs.unlinkSync(tempPath);
            }
          } catch {
            // ignore
          }
          return false;
        }
      })().finally(() => {
        previewInflight.delete(key);
      });

      previewInflight.set(key, running);
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Retry-After", "2");
    return res.status(202).end();
  }

  const stat = fs.statSync(previewPath);
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Content-Length", String(stat.size));
  res.setHeader("Accept-Ranges", "bytes");
  return res.status(200).end();
});

app.delete("/videos/:id", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }

  await prisma.deviceVideoAssignment.deleteMany({ where: { videoId: video.id } });
  await prisma.video.delete({ where: { id: video.id } });

  const filePath = getVideoPath(tenantId, video.id, video.ext);
  const thumbPath = getThumbPath(tenantId, video.id);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  if (fs.existsSync(thumbPath)) {
    fs.unlinkSync(thumbPath);
  }

  res.json({ ok: true });
});

app.post("/devices", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const { name } = req.body ?? {};
  if (!name) {
    return res.status(400).json({ error: "Device name required" });
  }

  const user = findUserByTenant(tenantId);
  const deviceLimit = user?.deviceLimit;
  if (typeof deviceLimit === "number" && Number.isFinite(deviceLimit) && deviceLimit > 0) {
    const existingCount = await prisma.device.count({ where: { tenantId } });
    if (existingCount >= deviceLimit) {
      return res.status(400).json({ error: "Device limit reached" });
    }
  }
  const deviceId = nanoid();
  const deviceSecret = nanoid(24);
  const secretHash = await bcrypt.hash(deviceSecret, 10);

  const device = await prisma.device.create({
    data: {
      id: deviceId,
      tenantId,
      name,
      secretHash,
    },
  });

  const settings = await ensureTenantSettings(tenantId);
  const configJson = buildDeviceConfig(settings);
  const configHash = sha256String(JSON.stringify(configJson));
  await prisma.deviceScheduleConfig.create({
    data: {
      deviceId: device.id,
      jsonConfig: JSON.stringify(configJson),
      configHash,
    },
  });

  res.json({
    deviceId,
    deviceSecret,
  });
});

app.get("/devices", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const devices = await prisma.device.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } });
  const now = Date.now();
  res.json(
    devices.map((device: DeviceRow) => ({
      id: device.id,
      name: device.name,
      createdAt: device.createdAt,
      lastSeen: device.lastSeen,
      lastSyncAt: device.lastSyncAt,
      appVersion: device.appVersion,
      hostname: device.hostname,
      diskFreeBytes: device.diskFreeBytes ? Number(device.diskFreeBytes) : null,
      currentActiveRule: device.currentActiveRule,
      online: device.lastSeen ? now - device.lastSeen.getTime() < 2 * 60 * 60 * 1000 : false,
    })),
  );
});

app.get("/devices/:id", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const device = await prisma.device.findUnique({ where: { id: req.params.id }, include: { config: true } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  res.json({
    id: device.id,
    name: device.name,
    createdAt: device.createdAt,
    lastSeen: device.lastSeen,
    lastSyncAt: device.lastSyncAt,
    appVersion: device.appVersion,
    hostname: device.hostname,
    diskFreeBytes: device.diskFreeBytes ? Number(device.diskFreeBytes) : null,
    currentActiveRule: device.currentActiveRule,
    config: device.config ? JSON.parse(device.config.jsonConfig) : null,
    configHash: device.config?.configHash,
  });
});

app.delete("/devices/:id", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  await prisma.device.delete({ where: { id: device.id } });
  res.json({ ok: true });
});

app.get("/devices/:id/videos", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const assignments = await prisma.deviceVideoAssignment.findMany({ where: { deviceId: device.id } });
  res.json(assignments.map((a: DeviceVideoAssignmentRow) => a.videoId));
});

app.put("/devices/:id/videos", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const videoIds: string[] = req.body?.videoIds ?? [];
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }

  await prisma.deviceVideoAssignment.deleteMany({ where: { deviceId: device.id } });
  if (videoIds.length > 0) {
    await prisma.deviceVideoAssignment.createMany({
      data: videoIds.map((videoId) => ({ deviceId: device.id, videoId })),
    });
  }
  res.json({ ok: true });
});

app.get("/devices/:id/config", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const configEntry = await prisma.deviceScheduleConfig.findUnique({ where: { deviceId: req.params.id } });
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId || !configEntry) {
    return res.status(404).json({ error: "Not found" });
  }
  res.json({ config: JSON.parse(configEntry.jsonConfig), configHash: configEntry.configHash });
});

app.put("/devices/:id/config", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const configJson = req.body?.config as DeviceConfig;
  if (!configJson) {
    return res.status(400).json({ error: "Missing config" });
  }
  const errors = validateSchedules(configJson);
  if (errors.length > 0) {
    return res.status(400).json({ error: errors.join(" ") });
  }
  const configHash = sha256String(JSON.stringify(configJson));
  const record = await prisma.deviceScheduleConfig.upsert({
    where: { deviceId: device.id },
    update: { jsonConfig: JSON.stringify(configJson), configHash },
    create: { deviceId: device.id, jsonConfig: JSON.stringify(configJson), configHash },
  });
  res.json({ configHash: record.configHash });
});

app.get("/devices/:id/preview-active", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const configEntry = await prisma.deviceScheduleConfig.findUnique({ where: { deviceId: req.params.id } });
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId || !configEntry) {
    return res.status(404).json({ error: "Not found" });
  }
  const configJson = JSON.parse(configEntry.jsonConfig) as DeviceConfig;
  const at = req.query.at ? new Date(String(req.query.at)) : new Date();
  const { rule, isEvent } = getActiveRule(configJson, at);
  res.json({
    activeType: rule ? (isEvent ? "Event" : "Normal") : "Fallback",
    rule,
  });
});

app.get("/devices/:id/logs", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const device = await prisma.device.findUnique({ where: { id: req.params.id } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const logs = await prisma.deviceSyncLog.findMany({
    where: { deviceId: device.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json(logs);
});

app.get("/logs", requireAuth, async (req: AuthedRequest, res) => {
  const tenantId = req.auth!.tenantId;
  const logs = await prisma.deviceSyncLog.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(logs);
});

app.post("/device/sync", requireDeviceAuth, async (req: DeviceAuthedRequest, res) => {
  const { deviceId, tenantId } = req.deviceAuth!;
  const { hostname, appVersion, diskFreeBytes, currentActiveRule, currentlyStoredVideoIds, lastAppliedConfigHash, hardwareId } = req.body ?? {};
  const now = new Date();

  if (!hardwareId || typeof hardwareId !== "string" || hardwareId.length < 16) {
    return res.status(400).json({ error: "Hardware ID required" });
  }

  const device = await prisma.device.findUnique({ where: { id: deviceId } });
  if (!device || device.tenantId !== tenantId) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (device.hardwareId && device.hardwareId !== hardwareId) {
    await prisma.deviceSyncLog.create({
      data: {
        id: nanoid(),
        deviceId,
        tenantId,
        message: "Sync rejected (device already bound to another machine).",
      },
    });
    return res.status(403).json({ error: "Device bound to different hardware" });
  }

  await prisma.device.update({
    where: { id: deviceId },
    data: {
      lastSeen: now,
      lastSyncAt: now,
      hostname: hostname || undefined,
      appVersion: appVersion || undefined,
      diskFreeBytes: diskFreeBytes !== undefined && diskFreeBytes !== null ? BigInt(diskFreeBytes) : undefined,
      currentActiveRule: currentActiveRule || undefined,
      hardwareId: device.hardwareId ? undefined : hardwareId,
    },
  });

  await prisma.deviceSyncLog.create({
    data: {
      id: nanoid(),
      deviceId,
      tenantId,
      message: `Sync from ${hostname || "unknown"} (${appVersion || "n/a"})`,
    },
  });

  const configEntry = await prisma.deviceScheduleConfig.findUnique({ where: { deviceId } });
  const assignments = await prisma.deviceVideoAssignment.findMany({ where: { deviceId } });
  const videos = await prisma.video.findMany({ where: { tenantId, id: { in: assignments.map((a: DeviceVideoAssignmentRow) => a.videoId) } } });

  const desiredVideos = videos.map((video: VideoRow) => ({
    videoId: video.id,
    filename: video.filename,
    sizeBytes: Number(video.sizeBytes),
    sha256: video.sha256,
    downloadUrl: `${config.baseUrl}/device/videos/${video.id}/download`,
  }));

  const configHash = configEntry?.configHash || "";
  const desiredConfigJson = configEntry ? JSON.parse(configEntry.jsonConfig) : null;

  const configPayload = lastAppliedConfigHash === configHash ? null : desiredConfigJson;
  const storedIds = Array.isArray(currentlyStoredVideoIds) ? currentlyStoredVideoIds : [];
  const missing = desiredVideos.filter((video: { videoId: string }) => !storedIds.includes(video.videoId));

  res.json({
    configHash,
    desiredConfigJson: configPayload,
    videos: missing,
  });
});

app.get("/device/videos/:videoId/download", requireDeviceAuth, async (req: DeviceAuthedRequest, res) => {
  const { tenantId, deviceId } = req.deviceAuth!;
  const video = await prisma.video.findUnique({ where: { id: req.params.videoId } });
  if (!video || video.tenantId !== tenantId) {
    return res.status(404).json({ error: "Not found" });
  }
  const assignment = await prisma.deviceVideoAssignment.findUnique({
    where: { deviceId_videoId: { deviceId, videoId: video.id } },
  });
  if (!assignment) {
    return res.status(403).json({ error: "Not assigned" });
  }
  const filePath = getVideoPath(tenantId, video.id, video.ext);
  res.download(filePath, video.filename);
});

app.get("/device/config", requireDeviceAuth, async (req: DeviceAuthedRequest, res) => {
  const { deviceId } = req.deviceAuth!;
  const configEntry = await prisma.deviceScheduleConfig.findUnique({ where: { deviceId } });
  if (!configEntry) {
    return res.status(404).json({ error: "Not found" });
  }
  res.json({
    configHash: configEntry.configHash,
    config: JSON.parse(configEntry.jsonConfig),
  });
});

app.post("/device/logs", requireDeviceAuth, async (req: DeviceAuthedRequest, res) => {
  const { deviceId, tenantId } = req.deviceAuth!;
  const { message } = req.body ?? {};
  if (!message) {
    return res.status(400).json({ error: "Message required" });
  }
  await prisma.deviceSyncLog.create({
    data: {
      id: nanoid(),
      deviceId,
      tenantId,
      message: String(message),
    },
  });
  res.json({ ok: true });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.listen(config.port, () => {
  console.log(`VideoWall API listening on ${config.port}`);
});
