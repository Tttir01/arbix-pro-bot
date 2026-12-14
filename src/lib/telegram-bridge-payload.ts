export const MAX_TELEGRAM_BRIDGE_UPDATES = 100;
export const MAX_TELEGRAM_BRIDGE_COMMAND_CHARS = 4_000;
export const MAX_TELEGRAM_CALLBACK_QUERY_ID_CHARS = 256;

export interface TelegramBridgeUpdate {
  updateId: number;
  command: string;
  callbackQueryId?: string;
}

export type TelegramBridgeBatchResult =
  | { ok: true; updates: TelegramBridgeUpdate[] }
  | { ok: false; reason: "invalid_batch" | "invalid_update" | "duplicate_update_id" | "out_of_order_update_id" | "stale_update_id" | "cursor_behind_batch" };

export function normalizeTelegramBridgeBatch(
  value: unknown,
  highestUpdateId: number,
  minimumExclusiveUpdateId = -1,
): TelegramBridgeBatchResult {
  if (!Array.isArray(value) || value.length > MAX_TELEGRAM_BRIDGE_UPDATES) {
    return { ok: false, reason: "invalid_batch" };
  }

  const updates: TelegramBridgeUpdate[] = [];
  const seenIds = new Set<number>();
  let maxUpdateId = 0;
  let previousUpdateId = -1;
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, reason: "invalid_update" };
    }
    const raw = item as Record<string, unknown>;
    const command = typeof raw.command === "string" ? raw.command.trim() : "";
    if (
      typeof raw.updateId !== "number" || !Number.isSafeInteger(raw.updateId) || raw.updateId < 0 ||
      !command || command.length > MAX_TELEGRAM_BRIDGE_COMMAND_CHARS ||
      (raw.callbackQueryId !== undefined && (
        typeof raw.callbackQueryId !== "string" ||
        raw.callbackQueryId.length < 1 ||
        raw.callbackQueryId.length > MAX_TELEGRAM_CALLBACK_QUERY_ID_CHARS ||
        /[\u0000-\u001f\u007f]/.test(raw.callbackQueryId)
      ))
    ) {
      return { ok: false, reason: "invalid_update" };
    }
    if (seenIds.has(raw.updateId)) return { ok: false, reason: "duplicate_update_id" };
    if (raw.updateId <= previousUpdateId) return { ok: false, reason: "out_of_order_update_id" };
    if (raw.updateId <= minimumExclusiveUpdateId) return { ok: false, reason: "stale_update_id" };
    seenIds.add(raw.updateId);
    previousUpdateId = raw.updateId;
    maxUpdateId = Math.max(maxUpdateId, raw.updateId);
    updates.push({
      updateId: raw.updateId,
      command,
      ...(typeof raw.callbackQueryId === "string" ? { callbackQueryId: raw.callbackQueryId } : {}),
    });
  }
  if (highestUpdateId < maxUpdateId) return { ok: false, reason: "cursor_behind_batch" };
  return { ok: true, updates };
}
