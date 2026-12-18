/**
 * Adds the meal-plan tables to the hosted database.
 * Existing rows are counted before and after. The script refuses to run
 * unless --confirm-production is present and a verified backup matches this
 * database. It does not drop, replace, or delete existing data.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mysql = require("mysql2/promise");
const {
  BUSINESS_TABLES,
  NEW_TABLES,
  assessProductionRun,
  applyAll,
  databaseMark,
  listTables,
  tableCounts,
} = require("../lib/productionMigration");
const { applySimplePortal } = require("../config/simplePortalSchema");

function loadEnv(file) {
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 0) continue;
    env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
  }
  return env;
}

function manifestPath() {
  const arg = process.argv.find((item) => item.startsWith("--backup="));
  return arg ? arg.slice("--backup=".length) : "";
}

function countsMatch(before, after, names) {
  return names.every((name) => Object.prototype.hasOwnProperty.call(before, name) && before[name] === after[name]);
}

async function main() {
  const backupFile = manifestPath();
  if (!backupFile || !fs.existsSync(backupFile)) {
    throw new Error("Pass --backup=<verified-manifest.json>.");
  }
  const manifest = JSON.parse(fs.readFileSync(backupFile, "utf8"));
  const sqlFile = backupFile.replace(/\.json$/i, ".sql");
  const sqlBytes = fs.existsSync(sqlFile) ? fs.readFileSync(sqlFile) : Buffer.alloc(0);
  const backupVerified = Boolean(
    manifest.verified &&
    manifest.sha256 &&
    sqlBytes.length === Number(manifest.bytes) &&
    crypto.createHash("sha256").update(sqlBytes).digest("hex") === manifest.sha256 &&
    !sqlBytes.includes(Buffer.from("DROP TABLE")) &&
    !sqlBytes.includes(Buffer.from("DROP DATABASE"))
  );
  const env = loadEnv(path.join(__dirname, "../.env"));
  const decision = assessProductionRun({
    confirmProduction: process.argv.includes("--confirm-production"),
    backupVerified,
    host: env.DB_HOST,
    localFlag: env.NATUREFIT_LOCAL,
    sameDatabase: manifest.databaseMark === databaseMark(env.DB_NAME),
  });
  if (!decision.ok) throw new Error(decision.reason);

  const connection = await mysql.createConnection({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    multipleStatements: false,
    ssl: env.DB_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });
  try {
    const beforeTables = await listTables(connection);
    for (const name of BUSINESS_TABLES) {
      if (!beforeTables.includes(name)) throw new Error(`${name} is missing. Nothing was changed.`);
    }
    const before = await tableCounts(connection, beforeTables);
    for (const name of BUSINESS_TABLES) {
      if (before[name] !== manifest.tables[name]) {
        throw new Error(`${name} changed after the backup. Nothing was changed.`);
      }
    }
    await applyAll(connection);
    await applySimplePortal(connection);
    const afterTables = await listTables(connection);
    const after = await tableCounts(connection, beforeTables);
    if (!countsMatch(before, after, beforeTables)) {
      throw new Error("Existing table counts changed. Review the backup before any further action.");
    }
    const missing = NEW_TABLES.filter((name) => !afterTables.includes(name));
    if (missing.length) throw new Error(`Migration incomplete. Missing: ${missing.join(", ")}`);
    console.log(`Production migration added ${NEW_TABLES.length} tables.`);
    for (const name of BUSINESS_TABLES) console.log(`${name}: ${after[name]}`);
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Migration refused: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { countsMatch };
