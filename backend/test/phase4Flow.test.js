const crypto = require("crypto");
const staffPassword = `staff-${crypto.randomBytes(12).toString("hex")}`;
process.env.DB_HOST = "127.0.0.1";
process.env.DB_PORT = "3306";
process.env.DB_USER = "staging";
process.env.DB_PASSWORD = `db-${crypto.randomBytes(8).toString("hex")}`;
process.env.DB_NAME = "naturefit_staging";
process.env.SESSION_SECRET = crypto.randomBytes(24).toString("hex");
process.env.ADMIN_PASSWORD = staffPassword;
process.env.ENABLE_CUSTOMER_PORTAL = "true";
process.env.NODE_ENV = "test";
process.env.RESEND_API_KEY = "";
process.env.STAFF_SESSION_STORE = "memory";
process.env.RATE_LIMIT_STORE = "memory";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("http");
const portalModel = require("../models/portalModel");
const customers = require("../models/customerModel");
const { createSubscriptionService } = require("../lib/subscriptionService");
const { setSubscriptionService } = require("../lib/subscriptionRuntime");
const { createMemoryStore } = require("./support/subscriptionMemory");
const { signSession } = require("../config/session");
const adminRoutes = require("../routes/adminRoutes");
const portalRoutes = require("../routes/portalRoutes");
const { errorHandler } = require("../middleware/errorHandler");

const LINA = { id: 41, fullName: "Lina Farouk", phone: "+971501112233", email: "lina.farouk.example@example.com" };
const OMAR = { id: 42, fullName: "Omar Haddad", phone: "+971509998877", email: "omar.haddad.example@example.com" };
const clock = { current: new Date("2026-03-01T08:00:00Z") };

portalModel.findAuth = async () => ({ session_version: 1 });
customers.findCustomerById = async (id) => {
  const row = [LINA, OMAR].find((item) => item.id === Number(id));
  if (!row) return null;
  return { id: row.id, full_name: row.fullName, phone_e164: row.phone, email: row.email };
};
const memory = createMemoryStore([LINA, OMAR]);
setSubscriptionService(
  createSubscriptionService(memory, {
    now: () => clock.current,
    today: () => "2026-03-01",
  })
);

const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use("/api/portal", portalRoutes);
app.use(errorHandler);

function listen() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function send(server, method, path, { body, cookie } = {}) {
  const payload = body ? JSON.stringify(body) : null;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path,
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
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            json = { raw: text };
          }
          resolve({ status: res.statusCode, json, headers: res.headers });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function customerCookie(id) {
  const token = signSession({ sub: id, role: "customer", sv: 1, exp: Date.now() + 60 * 60 * 1000 });
  return `nf_customer=${encodeURIComponent(token)}`;
}

function cookieFrom(headers) {
  const raw = headers["set-cookie"];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first.split(";")[0];
}

