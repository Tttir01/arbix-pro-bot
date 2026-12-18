import { db } from "@/db";
import { arbixConfig, telegramMessages } from "@/db/schema";
import { decryptSecret, maskChatId } from "./vault";
import { normalizeHttpsBaseUrl } from "./config-validation";
import { cancelResponseBody, readBoundedJson } from "./bounded-json";
import { redactSensitiveText } from "./safe-error";

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

export interface SendTelegramResult {
  sentToApi: boolean;
  deliveryStatus: "SENT" | "SIMULATED" | "FAILED";
  telegramMessageId?: string;
  errorDetail?: string;
}

export async function resolveTelegramApiBase(
  overrideUrl?: string | null
): Promise<string> {
  const overrideBase = normalizeHttpsBaseUrl(overrideUrl);
  if (overrideBase) return overrideBase;

  const envBase = normalizeHttpsBaseUrl(process.env.TELEGRAM_API_BASE_URL);
  if (envBase) return envBase;

  try {
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const dbBase = normalizeHttpsBaseUrl(cfg?.telegramApiBaseUrl);
    if (dbBase) return dbBase;
  } catch {
    // ignore
  }
  return "https://api.telegram.org";
}

export async function answerTelegramCallbackQuery(params: {
  callbackQueryId: string;
  text?: string;
  botToken?: string | null;
  apiBaseUrl?: string | null;
}): Promise<void> {
  const token =
    decryptSecret(params.botToken) ||
    (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token || !params.callbackQueryId) return;

  try {
    const apiBase = await resolveTelegramApiBase(params.apiBaseUrl);
    const response = await fetch(`${apiBase}/bot${token}/answerCallbackQuery`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: params.callbackQueryId,
        text: params.text || "فرمان در Arbix Pro اجرا شد ✅",
      }),
      signal: AbortSignal.timeout(3500),
    });
    cancelResponseBody(response);
  } catch {
    // ignore transient error
  }
}

export async function dispatchTelegramMessage(params: {
  text: string;
  executionId?: number;
  botToken?: string | null;
  chatId?: string | null;
  apiBaseUrl?: string | null;
  inlineKeyboard?: TelegramInlineButton[][];
}): Promise<SendTelegramResult> {
  const token =
    decryptSecret(params.botToken) ||
    (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chatId =
    decryptSecret(params.chatId) ||
    (process.env.TELEGRAM_CHAT_ID ?? "").trim();

  if (!token || !chatId) {
    await db.insert(telegramMessages).values({
      executionId: params.executionId ?? null,
      messageText: params.text,
      deliveryStatus: "SIMULATED",
      telegramMessageId: null,
      errorDetail: null,
    });
    return {
      sentToApi: false,
      deliveryStatus: "SIMULATED",
    };
  }

  try {
    const apiBase = await resolveTelegramApiBase(params.apiBaseUrl);
    const url = `${apiBase}/bot${token}/sendMessage`;
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: params.text,
        disable_web_page_preview: true,
        ...(params.inlineKeyboard
          ? { reply_markup: { inline_keyboard: params.inlineKeyboard } }
          : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });

    const parsed = await readBoundedJson(response, 64 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      throw new Error("Invalid or oversized Telegram API response");
    }
    const data = parsed.value as {
      ok?: boolean;
      description?: string;
      result?: { message_id?: number };
    };

    if (!response.ok || !data.ok) {
      const errStr = typeof data.description === "string" && data.description.trim()
        ? redactSensitiveText(data.description.trim(), [token, chatId], 500)
        : `HTTP ${response.status}`;
      await db.insert(telegramMessages).values({
        executionId: params.executionId ?? null,
        messageText: params.text,
        deliveryStatus: "FAILED",
        errorDetail: errStr,
      });
      return {
        sentToApi: false,
        deliveryStatus: "FAILED",
        errorDetail: errStr,
      };
    }

    const msgId = data.result?.message_id
      ? String(data.result.message_id)
      : undefined;
    await db.insert(telegramMessages).values({
      executionId: params.executionId ?? null,
      messageText: params.text,
      deliveryStatus: "SENT",
      telegramMessageId: msgId ?? null,
    });

    return {
      sentToApi: true,
      deliveryStatus: "SENT",
      telegramMessageId: msgId,
    };
  } catch (err) {
    const errStr = err instanceof Error
      ? redactSensitiveText(err.message, [token, chatId], 500)
      : "Network error";
    await db.insert(telegramMessages).values({
      executionId: params.executionId ?? null,
      messageText: params.text,
      deliveryStatus: "FAILED",
      errorDetail: errStr,
    });
    return {
      sentToApi: false,
      deliveryStatus: "FAILED",
      errorDetail: errStr,
    };
  }
}

