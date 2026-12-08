import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// No exchange connectivity is permitted while the LIVE readiness gates are open.
export async function POST() {
  return NextResponse.json(
    { ok: false, error: "Exchange connectivity is disabled while LIVE execution is locked" },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}
