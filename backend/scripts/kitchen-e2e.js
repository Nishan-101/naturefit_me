const { localScriptEnv } = require("./localScriptEnv");
const localEnv = localScriptEnv();
const base = localEnv.base;

function dubaiDate(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function isoWeekday(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const javascriptDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return javascriptDay === 0 ? 7 : javascriptDay;
}

function mondayOf(iso) {
  return addDays(iso, 1 - isoWeekday(iso));
}

async function request(method, urlPath, { body, cookie } = {}) {
  const response = await fetch(`${base}${urlPath}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  const setCookie = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  return { status: response.status, json, text, cookie: setCookie[0] ? setCookie[0].split(";")[0] : "" };
}

function check(name, condition) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  return condition;
}

async function dishId(staff, name, description) {
  const dishes = await request("GET", "/api/admin/dishes?all=1", { cookie: staff });
  const existing = (dishes.json.dishes || []).find((item) => item.name === name && item.active);
  if (existing) return existing.id;
  const created = await request("POST", "/api/admin/dishes", {
    cookie: staff,
    body: { name, description, nutritionStatus: "unavailable", ingredients: "Existing kitchen ingredients", allergens: "", allergenNote: "" },
  });
  if (created.status !== 201 || created.json.dish.calories !== null) throw new Error("Dish was not saved without invented nutrition.");
  return created.json.dish.id;
}

async function main() {
  const results = [];
  const today = dubaiDate(new Date());
  const staffLogin = await request("POST", "/api/admin/login", { body: { password: localEnv.staffPassword } });
  const linaLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "501112233", password: localEnv.customerPassword },
  });
  const omarLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "509998877", password: localEnv.customerPassword },
  });
  const staff = staffLogin.cookie;
  const locked = await request("GET", "/api/admin/kitchen?date=" + today);
  results.push(check("kitchen data stays behind staff sign-in", locked.status === 401 && !locked.text.includes("+971")));

  const linaHistory = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  const omarHistory = await request("GET", "/api/admin/customers/2/subscriptions", { cookie: staff });
  const linaPlan = linaHistory.json.subscriptions[0];
  const omarPlan = omarHistory.json.subscriptions[0];
  const beforeLina = linaPlan.deliveredMeals;
  const beforeOmar = omarPlan.deliveredMeals;
  const linaDelivery = linaPlan.deliveries.find((item) => ["scheduled", "preparing", "ready", "out"].includes(item.status) && item.date >= today);
  const omarDelivery = omarPlan.deliveries.find((item) => ["scheduled", "preparing", "ready", "out"].includes(item.status) && item.date >= today);
  const delivered = linaPlan.deliveries.find((item) => item.status === "delivered");
  if (!linaDelivery || !omarDelivery || !delivered) throw new Error("Lina and Omar need one future delivery and one confirmed delivery.");

  const sharedId = await dishId(staff, "Prep bowl", "A kitchen test bowl with no nutrition figure supplied.");
  const customId = await dishId(staff, "Lina custom bowl", "A bowl prepared only for Lina, with no nutrition figure supplied.");
  const linaWeek = await request("GET", `/api/admin/menus?weekStart=${mondayOf(linaDelivery.date)}`, { cookie: staff });
  const omarWeek = await request("GET", `/api/admin/menus?weekStart=${mondayOf(omarDelivery.date)}`, { cookie: staff });
  await request("POST", `/api/admin/menus/${linaWeek.json.menu.id}/assignments`, {
    cookie: staff,
    body: { serviceDate: linaDelivery.date, mealSlot: "breakfast", planCode: "fat-loss", dishId: sharedId, customerId: 0 },
  });
  await request("POST", `/api/admin/menus/${linaWeek.json.menu.id}/assignments`, {
    cookie: staff,
    body: { serviceDate: linaDelivery.date, mealSlot: "breakfast", planCode: "fat-loss", dishId: customId, customerId: 1 },
  });
  await request("POST", `/api/admin/menus/${omarWeek.json.menu.id}/assignments`, {
    cookie: staff,
    body: { serviceDate: omarDelivery.date, mealSlot: "breakfast", planCode: "balanced", dishId: sharedId, customerId: 0 },
  });
  const publishedLina = await request("POST", `/api/admin/menus/${linaWeek.json.menu.id}/publish`, { cookie: staff, body: {} });
  const publishedOmar = await request("POST", `/api/admin/menus/${omarWeek.json.menu.id}/publish`, { cookie: staff, body: {} });
  const afterPublish = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  results.push(check(
    "publishing the tested week does not deduct meals",
    publishedLina.status === 200 && publishedOmar.status === 200 && afterPublish.json.subscriptions[0].deliveredMeals === beforeLina
  ));

  const knownDishes = await request("GET", "/api/admin/dishes?all=1", { cookie: staff });
  const knownNames = new Set((knownDishes.json.dishes || []).map((item) => item.name));
  const kitchen = await request("GET", `/api/admin/kitchen?date=${linaDelivery.date}`, { cookie: staff });
  const linaRow = (kitchen.json.kitchen.rows || []).find((item) => item.customerName === "Lina Farouk");
  const invented = (kitchen.json.kitchen.rows || []).some((row) => row.slots.some((slot) => slot.dishName && !knownNames.has(slot.dishName)));
  results.push(check(
    "Lina's preparation row uses her custom dish and does not invent a missing dish",
    linaRow && linaRow.slots[0].dishName === "Lina custom bowl" && linaRow.slots[0].custom && !invented && kitchen.json.kitchen.meals >= linaRow.mealsPlanned
  ));
  const omarOnLinaDay = (kitchen.json.kitchen.rows || []).some((item) => item.customerName === "Omar Haddad");
  results.push(check("Omar is not prepared on Lina's delivery date", linaDelivery.date === omarDelivery.date || !omarOnLinaDay));

  const vacation = await request("GET", "/api/admin/kitchen?date=2026-12-28", { cookie: staff });
  const vacationRow = (vacation.json.kitchen.rows || []).find((item) => item.customerName === "Lina Farouk");
  const vacationExcluded = (vacation.json.kitchen.excluded || []).find((item) => item.customerName === "Lina Farouk");
  results.push(check(
    "Lina's vacation day is excluded from preparation totals",
    vacation.status === 200 && !vacationRow && (!vacationExcluded || vacationExcluded.reason === "Vacation")
  ));

  const tomorrow = addDays(today, 1);
  const tomorrowSheet = await request("GET", `/api/admin/kitchen?date=${tomorrow}`, { cookie: staff });
  results.push(check(
    "Omar's paused day is not in the preparation total",
    tomorrowSheet.status === 200 && !(tomorrowSheet.json.kitchen.rows || []).some((item) => item.customerName === "Omar Haddad")
  ));

  const preparing = await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${linaDelivery.id}/status`, {
    cookie: staff,
    body: { status: "preparing" },
  });
  const preparingPlan = await request("GET", "/api/portal/plan", { cookie: linaLogin.cookie });
  const preparingRow = preparingPlan.json.subscription.deliveries.find((item) => item.id === linaDelivery.id);
  const omarView = await request("GET", "/api/portal/plan", { cookie: omarLogin.cookie });
  results.push(check(
    "Lina sees Preparing and Omar cannot see her delivery",
    preparing.status === 200 && preparing.json.subscription.deliveredMeals === beforeLina &&
      preparingRow.statusLabel === "Preparing" &&
      !(omarView.json.subscription.deliveries || []).some((item) => item.id === linaDelivery.id)
  ));
  await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${linaDelivery.id}/status`, {
    cookie: staff,
    body: { status: "scheduled" },
  });

  const allergy = await request("POST", "/api/portal/menu-requests", {
    cookie: linaLogin.cookie,
    body: { serviceDate: linaDelivery.date, mealSlot: "lunch", note: "I have a gluten allergy and need a review." },
  });
  const blocked = await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${linaDelivery.id}/status`, {
    cookie: staff,
    body: { status: "ready" },
  });
  const allowed = await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${linaDelivery.id}/status`, {
    cookie: staff,
    body: { status: "ready", confirmAllergenReview: true },
  });
  const afterReady = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  results.push(check(
    "dispatch waits for allergen review and still does not deduct meals",
    allergy.status === 201 && allergy.json.request.mentionsAllergy === true && blocked.status === 400 && allowed.status === 200 &&
      afterReady.json.subscriptions[0].deliveredMeals === beforeLina
  ));
  await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${linaDelivery.id}/status`, {
    cookie: staff,
    body: { status: "scheduled", confirmAllergenReview: true },
  });

  const second = await request("POST", `/api/admin/subscriptions/${linaPlan.id}/deliveries/${delivered.id}/confirm`, { cookie: staff, body: {} });
  const balances = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  const omarBalances = await request("GET", "/api/admin/customers/2/subscriptions", { cookie: staff });
  results.push(check(
    "confirming a completed delivery again does not deduct another meal",
    second.status === 409 && balances.json.subscriptions[0].deliveredMeals === beforeLina && omarBalances.json.subscriptions[0].deliveredMeals === beforeOmar
  ));

  const csv = await request("GET", `/api/admin/kitchen.csv?date=${linaDelivery.date}`, { cookie: staff });
  results.push(check(
    "the kitchen CSV has preparation rows and leaves out phone numbers and addresses",
    csv.status === 200 && csv.text.includes("Lina custom bowl") && !csv.text.includes("+971") && !csv.text.includes("Al Safa")
  ));

  const originalAddress = linaPlan.address;
  const originalInstructions = linaPlan.instructions || "";
  const marked = await request("POST", "/api/portal/address", {
    cookie: linaLogin.cookie,
    body: { address: originalAddress, instructions: originalInstructions, mapLink: "https://example.com/lina-kitchen-map" },
  });
  const run = await request("GET", `/api/admin/deliveries?date=${linaDelivery.date}&area=Al%20Safa&status=scheduled`, { cookie: staff });
  const linaStop = (run.json.deliveries.deliveries || []).find((item) => item.customerName === "Lina Farouk");
  const omarDuring = await request("GET", "/api/portal/plan", { cookie: omarLogin.cookie });
  results.push(check(
    "staff can see Lina's address and map link, and Omar's plan cannot",
    marked.status === 200 && linaStop && linaStop.mapLink === "https://example.com/lina-kitchen-map" && linaStop.phone === "+971501112233" &&
      !JSON.stringify(omarDuring.json).includes("lina-kitchen-map") && !JSON.stringify(omarDuring.json).includes(originalAddress)
  ));
  await request("POST", "/api/portal/address", {
    cookie: linaLogin.cookie,
    body: { address: originalAddress, instructions: originalInstructions, mapLink: "" },
  });

  const failed = results.filter((item) => !item);
  console.log(`${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
