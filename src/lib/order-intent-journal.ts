import { createHash } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "@/db/schema";
import { liveOrderEvents, liveOrderQueue } from "@/db/schema";
import type { LiveLegInput } from "./exchange-clients";

type JournalDatabase = NodePgDatabase<typeof schema>;

export type OrderIntentStatus =
  | "PREPARED"
  | "SUBMITTING"
  | "SUBMITTED"
  | "PARTIALLY_FILLED"
  | "FILLED"
  | "CANCEL_REQUESTED"
  | "CANCELLED"
  | "FAILED"
  | "UNKNOWN";

export interface OrderIntentDraft {
  clientRequestId: string;
  strategyType: string;
  strategyLabel: string;
  path: string;
  coin: string;
  capitalIrt: number;
  expectedNetProfitIrt: number;
  legs: LiveLegInput[];
}

export interface OrderEventDetails {
  exchange?: "wallex" | "nobitex";
  clientOrderId?: string;
  exchangeOrderId?: string;
  errorCode?: string;
  filledAmount?: number;
  remainingAmount?: number;
}

const transitions: Record<OrderIntentStatus, readonly OrderIntentStatus[]> = {
  PREPARED: ["SUBMITTING", "CANCELLED", "FAILED"],
  SUBMITTING: ["SUBMITTED", "PARTIALLY_FILLED", "FILLED", "FAILED", "UNKNOWN"],
  SUBMITTED: ["PARTIALLY_FILLED", "FILLED", "CANCEL_REQUESTED", "FAILED", "UNKNOWN"],
  PARTIALLY_FILLED: ["PARTIALLY_FILLED", "FILLED", "CANCEL_REQUESTED", "UNKNOWN"],
  CANCEL_REQUESTED: ["CANCELLED", "PARTIALLY_FILLED", "FILLED", "UNKNOWN"],
  UNKNOWN: ["SUBMITTED", "PARTIALLY_FILLED", "FILLED", "CANCELLED", "FAILED"],
  FILLED: [],
  CANCELLED: [],
  FAILED: [],
};

const terminalStatuses = new Set<OrderIntentStatus>(["FILLED", "CANCELLED", "FAILED"]);
const reconciliationStatuses = [
  "SUBMITTING",
  "SUBMITTED",
  "PARTIALLY_FILLED",
  "CANCEL_REQUESTED",
  "UNKNOWN",
] as const satisfies readonly OrderIntentStatus[];
export const MAX_RECONCILIATION_BATCH_SIZE = 200;
export const MAX_RECONCILIATION_JSON_CHARS = 4_096;
const MAX_RECONCILIATION_REQUEST_ID_CHARS = 128;
const MAX_RECONCILIATION_STATUS_CHARS = 64;

export interface OrderIntentReconciliationCursor {
  id: number;
}
const safeDetailKeys = new Set([
  "exchange",
  "clientOrderId",
  "exchangeOrderId",
  "errorCode",
  "filledAmount",
  "remainingAmount",
]);

export class OrderIdempotencyConflictError extends Error {
  readonly code = "ORDER_IDEMPOTENCY_CONFLICT";

  constructor() {
    super("This clientRequestId was already used for a different order intent");
    this.name = "OrderIdempotencyConflictError";
  }
}

export class OrderIntentTransitionError extends Error {
  readonly code = "ORDER_INTENT_INVALID_TRANSITION";

  constructor(from: string, to: string) {
    super(`Order intent cannot transition from ${from} to ${to}`);
    this.name = "OrderIntentTransitionError";
  }
}

export class OrderEventIdempotencyConflictError extends Error {
  readonly code = "ORDER_EVENT_IDEMPOTENCY_CONFLICT";

  constructor() {
    super("This event idempotency key was already used for a different event");
    this.name = "OrderEventIdempotencyConflictError";
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, canonicalize(child)]),
    );
  }
  return value;
}

function boundedText(value: string, name: string, maxLength: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`${name} is missing or exceeds its allowed length`);
  }
  return normalized;
}

