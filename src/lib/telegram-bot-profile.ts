export interface SafeTelegramBotProfile {
  username: string;
  botName: string;
}

const DEFAULT_BOT_NAME = "Arbix Pro Bot";
const SAFE_TELEGRAM_USERNAME = /^[A-Za-z0-9_]{1,64}$/;

export function normalizeTelegramBotProfile(value: unknown): SafeTelegramBotProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const response = value as Record<string, unknown>;
  if (response.ok !== true || !response.result || typeof response.result !== "object" || Array.isArray(response.result)) {
    return null;
  }
  const result = response.result as Record<string, unknown>;
  if (typeof result.username !== "string" || !SAFE_TELEGRAM_USERNAME.test(result.username)) return null;

  const rawName = result.first_name;
  const botName = typeof rawName === "string" && rawName.trim().length <= 128 && !/[\u0000-\u001f\u007f]/.test(rawName)
    ? rawName.trim() || DEFAULT_BOT_NAME
    : DEFAULT_BOT_NAME;
  return { username: result.username, botName };
}
