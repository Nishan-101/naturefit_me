const mysql = require("mysql2/promise");
require("dotenv").config();
const { assertLocalDatabase } = require("../lib/localGuard");
const { applyBaseSchema } = require("./baseSchema");

assertLocalDatabase();

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: true } : undefined,
});

/**
 * Ensures the `contact_messages` table exists.
 * Safe to call on every server start (CREATE TABLE IF NOT EXISTS).
 */
async function initDatabase() {
  const connection = await pool.getConnection();
  try {
    await applyBaseSchema(connection);
    console.log("✅ MySQL: contact, customer, profile, and inquiry tables ready");
  } finally {
    connection.release();
  }
}

async function testConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
    console.log(process.env.NATUREFIT_LOCAL === "1" ? "✅ MySQL: connected to the local development database" : "✅ MySQL: connected");
  } finally {
    connection.release();
  }
}

module.exports = { pool, initDatabase, testConnection };
