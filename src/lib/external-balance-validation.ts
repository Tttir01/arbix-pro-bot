import { isSafeExchangeBalanceAmount, MAX_EXCHANGE_BALANCE_BATCH_SIZE, type ExchangeBalanceSyncItem } from "./balance-validation";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function amount(value: unknown, divisor = 1): number | null {
  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) {
    parsed = Number(value);
  } else {
    return null;
  }
  const normalized = parsed / divisor;
  return isSafeExchangeBalanceAmount(normalized) ? normalized : null;
}

function normalizeRows(rows: unknown[]): ExchangeBalanceSyncItem[] {
  if (rows.length > MAX_EXCHANGE_BALANCE_BATCH_SIZE) throw new Error("Exchange returned too many balances");
  const seen = new Set<string>();
  const result: ExchangeBalanceSyncItem[] = [];
  for (const row of rows) {
    if (!isRecord(row) || (row.exchange !== "wallex" && row.exchange !== "nobitex") || typeof row.asset !== "string") {
      throw new Error("Exchange returned an invalid balance entry");
    }
    const asset = row.asset.toUpperCase();
    const free = amount(row.free);
    const locked = row.locked === undefined ? 0 : amount(row.locked);
    if (!/^[A-Z0-9]{2,15}$/.test(asset) || free === null || locked === null) {
      throw new Error("Exchange returned an invalid balance entry");
    }
    const key = `${row.exchange}:${asset}`;
    if (seen.has(key)) throw new Error("Exchange returned duplicate balance assets");
    seen.add(key);
    result.push({ exchange: row.exchange, asset, free, locked });
  }
  return result;
}

export function parseWallexBalanceMap(value: unknown): ExchangeBalanceSyncItem[] {
  if (!isRecord(value) || Object.keys(value).length > MAX_EXCHANGE_BALANCE_BATCH_SIZE) {
    throw new Error("Wallex returned an invalid balance map");
  }
  const rows = Object.entries(value).map(([symbol, raw]) => {
    if (!isRecord(raw) || raw.value === undefined) throw new Error("Wallex returned an invalid balance entry");
    return {
      exchange: "wallex",
      asset: symbol.toUpperCase() === "TMN" ? "IRT" : symbol.toUpperCase(),
      free: raw.value,
      locked: raw.locked === undefined ? 0 : raw.locked,
    };
  });
  return normalizeRows(rows);
}

export function parseNobitexWallets(value: unknown): ExchangeBalanceSyncItem[] {
  if (!Array.isArray(value) || value.length > MAX_EXCHANGE_BALANCE_BATCH_SIZE) {
    throw new Error("Nobitex returned an invalid wallet list");
  }
  const rows = value.map((wallet) => {
    if (!isRecord(wallet) || typeof wallet.currency !== "string" || wallet.activeBalance === undefined) {
      throw new Error("Nobitex returned an invalid wallet entry");
    }
    const currency = wallet.currency.toUpperCase();
    const divisor = currency === "RLS" ? 10 : 1;
    const free = amount(wallet.activeBalance, divisor);
    const locked = wallet.blockedBalance === undefined ? 0 : amount(wallet.blockedBalance, divisor);
    if (free === null || locked === null) throw new Error("Nobitex returned an invalid wallet entry");
    return {
      exchange: "nobitex",
      asset: currency === "RLS" ? "IRT" : currency,
      free,
      locked,
    };
  });
  return normalizeRows(rows);
}
