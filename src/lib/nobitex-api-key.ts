import {
  createPrivateKey,
  sign as signEd25519,
  type KeyObject,
} from "node:crypto";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function loadEd25519PrivateKey(encodedPrivateKey: string): KeyObject {
  const value = encodedPrivateKey.trim();
  if (!value) throw new Error("Nobitex API private key is empty");

  if (value.includes("BEGIN PRIVATE KEY")) {
    return createPrivateKey(value);
  }

  let decoded: Buffer;
  try {
    decoded = Buffer.from(value, "base64url");
  } catch {
    throw new Error("Nobitex API private key must be base64url or PKCS8 PEM");
  }

  try {
    // Nobitex returns the Ed25519 32-byte private seed as base64url.
    if (decoded.length === 32) {
      return createPrivateKey({
        key: Buffer.concat([ED25519_PKCS8_PREFIX, decoded]),
        format: "der",
        type: "pkcs8",
      });
    }

    // Also accept a base64/base64url-encoded PKCS8 DER key for deployments
    // that have already converted the Nobitex seed to a standard key container.
    return createPrivateKey({ key: decoded, format: "der", type: "pkcs8" });
  } catch {
    throw new Error("Nobitex API private key is not a valid Ed25519 private key");
  }
}

/**
 * Create the signed headers required by Nobitex API Keys.
 * Nobitex documents the signed message as timestamp + method + path/query + body.
 */
export function createNobitexApiKeyHeaders(input: {
  publicKey: string;
  privateKey: string;
  method: string;
  pathAndQuery: string;
  body?: string;
  timestamp?: number;
}): Record<string, string> {
  const publicKey = input.publicKey.trim();
  if (!publicKey) throw new Error("Nobitex API public key is empty");
  if (!input.pathAndQuery.startsWith("/")) {
    throw new Error("Nobitex signed URL must be a path beginning with /");
  }

  const timestamp = String(input.timestamp ?? Math.floor(Date.now() / 1000));
  const method = input.method.toUpperCase();
  const body = input.body ?? "";
  const message = `${timestamp}${method}${input.pathAndQuery}${body}`;
  const signature = signEd25519(
    null,
    Buffer.from(message, "utf8"),
    loadEd25519PrivateKey(input.privateKey),
  ).toString("base64url");

  return {
    "Nobitex-Key": publicKey,
    "Nobitex-Signature": signature,
    "Nobitex-Timestamp": timestamp,
  };
}
