const express = require("express");
const { limit } = require("../lib/persistentRateLimit");
const { requireAdmin } = require("../middleware/requireAuth");
const { login, logout, listCustomers, listInquiries, setStatus } = require("../controllers/adminController");
const { resendAdmin } = require("../controllers/inquiryController");
const subscriptions = require("../controllers/subscriptionController");
const simple = require("../controllers/simplePlanController");

const router = express.Router();

const subscriptionWrites = limit({
  name: "subscription-writes",
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: { success: false, message: "Too many subscription updates. Please wait a few minutes." },
});

const loginLimiter = limit({
  name: "staff-login",
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: { success: false, message: "Too many staff login attempts. Please wait and try again." },
});

router.get("/ops/dashboard", requireAdmin, simple.dashboard);
router.get("/ops/customers", requireAdmin, simple.customers);
router.post("/ops/customers", requireAdmin, subscriptionWrites, simple.createCustomer);
router.patch("/ops/customers/:id", requireAdmin, subscriptionWrites, simple.updateCustomer);
router.delete("/ops/customers/:id", requireAdmin, subscriptionWrites, simple.removeCustomer);
router.post("/ops/customers/:id/password", requireAdmin, subscriptionWrites, simple.setPassword);
router.get("/ops/plans", requireAdmin, simple.plans);
router.post("/ops/plans", requireAdmin, subscriptionWrites, simple.createPlan);
router.patch("/ops/plans/:id", requireAdmin, subscriptionWrites, simple.updatePlan);
router.post("/ops/plans/:id/pause", requireAdmin, subscriptionWrites, simple.pausePlan);
router.post("/ops/plans/:id/resume", requireAdmin, subscriptionWrites, simple.resumePlan);
router.post("/ops/plans/:id/renew", requireAdmin, subscriptionWrites, simple.renewPlan);
router.post("/ops/plans/:id/cancel", requireAdmin, subscriptionWrites, simple.cancelPlan);
router.post("/ops/plans/:id/payments", requireAdmin, subscriptionWrites, simple.pay);
router.get("/ops/deliveries", requireAdmin, simple.deliveries);
router.post("/ops/deliveries/:id/status", requireAdmin, subscriptionWrites, simple.changeDelivery);

router.post("/login", loginLimiter, login);
router.post("/logout", logout);
router.get("/customers", requireAdmin, listCustomers);
router.get("/inquiries", requireAdmin, listInquiries);
router.patch("/inquiries/:id", requireAdmin, setStatus);
router.post("/inquiries/:id/resend", requireAdmin, resendAdmin);

router.get("/subscriptions/search", requireAdmin, subscriptions.search);
router.get("/customers/:customerId/subscriptions", requireAdmin, subscriptions.history);
router.post("/subscriptions", requireAdmin, subscriptionWrites, subscriptions.create);
router.post("/subscriptions/:id/payments", requireAdmin, subscriptionWrites, subscriptions.addPayment);
router.post("/subscriptions/:id/price", requireAdmin, subscriptionWrites, subscriptions.setPrice);
router.post("/subscriptions/:id/activate", requireAdmin, subscriptionWrites, subscriptions.activate);
router.post("/subscriptions/:id/cancel", requireAdmin, subscriptionWrites, subscriptions.cancel);
router.post("/subscriptions/:id/deliveries/:deliveryId/confirm", requireAdmin, subscriptionWrites, subscriptions.confirmDelivery);
router.get("/pauses", requireAdmin, subscriptions.listPauses);
router.post("/pauses/:id/approve", requireAdmin, subscriptionWrites, subscriptions.approvePause);
router.post("/pauses/:id/reject", requireAdmin, subscriptionWrites, subscriptions.rejectPause);
router.post("/subscriptions/:id/resume", requireAdmin, subscriptionWrites, subscriptions.staffResume);
router.get("/address-requests", requireAdmin, subscriptions.listAddressRequests);
router.post("/address-requests/:id/approve", requireAdmin, subscriptionWrites, subscriptions.approveAddress);
router.post("/address-requests/:id/reject", requireAdmin, subscriptionWrites, subscriptions.rejectAddress);
router.get("/delivery-deadline", requireAdmin, subscriptions.getDeadline);
router.post("/delivery-deadline", requireAdmin, subscriptionWrites, subscriptions.setDeadline);
function retired(req, res) {
  res.status(410).json({
    success: false,
    message: "This section has been removed. Use Dashboard, Customers, Meal Plans, Deliveries, or Payments.",
  });
}

router.get("/dishes", requireAdmin, retired);
router.post("/dishes", requireAdmin, retired);
router.patch("/dishes/:id", requireAdmin, retired);
router.post("/dishes/:id/deactivate", requireAdmin, retired);
router.get("/menus", requireAdmin, retired);
router.post("/menus/copy", requireAdmin, retired);
router.post("/menus/:id/assignments", requireAdmin, retired);
router.post("/menus/:id/publish", requireAdmin, retired);
router.get("/menus/:id/preview", requireAdmin, retired);
router.get("/menu-requests", requireAdmin, retired);
router.post("/menu-requests/:id/:decision", requireAdmin, retired);
router.get("/kitchen.csv", requireAdmin, retired);
router.get("/kitchen", requireAdmin, retired);
router.get("/deliveries.csv", requireAdmin, retired);
router.get("/deliveries", requireAdmin, retired);
router.post("/subscriptions/:id/deliveries/:deliveryId/status", requireAdmin, retired);
router.post("/subscriptions/:id/deliveries/:deliveryId/note", requireAdmin, retired);
router.get("/renewals", requireAdmin, retired);
router.post("/reminder-settings", requireAdmin, retired);
router.post("/renewals/reminders/send", requireAdmin, retired);
router.post("/renewals/:id/contact", requireAdmin, retired);
router.post("/renewals/:id/quote", requireAdmin, retired);
router.post("/renewals/:id/shift", requireAdmin, retired);
router.post("/renewals/:id/activate", requireAdmin, retired);
router.post("/renewals/:id/cancel", requireAdmin, retired);

module.exports = router;
