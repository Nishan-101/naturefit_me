(function () {
  if (!document.body || document.body.dataset.page !== "admin" || !window.NatureFit) return;
  const { api, setStatus } = window.NatureFit;
  const status = document.getElementById("adminStatus");
  let menuId = 0;
  let dishes = [];

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function line(parent, text) {
    const node = document.createElement("p");
    node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function fillDishes(rows) {
    dishes = rows;
    const select = document.getElementById("assignDish");
    clear(select);
    rows.filter((dish) => dish.active).forEach((dish) => {
      const option = document.createElement("option");
      option.value = String(dish.id);
      option.textContent = dish.name;
      select.appendChild(option);
    });
    const list = document.getElementById("dishList");
    clear(list);
    rows.slice(0, 12).forEach((dish) => {
      const row = document.createElement("p");
      const nutrition = dish.calories == null ? "Nutrition not recorded" : dish.nutritionStatus + " " + dish.calories + " kcal";
      row.textContent = dish.name + (dish.active ? "" : " · inactive") + " · " + nutrition;
      if (dish.active) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-outline btn-small";
        button.textContent = "Deactivate";
        button.addEventListener("click", async () => {
          await api(`/api/admin/dishes/${dish.id}/deactivate`, { method: "POST", body: {} });
          await loadDishes();
        });
        row.appendChild(document.createTextNode(" "));
        row.appendChild(button);
      }
      list.appendChild(row);
    });
  }

  async function loadDishes() {
    const result = await api("/api/admin/dishes?all=1");
    fillDishes(result.dishes);
  }

  function showWeek(result) {
    menuId = result.menu.id;
    document.getElementById("menuState").textContent = `Week of ${result.menu.weekStart} is ${result.menu.status}.`;
    const list = document.getElementById("assignmentList");
    clear(list);
    result.assignments.forEach((item) => {
      const who = item.customerId ? `customer ${item.customerId}` : item.planCode;
      line(list, `${item.serviceDate} · ${item.mealSlot} · ${who} · ${item.dish.name}`);
    });
  }

  document.getElementById("dishForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const nutrition = document.getElementById("dishNutrition").value;
    const body = {
      name: document.getElementById("dishName").value,
      description: document.getElementById("dishDescription").value,
      imagePath: document.getElementById("dishImage").value,
      ingredients: document.getElementById("dishIngredients").value,
      allergens: document.getElementById("dishAllergens").value,
      allergenNote: document.getElementById("dishAllergenNote").value,
      nutritionStatus: nutrition,
    };
    if (nutrition !== "unavailable") {
      body.calories = Number(document.getElementById("dishCalories").value);
      body.proteinGrams = Number(document.getElementById("dishProtein").value);
      body.carbohydratesGrams = Number(document.getElementById("dishCarbs").value);
      body.fatsGrams = Number(document.getElementById("dishFats").value);
    }
    try {
      await api("/api/admin/dishes", { method: "POST", body });
      setStatus(status, "Dish saved.", "success");
      await loadDishes();
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("weekForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api(`/api/admin/menus?weekStart=${encodeURIComponent(document.getElementById("weekStart").value)}`);
      showWeek(result);
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("assignmentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!menuId) {
      setStatus(status, "Open a week first.", "error");
      return;
    }
    try {
      const result = await api(`/api/admin/menus/${menuId}/assignments`, {
        method: "POST",
        body: {
          serviceDate: document.getElementById("assignDate").value,
          mealSlot: document.getElementById("assignSlot").value,
          planCode: document.getElementById("assignPlan").value,
          dishId: Number(document.getElementById("assignDish").value),
          customerId: Number(document.getElementById("assignCustomer").value || 0),
        },
      });
      showWeek(result);
      setStatus(status, "Dish assigned. Publish the week when the preview looks right.", "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("copyForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api("/api/admin/menus/copy", {
        method: "POST",
        body: { fromWeekStart: document.getElementById("copyFrom").value, toWeekStart: document.getElementById("copyTo").value },
      });
      showWeek(result);
      setStatus(status, "Week copied as a draft.", "success");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("previewForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!menuId) return;
    try {
      const result = await api(`/api/admin/menus/${menuId}/preview?customerId=${encodeURIComponent(document.getElementById("previewCustomer").value)}`);
      const root = document.getElementById("menuPreview");
      clear(root);
      result.week.days.forEach((day) => {
        const names = (day.slots || []).map((slot) => (slot.dish ? slot.dish.name : "No dish")).join(", ");
        line(root, `${day.date} · ${day.kind}${names ? " · " + names : ""}`);
      });
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  document.getElementById("publishMenu").addEventListener("click", async () => {
    if (!menuId) return;
    try {
      await api(`/api/admin/menus/${menuId}/publish`, { method: "POST", body: {} });
      setStatus(status, "Week published. No meals were deducted.", "success");
      document.getElementById("menuState").textContent = document.getElementById("menuState").textContent.replace("draft", "published");
    } catch (error) {
      setStatus(status, error.message, "error");
    }
  });

  async function loadRequests() {
    const result = await api("/api/admin/menu-requests");
    const root = document.getElementById("menuRequests");
    clear(root);
    if (!result.requests.length) {
      line(root, "No meal requests.");
      return;
    }
    result.requests.forEach((item) => {
      const row = document.createElement("p");
      row.textContent = `${item.customerName} · ${item.serviceDate} · ${item.mealSlot} · ${item.status}${item.mentionsAllergy ? " · allergen note" : ""} · ${item.note}`;
      if (item.status === "pending") {
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "btn btn-outline btn-small";
        approve.textContent = item.mentionsAllergy ? "Approve after allergen review" : "Approve";
        approve.addEventListener("click", async () => {
          try {
            await api(`/api/admin/menu-requests/${item.id}/approved`, {
              method: "POST",
              body: item.mentionsAllergy ? { confirmAllergenReview: true } : {},
            });
            await loadRequests();
          } catch (error) {
            setStatus(status, error.message, "error");
          }
        });
        row.appendChild(document.createTextNode(" "));
        row.appendChild(approve);
      }
      root.appendChild(row);
    });
  }

  document.addEventListener("naturefit-admin-ready", () => {
    Promise.all([loadDishes(), loadRequests()]).catch(() => {
      const note = document.getElementById("menuState");
      if (note && !note.textContent) {
        note.textContent = "Weekly menus are waiting for the approved database update. Existing inquiries are unchanged.";
      }
    });
  });
})();
