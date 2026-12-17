function localHost(host) {
  return /^(localhost|127\.0\.0\.1)$/i.test(String(host || "").trim());
}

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
  if (!localHost(host)) {
    throw new Error("Local startup refused because the database host is not on this computer.");
  }
  if (name !== "naturefit_portal_dev") {
    throw new Error("Local startup refused because the database is not naturefit_portal_dev.");
  }
}

function assertDatabaseTarget(env = process.env) {
  assertLocalDatabase(env);
  const host = String(env.DB_HOST || "").trim();
  if (!localHost(host) && env.NODE_ENV !== "production") {
    throw new Error("Startup refused because a hosted database can be opened only when NODE_ENV is production.");
  }
}

module.exports = { assertLocalDatabase, assertDatabaseTarget };
