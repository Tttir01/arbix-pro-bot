import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const compose = readFileSync(new URL("../../docker-compose.iran.yml", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../../.env.iran.example", import.meta.url), "utf8");
const installer = readFileSync(new URL("../../deploy-iran-server.sh", import.meta.url), "utf8");

 test("Iran Compose stack fails closed instead of using a default database password", () => {
  assert.match(compose, /POSTGRES_PASSWORD:\s*\$\{POSTGRES_PASSWORD:\?[^}]+\}/);
  assert.match(compose, /DATABASE_URL:\s*postgresql:\/\/postgres:\$\{POSTGRES_PASSWORD:\?/);
  assert.doesNotMatch(compose, /POSTGRES_PASSWORD:-postgres/);
  assert.match(compose, /\$\{APP_BIND_ADDRESS:-127\.0\.0\.1\}:\$\{APP_PORT:-3000\}:3000/);
  assert.match(compose, /cap_drop:\s*\n\s+- ALL/);
  assert.match(compose, /security_opt:\s*\n\s+- no-new-privileges:true/);
  assert.match(envExample, /^APP_BIND_ADDRESS=127\.0\.0\.1$/m);
  assert.match(envExample, /^POSTGRES_PASSWORD=$/m);
  assert.match(envExample, /^DATABASE_URL=$/m);
  assert.match(envExample, /^ARBIX_OWNER_PASSWORD=$/m);
  assert.match(envExample, /^ARBIX_SESSION_SECRET=$/m);
});

test("Iran installer generates a unique URL-safe database password and validates existing config", () => {
  assert.match(installer, /RAND_DB_PASSWORD=\$\(od -An -N32 -tx1/);
  assert.match(installer, /RAND_VAULT_SECRET=\$\(od -An -N32 -tx1/);
  assert.match(installer, /RAND_SESSION_SECRET=\$\(od -An -N32 -tx1/);
  assert.match(installer, /RAND_OWNER_PASSWORD=\$\(od -An -N24 -tx1/);
  assert.match(installer, /s\/\^POSTGRES_PASSWORD=\.\*/);
  assert.match(installer, /s\/\^ARBIX_VAULT_SECRET=\.\*/);
  assert.match(installer, /\[A-Za-z0-9_-\]\{32,\}/);
  assert.match(installer, /VAULT_SECRET_VALUE/);
  assert.match(installer, /SESSION_SECRET_VALUE/);
  assert.match(installer, /OWNER_PASSWORD_VALUE/);
  assert.match(installer, /change-this-to-a-long-unique-owner-password/);
  assert.match(installer, /change-this-to-a-random-session-signing-secret-minimum-32-chars/);
  assert.match(installer, /umask 077/);
  assert.match(installer, /\[ -L \.env \]/);
});
