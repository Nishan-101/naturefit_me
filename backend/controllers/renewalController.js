const { portalEnabled } = require("../lib/portalToken");
const { httpError } = require("../config/session");
const { sendRenewalReminder } = require("../config/mailer");
const store = require("../models/subscriptionStore");
const { createRenewalService } = require("../lib/renewalService");
const { service } = require("./subscriptionController");

let current = null;

function renewals() {
  if (!current) current = createRenewalService(store);
  return current;
}

function setRenewalService(value) {
  current = value;
}

function customerGuard() {
  if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
}

async function customerRenewal(req, res, next) {
  try {
    customerGuard();
    const subscription = await service().customerPlan(req.auth.sub);
    const renewal = await renewals().customerState(req.auth.sub, subscription);
    res.json({ success: true, renewal });
  } catch (error) {
    next(error);
  }
}

async function requestRenewal(req, res, next) {
  try {
    customerGuard();
    const result = await renewals().requestRenewal(req.auth.sub, req.body || {});
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
}

async function withdraw(req, res, next) {
  try {
    customerGuard();
    const result = await renewals().withdraw(req.auth.sub, req.params.id);
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
}

async function board(req, res, next) {
  try {
    res.json({ success: true, renewals: await renewals().board() });
  } catch (error) {
    next(error);
  }
}

async function saveSettings(req, res, next) {
  try {
    res.json({ success: true, settings: await renewals().saveSettings(req.body || {}) });
  } catch (error) {
    next(error);
  }
}

async function sendReminders(req, res, next) {
  try {
    const result = await renewals().sendDueReminders(sendRenewalReminder);
    res.json({ success: true, ...result });
  } catch (error) {
    next(error);
  }
}

function staffAction(method) {
  return async function handle(req, res, next) {
    try {
      const request = await renewals()[method](req.params.id, req.body || {});
      res.json({ success: true, request });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = {
  setRenewalService,
  customerRenewal,
  requestRenewal,
  withdraw,
  board,
  saveSettings,
  sendReminders,
  markContacted: staffAction("markContacted"),
  quote: staffAction("quote"),
  shiftQueued: staffAction("shiftQueued"),
  activateQueued: staffAction("activateQueued"),
  cancel: staffAction("cancel"),
};
