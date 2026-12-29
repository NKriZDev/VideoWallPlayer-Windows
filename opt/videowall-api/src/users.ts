import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

export type UserRecord = {
  username: string;
  passwordHash: string;
  tenantId: string;
  quotaBytes?: number;
  deviceLimit?: number;
  isAdmin?: boolean;
};

export function loadUsers(): UserRecord[] {
  if (!fs.existsSync(config.usersFile)) {
    return [];
  }
  const raw = fs.readFileSync(config.usersFile, "utf-8");
  const users = JSON.parse(raw) as UserRecord[];
  return users.map((user) => ({
    ...user,
    quotaBytes: typeof user.quotaBytes === "number" ? user.quotaBytes : undefined,
    deviceLimit: typeof user.deviceLimit === "number" ? user.deviceLimit : undefined,
    isAdmin: Boolean(user.isAdmin),
  }));
}

export function findUser(username: string): UserRecord | undefined {
  return loadUsers().find((user) => user.username === username);
}

export function findUserByTenant(tenantId: string): UserRecord | undefined {
  return loadUsers().find((user) => user.tenantId === tenantId);
}

export function isAdminUser(user?: UserRecord): boolean {
  if (!user) {
    return false;
  }
  if (user.isAdmin) {
    return true;
  }
  return user.username.toLowerCase() === "admin";
}

export function saveUsers(users: UserRecord[]) {
  const dir = path.dirname(config.usersFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tempPath = `${config.usersFile}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(users, null, 2));
  if (fs.existsSync(config.usersFile)) {
    fs.renameSync(tempPath, config.usersFile);
  } else {
    fs.renameSync(tempPath, config.usersFile);
  }
}
