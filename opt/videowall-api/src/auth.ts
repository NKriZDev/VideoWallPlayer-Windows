import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { prisma } from "./db.js";
import { config } from "./config.js";
import { findUser, isAdminUser } from "./users.js";

export type AuthContext = {
  username: string;
  tenantId: string;
};

export type VideoAccessContext = {
  scope: "video";
  tenantId: string;
  videoId: string;
};

export type AuthedRequest = Request & { auth?: AuthContext };
export type DeviceAuthContext = { deviceId: string; tenantId: string };
export type DeviceAuthedRequest = Request & { deviceAuth?: DeviceAuthContext };

export function signToken(payload: AuthContext): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: "12h" });
}

export function signVideoAccessToken(payload: Omit<VideoAccessContext, "scope">): string {
  return jwt.sign({ scope: "video", ...payload }, config.jwtSecret, { expiresIn: "30m" });
}

export function verifyVideoAccessToken(token: string): VideoAccessContext | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as VideoAccessContext;
    if (!decoded || decoded.scope !== "video" || !decoded.tenantId || !decoded.videoId) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const token = header.slice("Bearer ".length);
  try {
    const decoded = jwt.verify(token, config.jwtSecret) as Partial<AuthContext>;
    if (typeof decoded?.username !== "string" || typeof decoded?.tenantId !== "string") {
      return res.status(401).json({ error: "Unauthorized" });
    }
    req.auth = { username: decoded.username, tenantId: decoded.tenantId };
    return next();
  } catch {
    return res.status(401).json({ error: "Unauthorized" });
  }
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const record = findUser(req.auth.username);
  if (!record || !isAdminUser(record)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  return next();
}

export async function requireDeviceAuth(req: DeviceAuthedRequest, res: Response, next: NextFunction) {
  const deviceId = req.header("x-device-id");
  const deviceSecret = req.header("x-device-secret");

  if (!deviceId || !deviceSecret) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const device = await prisma.device.findUnique({ where: { id: deviceId } });
  if (!device) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const ok = await bcrypt.compare(deviceSecret, device.secretHash);
  if (!ok) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  req.deviceAuth = { deviceId: device.id, tenantId: device.tenantId };
  return next();
}
