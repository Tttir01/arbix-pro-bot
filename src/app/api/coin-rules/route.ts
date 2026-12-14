import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixCoinRules } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { readBoundedJson } from "@/lib/bounded-json";
import { normalizeCoinRulePatch } from "@/lib/coin-rule-validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  const parsedBody = await readBoundedJson(request, 16 * 1024);
  if (!parsedBody.ok) {
    const tooLarge = parsedBody.reason === "too_large";
    return NextResponse.json(
      { ok: false, code: tooLarge ? "COIN_RULE_BODY_TOO_LARGE" : "INVALID_COIN_RULE_BODY" },
      { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!parsedBody.value || typeof parsedBody.value !== "object" || Array.isArray(parsedBody.value)) {
    return NextResponse.json(
      { ok: false, code: "INVALID_COIN_RULE_BODY" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const normalized = normalizeCoinRulePatch(parsedBody.value as Record<string, unknown>);
  if (!normalized.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_COIN_RULE_INPUT",
        error: `مقدار فیلد ${normalized.field} معتبر نیست.`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await ensureArbixSeeded();
    const patch: Partial<typeof arbixCoinRules.$inferInsert> = {
      ...normalized.value.patch,
      updatedAt: new Date(),
    };

    const [updated] = await db
      .update(arbixCoinRules)
      .set(patch)
      .where(eq(arbixCoinRules.coin, normalized.value.coin))
      .returning();

    if (!updated) {
      return NextResponse.json(
        { ok: false, code: "COIN_RULE_NOT_FOUND", error: "قانون رمزارز یافت نشد." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json({ ok: true, rule: updated }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("PATCH /api/coin-rules error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در به‌روزرسانی قانون رمزارز" },
      { status: 500 }
    );
  }
}
