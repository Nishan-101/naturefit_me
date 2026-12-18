(function () {
  if (!document.body || document.body.dataset.page !== "portal" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("portalStatus");
  const loginCard = document.getElementById("loginCard");
  const homeCard = document.getElementById("homeCard");

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function line(parent, text) {
    const node = document.createElement("p");
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  const DAY_NAMES = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

  function stat(parent, label, value) {
    const card = document.createElement("article");
    card.className = "portal-stat";
    const strong = document.createElement("strong");
    strong.textContent = value;
    card.appendChild(strong);
    card.appendChild(document.createTextNode(label));
    parent.appendChild(card);
  }

  function heading(parent, text) {
    const node = document.createElement("h2");
    node.textContent = text;
    parent.appendChild(node);
  }

  function whatsapp(parent) {
    const link = document.createElement("a");
    link.className = "ps-btn";
    link.href = "https://wa.me/971502483083";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Contact Nature Fit on WhatsApp";
    parent.appendChild(link);
  }

  function render(home) {
    loginCard.hidden = true;
    homeCard.hidden = false;
    document.getElementById("hello").textContent = home.customer.fullName || "Your meal plan";
    const board = document.getElementById("portalBoard");
    clear(board);
    line(board, [home.customer.phone, home.customer.email].filter(Boolean).join(" · "));
    const current = home.plans.find((plan) => ["pending", "active", "paused", "expired"].includes(plan.status)) || home.plans[0];
    if (!current) {
      const empty = document.createElement("article");
      empty.className = "portal-section";
      heading(empty, "No meal plan has been assigned yet.");
      line(empty, "Nature Fit has not recorded a meal plan on this account. Your meals, delivery days and payments will appear here after staff assign a plan.");
      whatsapp(empty);
      board.appendChild(empty);
      return;
    }
    const activePause = (current.pauses || []).find((item) => item.status === "active");
    const vacation = activePause
      ? "On vacation · " + activePause.pauseStart + " to " + activePause.resumeOn
      : current.status === "paused"
        ? "Paused"
        : "No vacation scheduled";
    const address = current.address || home.customer.address || "No delivery address recorded.";
    const summary = document.createElement("article");
    summary.className = "portal-section";
    heading(summary, current.planName + " · " + current.status);
    const progress = document.createElement("progress");
    progress.max = current.purchasedMeals || 1;
    progress.value = current.deliveredMeals;
    progress.setAttribute("aria-label", "Meal plan progress");
    summary.appendChild(progress);
    line(summary, current.deliveredMeals + " of " + current.purchasedMeals + " meals delivered");
    const stats = document.createElement("div");
    stats.className = "portal-stats";
    stat(stats, "Purchased meals", current.purchasedMeals);
    stat(stats, "Purchased delivery days", current.purchasedDays);
    stat(stats, "Delivered meals", current.deliveredMeals);
    stat(stats, "Completed days", current.completedDays);
    stat(stats, "Remaining meals", current.remainingMeals);
    stat(stats, "Remaining delivery days", current.remainingDays);
    stat(stats, "Meals per delivery", current.mealsPerDelivery);
    summary.appendChild(stats);
    line(summary, "Delivery days: " + (current.weekdays.length ? current.weekdays.map((day) => DAY_NAMES[day] || day).join(", ") : "Not set"));
    line(summary, "Starts " + (current.startDate || "Not set") + " · expected completion " + (current.completionDate || "Not set"));
    line(summary, "Subscription: " + current.status);
    line(summary, "Vacation: " + vacation);
    line(summary, "Address: " + address);
    line(summary, "Delivery time: " + (current.deliveryTime || "Not set"));
    if (home.customer.allergies) line(summary, "Allergies: " + home.customer.allergies);
    if (home.customer.diet) line(summary, "Diet: " + home.customer.diet);
    board.appendChild(summary);

    const money = document.createElement("article");
    money.className = "portal-section";
    heading(money, "Payment");
    line(money, "Package price AED " + current.payment.original);
    line(money, "Discount AED " + current.payment.discount);
    line(money, "Agreed price AED " + current.payment.finalPrice);
    line(money, "Paid AED " + current.payment.paid);
    line(money, "Outstanding AED " + current.payment.outstanding);
    line(money, "Status: " + (current.payment.statusLabel || current.payment.status));
    if (!current.paymentHistory.length) line(money, "No payments have been recorded yet.");
    current.paymentHistory.forEach((payment) => line(money, payment.paidOn + " · AED " + payment.amount + " · " + payment.method));
    board.appendChild(money);

    const upcoming = current.deliveries.filter((item) => item.status === "scheduled" || item.status === "pending");
    const calendar = document.createElement("article");
    calendar.className = "portal-section";
    heading(calendar, "Upcoming deliveries");
    if (!upcoming.length) line(calendar, "No upcoming deliveries are scheduled.");
    upcoming.forEach((item) => line(calendar, item.deliveryDate + " · " + item.mealsPlanned + " meals · " + item.status));
    board.appendChild(calendar);

    const history = current.deliveries.filter((item) => item.status === "delivered" || item.status === "skipped" || item.status === "cancelled");
    const past = document.createElement("article");
    past.className = "portal-section";
    heading(past, "Delivery history");
    if (!history.length) line(past, "No deliveries have been completed yet.");
    history.forEach((item) => line(past, item.deliveryDate + " · " + item.mealsPlanned + " meals · " + item.status));
    board.appendChild(past);

    const older = home.plans.filter((plan) => plan.id !== current.id);
    if (older.length) {
      const previous = document.createElement("article");
      previous.className = "portal-section";
      heading(previous, "Earlier plans");
      older.forEach((plan) => line(previous, plan.planName + " · " + plan.status + " · " + plan.deliveredMeals + " of " + plan.purchasedMeals + " meals"));
      board.appendChild(previous);
    }
    whatsapp(board);
  }

  async function loadHome() {
    const result = await api("/api/portal/home");
    render(result.home);
  }

  document.getElementById("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus(status, "Checking your details…", "pending");
    try {
      await api("/api/portal/login", {
        method: "POST",
        body: {
          countryCode: document.getElementById("loginCountry").value,
          nationalNumber: document.getElementById("loginPhone").value,
          password: document.getElementById("loginPassword").value,
        },
      });
      await loadHome();
      setStatus(status, "", "");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  const logout = document.getElementById("portalLogout");
  if (logout) {
    logout.addEventListener("click", async () => {
      await api("/api/portal/logout", { method: "POST", body: {} });
      location.reload();
    });
  }

  api("/api/portal/home").then(loadFrom).catch(() => {});

  function loadFrom(result) {
    render(result.home);
  }
})();
