const crypto = require("crypto");
const { statements: portalStatements } = require("../config/portalSchema");
const { statements: subscriptionStatements } = require("../config/subscriptionSchema");
const { statements: staffStatements } = require("../config/staffSessionSchema");
const { applyBaseSchema } = require("../config/baseSchema");
const { applyPhase4 } = require("../config/phase4Schema");
const { applyMenuSchema } = require("../config/menuSchema");
const { applyPhase6 } = require("../config/phase6Schema");
const { applyPhase7 } = require("../config/phase7Schema");

const BUSINESS_TABLES = ["contact_messages", "customers", "customer_profiles", "meal_inquiries"];

const NEW_TABLES = [
  "customer_auth",
  "customer_login_tokens",
  "meal_subscriptions",
  "subscription_deliveries",
  "subscription_payments",
  "subscription_audit",
  "staff_sessions",
  "request_limits",
  "delivery_settings",
  "subscription_pauses",
  "address_change_requests",
  "menu_dishes",
  "weekly_menus",
  "menu_assignments",
  "menu_requests",
  "renewal_requests",
  "reminder_settings",
  "reminder_dispatches",
];

function forbiddenSql(sql) {
  const text = String(sql || "");
  if (/;\s*\S/.test(text)) return "Multiple SQL statements were refused.";
  if (/^\s*(DROP|TRUNCATE|DELETE|UPDATE|REPLACE|GRANT|REVOKE|CREATE\s+USER|ALTER\s+USER)\b/i.test(text)) {
    return "A destructive or privilege statement was refused.";
  }
  if (/\b(DROP\s+DATABASE|DROP\s+TABLE|TRUNCATE\s+TABLE)\b/i.test(text)) {
    return "A destructive statement was refused.";
  }
  return "";
}

function guard(connection) {
  async function check(sql) {
    const reason = forbiddenSql(sql);
    if (reason) throw new Error(reason);
  }
  return {
    query(sql, params) {
      return check(sql).then(() => connection.query(sql, params));
    },
    execute(sql, params) {
      return check(sql).then(() => connection.execute(sql, params));
    },
  };
}

function assessProductionRun({ confirmProduction, backupVerified, host, localFlag, sameDatabase }) {
  if (!confirmProduction) {
    return { ok: false, reason: "Pass --confirm-production. This migration never runs by itself." };
  }
  if (!backupVerified) {
    return { ok: false, reason: "A verified backup is required before any production change." };
  }
  if (!sameDatabase) {
    return { ok: false, reason: "The backup was not taken from this database. Nothing was changed." };
  }
  if (localFlag === "1") {
    return { ok: false, reason: "The local development switch is on. Nothing was changed." };
  }
  if (!/clever-cloud\.com/i.test(String(host || ""))) {
    return { ok: false, reason: "Production migration only runs against the hosted Clever Cloud database." };
  }
  return { ok: true };
}

function databaseMark(name) {
  return crypto.createHash("sha256").update(String(name || "")).digest("hex");
}

async function applyAll(connection) {
  const safe = guard(connection);
  await applyBaseSchema(safe);
  for (const statement of [...portalStatements, ...subscriptionStatements, ...staffStatements]) {
    await safe.query(statement);
  }
  await applyPhase4(safe);
  await applyMenuSchema(safe);
  await applyPhase6(safe);
  await applyPhase7(safe);
}

async function listTables(connection) {
  const [rows] = await connection.query("SHOW TABLES");
  return rows.map((row) => Object.values(row)[0]).filter((name) => /^[A-Za-z0-9_]+$/.test(name));
}

async function tableCounts(connection, names) {
  const counts = {};
  for (const name of names) {
    if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error("Unexpected table name.");
    const [rows] = await connection.query(`SELECT COUNT(*) AS total FROM \`${name}\``);
    counts[name] = Number(rows[0].total);
  }
  return counts;
}

module.exports = {
  BUSINESS_TABLES,
  NEW_TABLES,
  forbiddenSql,
  guard,
  assessProductionRun,
  databaseMark,
  applyAll,
  listTables,
  tableCounts,
};
