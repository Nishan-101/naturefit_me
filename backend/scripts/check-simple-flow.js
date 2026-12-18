/**
 * Exercises the simplified portals on a temporary MySQL at 127.0.0.1:3309.
 * It does not open port 3307, naturefit_portal_dev, or the hosted database.
 * Pass --hold to keep the preview server running after the checks pass.
 */

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn, execFile } = require("child_process");

const PORT = 3309;
const DATABASE = "naturefit_simple_check";
const BASEDIR = "C:\\Program Files\\MySQL\\MySQL Server 8.0";
const HOLD = process.argv.includes("--hold");
const PREVIEW_PORT = 5000;

process.env.DB_HOST = "127.0.0.1";
process.env.DB_PORT = String(PORT);
process.env.DB_USER = "root";
process.env.DB_PASSWORD = "";
process.env.DB_NAME = DATABASE;
process.env.NODE_ENV = "test";
process.env.NATUREFIT_LOCAL = "";
process.env.SESSION_SECRET = crypto.randomBytes(24).toString("hex");
process.env.ADMIN_PASSWORD = "preview-staff-password";
process.env.ENABLE_CUSTOMER_PORTAL = "true";
process.env.STAFF_SESSION_STORE = "memory";
process.env.RATE_LIMIT_STORE = "memory";
process.env.CLIENT_ORIGIN = "http://127.0.0.1:5000";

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
        const mysql = require("mysql2/promise");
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

