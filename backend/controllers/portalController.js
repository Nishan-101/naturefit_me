const { httpError, setSessionCookie, clearSessionCookie, currentSession, CUSTOMER_COOKIE } = require("../config/session");
const { normalizePhone } = require("../lib/phone");
const { passwordError, hashPassword, verifyPassword } = require("../lib/password");
const { newToken, hashToken, portalEnabled, siteBase } = require("../lib/portalToken");
const { sendPortalSetupEmail } = require("../config/mailer");
const customers = require("../models/customerModel");
const portal = require("../models/portalModel");

const SETUP_MESSAGE =
  "If this phone number is on a Nature Fit inquiry with an email address, a password link is on its way. It expires in 30 minutes.";
const LOGIN_MESSAGE = "That phone number or password is not ready. Request a setup email if you have already sent an inquiry.";

let dummyHash = "";

async function delayHash() {
  if (!dummyHash) dummyHash = await hashPassword("nature-fit-portal-dummy");
  return dummyHash;
}

function requirePortal() {
  if (!portalEnabled()) {
    throw httpError(503, "Customer sign-in is not switched on yet.");
  }
}

async function requestPassword(req, res, next) {
  try {
    requirePortal();
    const phone = normalizePhone(req.body && req.body.countryCode, req.body && req.body.nationalNumber);
    if (!phone) throw httpError(400, "Enter the phone number you used on your inquiry.");
    const customer = await customers.findCustomerByPhone(phone);
    const email = customer && customer.email;
    if (customer && email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const token = newToken();
      await portal.clearUnusedTokens(customer.id);
      await portal.saveToken(customer.id, hashToken(token));
      const link = `${siteBase(req)}/portal.html?token=${encodeURIComponent(token)}`;
      try {
        await sendPortalSetupEmail({ to: email, name: customer.full_name, link });
      } catch (error) {
        console.error("Portal setup email failed:", error.message);
      }
    }
    res.json({ success: true, message: SETUP_MESSAGE });
  } catch (error) {
    next(error);
  }
}

async function setPassword(req, res, next) {
  try {
    requirePortal();
    const problem = passwordError(req.body && req.body.password);
    if (problem) throw httpError(400, problem);
    const row = await portal.findOpenToken(hashToken(req.body && req.body.token));
    if (!row) throw httpError(400, "This password link is invalid or has expired. Request a new one.");
    await portal.savePassword(row.customer_id, await hashPassword(req.body.password));
    await portal.markTokenUsed(row.id);
    const customer = await customers.findCustomerById(row.customer_id);
    const auth = await portal.findAuth(customer.id);
    setSessionCookie(
      res,
      req,
      { sub: customer.id, role: "customer", sv: Number(auth.session_version) || 1, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 },
      7 * 24 * 60 * 60,
      CUSTOMER_COOKIE
    );
    await customers.touchLogin(customer.id);
    res.json({ success: true, message: "Password saved. You are signed in." });
  } catch (error) {
    next(error);
  }
}

async function login(req, res, next) {
  try {
    requirePortal();
    const phone = normalizePhone(req.body && req.body.countryCode, req.body && req.body.nationalNumber);
    const password = String((req.body && req.body.password) || "");
    if (!phone || passwordError(password)) throw httpError(401, LOGIN_MESSAGE);
    const customer = phone ? await customers.findCustomerByPhone(phone) : null;
    const auth = customer ? await portal.findAuth(customer.id) : null;
    const stored = auth ? auth.password_hash : await delayHash();
    const matches = await verifyPassword(password, stored);
    if (!customer || !auth || !matches) throw httpError(401, LOGIN_MESSAGE);
    setSessionCookie(
      res,
      req,
      {
        sub: customer.id,
        role: "customer",
        sv: Number(auth.session_version) || 1,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      },
      7 * 24 * 60 * 60,
      CUSTOMER_COOKIE
    );
    await customers.touchLogin(customer.id);
    res.json({ success: true, message: "Signed in." });
  } catch (error) {
    next(error);
  }
}

async function logout(req, res, next) {
  try {
    requirePortal();
    const session = currentSession(req, CUSTOMER_COOKIE);
    if (session && session.role === "customer" && session.sub) await portal.bumpSession(session.sub);
    clearSessionCookie(res, req, CUSTOMER_COOKIE);
    res.json({ success: true, message: "Signed out." });
  } catch (error) {
    next(error);
  }
}

async function me(req, res, next) {
  try {
    requirePortal();
    const customer = await customers.findCustomerById(req.auth.sub);
    if (!customer) throw httpError(401, "Sign in again.");
    res.json({
      success: true,
      customer: {
        id: customer.id,
        fullName: customer.full_name,
        phone: customer.phone_e164,
        email: customer.email,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { requestPassword, setPassword, login, logout, me, SETUP_MESSAGE, LOGIN_MESSAGE };
