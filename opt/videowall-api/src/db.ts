import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { config } from "./config.js";

const dir = path.dirname(config.dbPath);
if (!fs.existsSync(dir)) {
  fs.mkdirSync(dir, { recursive: true });
}

process.env.DATABASE_URL = process.env.DATABASE_URL || `file:${config.dbPath}`;

export const prisma = new PrismaClient();
