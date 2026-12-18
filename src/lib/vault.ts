import crypto from "crypto";

const ENC_PREFIX = "enc:v1:";

const LEGACY_DEMO_VAULT_SEED = "change-this-to-a-strong-random-secret-key-2026";

export function isVaultKeyConfigured(): boolean {
  const secret = process.env.ARBIX_VAULT_SECRET ?? "";
  return Buffer.byteLength(secret, "utf8") >= 32 && secret !== LEGACY_DEMO_VAULT_SEED;
}

function getVaultKey(): Buffer {
  const secret = process.env.ARBIX_VAULT_SECRET ?? "";
  if (!isVaultKeyConfigured()) {
    throw new Error("A unique ARBIX_VAULT_SECRET of at least 32 bytes is required");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Encrypts a sensitive string (Chat ID, Bot Token, Exchange API Key) with AES-256-GCM.
 */
export function encryptSecret(plainText?: string | null): string {
  const clean = (plainText ?? "").trim();
  if (!clean) return "";

  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(clean, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString("hex")}:${authTag.toString(
    "hex"
  )}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts a stored value transparently. Backward-compatible with legacy plaintext rows.
 */
export function decryptSecret(storedValue?: string | null): string {
  const raw = (storedValue ?? "").trim();
  if (!raw) return "";
  if (!raw.startsWith(ENC_PREFIX)) return raw;

  try {
    const payload = raw.slice(ENC_PREFIX.length);
    const parts = payload.split(":");
    if (parts.length !== 3 || parts.some((part) => !/^(?:[0-9a-f]{2})+$/i.test(part))) {
      throw new Error("malformed payload");
    }
    const [ivHex, tagHex, dataHex] = parts;
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(tagHex, "hex");
    const encrypted = Buffer.from(dataHex, "hex");
    if (iv.length !== 12 || authTag.length !== 16 || encrypted.length === 0) {
      throw new Error("malformed payload");
    }

    const decipher = crypto.createDecipheriv("aes-256-gcm", getVaultKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString("utf8").trim();
  } catch {
    // Never treat failed authenticated decryption as an absent value: callers
    // must not silently fall back to a different environment credential.
    throw new Error("Unable to decrypt stored vault secret; verify ARBIX_VAULT_SECRET");
  }
}

/**
 * Masks a Telegram Chat ID so the real ID stays private on screen and in JSON payloads.
 * Example: "123456789" -> "12•••••89", "-100987654321" -> "-10••••••21"
 */
export function maskChatId(chatId?: string | null): string {
  const clean = (chatId ?? "").trim();
  if (!clean) return "";
  if (clean.length <= 4) return "••••";
  if (clean.length <= 7) {
    return `${clean.slice(0, 2)}•••${clean.slice(-1)}`;
  }
  const prefixLen = clean.startsWith("-") || clean.startsWith("@") ? 3 : 2;
  return `${clean.slice(0, prefixLen)}•••••${clean.slice(-2)}`;
}

/**
 * Masks Bot Tokens or Exchange API keys safely.
 */
export function maskSecretToken(token?: string | null): string {
  const clean = (token ?? "").trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 5)}••••••${clean.slice(-4)}`;
}

export function resolveEffectiveCredentials(cfg?: {
  telegramBotToken?: string | null;
  telegramChatId?: string | null;
  wallexApiKey?: string | null;
  nobitexApiToken?: string | null;
} | null) {
  const dbBotToken = decryptSecret(cfg?.telegramBotToken);
  const dbChatId = decryptSecret(cfg?.telegramChatId);
  const dbWallexKey = decryptSecret(cfg?.wallexApiKey);
  const dbNobitexToken = decryptSecret(cfg?.nobitexApiToken);

  const telegramBotToken =
    dbBotToken || (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const telegramChatId =
    dbChatId || (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  const wallexApiKey =
    dbWallexKey || (process.env.WALLEX_API_KEY ?? "").trim();
  const nobitexApiToken =
    dbNobitexToken || (process.env.NOBITEX_API_TOKEN ?? "").trim();
  // Nobitex's scoped API-key pair is intentionally environment-only; do not
  // expose or copy its private key through the dashboard/config API.
  const nobitexApiKey = (process.env.NOBITEX_API_KEY ?? "").trim();
  const nobitexApiPrivateKey =
    (process.env.NOBITEX_API_PRIVATE_KEY ?? "").trim();

  return {
    telegramBotToken,
    telegramChatId,
    wallexApiKey,
    nobitexApiToken,
    nobitexApiKey,
    nobitexApiPrivateKey,
  };
}
