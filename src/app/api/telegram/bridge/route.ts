import { NextRequest, NextResponse } from "next/server";
import { createPublicKey, verify as verifySignature } from "crypto";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { processArbixBotCommand } from "@/lib/telegram-commands";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function authorizationFailure(request: NextRequest): Promise<string | null> {
  const authorization = (request.headers.get("authorization") ?? "").trim();
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  const parts = token.split(".");
  if (parts.length !== 3) return "malformed_token";

  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (header.alg !== "RS256" || typeof header.kid !== "string") return "invalid_token_header";

    const now = Math.floor(Date.now() / 1000);
    const failedClaims = [
      claims.iss !== "https://token.actions.githubusercontent.com" && "issuer",
      claims.aud !== "arbix-pro-telegram" && "audience",
      claims.repository !== "Tttir01/arbix-pro-bot" && "repository",
      claims.ref !== "refs/heads/main" && "ref",
      !["schedule", "workflow_dispatch", "push"].includes(claims.event_name) && "event",
      (!Number.isFinite(claims.exp) || claims.exp <= now) && "expiration",
      (!Number.isFinite(claims.iat) || claims.iat > now + 60 || now - claims.iat > 600) && "issued_at",
    ].filter(Boolean);
    if (failedClaims.length) return "token_claims_rejected";

    const jwksResponse = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!jwksResponse.ok) return "jwks_unavailable";
    const jwks = await jwksResponse.json();
    const jwk = (jwks.keys ?? []).find((key: any) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) return "signing_key_not_found";

    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    const valid = verifySignature(
      "RSA-SHA256",
      Buffer.from(parts[0] + "." + parts[1], "utf8"),
      publicKey,
      Buffer.from(parts[2], "base64url"),
    );
    return valid ? null : "signature_invalid";
  } catch {
    return "token_validation_error";
  }
}

async function authorized(request: NextRequest): Promise<boolean> {
  return (await authorizationFailure(request)) === null;
}

export async function GET(request: NextRequest) {
  if (!(await authorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    return NextResponse.json(
      { ok: true, lastUpdateId: cfg?.lastTelegramUpdateId ?? 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ ok: false, error: "Telegram bridge unavailable" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!(await authorized(request))) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  try {
    await ensureArbixSeeded();
    const body = await request.json();
    const highestUpdateId = Number(body?.highestUpdateId);
    if (!Number.isSafeInteger(highestUpdateId) || highestUpdateId < 0) {
      return NextResponse.json({ ok: false, error: "Invalid update cursor" }, { status: 400 });
    }

    if (body?.action === "commit_cursor") {
      const [cfg] = await db.select().from(arbixConfig).limit(1);
      if (cfg && highestUpdateId > cfg.lastTelegramUpdateId) {
        await db.update(arbixConfig)
          .set({ lastTelegramUpdateId: highestUpdateId })
          .where(eq(arbixConfig.id, cfg.id));
      }
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }

    const updates = Array.isArray(body?.updates) ? body.updates.slice(0, 100) : [];
    const replies: Array<{
      updateId: number;
      callbackQueryId?: string;
      replyText: string;
      inlineKeyboard?: unknown;
    }> = [];

    for (const update of updates) {
      const updateId = Number(update?.updateId);
      const command = String(update?.command ?? "").trim();
      if (!Number.isSafeInteger(updateId) || updateId < 0 || !command || command.length > 4000) continue;

      const normalizedCommand = command.toLowerCase().split(/\\s+/)[0].split("@")[0];
      if (["/exec", "/exec_confirm", "/live_confirm"].includes(normalizedCommand)) {
        replies.push({
          updateId,
          ...(typeof update?.callbackQueryId === "string" ? { callbackQueryId: update.callbackQueryId } : {}),
          replyText: "⛔️ اجرای سفارش و تغییر به LIVE از مسیر آزمایشی تلگرام مسدود است. حالت PAPER حفظ می‌شود.",
        });
        continue;
      }

      const result = await processArbixBotCommand(command, undefined, true);
      replies.push({
        updateId,
        ...(typeof update?.callbackQueryId === "string" ? { callbackQueryId: update.callbackQueryId } : {}),
        replyText: result.replyText,
        ...(result.inlineKeyboard ? { inlineKeyboard: result.inlineKeyboard } : {}),
      });
    }

    return NextResponse.json({ ok: true, replies }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Telegram GitHub bridge error:", error);
    return NextResponse.json({ ok: false, error: "Telegram command processing failed" }, { status: 500 });
  }
}
