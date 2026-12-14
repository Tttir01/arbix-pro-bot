import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const OWNER_SESSION_COOKIE = "arbix_owner_session";
export const OWNER_SESSION_TTL_SECONDS = 12 * 60 * 60;

const DEMO_OWNER_PASSWORD = "change-this-to-a-long-unique-owner-password";
const DEMO_SESSION_SECRET = "change-this-to-a-random-session-signing-secret-minimum-32-chars";

interface SessionPayload {
  version: 1;
  expiresAt: number;
  nonce: string;
}

function sessionSecret(): string | null {
  const secret = process.env.ARBIX_SESSION_SECRET ?? "";
  return Buffer.byteLength(secret, "utf8") >= 32 && secret !== DEMO_SESSION_SECRET ? secret : null;
}

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function ownerPassword(): string {
  const password = process.env.ARBIX_OWNER_PASSWORD ?? "";
  return password.length >= 16 && password !== DEMO_OWNER_PASSWORD ? password : "";
}

export function ownerPasswordIsConfigured(): boolean {
  return Boolean(ownerPassword() && sessionSecret());
}

export function verifyOwnerPassword(candidate: string): boolean {
  const expected = ownerPassword();
  if (!expected || !sessionSecret() || candidate.length > 1024) return false;
  const expectedDigest = createHmac("sha256", "arbix-owner-password-check")
    .update(expected)
    .digest();
  const candidateDigest = createHmac("sha256", "arbix-owner-password-check")
    .update(candidate)
    .digest();
  return timingSafeEqual(expectedDigest, candidateDigest);
}

export function createOwnerSessionToken(now = Date.now()): string | null {
  const secret = sessionSecret();
  if (!secret || !ownerPassword()) return null;

  const payload: SessionPayload = {
    version: 1,
    expiresAt: Math.floor(now / 1000) + OWNER_SESSION_TTL_SECONDS,
    nonce: randomBytes(18).toString("base64url"),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encodedPayload}.${signature(encodedPayload, secret)}`;
}

export function isValidOwnerSessionToken(token: string | undefined, now = Date.now()): boolean {
  const secret = sessionSecret();
  if (!secret || !ownerPassword() || !token || token.length > 1024) {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;

  const expected = Buffer.from(signature(parts[0], secret));
  const received = Buffer.from(parts[1]);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return false;

  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as SessionPayload;
    const nowSeconds = Math.floor(now / 1000);
    return (
      payload.version === 1 &&
      Number.isSafeInteger(payload.expiresAt) &&
      payload.expiresAt > nowSeconds &&
      payload.expiresAt <= nowSeconds + OWNER_SESSION_TTL_SECONDS + 5 &&
      typeof payload.nonce === "string" &&
      /^[A-Za-z0-9_-]{20,32}$/.test(payload.nonce)
    );
  } catch {
    return false;
  }
}
