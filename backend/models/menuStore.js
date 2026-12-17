const { pool } = require("../config/db");

function mapDish(row) {
  if (!row) return null;
  return {
    id: row.id,
    sourceKey: row.source_key || "",
    name: row.name,
    description: row.description || "",
    imagePath: row.image_path || "",
    calories: row.calories == null ? null : Number(row.calories),
    proteinGrams: row.protein_grams == null ? null : Number(row.protein_grams),
    carbohydratesGrams: row.carbohydrates_grams == null ? null : Number(row.carbohydrates_grams),
    fatsGrams: row.fats_grams == null ? null : Number(row.fats_grams),
    ingredients: row.ingredients || "",
    allergens: row.allergens || "",
    allergenNote: row.allergen_note || "",
    nutritionStatus: row.nutrition_status,
    active: Boolean(row.active),
  };
}

function mapMenu(row) {
  if (!row) return null;
  return { id: row.id, weekStart: row.week_start, status: row.status };
}

function mapAssignment(row) {
  return {
    id: row.assignment_id,
    menuId: row.menu_id,
    serviceDate: row.service_date,
    mealSlot: row.meal_slot,
    planCode: row.plan_code,
    customerId: Number(row.customer_id) || 0,
    dish: mapDish({ ...row, id: row.dish_id }),
  };
}

const DISH_COLUMNS = `id, source_key, name, description, image_path, calories, protein_grams, carbohydrates_grams, fats_grams,
  ingredients, allergens, allergen_note, nutrition_status, active`;

async function listDishes(includeInactive) {
  const [rows] = await pool.execute(
    `SELECT ${DISH_COLUMNS} FROM menu_dishes ${includeInactive ? "" : "WHERE active = 1"} ORDER BY name`
  );
  return rows.map(mapDish);
}

async function getDish(id) {
  const [rows] = await pool.execute(`SELECT ${DISH_COLUMNS} FROM menu_dishes WHERE id = ? LIMIT 1`, [id]);
  return mapDish(rows[0]);
}

