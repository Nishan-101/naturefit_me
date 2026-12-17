const test = require("node:test");
const assert = require("node:assert/strict");
const { app, store, listen, send, cookieFrom, staffPassword, customerPassword } = require("./support/portalHarness");
const { hashToken } = require("../lib/portalToken");
const { signSession } = require("../config/session");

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

function tokenFrom(link) {
  return new URL(link).searchParams.get("token");
}

test("fictional customers can activate, reset, and stay isolated from staff", async () => {
  store.customers.push({ ...LINA }, { ...OMAR });
  const server = await listen(app);
  try {
    const setup = await send(server, "POST", "/api/portal/password-reset", {
      body: { countryCode: "971", nationalNumber: "0501112233" },
    });
    assert.equal(setup.status, 200);
    assert.equal(store.emails.length, 1);
    assert.equal(store.emails[0].to, LINA.email);
    assert.match(store.emails[0].link, /portal\.html\?token=/);
    const firstToken = tokenFrom(store.emails[0].link);

    const unknown = await send(server, "POST", "/api/portal/password-reset", {
      body: { countryCode: "971", nationalNumber: "0500000000" },
    });
    assert.equal(unknown.status, 200);
    assert.equal(store.emails.length, 1);

    const replaced = await send(server, "POST", "/api/portal/password-request", {
      body: { countryCode: "971", nationalNumber: "501112233" },
    });
    assert.equal(replaced.status, 200);
    assert.equal(store.emails.length, 2);
    const activeToken = tokenFrom(store.emails[1].link);
    assert.notEqual(activeToken, firstToken);

    const stale = await send(server, "POST", "/api/portal/password", {
      body: { token: firstToken, password: customerPassword },
    });
    assert.equal(stale.status, 400);

    store.tokens.push({
      id: 900,
      customer_id: LINA.id,
      token_hash: hashToken("expired-link"),
      expires_at: new Date(Date.now() - 60 * 1000),
      used_at: null,
    });
    const expired = await send(server, "POST", "/api/portal/password", {
      body: { token: "expired-link", password: customerPassword },
    });
    assert.equal(expired.status, 400);

    const saved = await send(server, "POST", "/api/portal/password", {
      body: { token: activeToken, password: customerPassword },
    });
    assert.equal(saved.status, 200);
    const setupCookie = cookieFrom(saved.headers);
    const me = await send(server, "GET", "/api/portal/me", { cookie: setupCookie });
    assert.equal(me.status, 200);
    const reset = await send(server, "POST", "/api/portal/password-reset", {
      body: { countryCode: "971", nationalNumber: "501112233" },
    });
    assert.equal(reset.status, 200);
    const resetToken = tokenFrom(store.emails[store.emails.length - 1].link);
    const replacedPassword = `reset-${customerPassword}`;
    const rotated = await send(server, "POST", "/api/portal/password", {
      body: { token: resetToken, password: replacedPassword },
    });
    assert.equal(rotated.status, 200);
    const afterReset = await send(server, "GET", "/api/portal/me", { cookie: setupCookie });
    assert.equal(afterReset.status, 401);
    const rotatedCookie = cookieFrom(rotated.headers);
    const rotatedMe = await send(server, "GET", "/api/portal/me", { cookie: rotatedCookie });
    assert.equal(rotatedMe.status, 200);
    assert.equal(me.json.customer.fullName, "Lina Farouk");
    assert.equal(me.json.customer.email, LINA.email);
    assert.equal(me.json.customer.id, LINA.id);

    const reused = await send(server, "POST", "/api/portal/password", {
      body: { token: activeToken, password: "another-password-20" },
    });
    assert.equal(reused.status, 400);

    const invalid = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: "wrong-password-20" },
    });
    assert.equal(invalid.status, 401);

    const valid = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: replacedPassword },
    });
    assert.equal(valid.status, 200);
    const customerCookie = cookieFrom(valid.headers);
    const otherId = await send(server, "GET", "/api/portal/me?id=42", { cookie: customerCookie });
    assert.equal(otherId.status, 200);
    assert.equal(otherId.json.customer.fullName, "Lina Farouk");
    assert.notEqual(otherId.json.customer.id, OMAR.id);

    const staffBlocked = await send(server, "GET", "/api/admin/customers", { cookie: customerCookie });
    assert.equal(staffBlocked.status, 401);

    const staff = await send(server, "POST", "/api/admin/login", { body: { password: staffPassword } });
    assert.equal(staff.status, 200);
    const staffCookie = cookieFrom(staff.headers);
    const portalBlocked = await send(server, "GET", "/api/portal/me", { cookie: staffCookie });
    assert.equal(portalBlocked.status, 401);

    const expiredSession = signSession({ sub: LINA.id, role: "customer", sv: 1, exp: Date.now() - 1000 });
    const old = await send(server, "GET", "/api/portal/me", { cookie: `nf_customer=${encodeURIComponent(expiredSession)}` });
    assert.equal(old.status, 401);

    const loggedOut = await send(server, "POST", "/api/portal/logout", { cookie: customerCookie });
    assert.equal(loggedOut.status, 200);
    assert.match(String(loggedOut.headers["set-cookie"]), /Max-Age=0/i);
    const afterLogout = await send(server, "GET", "/api/portal/me", { cookie: customerCookie });
    assert.equal(afterLogout.status, 401);
    const signedOut = await send(server, "GET", "/api/portal/me");
    assert.equal(signedOut.status, 401);

    process.env.ENABLE_CUSTOMER_PORTAL = "false";
    const switchedOff = await send(server, "POST", "/api/portal/login", {
      body: { countryCode: "971", nationalNumber: "0501112233", password: replacedPassword },
    });
    assert.equal(switchedOff.status, 503);
    process.env.ENABLE_CUSTOMER_PORTAL = "true";
  } finally {
    process.env.ENABLE_CUSTOMER_PORTAL = "true";
    server.close();
  }
});
