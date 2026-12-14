import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig, arbixExecutions } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import {
  detectLatestChatIdFromBot,
  dispatchTelegramMessage,
  verifyTelegramBot,
} from "@/lib/telegram";
import { registerTelegramWebhook } from "@/lib/telegram-webhook";
import { buildArbixTelegramReport } from "@/lib/format";
import { processArbixBotCommand } from "@/lib/telegram-commands";
import { encryptSecret, isVaultKeyConfigured, resolveEffectiveCredentials } from "@/lib/vault";
import { normalizeHttpsOrigin } from "@/lib/config-validation";
import { readBoundedJson } from "@/lib/bounded-json";
import { isSafeConfigIrtAmount } from "@/lib/config-validation";
import { MIN_EXCHANGE_CAPITAL_IRT } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const parsedBody = await readBoundedJson(request, 64 * 1024);
  if (!parsedBody.ok) {
    const tooLarge = parsedBody.reason === "too_large";
    return NextResponse.json(
      { ok: false, code: tooLarge ? "TELEGRAM_BODY_TOO_LARGE" : "INVALID_TELEGRAM_BODY" },
      { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const bodyValue = parsedBody.value;
  if (!bodyValue || typeof bodyValue !== "object" || Array.isArray(bodyValue)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TELEGRAM_BODY" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const body = bodyValue as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";
  const supportedActions = new Set([
    "register_webhook",
    "verify",
    "auto_detect_chat_id",
    "send_execution_report",
    "send_sample_ltc",
    "bot_command",
    "send_daily_summary",
  ]);
  if (!supportedActions.has(action)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TELEGRAM_ACTION" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (action === "send_execution_report" &&
    (typeof body.executionId !== "number" || !Number.isSafeInteger(body.executionId) || body.executionId < 1)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_EXECUTION_ID" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (action === "bot_command" &&
    (typeof body.command !== "string" || !body.command.trim() || body.command.length > 4_000)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TELEGRAM_COMMAND" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  for (const field of ["botToken", "chatId"] as const) {
    if (Object.hasOwn(body, field) &&
      (typeof body[field] !== "string" || body[field].length > 512)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_TELEGRAM_CREDENTIAL_INPUT" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  if (action === "auto_detect_chat_id" && !isVaultKeyConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        code: "VAULT_KEY_NOT_CONFIGURED",
        error: "برای ذخیرهٔ امن Chat ID، یک ARBIX_VAULT_SECRET تصادفی و منحصربه‌فرد با حداقل ۳۲ بایت تنظیم کنید.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const creds = resolveEffectiveCredentials(cfg);

    if (action === "register_webhook") {
      if (!creds.telegramBotToken || !creds.telegramChatId) {
        return NextResponse.json(
          { ok: false, error: "ابتدا Bot Token و Chat ID را ذخیره کنید." },
          { status: 400 }
        );
      }

      const result = await registerTelegramWebhook({
        botToken: creds.telegramBotToken,
        apiBaseUrl: cfg?.telegramApiBaseUrl,
        publicBaseUrl:
          process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_APP_URL,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "verify") {
      const token =
        String(body.botToken ?? "").trim() || creds.telegramBotToken;
      const chatId =
        String(body.chatId ?? "").trim() || creds.telegramChatId;

      const result = await verifyTelegramBot(token, chatId);
      return NextResponse.json(result);
    }

    if (action === "auto_detect_chat_id") {
      if (cfg?.telegramVaultLocked && body.unlockVault !== true) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "گاوصندوق تلگرام قفل است (🔒). ابتدا کلید باز کردن قفل را بزنید.",
          },
          { status: 403 }
        );
      }

      const token =
        String(body.botToken ?? "").trim() || creds.telegramBotToken;
      const detected = await detectLatestChatIdFromBot(token);

      if (!detected.ok || !detected.rawChatId) {
        return NextResponse.json(
          { ok: false, error: detected.error || "شناسه چت یافت نشد." },
          { status: 400 }
        );
      }

      if (cfg) {
        await db
          .update(arbixConfig)
          .set({
            telegramChatId: encryptSecret(detected.rawChatId),
            ...(String(body.botToken ?? "").trim()
              ? { telegramBotToken: encryptSecret(String(body.botToken).trim()) }
              : {}),
            telegramVaultLocked: true,
            updatedAt: new Date(),
          })
          .where(eq(arbixConfig.id, cfg.id));

        await dispatchTelegramMessage({
          text: [
            `🔐 ثبت و قفل خودکار Chat ID — Arbix Pro`,
            `شناسه چت شما (${detected.maskedChatId}) با رمزنگاری AES-256-GCM در گاوصندوق سرور ذخیره و قفل شد.`,
          ].join("\n"),
          botToken: token,
          chatId: detected.rawChatId,
        });
      }

      return NextResponse.json({
        ok: true,
        maskedChatId: detected.maskedChatId,
        chatTitle: detected.chatTitle,
      });
    }

    if (action === "send_execution_report") {
      const executionId = body.executionId as number;
      const [exec] = await db
        .select()
        .from(arbixExecutions)
        .where(eq(arbixExecutions.id, executionId));

      if (!exec) {
        return NextResponse.json(
          { ok: false, error: "رکورد اجرا یافت نشد" },
          { status: 404 }
        );
      }

      const reportText = buildArbixTelegramReport({
        mode: exec.mode,
        strategyLabel: exec.strategyLabel,
        path: exec.path,
        capitalIrt: exec.capitalIrt,
        netProfitIrt: exec.netProfitIrt,
        netProfitPct: exec.netProfitPct,
        totalFeeIrt: exec.totalFeeIrt,
        slippageIrt: exec.slippageIrt,
        executionMs: exec.executionMs,
        status: exec.status,
      });

      const res = await dispatchTelegramMessage({
        text: reportText,
        executionId: exec.id,
        botToken: creds.telegramBotToken,
        chatId: creds.telegramChatId,
      });

      await db
        .update(arbixExecutions)
        .set({
          telegramSent: true,
          telegramStatus: res.deliveryStatus,
        })
        .where(eq(arbixExecutions.id, exec.id));

      return NextResponse.json({
        ok: true,
        deliveryStatus: res.deliveryStatus,
        errorDetail: res.errorDetail,
        reportText,
      });
    }

    if (action === "send_sample_ltc") {
      const activeCap = cfg?.defaultCapitalIrt ?? 100_000;
      if (!isSafeConfigIrtAmount(activeCap, MIN_EXCHANGE_CAPITAL_IRT)) {
        return NextResponse.json(
          { ok: false, code: "INVALID_STORED_CONFIG", error: "مقدار سرمایهٔ ذخیره‌شده معتبر نیست." },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      const sampleFee = Math.round(activeCap * 0.0053);
      const sampleSlip = Math.max(5, Math.round(activeCap * 0.00018));
      const sampleNet = Math.round(activeCap * 0.0046);

      const sampleText = buildArbixTelegramReport({
        mode: cfg?.tradingMode ?? "PAPER",
        strategyLabel: "مثلثی (والکس)",
        path: "IRT → LTC → USDT → IRT",
        capitalIrt: activeCap,
        netProfitIrt: sampleNet,
        netProfitPct: 0.46,
        totalFeeIrt: sampleFee,
        slippageIrt: sampleSlip,
        executionMs: 311,
        status: "SIMULATED",
      });

      const res = await dispatchTelegramMessage({
        text: sampleText,
        botToken: creds.telegramBotToken,
        chatId: creds.telegramChatId,
      });

      return NextResponse.json({
        ok: true,
        deliveryStatus: res.deliveryStatus,
        errorDetail: res.errorDetail,
        reportText: sampleText,
      });
    }

    if (action === "bot_command") {
      // Never derive Telegram Mini-App links from request Host/forwarded headers;
      // they are client-controlled and could inject a phishing URL into owner chats.
      const publicUrl = normalizeHttpsOrigin(
        process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_APP_URL,
      ) ?? undefined;

      const command = String(body.command || "/help");
      const cmdResult = await processArbixBotCommand(command, publicUrl);
      return NextResponse.json({
        ok: true,
        deliveryStatus: cmdResult.deliveryStatus,
        reportText: cmdResult.replyText,
      });
    }

    if (action === "send_daily_summary") {
      const cmdResult = await processArbixBotCommand("/pnl");
      return NextResponse.json({
        ok: true,
        deliveryStatus: cmdResult.deliveryStatus,
        reportText: cmdResult.replyText,
      });
    }

    return NextResponse.json(
      { ok: false, error: "اکشن تلگرام پشتیبانی نمی‌شود" },
      { status: 400 }
    );
  } catch (error) {
    console.error("POST /api/telegram error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در سرویس تلگرام" },
      { status: 500 }
    );
  }
}
