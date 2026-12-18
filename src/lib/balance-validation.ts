export const MAX_SAFE_EXCHANGE_BALANCE = Number.MAX_SAFE_INTEGER;
export const MAX_EXCHANGE_BALANCE_BATCH_SIZE = 500;

export interface ExchangeBalanceSyncItem {
  exchange: "wallex" | "nobitex";
  asset: string;
  free: number;
  locked: number;
}

export function isSafeExchangeBalanceAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_SAFE_EXCHANGE_BALANCE
  );
}

export type ExchangeBalanceBatchResult =
  | { ok: true; balances: ExchangeBalanceSyncItem[] }
  | { ok: false; reason: "invalid_batch" | "invalid_item" | "duplicate_asset" };

export function normalizeExchangeBalanceBatch(value: unknown): ExchangeBalanceBatchResult {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MAX_EXCHANGE_BALANCE_BATCH_SIZE
  ) {
    return { ok: false, reason: "invalid_batch" };
  }

  const balances: ExchangeBalanceSyncItem[] = [];
  const seenAssets = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, reason: "invalid_item" };
    }
    const raw = item as Record<string, unknown>;
    if (raw.exchange !== "wallex" && raw.exchange !== "nobitex") {
      return { ok: false, reason: "invalid_item" };
    }
    if (typeof raw.asset !== "string" || raw.asset.length > 32) {
      return { ok: false, reason: "invalid_item" };
    }
    const asset = raw.asset.trim().toUpperCase();
    const locked = raw.locked === undefined ? 0 : raw.locked;
    if (
      !/^[A-Z0-9]{2,15}$/.test(asset) ||
      !isSafeExchangeBalanceAmount(raw.free) ||
      !isSafeExchangeBalanceAmount(locked)
    ) {
      return { ok: false, reason: "invalid_item" };
    }
    const dedupeKey = `${raw.exchange}:${asset}`;
    if (seenAssets.has(dedupeKey)) return { ok: false, reason: "duplicate_asset" };
    seenAssets.add(dedupeKey);
    balances.push({ exchange: raw.exchange, asset, free: raw.free, locked });
  }
  return { ok: true, balances };
}
