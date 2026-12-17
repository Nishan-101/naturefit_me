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
const { createSubscriptionService } = require("../lib/subscriptionService");
const { setSubscriptionService } = require("../lib/subscriptionRuntime");
const { createMemoryStore } = require("./support/subscriptionMemory");
const { signSession } = require("../config/session");
const adminRoutes = require("../routes/adminRoutes");
const portalRoutes = require("../routes/portalRoutes");
const { errorHandler } = require("../middleware/errorHandler");

const LINA = { id: 41, fullName: "Lina Farouk", phone: "+971501112233", email: "lina.farouk.example@example.com" };
const OMAR = { id: 42, fullName: "Omar Haddad", phone: "+971509998877", email: "omar.haddad.example@example.com" };

portalModel.findAuth = async () => ({ session_version: 1 });
const memory = createMemoryStore([LINA, OMAR]);
setSubscriptionService(createSubscriptionService(memory, { today: () => "2026-03-01" }));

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

test("staff record a fictional plan and the customer can only read it", async () => {
  const server = await listen();
  try {
    const staffLogin = await send(server, "POST", "/api/admin/login", { body: { password: staffPassword } });
    assert.equal(staffLogin.status, 200);
    const header = staffLogin.headers["set-cookie"];
    const rawCookie = (Array.isArray(header) ? header[0] : header).split(";")[0];
    assert.ok(rawCookie.startsWith("nf_staff="));

    const denied = await send(server, "POST", "/api/admin/subscriptions", {
      cookie: customerCookie(LINA.id),
      body: { customerId: LINA.id },
    });
    assert.equal(denied.status, 401);

    const found = await send(server, "GET", "/api/admin/subscriptions/search?q=Lina", { cookie: rawCookie });
    assert.equal(found.status, 200);
    assert.equal(found.json.customers[0].fullName, "Lina Farouk");

    const created = await send(server, "POST", "/api/admin/subscriptions", {
      cookie: rawCookie,
      body: {
        customerId: LINA.id,
        planCode: "fat-loss",
        mealsPerDelivery: 3,
        deliveryDayCount: 4,
        totalMeals: 10,
        weekdays: ["mon", "wed"],
        startDate: "2026-03-02",
        priceAed: "1250.00",
        payment: {
          amountAed: "500",
          paidOn: "2026-03-01",
          method: "bank-transfer",
          reference: "NF-1001",
          notes: "Staff note stays internal",
          status: "partial",
        },
      },
    });
    assert.equal(created.status, 201);
    const plan = created.json.subscription;
    assert.equal(plan.planName, "Fat Loss");
    assert.equal(plan.purchasedMeals, 10);
    assert.equal(plan.deliveredMeals, 0);
    assert.equal(plan.remainingMeals, 10);
    assert.equal(plan.completionDate, "2026-03-11");
    assert.deepEqual(plan.deliveries.map((item) => item.mealsPlanned), [3, 3, 3, 1]);
    assert.equal(plan.paymentStatus, "partial");
    assert.equal(plan.payments[0].notes, "Staff note stays internal");

    const early = await send(server, "POST", `/api/admin/subscriptions/${plan.id}/activate`, { cookie: rawCookie, body: {} });
    assert.equal(early.status, 400);

    const duplicate = await send(server, "POST", "/api/admin/subscriptions", {
      cookie: rawCookie,
      body: {
        customerId: LINA.id,
        planCode: "balanced",
        mealsPerDelivery: 2,
        deliveryDayCount: 2,
        weekdays: ["tue"],
        startDate: "2026-03-03",
        priceAed: "800",
      },
    });
    assert.equal(duplicate.status, 409);

    const paid = await send(server, "POST", `/api/admin/subscriptions/${plan.id}/payments`, {
      cookie: rawCookie,
      body: {
        amountAed: "750",
        paidOn: "2026-03-01",
        method: "cash",
        reference: "NF-1002",
        notes: "Balance received",
        status: "paid",
      },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.json.subscription.paymentStatus, "paid");

    const active = await send(server, "POST", `/api/admin/subscriptions/${plan.id}/activate`, { cookie: rawCookie, body: {} });
    assert.equal(active.status, 200);
    assert.equal(active.json.subscription.status, "active");

    const firstDelivery = active.json.subscription.deliveries[0];
    const confirmed = await send(server, "POST", `/api/admin/subscriptions/${plan.id}/deliveries/${firstDelivery.id}/confirm`, {
      cookie: rawCookie,
      body: {},
    });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.json.subscription.deliveredMeals, 3);
    assert.equal(confirmed.json.subscription.remainingMeals, 7);

    const again = await send(server, "POST", `/api/admin/subscriptions/${plan.id}/deliveries/${firstDelivery.id}/confirm`, {
      cookie: rawCookie,
      body: {},
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.subscription, undefined);

    const history = await send(server, "GET", `/api/admin/customers/${LINA.id}/subscriptions`, { cookie: rawCookie });
    assert.equal(history.status, 200);
    assert.equal(history.json.subscriptions[0].remainingMeals, 7);
    assert.equal(history.json.subscriptions[0].audit.some((item) => item.action === "delivery_confirmed"), true);
    assert.equal(history.json.subscriptions[0].audit.some((item) => item.action === "activated"), true);

    const own = await send(server, "GET", `/api/portal/plan?customerId=${OMAR.id}`, { cookie: customerCookie(LINA.id) });
    assert.equal(own.status, 200);
    assert.equal(own.json.subscription.customerId, LINA.id);
    assert.equal(own.json.subscription.purchasedMeals, 10);
    assert.equal(own.json.subscription.remainingMeals, 7);
    assert.equal(own.json.subscription.payments[0].notes, undefined);
    assert.equal(own.json.subscription.upcoming[0].date, "2026-03-04");

    const other = await send(server, "GET", "/api/portal/plan", { cookie: customerCookie(OMAR.id) });
    assert.equal(other.status, 200);
    assert.equal(other.json.subscription, null);

    const staffSeesPortal = await send(server, "GET", "/api/portal/plan", { cookie: rawCookie });
    assert.equal(staffSeesPortal.status, 401);
  } finally {
    server.close();
  }
});
