import path from "node:path";
import dotenv from "dotenv";

dotenv.config();

const root = process.cwd();

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "dev-secret",
  corsOrigin: process.env.CORS_ORIGIN || "*",
  baseUrl: process.env.BASE_URL || `http://localhost:${process.env.PORT || 4000}`,
  storageRoot: process.env.STORAGE_ROOT || path.join(root, "storage"),
  dbPath: process.env.DB_PATH || path.join(root, "data", "videowall.db"),
  usersFile: process.env.USERS_FILE || path.join(root, "users.json"),
  ffmpegPath: process.env.FFMPEG_PATH || "ffmpeg",
  ffprobePath: process.env.FFPROBE_PATH || "ffprobe",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 500) * 1024 * 1024,
};
