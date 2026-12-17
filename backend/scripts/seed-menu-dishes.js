/**
 * Copies dishes from the existing menu file into the local database.
 * Nutrition numbers are copied only when the file already records them.
 */

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const { assertLocalDatabase } = require("../lib/localGuard");

function loadDevelopmentEnv() {
  const devPath = path.join(__dirname, "../.env.development");
  Object.entries(dotenv.parse(fs.readFileSync(devPath))).forEach(([key, value]) => {
    process.env[key] = value;
  });
}

function whole(value) {
  return Number.isInteger(value) ? value : null;
}

function nutrition(item) {
  const calories = whole(item.calories);
  const protein = whole(item.protein);
  const carbohydrates = whole(item.carbohydrates);
  const fats = whole(item.fats);
  const complete = [calories, protein, carbohydrates, fats].every((value) => value != null);
  const recorded = item.nutritionVerificationStatus === "published" || item.nutritionVerificationStatus === "estimated";
  if (!complete || !recorded) {
    return { status: "unavailable", calories: null, protein: null, carbohydrates: null, fats: null };
  }
  return { status: item.nutritionVerificationStatus, calories, protein, carbohydrates, fats };
}

async function main() {
  loadDevelopmentEnv();
  assertLocalDatabase();
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, "../../frontend/data/menu-details.json"), "utf8"));
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    let added = 0;
    for (const item of file.items || []) {
      const [existing] = await connection.execute("SELECT id FROM menu_dishes WHERE source_key = ? LIMIT 1", [item.id]);
      if (existing.length) continue;
      const figures = nutrition(item);
      const image = String(item.image || "").replace(/^\.\//, "");
      await connection.execute(
        `INSERT INTO menu_dishes (
          source_key, name, description, image_path, calories, protein_grams, carbohydrates_grams, fats_grams,
          ingredients, allergens, allergen_note, nutrition_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id,
          item.name,
          item.description || item.name,
          /^images\/[^/]+\.(png|jpe?g|webp)$/i.test(image) ? image : null,
          figures.calories,
          figures.protein,
          figures.carbohydrates,
          figures.fats,
          Array.isArray(item.ingredients) ? item.ingredients.join(", ") : "",
          Array.isArray(item.allergens) ? item.allergens.join(", ") : "",
          item.allergenNote || "",
          figures.status,
        ]
      );
      added += 1;
    }
    const [rows] = await connection.query("SELECT COUNT(*) AS total FROM menu_dishes");
    console.log(`Local dishes: ${added} added, ${rows[0].total} stored.`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`Seed refused: ${error.message}`);
  process.exit(1);
});
