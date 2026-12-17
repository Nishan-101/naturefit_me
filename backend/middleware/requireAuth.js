const { currentSession, httpError, STAFF_COOKIE, CUSTOMER_COOKIE } = require("../config/session");
const { portalEnabled } = require("../lib/portalToken");
const portal = require("../models/portalModel");
const staffSessions = require("../models/staffSessionModel");

async function requireAdmin(req, res, next) {
  try {
    const session = currentSession(req, STAFF_COOKIE);
    if (!session || session.role !== "admin" || !session.sid) {
      throw httpError(401, "Staff login required.");
    }
    if (!(await staffSessions.isActive(session.sid))) {
      throw httpError(401, "Staff login required.");
    }
    req.auth = session;
    return next();
  } catch (error) {
    return next(error);
  }
}

async function requireCustomer(req, res, next) {
  try {
    if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
    const session = currentSession(req, CUSTOMER_COOKIE);
    if (!session || session.role !== "customer" || !session.sub) {
      throw httpError(401, "Sign in to see your meal plan.");
    }
    const auth = await portal.findAuth(session.sub);
    if (!auth || Number(auth.session_version) !== Number(session.sv)) {
      throw httpError(401, "Sign in again.");
    }
    req.auth = session;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { requireAdmin, requireCustomer };
