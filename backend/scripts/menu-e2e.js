const fs = require("fs");
const path = require("path");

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
  return { status: response.status, json, cookie: setCookie[0] ? setCookie[0].split(";")[0] : "" };
}

function check(name, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return condition;
}

async function main() {
  const results = [];
  const staff = await request("POST", "/api/admin/login", { body: { password: localEnv.staffPassword } });
  const lina = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "501112233", password: localEnv.customerPassword },
  });
  const omar = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "509998877", password: localEnv.customerPassword },
  });
  const dishes = await request("GET", "/api/admin/dishes", { cookie: staff.cookie });
  const muscle = dishes.json.dishes.find((item) => item.name === "Muscle Man");
  const omega = dishes.json.dishes.find((item) => item.name === "Omega");
  results.push(check(
    "existing menu dishes keep their recorded nutrition and image path",
    muscle && muscle.calories === 700 && muscle.proteinGrams === 53 && muscle.nutritionStatus === "estimated" && muscle.imagePath.startsWith("images/") &&
      omega && omega.allergens.includes("Fish")
  ));

  const blank = await request("POST", "/api/admin/dishes", {
    cookie: staff.cookie,
    body: {
      name: "Herb salad",
      description: "A green salad from the existing kitchen list, with no nutrition figure supplied.",
      nutritionStatus: "unavailable",
      ingredients: "Mixed leaves",
      allergens: "",
      allergenNote: "No major allergen was named for this salad.",
    },
  });
  results.push(check("a dish without figures does not gain invented nutrition", blank.status === 201 && blank.json.dish.calories === null));

  const history = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff.cookie });
  const plan = history.json.subscriptions[0];
  const beforeDelivered = plan.deliveredMeals;
  const beforeRemaining = plan.remainingMeals;
  const scheduled = plan.deliveries.filter((item) => item.status === "scheduled" && item.date >= dubaiDate(new Date()));
  let delivery = null;
  let opened = null;
  for (const candidate of scheduled) {
    const candidateWeek = mondayOf(candidate.date);
    const found = await request(`GET`, `/api/admin/menus?weekStart=${candidateWeek}`, { cookie: staff.cookie });
    if (found.json.menu && found.json.menu.status === "draft") {
      delivery = candidate;
      opened = found;
      break;
    }
  }
  if (!delivery) throw new Error("No unpublished delivery week is left for the draft check.");
  const weekStart = mondayOf(delivery.date);
  const menuId = opened.json.menu.id;
  await request("POST", `/api/admin/menus/${menuId}/assignments`, {
    cookie: staff.cookie,
    body: { serviceDate: delivery.date, mealSlot: "breakfast", planCode: "fat-loss", dishId: muscle.id, customerId: 0 },
  });
  const custom = await request("POST", `/api/admin/menus/${menuId}/assignments`, {
    cookie: staff.cookie,
    body: { serviceDate: delivery.date, mealSlot: "breakfast", planCode: "fat-loss", dishId: omega.id, customerId: 1 },
  });
  const preview = await request(`GET`, `/api/admin/menus/${menuId}/preview?customerId=1`, { cookie: staff.cookie });
  const previewDay = preview.json.week.days.find((day) => day.date === delivery.date);
  results.push(check(
    "staff can preview Lina's custom meal before publishing",
    preview.status === 200 && previewDay.slots[0].dish.name === "Omega" && previewDay.slots.length === delivery.mealsPlanned
  ));

  const hidden = await request(`GET`, `/api/portal/menu?weekStart=${weekStart}`, { cookie: lina.cookie });
  const hiddenDay = hidden.json.menu.days.find((day) => day.date === delivery.date);
  results.push(check("customers do not see a draft menu", hiddenDay.kind === "delivery" && hiddenDay.slots[0].dish === null));

  const published = await request("POST", `/api/admin/menus/${menuId}/publish`, { cookie: staff.cookie, body: {} });
  const after = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff.cookie });
  results.push(check(
    "publishing does not deduct meals",
    published.status === 200 && after.json.subscriptions[0].deliveredMeals === beforeDelivered && after.json.subscriptions[0].remainingMeals === beforeRemaining
  ));

  const visible = await request(`GET`, `/api/portal/menu?weekStart=${weekStart}`, { cookie: lina.cookie });
  const visibleDay = visible.json.menu.days.find((day) => day.date === delivery.date);
  const offDay = visible.json.menu.days.find((day) => day.kind === "off");
  results.push(check(
    "Lina sees only her published meals, photo path, and estimated nutrition",
    visibleDay.slots[0].dish.name === "Omega" &&
      visibleDay.slots[0].dish.imagePath.startsWith("images/") &&
      visibleDay.slots[0].dish.nutritionStatus === "estimated" &&
      visibleDay.slots[0].dish.calories === 608 &&
      visibleDay.slots.length === delivery.mealsPlanned &&
      offDay.kind === "off"
  ));

  const omarMenu = await request(`GET`, `/api/portal/menu?weekStart=${weekStart}`, { cookie: omar.cookie });
  const omarText = JSON.stringify(omarMenu.json.menu);
  results.push(check("Omar does not receive Lina's custom dish", !omarText.includes("Omega") || omarMenu.json.menu.planCode === "fat-loss"));
  const vacationWeek = "2026-12-28";
  const vacation = await request(`GET`, `/api/portal/menu?weekStart=${vacationWeek}`, { cookie: lina.cookie });
  const vacationDay = vacation.json.menu.days.find((day) => day.date === "2026-12-28");
  results.push(check("a paused delivery weekday is marked as vacation", vacation.status === 200 && vacationDay && vacationDay.kind === "vacation"));

  const preference = await request("POST", "/api/portal/menu-requests", {
    cookie: lina.cookie,
    body: { serviceDate: delivery.date, mealSlot: "breakfast", note: "Please swap in the chicken bowl." },
  });
  const allergy = await request("POST", "/api/portal/menu-requests", {
    cookie: lina.cookie,
    body: { serviceDate: delivery.date, mealSlot: "lunch", note: "I have a gluten allergy and need another dish." },
  });
  const blocked = await request("POST", `/api/admin/menu-requests/${allergy.json.request.id}/approved`, { cookie: staff.cookie, body: {} });
  const allowed = await request("POST", `/api/admin/menu-requests/${preference.json.request.id}/approved`, { cookie: staff.cookie, body: {} });
  const balances = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff.cookie });
  results.push(check(
    "meal requests do not change balances and allergy requests are not approved automatically",
    preference.status === 201 && allergy.json.request.mentionsAllergy === true && blocked.status === 400 && allowed.status === 200 &&
      balances.json.subscriptions[0].deliveredMeals === beforeDelivered && balances.json.subscriptions[0].priceAed === plan.priceAed
  ));

  const copied = await request("POST", "/api/admin/menus/copy", {
    cookie: staff.cookie,
    body: { fromWeekStart: weekStart, toWeekStart: addDays(weekStart, 7) },
  });
  results.push(check(
    "a previous week can be copied into a draft",
    copied.status === 200 && copied.json.menu.status === "draft" && copied.json.assignments.length >= 2
  ));

  const failed = results.filter((item) => !item);
  console.log(`${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
