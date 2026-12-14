import test from "node:test";
import assert from "node:assert/strict";

const { decryptSecret, encryptSecret, isVaultKeyConfigured } = await import("./vault.ts");

test("vault encryption requires a dedicated strong key and never falls back to DATABASE_URL", () => {
  const previousVault = process.env.ARBIX_VAULT_SECRET;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  delete process.env.ARBIX_VAULT_SECRET;
  process.env.DATABASE_URL = "postgresql://known:known@localhost:5432/app";

  try {
    assert.equal(isVaultKeyConfigured(), false);
    assert.throws(() => encryptSecret("sensitive-value"), /ARBIX_VAULT_SECRET/);
    assert.throws(() => decryptSecret("enc:v1:malformed"), /Unable to decrypt stored vault secret/);
  } finally {
    if (previousVault === undefined) delete process.env.ARBIX_VAULT_SECRET;
    else process.env.ARBIX_VAULT_SECRET = previousVault;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});

test("vault rejects the published demo seed and encrypts with a configured unique key", () => {
  const previous = process.env.ARBIX_VAULT_SECRET;
  try {
    process.env.ARBIX_VAULT_SECRET = "change-this-to-a-strong-random-secret-key-2026";
    assert.equal(isVaultKeyConfigured(), false);
    assert.throws(() => encryptSecret("sensitive-value"), /ARBIX_VAULT_SECRET/);

    process.env.ARBIX_VAULT_SECRET = "a".repeat(64);
    assert.equal(isVaultKeyConfigured(), true);
    const encrypted = encryptSecret("sensitive-value");
    assert.match(encrypted, /^enc:v1:/);
    assert.equal(decryptSecret(encrypted), "sensitive-value");
    const prefixedPlaintext = encryptSecret("enc:v1:not-actually-encrypted");
    assert.notEqual(prefixedPlaintext, "enc:v1:not-actually-encrypted");
    assert.equal(decryptSecret(prefixedPlaintext), "enc:v1:not-actually-encrypted");
    process.env.ARBIX_VAULT_SECRET = "b".repeat(64);
    assert.throws(() => decryptSecret(encrypted), /Unable to decrypt stored vault secret/);
    process.env.ARBIX_VAULT_SECRET = "a".repeat(64);
    const corrupted = `${encrypted.slice(0, -1)}${encrypted.endsWith("00") ? "01" : "00"}`;
    assert.throws(() => decryptSecret(corrupted), /Unable to decrypt stored vault secret/);
  } finally {
    if (previous === undefined) delete process.env.ARBIX_VAULT_SECRET;
    else process.env.ARBIX_VAULT_SECRET = previous;
  }
});
