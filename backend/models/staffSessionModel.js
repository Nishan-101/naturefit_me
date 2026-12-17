const crypto = require("crypto");
const { pool } = require("../config/db");

const memory = new Map();

function hashSid(sid) {
  return crypto.createHash("sha256").update(String(sid || "")).digest("hex");
}

function useMemory() {
  return process.env.STAFF_SESSION_STORE === "memory";
}

async function save(sid, expiresAtMs) {
  const tokenHash = hashSid(sid);
  if (useMemory()) {
    memory.set(tokenHash, expiresAtMs);
    return;
  }
  await pool.execute("INSERT INTO staff_sessions (token_hash, expires_at) VALUES (?, FROM_UNIXTIME(? / 1000))", [
    tokenHash,
    expiresAtMs,
  ]);
}

async function isActive(sid) {
  if (!sid) return false;
  const tokenHash = hashSid(sid);
  if (useMemory()) {
    const expiresAt = memory.get(tokenHash);
    return Boolean(expiresAt && expiresAt > Date.now());
  }
  const [rows] = await pool.execute(
    "SELECT token_hash FROM staff_sessions WHERE token_hash = ? AND expires_at > NOW() LIMIT 1",
    [tokenHash]
  );
  return rows.length > 0;
}

async function revoke(sid) {
  if (!sid) return;
  const tokenHash = hashSid(sid);
  if (useMemory()) {
    memory.delete(tokenHash);
    return;
  }
  await pool.execute("DELETE FROM staff_sessions WHERE token_hash = ?", [tokenHash]);
}

module.exports = { save, isActive, revoke, hashSid };
