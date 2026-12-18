import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { databasePoolConfig, databaseTransportConfig, DATABASE_POOL_LIMITS } from "./database-transport-security.ts";

test("local PostgreSQL endpoints keep their configured local transport", () => {
  for (const connectionString of [
    "postgres://user:pass@localhost:5432/arbix",
    "postgresql://user:pass@127.0.0.1:5432/arbix",
    "postgresql://user:pass@[::1]:5432/arbix",
    "postgresql:///arbix?host=/var/run/postgresql",
    "postgres://db.example:5432/arbix?host=localhost",
    "postgres://db.example:5432/arbix?host=%2Fvar%2Frun%2Fpostgresql",
  ]) assert.deepEqual(databaseTransportConfig(connectionString), { connectionString });
});

test("the Docker postgres alias is TLS-verified unless explicitly opted in", () => {
  const connectionString = "postgresql://user:pass@postgres:5432/arbix";
  const secureConfig = databaseTransportConfig(connectionString);
  assert.equal(secureConfig.ssl?.rejectUnauthorized, true);
  assert.equal(
    secureConfig.ssl?.checkServerIdentity("ignored.example", { subjectaltname: "DNS:postgres" }),
    undefined,
  );
  assert.deepEqual(databaseTransportConfig(connectionString, { allowPlaintextPostgresService: true }), {
    connectionString,
  });
  const secureClient = new Client(databasePoolConfig(connectionString));
  assert.equal(secureClient.connectionParameters.ssl.rejectUnauthorized, true);
  const explicitlyLocalClient = new Client(
    databasePoolConfig(connectionString, { allowPlaintextPostgresService: true }),
  );
  assert.equal(explicitlyLocalClient.connectionParameters.ssl, false);

  const queryOverride = "postgresql://user:pass@db.example:5432/arbix?host=postgres";
  assert.equal(databaseTransportConfig(queryOverride).ssl?.rejectUnauthorized, true);
  assert.deepEqual(
    databaseTransportConfig(queryOverride, { allowPlaintextPostgresService: true }),
    { connectionString: queryOverride },
  );
});

test("all remote database endpoints force certificate and hostname verification", () => {
  for (const connectionString of [
    "postgres://user:pass@db.example:5432/arbix",
    "postgresql://user:pass@db.supabase.com:5432/postgres?sslmode=require&sslrootcert=%2Fbad.pem",
    "postgres://user:pass@127.0.0.1.attacker.example:5432/arbix?sslmode=disable&ssl=no-verify",
    "postgres://user:pass@localhost:5432/arbix?host=db.example",
    "postgres://user:pass@postgres:5432/arbix",
  ]) {
    const config = databaseTransportConfig(connectionString);
    const parsed = new URL(config.connectionString);
    for (const parameter of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) {
      assert.equal(parsed.searchParams.has(parameter), false, `${parameter} must not override Pool.ssl`);
    }
    assert.equal(config.ssl?.rejectUnauthorized, true);
    assert.equal(typeof config.ssl?.checkServerIdentity, "function");
  }
});

test("PostgreSQL client receives explicit TLS verification and bounded pool timeouts", () => {
  assert.deepEqual(DATABASE_POOL_LIMITS, {
    max: 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });
  const config = databasePoolConfig("postgresql://user:pass@db.example:5432/arbix?sslmode=disable");
  const hostOverride = databasePoolConfig("postgres://user:pass@localhost:5432/arbix?host=db.example");
  assert.equal(hostOverride.ssl?.rejectUnauthorized, true);
  assert.equal(hostOverride.ssl?.checkServerIdentity("ignored.example", { subjectaltname: "DNS:db.example" }), undefined);
  assert.equal(new Client(hostOverride).connectionParameters.host, "db.example");
  assert.equal(config.max, 10);
  assert.equal(config.connectionTimeoutMillis, 5_000);
  assert.equal(config.statement_timeout, 15_000);
  assert.equal(config.ssl?.rejectUnauthorized, true);
  assert.equal(typeof config.ssl?.checkServerIdentity, "function");
  const client = new Client(config);
  assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true);
  assert.equal(typeof client.connectionParameters.ssl.checkServerIdentity, "function");
  assert.equal(
    client.connectionParameters.ssl.checkServerIdentity("untrusted-argument.example", {
      subjectaltname: "DNS:db.example",
    }),
    undefined,
  );
  const mismatch = client.connectionParameters.ssl.checkServerIdentity("db.example", {
    subjectaltname: "DNS:attacker.example",
  });
  assert.equal(mismatch?.code, "ERR_TLS_CERT_ALTNAME_INVALID");
  assert.equal(client.connectionParameters.statement_timeout, 15_000);
  assert.equal(client.connectionParameters.connect_timeout, 5);
});

test("database transport rejects malformed and ambiguous PostgreSQL connection URLs", () => {
  for (const connectionString of [
    "not a url",
    "https://db.example/arbix",
    "postgresql:///arbix",
    "postgres://localhost/arbix?host=localhost&host=db.example",
  ]) {
    assert.throws(() => databaseTransportConfig(connectionString), /DATABASE_URL/);
  }
});