function normalizeDraft(draft: OrderIntentDraft): OrderIntentDraft {
  const clientRequestId = boundedText(draft.clientRequestId, "clientRequestId", 128);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(clientRequestId)) {
    throw new Error("clientRequestId must use 8-128 safe identifier characters");
  }
  if (
    !Number.isFinite(draft.capitalIrt) ||
    draft.capitalIrt <= 0 ||
    draft.capitalIrt > Number.MAX_SAFE_INTEGER
  ) {
    throw new Error("capitalIrt must be a positive finite safe-range number");
  }
  if (
    !Number.isFinite(draft.expectedNetProfitIrt) ||
    Math.abs(draft.expectedNetProfitIrt) > Number.MAX_SAFE_INTEGER
  ) {
    throw new Error("expectedNetProfitIrt must be a finite safe-range number");
  }
  if (!Array.isArray(draft.legs) || draft.legs.length < 1 || draft.legs.length > 12) {
    throw new Error("Order intent must contain between 1 and 12 legs");
  }

  const seenSteps = new Set<number>();
  const legs = draft.legs.map((leg) => {
    if (!Number.isSafeInteger(leg.step) || leg.step < 1 || leg.step > 12 || seenSteps.has(leg.step)) {
      throw new Error("Order leg steps must be unique integers from 1 to 12");
    }
    seenSteps.add(leg.step);
    if (leg.exchange !== "wallex" && leg.exchange !== "nobitex") {
      throw new Error("Unsupported exchange in order leg");
    }
    if (leg.side !== "BUY" && leg.side !== "SELL") {
      throw new Error("Unsupported order side");
    }
    if (!/^[A-Za-z0-9._/-]{2,40}$/.test(leg.pair)) {
      throw new Error("Invalid market pair in order leg");
    }
    if (!Number.isFinite(leg.price) || leg.price <= 0 || leg.price > Number.MAX_SAFE_INTEGER) {
      throw new Error("Order leg price must be positive, finite, and within the safe numeric range");
    }
    return {
      step: leg.step,
      exchange: leg.exchange,
      pair: leg.pair.toUpperCase(),
      side: leg.side,
      price: leg.price,
    };
  });

  return {
    clientRequestId,
    strategyType: boundedText(draft.strategyType, "strategyType", 80),
    strategyLabel: boundedText(draft.strategyLabel, "strategyLabel", 160),
    path: boundedText(draft.path, "path", 500),
    coin: boundedText(draft.coin, "coin", 20).toUpperCase(),
    capitalIrt: draft.capitalIrt,
    expectedNetProfitIrt: draft.expectedNetProfitIrt,
    legs,
  };
}

function hashDraft(draft: OrderIntentDraft): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(draft)))
    .digest("hex");
}

function creationEventKey(clientRequestId: string): string {
  const digest = createHash("sha256").update(clientRequestId).digest("hex");
  return `intent-created:${digest}`;
}

function sanitizeEventDetails(details: OrderEventDetails = {}): string {
  const safe: OrderEventDetails = {};
  for (const [key, value] of Object.entries(details)) {
    if (!safeDetailKeys.has(key)) continue;
    if (key === "exchange") {
      if (value === "wallex" || value === "nobitex") safe.exchange = value;
    } else if (key === "clientOrderId" || key === "exchangeOrderId") {
      if (typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value)) {
        safe[key] = value;
      }
    } else if (key === "errorCode") {
      if (typeof value === "string" && /^[A-Z0-9_:-]{1,80}$/.test(value)) {
        safe.errorCode = value;
      }
    } else if (key === "filledAmount" || key === "remainingAmount") {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        safe[key] = value;
      }
    }
  }
  return JSON.stringify(canonicalize(safe));
}

export async function createOrderIntent(
  database: JournalDatabase,
  untrustedDraft: OrderIntentDraft,
) {
  const draft = normalizeDraft(untrustedDraft);
  const requestHash = hashDraft(draft);

  return database.transaction(async (tx) => {
    const [created] = await tx
      .insert(liveOrderQueue)
      .values({
        strategyType: draft.strategyType,
        strategyLabel: draft.strategyLabel,
        path: draft.path,
        coin: draft.coin,
        capitalIrt: draft.capitalIrt,
        expectedNetProfitIrt: draft.expectedNetProfitIrt,
        legsJson: JSON.stringify(draft.legs),
        status: "PREPARED",
        clientRequestId: draft.clientRequestId,
        requestHash,
        updatedAt: new Date(),
      })
      .onConflictDoNothing({ target: liveOrderQueue.clientRequestId })
      .returning();

    if (created) {
      await tx.insert(liveOrderEvents).values({
        queueId: created.id,
        eventType: "INTENT_CREATED",
        fromStatus: null,
        toStatus: "PREPARED",
        eventIdempotencyKey: creationEventKey(draft.clientRequestId),
        detailsJson: "{}",
      });
      return { created: true, intent: created };
    }

    const [existing] = await tx
      .select()
      .from(liveOrderQueue)
      .where(eq(liveOrderQueue.clientRequestId, draft.clientRequestId))
      .for("update")
      .limit(1);
    if (!existing) throw new Error("Idempotent order intent could not be recovered");
    if (existing.requestHash !== requestHash) throw new OrderIdempotencyConflictError();
    return { created: false, intent: existing };
  });
}

