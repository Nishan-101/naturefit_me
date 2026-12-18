const express = require("express");
const { limit } = require("../lib/persistentRateLimit");
const { requireCustomer } = require("../middleware/requireAuth");
const portal = require("../controllers/portalController");
const subscriptions = require("../controllers/subscriptionController");
const simple = require("../controllers/simplePlanController");

const router = express.Router();

function portalLimit(name, max, message) {
  return limit({
    name,
    windowMs: 15 * 60 * 1000,
    max,
    message: { success: false, message },
  });
}

router.post("/password-request", simple.forbidCustomerChange);
router.post("/password-reset", simple.forbidCustomerChange);
router.post("/password", simple.forbidCustomerChange);
router.post("/login", portalLimit("portal-login", 10, "Too many sign-in attempts. Please wait a few minutes."), portal.login);
router.post("/logout", portal.logout);
router.get("/me", requireCustomer, portal.me);
router.get("/home", requireCustomer, simple.customerHome);
router.get("/plan", requireCustomer, subscriptions.customerPlan);
const customerWrites = simple.forbidCustomerChange;
router.post("/pause", requireCustomer, customerWrites);
router.post("/resume", requireCustomer, customerWrites);
router.post("/address", requireCustomer, customerWrites);
router.get("/menu", requireCustomer, customerWrites);
router.post("/menu-requests", requireCustomer, customerWrites);
router.get("/renewal", requireCustomer, customerWrites);
router.post("/renewals", requireCustomer, customerWrites);
router.post("/renewals/:id/withdraw", requireCustomer, customerWrites);
router.post("/assistant", requireCustomer, customerWrites);

module.exports = router;
