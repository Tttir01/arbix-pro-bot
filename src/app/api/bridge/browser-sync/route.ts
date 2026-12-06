import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Public quote relay disabled until authenticated; unauthenticated writes could poison scanner state.
export async function POST() {
  return NextResponse.json(
    { ok: false, error: "Unauthenticated quote relay disabled" },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}