export async function verifyTelegramBot(
  tokenInput: string,
  chatIdInput?: string,
  apiBaseUrl?: string
): Promise<{
  ok: boolean;
  botUsername?: string;
  botFirstName?: string;
  testMessageSent?: boolean;
  maskedChatId?: string;
  error?: string;
}> {
  const cleanToken =
    decryptSecret(tokenInput) || (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const cleanChatId =
    decryptSecret(chatIdInput) || (process.env.TELEGRAM_CHAT_ID ?? "").trim();

  if (!cleanToken) {
    return { ok: false, error: "توکن ربات تلگرام وارد نشده است." };
  }

  try {
    const apiBase = await resolveTelegramApiBase(apiBaseUrl);
    const getMeRes = await fetch(`${apiBase}/bot${cleanToken}/getMe`, {
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    const getMeParsed = await readBoundedJson(getMeRes, 64 * 1024);
    if (!getMeParsed.ok || !getMeParsed.value || typeof getMeParsed.value !== "object" || Array.isArray(getMeParsed.value)) {
      return { ok: false, error: "Telegram returned an invalid or oversized response." };
    }
    const getMeJson = getMeParsed.value as {
      ok?: boolean;
      description?: string;
      result?: { username?: string; first_name?: string };
    };

    if (!getMeRes.ok || !getMeJson.ok) {
      return {
        ok: false,
        error: typeof getMeJson.description === "string"
          ? redactSensitiveText(getMeJson.description, [cleanToken, cleanChatId], 500)
          : "توکن ربات نامعتبر است.",
      };
    }

    let testMessageSent = false;
    if (cleanChatId) {
      const masked = maskChatId(cleanChatId);
      const testReport = [
        `🔐 تایید گاوصندوق امن تلگرام — Arbix Pro`,
        `وضعیت اتصال: 🟢 برقرار و رمزنگاری‌شده (AES-256-GCM)`,
        `شناسه چت محفوظ: ${masked}`,
        `درگاه تلگرام: ${apiBase.replace(/^https?:\/\//, "")}`,
        `صرافی‌های فعال: والکس (Wallex) ↔ نوبیتکس (Nobitex)`,
        `ربات: @${getMeJson.result?.username ?? "ArbixBot"}`,
      ].join("\n");

      const sendResult = await dispatchTelegramMessage({
        text: testReport,
        botToken: cleanToken,
        chatId: cleanChatId,
        apiBaseUrl: apiBase,
      });

      if (sendResult.deliveryStatus === "FAILED") {
        return {
          ok: false,
          botUsername: getMeJson.result?.username,
          botFirstName: getMeJson.result?.first_name,
          error: `ربات شناسایی شد (@${getMeJson.result?.username}) اما ارسال به Chat ID ناموفق بود: ${sendResult.errorDetail}`,
        };
      }
      testMessageSent = sendResult.sentToApi;
    }

    return {
      ok: true,
      botUsername: getMeJson.result?.username,
      botFirstName: getMeJson.result?.first_name,
      testMessageSent,
      maskedChatId: cleanChatId ? maskChatId(cleanChatId) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `خطا در دسترسی به سرور تلگرام (${redactSensitiveText(err.message, [cleanToken, cleanChatId], 500)}) — اگر روی سرور ایران هستید، آدرس Cloudflare Worker Proxy تلگرام را وارد کنید.`
          : "خطا در ارتباط با سرور تلگرام",
    };
  }
}

export async function detectLatestChatIdFromBot(
  tokenInput?: string | null,
  apiBaseUrl?: string | null
): Promise<{
  ok: boolean;
  rawChatId?: string;
  maskedChatId?: string;
  chatTitle?: string;
  error?: string;
}> {
  const token =
    decryptSecret(tokenInput) || (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) {
    return { ok: false, error: "ابتدا توکن ربات تلگرام را وارد کنید." };
  }

  try {
    const apiBase = await resolveTelegramApiBase(apiBaseUrl);
    const res = await fetch(
      `${apiBase}/bot${token}/getUpdates?limit=15&timeout=0`,
      { redirect: "error", signal: AbortSignal.timeout(4500), cache: "no-store" }
    );
    const parsed = await readBoundedJson(res, 512 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      return { ok: false, error: "Telegram returned an invalid or oversized response." };
    }
    const json = parsed.value as {
      ok?: boolean;
      description?: string;
      result?: Array<{
        update_id: number;
        message?: {
          chat?: {
            id?: number | string;
            first_name?: string;
            title?: string;
            username?: string;
          };
        };
      }>;
    };

    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: typeof json.description === "string"
          ? redactSensitiveText(json.description, [token], 500)
          : "خطا در خواندن پیام‌های ربات",
      };
    }

    const updates = json.result ?? [];
    if (!Array.isArray(updates) || updates.length > 15) {
      return { ok: false, error: "Telegram returned an invalid updates list." };
    }
    for (let i = updates.length - 1; i >= 0; i--) {
      const chat = updates[i]?.message?.chat;
      if (chat?.id !== undefined && chat?.id !== null) {
        const rawId = String(chat.id);
        const label =
          chat.title ||
          chat.first_name ||
          (chat.username ? `@${chat.username}` : "کاربر تلگرام");
        return {
          ok: true,
          rawChatId: rawId,
          maskedChatId: maskChatId(rawId),
          chatTitle: label,
        };
      }
    }

    return {
      ok: false,
      error:
        "پیامی یافت نشد. ابتدا در تلگرام یک پیام (مثلاً /start) به ربات خود ارسال کنید و دوباره بزنید.",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error
        ? redactSensitiveText(err.message, [token], 500)
        : "خطا در ارتباط با تلگرام",
    };
  }
}
