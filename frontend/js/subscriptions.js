(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");
  const results = document.getElementById("subResults");
  const selected = document.getElementById("subSelected");
  const history = document.getElementById("subHistory");
  let customerId = 0;

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function addText(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function formatDate(iso) {
    if (!iso) return "";
    const [year, month, day] = iso.split("-").map(Number);
    const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return `${day} ${names[month - 1]} ${year}`;
  }

  function statusLabel(value) {
    if (value === "active") return "Active";
    if (value === "completed") return "Completed";
    if (value === "cancelled") return "Cancelled";
    if (value === "queued") return "Queued";
    return "Waiting for activation";
  }

  async function loadHistory() {
    clear(history);
    if (!customerId) return;
    const result = await api(`/api/admin/customers/${customerId}/subscriptions`);
    if (!result.subscriptions.length) {
      addText(history, "p", "No subscriptions for this customer yet.");
      return;
    }
    result.subscriptions.forEach((item) => history.appendChild(renderSubscription(item)));
  }

  function renderSubscription(item) {
    const card = document.createElement("article");
    card.className = "inquiry-card";
    addText(card, "h3", `${item.planName} · ${statusLabel(item.status)}`);
    addText(
      card,
      "p",
      `${item.purchasedMeals} purchased, ${item.deliveredMeals} delivered, ${item.remainingMeals} remaining. ${formatDate(item.startDate)} to ${formatDate(item.completionDate)}. AED ${item.priceAed}. ${item.paymentStatusLabel}.`
    );
    if (item.pause) {
      addText(card, "p", `Pause ${item.pause.status}: ${formatDate(item.pause.pauseStart)} until ${formatDate(item.pause.resumeOn)}. ${item.pause.mealsMoved} unused meals moved.`);
    }
    if (item.address) addText(card, "p", `Delivery address: ${item.address}${item.instructions ? `. ${item.instructions}` : ""}`);
    if (item.pendingAddress) addText(card, "p", `Address waiting for approval: ${item.pendingAddress.address}`);
    item.payments.forEach((payment) => {
      addText(
        card,
        "p",
        `Payment ${formatDate(payment.paidOn)}: AED ${payment.amountAed} by ${payment.methodLabel}${payment.reference ? `, ${payment.reference}` : ""}${payment.notes ? `. ${payment.notes}` : ""}`
      );
    });
    item.deliveries.forEach((delivery) => {
      const row = document.createElement("p");
      row.textContent = `${formatDate(delivery.date)}: ${delivery.mealsPlanned} meals, ${delivery.status}.`;
      if (item.status === "active" && delivery.status === "scheduled") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-outline btn-small";
        button.textContent = "Mark delivered";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try {
            await api(`/api/admin/subscriptions/${item.id}/deliveries/${delivery.id}/confirm`, { method: "POST", body: {} });
            setStatus(status, "Delivery confirmed. Meals were deducted once.", "success");
            await loadHistory();
          } catch (error) {
            setStatus(status, error.message, "error");
            button.disabled = false;
          }
        });
        row.appendChild(document.createTextNode(" "));
        row.appendChild(button);
      }
      card.appendChild(row);
    });
    if (item.status === "pending") {
      const activate = document.createElement("button");
      activate.type = "button";
      activate.className = "ps-btn";
      activate.textContent = "Activate after full payment";
      activate.disabled = item.paymentStatus !== "paid";
      activate.addEventListener("click", async () => {
        try {
          await api(`/api/admin/subscriptions/${item.id}/activate`, { method: "POST", body: {} });
          setStatus(status, "Subscription activated.", "success");
          await loadHistory();
        } catch (error) {
          setStatus(status, error.message, "error");
        }
      });
      card.appendChild(activate);
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn btn-outline";
      cancel.textContent = "Cancel unactivated subscription";
      cancel.addEventListener("click", async () => {
        try {
          await api(`/api/admin/subscriptions/${item.id}/cancel`, { method: "POST", body: {} });
          setStatus(status, "Unactivated subscription cancelled. No meals were deducted.", "success");
          await loadHistory();
        } catch (error) {
          setStatus(status, error.message, "error");
        }
      });
      card.appendChild(cancel);
    }
    if (item.audit && item.audit.length) {
      addText(card, "p", `Audit entries: ${item.audit.map((entry) => entry.action).join(", ")}.`);
    }
    return card;
  }

  document.getElementById("subscriptionSearch").addEventListener("submit", async (event) => {
    event.preventDefault();
    clear(results);
    try {
      const result = await api(`/api/admin/subscriptions/search?q=${encodeURIComponent(document.getElementById("subSearch").value)}`);
      if (!result.customers.length) {
        addText(results, "p", "No matching customer.");
        return;
      }
      result.customers.forEach((customer) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-outline";
        button.textContent = `${customer.fullName || "Unnamed"} · ${customer.phone}${customer.email ? ` · ${customer.email}` : ""}`;
        button.addEventListener("click", async () => {
          customerId = customer.id;
          selected.textContent = `Selected: ${button.textContent}`;
          try {
            await loadHistory();
          } catch (error) {
            setStatus(status, error.message, "error");
          }
        });
        results.appendChild(button);
      });
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("subscriptionForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!customerId) {
      setStatus(status, "Search and select a customer first.", "error");
      return;
    }
    const weekdays = [...document.querySelectorAll('input[name="weekday"]:checked')].map((input) => input.value);
    const total = document.getElementById("subTotal").value.trim();
    const amount = document.getElementById("payAmount").value.trim();
    const body = {
      customerId,
      planCode: document.getElementById("subPlan").value,
      mealsPerDelivery: Number(document.getElementById("subMeals").value),
      deliveryDayCount: Number(document.getElementById("subDays").value),
      weekdays,
      startDate: document.getElementById("subStart").value,
      priceAed: document.getElementById("subPrice").value,
    };
    if (total) body.totalMeals = Number(total);
    if (amount) {
      body.payment = {
        amountAed: amount,
        paidOn: document.getElementById("payDate").value,
        method: document.getElementById("payMethod").value,
        status: document.getElementById("payStatus").value,
        reference: document.getElementById("payReference").value,
        notes: document.getElementById("payNotes").value,
      };
    }
    try {
      await api("/api/admin/subscriptions", { method: "POST", body });
      setStatus(status, "Subscription recorded. It stays inactive until you activate it after full payment.", "success");
      await loadHistory();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  function actionButton(label, path) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline btn-small";
    button.textContent = label;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await api(path, { method: "POST", body: {} });
        setStatus(status, "Saved.", "success");
        await loadOperations();
        await loadHistory();
      } catch (error) {
        setStatus(status, error.message, "error");
        button.disabled = false;
      }
    });
    return button;
  }

  async function loadOperations() {
    const pauseBoard = document.getElementById("pauseBoard");
    const addressBoard = document.getElementById("addressBoard");
    if (!pauseBoard || !addressBoard) return;
    const [deadline, pauses, requests] = await Promise.all([
      api("/api/admin/delivery-deadline"),
      api("/api/admin/pauses"),
      api("/api/admin/address-requests"),
    ]);
    document.getElementById("deadlineTime").value = deadline.deadline || "18:00";
    clear(pauseBoard);
    if (!pauses.pauses.length) addText(pauseBoard, "p", "No customers are paused or waiting for a vacation.");
    pauses.pauses.forEach((item) => {
      const row = document.createElement("p");
      row.textContent = `${item.customerName} · ${item.phone} · ${item.planName} · ${item.status} · ${formatDate(item.pauseStart)} to ${formatDate(item.resumeOn)}`;
      if (item.status === "pending") {
        row.appendChild(document.createTextNode(" "));
        row.appendChild(actionButton("Approve pause", `/api/admin/pauses/${item.id}/approve`));
        row.appendChild(document.createTextNode(" "));
        row.appendChild(actionButton("Reject", `/api/admin/pauses/${item.id}/reject`));
      }
      pauseBoard.appendChild(row);
    });
    clear(addressBoard);
    if (!requests.requests.length) addText(addressBoard, "p", "No address changes are waiting.");
    requests.requests.forEach((item) => {
      const row = document.createElement("p");
      row.textContent = `${item.customerName} · ${item.phone} · ${item.address}`;
      row.appendChild(document.createTextNode(" "));
      row.appendChild(actionButton("Approve address", `/api/admin/address-requests/${item.id}/approve`));
      row.appendChild(document.createTextNode(" "));
      row.appendChild(actionButton("Reject", `/api/admin/address-requests/${item.id}/reject`));
      addressBoard.appendChild(row);
    });
  }

  document.getElementById("deadlineForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/admin/delivery-deadline", { method: "POST", body: { deadline: document.getElementById("deadlineTime").value } });
      setStatus(status, "Dubai change deadline saved.", "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.addEventListener("naturefit-admin-ready", () => {
    loadOperations().catch(() => {
      const board = document.getElementById("pauseBoard");
      if (board && !board.textContent) {
        board.textContent = "Subscriptions and vacation changes are waiting for the approved database update. Existing inquiries are unchanged.";
      }
    });
  });
})();
