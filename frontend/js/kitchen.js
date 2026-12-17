(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");

  function dubaiToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }

  function addDays(iso, days) {
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function line(parent, text, className) {
    const node = document.createElement("p");
    node.textContent = text;
    if (className) node.className = className;
    parent.appendChild(node);
    return node;
  }

  function table(parent, headers, records) {
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    const grid = document.createElement("table");
    grid.className = "kitchen-table";
    const head = document.createElement("tr");
    headers.forEach((label) => {
      const cell = document.createElement("th");
      cell.textContent = label;
      head.appendChild(cell);
    });
    const thead = document.createElement("thead");
    thead.appendChild(head);
    grid.appendChild(thead);
    const body = document.createElement("tbody");
    records.forEach((record) => {
      const row = document.createElement("tr");
      record.forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
    grid.appendChild(body);
    wrap.appendChild(grid);
    parent.appendChild(wrap);
  }

  function formatWhen(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dubai",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date) + " Dubai";
  }

  function whatsAppHref(phone) {
    const digits = String(phone || "").replace(/\D/g, "");
    return digits ? "https://wa.me/" + digits : "";
  }

  async function loadKitchen(date) {
    const result = await api("/api/admin/kitchen?date=" + encodeURIComponent(date));
    const sheet = result.kitchen;
    const root = document.getElementById("kitchenSheet");
    clear(root);
    document.getElementById("kitchenCsv").href = "/api/admin/kitchen.csv?date=" + encodeURIComponent(date);
    line(root, date + " · " + sheet.customers + " customers · " + sheet.meals + " meals to prepare");
    table(root, ["Dish", "Quantity"], sheet.byDish.map((item) => [item.name, String(item.quantity)]));
    table(root, ["Plan", "Customers", "Meals"], sheet.byPlan.map((item) => [item.planName, String(item.customers), String(item.meals)]));
    table(root, ["Meal", "To prepare", "Assigned", "Missing"], sheet.bySlot.map((item) => [item.label, String(item.meals), String(item.assigned), String(item.missing)]));
    if (sheet.missing.length) {
      line(root, "Missing dishes", "kitchen-warning");
      sheet.missing.forEach((item) => line(root, item.customerName + " · " + item.planName + " · " + item.slot + " has no published dish.", "kitchen-warning"));
    }
    if (sheet.customisations.length) {
      line(root, "Customer customisations");
      sheet.customisations.forEach((item) => line(root, item.customerName + " · " + item.slot + " · " + item.dishName));
    }
    if (sheet.preferences.length) {
      line(root, "Approved preferences stay as notes until a dish is reassigned");
      sheet.preferences.forEach((item) => line(root, item.customerName + " · " + item.slot + " · still " + item.dishName + " · " + item.note));
    }
    sheet.alerts.forEach((item) => line(root, item.customerName + " · " + item.text, "kitchen-warning"));
    sheet.excluded.forEach((item) => line(root, item.customerName + " is excluded: " + item.reason));
    sheet.rows.forEach((row) => {
      const block = document.createElement("article");
      line(block, row.customerName + " · " + row.planName + " · " + row.statusLabel + " · " + row.mealsPlanned + " meals");
      row.slots.forEach((slot) => line(block, slot.label + " · " + (slot.missing ? "Missing dish" : slot.dishName) + (slot.custom ? " · prepared for this customer" : "")));
      const select = document.createElement("select");
      [
        ["scheduled", "Scheduled"],
        ["preparing", "Preparing"],
        ["ready", "Ready for dispatch"],
        ["out", "Out for delivery"],
        ["cancelled", "Cancelled"],
      ].forEach((option) => {
        const node = document.createElement("option");
        node.value = option[0];
        node.textContent = option[1];
        if (option[0] === row.status) node.selected = true;
        select.appendChild(node);
      });
      const save = document.createElement("button");
      save.type = "button";
      save.className = "btn btn-outline btn-small no-print";
      save.textContent = row.unresolvedAllergy ? "Update after allergen review" : "Update preparation";
      save.addEventListener("click", async () => {
        try {
          await api(`/api/admin/subscriptions/${row.subscriptionId}/deliveries/${row.deliveryId}/status`, {
            method: "POST",
            body: { status: select.value, confirmAllergenReview: row.unresolvedAllergy },
          });
          setStatus(status, "Preparation updated. No meals were deducted.", "success");
          await loadKitchen(date);
        } catch (error) {
          setStatus(status, error.message, "error");
        }
      });
      block.appendChild(select);
      block.appendChild(document.createTextNode(" "));
      block.appendChild(save);
      root.appendChild(block);
    });
  }

  async function loadDeliveries() {
    const date = document.getElementById("deliveryDate").value;
    const area = document.getElementById("deliveryArea").value;
    const statusFilter = document.getElementById("deliveryStatusFilter").value;
    const params = new URLSearchParams({ date, area, status: statusFilter });
    const result = await api("/api/admin/deliveries?" + params.toString());
    const root = document.getElementById("deliverySheet");
    clear(root);
    document.getElementById("deliveryCsv").href = "/api/admin/deliveries.csv?" + params.toString();
    const rows = result.deliveries.deliveries || [];
    if (!rows.length) line(root, "No deliveries match this date, area, and status.");
    rows.forEach((row) => {
      const block = document.createElement("article");
      line(block, row.customerName + " · " + row.phone);
      line(block, row.address || "No address recorded");
      if (row.instructions) line(block, row.instructions);
      if (row.onVacation) line(block, "This date is inside a vacation pause.", "kitchen-warning");
      line(block, row.mealsPlanned + " meals · " + row.statusLabel);
      row.dishes.forEach((slot) => line(block, slot.slot + " · " + (slot.missing ? "Missing dish" : slot.dishName) + (slot.custom ? " · prepared for this customer" : ""), slot.missing ? "kitchen-warning" : ""));
      if (row.note) line(block, "Note: " + row.note);
      row.history.forEach((item) => line(block, (item.status || item.action) + (item.at ? " · " + formatWhen(item.at) : "")));
      if (row.mapLink) {
        const map = document.createElement("a");
        map.href = row.mapLink;
        map.target = "_blank";
        map.rel = "noopener noreferrer";
        map.textContent = "Open customer map link";
        block.appendChild(map);
      }
      const chat = whatsAppHref(row.phone);
      if (chat) {
        const link = document.createElement("a");
        link.href = chat;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "WhatsApp";
        block.appendChild(document.createTextNode(" "));
        block.appendChild(link);
      }
      const note = document.createElement("input");
      note.type = "text";
      note.maxLength = 500;
      note.value = row.note || "";
      note.className = "no-print";
      const saveNote = document.createElement("button");
      saveNote.type = "button";
      saveNote.className = "btn btn-outline btn-small no-print";
      saveNote.textContent = "Save note";
      saveNote.addEventListener("click", async () => {
        try {
          await api(`/api/admin/subscriptions/${row.subscriptionId}/deliveries/${row.deliveryId}/note`, { method: "POST", body: { note: note.value } });
          setStatus(status, "Delivery note saved. Meals were not deducted.", "success");
          await loadDeliveries();
        } catch (error) {
          setStatus(status, error.message, "error");
        }
      });
      const select = document.createElement("select");
      select.className = "no-print";
      [
        ["scheduled", "Scheduled"],
        ["preparing", "Preparing"],
        ["ready", "Ready for dispatch"],
        ["out", "Out for delivery"],
        ["cancelled", "Cancelled"],
      ].forEach((option) => {
        const node = document.createElement("option");
        node.value = option[0];
        node.textContent = option[1];
        if (option[0] === row.status) node.selected = true;
        select.appendChild(node);
      });
      const saveStatus = document.createElement("button");
      saveStatus.type = "button";
      saveStatus.className = "btn btn-outline btn-small no-print";
      saveStatus.textContent = row.unresolvedAllergy ? "Update after allergen review" : "Update status";
      saveStatus.addEventListener("click", async () => {
        try {
          await api(`/api/admin/subscriptions/${row.subscriptionId}/deliveries/${row.deliveryId}/status`, {
            method: "POST",
            body: { status: select.value, confirmAllergenReview: Boolean(row.unresolvedAllergy) },
          });
          setStatus(status, "Delivery status updated. Meals were not deducted.", "success");
          await loadDeliveries();
        } catch (error) {
          setStatus(status, error.message, "error");
        }
      });
      block.appendChild(note);
      block.appendChild(saveNote);
      block.appendChild(select);
      block.appendChild(saveStatus);
      root.appendChild(block);
    });
  }

  document.getElementById("kitchenForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await loadKitchen(document.getElementById("kitchenDate").value);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("kitchenToday").addEventListener("click", () => {
    document.getElementById("kitchenDate").value = dubaiToday();
    document.getElementById("kitchenForm").requestSubmit();
  });
  document.getElementById("kitchenTomorrow").addEventListener("click", () => {
    document.getElementById("kitchenDate").value = addDays(dubaiToday(), 1);
    document.getElementById("kitchenForm").requestSubmit();
  });
  document.getElementById("kitchenPrint").addEventListener("click", () => window.print());
  document.getElementById("deliveryForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await loadDeliveries();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });
  document.getElementById("deliveryPrint").addEventListener("click", () => window.print());

  document.addEventListener("naturefit-admin-ready", () => {
    const today = dubaiToday();
    document.getElementById("kitchenDate").value = today;
    document.getElementById("deliveryDate").value = today;
    loadKitchen(today).catch(() => {
      const sheet = document.getElementById("kitchenSheet");
      if (sheet && !sheet.textContent) {
        sheet.textContent = "Kitchen preparation is waiting for the approved database update. Existing inquiries are unchanged.";
      }
    });
  });
})();
