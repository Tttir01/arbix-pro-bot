import { normalizeHttpsBaseUrl, normalizeHttpsOrigin } from "./config-validation";
import { readBoundedJson } from "./bounded-json";
import { redactSensitiveText } from "./safe-error";

export interface TelegramWebhookSettings {
  webhookUrl: string;
  secretToken: string;
}

export function getTelegramWebhookSettings(
  publicBaseUrl: string | undefined,
  secretToken: string | undefined
): { settings?: TelegramWebhookSettings; error?: string } {
  const secret = secretToken?.trim() ?? "";
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    return {
      error:
        "ARBIX_TELEGRAM_WEBHOOK_SECRET must be 32–256 characters using only letters, numbers, _ or -.",
    };
  }

  if (!publicBaseUrl?.trim()) {
    return {
      error:
        "Public app origin is missing. Set RENDER_EXTERNAL_URL or NEXT_PUBLIC_APP_URL to the HTTPS dashboard origin.",
    };
  }

  const origin = normalizeHttpsOrigin(publicBaseUrl);
  if (!origin) return { error: "Telegram webhook requires a valid public HTTPS origin." };
  const hostname = new URL(origin).hostname.toLowerCase();
  const unbracketedHostname = hostname.replace(/^\[|\]$/g, "");
  const isLoopbackHost =
    unbracketedHostname === "::1" ||
    unbracketedHostname === "0.0.0.0" ||
    /^127(?:\.\d{1,3}){3}$/.test(unbracketedHostname);
  if (hostname === "localhost" || hostname.endsWith(".localhost") || isLoopbackHost) {
    return { error: "Telegram webhook requires a public HTTPS app URL." };
  }
  return {
    settings: {
      webhookUrl: `${origin}/api/telegram/webhook`,
      secretToken: secret,
    },
  };
}

export async function registerTelegramWebhook(params: {
  botToken: string;
  apiBaseUrl?: string | null;
  publicBaseUrl?: string;
  secretToken?: string;
}): Promise<{ ok: boolean; webhookUrl?: string; error?: string }> {
  const token = params.botToken.trim();
  if (!token) return { ok: false, error: "Telegram bot token is not configured." };

  const configured = getTelegramWebhookSettings(
    params.publicBaseUrl,
    params.secretToken ?? process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET
  );
  if (!configured.settings) return { ok: false, error: configured.error };

  const configuredApiBase =
    params.apiBaseUrl?.trim() ||
    process.env.TELEGRAM_API_BASE_URL?.trim() ||
    "https://api.telegram.org";
  const apiBase = normalizeHttpsBaseUrl(configuredApiBase);
  if (!apiBase) {
    return { ok: false, error: "Telegram API base URL must be a valid HTTPS base URL." };
  }
  try {
    const response = await fetch(`${apiBase}/bot${token}/setWebhook`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: configured.settings.webhookUrl,
        secret_token: configured.settings.secretToken,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
      }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    const parsed = await readBoundedJson(response, 64 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      return { ok: false, error: "Telegram returned an invalid or oversized webhook response." };
    }
    const result = parsed.value as { ok?: boolean; description?: string };
    if (!response.ok || !result.ok) {
      return {
        ok: false,
        error: typeof result.description === "string"
          ? redactSensitiveText(result.description, [token, configured.settings.secretToken], 500)
          : `Telegram setWebhook failed (HTTP ${response.status}).`,
      };
    }
    return { ok: true, webhookUrl: configured.settings.webhookUrl };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error
        ? redactSensitiveText(error.message, [token, configured.settings.secretToken], 500)
        : "Telegram webhook registration failed.",
    };
  }
}
