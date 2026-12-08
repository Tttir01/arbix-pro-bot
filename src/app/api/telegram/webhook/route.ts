import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { processArbixBotCommand } from "@/lib/telegram-commands";
import { answerTelegramCallbackQuery } from "@/lib/telegram";
import { resolveEffectiveCredentials } from "@/lib/vault";

export const dynamic = "force-dynamic";

/**
 * Standard Telegram Bot Webhook Receiver with strict Chat ID Whitelist Security:
 * Supports both text commands and inline button callback_query clicks.
 */
export async function POST(request: NextRequest) {
  const expectedSecret = process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET ?? "";
  const suppliedSecret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const expectedBytes = Buffer.from(expectedSecret, "utf8");
  const suppliedBytes = Buffer.from(suppliedSecret, "utf8");
  if (
    expectedBytes.length < 32 ||
    expectedBytes.length !== suppliedBytes.length ||
    !timingSafeEqual(expectedBytes, suppliedBytes)
  ) {
    return NextResponse.json(
      { ok: false, error: "Webhook authentication failed" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensureArbixSeeded();
    const update = (await request.json()) as {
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
    };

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
    console.error("Telegram webhook error:", error);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
