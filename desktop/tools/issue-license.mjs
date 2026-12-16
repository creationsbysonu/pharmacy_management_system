#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const privateKeyPath = process.env.PHARMACIA_PRIVATE_KEY || path.join(here, "..", "license-private-key.pem");

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const name = arg("name");
const days = Number(arg("days", "365"));
const plan = arg("plan", "standard");
const expiresArg = arg("expires");

if (!name) {
  console.error("Usage: node tools/issue-license.mjs --name \"Pharmacy name\" [--days 365 | --expires 2027-12-31 | --lifetime]");
  process.exit(1);
}

let expires = expiresArg || null;
if (args.includes("--lifetime") || days === 0) {
  expires = null;
} else if (!expires) {
  if (!Number.isFinite(days) || days <= 0) {
    console.error("--days must be a positive number.");
    process.exit(1);
  }
  const end = new Date(Date.now() + days * 86_400_000);
  expires = end.toISOString().slice(0, 10);
}

const payload = { name, plan, expires };
const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
const privateKey = fs.readFileSync(privateKeyPath, "utf8");
const signature = crypto.sign(null, Buffer.from(payloadPart), privateKey);
const key = `${payloadPart}.${signature.toString("base64url")}`;

console.log(key);
