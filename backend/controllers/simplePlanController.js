const ops = require("../lib/simplePlanService");
const { httpError } = require("../config/session");

function send(work) {
  return async (req, res, next) => {
    try {
      res.json({ success: true, ...(await work(req)) });
    } catch (error) {
      next(error);
    }
  };
}

const dashboard = send(async () => ({ dashboard: await ops.dashboard() }));
const customers = send(async (req) => ({ customers: await ops.customers(req.query.q || "", req.query.status || "") }));
const createCustomer = send(async (req) => ({ customer: await ops.createCustomer(req.body || {}) }));
const updateCustomer = send(async (req) => ({ customer: await ops.updateCustomer(Number(req.params.id), req.body || {}) }));
const removeCustomer = send(async (req) => ops.removeCustomer(Number(req.params.id), req.body || {}));
const setPassword = send(async (req) => ops.setCustomerPassword(Number(req.params.id), req.body || {}));
const plans = send(async (req) => ({ plans: await ops.plans(req.query.customerId) }));
const createPlan = send(async (req) => ({ plan: await ops.createPlan(req.body || {}) }));
const updatePlan = send(async (req) => ({ plan: await ops.updatePlan(Number(req.params.id), req.body || {}) }));
const pausePlan = send(async (req) => ({ plan: await ops.pausePlan(Number(req.params.id), req.body || {}) }));
const resumePlan = send(async (req) => ({ plan: await ops.resumePlan(Number(req.params.id)) }));
const renewPlan = send(async (req) => ({ plan: await ops.renewPlan(Number(req.params.id), req.body || {}) }));
const cancelPlan = send(async (req) => ({ plan: await ops.cancelPlan(Number(req.params.id), req.body || {}) }));
const pay = send(async (req) => ({ plan: await ops.addPayment(Number(req.params.id), req.body || {}) }));
const deliveries = send(async (req) => ({ sheet: await ops.deliveries(req.query.date) }));
const changeDelivery = send(async (req) => ops.changeDelivery(Number(req.params.id), req.body || {}));
const customerHome = send(async (req) => ({ home: await ops.customerHome(req.auth.sub) }));

function forbidCustomerChange(req, res, next) {
  next(httpError(403, "Customers cannot change this record. Contact Nature Fit on WhatsApp."));
}

module.exports = {
  dashboard,
  customers,
  createCustomer,
  updateCustomer,
  removeCustomer,
  setPassword,
  plans,
  createPlan,
  updatePlan,
  pausePlan,
  resumePlan,
  renewPlan,
  cancelPlan,
  pay,
  deliveries,
  changeDelivery,
  customerHome,
  forbidCustomerChange,
};
