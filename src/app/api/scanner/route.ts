import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { loadArbixWorkspace } from "@/lib/workspace-data";
import {
  formatInt,
  formatSignedInt,
  formatSignedPct,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const proto = request.headers.get("x-forwarded-proto") || "https";
    const host =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      "";
    const publicUrl =
      host && !host.includes("127.0.0.1") && !host.includes("localhost")
        ? `${proto}://${host}`
        : undefined;

    const { searchParams } = new URL(request.url);
    const capParam = Number(searchParams.get("capitalIrt") ?? "0");
    const overrideCap =
      Number.isFinite(capParam) && capParam >= MIN_EXCHANGE_CAPITAL_IRT
        ? Math.round(capParam)
        : undefined;

    const data = await loadArbixWorkspace(overrideCap);

    // Telegram delivery is owned by GitHub Actions; this Render scanner
    // never polls Telegram or sends bot messages.
    
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("GET /api/scanner error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت داده‌های اسکنر Arbix Pro" },
      { status: 500 }
    );
  }
}
