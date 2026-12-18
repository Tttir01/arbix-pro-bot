import { safeErrorCategory } from "@/lib/safe-error";
import { readBoundedBytes } from "@/lib/bounded-json";
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { processArbixBotCommand } from "@/lib/telegram-commands";
import { answerTelegramCallbackQuery } from "@/lib/telegram";
import { resolveEffectiveCredentials } from "@/lib/vault";

export const dynamic = "force-dynamic";

export const MAX_TELEGRAM_WEBHOOK_BODY_BYTES = 64 * 1024;

interface TelegramWebhookUpdate {
  message?: {
    text?: string;
    from?: { id?: number | string };
    chat?: { id?: number | string; username?: string; type?: string };
  };
  callback_query?: {
    id?: string;
    data?: string;
    from?: { id?: number | string };
    message?: {
      chat?: { id?: number | string; username?: string; type?: string };
    };
  };
}

export async function readTelegramWebhookUpdate(
  request: Request,
): Promise<
  | { ok: true; update: TelegramWebhookUpdate }
  | { ok: false; status: 400 | 413; code: "INVALID_WEBHOOK_BODY" | "WEBHOOK_BODY_TOO_LARGE" }
> {
  const body = await readBoundedBytes(request, MAX_TELEGRAM_WEBHOOK_BODY_BYTES);
  if (!body.ok) {
    const tooLarge = body.reason === "too_large";
    return {
      ok: false,
      status: tooLarge ? 413 : 400,
      code: tooLarge ? "WEBHOOK_BODY_TOO_LARGE" : "INVALID_WEBHOOK_BODY",
    };
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body.bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, code: "INVALID_WEBHOOK_BODY" };
    }
    return { ok: true, update: parsed as TelegramWebhookUpdate };
  } catch {
    return { ok: false, status: 400, code: "INVALID_WEBHOOK_BODY" };
  }
}

/**
 * Standard Telegram Bot Webhook Receiver with strict Chat ID Whitelist Security:
 * Supports both text commands and inline button callback_query clicks.
 */
export async function POST(request: NextRequest) {
  const expectedSecret = process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET ?? "";
  const suppliedSecret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const secretPattern = /^[A-Za-z0-9_-]{32,256}$/;
  if (!secretPattern.test(expectedSecret) || !secretPattern.test(suppliedSecret)) {
    return NextResponse.json(
      { ok: false, error: "Webhook authentication failed" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  const expectedBytes = Buffer.from(expectedSecret, "utf8");
  const suppliedBytes = Buffer.from(suppliedSecret, "utf8");
  if (
    expectedBytes.length !== suppliedBytes.length ||
    !timingSafeEqual(expectedBytes, suppliedBytes)
  ) {
    return NextResponse.json(
      { ok: false, error: "Webhook authentication failed" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsedBody = await readTelegramWebhookUpdate(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { ok: false, code: parsedBody.code },
      { status: parsedBody.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  const update = parsedBody.update;
  const messageText: unknown = update.message?.text;
  const callbackData: unknown = update.callback_query?.data;
  const callbackId: unknown = update.callback_query?.id;
  if (
    (messageText !== undefined && (typeof messageText !== "string" || messageText.length > 4_000)) ||
    (callbackData !== undefined && (typeof callbackData !== "string" || callbackData.length > 4_000)) ||
    (callbackId !== undefined && (typeof callbackId !== "string" || callbackId.length > 256))
  ) {
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const creds = resolveEffectiveCredentials(cfg);
    const authorizedChatId = creds.telegramChatId.trim().toLowerCase();

    // Fail closed: never process commands or callbacks until an owner Chat ID is configured.
    if (!authorizedChatId) {
      return NextResponse.json({ ok: false, error: "Telegram owner is not configured" }, { status: 403 });
    }

    if (update.callback_query?.data) {
      const cbChat = update.callback_query.message?.chat;
      const senderId = String(cbChat?.id ?? "").trim().toLowerCase();
      const actorId = String(update.callback_query.from?.id ?? "").trim().toLowerCase();

      if (
        cbChat?.type !== "private" ||
        senderId !== authorizedChatId ||
        actorId !== authorizedChatId
      ) {
        return NextResponse.json({ ok: true });
      }

      if (update.callback_query.id) {
        await answerTelegramCallbackQuery({
          callbackQueryId: update.callback_query.id,
          botToken: creds.telegramBotToken,
        });
      }
      await processArbixBotCommand(update.callback_query.data);
      return NextResponse.json({ ok: true });
    }

    const incomingText = update?.message?.text?.trim();
    if (!incomingText) {
      return NextResponse.json({ ok: true });
    }

    const senderId = String(update.message?.chat?.id ?? "").trim().toLowerCase();
    const actorId = String(update.message?.from?.id ?? "").trim().toLowerCase();
    if (
      update.message?.chat?.type !== "private" ||
      senderId !== authorizedChatId ||
      actorId !== authorizedChatId
    ) {
      return NextResponse.json({ ok: true });
    }

    await processArbixBotCommand(incomingText);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error:", safeErrorCategory(error));
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
