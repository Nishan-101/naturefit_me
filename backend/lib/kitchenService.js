const { httpError } = require("../config/session");
const rules = require("./subscriptionRules");
const menuRules = require("./menuRules");
const kitchenRules = require("./kitchenRules");
const subscriptions = require("../models/subscriptionStore");
const menus = require("../models/menuStore");

function presentAssignment(row) {
  return {
    serviceDate: row.serviceDate,
    mealSlot: row.mealSlot,
    planCode: row.planCode,
    customerId: row.customerId,
    dish: row.dish
      ? { id: row.dish.id, name: row.dish.name, allergens: row.dish.allergens || "" }
      : null,
  };
}

async function publishedAssignments(date) {
  const weekStart = menuRules.mondayOf(date);
  const menu = weekStart ? await menus.findMenuByWeek(weekStart) : null;
  if (!menu || menu.status !== "published") return [];
  const rows = await menus.listAssignments(menu.id);
  return rows.filter((row) => row.serviceDate === date).map(presentAssignment);
}

async function dayContext(date) {
  const parsed = rules.parseISODate(date);
  if (!parsed) throw httpError(400, "Enter the delivery date.");
  const [rows, requests, assignments] = await Promise.all([
    subscriptions.listKitchenDay(parsed),
    menus.listRequestsForDate(parsed),
    publishedAssignments(parsed),
  ]);
  const history = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.subscriptionId)) continue;
    seen.add(row.subscriptionId);
    const audit = await subscriptions.listAudit(row.subscriptionId);
    audit.forEach((item) => history.push({ ...item, subscriptionId: row.subscriptionId }));
  }
  return { date: parsed, rows, requests, assignments, history };
}

const kitchenService = {
  async sheet(date) {
    const context = await dayContext(date);
    const kitchen = kitchenRules.buildKitchenSheet(context);
    return { ...kitchen, csv: kitchenRules.kitchenCsv(kitchen) };
  },

  async deliveries(date, query) {
    const context = await dayContext(date);
    const list = kitchenRules.buildDeliveryList({
      date: context.date,
      area: query && query.area,
      status: query && query.status,
      rows: context.rows,
      assignments: context.assignments,
      history: context.history,
      requests: context.requests,
    });
    return { ...list, csv: kitchenRules.deliveryCsv(list) };
  },
};

module.exports = kitchenService;
