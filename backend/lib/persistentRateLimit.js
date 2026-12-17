const { rememberMissingTable } = require("./missingTable");

const memoryBuckets = new Map();
const tableState = { tableMissing: false };

function useMemory() {
  return process.env.RATE_LIMIT_STORE === "memory" || process.env.NODE_ENV === "test";
}

function windowStart(windowMs) {
  return new Date(Math.floor(Date.now() / windowMs) * windowMs);
}

function incrementMemory(bucket, windowMs) {
  const start = Math.floor(Date.now() / windowMs) * windowMs;
  const key = `${bucket}:${start}`;
  const hits = (memoryBuckets.get(key) || 0) + 1;
  memoryBuckets.set(key, hits);
  return hits;
}

async function incrementMysql(bucket, windowMs) {
  const { pool } = require("../config/db");
  const start = windowStart(windowMs);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO request_limits (bucket, window_start, hits) VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE hits = hits + 1`,
      [bucket, start]
    );
    const [rows] = await connection.execute(
      "SELECT hits FROM request_limits WHERE bucket = ? AND window_start = ?",
      [bucket, start]
    );
    await connection.execute("DELETE FROM request_limits WHERE window_start < ?", [new Date(start.getTime() - windowMs)]);
    await connection.commit();
    return Number(rows[0].hits);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function incrementOrRemember(bucket, windowMs, readMysql, state = tableState) {
  return rememberMissingTable(state, readMysql, () => incrementMemory(bucket, windowMs));
}

function limit({ name, windowMs, max, message }) {
  return async function rateLimit(req, res, next) {
    try {
      const bucket = `${name}:${req.ip || "local"}`;
      const hits = useMemory()
        ? incrementMemory(bucket, windowMs)
        : await incrementOrRemember(bucket, windowMs, () => incrementMysql(bucket, windowMs));
      if (hits > max) {
        res.status(429).json(message);
        return;
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { limit, incrementOrRemember };
