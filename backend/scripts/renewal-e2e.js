const mysql = require("mysql2/promise");
const { localScriptEnv } = require("./localScriptEnv");
const localEnv = localScriptEnv();
const base = localEnv.base;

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

async function main() {
  const results = [];
  const staffLogin = await request("POST", "/api/admin/login", { body: { password: localEnv.staffPassword } });
  const linaLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "501112233", password: localEnv.customerPassword },
  });
  const omarLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "509998877", password: localEnv.customerPassword },
  });
  const staff = staffLogin.cookie;
  const lina = linaLogin.cookie;
  const omar = omarLogin.cookie;
  results.push(check("staff and both customers can sign in", staffLogin.status === 200 && linaLogin.status === 200 && omarLogin.status === 200));

  const locked = await request("GET", "/api/portal/renewal");
  const staffLocked = await request("GET", "/api/admin/renewals");
  results.push(check("renewal data stays behind sign-in", locked.status === 401 && staffLocked.status === 401 && !locked.text.includes("+971")));

  const beforeLina = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  const beforeOmar = await request("GET", "/api/admin/customers/2/subscriptions", { cookie: staff });
  const linaPlan = beforeLina.json.subscriptions.find((item) => item.status === "active");
  const omarPlan = beforeOmar.json.subscriptions.find((item) => item.status === "active");
  if (!linaPlan || !omarPlan) throw new Error("Lina and Omar need their active plans.");

  let current = await request("GET", "/api/portal/renewal", { cookie: lina });
  const open = current.json.renewal && current.json.renewal.request;
  if (open && ["pending", "contacted", "awaiting_payment", "confirmed"].includes(open.status)) {
    if (open.status === "pending") await request("POST", `/api/portal/renewals/${open.id}/withdraw`, { cookie: lina, body: {} });
    else await request("POST", `/api/admin/renewals/${open.id}/cancel`, { cookie: staff, body: {} });
  }

  const requested = await request("POST", "/api/portal/renewals", {
    cookie: lina,
    body: { planCode: "balanced", mealsPerDelivery: 2, deliveryDayCount: 4, weekdays: ["mon", "wed"], notes: "Please call before the next plan." },
  });
  results.push(check("Lina can request a renewal while her plan is active", requested.status === 201 && requested.json.request.status === "pending"));
  results.push(check("the confirmation says Nature Fit will contact her", String(requested.json.confirmation || "").includes("does not take payment")));

  const duplicate = await request("POST", "/api/portal/renewals", {
    cookie: lina,
    body: { planCode: "fat-loss", mealsPerDelivery: 1, deliveryDayCount: 2, weekdays: ["fri"], notes: "" },
  });
  results.push(check("a second open request is refused", duplicate.status === 409));

  const omarView = await request("GET", "/api/portal/renewal", { cookie: omar });
  const omarText = JSON.stringify(omarView.json);
  results.push(check("Omar cannot see Lina's renewal", omarView.status === 200 && !omarText.includes("Please call before the next plan") && !omarText.includes("Example Tower")));
  const stolen = await request("POST", `/api/portal/renewals/${requested.json.request.id}/withdraw`, { cookie: omar, body: {} });
  results.push(check("Omar cannot withdraw Lina's request", stolen.status === 404));

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    await connection.query("DELETE FROM reminder_dispatches");
  } finally {
    await connection.end();
  }

  const widened = await request("POST", "/api/admin/reminder-settings", { cookie: staff, body: { remainingMeals: 6, completionDays: 60 } });
  const first = await request("POST", "/api/admin/renewals/reminders/send", { cookie: staff, body: {} });
  const second = await request("POST", "/api/admin/renewals/reminders/send", { cookie: staff, body: {} });
  const restored = await request("POST", "/api/admin/reminder-settings", { cookie: staff, body: { remainingMeals: 4, completionDays: 7 } });
  results.push(check("staff can widen and restore reminder settings", widened.status === 200 && restored.json.settings.remainingMeals === 4 && restored.json.settings.completionDays === 7));
  results.push(check("due reminder emails send once", first.status === 200 && first.json.sent >= 1 && second.json.sent === 0 && second.json.skipped >= 1));

  const afterLina = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  const afterOmar = await request("GET", "/api/admin/customers/2/subscriptions", { cookie: staff });
  const linaAfter = afterLina.json.subscriptions.find((item) => item.id === linaPlan.id);
  const omarAfter = afterOmar.json.subscriptions.find((item) => item.id === omarPlan.id);
  results.push(check("existing meal balances stay unchanged", linaAfter.deliveredMeals === linaPlan.deliveredMeals && linaAfter.remainingMeals === linaPlan.remainingMeals && omarAfter.deliveredMeals === omarPlan.deliveredMeals));
  results.push(check("no queued plan was left on the live data", !afterLina.json.subscriptions.some((item) => item.status === "queued") && !afterOmar.json.subscriptions.some((item) => item.status === "queued")));

  const board = await request("GET", "/api/admin/renewals", { cookie: staff });
  const pending = board.json.renewals && board.json.renewals.pending.find((item) => item.customerName === "Lina Farouk");
  results.push(check("staff can see the pending renewal", Boolean(pending) && pending.notes === "Please call before the next plan."));
  results.push(check("the customer page does not offer payment", !requested.text.includes("Pay Now")));

  const failed = results.filter((item) => !item).length;
  console.log(`${results.length - failed}/${results.length} renewal checks passed`);
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