function send(server, method, requestPath, { body, cookie } = {}) {
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: requestPath,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = {};
          try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
          resolve({ status: res.statusCode, json, headers: res.headers });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function cookieFrom(headers) {
  const raw = headers["set-cookie"];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first ? first.split(";")[0] : "";
}

async function stopMysql(server, dataDir) {
  await new Promise((resolve) => {
    if (!server || server.exitCode != null) resolve();
    else {
      server.once("exit", resolve);
      server.kill();
    }
  });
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
  fs.rmSync(dataDir, { recursive: true, force: true });
}

async function main() {
  if (PORT === 3307 || DATABASE === "naturefit_portal_dev") {
    throw new Error("This check refused to touch the working local database.");
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "naturefit-simple-"));
  await run(["--no-defaults", `--basedir=${BASEDIR}`, `--datadir=${dataDir}`, "--initialize-insecure", "--console"]);
  const mysqlServer = spawn(path.join(BASEDIR, "bin", "mysqld.exe"), [
    "--no-defaults",
    `--basedir=${BASEDIR}`,
    `--datadir=${dataDir}`,
    "--bind-address=127.0.0.1",
    `--port=${PORT}`,
    "--mysqlx=0",
    "--console",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let connection;
  let preview;
  try {
    connection = await waitForDatabase();
    const [host] = await connection.query("SELECT @@port AS port");
    if (Number(host[0].port) !== PORT) throw new Error("Connected to an unexpected MySQL port.");
    await connection.query(`CREATE DATABASE \`${DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.query(`USE \`${DATABASE}\``);
    const { applyAll } = require("../lib/productionMigration");
    const { applySimplePortal } = require("../config/simplePortalSchema");
    await applyAll(connection);
    await applySimplePortal(connection);
    const [slot] = await connection.query(
      `SELECT GENERATION_EXPRESSION FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'meal_subscriptions' AND COLUMN_NAME = 'open_slot'`,
      [DATABASE]
    );
    if (!String(slot[0].GENERATION_EXPRESSION).includes("paused")) {
      throw new Error("A paused plan does not keep the single open-plan slot.");
    }
    await connection.end();
    connection = null;

    const express = require("express");
    const adminRoutes = require("../routes/adminRoutes");
    const portalRoutes = require("../routes/portalRoutes");
    const { errorHandler } = require("../middleware/errorHandler");
    const app = express();
    app.use(express.json());
    app.use("/api/admin", adminRoutes);
    app.use("/api/portal", portalRoutes);
    app.use(express.static(path.join(__dirname, "../../frontend")));
    app.use(errorHandler);
    preview = http.createServer(app);
    await new Promise((resolve) => preview.listen(PREVIEW_PORT, "127.0.0.1", resolve));

    const staffLogin = await send(preview, "POST", "/api/admin/login", { body: { password: process.env.ADMIN_PASSWORD } });
    if (staffLogin.status !== 200) throw new Error(`Staff login returned ${staffLogin.status}.`);
    const staffCookie = cookieFrom(staffLogin.headers);

    const lina = await send(preview, "POST", "/api/admin/ops/customers", {
      cookie: staffCookie,
      body: {
        fullName: "Lina Farouk",
        countryCode: "971",
        nationalNumber: "501112233",
        email: "lina.farouk.example@example.com",
        address: "Example Tower, Al Safa, Dubai",
        allergies: "None recorded",
        diet: "Balanced",
        instructions: "Leave at reception",
      },
    });
    if (lina.status !== 200) throw new Error(`Create customer returned ${lina.status}: ${lina.json.message || ""}`);
    const password = await send(preview, "POST", `/api/admin/ops/customers/${lina.json.customer.id}/password`, {
      cookie: staffCookie,
      body: { password: "preview-customer-password" },
    });
    if (password.status !== 200) throw new Error("Password setup failed.");

    const plan = await send(preview, "POST", "/api/admin/ops/plans", {
      cookie: staffCookie,
      body: {
        customerId: lina.json.customer.id,
        planName: "Office lunch",
        startDate: "2026-12-21",
        totalMeals: 20,
        mealsPerDelivery: 2,
        weekdays: ["mon", "wed", "fri"],
        originalPrice: "1000.00",
        discount: "50.00",
        deliveryTime: "12:00-14:00",
        address: "Example Tower, Al Safa, Dubai",
        staffNotes: "Internal door code",
      },
    });
    if (plan.status !== 200) throw new Error(`Create plan returned ${plan.status}: ${plan.json.message || ""}`);
    if (plan.json.plan.purchasedDays !== 10) throw new Error("Twenty meals at two per day should be ten delivery days.");
    const deliveries = plan.json.plan.deliveries;
    for (let index = 0; index < 3; index += 1) {
      const confirmed = await send(preview, "POST", `/api/admin/ops/deliveries/${deliveries[index].id}/status`, {
        cookie: staffCookie,
        body: { status: "delivered" },
      });
      if (confirmed.status !== 200) throw new Error(`Delivery confirm returned ${confirmed.status}: ${confirmed.json.message || ""}`);
    }
    const after = await send(preview, "GET", `/api/admin/ops/plans?customerId=${lina.json.customer.id}`, { cookie: staffCookie });
    const current = after.json.plans[0];
    if (current.deliveredMeals !== 6 || current.remainingMeals !== 14 || current.remainingDays !== 7) {
      throw new Error(`Expected 6 delivered, 14 meals left and 7 days left. Got ${current.deliveredMeals}, ${current.remainingMeals}, ${current.remainingDays}.`);
    }
    const fourth = current.deliveries.find((item) => item.status === "scheduled");
    const duplicate = await send(preview, "POST", `/api/admin/ops/deliveries/${deliveries[0].id}/status`, {
      cookie: staffCookie,
      body: { status: "delivered" },
    });
    if (duplicate.status !== 400) throw new Error("A second confirmation was accepted.");
    const corrected = await send(preview, "POST", `/api/admin/ops/deliveries/${fourth.id}/status`, {
      cookie: staffCookie,
      body: { status: "skipped", reason: "customer away" },
    });
    if (corrected.status !== 200) throw new Error("Skipping a future delivery failed.");
    const skippedView = (await send(preview, "GET", `/api/admin/ops/plans?customerId=${lina.json.customer.id}`, { cookie: staffCookie })).json.plans[0];
    if (skippedView.deliveredMeals !== 6 || skippedView.remainingMeals !== 14) throw new Error("A skipped delivery deducted a meal.");

    const paused = await send(preview, "POST", `/api/admin/ops/plans/${plan.json.plan.id}/pause`, {
      cookie: staffCookie,
      body: { pauseStart: "2026-12-23", resumeOn: "2027-01-04" },
    });
    if (paused.status !== 200) throw new Error(`Pause returned ${paused.status}: ${paused.json.message || ""}`);
    const kept = paused.json.plan.deliveries.filter((item) => item.status === "delivered");
    if (kept.length !== 3 || kept.some((item) => item.deliveryDate > "2026-12-25")) throw new Error("Pause changed a completed delivery.");
    if (!paused.json.plan.pauses.length) throw new Error("The pause period was not recorded.");

    const payment = await send(preview, "POST", `/api/admin/ops/plans/${plan.json.plan.id}/payments`, {
      cookie: staffCookie,
      body: { amount: "200.00", paidOn: "2026-12-18", method: "cash" },
    });
    if (payment.status !== 200) throw new Error(`Payment returned ${payment.status}: ${payment.json.message || ""}`);
    if (payment.json.plan.payment.finalPrice !== "950.00" || payment.json.plan.payment.outstanding !== "750.00" || payment.json.plan.payment.statusLabel !== "Partially Paid") {
      throw new Error("The payment balance was not calculated from the discounted price.");
    }

    const customerLogin = await send(preview, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "501112233", password: "preview-customer-password" },
    });
    if (customerLogin.status !== 200) throw new Error(`Customer login returned ${customerLogin.status}: ${customerLogin.json.message || ""}`);
    const customerCookie = cookieFrom(customerLogin.headers);
    const home = await send(preview, "GET", "/api/portal/home", { cookie: customerCookie });
    const text = JSON.stringify(home.json);
    if (text.includes("Internal door code") || text.includes("staffNotes")) throw new Error("Internal staff notes were sent to the customer.");
    const linaPlan = home.json.home.plans[0];
    if (linaPlan.remainingMeals !== 14 || linaPlan.purchasedMeals !== 20 || linaPlan.mealsPerDelivery !== 2) {
      throw new Error("The customer portal does not show the meal quantities.");
    }
    if (!linaPlan.payment.original || !linaPlan.payment.discount || !linaPlan.startDate || !linaPlan.weekdays.length) {
      throw new Error("The customer portal is missing price, date, or weekday details.");
    }
    const blocked = await send(preview, "POST", `/api/portal/pause`, { cookie: customerCookie, body: { pauseStart: "2026-12-28", resumeOn: "2027-01-11" } });
    if (blocked.status !== 403) throw new Error("A customer was able to pause a plan.");

    const omar = await send(preview, "POST", "/api/admin/ops/customers", {
      cookie: staffCookie,
      body: { fullName: "Omar Haddad", countryCode: "971", nationalNumber: "509998877", email: "omar.haddad.example@example.com" },
    });
    await send(preview, "POST", `/api/admin/ops/customers/${omar.json.customer.id}/password`, {
      cookie: staffCookie,
      body: { password: "preview-customer-password" },
    });
    const omarLogin = await send(preview, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "509998877", password: "preview-customer-password" },
    });
    const omarHome = await send(preview, "GET", "/api/portal/home", { cookie: cookieFrom(omarLogin.headers) });
    if (omarHome.json.home.customer.fullName !== "Omar Haddad" || omarHome.json.home.plans.length !== 0) {
      throw new Error("Omar can see another customer's meal plan.");
    }
    const partial = await send(preview, "POST", "/api/admin/ops/plans", {
      cookie: staffCookie,
      body: {
        customerId: omar.json.customer.id,
        planName: "Short week",
        startDate: "2026-12-21",
        totalMeals: 5,
        mealsPerDelivery: 2,
        weekdays: ["mon"],
        originalPrice: "300.00",
        discount: "0",
      },
    });
    const sizes = partial.json.plan.deliveries.map((item) => item.mealsPlanned).join(",");
    if (sizes !== "2,2,1") throw new Error(`The final delivery was not smaller. Got ${sizes}.`);

    const cancelled = await send(preview, "POST", `/api/admin/ops/plans/${partial.json.plan.id}/cancel`, {
      cookie: staffCookie,
      body: { reason: "replaced with a new plan" },
    });
    if (cancelled.status !== 200) throw new Error("Cancel failed.");
    const renewed = await send(preview, "POST", `/api/admin/ops/plans/${partial.json.plan.id}/renew`, {
      cookie: staffCookie,
      body: {
        planName: "Short week renewed",
        startDate: "2027-01-04",
        totalMeals: 4,
        mealsPerDelivery: 2,
        weekdays: ["mon"],
        originalPrice: "240.00",
        discount: "0",
      },
    });
    if (renewed.status !== 200 || renewed.json.plan.planName !== "Short week renewed") throw new Error("Renewal did not create a new plan.");
    const history = await send(preview, "GET", `/api/admin/ops/plans?customerId=${omar.json.customer.id}`, { cookie: staffCookie });
    if (history.json.plans.length !== 2) throw new Error("Renewal history is missing the cancelled plan.");
    for (const delivery of renewed.json.plan.deliveries) {
      const skipped = await send(preview, "POST", `/api/admin/ops/deliveries/${delivery.id}/status`, {
        cookie: staffCookie,
        body: { status: "skipped", reason: "schedule finished early" },
      });
      if (skipped.status !== 200) throw new Error("Could not skip a delivery while leaving meals unused.");
    }
    const expired = (await send(preview, "GET", `/api/admin/ops/plans?customerId=${omar.json.customer.id}`, { cookie: staffCookie })).json.plans.find((item) => item.id === renewed.json.plan.id);
    if (expired.status !== "expired" || expired.remainingMeals !== 4) {
      throw new Error("An unfinished plan with no deliveries left was not marked expired.");
    }

    const mysql = require("mysql2/promise");
    const legacy = await mysql.createConnection({ host: "127.0.0.1", port: PORT, user: "root", password: "", database: DATABASE });
    await legacy.execute("INSERT INTO customers (phone_e164, full_name, email, meal_portal) VALUES ('+971500000001', 'Legacy Contact', 'legacy@example.com', 0)");
    await legacy.end();
    const listed = await send(preview, "GET", "/api/admin/ops/customers", { cookie: staffCookie });
    if ((listed.json.customers || []).some((item) => item.fullName === "Legacy Contact")) {
      throw new Error("A legacy website contact appeared in the active customer list.");
    }
    const dash = await send(preview, "GET", "/api/admin/ops/dashboard", { cookie: staffCookie });
    if (Number(dash.json.dashboard.totalCustomers) !== 2) throw new Error("The active customer count included a legacy contact.");

    const page = await send(preview, "GET", "/index.html");
    if (!String(page.json.raw || "").includes("portal.html") || !String(page.json.raw || "").includes("admin.html")) {
      throw new Error("The public homepage no longer links both portals.");
    }
    console.log("Isolated portal checks passed on 127.0.0.1:3309.");
    console.log("Preview http://127.0.0.1:5000/  portal http://127.0.0.1:5000/portal.html  staff http://127.0.0.1:5000/admin.html");
    console.log("Preview staff password: preview-staff-password");
    console.log("Preview customer password for 501112233 and 509998877: preview-customer-password");
    if (HOLD) {
      console.log("Preview ready. Leave this process running.");
      await new Promise(() => {});
    }
  } finally {
    if (!HOLD) {
      if (preview) await new Promise((resolve) => preview.close(resolve));
      if (connection) await connection.end().catch(() => {});
      await stopMysql(mysqlServer, dataDir);
    }
  }
}

main().catch(async (error) => {
  console.error(`Simple portal check failed: ${error.message}`);
  process.exit(1);
});