export const MAX_ORDER_INTENT_AUDIT_EVENTS = 1_000;
const MAX_AUDIT_LEGS_JSON_CHARS = 8_192;

export type OrderIntentJournalAuditIssue =
  | "EVENT_HISTORY_TOO_LARGE"
  | "MISSING_EVENT_HISTORY"
  | "MISSING_EVENT_IDEMPOTENCY_KEY"
  | "INVALID_EVENT_IDEMPOTENCY_KEY"
  | "DUPLICATE_EVENT_IDEMPOTENCY_KEY"
  | "MISSING_REQUEST_FINGERPRINT"
  | "REQUEST_FINGERPRINT_MISMATCH"
  | "INVALID_CREATION_EVENT_KEY"
  | "BROKEN_EVENT_CHAIN"
  | "CURRENT_STATUS_DIVERGENCE";

/** Read-only structural check; this does not query or reconcile exchange state. */
export async function auditOrderIntentJournal(
  database: JournalDatabase,
  orderIntentId: number,
): Promise<{ valid: true; eventCount: number } | { valid: false; issue: OrderIntentJournalAuditIssue; eventCount: number }> {
  if (!Number.isSafeInteger(orderIntentId) || orderIntentId <= 0) {
    throw new Error("orderIntentId must be a positive safe integer");
  }

  const [intent] = await database
    .select({
      id: liveOrderQueue.id,
      clientRequestId: sql<string | null>`left(${liveOrderQueue.clientRequestId}, ${MAX_RECONCILIATION_REQUEST_ID_CHARS + 1})`,
      requestHash: sql<string | null>`left(${liveOrderQueue.requestHash}, 65)`,
      strategyType: sql<string>`left(${liveOrderQueue.strategyType}, 81)`,
      strategyLabel: sql<string>`left(${liveOrderQueue.strategyLabel}, 161)`,
      path: sql<string>`left(${liveOrderQueue.path}, 501)`,
      coin: sql<string>`left(${liveOrderQueue.coin}, 21)`,
      capitalIrt: liveOrderQueue.capitalIrt,
      expectedNetProfitIrt: liveOrderQueue.expectedNetProfitIrt,
      legsJson: sql<string>`left(${liveOrderQueue.legsJson}, ${MAX_AUDIT_LEGS_JSON_CHARS + 1})`,
      status: liveOrderQueue.status,
    })
    .from(liveOrderQueue)
    .where(eq(liveOrderQueue.id, orderIntentId))
    .limit(1);
  if (!intent) throw new Error("Order intent not found");

  const events = await database
    .select({
      eventType: sql<string>`left(${liveOrderEvents.eventType}, 81)`,
      eventIdempotencyKey: sql<string | null>`left(${liveOrderEvents.eventIdempotencyKey}, 129)`,
      fromStatus: sql<string | null>`left(${liveOrderEvents.fromStatus}, ${MAX_RECONCILIATION_STATUS_CHARS + 1})`,
      toStatus: sql<string>`left(${liveOrderEvents.toStatus}, ${MAX_RECONCILIATION_STATUS_CHARS + 1})`,
    })
    .from(liveOrderEvents)
    .where(eq(liveOrderEvents.queueId, orderIntentId))
    .orderBy(asc(liveOrderEvents.id))
    .limit(MAX_ORDER_INTENT_AUDIT_EVENTS + 1);

  if (events.length > MAX_ORDER_INTENT_AUDIT_EVENTS) {
    return { valid: false, issue: "EVENT_HISTORY_TOO_LARGE", eventCount: events.length };
  }
  if (events.length === 0) {
    return { valid: false, issue: "MISSING_EVENT_HISTORY", eventCount: 0 };
  }
  if (events.some((event) => !event.eventIdempotencyKey)) {
    return { valid: false, issue: "MISSING_EVENT_IDEMPOTENCY_KEY", eventCount: events.length };
  }
  const seenEventKeys = new Set<string>();
  for (const event of events) {
    const key = event.eventIdempotencyKey!;
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
      return { valid: false, issue: "INVALID_EVENT_IDEMPOTENCY_KEY", eventCount: events.length };
    }
    if (seenEventKeys.has(key)) {
      return { valid: false, issue: "DUPLICATE_EVENT_IDEMPOTENCY_KEY", eventCount: events.length };
    }
    seenEventKeys.add(key);
  }
  if (
    !intent.clientRequestId ||
    !intent.requestHash ||
    !/^[a-f0-9]{64}$/.test(intent.requestHash)
  ) {
    return { valid: false, issue: "MISSING_REQUEST_FINGERPRINT", eventCount: events.length };
  }

  let persistedDraft: OrderIntentDraft;
  try {
    persistedDraft = normalizeDraft({
      clientRequestId: intent.clientRequestId,
      strategyType: intent.strategyType,
      strategyLabel: intent.strategyLabel,
      path: intent.path,
      coin: intent.coin,
      capitalIrt: intent.capitalIrt,
      expectedNetProfitIrt: intent.expectedNetProfitIrt,
      legs: JSON.parse(intent.legsJson) as LiveLegInput[],
    });
  } catch {
    return { valid: false, issue: "REQUEST_FINGERPRINT_MISMATCH", eventCount: events.length };
  }
  if (hashDraft(persistedDraft) !== intent.requestHash) {
    return { valid: false, issue: "REQUEST_FINGERPRINT_MISMATCH", eventCount: events.length };
  }

  if (events[0].eventIdempotencyKey !== creationEventKey(intent.clientRequestId)) {
    return { valid: false, issue: "INVALID_CREATION_EVENT_KEY", eventCount: events.length };
  }

  if (
    events[0].eventType !== "INTENT_CREATED" ||
    events[0].fromStatus !== null ||
    events[0].toStatus !== "PREPARED"
  ) {
    return { valid: false, issue: "BROKEN_EVENT_CHAIN", eventCount: events.length };
  }

  let previousStatus = "PREPARED" as OrderIntentStatus;
  for (const event of events.slice(1)) {
    const nextStatus = event.toStatus as OrderIntentStatus;
    if (
      event.fromStatus !== previousStatus ||
      !transitions[previousStatus]?.includes(nextStatus)
    ) {
      return { valid: false, issue: "BROKEN_EVENT_CHAIN", eventCount: events.length };
    }
    previousStatus = nextStatus;
  }

  if (previousStatus !== intent.status) {
    return { valid: false, issue: "CURRENT_STATUS_DIVERGENCE", eventCount: events.length };
  }
  return { valid: true, eventCount: events.length };
}

