const { menuService } = require("../lib/menuService");
const { portalEnabled } = require("../lib/portalToken");
const { httpError } = require("../config/session");

function guard(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

const listDishes = guard(async (req, res) => {
  const dishes = await menuService.listDishes(req.query.all === "1");
  res.json({ success: true, dishes });
});

const saveDish = guard(async (req, res) => {
  const dish = await menuService.saveDish(req.body || {}, req.params.id);
  res.status(req.params.id ? 200 : 201).json({ success: true, dish });
});

const deactivateDish = guard(async (req, res) => {
  const dish = await menuService.deactivateDish(req.params.id);
  res.json({ success: true, dish });
});

const openWeek = guard(async (req, res) => {
  const result = await menuService.openWeek(req.query.weekStart);
  res.json({ success: true, ...result });
});

const assign = guard(async (req, res) => {
  const result = await menuService.assign(req.params.id, req.body || {});
  res.json({ success: true, ...result });
});

const copyWeek = guard(async (req, res) => {
  const result = await menuService.copyWeek(req.body || {});
  res.json({ success: true, ...result });
});

const publish = guard(async (req, res) => {
  const result = await menuService.publish(req.params.id);
  res.json({ success: true, ...result });
});

const preview = guard(async (req, res) => {
  const result = await menuService.preview(req.params.id, req.query.customerId);
  res.json({ success: true, ...result });
});

const listRequests = guard(async (req, res) => {
  const requests = await menuService.listRequests();
  res.json({ success: true, requests });
});

const reviewRequest = guard(async (req, res) => {
  const request = await menuService.reviewRequest(req.params.id, req.params.decision, req.body || {});
  res.json({ success: true, request });
});

const customerMenu = guard(async (req, res) => {
  if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
  const menu = await menuService.customerMenu(req.auth.sub, req.query.weekStart);
  res.json({ success: true, menu });
});

const customerRequest = guard(async (req, res) => {
  if (!portalEnabled()) throw httpError(503, "Customer sign-in is not switched on yet.");
  const request = await menuService.requestChange(req.auth.sub, req.body || {});
  res.status(201).json({ success: true, request });
});

module.exports = {
  listDishes,
  saveDish,
  deactivateDish,
  openWeek,
  assign,
  copyWeek,
  publish,
  preview,
  listRequests,
  reviewRequest,
  customerMenu,
  customerRequest,
};
