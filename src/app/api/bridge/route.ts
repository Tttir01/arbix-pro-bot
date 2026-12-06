import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/db";
import { arbixConfig, exchangeBalances } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

function authorized(request: NextRequest): boolean {
  const expected = (process.env.ARBIX_BRIDGE_TOKEN ?? "").trim();
  const supplied = (request.headers.get("x-arbix-bridge-token") ?? "").trim();
  if (!expected || !supplied) return false;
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

    await ensureArbixSeeded();
    const body = await request.json();
    if (body?.action !== "balance_sync" || !Array.isArray(body.balances)) {
      return NextResponse.json({ ok: false, error: "Only read-only balance_sync is supported" }, { status: 400 });
    }

    let updatedCount = 0;
    for (const item of body.balances.slice(0, 500)) {
      const exchange = item?.exchange === "nobitex" ? "nobitex" : item?.exchange === "wallex" ? "wallex" : null;
      const asset = String(item?.asset ?? "").toUpperCase();
      const free = Number(item?.free);
      const locked = Number(item?.locked ?? 0);
      if (!exchange || !/^[A-Z0-9]{2,15}$/.test(asset) || !Number.isFinite(free) || free < 0 || !Number.isFinite(locked) || locked < 0) continue;

      const existing = await db.select({ id: exchangeBalances.id })
        .from(exchangeBalances)
        .where(and(eq(exchangeBalances.exchange, exchange), eq(exchangeBalances.asset, asset)))
        .limit(1);

      if (existing.length) {
        await db.update(exchangeBalances)
          .set({ freeAmount: free, lockedAmount: locked, updatedAt: new Date() })
          .where(eq(exchangeBalances.id, existing[0].id));
      } else {
        await db.insert(exchangeBalances).values({
          exchange,
          asset,
          freeAmount: free,
          lockedAmount: locked,
          updatedAt: new Date(),
        });
      }
      updatedCount++;
    }

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    if (cfg) await db.update(arbixConfig).set({ lastBridgeHeartbeatAt: new Date() }).where(eq(arbixConfig.id, cfg.id));

    return NextResponse.json({ ok: true, mode: "READ_ONLY", updatedCount }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("POST /api/bridge error:", error);
    return NextResponse.json({ ok: false, error: "Bridge server error" }, { status: 500 });
  }
}
