(function () {
  if (!document.body || document.body.dataset.page !== "portal" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("portalStatus");
  const setupCard = document.getElementById("setupCard");
  const loginCard = document.getElementById("loginCard");
  const homeCard = document.getElementById("homeCard");
  const token = new URLSearchParams(location.search).get("token") || "";

  function show(card) {
    setupCard.hidden = card !== setupCard;
    loginCard.hidden = card !== loginCard;
    homeCard.hidden = card !== homeCard;
    document.dispatchEvent(new Event(card === homeCard ? "naturefit-portal-ready" : "naturefit-portal-signed-out"));
  }

  function phoneBody(countryId, phoneId, extra) {
    return Object.assign(
      {
        countryCode: document.getElementById(countryId).value,
        nationalNumber: document.getElementById(phoneId).value,
      },
      extra || {}
    );
  }

  function fillProfile(customer) {
    const name = customer && customer.fullName ? customer.fullName : "";
    const phone = customer && customer.phone ? customer.phone : "";
    const email = customer && customer.email ? customer.email : "";
    document.getElementById("hello").textContent = name ? "Hello, " + name : "Your meal plan";
    document.getElementById("homeLead").textContent = [phone, email].filter(Boolean).join(" · ");
    document.getElementById("profileName").textContent = name;
    document.getElementById("profilePhone").textContent = phone;
    document.getElementById("profileEmail").textContent = email;
  }

  const PLAN_STATUS = {
    pending: "Waiting for Nature Fit to activate",
    active: "Active",
    completed: "Completed",
    cancelled: "Cancelled",
  };

  function formatDate(iso) {
    if (!iso) return "";
    const parts = iso.split("-").map(Number);
    const names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return parts[2] + " " + names[parts[1] - 1] + " " + parts[0];
  }

  function setPill(id, text, live) {
    const node = document.getElementById(id);
    node.textContent = text;
    node.className = live ? "portal-pending portal-live" : "portal-pending";
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  function fillList(id, items, emptyText) {
    const list = document.getElementById(id);
    list.textContent = "";
    if (!items.length) {
      const item = document.createElement("li");
      item.textContent = emptyText;
      list.appendChild(item);
      return;
    }
    items.forEach((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      list.appendChild(item);
    });
  }

  function resetPlan() {
    setPill("planStatus", "Not available yet", false);
    setText("planSummary", "Your confirmed goal, meals, and days will appear here.");
    setPill("mealStatus", "Not available yet", false);
    setText("mealSummary", "Meal counts will appear here after a plan is confirmed.");
    setPill("dateStatus", "Not available yet", false);
    setText("dateSummary", "The start date and expected completion date will appear here.");
    setPill("scheduleStatus", "Not available yet", false);
    fillList("deliveryList", [], "");
    document.getElementById("deliveryList").textContent = "";
    document.getElementById("deliveryCalendar").textContent = "";
    setPill("trackingStatus", "Not available yet", false);
    setText("trackingSummary", "Status updates will appear here. No delivery is being tracked yet.");
    document.getElementById("deliveryHistory").textContent = "";
    setPill("pauseStatus", "Not available yet", false);
    setText("pauseSummary", "Choose the first day to skip and the day deliveries should return. Unused meals move forward. Delivered meals stay in the history.");
    setPill("addressStatus", "Not available yet", false);
    setText("addressSummary", "Changes before the Dubai deadline apply immediately. Later changes wait for Nature Fit.");
    setPill("paymentStatus", "Not available yet", false);
    document.getElementById("paymentList").textContent = "";
    setText("paymentSummary", "Nature Fit records payments manually. Confirmed payments will be listed here.");
  }

  function showPlan(subscription) {
    if (!subscription) {
      resetPlan();
      return;
    }
    setPill("planStatus", PLAN_STATUS[subscription.status] || subscription.status, subscription.status === "active");
    setText("planSummary", subscription.planName + ". " + subscription.mealsPerDelivery + " meals on a full delivery day. " + subscription.weekdays.join(", ") + ".");
    setPill("mealStatus", subscription.remainingMeals + " remaining", true);
    setText("mealSummary", subscription.purchasedMeals + " purchased, " + subscription.deliveredMeals + " delivered, " + subscription.remainingMeals + " remaining.");
    setPill("dateStatus", "Recorded", true);
    setText("dateSummary", "Starts " + formatDate(subscription.startDate) + ". Expected completion " + formatDate(subscription.completionDate) + ".");
    const upcoming = subscription.upcoming || [];
    setPill("scheduleStatus", upcoming.length ? "Scheduled" : "None scheduled", Boolean(upcoming.length));
    renderCalendar(subscription.calendar || []);
    fillList(
      "deliveryList",
      upcoming.map((item) => formatDate(item.date) + " · " + item.mealsPlanned + " meals · " + (item.statusLabel || "Scheduled")),
      "No upcoming deliveries are scheduled."
    );
    const history = subscription.history || [];
    const progress = upcoming.concat(history);
    setPill("trackingStatus", progress.length ? "Updated" : "No delivery confirmed yet", Boolean(progress.length));
    setText("trackingSummary", subscription.deliveredMeals + " meals confirmed as delivered. " + subscription.remainingMeals + " meals are still unused.");
    fillList(
      "deliveryHistory",
      progress.map((item) => formatDate(item.date) + " · " + item.mealsPlanned + " meals · " + (item.statusLabel || item.status)),
      "No deliveries have been confirmed yet."
    );
    const pause = subscription.pause;
    if (pause && pause.status === "pending") {
      setPill("pauseStatus", "Waiting for approval", false);
      setText("pauseSummary", "Nature Fit still needs to approve " + formatDate(pause.pauseStart) + " to " + formatDate(pause.resumeOn) + ".");
    } else if (pause && pause.status === "active") {
      setPill("pauseStatus", "Paused", true);
      setText(
        "pauseSummary",
        "Deliveries pause on " + formatDate(pause.pauseStart) + " and return on " + formatDate(pause.resumeOn) + ". " + pause.mealsMoved + " unused meals were moved."
      );
    } else {
      setPill("pauseStatus", "No pause", true);
      setText("pauseSummary", "Unused meals move to later delivery days. A pause does not remove meals that were already delivered.");
    }
    if (subscription.pendingAddress) {
      setPill("addressStatus", "Waiting for approval", false);
      setText("addressSummary", "Nature Fit still needs to approve " + subscription.pendingAddress.address + ".");
    } else if (subscription.address) {
      setPill("addressStatus", "Saved", true);
      setText("addressSummary", subscription.address + (subscription.instructions ? ". " + subscription.instructions : "") + ". Deadline " + (subscription.deadline || "18:00") + " Dubai time.");
    } else {
      setPill("addressStatus", "No address yet", false);
      setText("addressSummary", "Add the delivery address. Changes after " + (subscription.deadline || "18:00") + " Dubai time on the day before a delivery wait for Nature Fit.");
    }
    setPill("paymentStatus", subscription.paymentStatusLabel, subscription.paymentStatus === "paid");
    fillList(
      "paymentList",
      subscription.payments.map((item) => formatDate(item.paidOn) + " · AED " + item.amountAed + " · " + item.methodLabel + (item.reference ? " · " + item.reference : "")),
      "No payments have been recorded."
    );
    setText("paymentSummary", "Nature Fit records these payments manually. The price on this plan is AED " + subscription.priceAed + ".");
  }

  function monthName(month) {
    return ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month - 1];
  }

  function isoWeekday(iso) {
    const parts = iso.split("-").map(Number);
    const javascriptDay = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
    return javascriptDay === 0 ? 7 : javascriptDay;
  }

  function renderCalendar(items) {
    const root = document.getElementById("deliveryCalendar");
    root.textContent = "";
    if (!items.length) return;
    const marked = new Map();
    items.forEach((item) => marked.set(item.date, item));
    const months = [];
    items.forEach((item) => {
      const month = item.date.slice(0, 7);
      if (!months.includes(month)) months.push(month);
    });
    months.sort().forEach((month) => {
      const year = Number(month.slice(0, 4));
      const monthNumber = Number(month.slice(5, 7));
      const title = document.createElement("p");
      title.textContent = monthName(monthNumber) + " " + year;
      root.appendChild(title);
      const grid = document.createElement("div");
      grid.className = "portal-calendar";
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((label) => {
        const cell = document.createElement("span");
        cell.className = "label";
        cell.textContent = label;
        grid.appendChild(cell);
      });
      const firstWeekday = isoWeekday(month + "-01");
      for (let blank = 1; blank < firstWeekday; blank += 1) grid.appendChild(document.createElement("span"));
      const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      for (let day = 1; day <= days; day += 1) {
        const iso = month + "-" + String(day).padStart(2, "0");
        const cell = document.createElement("span");
        const delivery = marked.get(iso);
        cell.textContent = delivery ? day + " · " + delivery.mealsPlanned : String(day);
        if (delivery) cell.className = delivery.status === "delivered" ? "done" : "booked";
        grid.appendChild(cell);
      }
      root.appendChild(grid);
    });
  }

  async function loadPlan() {
    try {
      const result = await api("/api/portal/plan");
      showPlan(result.subscription);
    } catch (error) {
      resetPlan();
    }
  }

  function showHome(customer) {
    fillProfile(customer);
    const text = encodeURIComponent("Hello Nature Fit, I would like to talk about my meal plan.");
    document.getElementById("whatsappLink").href = "https://wa.me/971502483083?text=" + text;
    show(homeCard);
    setStatus(status, "", "");
    loadPlan();
    loadMenu("");
    loadRenewal();
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  async function loadRenewal() {
    const current = document.getElementById("renewalCurrent");
    const reminders = document.getElementById("renewalReminders");
    const form = document.getElementById("renewalForm");
    const withdraw = document.getElementById("withdrawRenewal");
    const confirmation = document.getElementById("renewalConfirmation");
    clearNode(current);
    clearNode(reminders);
    confirmation.textContent = "";
    withdraw.hidden = true;
    form.hidden = false;
    try {
      const result = await api("/api/portal/renewal");
      const renewal = result.renewal || {};
      (renewal.reminders || []).forEach((item) => addLine(reminders, item.message));
      if (renewal.nextPlan) {
        addLine(current, renewal.nextPlan.planName + " · " + renewal.nextPlan.status + " · starts " + formatDate(renewal.nextPlan.startDate));
        addLine(current, renewal.nextPlan.message);
      }
      const request = renewal.request;
      const open = request && ["pending", "contacted", "awaiting_payment", "confirmed"].includes(request.status);
      if (request) {
        setPill("renewalStatus", request.statusLabel || request.status, request.status === "pending");
        addLine(current, request.planName + " · " + request.weekdays.join(", "));
        if (request.notes) addLine(current, request.notes);
      } else {
        setPill("renewalStatus", "No renewal request yet", false);
      }
      form.hidden = Boolean(open);
      withdraw.hidden = !request || request.status !== "pending";
      withdraw.dataset.id = request ? String(request.id) : "";
      if (renewal.confirmation && request) confirmation.textContent = renewal.confirmation;
    } catch (error) {
      setPill("renewalStatus", "Sign in to request a renewal", false);
    }
  }

  function addLine(parent, text) {
    const line = document.createElement("p");
    line.textContent = text;
    parent.appendChild(line);
    return line;
  }

  function renderMenu(menu) {
    const root = document.getElementById("menuDays");
    const week = document.getElementById("menuWeek");
    root.textContent = "";
    const selected = menu.weekStart;
    const options = Array.from(new Set([selected].concat(menu.previousWeeks || []))).sort();
    week.textContent = "";
    options.forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = "Week of " + formatDate(value);
      if (value === selected) option.selected = true;
      week.appendChild(option);
    });
    setPill("menuStatus", menu.published ? "Published" : "Not published yet", menu.published);
    setText("menuNotice", menu.notice || "");
    (menu.days || []).forEach((day) => {
      const card = document.createElement("article");
      card.className = "menu-day";
      const title = document.createElement("h3");
      const kind = day.kind === "delivery" ? "Delivery" : day.kind === "vacation" ? "Vacation" : "No delivery";
      title.textContent = formatDate(day.date) + " · " + kind;
      card.appendChild(title);
      if (day.kind !== "delivery") {
        const copy = day.kind === "vacation"
          ? "No meals are scheduled while the subscription is paused."
          : day.kind === "cancelled"
            ? "This delivery was cancelled. Meals were not deducted."
            : "This is not a delivery day.";
        addLine(card, copy);
      }
      (day.slots || []).forEach((slot) => {
        const dish = document.createElement("div");
        dish.className = "menu-dish";
        if (slot.dish && slot.dish.imagePath) {
          const image = document.createElement("img");
          image.src = slot.dish.imagePath;
          image.alt = slot.dish.name;
          dish.appendChild(image);
        }
        const copy = document.createElement("div");
        addLine(copy, slot.label + (slot.custom ? " · Prepared for you" : ""));
        if (!slot.dish) addLine(copy, "Nature Fit has not published a dish for this meal yet.");
        else {
          addLine(copy, slot.dish.name);
          addLine(copy, slot.dish.description);
          if (slot.dish.nutritionStatus === "unavailable" || slot.dish.calories == null) addLine(copy, "Nutrition was not recorded for this dish.");
          else {
            const label = slot.dish.nutritionStatus === "published" ? "Recorded" : "Estimated";
            addLine(copy, label + ": " + slot.dish.calories + " kcal, protein " + slot.dish.proteinGrams + " g, carbohydrates " + slot.dish.carbohydratesGrams + " g, fats " + slot.dish.fatsGrams + " g.");
          }
          if (slot.dish.allergens || slot.dish.allergenNote) addLine(copy, "Recorded allergens: " + [slot.dish.allergens, slot.dish.allergenNote].filter(Boolean).join(". "));
        }
        dish.appendChild(copy);
        card.appendChild(dish);
      });
      root.appendChild(card);
    });
  }

  async function loadMenu(weekStart) {
    try {
      const result = await api("/api/portal/menu" + (weekStart ? "?weekStart=" + encodeURIComponent(weekStart) : ""));
      renderMenu(result.menu);
    } catch (error) {
      setPill("menuStatus", "Not available yet", false);
      setText("menuNotice", error.message);
    }
  }

  document.getElementById("menuWeek").addEventListener("change", (event) => {
    loadMenu(event.target.value);
  });

  document.getElementById("menuRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Sending your request…", "pending");
    try {
      const result = await api("/api/portal/menu-requests", {
        method: "POST",
        body: {
          serviceDate: document.getElementById("requestDate").value,
          mealSlot: document.getElementById("requestSlot").value,
          note: document.getElementById("requestNote").value,
        },
      });
      setStatus(status, result.request.mentionsAllergy ? "Sent for staff review. An allergy note is not approved automatically." : "Sent to Nature Fit. Your meal balance is unchanged.", "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  if (token) show(setupCard);

  document.getElementById("setupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Saving your password…", "pending");
    try {
      await api("/api/portal/password", {
        method: "POST",
        body: { token, password: document.getElementById("newPassword").value },
      });
      history.replaceState({}, "", "portal.html");
      const result = await api("/api/portal/me");
      showHome(result.customer);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Signing in…", "pending");
    try {
      await api("/api/portal/login", {
        method: "POST",
        body: phoneBody("loginCountry", "loginPhone", { password: document.getElementById("loginPassword").value }),
      });
      const result = await api("/api/portal/me");
      showHome(result.customer);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("requestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Checking your inquiry…", "pending");
    try {
      const result = await api("/api/portal/password-reset", {
        method: "POST",
        body: phoneBody("loginCountry", "loginPhone"),
      });
      setStatus(status, result.message, "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("pauseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Saving the pause…", "pending");
    try {
      await api("/api/portal/pause", {
        method: "POST",
        body: { pauseStart: document.getElementById("pauseStart").value, resumeOn: document.getElementById("pauseResume").value },
      });
      setStatus(status, "Pause saved. Unused meals stay on the plan.", "success");
      await loadPlan();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("resumeForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Updating the resume date…", "pending");
    try {
      await api("/api/portal/resume", { method: "POST", body: { resumeOn: document.getElementById("resumeOn").value } });
      setStatus(status, "Resume date updated. Unused meals were brought forward.", "success");
      await loadPlan();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("addressForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Saving the address…", "pending");
    try {
      const result = await api("/api/portal/address", {
        method: "POST",
        body: {
          address: document.getElementById("deliveryAddress").value,
          instructions: document.getElementById("deliveryInstructions").value,
          mapLink: document.getElementById("deliveryMapLink").value,
        },
      });
      const waiting = result.subscription && result.subscription.pendingAddress;
      setStatus(status, waiting ? "This change is after the Dubai deadline, so Nature Fit will approve it." : "Address saved.", waiting ? "pending" : "success");
      await loadPlan();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("renewalForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const weekdays = Array.from(document.querySelectorAll("input[name='renewalWeekday']:checked")).map((item) => item.value);
    setStatus(status, "Sending the renewal request…", "pending");
    try {
      const result = await api("/api/portal/renewals", {
        method: "POST",
        body: {
          planCode: document.getElementById("renewalPlan").value,
          mealsPerDelivery: Number(document.getElementById("renewalMeals").value),
          deliveryDayCount: Number(document.getElementById("renewalDays").value),
          weekdays,
          notes: document.getElementById("renewalNotes").value,
        },
      });
      document.getElementById("renewalConfirmation").textContent = result.confirmation || "";
      setStatus(status, "Renewal request sent. Nature Fit will contact you about pricing and payment.", "success");
      await loadRenewal();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("withdrawRenewal").addEventListener("click", async () => {
    const id = document.getElementById("withdrawRenewal").dataset.id;
    if (!id) return;
    setStatus(status, "Withdrawing the request…", "pending");
    try {
      const result = await api("/api/portal/renewals/" + id + "/withdraw", { method: "POST", body: {} });
      document.getElementById("renewalConfirmation").textContent = result.confirmation || "";
      setStatus(status, "The pending request was withdrawn.", "success");
      await loadRenewal();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("signOut").addEventListener("click", async () => {
    try {
      await api("/api/portal/logout", { method: "POST", body: {} });
    } catch (error) {
      setStatus(status, error.message, "error");
      return;
    }
    fillProfile(null);
    resetPlan();
    show(loginCard);
    setStatus(status, "Signed out.", "success");
  });

  if (!token) {
    api("/api/portal/me")
      .then((result) => showHome(result.customer))
      .catch(() => {
        /* not signed in, or the portal switch is still off */
      });
  }
})();
