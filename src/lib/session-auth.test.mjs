import test from "node:test";
import assert from "node:assert/strict";
import {
  createOwnerSessionToken,
  isValidOwnerSessionToken,
  ownerPasswordIsConfigured,
  verifyOwnerPassword,
} from "./session-auth.ts";

const ownerName = "ARBIX_OWNER_PASSWORD";
const sessionName = "ARBIX_SESSION_SECRET";

function restore(name, value) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("published example owner credentials fail closed even when their lengths look valid", () => {
  const previousOwner = process.env[ownerName];
  const previousSession = process.env[sessionName];
  try {
    process.env[ownerName] = "change-this-to-a-long-unique-owner-password";
    process.env[sessionName] = "change-this-to-a-random-session-signing-secret-minimum-32-chars";
    assert.equal(ownerPasswordIsConfigured(), false);
    assert.equal(verifyOwnerPassword(process.env[ownerName]), false);
    assert.equal(createOwnerSessionToken(), null);
  } finally {
    restore(ownerName, previousOwner);
    restore(sessionName, previousSession);
  }
});

test("unique configured owner credentials create and validate a bounded session", () => {
  const previousOwner = process.env[ownerName];
  const previousSession = process.env[sessionName];
  try {
    process.env[ownerName] = "unique-owner-password-for-test-2026";
    process.env[sessionName] = "a".repeat(64);
    assert.equal(ownerPasswordIsConfigured(), true);
    assert.equal(verifyOwnerPassword(process.env[ownerName]), true);
    const token = createOwnerSessionToken(1_800_000_000_000);
    assert.ok(token);
    assert.equal(isValidOwnerSessionToken(token, 1_800_000_000_000), true);
    assert.equal(isValidOwnerSessionToken(token, 1_800_000_000_000 + 13 * 60 * 60 * 1000), false);
  } finally {
    restore(ownerName, previousOwner);
    restore(sessionName, previousSession);
  }
});
