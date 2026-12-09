import crypto from "crypto";

const ENC_PREFIX = "enc:v1:";

function getVaultKey(): Buffer {
  const secretSeed =
    process.env.ARBIX_VAULT_SECRET ||
    process.env.DATABASE_URL ||
    "arbix-pro-default-vault-seed-2026";
  return crypto.createHash("sha256").update(secretSeed).digest();
}

/**
 * Encrypts a sensitive string (Chat ID, Bot Token, Exchange API Key) with AES-256-GCM.
 */
export function encryptSecret(plainText?: string | null): string {
  const clean = (plainText ?? "").trim();
  if (!clean) return "";
  if (clean.startsWith(ENC_PREFIX)) return clean;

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
    const [ivHex, tagHex, dataHex] = payload.split(":");
    if (!ivHex || !tagHex || !dataHex) return "";

    const key = getVaultKey();
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(tagHex, "hex");
    const encrypted = Buffer.from(dataHex, "hex");

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString("utf8").trim();
  } catch {
    return "";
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
