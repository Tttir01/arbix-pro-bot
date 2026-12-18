import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/db";
import { arbixConfig, exchangeBalances } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { readBoundedJson } from "@/lib/bounded-json";
import { normalizeExchangeBalanceBatch } from "@/lib/balance-validation";

export const dynamic = "force-dynamic";

const BRIDGE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,512}$/;

function authorized(request: NextRequest): boolean {
  const expected = process.env.ARBIX_BRIDGE_TOKEN ?? "";
  const supplied = request.headers.get("x-arbix-bridge-token") ?? "";
  if (!BRIDGE_TOKEN_PATTERN.test(expected) || !BRIDGE_TOKEN_PATTERN.test(supplied)) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(supplied, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  try {
    if (!authorized(request)) {
      return NextResponse.json(
        { ok: false, error: "Bridge authentication unavailable" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const parsedBody = await readBoundedJson(request, 256 * 1024);
    if (!parsedBody.ok) {
      const tooLarge = parsedBody.reason === "too_large";
      return NextResponse.json(
        { ok: false, code: tooLarge ? "BRIDGE_BODY_TOO_LARGE" : "INVALID_BRIDGE_BODY" },
        { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const bodyValue = parsedBody.value;
    if (!bodyValue || typeof bodyValue !== "object" || Array.isArray(bodyValue)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_BRIDGE_BODY" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const body = bodyValue as Record<string, unknown>;

    if (body.action !== "balance_sync") {
      return NextResponse.json(
        { ok: false, error: "Only read-only balance_sync is supported" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const normalizedBatch = normalizeExchangeBalanceBatch(body.balances);
    if (!normalizedBatch.ok) {
      return NextResponse.json(
        { ok: false, code: "INVALID_BALANCE_BATCH", error: "فهرست موجودی ناقص یا نامعتبر است." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    await ensureArbixSeeded();
    const updatedCount = await db.transaction(async (transaction) => {
      let count = 0;
      for (const item of normalizedBatch.balances) {
        const now = new Date();
        await transaction.insert(exchangeBalances).values({
          exchange: item.exchange,
          asset: item.asset,
          freeAmount: item.free,
          lockedAmount: item.locked,
          updatedAt: now,
        }).onConflictDoUpdate({
          target: [exchangeBalances.exchange, exchangeBalances.asset],
          set: { freeAmount: item.free, lockedAmount: item.locked, updatedAt: now },
        });
        count++;
      }

      const [cfg] = await transaction.select().from(arbixConfig).limit(1);
      if (cfg) {
        await transaction.update(arbixConfig)
          .set({ lastBridgeHeartbeatAt: new Date() })
          .where(eq(arbixConfig.id, cfg.id));
      }
      return count;
    });

    return NextResponse.json({ ok: true, mode: "READ_ONLY", updatedCount }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("POST /api/bridge error:", safeErrorCategory(error));
    return NextResponse.json({ ok: false, error: "Bridge server error" }, { status: 500 });
  }
}
