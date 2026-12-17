const { portalEnabled } = require("../lib/portalToken");
const { httpError } = require("../config/session");
const { getSubscriptionService } = require("../lib/subscriptionRuntime");

function service() {
  return getSubscriptionService();
}

async function search(req, res, next) {
  try {
    const customers = await service().searchCustomers(req.query.q);
    res.json({ success: true, customers });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const subscription = await service().create(req.body || {});
    res.status(201).json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function history(req, res, next) {
  try {
    const subscriptions = await service().staffHistory(req.params.customerId);
    res.json({ success: true, subscriptions });
  } catch (error) {
    next(error);
  }
}

async function addPayment(req, res, next) {
  try {
    const subscription = await service().addPayment(req.params.id, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function setPrice(req, res, next) {
  try {
    const subscription = await service().setPrice(req.params.id, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function activate(req, res, next) {
  try {
    const subscription = await service().activate(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function cancel(req, res, next) {
  try {
    const subscription = await service().cancel(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function confirmDelivery(req, res, next) {
  try {
    const subscription = await service().confirmDelivery(req.params.id, req.params.deliveryId, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function customerPlan(req, res, next) {
  try {
    if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
    const subscription = await service().customerPlan(req.auth.sub);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

function customerResult(method) {
  return async function handle(req, res, next) {
    try {
      if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
      const subscription = await service()[method](req.auth.sub, req.body || {});
      res.json({ success: true, subscription });
    } catch (error) {
      next(error);
    }
  };
}

async function listPauses(req, res, next) {
  try {
    const pauses = await service().listPauses();
    res.json({ success: true, pauses });
  } catch (error) {
    next(error);
  }
}

async function approvePause(req, res, next) {
  try {
    const subscription = await service().approvePause(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function rejectPause(req, res, next) {
  try {
    const subscription = await service().rejectPause(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function staffResume(req, res, next) {
  try {
    const subscription = await service().staffResume(req.params.id, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function listAddressRequests(req, res, next) {
  try {
    const requests = await service().listAddressRequests();
    res.json({ success: true, requests });
  } catch (error) {
    next(error);
  }
}

async function approveAddress(req, res, next) {
  try {
    const subscription = await service().approveAddress(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function rejectAddress(req, res, next) {
  try {
    const subscription = await service().rejectAddress(req.params.id);
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function getDeadline(req, res, next) {
  try {
    res.json({ success: true, ...(await service().getDeadline()) });
  } catch (error) {
    next(error);
  }
}

async function setDeadline(req, res, next) {
  try {
    res.json({ success: true, ...(await service().setDeadline(req.body || {})) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  service,
  search,
  create,
  history,
  addPayment,
  setPrice,
  activate,
  cancel,
  confirmDelivery,
  customerPlan,
  customerPause: customerResult("customerPause"),
  customerResume: customerResult("customerResume"),
  customerAddress: customerResult("customerAddress"),
  listPauses,
  approvePause,
  rejectPause,
  staffResume,
  listAddressRequests,
  approveAddress,
  rejectAddress,
  getDeadline,
  setDeadline,
};
