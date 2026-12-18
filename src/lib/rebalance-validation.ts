const MAX_REBALANCE_AMOUNT = Number.MAX_SAFE_INTEGER;
const MAX_ESTIMATED_TRANSFER_MINUTES = 525_600;

export interface RebalanceSimulationInput {
  fromExchange: "wallex" | "nobitex";
  asset: string;
  amount: number;
  network: string;
  networkFeeAsset: number;
  networkFeeIrt: number;
  estimatedMinutes: number;
  instantSettle: boolean;
}

export type RebalanceInputResult =
  | { ok: true; value: RebalanceSimulationInput }
  | { ok: false; field: string };

function safeNonNegativeAmount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_REBALANCE_AMOUNT
  );
}

export function normalizeRebalanceSimulationInput(
  input: Record<string, unknown>,
): RebalanceInputResult {
  if (input.fromExchange !== "wallex" && input.fromExchange !== "nobitex") {
    return { ok: false, field: "fromExchange" };
  }
  if (typeof input.asset !== "string" || input.asset.length > 32) {
    return { ok: false, field: "asset" };
  }
  const asset = input.asset.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(asset)) return { ok: false, field: "asset" };

  if (!safeNonNegativeAmount(input.amount) || input.amount <= 0) {
    return { ok: false, field: "amount" };
  }
  const network = typeof input.network === "string" ? input.network.trim() : "TRC20";
  if (
    !network ||
    network.length > 80 ||
    /[\u0000-\u001f\u007f\p{C}]/u.test(network)
  ) {
    return { ok: false, field: "network" };
  }

  const networkFeeAsset = input.networkFeeAsset === undefined ? 0 : input.networkFeeAsset;
  if (!safeNonNegativeAmount(networkFeeAsset)) {
    return { ok: false, field: "networkFeeAsset" };
  }
  const networkFeeIrt = input.networkFeeIrt === undefined ? 0 : input.networkFeeIrt;
  if (!safeNonNegativeAmount(networkFeeIrt)) {
    return { ok: false, field: "networkFeeIrt" };
  }
  const estimatedMinutes = input.estimatedMinutes === undefined ? 2 : input.estimatedMinutes;
  if (
    typeof estimatedMinutes !== "number" ||
    !Number.isSafeInteger(estimatedMinutes) ||
    estimatedMinutes < 1 ||
    estimatedMinutes > MAX_ESTIMATED_TRANSFER_MINUTES
  ) {
    return { ok: false, field: "estimatedMinutes" };
  }
  if (input.instantSettle !== undefined && typeof input.instantSettle !== "boolean") {
    return { ok: false, field: "instantSettle" };
  }

  return {
    ok: true,
    value: {
      fromExchange: input.fromExchange,
      asset,
      amount: input.amount,
      network,
      networkFeeAsset,
      networkFeeIrt: Math.round(networkFeeIrt),
      estimatedMinutes,
      instantSettle: input.instantSettle !== false,
    },
  };
}

export function parseRebalanceTransferId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : null;
}
