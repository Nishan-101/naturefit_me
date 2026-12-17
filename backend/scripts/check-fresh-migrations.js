/**
 * Starts a temporary MySQL on 127.0.0.1:3308, applies every schema, then removes it.
 * It does not open port 3307 or naturefit_portal_dev.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const mysql = require("mysql2/promise");
const { applyBaseSchema } = require("../config/baseSchema");
const { statements: portalStatements } = require("../config/portalSchema");
const { statements: subscriptionStatements } = require("../config/subscriptionSchema");
const { statements: staffStatements } = require("../config/staffSessionSchema");
const { applyPhase4 } = require("../config/phase4Schema");
const { applyMenuSchema } = require("../config/menuSchema");
const { applyPhase6 } = require("../config/phase6Schema");
const { applyPhase7 } = require("../config/phase7Schema");

const DATABASE = "naturefit_phase8_check";
const PORT = 3308;
const BASEDIR = "C:\\Program Files\\MySQL\\MySQL Server 8.0";
const REQUIRED = [
  "contact_messages",
  "customers",
  "customer_profiles",
  "meal_inquiries",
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

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(BASEDIR, "bin", "mysqld.exe"), args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("exit", (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(output.slice(-500) || `mysqld exited ${code}`));
    });
  });
}

function waitForDatabase() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const connection = await mysql.createConnection({
          host: "127.0.0.1",
          port: PORT,
          user: "root",
          password: "",
          multipleStatements: false,
        });
        clearInterval(timer);
        resolve(connection);
      } catch (error) {
        if (Date.now() - started > 40000) {
          clearInterval(timer);
          reject(error);
        }
      }
    }, 500);
  });
}

async function main() {
  if (PORT === 3307 || DATABASE === "naturefit_portal_dev") {
    throw new Error("Fresh migration check refused because it would touch the working local database.");
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "naturefit-phase8-"));
  await run(["--no-defaults", `--basedir=${BASEDIR}`, `--datadir=${dataDir}`, "--initialize-insecure", "--console"]);
  const server = spawn(path.join(BASEDIR, "bin", "mysqld.exe"), [
    "--no-defaults",
    `--basedir=${BASEDIR}`,
    `--datadir=${dataDir}`,
    "--bind-address=127.0.0.1",
    `--port=${PORT}`,
    "--mysqlx=0",
    "--console",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let connection;
  try {
    connection = await waitForDatabase();
    const [host] = await connection.query("SELECT @@hostname AS host, @@port AS port");
    if (Number(host[0].port) !== PORT) throw new Error("Connected to an unexpected MySQL port.");
    await connection.query(`CREATE DATABASE \`${DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.query(`USE \`${DATABASE}\``);
    await applyBaseSchema(connection);
    for (const statement of [...portalStatements, ...subscriptionStatements, ...staffStatements]) {
      await connection.query(statement);
    }
    await applyPhase4(connection);
    await applyMenuSchema(connection);
    await applyPhase6(connection);
    await applyPhase7(connection);
    const [tables] = await connection.query("SHOW TABLES");
    const names = tables.map((row) => Object.values(row)[0]);
    const missing = REQUIRED.filter((name) => !names.includes(name));
    if (missing.length) throw new Error(`Missing tables: ${missing.join(", ")}`);
    const [slots] = await connection.query(
      `SELECT COLUMN_NAME, GENERATION_EXPRESSION
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'meal_subscriptions' AND COLUMN_NAME IN ('open_slot','queue_slot')`,
      [DATABASE]
    );
    const openSlot = slots.find((row) => row.COLUMN_NAME === "open_slot");
    const queueSlot = slots.find((row) => row.COLUMN_NAME === "queue_slot");
    if (!openSlot || !String(openSlot.GENERATION_EXPRESSION).includes("pending") || String(openSlot.GENERATION_EXPRESSION).includes("queued")) {
      throw new Error("The one-open subscription rule was not limited to pending and active plans.");
    }
    if (!queueSlot || !String(queueSlot.GENERATION_EXPRESSION).includes("queued")) {
      throw new Error("The queued renewal slot was not created.");
    }
    console.log(`Fresh temporary database on 127.0.0.1:${PORT} has ${names.length} tables. The one-open rule and queued slot are present.`);
  } finally {
    if (connection) await connection.end().catch(() => {});
    await new Promise((resolve) => {
      if (server.exitCode != null) resolve();
      else {
        server.once("exit", resolve);
        server.kill();
      }
    });
    const { execFile } = require("child_process");
    const listed = await new Promise((resolve) => {
      execFile("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name = 'mysqld.exe'\" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress"], (error, stdout) => {
        resolve(error ? "" : stdout);
      });
    });
    const rows = listed.trim() ? JSON.parse(listed) : [];
    const extras = (Array.isArray(rows) ? rows : [rows]).filter((row) => row && String(row.CommandLine || "").includes(dataDir));
    for (const row of extras) {
      try { process.kill(row.ProcessId); } catch (error) { /* already stopped */ }
    }
    if (extras.length) await new Promise((resolve) => setTimeout(resolve, 1500));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.rmSync(dataDir, { recursive: true, force: true });
        break;
      } catch (error) {
        if (attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    console.log("Temporary MySQL has been stopped and its files removed.");
  }
}

main().catch((error) => {
  console.error(`Fresh migration check failed: ${error.message}`);
  process.exit(1);
});
