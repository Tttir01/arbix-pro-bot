import { MIN_EXCHANGE_CAPITAL_IRT } from "./format";
import { MAX_SAFE_CONFIG_IRT } from "./config-validation";

export function normalizeScannerCapitalOverride(value: string | null): number | undefined {
  if (value === null || value.length > 32 || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (
    !Number.isFinite(parsed) ||
    parsed < MIN_EXCHANGE_CAPITAL_IRT ||
    parsed > MAX_SAFE_CONFIG_IRT
  ) {
    return undefined;
  }
  const rounded = Math.round(parsed);
  return Number.isSafeInteger(rounded) ? rounded : undefined;
}
