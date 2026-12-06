import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixCoinRules } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();
    const coin = String(body.coin || "").toUpperCase();

    if (!coin) {
      return NextResponse.json(
        { ok: false, error: "نماد رمزارز نامعتبر است" },
        { status: 400 }
      );
    }

    const patch: Partial<typeof arbixCoinRules.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof body.isEnabled === "boolean") {
      patch.isEnabled = body.isEnabled;
    }
    if (typeof body.autoBotAllowed === "boolean") {
      patch.autoBotAllowed = body.autoBotAllowed;
    }
    if (typeof body.isPinned === "boolean") {
      patch.isPinned = body.isPinned;
    }
    if (typeof body.customCapitalIrt === "number" && body.customCapitalIrt >= 0) {
      patch.customCapitalIrt = Math.round(body.customCapitalIrt);
    }
    if (
      typeof body.minProfitOverridePct === "number" &&
      body.minProfitOverridePct >= 0
    ) {
      patch.minProfitOverridePct = body.minProfitOverridePct;
    }
    if (typeof body.preferredNetwork === "string" && body.preferredNetwork.trim()) {
      patch.preferredNetwork = body.preferredNetwork.trim();
    }
    if (typeof body.networkFeeAsset === "number" && body.networkFeeAsset >= 0) {
      patch.networkFeeAsset = body.networkFeeAsset;
    }

    const [updated] = await db
      .update(arbixCoinRules)
      .set(patch)
      .where(eq(arbixCoinRules.coin, coin))
      .returning();

    return NextResponse.json({ ok: true, rule: updated });
  } catch (error) {
    console.error("PATCH /api/coin-rules error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در به‌روزرسانی قانون رمزارز" },
      { status: 500 }
    );
  }
}
