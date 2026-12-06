import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

/**
 * Zero-Install Browser Iran Relay:
 * When the user opens the dashboard from an Iranian IP in Chrome/Safari/Firefox,
 * their browser can fetch public Wallex & Nobitex orderbooks directly and sync them
 * into the dashboard without installing any CLI script or buying a server!
 */
export async function POST(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();

    if (!body.quotes || typeof body.quotes !== "object") {
      return NextResponse.json(
        { ok: false, error: "Invalid quotes payload" },
        { status: 400 }
      );
    }

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    if (!cfg) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }

    await db
      .update(arbixConfig)
      .set({
        bridgeLiveQuotesJson: JSON.stringify(body.quotes),
        lastBridgeHeartbeatAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(arbixConfig.id, cfg.id));

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/bridge/browser-sync error:", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
