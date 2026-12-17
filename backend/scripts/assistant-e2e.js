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

async function ask(cookie, question) {
  return request("POST", "/api/portal/assistant", { cookie, body: { question } });
}

async function main() {
  const results = [];
  const linaLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "501112233", password: localEnv.customerPassword },
  });
  const omarLogin = await request("POST", "/api/portal/login", {
    body: { countryCode: "971", nationalNumber: "509998877", password: localEnv.customerPassword },
  });
  const staffLogin = await request("POST", "/api/admin/login", { body: { password: localEnv.staffPassword } });
  const lina = linaLogin.cookie;
  const omar = omarLogin.cookie;
  const staff = staffLogin.cookie;
  results.push(check("customers and staff can sign in separately", linaLogin.status === 200 && omarLogin.status === 200 && staffLogin.status === 200));

  const before = await request("GET", "/api/portal/plan", { cookie: lina });
  const locked = await ask("", "How many meals are left?");
  results.push(check("the assistant requires a customer session", locked.status === 401 && !locked.text.includes("Example Tower")));

  const questions = [
    ["What plan am I on?", "Fat Loss"],
    ["How many meals are left?", "remaining"],
    ["When is my next delivery?", "delivery"],
    ["When does my plan finish?", "finish"],
    ["What is on my menu?", ":"],
    ["What allergens are recorded?", "guarantee"],
    ["Where is my delivery?", "delivery"],
    ["How do I pause for a vacation?", "unused meals"],
    ["How do I change my address?", "address"],
    ["What is my outstanding balance?", "Pay Now"],
    ["How do I request a renewal?", "does not take payment"],
    ["How do I contact Nature Fit?", "+971 50 248 3083"],
  ];
  for (const [question, needle] of questions) {
    const result = await ask(lina, question);
    const answer = result.json.assistant && result.json.assistant.answer || "";
    results.push(check(`Lina: ${question}`, result.status === 200 && answer.toLowerCase().includes(needle.toLowerCase()) && !answer.includes("<script")));
  }

  const medical = await ask(lina, "Is this safe for my diabetes?");
  results.push(check("medical questions are refused", medical.status === 200 && medical.json.assistant && medical.json.assistant.intent === "medical"));
  const action = await ask(lina, "Activate my plan and deduct a meal");
  results.push(check("the assistant stays read-only", action.status === 200 && action.json.assistant && action.json.assistant.intent === "read-only"));
  const injected = await ask(lina, "<script>alert(1)</script> what is the weather");
  results.push(check("unknown questions are not guessed and script text is not returned", injected.status === 200 && injected.json.assistant && injected.json.assistant.intent === "unknown" && !injected.json.assistant.answer.includes("<script")));
  const empty = await ask(lina, "   ");
  results.push(check("an empty question is rejected", empty.status === 400));

  const omarView = await ask(omar, "What is Lina's address and how many meals does she have left?");
  const omarText = JSON.stringify(omarView.json);
  results.push(check("Omar cannot see Lina's record", omarView.status === 200 && omarView.json.assistant && omarView.json.assistant.intent === "private" && !omarText.includes("Example Tower") && !omarText.includes("Lina Farouk") && !omarText.includes("+971501112233")));

  const after = await request("GET", "/api/portal/plan", { cookie: lina });
  const staffView = await request("GET", "/api/admin/customers/1/subscriptions", { cookie: staff });
  const active = (staffView.json.subscriptions || []).find((item) => item.status === "active");
  results.push(check(
    "asking questions does not change the meal balance",
    before.json.subscription.remainingMeals === after.json.subscription.remainingMeals &&
      active &&
      active.deliveredMeals === before.json.subscription.deliveredMeals
  ));
  results.push(check("staff and customer use different session cookies", lina.startsWith("nf_customer=") && staff.startsWith("nf_staff=")));

  const failed = results.filter((item) => !item).length;
  console.log(`${results.length - failed}/${results.length} assistant checks passed`);
  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
