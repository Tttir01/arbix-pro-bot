import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { loadArbixWorkspace } from "@/lib/workspace-data";
import { normalizeScannerCapitalOverride } from "@/lib/scanner-input";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const overrideCap = normalizeScannerCapitalOverride(
      searchParams.get("capitalIrt"),
    );

    const data = await loadArbixWorkspace(overrideCap);

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("GET /api/scanner error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت داده‌های اسکنر Arbix Pro" },
      { status: 500 }
    );
  }
}