/**
 * Read-only recovery inventory. It never submits, retries, or changes an order.
 */
export async function listOrderIntentsForReconciliation(
  database: JournalDatabase,
  limit = 50,
  cursor?: OrderIntentReconciliationCursor,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RECONCILIATION_BATCH_SIZE) {
    throw new Error(`limit must be an integer between 1 and ${MAX_RECONCILIATION_BATCH_SIZE}`);
  }
  if (cursor && (!Number.isSafeInteger(cursor.id) || cursor.id < 1)) {
    throw new Error("cursor must contain a positive safe id");
  }

  const statuses = inArray(liveOrderQueue.status, [...reconciliationStatuses]);
  const afterCursor = cursor ? gt(liveOrderQueue.id, cursor.id) : undefined;
  const unresolvedIntents = await database
    .select({
      id: liveOrderQueue.id,
      clientRequestId: sql<string | null>`left(${liveOrderQueue.clientRequestId}, ${MAX_RECONCILIATION_REQUEST_ID_CHARS + 1})`,
      status: sql<string>`left(${liveOrderQueue.status}, ${MAX_RECONCILIATION_STATUS_CHARS + 1})`,
      legsJson: sql<string>`left(${liveOrderQueue.legsJson}, ${MAX_RECONCILIATION_JSON_CHARS + 1})`,
      exchangeOrderIdsJson: sql<string | null>`left(${liveOrderQueue.exchangeOrderIdsJson}, ${MAX_RECONCILIATION_JSON_CHARS + 1})`,
      updatedAt: liveOrderQueue.updatedAt,
    })
    .from(liveOrderQueue)
    .where(afterCursor ? and(statuses, afterCursor) : statuses)
    .orderBy(asc(liveOrderQueue.id))
    .limit(limit);

  return unresolvedIntents.map((intent) => {
    const oversizedRequestId = intent.clientRequestId !== null && intent.clientRequestId.length > MAX_RECONCILIATION_REQUEST_ID_CHARS;
    const oversizedStatus = intent.status.length > MAX_RECONCILIATION_STATUS_CHARS;
    const oversizedLegs = intent.legsJson.length > MAX_RECONCILIATION_JSON_CHARS;
    const oversizedOrderIds = (intent.exchangeOrderIdsJson?.length ?? 0) > MAX_RECONCILIATION_JSON_CHARS;
    return {
      ...intent,
      clientRequestId: oversizedRequestId ? null : intent.clientRequestId,
      status: oversizedStatus ? "OVERSIZED_STATUS" : intent.status,
      legsJson: oversizedLegs ? "null" : intent.legsJson,
      exchangeOrderIdsJson: oversizedOrderIds ? "null" : intent.exchangeOrderIdsJson,
      journalDataTruncated: oversizedRequestId || oversizedStatus || oversizedLegs || oversizedOrderIds,
      automaticResubmissionAllowed: false as const,
    };
  });
}

