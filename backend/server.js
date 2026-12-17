const path = require("path");
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const { assertDatabaseTarget } = require("./lib/localGuard");
const { assertProductionSecrets, configurationStatus } = require("./lib/productionGuard");
const { httpError } = require("./config/session");
const { initDatabase, testConnection } = require("./config/db");
const { verifyMailer } = require("./config/mailer");
const contactRoutes = require("./routes/contactRoutes");
const accountRoutes = require("./routes/accountRoutes");
const adminRoutes = require("./routes/adminRoutes");
const portalRoutes = require("./routes/portalRoutes");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");
const { setAllergyLookup } = require("./lib/allergyGate");
const { needsAllergenReview } = require("./lib/menuRules");
const menuStore = require("./models/menuStore");
const customers = require("./models/customerModel");

setAllergyLookup(async (customerId, serviceDate) => {
  const rows = await menuStore.listRequestsForDate(serviceDate);
  const profile = await customers.getProfile(customerId);
  const recorded = profile
    ? []
        .concat(profile.allergies || [], profile.allergyOther || "", profile.dislikes || "")
        .filter((item) => item && item !== "No known food allergies")
        .join(" ")
    : "";
  const labels = await menuStore.listAllergenLabels(customerId, serviceDate);
  return needsAllergenReview({
    requests: rows.filter((row) => Number(row.customerId) === Number(customerId)),
    recorded,
    dishLabels: labels,
  });
});

const app = express();
const PORT = process.env.PORT || 5000;

app.set("trust proxy", 1);
/* ---------------- Security & core middleware ---------------- */
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(express.json({ limit: "10kb" }));
app.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const type = String(req.headers["content-type"] || "").toLowerCase();
  if (!type.includes("application/json")) return next(httpError(415, "Send this request as JSON."));
  return next();
});

/* ---------------- CORS ----------------
   Only the origins listed in CLIENT_ORIGIN (comma-separated) are allowed —
   this should include your Vercel-deployed frontend URL(s).
*/
const allowedOrigins = (process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const siteOrigins = ["https://naturefit.site", "https://www.naturefit.site"];

app.use(
  cors({
    origin: (origin, callback) => {
      // allow requests with no origin (curl, mobile apps, server-to-server, health checks)
      const localhost = origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      if (
        !origin ||
        localhost ||
        allowedOrigins.includes(origin) ||
        siteOrigins.includes(origin)
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type"],
    credentials: true,
  })
);

/* ---------------- Routes ---------------- */
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
    release: String(process.env.RENDER_GIT_COMMIT || "").slice(0, 7),
    service: process.env.RENDER_SERVICE_NAME || "",
    ...configurationStatus(),
  });
});

app.use("/api/contact", contactRoutes);
app.use("/api", accountRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/portal", portalRoutes);

app.use(express.static(path.join(__dirname, "../frontend")));

/* ---------------- 404 + Error handling ---------------- */
app.use(notFoundHandler);
app.use(errorHandler);

/* ---------------- Start server ---------------- */
async function start() {
  try {
    assertDatabaseTarget();
    assertProductionSecrets();
    await testConnection();
    await initDatabase();
    await verifyMailer();

    app.listen(PORT, () => {
      console.log(`🚀 Nature Fit Restaurant API running on port ${PORT}`);
    });
  } catch (error) {
    console.error("❌ Failed to start server:", error.message);
    process.exit(1);
  }
}

start();
