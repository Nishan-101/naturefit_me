const test = require("node:test");
const assert = require("node:assert/strict");
const { app, store, listen, send, cookieFrom, staffPassword, customerPassword } = require("./support/portalHarness");
const { signSession } = require("../config/session");
const { hashPassword } = require("../lib/password");
const portal = require("../models/portalModel");

const LINA = {
  id: 41,
  phone_e164: "+971501112233",
  full_name: "Lina Farouk",
  email: "lina.farouk.example@example.com",
};
const OMAR = {
  id: 42,
  phone_e164: "+971509998877",
  full_name: "Omar Haddad",
  email: "omar.haddad.example@example.com",
};

test("customers cannot change their own password, and a staff-issued password stays isolated", async () => {
  store.customers.push({ ...LINA }, { ...OMAR });
  const server = await listen(app);
  try {
    const blockedPaths = ["/api/portal/password-reset", "/api/portal/password-request", "/api/portal/password"];
    for (const path of blockedPaths) {
      const blocked = await send(server, "POST", path, {
        body: { countryCode: "971", nationalNumber: "0501112233", password: customerPassword, token: "unused" },
      });
      assert.equal(blocked.status, 403);
      assert.match(blocked.json.message, /WhatsApp/);
    }

    await portal.savePassword(LINA.id, await hashPassword(customerPassword));
    const invalid = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: "wrong-password-20" },
    });
    assert.equal(invalid.status, 401);

    const valid = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: customerPassword },
    });
    assert.equal(valid.status, 200);
    const customerCookie = cookieFrom(valid.headers);
    const me = await send(server, "GET", "/api/portal/me", { cookie: customerCookie });
    assert.equal(me.status, 200);
    assert.equal(me.json.customer.fullName, "Lina Farouk");
    assert.equal(me.json.customer.id, LINA.id);

    const previous = customerCookie;
    await portal.savePassword(LINA.id, await hashPassword(`reset-${customerPassword}`));
    const afterReset = await send(server, "GET", "/api/portal/me", { cookie: previous });
    assert.equal(afterReset.status, 401);
    const rotated = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: `reset-${customerPassword}` },
    });
    assert.equal(rotated.status, 200);

    const signedIn = cookieFrom(rotated.headers);
    for (const path of ["/api/portal/assistant", "/api/portal/renewals", "/api/portal/pause", "/api/portal/menu-requests"]) {
      const blocked = await send(server, "POST", path, { cookie: signedIn, body: { question: "hello" } });
      assert.equal(blocked.status, 403);
    }
    const menuBlocked = await send(server, "GET", "/api/portal/menu", { cookie: signedIn });
    assert.equal(menuBlocked.status, 403);

    const otherId = await send(server, "GET", "/api/portal/me?id=42", { cookie: signedIn });
    assert.equal(otherId.status, 200);
    assert.equal(otherId.json.customer.fullName, "Lina Farouk");
    assert.notEqual(otherId.json.customer.id, OMAR.id);

    const staffBlocked = await send(server, "GET", "/api/admin/customers", { cookie: customerCookie });
    assert.equal(staffBlocked.status, 401);

    const staff = await send(server, "POST", "/api/admin/login", { body: { password: staffPassword } });
    assert.equal(staff.status, 200);
    const staffCookie = cookieFrom(staff.headers);
    for (const path of ["/api/admin/kitchen", "/api/admin/menus", "/api/admin/renewals", "/api/admin/dishes"]) {
      const removed = await send(server, "GET", path, { cookie: staffCookie });
      assert.equal(removed.status, 410);
    }
    const reminder = await send(server, "POST", "/api/admin/renewals/reminders/send", { cookie: staffCookie, body: {} });
    assert.equal(reminder.status, 410);
    const portalBlocked = await send(server, "GET", "/api/portal/me", { cookie: staffCookie });
    assert.equal(portalBlocked.status, 401);

    const expiredSession = signSession({ sub: LINA.id, role: "customer", sv: 1, exp: Date.now() - 1000 });
    const old = await send(server, "GET", "/api/portal/me", { cookie: `nf_customer=${encodeURIComponent(expiredSession)}` });
    assert.equal(old.status, 401);

    const loggedOut = await send(server, "POST", "/api/portal/logout", { cookie: cookieFrom(rotated.headers) });
    assert.equal(loggedOut.status, 200);
    assert.match(String(loggedOut.headers["set-cookie"]), /Max-Age=0/i);
    const afterLogout = await send(server, "GET", "/api/portal/me", { cookie: cookieFrom(rotated.headers) });
    assert.equal(afterLogout.status, 401);

    process.env.ENABLE_CUSTOMER_PORTAL = "false";
    const switchedOff = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: `reset-${customerPassword}` },
    });
    assert.equal(switchedOff.status, 503);
    process.env.ENABLE_CUSTOMER_PORTAL = "true";
  } finally {
    process.env.ENABLE_CUSTOMER_PORTAL = "true";
    server.close();
  }
});