async function saveDish(dish, id) {
  const values = [
    dish.name,
    dish.description,
    dish.imagePath || null,
    dish.calories,
    dish.proteinGrams,
    dish.carbohydratesGrams,
    dish.fatsGrams,
    dish.ingredients || null,
    dish.allergens || null,
    dish.allergenNote || null,
    dish.nutritionStatus,
  ];
  if (id) {
    await pool.execute(
      `UPDATE menu_dishes SET name = ?, description = ?, image_path = ?, calories = ?, protein_grams = ?, carbohydrates_grams = ?,
       fats_grams = ?, ingredients = ?, allergens = ?, allergen_note = ?, nutrition_status = ? WHERE id = ?`,
      [...values, id]
    );
    return getDish(id);
  }
  const [result] = await pool.execute(
    `INSERT INTO menu_dishes (
      name, description, image_path, calories, protein_grams, carbohydrates_grams, fats_grams,
      ingredients, allergens, allergen_note, nutrition_status, source_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [...values, dish.sourceKey || null]
  );
  return getDish(result.insertId);
}

async function setDishActive(id, active) {
  const [result] = await pool.execute("UPDATE menu_dishes SET active = ? WHERE id = ?", [active ? 1 : 0, id]);
  return result.affectedRows === 1;
}

async function findMenuByWeek(weekStart) {
  const [rows] = await pool.execute(
    "SELECT id, DATE_FORMAT(week_start, '%Y-%m-%d') AS week_start, status FROM weekly_menus WHERE week_start = ? LIMIT 1",
    [weekStart]
  );
  return mapMenu(rows[0]);
}

async function getMenu(id) {
  const [rows] = await pool.execute(
    "SELECT id, DATE_FORMAT(week_start, '%Y-%m-%d') AS week_start, status FROM weekly_menus WHERE id = ? LIMIT 1",
    [id]
  );
  return mapMenu(rows[0]);
}

async function createMenu(weekStart) {
  const [result] = await pool.execute("INSERT INTO weekly_menus (week_start, status) VALUES (?, 'draft')", [weekStart]);
  return getMenu(result.insertId);
}

async function publishMenu(id) {
  const [result] = await pool.execute(
    "UPDATE weekly_menus SET status = 'published', published_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'",
    [id]
  );
  return result.affectedRows === 1;
}

async function listAssignments(menuId) {
  const [rows] = await pool.execute(
    `SELECT a.id AS assignment_id, a.menu_id, DATE_FORMAT(a.service_date, '%Y-%m-%d') AS service_date, a.meal_slot, a.plan_code, a.customer_id,
            d.id AS dish_id, d.source_key, d.name, d.description, d.image_path, d.calories, d.protein_grams, d.carbohydrates_grams,
            d.fats_grams, d.ingredients, d.allergens, d.allergen_note, d.nutrition_status, d.active
     FROM menu_assignments a
     JOIN menu_dishes d ON d.id = a.dish_id
     WHERE a.menu_id = ?
     ORDER BY a.service_date, a.meal_slot, a.customer_id`,
    [menuId]
  );
  return rows.map(mapAssignment);
}

async function upsertAssignment(row) {
  await pool.execute(
    `INSERT INTO menu_assignments (menu_id, service_date, meal_slot, plan_code, customer_id, dish_id)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE dish_id = VALUES(dish_id)`,
    [row.menuId, row.serviceDate, row.mealSlot, row.planCode, row.customerId, row.dishId]
  );
}

async function deleteAssignment(id, menuId) {
  const [result] = await pool.execute("DELETE FROM menu_assignments WHERE id = ? AND menu_id = ?", [id, menuId]);
  return result.affectedRows === 1;
}

async function replaceAssignments(menuId, rows) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("DELETE FROM menu_assignments WHERE menu_id = ?", [menuId]);
    for (const row of rows) {
      await connection.execute(
        `INSERT INTO menu_assignments (menu_id, service_date, meal_slot, plan_code, customer_id, dish_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [menuId, row.serviceDate, row.mealSlot, row.planCode, row.customerId, row.dishId]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function listPublishedWeeks() {
  const [rows] = await pool.execute(
    "SELECT DATE_FORMAT(week_start, '%Y-%m-%d') AS week_start FROM weekly_menus WHERE status = 'published' ORDER BY week_start DESC LIMIT 12"
  );
  return rows.map((row) => row.week_start);
}

async function insertRequest(row) {
  const [result] = await pool.execute(
    `INSERT INTO menu_requests (customer_id, subscription_id, service_date, meal_slot, note, mentions_allergy)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [row.customerId, row.subscriptionId, row.serviceDate, row.mealSlot, row.note, row.mentionsAllergy ? 1 : 0]
  );
  return result.insertId;
}

async function listAllergenLabels(customerId, serviceDate) {
  const [rows] = await pool.execute(
    `SELECT d.allergens, d.allergen_note
     FROM menu_assignments a
     JOIN menu_dishes d ON d.id = a.dish_id
     JOIN weekly_menus w ON w.id = a.menu_id AND w.status = 'published'
     JOIN meal_subscriptions s ON s.customer_id = ? AND s.status = 'active' AND s.plan_code = a.plan_code
     WHERE a.service_date = ? AND (a.customer_id = ? OR a.customer_id = 0)`,
    [customerId, serviceDate, customerId]
  );
  return rows.map((row) => [row.allergens, row.allergen_note].filter(Boolean).join(" ")).filter(Boolean);
}

async function listRequestsForDate(serviceDate) {
  const [rows] = await pool.execute(
    `SELECT r.id, r.customer_id, r.subscription_id, DATE_FORMAT(r.service_date, '%Y-%m-%d') AS service_date,
            r.meal_slot, r.note, r.mentions_allergy, r.status
     FROM menu_requests r
     WHERE r.service_date = ?
     ORDER BY r.id`,
    [serviceDate]
  );
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    subscriptionId: row.subscription_id,
    serviceDate: row.service_date,
    mealSlot: row.meal_slot,
    note: row.note,
    mentionsAllergy: Boolean(row.mentions_allergy),
    status: row.status,
  }));
}

async function listRequests() {
  const [rows] = await pool.execute(
    `SELECT r.id, r.customer_id, r.subscription_id, DATE_FORMAT(r.service_date, '%Y-%m-%d') AS service_date,
            r.meal_slot, r.note, r.mentions_allergy, r.status, c.full_name, c.phone_e164
     FROM menu_requests r
     JOIN customers c ON c.id = r.customer_id
     ORDER BY r.id DESC LIMIT 50`
  );
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    subscriptionId: row.subscription_id,
    serviceDate: row.service_date,
    mealSlot: row.meal_slot,
    note: row.note,
    mentionsAllergy: Boolean(row.mentions_allergy),
    status: row.status,
    customerName: row.full_name || "",
    phone: row.phone_e164 || "",
  }));
}

async function reviewRequest(id, status) {
  const [result] = await pool.execute(
    "UPDATE menu_requests SET status = ?, reviewed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'",
    [status, id]
  );
  return result.affectedRows === 1;
}

async function getRequest(id) {
  const [rows] = await pool.execute(
    `SELECT id, customer_id, subscription_id, DATE_FORMAT(service_date, '%Y-%m-%d') AS service_date,
            meal_slot, note, mentions_allergy, status
     FROM menu_requests WHERE id = ? LIMIT 1`,
    [id]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    customerId: row.customer_id,
    subscriptionId: row.subscription_id,
    serviceDate: row.service_date,
    mealSlot: row.meal_slot,
    note: row.note,
    mentionsAllergy: Boolean(row.mentions_allergy),
    status: row.status,
  };
}

module.exports = {
  listDishes,
  getDish,
  saveDish,
  setDishActive,
  findMenuByWeek,
  getMenu,
  createMenu,
  publishMenu,
  listAssignments,
  upsertAssignment,
  deleteAssignment,
  replaceAssignments,
  listPublishedWeeks,
  insertRequest,
  listRequests,
  listAllergenLabels,
  listRequestsForDate,
  reviewRequest,
  getRequest,
};
