import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { createPublicKey, verify as verifySignature } from "crypto";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { processArbixBotCommand } from "@/lib/telegram-commands";
import { getTelegramBridgeCommandBlockReason } from "@/lib/telegram-bridge-safety";
import { readBoundedJson } from "@/lib/bounded-json";
import { normalizeTelegramBridgeBatch } from "@/lib/telegram-bridge-payload";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function authorizationFailure(request: NextRequest): Promise<string | null> {
  const authorization = (request.headers.get("authorization") ?? "").trim();
  const token = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : "";
  if (token.length > 16_384) return "token_too_large";
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return "malformed_token";

  try {
    const header: unknown = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const claims: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!header || typeof header !== "object" || Array.isArray(header) || !claims || typeof claims !== "object" || Array.isArray(claims)) return "invalid_token_payload";
    const tokenHeader = header as Record<string, unknown>;
    const tokenClaims = claims as Record<string, unknown>;
    if (tokenHeader.alg !== "RS256" || typeof tokenHeader.kid !== "string" || tokenHeader.kid.length < 1 || tokenHeader.kid.length > 256) return "invalid_token_header";

    const now = Math.floor(Date.now() / 1000);
    const failedClaims = [
      tokenClaims.iss !== "https://token.actions.githubusercontent.com" && "issuer",
      tokenClaims.aud !== "arbix-pro-telegram" && "audience",
      tokenClaims.repository !== "Tttir01/arbix-pro-bot" && "repository",
      tokenClaims.ref !== "refs/heads/main" && "ref",
      (typeof tokenClaims.event_name !== "string" || !["schedule", "workflow_dispatch", "push"].includes(tokenClaims.event_name)) && "event",
      (typeof tokenClaims.exp !== "number" || !Number.isFinite(tokenClaims.exp) || tokenClaims.exp <= now) && "expiration",
      (typeof tokenClaims.iat !== "number" || !Number.isFinite(tokenClaims.iat) || tokenClaims.iat > now + 60 || now - tokenClaims.iat > 600) && "issued_at",
    ].filter(Boolean);
    if (failedClaims.length) return "token_claims_rejected";

    const jwksResponse = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!jwksResponse.ok) return "jwks_unavailable";
    const parsedJwks = await readBoundedJson(jwksResponse, 128 * 1024);
    if (!parsedJwks.ok || !parsedJwks.value || typeof parsedJwks.value !== "object" || Array.isArray(parsedJwks.value)) return "jwks_invalid";
    const keys = (parsedJwks.value as { keys?: unknown }).keys;
    if (!Array.isArray(keys) || keys.length > 32) return "jwks_invalid";
    const jwk = keys.find((key: any) =>
      key && typeof key === "object" && key.kid === tokenHeader.kid && key.kty === "RSA" &&
      key.alg === "RS256" && key.use === "sig" && typeof key.n === "string" &&
      /^[A-Za-z0-9_-]{300,1400}$/.test(key.n) && key.e === "AQAB"
    );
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

  const parsedBody = await readBoundedJson(request, 512 * 1024);
  if (!parsedBody.ok) {
    const tooLarge = parsedBody.reason === "too_large";
    return NextResponse.json(
      { ok: false, code: tooLarge ? "TELEGRAM_BRIDGE_BODY_TOO_LARGE" : "INVALID_TELEGRAM_BRIDGE_BODY" },
      { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const bodyValue = parsedBody.value;
  if (!bodyValue || typeof bodyValue !== "object" || Array.isArray(bodyValue)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TELEGRAM_BRIDGE_BODY" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const body = bodyValue as Record<string, unknown>;
  const highestUpdateId = body.highestUpdateId;
  if (typeof highestUpdateId !== "number" || !Number.isSafeInteger(highestUpdateId) || highestUpdateId < 0) {
    return NextResponse.json({ ok: false, error: "Invalid update cursor" }, { status: 400 });
  }
  const isCursorCommit = body.action === "commit_cursor";
  if (body.action !== undefined && !isCursorCommit) {
    return NextResponse.json({ ok: false, error: "Unsupported Telegram bridge action" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const normalizedBatch = isCursorCommit
    ? { ok: true as const, updates: [] }
    : normalizeTelegramBridgeBatch(body.updates, highestUpdateId);
  if (!normalizedBatch.ok) {
    return NextResponse.json(
      { ok: false, code: "INVALID_TELEGRAM_BRIDGE_BATCH", reason: normalizedBatch.reason },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const committedCursor = cfg?.lastTelegramUpdateId ?? 0;
    if (isCursorCommit) {
      if (cfg && highestUpdateId > committedCursor) {
        await db.update(arbixConfig)
          .set({ lastTelegramUpdateId: highestUpdateId })
          .where(eq(arbixConfig.id, cfg.id));
      }
      return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }

    const freshBatch = normalizeTelegramBridgeBatch(body.updates, highestUpdateId, committedCursor);
    if (!freshBatch.ok) {
      return NextResponse.json(
        { ok: false, code: "TELEGRAM_BRIDGE_BATCH_NOT_FRESH", reason: freshBatch.reason },
        { status: 409, headers: { "Cache-Control": "no-store" } },
      );
    }
    const freshUpdates = freshBatch.updates;

    const replies: Array<{
      updateId: number;
      callbackQueryId?: string;
      replyText: string;
      inlineKeyboard?: unknown;
    }> = [];

    for (const update of freshUpdates) {
      const updateId = update.updateId;
      const command = update.command;

      if (getTelegramBridgeCommandBlockReason(command)) {
        replies.push({
          updateId,
          ...(typeof update?.callbackQueryId === "string" ? { callbackQueryId: update.callbackQueryId } : {}),
          replyText: "⛔️ تغییر به LIVE از مسیر تلگرام مسدود است. حالت PAPER حفظ می‌شود.",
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
    console.error("Telegram GitHub bridge error:", safeErrorCategory(error));
    return NextResponse.json({ ok: false, error: "Telegram command processing failed" }, { status: 500 });
  }
}
