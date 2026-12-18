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

  function render(home) {
    loginCard.hidden = true;
    homeCard.hidden = false;
    document.getElementById("hello").textContent = home.customer.fullName || "Your meal plan";
    const board = document.getElementById("portalBoard");
    clear(board);
    line(board, home.customer.phone + (home.customer.email ? " · " + home.customer.email : ""));
    line(board, home.customer.address || "No delivery address recorded.");
    if (home.customer.allergies) line(board, "Allergies: " + home.customer.allergies);
    if (home.customer.diet) line(board, "Diet: " + home.customer.diet);
    if (!home.plans.length) line(board, "No meal plan has been recorded yet.");
    home.plans.forEach((plan) => {
      const section = document.createElement("article");
      section.className = "portal-section wide";
      const title = document.createElement("h2");
      title.textContent = plan.planName + " · " + plan.status;
      section.appendChild(title);
      const progress = document.createElement("progress");
      progress.max = plan.purchasedMeals || 1;
      progress.value = plan.deliveredMeals;
      progress.textContent = plan.deliveredMeals + " of " + plan.purchasedMeals;
      section.appendChild(progress);
      line(section, "Price AED " + plan.payment.finalPrice + " · paid " + plan.payment.paid + " · outstanding " + plan.payment.outstanding + " · " + (plan.payment.statusLabel || plan.payment.status));
      line(section, "Starts " + plan.startDate + " · expected completion " + plan.completionDate);
      line(section, plan.purchasedMeals + " purchased meals · " + plan.deliveredMeals + " delivered · " + plan.remainingMeals + " remaining");
      line(section, plan.purchasedDays + " delivery days · " + plan.completedDays + " completed · " + plan.remainingDays + " remaining");
      line(section, "Days: " + plan.weekdays.join(", "));
      if (plan.deliveryTime) line(section, "Delivery time: " + plan.deliveryTime);
      const upcoming = plan.deliveries.filter((item) => item.status === "scheduled" || item.status === "pending").slice(0, 8);
      if (upcoming.length) line(section, "Upcoming: " + upcoming.map((item) => item.deliveryDate + " (" + item.mealsPlanned + ")").join(", "));
      const history = plan.deliveries.filter((item) => item.status === "delivered" || item.status === "skipped" || item.status === "cancelled");
      if (history.length) line(section, "History: " + history.map((item) => item.deliveryDate + " " + item.status).join(", "));
      plan.paymentHistory.forEach((payment) => line(section, "Payment " + payment.paidOn + " · AED " + payment.amount + " · " + payment.method));
      if (plan.pauses && plan.pauses.length) {
        line(section, "Pauses: " + plan.pauses.map((item) => item.pauseStart + " to " + item.resumeOn + " (" + item.status + ")").join(", "));
      }
      board.appendChild(section);
    });
    const link = document.createElement("a");
    link.className = "ps-btn";
    link.href = "https://wa.me/971502483083";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Contact Nature Fit on WhatsApp";
    board.appendChild(link);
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
