const crypto = require("crypto");
const { pool } = require("../config/db");
const { rememberMissingTable } = require("../lib/missingTable");

const memory = new Map();
const tableState = { tableMissing: false };

function hashSid(sid) {
  return crypto.createHash("sha256").update(String(sid || "")).digest("hex");
}

function useMemory() {
  return process.env.STAFF_SESSION_STORE === "memory";
}

function remember(tokenHash) {
  return Boolean(memory.get(tokenHash) && memory.get(tokenHash) > Date.now());
}

function withTable(run, onMemory, state = tableState) {
  if (useMemory()) return onMemory();
  return rememberMissingTable(state, run, onMemory);
}

async function save(sid, expiresAtMs) {
  const tokenHash = hashSid(sid);
  await withTable(
    () =>
      pool.execute("INSERT INTO staff_sessions (token_hash, expires_at) VALUES (?, FROM_UNIXTIME(? / 1000))", [
        tokenHash,
        expiresAtMs,
      ]),
    () => {
      memory.set(tokenHash, expiresAtMs);
    }
  );
}

async function isActive(sid) {
  if (!sid) return false;
  const tokenHash = hashSid(sid);
  return withTable(async () => {
    const [rows] = await pool.execute(
      "SELECT token_hash FROM staff_sessions WHERE token_hash = ? AND expires_at > NOW() LIMIT 1",
      [tokenHash]
    );
    return rows.length > 0;
  }, () => remember(tokenHash));
}

async function revoke(sid) {
  if (!sid) return;
  const tokenHash = hashSid(sid);
  await withTable(
    () => pool.execute("DELETE FROM staff_sessions WHERE token_hash = ?", [tokenHash]),
    () => {
      memory.delete(tokenHash);
    }
  );
}

module.exports = { save, isActive, revoke, hashSid, withTable };
