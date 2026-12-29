#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

const command = process.argv[2];
const args = process.argv.slice(3);

const usersFile = process.env.USERS_FILE || path.resolve("users.json");

function loadUsers() {
  if (!fs.existsSync(usersFile)) {
    return [];
  }
  const raw = fs.readFileSync(usersFile, "utf-8");
  return JSON.parse(raw);
}

function saveUsers(users) {
  fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
}

function usage() {
  console.log(`Usage:
  users add <username> <password> <tenantId> [quotaBytes] [deviceLimit]
  users remove <username>
  users passwd <username> <newPassword>
  users list
`);
}

if (!command) {
  usage();
  process.exit(1);
}

const users = loadUsers();

if (command === "list") {
  for (const user of users) {
    console.log(`${user.username}\t${user.tenantId}\t${user.quotaBytes ?? ""}\t${user.deviceLimit ?? ""}`);
  }
  process.exit(0);
}

if (command === "add") {
  const [username, password, tenantId, quotaBytes, deviceLimit] = args;
  if (!username || !password || !tenantId) {
    usage();
    process.exit(1);
  }
  if (users.some((u) => u.username === username)) {
    console.error("User already exists.");
    process.exit(1);
  }
  const passwordHash = bcrypt.hashSync(password, 10);
  const parsedLimit = deviceLimit ? Number(deviceLimit) : undefined;
  if (deviceLimit && (!Number.isFinite(parsedLimit) || parsedLimit <= 0)) {
    console.error("deviceLimit must be a positive number.");
    process.exit(1);
  }
  users.push({
    username,
    passwordHash,
    tenantId,
    quotaBytes: quotaBytes ? Number(quotaBytes) : 1024 * 1024 * 1024,
    deviceLimit: parsedLimit,
  });
  saveUsers(users);
  console.log("User added.");
  process.exit(0);
}

if (command === "remove") {
  const [username] = args;
  if (!username) {
    usage();
    process.exit(1);
  }
  const filtered = users.filter((u) => u.username !== username);
  if (filtered.length === users.length) {
    console.error("User not found.");
    process.exit(1);
  }
  saveUsers(filtered);
  console.log("User removed.");
  process.exit(0);
}

if (command === "passwd") {
  const [username, password] = args;
  if (!username || !password) {
    usage();
    process.exit(1);
  }
  const user = users.find((u) => u.username === username);
  if (!user) {
    console.error("User not found.");
    process.exit(1);
  }
  user.passwordHash = bcrypt.hashSync(password, 10);
  saveUsers(users);
  console.log("Password updated.");
  process.exit(0);
}

usage();
process.exit(1);
