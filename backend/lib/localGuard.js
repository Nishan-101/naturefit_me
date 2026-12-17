function assertLocalDatabase(env = process.env) {
  if (env.NATUREFIT_LOCAL !== "1") return;
  const host = String(env.DB_HOST || "").trim();
  const name = String(env.DB_NAME || "").trim();
  if (env.NODE_ENV === "production") {
    throw new Error("Local startup refused because NODE_ENV is production.");
  }
  if (/clever-cloud\.com/i.test(host)) {
    throw new Error("Local startup refused because the database host is the hosted database.");
  }
  if (!/^(localhost|127\.0\.0\.1)$/i.test(host)) {
    throw new Error("Local startup refused because the database host is not on this computer.");
  }
  if (name !== "naturefit_portal_dev") {
    throw new Error("Local startup refused because the database is not naturefit_portal_dev.");
  }
}

module.exports = { assertLocalDatabase };
