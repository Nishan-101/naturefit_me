const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { passwordError, hashPassword, verifyPassword } = require("../lib/password");
const { hashToken, portalEnabled } = require("../lib/portalToken");

test("portal passwords are hashed and checked without keeping the original", async () => {
  assert.match(passwordError("short"), /10 and 72/);
  assert.equal(passwordError("a-long-password"), "");
  const stored = await hashPassword("a-long-password");
  assert.equal(stored.includes("a-long-password"), false);
  assert.equal(await verifyPassword("a-long-password", stored), true);
  assert.equal(await verifyPassword("another-password", stored), false);
});

test("portal email tokens are stored as a hash", () => {
  const first = hashToken("one-time-link");
  assert.equal(first, hashToken("one-time-link"));
  assert.notEqual(first, hashToken("other-link"));
  assert.equal(first.length, 64);
});

test("the footer link opens the portal and the dashboard stays unfinished", () => {
  const root = path.join(__dirname, "..", "..", "frontend");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const portal = fs.readFileSync(path.join(root, "portal.html"), "utf8");
  assert.match(index, /<h4>Portals<\/h4>\s*<a href="portal\.html"><i class="fa-solid fa-user" aria-hidden="true"><\/i> Customer Portal<\/a>\s*<a href="admin\.html"><i class="fa-solid fa-shield-halved" aria-hidden="true"><\/i> Staff Portal<\/a>/);
  assert.equal(/<h4>Explore<\/h4>[\s\S]*?<h4>Order On<\/h4>/.exec(index)[0].includes("portal.html"), false);
  assert.match(portal, /id="homeCard" hidden/);
  assert.match(portal, /id="loginCard"/);
  assert.equal(portal.includes("Pay Now"), false);
  assert.match(portal, /https:\/\/wa\.me\/971502483083/);
  assert.match(portal, /Not available yet/);
  assert.equal(/\b\d+\s+meals\b/i.test(portal), false);
});

test("customer portal tables are not created during normal server startup", () => {
  const root = path.join(__dirname, "..");
  const db = fs.readFileSync(path.join(root, "config/db.js"), "utf8");
  const server = fs.readFileSync(path.join(root, "server.js"), "utf8");
  const schema = fs.readFileSync(path.join(root, "config/portalSchema.js"), "utf8");
  assert.equal(db.includes("customer_auth"), false);
  assert.equal(server.includes("ensurePortalTables"), false);
  assert.equal(server.includes("portalSchema"), false);
  assert.equal(schema.includes("pool"), false);
  const previous = process.env.ENABLE_CUSTOMER_PORTAL;
  const previousNode = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  delete process.env.ENABLE_CUSTOMER_PORTAL;
  assert.equal(portalEnabled(), false);
  process.env.NODE_ENV = "production";
  assert.equal(portalEnabled(), true);
  process.env.ENABLE_CUSTOMER_PORTAL = "false";
  assert.equal(portalEnabled(), false);
  process.env.ENABLE_CUSTOMER_PORTAL = "true";
  assert.equal(portalEnabled(), true);
  process.env.NODE_ENV = previousNode;
  if (previous === undefined) delete process.env.ENABLE_CUSTOMER_PORTAL;
  else process.env.ENABLE_CUSTOMER_PORTAL = previous;
});
