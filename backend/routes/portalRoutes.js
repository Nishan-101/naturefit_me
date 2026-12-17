const express = require("express");
const { limit } = require("../lib/persistentRateLimit");
const { requireCustomer } = require("../middleware/requireAuth");
const portal = require("../controllers/portalController");
const subscriptions = require("../controllers/subscriptionController");
const menus = require("../controllers/menuController");
const renewals = require("../controllers/renewalController");
const assistant = require("../controllers/assistantController");

const router = express.Router();

function portalLimit(name, max, message) {
  return limit({
    name,
    windowMs: 15 * 60 * 1000,
    max,
    message: { success: false, message },
  });
}

const emailLimit = portalLimit("portal-password-email", 5, "Too many password emails. Please wait a few minutes.");
router.post("/password-request", emailLimit, portal.requestPassword);
router.post("/password-reset", emailLimit, portal.requestPassword);
router.post("/password", portalLimit("portal-password", 10, "Too many password attempts. Please wait a few minutes."), portal.setPassword);
router.post("/login", portalLimit("portal-login", 10, "Too many sign-in attempts. Please wait a few minutes."), portal.login);
router.post("/logout", portal.logout);
router.get("/me", requireCustomer, portal.me);
router.get("/plan", requireCustomer, subscriptions.customerPlan);
const customerWrites = portalLimit("portal-plan-writes", 20, "Too many plan changes. Please wait a few minutes.");
router.post("/pause", requireCustomer, customerWrites, subscriptions.customerPause);
router.post("/resume", requireCustomer, customerWrites, subscriptions.customerResume);
router.post("/address", requireCustomer, customerWrites, subscriptions.customerAddress);
router.get("/menu", requireCustomer, menus.customerMenu);
router.post("/menu-requests", requireCustomer, customerWrites, menus.customerRequest);
router.get("/renewal", requireCustomer, renewals.customerRenewal);
router.post("/renewals", requireCustomer, customerWrites, renewals.requestRenewal);
router.post("/renewals/:id/withdraw", requireCustomer, customerWrites, renewals.withdraw);
router.post("/assistant", requireCustomer, portalLimit("portal-assistant", 30, "Too many assistant questions. Please wait a few minutes."), assistant.ask);

module.exports = router;