export async function appendOrderIntentEvent(
  database: JournalDatabase,
  input: {
    orderIntentId: number;
    eventIdempotencyKey: string;
    eventType: string;
    nextStatus: OrderIntentStatus;
    details?: OrderEventDetails;
  },
) {
  const eventIdempotencyKey = boundedText(input.eventIdempotencyKey, "eventIdempotencyKey", 128);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(eventIdempotencyKey)) {
    throw new Error("eventIdempotencyKey must use 8-128 safe identifier characters");
  }
  const eventType = boundedText(input.eventType, "eventType", 80);
  if (!/^[A-Z][A-Z0-9_:-]*$/.test(eventType)) {
    throw new Error("eventType must be a safe uppercase event identifier");
  }
  if (!Number.isSafeInteger(input.orderIntentId) || input.orderIntentId <= 0) {
    throw new Error("orderIntentId must be a positive safe integer");
  }
  const detailsJson = sanitizeEventDetails(input.details);

  return database.transaction(async (tx) => {
    const [current] = await tx
      .select({ id: liveOrderQueue.id, status: liveOrderQueue.status })
      .from(liveOrderQueue)
      .where(eq(liveOrderQueue.id, input.orderIntentId))
      .for("update")
      .limit(1);
    if (!current) throw new Error("Order intent not found");

    const [existingEvent] = await tx
      .select()
      .from(liveOrderEvents)
      .where(and(
        eq(liveOrderEvents.queueId, input.orderIntentId),
        eq(liveOrderEvents.eventIdempotencyKey, eventIdempotencyKey),
      ))
      .limit(1);
    if (existingEvent) {
      const isSameEvent =
        existingEvent.queueId === input.orderIntentId &&
        existingEvent.eventType === eventType &&
        existingEvent.toStatus === input.nextStatus &&
        existingEvent.detailsJson === detailsJson;
      if (!isSameEvent) throw new OrderEventIdempotencyConflictError();
      return { duplicate: true, intent: current, event: existingEvent };
    }

    const currentStatus = current.status as OrderIntentStatus;
    if (!transitions[currentStatus]?.includes(input.nextStatus)) {
      throw new OrderIntentTransitionError(current.status, input.nextStatus);
    }

    const now = new Date();
    const [updated] = await tx
      .update(liveOrderQueue)
      .set({
        status: input.nextStatus,
        updatedAt: now,
        completedAt: terminalStatuses.has(input.nextStatus) ? now : null,
      })
      .where(eq(liveOrderQueue.id, input.orderIntentId))
      .returning();

    const [event] = await tx.insert(liveOrderEvents).values({
      queueId: input.orderIntentId,
      eventType,
      fromStatus: current.status,
      toStatus: input.nextStatus,
      eventIdempotencyKey,
      detailsJson,
      createdAt: now,
    }).returning();

    return { duplicate: false, intent: updated, event };
  });
}
