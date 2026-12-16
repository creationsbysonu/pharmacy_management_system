const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const PUBLIC_KEY = fs.readFileSync(path.join(__dirname, "license-public.pem"), "utf8");
const TRIAL_DAYS = 7;
const DAY_MS = 86_400_000;

/** Verify an offline license key signed with the private key. */
function verifyLicenseKey(key) {
  const value = String(key ?? "").trim();
  const parts = value.split(".");
  if (parts.length !== 2) return { valid: false, error: "That license key is not valid." };

  const [payloadPart, signaturePart] = parts;
  try {
    const signature = Buffer.from(signaturePart, "base64url");
    const ok = crypto.verify(null, Buffer.from(payloadPart), PUBLIC_KEY, signature);
    if (!ok) return { valid: false, error: "That license key is not valid." };

    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    if (!payload || typeof payload.name !== "string") {
      return { valid: false, error: "That license key is not valid." };
    }
    if (payload.expires) {
      const expiresAt = Date.parse(payload.expires);
      if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
        return { valid: false, error: "This license key has expired." };
      }
    }
    return {
      valid: true,
      name: payload.name,
      plan: payload.plan || "standard",
      expires: payload.expires || null,
    };
  } catch {
    return { valid: false, error: "That license key is not valid." };
  }
}

function readMeta(db, key) {
  const row = db.prepare("select value from settings where key = ?").get(key);
  return row ? row.value : null;
}

function writeMeta(db, key, value) {
  db.prepare(
    "insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value",
  ).run(key, String(value));
}

/**
 * Trial starts on first run and lasts 7 days. A valid license key unlocks the
 * app permanently (or until the key's expiry date). Works with no internet.
 */
function getStatus(db) {
  const now = Date.now();

  const licenseKey = readMeta(db, "license_key");
  if (licenseKey) {
    const result = verifyLicenseKey(licenseKey);
    if (result.valid) {
      return {
        active: true,
        licensed: true,
        licensee: result.name,
        plan: result.plan,
        expires: result.expires,
        trialDaysLeft: 0,
        trialEndsAt: null,
        error: null,
      };
    }
  }

  let started = Number(readMeta(db, "trial_started_at"));
  if (!Number.isFinite(started) || started <= 0) {
    started = now;
    writeMeta(db, "trial_started_at", started);
  }

  // Keep the latest time the app has seen, so moving the clock back does not
  // extend the trial.
  const lastSeen = Number(readMeta(db, "last_seen_at")) || 0;
  const effectiveNow = Math.max(now, lastSeen);
  if (effectiveNow > lastSeen) writeMeta(db, "last_seen_at", effectiveNow);

  const ends = started + TRIAL_DAYS * DAY_MS;
  const daysLeft = Math.max(0, Math.ceil((ends - effectiveNow) / DAY_MS));
  const active = effectiveNow < ends;
  const expiredKey = licenseKey ? verifyLicenseKey(licenseKey) : null;

  return {
    active,
    licensed: false,
    licensee: null,
    plan: "trial",
    expires: null,
    trialDaysLeft: daysLeft,
    trialEndsAt: new Date(ends).toISOString(),
    error: expiredKey && !expiredKey.valid ? expiredKey.error : null,
  };
}

function activate(db, key) {
  const result = verifyLicenseKey(key);
  if (!result.valid) return { ok: false, error: result.error };
  writeMeta(db, "license_key", String(key).trim());
  return { ok: true, status: getStatus(db) };
}

module.exports = { TRIAL_DAYS, getStatus, activate, verifyLicenseKey };
