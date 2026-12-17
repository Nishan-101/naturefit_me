(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");
  const notices = document.getElementById("renewalNotices");
  const board = document.getElementById("renewalBoard");
  if (!board) return;

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function line(parent, text) {
    const node = document.createElement("p");
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function dubaiToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }

  function whatsapp(phone, name) {
    const digits = String(phone || "").replace(/\D/g, "");
    if (!digits) return null;
    const link = document.createElement("a");
    link.href = "https://wa.me/" + digits + "?text=" + encodeURIComponent("Hello " + (name || "") + ", this is Nature Fit about your meal plan renewal.");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "WhatsApp";
    return link;
  }

  function button(label, onClick) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "btn btn-outline";
    node.textContent = label;
    node.addEventListener("click", onClick);
    return node;
  }

  async function post(path, body) {
    await api(path, { method: "POST", body: body || {} });
    await load();
  }

  function personList(title, people, extra) {
    const block = document.createElement("section");
    line(block, title);
    if (!people.length) line(block, "None");
    people.forEach((person) => {
      const row = document.createElement("p");
      row.textContent = [person.customerName, person.phone, person.completionDate, person.remainingMeals != null ? person.remainingMeals + " remaining" : ""].filter(Boolean).join(" · ");
      block.appendChild(row);
      (person.reminders || []).forEach((item) => line(block, item.message));
      if (extra) extra(block, person);
      const chat = whatsapp(person.phone, person.customerName);
      if (chat) block.appendChild(chat);
    });
    board.appendChild(block);
  }

  function requestCard(title, requests) {
    const block = document.createElement("section");
    line(block, title);
    if (!requests.length) line(block, "None");
    requests.forEach((request) => {
      const card = document.createElement("article");
      line(card, [request.customerName, request.planName, request.statusLabel, request.weekdays.join(", ")].join(" · "));
      if (request.notes) line(card, request.notes);
      const chat = whatsapp(request.phone, request.customerName);
      if (chat) card.appendChild(chat);
      if (request.status === "pending") {
        card.appendChild(button("Mark contacted", () => post("/api/admin/renewals/" + request.id + "/contact").catch(showError)));
      }
      if (request.status === "pending" || request.status === "contacted") {
        const form = document.createElement("form");
        const price = document.createElement("input");
        price.type = "number";
        price.min = "0";
        price.step = "0.01";
        price.required = true;
        price.setAttribute("aria-label", "Agreed price in AED");
        form.appendChild(price);
        const save = document.createElement("button");
        save.type = "submit";
        save.className = "btn btn-outline";
        save.textContent = "Record agreed price";
        form.appendChild(save);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          try {
            await post("/api/admin/renewals/" + request.id + "/quote", { priceAed: price.value });
            setStatus(status, "Price recorded. The next plan stays queued until staff activate it.", "success");
          } catch (error) {
            showError(error);
          }
        });
        card.appendChild(form);
      }
      if (request.queuedSubscriptionId && (request.status === "awaiting_payment" || request.status === "confirmed")) {
        line(card, "Queued subscription " + request.queuedSubscriptionId);
        const form = document.createElement("form");
        const amount = document.createElement("input");
        amount.type = "number";
        amount.min = "0";
        amount.step = "0.01";
        amount.required = true;
        amount.setAttribute("aria-label", "Payment amount in AED");
        const method = document.createElement("select");
        ["cash", "bank-transfer", "card-in-person", "other"].forEach((value) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value;
          method.appendChild(option);
        });
        const paymentStatus = document.createElement("select");
        [["partial", "Partially paid"], ["paid", "Fully paid"]].forEach(([value, label]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          paymentStatus.appendChild(option);
        });
        form.append(amount, method, paymentStatus);
        const save = document.createElement("button");
        save.type = "submit";
        save.className = "btn btn-outline";
        save.textContent = "Record manual payment";
        form.appendChild(save);
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          try {
            await post("/api/admin/subscriptions/" + request.queuedSubscriptionId + "/payments", {
              amountAed: amount.value,
              paidOn: dubaiToday(),
              method: method.value,
              status: paymentStatus.value,
            });
            setStatus(status, "Payment recorded. The next plan stays queued.", "success");
          } catch (error) {
            showError(error);
          }
        });
        card.appendChild(form);
        card.appendChild(button("Move queued dates after the current plan", () => post("/api/admin/renewals/" + request.id + "/shift").catch(showError)));
      }
      if (request.status === "confirmed") {
        card.appendChild(button("Activate next subscription", () => post("/api/admin/renewals/" + request.id + "/activate").catch(showError)));
      }
      if (["pending", "contacted", "awaiting_payment", "confirmed"].includes(request.status)) {
        card.appendChild(button("Cancel request", () => post("/api/admin/renewals/" + request.id + "/cancel").catch(showError)));
      }
      block.appendChild(card);
    });
    board.appendChild(block);
  }

  function showError(error) {
    setStatus(status, error.message, "error");
  }

  async function load() {
    const result = await api("/api/admin/renewals");
    const data = result.renewals;
    document.getElementById("reminderMeals").value = data.settings.remainingMeals;
    document.getElementById("reminderDays").value = data.settings.completionDays;
    clear(notices);
    line(notices, data.confirmation);
    clear(board);
    personList("Approaching subscription completion", data.approaching);
    personList("Completed subscriptions", data.completed);
    requestCard("Pending renewal requests", data.pending);
    requestCard("Customers already contacted", data.contacted);
    requestCard("Customers awaiting payment", data.awaitingPayment);
    requestCard("Confirmed renewals", data.confirmed);
    requestCard("Cancelled or withdrawn requests", data.closed);
  }

  document.getElementById("reminderSettings").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await post("/api/admin/reminder-settings", {
        remainingMeals: Number(document.getElementById("reminderMeals").value),
        completionDays: Number(document.getElementById("reminderDays").value),
      });
      setStatus(status, "Reminder settings saved.", "success");
    } catch (error) {
      showError(error);
    }
  });

  document.getElementById("sendReminders").addEventListener("click", async () => {
    try {
      const result = await api("/api/admin/renewals/reminders/send", { method: "POST", body: {} });
      setStatus(status, "Reminder emails sent: " + result.sent + ". Skipped: " + result.skipped + ".", "success");
      await load();
    } catch (error) {
      showError(error);
    }
  });

  document.addEventListener("naturefit-admin-ready", () => {
    load().catch(() => {
      if (notices && !notices.textContent) {
        line(notices, "Renewals are waiting for the approved database update. Existing inquiries are unchanged.");
      }
    });
  });
})();
