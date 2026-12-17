const crypto = require("crypto");
const staffPassword = `staff-${crypto.randomBytes(12).toString("hex")}`;
const customerPassword = `customer-${crypto.randomBytes(12).toString("hex")}`;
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

const express = require("express");
const http = require("http");
const customers = require("../../models/customerModel");
const portal = require("../../models/portalModel");
const mailer = require("../../config/mailer");

const store = {
  customers: [],
  auth: new Map(),
  tokens: [],
  emails: [],
  nextTokenId: 1,
};

customers.findCustomerByPhone = async (phone) => store.customers.find((item) => item.phone_e164 === phone) || null;
customers.findCustomerById = async (id) => store.customers.find((item) => item.id === Number(id)) || null;
customers.touchLogin = async () => {};
portal.findAuth = async (id) => store.auth.get(Number(id)) || null;
portal.savePassword = async (id, passwordHash) => {
  const current = store.auth.get(Number(id));
  store.auth.set(Number(id), {
    customer_id: Number(id),
    password_hash: passwordHash,
    session_version: current ? current.session_version + 1 : 1,
  });
};
portal.bumpSession = async (id) => {
  const current = store.auth.get(Number(id));
  if (current) current.session_version += 1;
};
portal.clearUnusedTokens = async (id) => {
  store.tokens = store.tokens.filter((item) => item.customer_id !== Number(id) || item.used_at);
};
portal.saveToken = async (id, tokenHash) => {
  store.tokens.push({
    id: store.nextTokenId++,
    customer_id: Number(id),
    token_hash: tokenHash,
    expires_at: new Date(Date.now() + 30 * 60 * 1000),
    used_at: null,
  });
};
portal.findOpenToken = async (tokenHash) =>
  store.tokens.find((item) => item.token_hash === tokenHash && !item.used_at && new Date(item.expires_at) > new Date()) || null;
portal.markTokenUsed = async (id) => {
  const row = store.tokens.find((item) => item.id === id);
  if (row && !row.used_at) row.used_at = new Date();
};
mailer.sendPortalSetupEmail = async (message) => {
  store.emails.push(message);
  return { id: "staging-test-email" };
};

const portalRoutes = require("../../routes/portalRoutes");
const adminRoutes = require("../../routes/adminRoutes");
const { errorHandler } = require("../../middleware/errorHandler");

const app = express();
app.use(express.json());
app.use("/api/portal", portalRoutes);
app.use("/api/admin", adminRoutes);
app.use(errorHandler);

function listen(application) {
  return new Promise((resolve) => {
    const server = http.createServer(application);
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

function cookieFrom(headers) {
  const raw = headers["set-cookie"];
  if (!raw) return "";
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first.split(";")[0];
}

module.exports = { app, store, listen, send, cookieFrom, staffPassword, customerPassword };
