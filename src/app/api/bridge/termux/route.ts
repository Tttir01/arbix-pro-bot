import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Legacy installer disabled: it depended on a public token/credential exchange
// and could execute live orders. A separately authenticated read-only client
// must replace it before this endpoint is reopened.
export async function GET() {
  return NextResponse.json(
    { ok: false, error: "Legacy bridge installer disabled for security review" },
    { status: 410 }
  );
}
