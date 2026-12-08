/**
 * Commands routed through the GitHub Telegram poller must never enable LIVE.
 * PAPER simulation commands are deliberately allowed and are guarded again by
 * processArbixBotCommand before any simulated ledger mutation.
 */
export function getTelegramBridgeCommandBlockReason(
  command: string
): "LIVE_EXECUTION_LOCKED" | null {
  const normalizedCommand = command.trim().toLowerCase().split(/\s+/)[0]?.split("@")[0];
  return normalizedCommand === "/live_confirm" ? "LIVE_EXECUTION_LOCKED" : null;
}
