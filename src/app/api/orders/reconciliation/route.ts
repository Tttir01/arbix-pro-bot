import { safeErrorCategory } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  listOrderIntentsForReconciliation,
  MAX_RECONCILIATION_BATCH_SIZE,
  type OrderIntentReconciliationCursor,
} from "@/lib/order-intent-journal";

export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 50;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function decodeCursor(rawCursor: string | null): OrderIntentReconciliationCursor | undefined | null {
  if (rawCursor === null) return undefined;
  if (rawCursor.length > 128 || !/^[A-Za-z0-9_-]+$/.test(rawCursor)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(rawCursor, "base64url").toString("utf8")) as Record<string, unknown>;
    if (!Number.isSafeInteger(parsed.id) || (parsed.id as number) < 1) return null;
    return { id: parsed.id as number };
  } catch {
    return null;
  }
}

function encodeCursor(cursor: OrderIntentReconciliationCursor): string {
  return Buffer.from(JSON.stringify({ id: cursor.id }), "utf8").toString("base64url");
}

/** Owner-authenticated, read-only journal inventory; never queries an exchange or mutates intents. */
export async function orderIntentInventoryResponse(
  database: typeof db,
  rawLimit: string | null,
  rawCursor: string | null = null,
) {
  let limit = DEFAULT_LIMIT;
  if (rawLimit !== null) {
    if (rawLimit.length > String(MAX_RECONCILIATION_BATCH_SIZE).length || !/^\d+$/.test(rawLimit)) {
      return NextResponse.json(
        { ok: false, error: `limit must be an integer from 1 to ${MAX_RECONCILIATION_BATCH_SIZE}` },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_RECONCILIATION_BATCH_SIZE) {
      return NextResponse.json(
        { ok: false, error: `limit must be an integer from 1 to ${MAX_RECONCILIATION_BATCH_SIZE}` },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
  }

  const cursor = decodeCursor(rawCursor);
  if (cursor === null) {
    return NextResponse.json(
      { ok: false, error: "cursor is invalid" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const intents = await listOrderIntentsForReconciliation(database, limit, cursor);
    const lastIntent = intents.at(-1);
    const nextCursor = intents.length === limit && lastIntent
      ? encodeCursor({ id: lastIntent.id })
      : null;
    return NextResponse.json(
      {
        ok: true,
        readOnly: true,
        snapshotConsistent: false,
        automaticResubmissionAllowed: false,
        count: intents.length,
        intents,
        nextCursor,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("GET /api/orders/reconciliation error:", safeErrorCategory(error));
    return NextResponse.json(
      {
        ok: false,
        code: "RECONCILIATION_INVENTORY_UNAVAILABLE",
        error: "ژورنال سفارش برای فهرست‌بندی read-only در دسترس نیست.",
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  return orderIntentInventoryResponse(
    db,
    searchParams.get("limit"),
    searchParams.get("cursor"),
  );
}
