import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";

const { createNobitexApiKeyHeaders } = await import("./nobitex-api-key.ts");
const { resolveEffectiveCredentials } = await import("./vault.ts");

test("Nobitex API-key headers sign timestamp, uppercase method, path/query, and body", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const privateJwk = privateKey.export({ format: "jwk" });
  const publicJwk = publicKey.export({ format: "jwk" });
  const timestamp = 1_800_000_000;
  const pathAndQuery = "/users/wallets/list?type=spot";
  const body = "";
  const headers = createNobitexApiKeyHeaders({
    publicKey: Buffer.from(publicJwk.x, "base64url").toString("base64"),
    privateKey: privateJwk.d,
    method: "get",
    pathAndQuery,
    body,
    timestamp,
  });

  assert.equal(headers["Nobitex-Timestamp"], String(timestamp));
  assert.match(headers["Nobitex-Signature"], /^[A-Za-z0-9_-]+$/);
  assert.equal(headers["Nobitex-Key"], Buffer.from(publicJwk.x, "base64url").toString("base64"));

  const publicKeyObject = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: publicJwk.x, ext: true },
    format: "jwk",
  });
  const signedMessage = `${timestamp}GET${pathAndQuery}${body}`;
  assert.equal(
    verify(
      null,
      Buffer.from(signedMessage, "utf8"),
      publicKeyObject,
      Buffer.from(headers["Nobitex-Signature"], "base64url"),
    ),
    true,
  );
});

test("Nobitex scoped API-key credentials resolve from environment without DB storage", () => {
  const names = ["NOBITEX_API_KEY", "NOBITEX_API_PRIVATE_KEY", "NOBITEX_API_TOKEN"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  process.env.NOBITEX_API_KEY = "public-test-key";
  process.env.NOBITEX_API_PRIVATE_KEY = "private-test-key";
  delete process.env.NOBITEX_API_TOKEN;

  try {
    const credentials = resolveEffectiveCredentials(null);
    assert.equal(credentials.nobitexApiKey, "public-test-key");
    assert.equal(credentials.nobitexApiPrivateKey, "private-test-key");
    assert.equal(credentials.nobitexApiToken, "");
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test("Nobitex API-key signing rejects missing keys and non-path URLs", () => {
  assert.throws(
    () => createNobitexApiKeyHeaders({
      publicKey: "",
      privateKey: "not-a-key",
      method: "GET",
      pathAndQuery: "/users/wallets/list",
    }),
    /public key is empty/,
  );
  assert.throws(
    () => createNobitexApiKeyHeaders({
      publicKey: "public",
      privateKey: "not-a-key",
      method: "GET",
      pathAndQuery: "https://apiv2.nobitex.ir/users/wallets/list",
    }),
    /path beginning with/,
  );
});
