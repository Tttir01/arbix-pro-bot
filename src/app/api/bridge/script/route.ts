import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// The former public script embedded a bridge token and could retrieve exchange credentials
// and execute live orders. Keep this endpoint closed until a separately authenticated,
// read-only bridge client is deployed.
export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Bridge installer disabled for security review" },
    { status: 410 }
  );
}
