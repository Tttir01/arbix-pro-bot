import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Exchange balances are read-only snapshots populated exclusively by the
 * authenticated read-only wallet bridge. PAPER controls must never overwrite
 * those real exchange balances.
 */
export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: "موجودی صرافی‌ها فقط از مسیر همگام‌سازی read-only به‌روزرسانی می‌شود.",
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
