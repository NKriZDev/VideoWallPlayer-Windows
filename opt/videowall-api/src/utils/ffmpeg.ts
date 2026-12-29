import { spawn } from "node:child_process";
import { config } from "../config.js";

type SpawnResult = { ok: boolean; code: number | null; stderr: string };
export type WebPreviewFailure = { encoder: string; code: number | null; stderrTail: string };

export function probeDurationSeconds(filePath: string): Promise<number | null> {
  return new Promise((resolve) => {
    const args = ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath];
    const proc = spawn(config.ffprobePath, args, { stdio: ["ignore", "pipe", "ignore"] });
    let settled = false;
    const settle = (value: number | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let output = "";
    proc.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    proc.on("error", () => settle(null));

    const timeout = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      settle(null);
    }, 10000);
    proc.on("close", (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        return settle(null);
      }
      const value = Number(output.trim());
      if (!Number.isFinite(value)) {
        return settle(null);
      }
      return settle(Math.round(value));
    });
  });
}

export function generateThumbnail(filePath: string, outputPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const args = ["-y", "-ss", "00:00:02", "-i", filePath, "-frames:v", "1", "-q:v", "2", outputPath];
    const proc = spawn(config.ffmpegPath, args, { stdio: ["ignore", "ignore", "ignore"] });
    let settled = false;
    const settle = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timeout = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      settle(false);
    }, 15000);
    proc.on("error", () => {
      clearTimeout(timeout);
      settle(false);
    });
    proc.on("close", (code) => {
      clearTimeout(timeout);
      settle(code === 0);
    });
  });
}

function runFfmpeg(args: string[], timeoutMs: number): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const proc = spawn(config.ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 32_000) {
        stderr = stderr.slice(-32_000);
      }
    });

    let settled = false;
    const settle = (value: SpawnResult) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const timeout = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      settle({ ok: false, code: null, stderr: `${stderr}\n[timeout after ${timeoutMs}ms]` });
    }, timeoutMs);

    proc.on("error", () => {
      clearTimeout(timeout);
      settle({ ok: false, code: null, stderr: stderr || "[spawn error]" });
    });

    proc.on("close", (code) => {
      clearTimeout(timeout);
      settle({ ok: code === 0, code, stderr });
    });
  });
}

export async function generateWebPreviewDetailed(
  filePath: string,
  outputPath: string
): Promise<{ ok: true } | { ok: false; failures: WebPreviewFailure[] }> {
  const commonArgsAfterInput = [
    "-y",
    "-i",
    filePath,
    "-vf",
    "scale=min(1280\\,iw):-2",
    "-preset",
    "veryfast",
    "-crf",
    "28",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-an",
    "-f",
    "mp4",
  ];

  const candidates = [
    { name: "libx264", codecArgs: ["-c:v", "libx264"] },
    { name: "libopenh264", codecArgs: ["-c:v", "libopenh264"] },
    { name: "mpeg4", codecArgs: ["-c:v", "mpeg4"] },
  ];

  const failures: WebPreviewFailure[] = [];
  const timeoutMs = 10 * 60 * 1000;

  for (const candidate of candidates) {
    const result = await runFfmpeg([...commonArgsAfterInput, ...candidate.codecArgs, outputPath], timeoutMs);
    if (result.ok) {
      return { ok: true };
    }
    const tail = (result.stderr || "").slice(-4000);
    failures.push({ encoder: candidate.name, code: result.code, stderrTail: tail });
  }

  return { ok: false, failures };
}

export function generateWebPreview(filePath: string, outputPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    generateWebPreviewDetailed(filePath, outputPath)
      .then((result) => resolve(result.ok))
      .catch(() => resolve(false));
  });
}
