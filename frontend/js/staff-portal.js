(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");

  function line(parent, text) {
    const node = document.createElement("p");
    node.textContent = text;
    parent.appendChild(node);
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

  function show(name) {
    document.querySelectorAll("[data-screen]").forEach((item) => {
      item.setAttribute("aria-current", item.dataset.screen === name ? "true" : "false");
    });
    ["dashboard", "customers", "plans", "deliveries", "payments"].forEach((item) => {
      document.getElementById("screen-" + item).hidden = item !== name;
    });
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
    const list = document.getElementById("customerList");
    clear(list);
    if (!result.customers.length) line(list, "No customers yet.");
    result.customers.forEach((item) => {
      const card = document.createElement("article");
      card.className = "person";
      line(card, item.fullName + " · " + item.phone);
      line(card, (item.planName || "No open plan") + (item.planStatus ? " · " + item.planStatus : ""));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.appendChild(button("Edit", () => fillCustomer(item)));
      actions.appendChild(button("Delete", async () => {
        const confirmText = window.prompt("Type DELETE to remove " + item.fullName + ".");
        if (confirmText !== "DELETE") return;
        await api("/api/admin/ops/customers/" + item.id, { method: "DELETE", body: { confirm: "DELETE" } });
        setStatus(status, "Customer removed.", "success");
        await loadCustomers();
      }));
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  async function loadPlans() {
    const result = await api("/api/admin/ops/plans");
    const list = document.getElementById("planList");
    const payments = document.getElementById("paymentList");
    clear(list);
    clear(payments);
    if (!result.plans.length) line(list, "No meal plans yet.");
    result.plans.forEach((plan) => {
      const card = document.createElement("article");
      card.className = "person";
      line(card, "#" + plan.id + " · " + plan.planName + " · " + plan.status);
      line(card, plan.remainingMeals + " meals left · " + plan.remainingDays + " delivery days left · finishes " + plan.completionDate);
      line(card, "AED " + plan.payment.finalPrice + " · paid " + plan.payment.paid + " · outstanding " + plan.payment.outstanding + " · " + plan.payment.statusLabel);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.appendChild(button("Edit", () => fillPlan(plan, false)));
      actions.appendChild(button("Renew", () => fillPlan(plan, true)));
      actions.appendChild(button("Pause", async () => {
        const pauseStart = window.prompt("Pause start date (YYYY-MM-DD)");
        const resumeOn = window.prompt("Resume date (YYYY-MM-DD)");
        if (!pauseStart || !resumeOn) return;
        await api("/api/admin/ops/plans/" + plan.id + "/pause", { method: "POST", body: { pauseStart, resumeOn } });
        await loadPlans();
      }));
      actions.appendChild(button("Resume", async () => {
        await api("/api/admin/ops/plans/" + plan.id + "/resume", { method: "POST", body: {} });
        await loadPlans();
      }));
      actions.appendChild(button("Cancel", async () => {
        const reason = window.prompt("Reason for cancelling");
        if (!reason) return;
        await api("/api/admin/ops/plans/" + plan.id + "/cancel", { method: "POST", body: { reason } });
        await loadPlans();
      }));
      card.appendChild(actions);
      list.appendChild(card);
      plan.paymentHistory.forEach((payment) => {
        line(payments, "Plan " + plan.id + " · AED " + payment.amount + " · " + payment.paidOn + " · " + payment.method);
      });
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
          const reason = next === "delivered" && item.status !== "delivered" ? "" : window.prompt("Reason for marking this " + next);
          if (next !== "pending" && next !== "delivered" && !reason) return;
          if (item.status === "delivered" && !reason) return;
          await api("/api/admin/ops/deliveries/" + item.id + "/status", { method: "POST", body: { status: next, reason: reason || "" } });
          await loadDeliveries();
        }));
      });
      card.appendChild(actions);
      sheet.appendChild(card);
    });
  }

  document.querySelectorAll("[data-screen]").forEach((item) => {
    item.addEventListener("click", () => show(item.dataset.screen));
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
      if (password) {
        await api("/api/admin/ops/customers/" + saved.customer.id + "/password", { method: "POST", body: { password } });
      }
      fillCustomer(null);
      setStatus(status, "Customer saved.", "success");
      await loadCustomers();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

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
    document.querySelectorAll("input[name='weekday']").forEach((item) => {
      item.checked = plan.weekdays.includes(item.value);
    });
  }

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
      document.getElementById("planId").value = "";
      document.getElementById("renewFrom").value = "";
      setStatus(status, "Meal plan saved.", "success");
      await loadPlans();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("deliveryDateForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try { await loadDeliveries(); } catch (error) { setStatus(status, error.message, "error"); }
  });
  document.getElementById("printDeliveries").addEventListener("click", () => window.print());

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
      setStatus(status, "Payment recorded.", "success");
      await loadPlans();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.addEventListener("naturefit-admin-ready", () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    document.getElementById("deliveryDate").value = today;
    document.getElementById("paymentDate").value = today;
    document.getElementById("planStart").value = today;
    Promise.all([loadDashboard(), loadCustomers(), loadPlans(), loadDeliveries()]).catch((error) => setStatus(status, error.message, "error"));
  });
})();
