const MAX_COIN_RULE_IRT = Number.MAX_SAFE_INTEGER;
const MAX_COIN_RULE_NETWORK_FEE_ASSET = Number.MAX_SAFE_INTEGER;

export interface NormalizedCoinRulePatch {
  coin: string;
  patch: {
    isEnabled?: boolean;
    autoBotAllowed?: boolean;
    isPinned?: boolean;
    customCapitalIrt?: number;
    minProfitOverridePct?: number;
    preferredNetwork?: string;
    networkFeeAsset?: number;
  };
}

export type CoinRulePatchResult =
  | { ok: true; value: NormalizedCoinRulePatch }
  | { ok: false; field: string };

const allowedPatchFields = new Set([
  "coin",
  "isEnabled",
  "autoBotAllowed",
  "isPinned",
  "customCapitalIrt",
  "minProfitOverridePct",
  "preferredNetwork",
  "networkFeeAsset",
]);

export function normalizeCoinRulePatch(input: Record<string, unknown>): CoinRulePatchResult {
  for (const field of Object.keys(input)) {
    if (!allowedPatchFields.has(field)) return { ok: false, field };
  }

  if (typeof input.coin !== "string" || input.coin.length > 32) {
    return { ok: false, field: "coin" };
  }
  const coin = input.coin.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(coin)) return { ok: false, field: "coin" };

  const patch: NormalizedCoinRulePatch["patch"] = {};
  for (const field of ["isEnabled", "autoBotAllowed", "isPinned"] as const) {
    if (Object.hasOwn(input, field)) {
      if (typeof input[field] !== "boolean") return { ok: false, field };
      patch[field] = input[field];
    }
  }

  if (Object.hasOwn(input, "customCapitalIrt")) {
    const value = input.customCapitalIrt;
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > MAX_COIN_RULE_IRT
    ) {
      return { ok: false, field: "customCapitalIrt" };
    }
    patch.customCapitalIrt = Math.round(value);
  }

  if (Object.hasOwn(input, "minProfitOverridePct")) {
    const value = input.minProfitOverridePct;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
      return { ok: false, field: "minProfitOverridePct" };
    }
    patch.minProfitOverridePct = value;
  }

  if (Object.hasOwn(input, "preferredNetwork")) {
    const value = input.preferredNetwork;
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.trim().length > 80 ||
      /[\u0000-\u001f\u007f\p{C}]/u.test(value.trim())
    ) {
      return { ok: false, field: "preferredNetwork" };
    }
    patch.preferredNetwork = value.trim();
  }

  if (Object.hasOwn(input, "networkFeeAsset")) {
    const value = input.networkFeeAsset;
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > MAX_COIN_RULE_NETWORK_FEE_ASSET
    ) {
      return { ok: false, field: "networkFeeAsset" };
    }
    patch.networkFeeAsset = value;
  }

  if (Object.keys(patch).length === 0) return { ok: false, field: "patch" };

  return { ok: true, value: { coin, patch } };
}
