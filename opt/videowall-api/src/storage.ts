import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

export function ensureStorageDirs(tenantId: string) {
  const videosDir = path.join(config.storageRoot, tenantId, "videos");
  const thumbsDir = path.join(config.storageRoot, tenantId, "thumbs");
  const previewsDir = path.join(config.storageRoot, tenantId, "previews");
  fs.mkdirSync(videosDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(previewsDir, { recursive: true });
  return { videosDir, thumbsDir, previewsDir };
}

export function getVideoPath(tenantId: string, videoId: string, ext: string) {
  return path.join(config.storageRoot, tenantId, "videos", `${videoId}.${ext}`);
}

export function getThumbPath(tenantId: string, videoId: string) {
  return path.join(config.storageRoot, tenantId, "thumbs", `${videoId}.jpg`);
}

export function getPreviewPath(tenantId: string, videoId: string) {
  return path.join(config.storageRoot, tenantId, "previews", `${videoId}.mp4`);
}
