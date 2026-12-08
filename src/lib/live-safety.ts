export type ConfigPatchLockReason =
  | "LIVE_EXECUTION_LOCKED"
  | "EXCHANGE_CREDENTIALS_DISABLED";

/**
 * Reject security-sensitive configuration requests without touching storage.
 * This gate is independent of the persisted mode and runs before DB setup/read.
 */
export function getConfigPatchLockReason(
  body: unknown
): ConfigPatchLockReason | null {
  if (typeof body !== "object" || body === null) return null;
  const patch = body as Record<string, unknown>;

  if (patch.tradingMode === "LIVE") return "LIVE_EXECUTION_LOCKED";

  const hasWallexKey =
    typeof patch.wallexApiKey === "string" && patch.wallexApiKey.trim().length > 0;
  const hasNobitexToken =
    typeof patch.nobitexApiToken === "string" &&
    patch.nobitexApiToken.trim().length > 0;
  if (hasWallexKey || hasNobitexToken) {
    return "EXCHANGE_CREDENTIALS_DISABLED";
  }

  return null;
}
