const kitchen = require("../lib/kitchenService");
const { service } = require("./subscriptionController");

function sendCsv(res, filename, csv) {
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
}

async function sheet(req, res, next) {
  try {
    const kitchenSheet = await kitchen.sheet(req.query.date);
    res.json({ success: true, kitchen: kitchenSheet });
  } catch (error) {
    next(error);
  }
}

async function sheetCsv(req, res, next) {
  try {
    const kitchenSheet = await kitchen.sheet(req.query.date);
    sendCsv(res, `kitchen-${kitchenSheet.date}.csv`, kitchenSheet.csv);
  } catch (error) {
    next(error);
  }
}

async function deliveries(req, res, next) {
  try {
    const list = await kitchen.deliveries(req.query.date, req.query);
    res.json({ success: true, deliveries: list });
  } catch (error) {
    next(error);
  }
}

async function deliveriesCsv(req, res, next) {
  try {
    const list = await kitchen.deliveries(req.query.date, req.query);
    sendCsv(res, `deliveries-${list.date}.csv`, list.csv);
  } catch (error) {
    next(error);
  }
}

async function setStatus(req, res, next) {
  try {
    const subscription = await service().setPreparation(req.params.id, req.params.deliveryId, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

async function setNote(req, res, next) {
  try {
    const subscription = await service().setDeliveryNote(req.params.id, req.params.deliveryId, req.body || {});
    res.json({ success: true, subscription });
  } catch (error) {
    next(error);
  }
}

module.exports = { sheet, sheetCsv, deliveries, deliveriesCsv, setStatus, setNote };
