/**
 * End-to-end checks against the local development server.
 * Uses fictional customers only.
 */

const fs = require("fs");
const path = require("path");

const { localScriptEnv } = require("./localScriptEnv");
const localEnv = localScriptEnv();
const base = localEnv.base;
const password = localEnv.customerPassword;
const staffPassword = localEnv.staffPassword;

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

function nextMonday(fromIso) {
  let cursor = fromIso;
  for (let step = 0; step < 8; step += 1) {
    if (isoWeekday(cursor) === 1) return cursor;
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

async function request(method, urlPath, { body, cookie } = {}) {
  const response = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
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
  const cookieHeader = setCookie[0] ? setCookie[0].split(";")[0] : "";
  return { status: response.status, json, cookie: cookieHeader };
}

function check(name, condition, detail) {
  const result = { name, passed: Boolean(condition), detail: detail || "" };
  console.log(`${result.passed ? "PASS" : "FAIL"} ${name}${result.detail ? ` — ${result.detail}` : ""}`);
  return result;
}

async function activate(phone, national) {
  const requested = await request("POST", "/api/portal/password-reset", {
    body: { countryCode: "971", nationalNumber: national },
  });
  const latest = JSON.parse(fs.readFileSync(path.join(__dirname, "../tmp/dev-emails/latest.json"), "utf8"));
  const token = new URL(latest.link).searchParams.get("token");
  const saved = await request("POST", "/api/portal/password", { body: { token, password } });
  return { requested, latest, saved, phone };
}

async function main() {
  const results = [];
  const lina = await activate("+971501112233", "501112233");
  results.push(check("password setup email captured locally", lina.latest.kind === "portal-setup" && lina.latest.to === "lina.farouk.example@example.com"));
  results.push(check("customer password saved", lina.saved.status === 200, `status ${lina.saved.status}`));

  const login = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "501112233", password },
  });
  results.push(check("customer login", login.status === 200, `status ${login.status}`));
  const me = await request("GET", "/api/portal/me", { cookie: login.cookie });
  results.push(check("customer session sees only Lina", me.status === 200 && me.json.customer.fullName === "Lina Farouk"));

  const staff = await request("POST", "/api/admin/login", { body: { password: staffPassword } });
  results.push(check("staff login", staff.status === 200, `status ${staff.status}`));
  const customers = await request("GET", "/api/admin/subscriptions/search?q=Lina", { cookie: staff.cookie });
  const linaId = customers.json.customers && customers.json.customers[0] && customers.json.customers[0].id;
  results.push(check("staff finds fictional customer", Boolean(linaId)));

  const startDate = nextMonday(dubaiDate(new Date()));
  const created = await request("POST", "/api/admin/subscriptions", {
    cookie: staff.cookie,
    body: {
      customerId: linaId,
      planCode: "fat-loss",
      mealsPerDelivery: 2,
      deliveryDayCount: 4,
      weekdays: ["mon"],
      startDate,
      priceAed: "1000.00",
      payment: {
        amountAed: "400.00",
        paidOn: dubaiDate(new Date()),
        method: "bank-transfer",
        reference: "LOCAL-1001",
        notes: "Partial local test payment",
        status: "partial",
      },
    },
  });
  const subscription = created.json.subscription;
  results.push(check("subscription created", created.status === 201 && subscription && subscription.purchasedMeals === 8, `status ${created.status}`));

  const early = await request("POST", `/api/admin/subscriptions/${subscription.id}/activate`, { cookie: staff.cookie, body: {} });
  results.push(check("partial payment blocks activation", early.status === 400));

  const paid = await request("POST", `/api/admin/subscriptions/${subscription.id}/payments`, {
    cookie: staff.cookie,
    body: {
      amountAed: "600.00",
      paidOn: dubaiDate(new Date()),
      method: "cash",
      reference: "LOCAL-1002",
      notes: "Balance received locally",
      status: "paid",
    },
  });
  results.push(check("full payment recorded", paid.status === 200 && paid.json.subscription.paymentStatus === "paid"));

  const active = await request("POST", `/api/admin/subscriptions/${subscription.id}/activate`, { cookie: staff.cookie, body: {} });
  results.push(check("subscription activated", active.status === 200 && active.json.subscription.status === "active"));

  const plan = await request("GET", "/api/portal/plan", { cookie: login.cookie });
  results.push(check(
    "customer sees purchased balance",
    plan.status === 200 && plan.json.subscription.purchasedMeals === 8 && plan.json.subscription.deliveredMeals === 0 && plan.json.subscription.remainingMeals === 8
  ));

  const delivery = active.json.subscription.deliveries[0];
  const confirmed = await request("POST", `/api/admin/subscriptions/${subscription.id}/deliveries/${delivery.id}/confirm`, {
    cookie: staff.cookie,
    body: {},
  });
  results.push(check(
    "delivery deducts two meals",
    confirmed.status === 200 && confirmed.json.subscription.deliveredMeals === 2 && confirmed.json.subscription.remainingMeals === 6
  ));

  const duplicate = await request("POST", `/api/admin/subscriptions/${subscription.id}/deliveries/${delivery.id}/confirm`, {
    cookie: staff.cookie,
    body: {},
  });
  const after = await request("GET", `/api/admin/customers/${linaId}/subscriptions`, { cookie: staff.cookie });
  const current = after.json.subscriptions[0];
  results.push(check("duplicate confirmation is rejected", duplicate.status === 409 && current.deliveredMeals === 2 && current.remainingMeals === 6));

  const omar = await activate("+971509998877", "509998877");
  const omarLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "509998877", password },
  });
  const omarPlan = await request("GET", `/api/portal/plan?customerId=${linaId}`, { cookie: omarLogin.cookie });
  results.push(check(
    "another customer cannot see the subscription",
    omar.saved.status === 200 && omarPlan.status === 200 && omarPlan.json.subscription === null
  ));

  const actions = current.audit.map((item) => item.action);
  results.push(check(
    "audit records payment, activation, and delivery",
    actions.includes("created") && actions.includes("payment_recorded") && actions.includes("activated") && actions.includes("delivery_confirmed")
  ));

  const loggedOut = await request("POST", "/api/admin/logout", { cookie: staff.cookie, body: {} });
  const reused = await request("GET", "/api/admin/customers", { cookie: staff.cookie });
  results.push(check("staff logout invalidates the session", loggedOut.status === 200 && reused.status === 401));

  const staffAgain = await request("POST", "/api/admin/login", { body: { password: staffPassword } });
  const bothCookies = `${staffAgain.cookie}; ${login.cookie}`;
  const pauseStart = current.deliveries.find((item) => item.status === "scheduled").date;
  const later = current.deliveries.filter((item) => item.status === "scheduled");
  const resumeOn = later[later.length - 1].date;
  const beforeMeals = current.remainingMeals;
  const beforeDelivered = current.deliveredMeals;
  const paused = await request("POST", "/api/portal/pause", {
    cookie: login.cookie,
    body: { pauseStart, resumeOn },
  });
  const pausedPlan = paused.json.subscription;
  results.push(check(
    "pause moves unused meals and keeps delivered meals",
    paused.status === 200 &&
      pausedPlan.remainingMeals === beforeMeals &&
      pausedPlan.deliveredMeals === beforeDelivered &&
      pausedPlan.completionDate > current.completionDate &&
      pausedPlan.deliveries.some((item) => item.status === "delivered" && item.date === current.deliveries[0].date)
  ));
  const secondPause = await request("POST", "/api/portal/pause", {
    cookie: login.cookie,
    body: { pauseStart: pausedPlan.completionDate, resumeOn: addDays(pausedPlan.completionDate, 14) },
  });
  results.push(check("a second pause is rejected", secondPause.status === 409 && secondPause.json.subscription == null));
  const planView = await request("GET", "/api/portal/plan", { cookie: login.cookie });
  results.push(check(
    "customer calendar and history show the paused plan",
    planView.status === 200 &&
      planView.json.subscription.history.some((item) => item.status === "delivered") &&
      planView.json.subscription.calendar.length >= 4 &&
      planView.json.subscription.upcoming.length >= 1
  ));

  const address = await request("POST", "/api/portal/address", {
    cookie: login.cookie,
    body: { address: "Example Tower, Al Safa, Dubai", instructions: "Leave at reception" },
  });
  results.push(check(
    "address is saved for the signed-in customer",
    address.status === 200 && address.json.subscription.address === "Example Tower, Al Safa, Dubai"
  ));

  const deadline = await request("POST", "/api/admin/delivery-deadline", {
    cookie: staffAgain.cookie,
    body: { deadline: "00:01" },
  });
  const tomorrow = addDays(dubaiDate(new Date()), 1);
  const tomorrowWeekday = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][isoWeekday(tomorrow) % 7];
  const omarCustomer = await request("GET", "/api/admin/subscriptions/search?q=Omar", { cookie: staffAgain.cookie });
  const omarId = omarCustomer.json.customers[0].id;
  const omarCreated = await request("POST", "/api/admin/subscriptions", {
    cookie: staffAgain.cookie,
    body: {
      customerId: omarId,
      planCode: "balanced",
      mealsPerDelivery: 2,
      deliveryDayCount: 2,
      weekdays: [tomorrowWeekday],
      startDate: tomorrow,
      priceAed: "400.00",
      payment: { amountAed: "400.00", paidOn: dubaiDate(new Date()), method: "cash", status: "paid" },
    },
  });
  const omarSubscription = omarCreated.json.subscription;
  const omarActive = await request("POST", `/api/admin/subscriptions/${omarSubscription.id}/activate`, {
    cookie: staffAgain.cookie,
    body: {},
  });
  const lateAddress = await request("POST", "/api/portal/address", {
    cookie: omarLogin.cookie,
    body: { address: "Example Villa 4, Al Safa, Dubai" },
  });
  const approvedAddress = await request(
    "POST",
    `/api/admin/address-requests/${lateAddress.json.subscription.pendingAddress.id}/approve`,
    { cookie: staffAgain.cookie, body: {} }
  );
  results.push(check(
    "a late address waits for staff approval",
    deadline.status === 200 && omarActive.status === 200 && lateAddress.json.subscription.pendingAddress.status === "pending" &&
      approvedAddress.status === 200 && approvedAddress.json.subscription.address === "Example Villa 4, Al Safa, Dubai"
  ));
  const latePause = await request("POST", "/api/portal/pause", {
    cookie: omarLogin.cookie,
    body: { pauseStart: tomorrow, resumeOn: addDays(tomorrow, 14) },
  });
  const approvedPause = await request("POST", `/api/admin/pauses/${latePause.json.subscription.pause.id}/approve`, {
    cookie: staffAgain.cookie,
    body: {},
  });
  results.push(check(
    "a late pause keeps the meal count until staff approve it",
    latePause.json.subscription.pause.status === "pending" &&
      latePause.json.subscription.purchasedMeals === 4 &&
      approvedPause.status === 200 &&
      approvedPause.json.subscription.purchasedMeals === 4 &&
      approvedPause.json.subscription.deliveredMeals === 0 &&
      approvedPause.json.subscription.completionDate > omarSubscription.completionDate
  ));
  const together = await request("GET", "/api/portal/plan", { cookie: bothCookies });
  const staffList = await request("GET", "/api/admin/pauses", { cookie: bothCookies });
  const staffOut = await request("POST", "/api/admin/logout", { cookie: bothCookies, body: {} });
  const staffAfter = await request("GET", "/api/admin/pauses", { cookie: bothCookies });
  const customerAfter = await request("GET", "/api/portal/plan", { cookie: bothCookies });
  results.push(check(
    "staff and customer cookies work together and staff logout leaves the customer signed in",
    together.status === 200 && together.json.subscription.customerId === linaId && staffList.status === 200 &&
      staffOut.status === 200 && staffAfter.status === 401 && customerAfter.status === 200 && customerAfter.json.subscription.customerId === linaId
  ));

  const failed = results.filter((item) => !item.passed);
  console.log(`${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch((error) => {
  console.error(`E2E failed: ${error.message}`);
  process.exit(1);
});
