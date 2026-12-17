/**
 * Reads the hosted database and writes a backup outside the repository.
 * It does not change the database. It refuses to run without --confirm-backup.
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const mysql = require("mysql2/promise");
const { BUSINESS_TABLES, databaseMark, listTables, tableCounts } = require("../lib/productionMigration");

const DUMP = "C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin\\mysqldump.exe";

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

function redact(error, secret) {
  const message = String(error && (error.message || error.code) || "database request failed");
  return secret ? message.split(secret).join("[redacted]") : message;
}

async function connect(env) {
  return mysql.createConnection({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    multipleStatements: false,
    ssl: env.DB_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });
}

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function writeDump(env, destination) {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "naturefit-backup-"));
  const configFile = path.join(configDir, "client.cnf");
  const lines = [
    "[client]",
    `host=${env.DB_HOST}`,
    `port=${env.DB_PORT || 3306}`,
    `user=${env.DB_USER}`,
    `password=${env.DB_PASSWORD}`,
    env.DB_SSL === "true" ? "ssl-mode=REQUIRED" : "ssl-mode=DISABLED",
    "",
  ];
  fs.writeFileSync(configFile, lines.join("\n"), { encoding: "utf8" });
  return new Promise((resolve, reject) => {
    const child = spawn(DUMP, [
      `--defaults-extra-file=${configFile}`,
      "--single-transaction",
      "--skip-lock-tables",
      "--no-tablespaces",
      "--set-gtid-purged=OFF",
      "--column-statistics=0",
      "--skip-add-drop-table",
      `--result-file=${destination}`,
      env.DB_NAME,
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("exit", (code) => {
      fs.rmSync(configDir, { recursive: true, force: true });
      if (code === 0) resolve();
      else reject(new Error(redact({ message: output.slice(-400) || `mysqldump exited ${code}` }, env.DB_PASSWORD)));
    });
  });
}

async function main() {
  if (!process.argv.includes("--confirm-backup")) {
    throw new Error("Pass --confirm-backup. This backup never runs by itself.");
  }
  const env = loadEnv(path.join(__dirname, "../.env"));
  if (!/clever-cloud\.com/i.test(env.DB_HOST || "")) {
    throw new Error("Backup refused because the configured database is not the hosted database.");
  }
  const connection = await connect(env);
  try {
    const tables = await listTables(connection);
    const counts = await tableCounts(connection, tables);
    for (const name of BUSINESS_TABLES) {
      if (!Object.prototype.hasOwnProperty.call(counts, name)) {
        throw new Error(`Backup refused because ${name} is missing.`);
      }
    }
    console.log(`Hosted database is readable. Tables: ${tables.length}.`);
    for (const name of BUSINESS_TABLES) console.log(`${name}: ${counts[name]}`);
    if (!process.argv.includes("--write")) return;

    const directory = path.join(process.env.USERPROFILE || os.homedir(), "naturefit-backups");
    fs.mkdirSync(directory, { recursive: true });
    const base = path.join(directory, `naturefit-${stamp()}`);
    const sqlFile = `${base}.sql`;
    await writeDump(env, sqlFile);
    const bytes = fs.statSync(sqlFile).size;
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(sqlFile)).digest("hex");
    const sql = fs.readFileSync(sqlFile, "utf8");
    if (sql.includes("DROP TABLE") || sql.includes("DROP DATABASE")) {
      fs.rmSync(sqlFile, { force: true });
      throw new Error("Backup was discarded because it contained a drop statement.");
    }
    for (const name of tables) {
      if (!sql.includes(`CREATE TABLE \`${name}\``) && !sql.includes(`CREATE TABLE ${name}`)) {
        throw new Error(`Backup is missing the table definition for ${name}.`);
      }
    }
    const manifest = {
      createdAt: new Date().toISOString(),
      verified: true,
      bytes,
      sha256,
      databaseMark: databaseMark(env.DB_NAME),
      tables: counts,
    };
    const manifestFile = `${base}.json`;
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
    console.log(`Backup verified. Bytes: ${bytes}. Manifest: ${manifestFile}`);
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Backup refused: ${error.message}`);
    process.exit(1);
  });
}
