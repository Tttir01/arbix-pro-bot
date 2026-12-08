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
        "Public app URL is missing. Set RENDER_EXTERNAL_URL or NEXT_PUBLIC_APP_URL to the HTTPS dashboard URL.",
    };
  }

  try {
    const base = new URL(publicBaseUrl.trim());
    if (base.protocol !== "https:" || !base.hostname || base.hostname === "localhost") {
      return { error: "Telegram webhook requires a public HTTPS app URL." };
    }
    return {
      settings: {
        webhookUrl: `${base.origin}/api/telegram/webhook`,
        secretToken: secret,
      },
    };
  } catch {
    return { error: "Public app URL is invalid." };
  }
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

  const apiBase = (
    params.apiBaseUrl?.trim() ||
    process.env.TELEGRAM_API_BASE_URL?.trim() ||
    "https://api.telegram.org"
  ).replace(/\/+$/, "");
  try {
    if (new URL(apiBase).protocol !== "https:") {
      return { ok: false, error: "Telegram API base URL must use HTTPS." };
    }
    const response = await fetch(`${apiBase}/bot${token}/setWebhook`, {
      method: "POST",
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
    const result = (await response.json()) as { ok?: boolean; description?: string };
    if (!response.ok || !result.ok) {
      return {
        ok: false,
        error: result.description || `Telegram setWebhook failed (HTTP ${response.status}).`,
      };
    }
    return { ok: true, webhookUrl: configured.settings.webhookUrl };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Telegram webhook registration failed.",
    };
  }
}
