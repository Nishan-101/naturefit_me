const { pool } = require("../config/db");

async function findAuth(customerId) {
  const [rows] = await pool.execute(
    "SELECT customer_id, password_hash, session_version FROM customer_auth WHERE customer_id = ? LIMIT 1",
    [customerId]
  );
  return rows[0] || null;
}

async function bumpSession(customerId) {
  await pool.execute("UPDATE customer_auth SET session_version = session_version + 1 WHERE customer_id = ?", [customerId]);
}

async function savePassword(customerId, passwordHash) {
  await pool.execute(
    `INSERT INTO customer_auth (customer_id, password_hash) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), session_version = session_version + 1`,
    [customerId, passwordHash]
  );
}

async function clearUnusedTokens(customerId) {
  await pool.execute("DELETE FROM customer_login_tokens WHERE customer_id = ? AND used_at IS NULL", [customerId]);
}

async function saveToken(customerId, tokenHash) {
  await pool.execute(
    "INSERT INTO customer_login_tokens (customer_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))",
    [customerId, tokenHash]
  );
}

async function findOpenToken(tokenHash) {
  const [rows] = await pool.execute(
    `SELECT id, customer_id, expires_at, used_at
     FROM customer_login_tokens
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
     LIMIT 1`,
    [tokenHash]
  );
  return rows[0] || null;
}

async function markTokenUsed(id) {
  await pool.execute("UPDATE customer_login_tokens SET used_at = NOW() WHERE id = ? AND used_at IS NULL", [id]);
}

module.exports = { findAuth, bumpSession, savePassword, clearUnusedTokens, saveToken, findOpenToken, markTokenUsed };
