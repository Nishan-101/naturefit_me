(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");
  let customers = [];
  let plans = [];
  let openCustomerId = null;

  function line(parent, text) {
    const node = document.createElement("p");
    node.textContent = text;
    parent.appendChild(node);
  }

  function cell(row, text) {
    const node = document.createElement("td");
    node.textContent = text;
    row.appendChild(node);
    return node;
  }

  function button(label, action) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "btn btn-outline";
    node.textContent = label;
    node.addEventListener("click", action);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function pill(text) {
    const node = document.createElement("span");
    node.className = "status";
    node.textContent = text || "None";
    return node;
  }

  function customerName(id) {
    const person = customers.find((item) => item.id === id);
    return person ? person.fullName : "Customer " + id;
  }

  function show(name) {
    document.querySelectorAll("[data-screen]").forEach((item) => {
      item.setAttribute("aria-current", item.dataset.screen === name ? "true" : "false");
    });
    ["dashboard", "customers", "plans", "deliveries", "payments"].forEach((item) => {
      document.getElementById("screen-" + item).hidden = item !== name;
    });
  }

  function dubaiToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }

  async function loadDashboard() {
    const result = await api("/api/admin/ops/dashboard");
    const dash = result.dashboard;
    const stats = document.getElementById("stats");
    clear(stats);
    [
      ["Customers", dash.totalCustomers],
      ["Active plans", dash.activePlans],
      ["Paused plans", dash.pausedPlans],
      ["Completed plans", dash.completedPlans],
      ["Expired plans", dash.expiredPlans],
      ["Today's deliveries", dash.todayDeliveries],
      ["Today's meals", dash.todayMeals],
      ["Outstanding AED", dash.outstanding],
    ].forEach((pair) => {
      const card = document.createElement("article");
      card.className = "stat";
      const strong = document.createElement("strong");
      strong.textContent = pair[1];
      card.appendChild(strong);
      card.appendChild(document.createTextNode(pair[0]));
      stats.appendChild(card);
    });
    const completions = document.getElementById("completions");
    clear(completions);
    if (!dash.upcomingCompletions.length) line(completions, "No plans finish in the next 7 days.");
    dash.upcomingCompletions.forEach((item) => line(completions, item.customerName + " · " + item.planName + " · " + item.completionDate));
  }

  function fillCustomer(item) {
    document.getElementById("customerForm").hidden = false;
    document.getElementById("customerId").value = item ? item.id : "";
    document.getElementById("customerName").value = item ? item.fullName : "";
    document.getElementById("customerPhone").value = item ? String(item.phone || "").replace(/^\+971/, "") : "";
    document.getElementById("customerEmail").value = item ? item.email : "";
    document.getElementById("customerAddress").value = item ? item.address : "";
    document.getElementById("customerAllergies").value = item ? item.allergies : "";
    document.getElementById("customerDiet").value = item ? item.diet : "";
    document.getElementById("customerInstructions").value = item ? item.instructions : "";
    document.getElementById("customerPassword").value = "";
  }

  async function loadCustomers() {
    const query = document.getElementById("customerQuery").value.trim();
    const statusFilter = document.getElementById("customerStatus").value;
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (statusFilter) params.set("status", statusFilter);
    const result = await api("/api/admin/ops/customers" + (params.toString() ? "?" + params.toString() : ""));
    customers = result.customers;
    const body = document.getElementById("customerTable");
    clear(body);
    if (!customers.length) {
      const row = document.createElement("tr");
      const empty = cell(row, "No meal plan customers yet. Add the first customer to start.");
      empty.colSpan = 5;
      body.appendChild(row);
      return;
    }
    customers.forEach((item) => {
      const row = document.createElement("tr");
      cell(row, item.fullName);
      cell(row, item.phone);
      cell(row, item.planName || "No plan");
      const statusCell = document.createElement("td");
      statusCell.appendChild(pill(item.planStatus || "none"));
      row.appendChild(statusCell);
      const action = document.createElement("td");
      action.appendChild(button("Open", () => openProfile(item.id)));
      row.appendChild(action);
      body.appendChild(row);
    });
  }

  function fillPlan(plan, renew) {
    document.getElementById("planId").value = renew ? "" : plan.id;
    document.getElementById("renewFrom").value = renew ? plan.id : "";
    document.getElementById("planCustomer").value = plan.customerId;
    document.getElementById("planName").value = plan.planName;
    document.getElementById("planStart").value = plan.startDate;
    document.getElementById("planMeals").value = plan.purchasedMeals;
    document.getElementById("planPerDay").value = plan.mealsPerDelivery;
    document.getElementById("planPrice").value = plan.payment.original;
    document.getElementById("planDiscount").value = plan.payment.discount;
    document.getElementById("planTime").value = plan.deliveryTime || "";
    document.getElementById("planAddress").value = plan.address || "";
    document.getElementById("planNotes").value = plan.staffNotes || "";
    document.getElementById("paymentPlan").value = renew ? "" : plan.id;
    document.querySelectorAll("input[name='weekday']").forEach((item) => {
      item.checked = plan.weekdays.includes(item.value);
    });
  }

  function renderProfilePlan(plan) {
    const box = document.getElementById("profilePlan");
    const card = document.createElement("article");
    card.className = "sheet-row";
    line(card, plan.planName + " · " + plan.status);
    line(card, plan.remainingMeals + " meals left · " + plan.remainingDays + " delivery days left · finishes " + plan.completionDate);
    line(card, "AED " + plan.payment.finalPrice + " · paid " + plan.payment.paid + " · outstanding " + plan.payment.outstanding + " · " + plan.payment.statusLabel);
    line(card, "Address: " + (plan.address || "Not set") + (plan.deliveryTime ? " · " + plan.deliveryTime : ""));
    if (plan.staffNotes) line(card, "Internal note: " + plan.staffNotes);
    const actions = document.createElement("div");
    actions.className = "row-actions";
    actions.appendChild(button("Edit plan", () => fillPlan(plan, false)));
    actions.appendChild(button("Renew", () => fillPlan(plan, true)));
    actions.appendChild(button("Use for payment", () => { document.getElementById("paymentPlan").value = plan.id; }));
    actions.appendChild(button("Pause", async () => {
      const pauseStart = window.prompt("Pause start date (YYYY-MM-DD)");
      const resumeOn = window.prompt("Resume date (YYYY-MM-DD)");
      if (!pauseStart || !resumeOn) return;
      await api("/api/admin/ops/plans/" + plan.id + "/pause", { method: "POST", body: { pauseStart, resumeOn } });
      await openProfile(plan.customerId);
    }));
    actions.appendChild(button("Resume", async () => {
      await api("/api/admin/ops/plans/" + plan.id + "/resume", { method: "POST", body: {} });
      await openProfile(plan.customerId);
    }));
    actions.appendChild(button("Cancel plan", async () => {
      const reason = window.prompt("Reason for cancelling");
      if (!reason) return;
      await api("/api/admin/ops/plans/" + plan.id + "/cancel", { method: "POST", body: { reason } });
      await openProfile(plan.customerId);
    }));
    card.appendChild(actions);
    plan.deliveries.forEach((delivery) => {
      const row = document.createElement("p");
      row.textContent = delivery.deliveryDate + " · " + delivery.mealsPlanned + " meals · " + delivery.status;
      card.appendChild(row);
      if (delivery.status === "scheduled" || delivery.status === "pending") {
        const mark = button("Confirm delivered", async () => {
          await api("/api/admin/ops/deliveries/" + delivery.id + "/status", { method: "POST", body: { status: "delivered" } });
          await openProfile(plan.customerId);
        });
        card.appendChild(mark);
      }
    });
    plan.paymentHistory.forEach((payment) => line(card, "Payment " + payment.paidOn + " · AED " + payment.amount + " · " + payment.method));
    box.appendChild(card);
  }

  async function openProfile(id) {
    openCustomerId = id;
    show("customers");
    document.getElementById("customerForm").hidden = true;
    document.getElementById("customerDirectory").hidden = true;
    document.getElementById("customerProfile").hidden = false;
    const person = customers.find((item) => item.id === id) || (await api("/api/admin/ops/customers")).customers.find((item) => item.id === id);
    document.getElementById("profileName").textContent = person ? person.fullName : "Customer";
    const body = document.getElementById("profileBody");
    clear(body);
    if (person) {
      line(body, person.phone + (person.email ? " · " + person.email : ""));
      line(body, person.address || "No delivery address recorded.");
      if (person.allergies) line(body, "Allergies: " + person.allergies);
      if (person.diet) line(body, "Diet: " + person.diet);
      if (person.instructions) line(body, "Instructions: " + person.instructions);
      body.appendChild(button("Edit details", () => fillCustomer(person)));
      body.appendChild(button("Remove customer", async () => {
        const confirmText = window.prompt("Type DELETE to remove " + person.fullName + ".");
        if (confirmText !== "DELETE") return;
        await api("/api/admin/ops/customers/" + person.id, { method: "DELETE", body: { confirm: "DELETE" } });
        document.getElementById("customerProfile").hidden = true;
        document.getElementById("customerDirectory").hidden = false;
        await refresh();
      }));
    }
    document.getElementById("planCustomer").value = id;
    document.getElementById("planId").value = "";
    document.getElementById("renewFrom").value = "";
    const result = await api("/api/admin/ops/plans?customerId=" + id);
    const box = document.getElementById("profilePlan");
    clear(box);
    document.getElementById("paymentForm").hidden = !result.plans.length;
    document.getElementById("paymentHeading").hidden = !result.plans.length;
    if (!result.plans.length) line(box, "No meal plan has been assigned yet.");
    result.plans.forEach(renderProfilePlan);
    if (result.plans[0]) document.getElementById("paymentPlan").value = result.plans[0].id;
  }

  async function loadPlans() {
    const result = await api("/api/admin/ops/plans");
    plans = result.plans;
    const planBody = document.getElementById("planTable");
    const paymentBody = document.getElementById("paymentTable");
    clear(planBody);
    clear(paymentBody);
    if (!plans.length) {
      const row = document.createElement("tr");
      const empty = cell(row, "No meal plans yet.");
      empty.colSpan = 6;
      planBody.appendChild(row);
      const payRow = document.createElement("tr");
      const payEmpty = cell(payRow, "No payments yet.");
      payEmpty.colSpan = 6;
      paymentBody.appendChild(payRow);
      return;
    }
    plans.forEach((plan) => {
      const row = document.createElement("tr");
      cell(row, customerName(plan.customerId));
      cell(row, plan.planName);
      const statusCell = document.createElement("td");
      statusCell.appendChild(pill(plan.status));
      row.appendChild(statusCell);
      cell(row, String(plan.remainingMeals));
      cell(row, plan.payment.outstanding);
      const action = document.createElement("td");
      action.appendChild(button("Open", () => openProfile(plan.customerId)));
      row.appendChild(action);
      planBody.appendChild(row);

      const pay = document.createElement("tr");
      cell(pay, customerName(plan.customerId));
      cell(pay, plan.planName);
      cell(pay, plan.payment.finalPrice);
      cell(pay, plan.payment.paid);
      cell(pay, plan.payment.outstanding);
      const payStatus = document.createElement("td");
      payStatus.appendChild(pill(plan.payment.statusLabel));
      pay.appendChild(payStatus);
      paymentBody.appendChild(pay);
    });
  }

  async function loadDeliveries() {
    const date = document.getElementById("deliveryDate").value;
    const result = await api("/api/admin/ops/deliveries?date=" + encodeURIComponent(date));
    const sheet = document.getElementById("deliverySheet");
    clear(sheet);
    line(sheet, result.sheet.date + " · " + result.sheet.deliveries.length + " stops · " + result.sheet.meals + " meals");
    if (!result.sheet.deliveries.length) line(sheet, "No deliveries on this date.");
    result.sheet.deliveries.forEach((item) => {
      const card = document.createElement("article");
      card.className = "sheet-row";
      line(card, item.customerName + " · " + item.phone + " · " + item.meals + " meals · " + item.status);
      line(card, item.address + (item.time ? " · " + item.time : ""));
      if (item.allergies) line(card, "Allergies: " + item.allergies);
      if (item.staffNotes) line(card, "Staff note: " + item.staffNotes);
      const actions = document.createElement("div");
      actions.className = "row-actions no-print";
      ["pending", "delivered", "skipped", "cancelled"].forEach((next) => {
        actions.appendChild(button(next, async () => {
          const needsReason = next === "skipped" || next === "cancelled" || item.status === "delivered";
          const reason = needsReason ? window.prompt("Reason for marking this " + next) : "";
          if (needsReason && !reason) return;
          await api("/api/admin/ops/deliveries/" + item.id + "/status", { method: "POST", body: { status: next, reason: reason || "" } });
          await loadDeliveries();
        }));
      });
      card.appendChild(actions);
      sheet.appendChild(card);
    });
  }

  async function refresh() {
    await Promise.all([loadDashboard(), loadCustomers(), loadPlans(), loadDeliveries()]);
  }

  document.querySelectorAll("[data-screen]").forEach((item) => {
    item.addEventListener("click", () => show(item.dataset.screen));
  });
  document.getElementById("addCustomer").addEventListener("click", () => {
    document.getElementById("customerProfile").hidden = true;
    document.getElementById("customerDirectory").hidden = false;
    fillCustomer(null);
  });
  document.getElementById("closeProfile").addEventListener("click", () => {
    document.getElementById("customerProfile").hidden = true;
    document.getElementById("customerDirectory").hidden = false;
  });
  document.getElementById("customerSearch").addEventListener("submit", async (event) => {
    event.preventDefault();
    try { await loadCustomers(); } catch (error) { setStatus(status, error.message, "error"); }
  });
  document.getElementById("customerForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = document.getElementById("customerId").value;
    const body = {
      fullName: document.getElementById("customerName").value,
      countryCode: "971",
      nationalNumber: document.getElementById("customerPhone").value,
      email: document.getElementById("customerEmail").value,
      address: document.getElementById("customerAddress").value,
      allergies: document.getElementById("customerAllergies").value,
      diet: document.getElementById("customerDiet").value,
      instructions: document.getElementById("customerInstructions").value,
    };
    try {
      const saved = id
        ? await api("/api/admin/ops/customers/" + id, { method: "PATCH", body })
        : await api("/api/admin/ops/customers", { method: "POST", body });
      const password = document.getElementById("customerPassword").value;
      if (password) await api("/api/admin/ops/customers/" + saved.customer.id + "/password", { method: "POST", body: { password } });
      document.getElementById("customerForm").hidden = true;
      setStatus(status, "Customer saved.", "success");
      await refresh();
      await openProfile(saved.customer.id);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("profilePassword").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/admin/ops/customers/" + openCustomerId + "/password", {
        method: "POST",
        body: { password: document.getElementById("profilePasswordValue").value },
      });
      document.getElementById("profilePasswordValue").value = "";
      setStatus(status, "Password saved. Earlier customer sessions are signed out.", "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("planForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const weekdays = Array.from(document.querySelectorAll("input[name='weekday']:checked")).map((item) => item.value);
    const body = {
      customerId: Number(document.getElementById("planCustomer").value),
      planName: document.getElementById("planName").value,
      startDate: document.getElementById("planStart").value,
      totalMeals: Number(document.getElementById("planMeals").value),
      mealsPerDelivery: Number(document.getElementById("planPerDay").value),
      originalPrice: document.getElementById("planPrice").value,
      discount: document.getElementById("planDiscount").value,
      deliveryTime: document.getElementById("planTime").value,
      address: document.getElementById("planAddress").value,
      staffNotes: document.getElementById("planNotes").value,
      weekdays,
    };
    try {
      const id = document.getElementById("planId").value;
      const renewFrom = document.getElementById("renewFrom").value;
      const path = renewFrom ? "/api/admin/ops/plans/" + renewFrom + "/renew" : id ? "/api/admin/ops/plans/" + id : "/api/admin/ops/plans";
      await api(path, { method: id && !renewFrom ? "PATCH" : "POST", body });
      setStatus(status, "Meal plan saved.", "success");
      await refresh();
      await openProfile(Number(body.customerId));
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("paymentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/admin/ops/plans/" + document.getElementById("paymentPlan").value + "/payments", {
        method: "POST",
        body: {
          amount: document.getElementById("paymentAmount").value,
          paidOn: document.getElementById("paymentDate").value,
          method: document.getElementById("paymentMethod").value,
        },
      });
      document.getElementById("paymentAmount").value = "";
      setStatus(status, "Payment recorded.", "success");
      await refresh();
      if (openCustomerId) await openProfile(openCustomerId);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("deliveryDateForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try { await loadDeliveries(); } catch (error) { setStatus(status, error.message, "error"); }
  });
  document.getElementById("printDeliveries").addEventListener("click", () => window.print());

  document.addEventListener("naturefit-admin-ready", () => {
    const today = dubaiToday();
    document.getElementById("deliveryDate").value = today;
    document.getElementById("paymentDate").value = today;
    document.getElementById("planStart").value = today;
    refresh().catch((error) => setStatus(status, error.message, "error"));
  });
})();
