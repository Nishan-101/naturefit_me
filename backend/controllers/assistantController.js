const { portalEnabled } = require("../lib/portalToken");
const { httpError } = require("../config/session");
const store = require("../models/subscriptionStore");
const { menuService } = require("../lib/menuService");
const { createRenewalService } = require("../lib/renewalService");
const { createAssistantService } = require("../lib/assistantService");
const { service } = require("./subscriptionController");

let current = null;

function assistant() {
  if (!current) {
    current = createAssistantService({
      plans: { customerPlan: (id) => service().customerPlan(id) },
      menus: { customerMenu: (id) => menuService.customerMenu(id, "") },
      renewals: createRenewalService(store),
    });
  }
  return current;
}

function setAssistantService(value) {
  current = value;
}

async function ask(req, res, next) {
  try {
    if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
    const result = await assistant().answer(req.auth.sub, req.body && req.body.question);
    res.json({ success: true, assistant: result });
  } catch (error) {
    next(error);
  }
}

module.exports = { ask, setAssistantService };
