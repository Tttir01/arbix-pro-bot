import { safeErrorCategory } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { auditOrderIntentJournal } from "@/lib/order-intent-journal";

export const dynamic = "force-dynamic";
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/** Structural journal audit only. It does not verify exchange state or mutate the journal. */
export async function orderIntentAuditResponse(database: typeof db, rawId: string) {
  if (rawId.length > 16 || !/^[1-9]\d*$/.test(rawId)) {
    return NextResponse.json(
      { ok: false, error: "order intent id must be a positive safe integer" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) {
    return NextResponse.json(
      { ok: false, error: "order intent id must be a positive safe integer" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const audit = await auditOrderIntentJournal(database, id);
    return NextResponse.json(
      { ok: true, readOnly: true, exchangeReconciled: false, orderIntentId: id, audit },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof Error && error.message === "Order intent not found") {
      return NextResponse.json(
        { ok: false, code: "ORDER_INTENT_NOT_FOUND", error: "سفارش ژورنال پیدا نشد." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    console.error("GET /api/orders/reconciliation/[id] error:", safeErrorCategory(error));
    return NextResponse.json(
      {
        ok: false,
        code: "JOURNAL_AUDIT_UNAVAILABLE",
        error: "ممیزی ساختاری ژورنال در دسترس نیست.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return orderIntentAuditResponse(db, id);
}