test("pauses keep unused meals and late changes wait for staff", async () => {
  const server = await listen();
  try {
    const staffLogin = await send(server, "POST", "/api/admin/login", { body: { password: staffPassword } });
    const staffCookie = cookieFrom(staffLogin.headers);
    assert.ok(staffCookie.startsWith("nf_staff="));
    const linaCookie = customerCookie(LINA.id);
    const both = `${staffCookie}; ${linaCookie}`;

    const created = await send(server, "POST", "/api/admin/subscriptions", {
      cookie: staffCookie,
      body: {
        customerId: LINA.id,
        planCode: "fat-loss",
        mealsPerDelivery: 2,
        deliveryDayCount: 4,
        weekdays: ["mon"],
        startDate: "2026-03-02",
        priceAed: "1000.00",
        payment: { amountAed: "1000.00", paidOn: "2026-03-01", method: "cash", status: "paid" },
      },
    });
    assert.equal(created.status, 201);
    const subscriptionId = created.json.subscription.id;
    await send(server, "POST", `/api/admin/subscriptions/${subscriptionId}/activate`, { cookie: staffCookie, body: {} });

    const paused = await send(server, "POST", "/api/portal/pause", {
      cookie: linaCookie,
      body: { pauseStart: "2026-03-09", resumeOn: "2026-03-23" },
    });
    assert.equal(paused.status, 200);
    const afterPause = paused.json.subscription;
    assert.equal(afterPause.purchasedMeals, 8);
    assert.equal(afterPause.deliveredMeals, 0);
    assert.equal(afterPause.remainingMeals, 8);
    assert.equal(afterPause.completionDate, "2026-04-06");
    assert.equal(afterPause.pause.status, "active");
    assert.equal(afterPause.pause.mealsMoved, 4);
    assert.deepEqual(
      afterPause.deliveries.map((item) => item.date),
      ["2026-03-02", "2026-03-23", "2026-03-30", "2026-04-06"]
    );

    const duplicate = await send(server, "POST", "/api/portal/pause", {
      cookie: linaCookie,
      body: { pauseStart: "2026-03-23", resumeOn: "2026-04-06" },
    });
    assert.equal(duplicate.status, 409);

    const first = afterPause.deliveries[0];
    const confirmed = await send(server, "POST", `/api/admin/subscriptions/${subscriptionId}/deliveries/${first.id}/confirm`, {
      cookie: staffCookie,
      body: {},
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.json.subscription.deliveredMeals, 2);
    assert.equal(confirmed.json.subscription.remainingMeals, 6);
    const again = await send(server, "POST", `/api/admin/subscriptions/${subscriptionId}/deliveries/${first.id}/confirm`, {
      cookie: staffCookie,
      body: {},
    });
    assert.equal(again.status, 409);

    const resumed = await send(server, "POST", "/api/portal/resume", { cookie: linaCookie, body: { resumeOn: "2026-03-16" } });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.json.subscription.deliveredMeals, 2);
    assert.equal(resumed.json.subscription.remainingMeals, 6);
    assert.equal(resumed.json.subscription.completionDate, "2026-03-30");
    assert.equal(resumed.json.subscription.deliveries[0].status, "delivered");
    assert.equal(resumed.json.subscription.deliveries[0].date, "2026-03-02");
    assert.deepEqual(
      resumed.json.subscription.deliveries.map((item) => item.date),
      ["2026-03-02", "2026-03-16", "2026-03-23", "2026-03-30"]
    );

    const address = await send(server, "POST", "/api/portal/address", {
      cookie: linaCookie,
      body: { address: "Example Tower, Al Safa, Dubai", instructions: "Leave at reception" },
    });
    assert.equal(address.status, 200);
    assert.equal(address.json.subscription.address, "Example Tower, Al Safa, Dubai");
    assert.equal(address.json.subscription.pendingAddress, null);

    clock.current = new Date("2026-03-15T15:00:00Z");
    const lateAddress = await send(server, "POST", "/api/portal/address", {
      cookie: linaCookie,
      body: { address: "Example Villa 4, Al Safa, Dubai" },
    });
    assert.equal(lateAddress.status, 200);
    assert.equal(lateAddress.json.subscription.address, "Example Tower, Al Safa, Dubai");
    assert.equal(lateAddress.json.subscription.pendingAddress.status, "pending");
    const approvedAddress = await send(
      server,
      "POST",
      `/api/admin/address-requests/${lateAddress.json.subscription.pendingAddress.id}/approve`,
      { cookie: staffCookie, body: {} }
    );
    assert.equal(approvedAddress.status, 200);
    assert.equal(approvedAddress.json.subscription.address, "Example Villa 4, Al Safa, Dubai");

    const omarPlan = await send(server, "POST", "/api/admin/subscriptions", {
      cookie: staffCookie,
      body: {
        customerId: OMAR.id,
        planCode: "balanced",
        mealsPerDelivery: 2,
        deliveryDayCount: 2,
        weekdays: ["mon"],
        startDate: "2026-03-16",
        priceAed: "400.00",
        payment: { amountAed: "400.00", paidOn: "2026-03-01", method: "cash", status: "paid" },
      },
    });
    assert.equal(omarPlan.status, 201);
    await send(server, "POST", `/api/admin/subscriptions/${omarPlan.json.subscription.id}/activate`, { cookie: staffCookie, body: {} });
    const latePause = await send(server, "POST", "/api/portal/pause", {
      cookie: customerCookie(OMAR.id),
      body: { pauseStart: "2026-03-16", resumeOn: "2026-03-30" },
    });
    assert.equal(latePause.status, 200);
    assert.equal(latePause.json.subscription.pause.status, "pending");
    assert.deepEqual(
      latePause.json.subscription.deliveries.map((item) => item.date),
      ["2026-03-16", "2026-03-23"]
    );
    const approvedPause = await send(server, "POST", `/api/admin/pauses/${latePause.json.subscription.pause.id}/approve`, {
      cookie: staffCookie,
      body: {},
    });
    assert.equal(approvedPause.status, 200);
    assert.equal(approvedPause.json.subscription.purchasedMeals, 4);
    assert.equal(approvedPause.json.subscription.deliveredMeals, 0);
    assert.equal(approvedPause.json.subscription.completionDate, "2026-04-06");

    const isolated = await send(server, "GET", "/api/portal/plan", { cookie: customerCookie(OMAR.id) });
    assert.equal(isolated.json.subscription.customerId, OMAR.id);
    const linaView = await send(server, "GET", "/api/portal/plan", { cookie: linaCookie });
    assert.equal(linaView.json.subscription.customerId, LINA.id);
    assert.equal(linaView.json.subscription.history[0].date, "2026-03-02");
    assert.ok(linaView.json.subscription.calendar.length >= 4);

    const pauses = await send(server, "GET", "/api/admin/pauses", { cookie: both });
    assert.equal(pauses.status, 200);
    assert.ok(pauses.json.pauses.some((item) => item.customerName === "Lina Farouk"));
    const portalWhileStaff = await send(server, "GET", "/api/portal/me", { cookie: both });
    assert.equal(portalWhileStaff.status, 200);
    const loggedOut = await send(server, "POST", "/api/admin/logout", { cookie: both, body: {} });
    assert.equal(loggedOut.status, 200);
    const staffGone = await send(server, "GET", "/api/admin/pauses", { cookie: both });
    assert.equal(staffGone.status, 401);
    const customerRemains = await send(server, "GET", "/api/portal/plan", { cookie: both });
    assert.equal(customerRemains.status, 200);
    assert.equal(customerRemains.json.subscription.customerId, LINA.id);
  } finally {
    server.close();
  }
});
