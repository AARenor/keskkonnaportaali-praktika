import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

// database.mjs freezes its connection strings at import, so each case imports a
// fresh module instance under its own environment.
async function importDatabase(environment, revision) {
  const previous = { ...process.env };
  for (const key of ["DATABASE_URL", "MIGRATION_DATABASE_URL", "SEARCH_HASH_SECRET", "PUBLIC_ORIGIN", "DATABASE_SSL_MODE"]) {
    delete process.env[key];
  }
  Object.assign(process.env, environment);
  try {
    return await import(`../server/database.mjs?role-split=${revision}`);
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in previous)) delete process.env[key];
    }
    Object.assign(process.env, previous);
  }
}

const RUNTIME_URL = "postgres://praktika_runtime:synthetic-runtime@127.0.0.1:5432/praktika";
const MIGRATION_URL = "postgres://praktika_owner:synthetic-owner@127.0.0.1:5432/praktika";
const HASH_SECRET = randomBytes(48).toString("base64");

test("without any database the migration path is absent", async () => {
  const database = await importDatabase({}, "none");
  assert.equal(database.migrationDatabaseUrl, "");
  assert.equal(database.databaseEnabled(), false);
  assert.equal(await database.withMigrationClient(async () => "ran"), null);
});

test("a single database URL keeps serving DDL, as before the split", async () => {
  const database = await importDatabase({
    DATABASE_URL: RUNTIME_URL,
    DATABASE_SSL_MODE: "disable",
    SEARCH_HASH_SECRET: HASH_SECRET,
  }, "single");
  assert.equal(database.migrationDatabaseUrl, RUNTIME_URL);
});

test("a separate migration credential is what owns schema changes", async () => {
  const database = await importDatabase({
    DATABASE_URL: RUNTIME_URL,
    MIGRATION_DATABASE_URL: MIGRATION_URL,
    DATABASE_SSL_MODE: "disable",
    SEARCH_HASH_SECRET: HASH_SECRET,
  }, "split");
  assert.equal(database.migrationDatabaseUrl, MIGRATION_URL);
  assert.notEqual(database.migrationDatabaseUrl, process.env.DATABASE_URL);
});
