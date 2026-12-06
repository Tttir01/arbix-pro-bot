import { NextRequest, NextResponse } from "next/server";
import { loadArbixWorkspace } from "@/lib/workspace-data";
import { MIN_EXCHANGE_CAPITAL_IRT } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const capParam = Number(searchParams.get("capitalIrt") ?? "0");
    const overrideCap =
      Number.isFinite(capParam) && capParam >= MIN_EXCHANGE_CAPITAL_IRT
        ? Math.round(capParam)
        : undefined;

    const data = await loadArbixWorkspace(overrideCap);

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("GET /api/scanner error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت داده‌های اسکنر Arbix Pro" },
      { status: 500 }
    );
  }
}
