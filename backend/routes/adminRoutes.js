const express = require("express");
const { limit } = require("../lib/persistentRateLimit");
const { requireAdmin } = require("../middleware/requireAuth");
const { login, logout, listCustomers, listInquiries, setStatus } = require("../controllers/adminController");
const { resendAdmin } = require("../controllers/inquiryController");
const subscriptions = require("../controllers/subscriptionController");
const menus = require("../controllers/menuController");
const kitchen = require("../controllers/kitchenController");
const renewals = require("../controllers/renewalController");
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
router.get("/dishes", requireAdmin, menus.listDishes);
router.post("/dishes", requireAdmin, subscriptionWrites, menus.saveDish);
router.patch("/dishes/:id", requireAdmin, subscriptionWrites, menus.saveDish);
router.post("/dishes/:id/deactivate", requireAdmin, subscriptionWrites, menus.deactivateDish);
router.get("/menus", requireAdmin, menus.openWeek);
router.post("/menus/copy", requireAdmin, subscriptionWrites, menus.copyWeek);
router.post("/menus/:id/assignments", requireAdmin, subscriptionWrites, menus.assign);
router.post("/menus/:id/publish", requireAdmin, subscriptionWrites, menus.publish);
router.get("/menus/:id/preview", requireAdmin, menus.preview);
router.get("/menu-requests", requireAdmin, menus.listRequests);
router.post("/menu-requests/:id/:decision", requireAdmin, subscriptionWrites, menus.reviewRequest);
router.get("/kitchen.csv", requireAdmin, kitchen.sheetCsv);
router.get("/kitchen", requireAdmin, kitchen.sheet);
router.get("/deliveries.csv", requireAdmin, kitchen.deliveriesCsv);
router.get("/deliveries", requireAdmin, kitchen.deliveries);
router.post("/subscriptions/:id/deliveries/:deliveryId/status", requireAdmin, subscriptionWrites, kitchen.setStatus);
router.post("/subscriptions/:id/deliveries/:deliveryId/note", requireAdmin, subscriptionWrites, kitchen.setNote);
router.get("/renewals", requireAdmin, renewals.board);
router.post("/reminder-settings", requireAdmin, subscriptionWrites, renewals.saveSettings);
router.post("/renewals/reminders/send", requireAdmin, subscriptionWrites, renewals.sendReminders);
router.post("/renewals/:id/contact", requireAdmin, subscriptionWrites, renewals.markContacted);
router.post("/renewals/:id/quote", requireAdmin, subscriptionWrites, renewals.quote);
router.post("/renewals/:id/shift", requireAdmin, subscriptionWrites, renewals.shiftQueued);
router.post("/renewals/:id/activate", requireAdmin, subscriptionWrites, renewals.activateQueued);
router.post("/renewals/:id/cancel", requireAdmin, subscriptionWrites, renewals.cancel);

module.exports = router;
