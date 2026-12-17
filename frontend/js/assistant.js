(function () {
  if (!document.body || document.body.dataset.page !== "portal" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const root = document.getElementById("assistantRoot");
  const panel = document.getElementById("assistantPanel");
  const open = document.getElementById("assistantOpen");
  const log = document.getElementById("assistantLog");
  const suggestions = document.getElementById("assistantSuggestions");
  const status = document.getElementById("portalStatus");
  if (!root || !panel || !open || !log) return;

  const starter = [
    "What plan am I on?",
    "How many meals are left?",
    "When is my next delivery?",
    "What is on my menu?",
    "How do I pause for a vacation?",
    "How do I contact Nature Fit?",
  ];
  const allowedLinks = new Set(["#planCard", "#mealCard", "#dateCard", "#calendarCard", "#trackingCard", "#pauseCard", "#menuCard", "#addressCard", "#paymentCard", "#renewalSection"]);

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function bubble(text, mine) {
    const node = document.createElement("p");
    node.className = mine ? "assistant-bubble mine" : "assistant-bubble";
    node.textContent = text;
    log.appendChild(node);
    log.scrollTop = log.scrollHeight;
  }

  function showSuggestions(items) {
    clear(suggestions);
    (items || []).slice(0, 4).forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-outline";
      button.textContent = item;
      button.addEventListener("click", () => ask(item));
      suggestions.appendChild(button);
    });
  }

  function addLinks(items) {
    const row = document.createElement("p");
    row.className = "assistant-links";
    (items || []).forEach((item) => {
      if (!item || !allowedLinks.has(item.href)) return;
      const link = document.createElement("a");
      link.href = item.href;
      link.textContent = item.label || "Open section";
      row.appendChild(link);
    });
    if (row.childNodes.length) log.appendChild(row);
  }

  async function ask(question) {
    bubble(question, true);
    setStatus(status, "Checking your plan…", "pending");
    try {
      const result = await api("/api/portal/assistant", { method: "POST", body: { question } });
      const answer = result.assistant || {};
      bubble(answer.answer || "I cannot answer that from your Nature Fit record.", false);
      addLinks(answer.links);
      showSuggestions(answer.suggestions && answer.suggestions.length ? answer.suggestions : starter);
      setStatus(status, "", "");
    } catch (error) {
      bubble(error.message || "The assistant could not answer just now.", false);
      setStatus(status, error.message, "error");
    }
  }

  function setOpen(value) {
    panel.hidden = !value;
    open.setAttribute("aria-expanded", value ? "true" : "false");
    if (value && !log.childNodes.length) {
      bubble("Ask about your plan, meals, menu, delivery, pause, address, payment, or renewal.", false);
      showSuggestions(starter);
    }
  }

  open.addEventListener("click", () => setOpen(panel.hidden));
  document.getElementById("assistantClose").addEventListener("click", () => setOpen(false));
  document.getElementById("assistantForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const field = document.getElementById("assistantQuestion");
    const question = field.value.trim();
    if (!question) return;
    field.value = "";
    ask(question);
  });

  document.addEventListener("naturefit-portal-ready", () => {
    root.hidden = false;
  });
  document.addEventListener("naturefit-portal-signed-out", () => {
    root.hidden = true;
    setOpen(false);
    clear(log);
  });
})();
