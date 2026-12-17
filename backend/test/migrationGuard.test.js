const test = require("node:test");
const assert = require("node:assert/strict");
const { assessTarget } = require("../scripts/migrate-customer-portal");

const production = {
  NODE_ENV: "development",
  DB_HOST: "example.clever-cloud.com",
  DB_NAME: "production_db",
};

test("the portal migration refuses the production database", () => {
  const missingFlag = assessTarget(
    {
      ...production,
      STAGING_DB_HOST: "127.0.0.1",
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    []
  );
  assert.equal(missingFlag.ok, false);

  const sameHost = assessTarget(
    {
      ...production,
      STAGING_DB_HOST: production.DB_HOST,
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    ["--confirm-staging"]
  );
  assert.equal(sameHost.ok, false);
  assert.match(sameHost.reason, /production/i);

  const hosted = assessTarget(
    {
      ...production,
      STAGING_DB_HOST: "other.clever-cloud.com",
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    ["--confirm-staging"]
  );
  assert.equal(hosted.ok, false);

  const remote = assessTarget(
    {
      ...production,
      STAGING_DB_HOST: "staging.example.net",
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    ["--confirm-staging"]
  );
  assert.equal(remote.ok, false);

  const liveMode = assessTarget(
    {
      ...production,
      NODE_ENV: "production",
      STAGING_DB_HOST: "127.0.0.1",
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    ["--confirm-staging"]
  );
  assert.equal(liveMode.ok, false);

  const localDev = assessTarget(
    {
      ...production,
      DB_HOST: "127.0.0.1",
      DB_NAME: "naturefit_portal_dev",
      STAGING_DB_HOST: "127.0.0.1",
      STAGING_DB_USER: "naturefit_dev",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_portal_dev",
    },
    ["--confirm-staging"]
  );
  assert.equal(localDev.ok, true);

  const local = assessTarget(
    {
      ...production,
      STAGING_DB_HOST: "127.0.0.1",
      STAGING_DB_USER: "staging",
      STAGING_DB_PASSWORD: "local-only-password",
      STAGING_DB_NAME: "naturefit_staging",
    },
    ["--confirm-staging"]
  );
  assert.equal(local.ok, true);
  assert.equal(local.staging.database, "naturefit_staging");
});
