export class PaperExecutionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaperExecutionValidationError";
  }
}

export interface PaperExecutionNumbers {
  strategyType: "triangular_wallex" | "triangular_nobitex" | "twoway";
  strategyLabel: string;
  path: string;
  coin: string;
  legs: Array<{ step: number; exchange: "wallex" | "nobitex"; pair: string; side: "BUY" | "SELL"; price: number }>;
  capitalIrt: number;
  grossProfitIrt: number;
  totalFeeIrt: number;
  slippageIrt: number;
  netProfitIrt: number;
  estimatedExecutionMs: number;
}

const MAX_SAFE_IRT = Number.MAX_SAFE_INTEGER;
const DEFAULT_CAPITAL_IRT = 100_000;
const DEFAULT_EXECUTION_MS = 305;
const MAX_EXECUTION_MS = 300_000;

function optionalFiniteNumber(value: unknown, name: string, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "number" && typeof value !== "string") {
    throw new PaperExecutionValidationError(`${name} must be a finite number`);
  }
  if (typeof value === "string" && value.trim() === "") {
    throw new PaperExecutionValidationError(`${name} must be a finite number`);
  }
  const parsed = typeof value === "string" ? Number(value.trim()) : value;
  if (!Number.isFinite(parsed) || Math.abs(parsed) > MAX_SAFE_IRT) {
    throw new PaperExecutionValidationError(`${name} must be a finite safe-range number`);
  }
  return parsed;
}

function roundedSafeIrt(value: number, name: string): number {
  const rounded = Math.round(value);
  if (!Number.isSafeInteger(rounded)) {
    throw new PaperExecutionValidationError(`${name} is outside the supported IRT range`);
  }
  return rounded;
}

const MAX_PAPER_LEGS = 6;
const PAPER_STRATEGY_TYPES = new Set(["triangular_wallex", "triangular_nobitex", "twoway"]);

function optionalText(value: unknown, name: string, fallback: string, maxLength: number): string {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") {
    throw new PaperExecutionValidationError(`${name} must be text`);
  }
  const normalized = value.trim();
  if (
    normalized.length === 0 ||
    normalized.length > maxLength ||
    [...normalized].some((character) => {
      const code = character.charCodeAt(0);
      return code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
    })
  ) {
    throw new PaperExecutionValidationError(`${name} has an invalid length or contains control characters`);
  }
  return normalized;
}

function normalizePaperLegs(value: unknown): PaperExecutionNumbers["legs"] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_PAPER_LEGS) {
    throw new PaperExecutionValidationError(`legs must be an array of at most ${MAX_PAPER_LEGS} entries`);
  }

  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new PaperExecutionValidationError(`legs[${index}] must be an object`);
    }
    const leg = entry as Record<string, unknown>;
    const step = leg.step;
    const exchange = leg.exchange;
    const pair = leg.pair;
    const side = leg.side;
    const price = leg.price;
    if (step !== index + 1) {
      throw new PaperExecutionValidationError(`legs[${index}].step must be ${index + 1}`);
    }
    if (exchange !== "wallex" && exchange !== "nobitex") {
      throw new PaperExecutionValidationError(`legs[${index}].exchange is unsupported`);
    }
    if (typeof pair !== "string" || !/^[A-Za-z0-9_-]+(?:[/][A-Za-z0-9_-]+)?$/.test(pair) || pair.length > 40) {
      throw new PaperExecutionValidationError(`legs[${index}].pair is invalid`);
    }
    if (side !== "BUY" && side !== "SELL") {
      throw new PaperExecutionValidationError(`legs[${index}].side is invalid`);
    }
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0 || price > MAX_SAFE_IRT) {
      throw new PaperExecutionValidationError(`legs[${index}].price must be a positive finite number`);
    }
    return { step: index + 1, exchange, pair, side, price };
  });
}

/** Validate client-provided PAPER estimates before they can enter history or P&L guards. */
export function normalizePaperExecutionNumbers(
  body: unknown,
  options: { minCapitalIrt: number; defaultCapitalIrt?: number },
): PaperExecutionNumbers {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new PaperExecutionValidationError("Execution request must be an object");
  }
  const input = body as Record<string, unknown>;
  const rawStrategyType = optionalText(input.strategyType, "strategyType", "triangular_wallex", 40);
  if (!PAPER_STRATEGY_TYPES.has(rawStrategyType)) {
    throw new PaperExecutionValidationError("strategyType is unsupported");
  }
  const strategyLabel = optionalText(input.strategyLabel, "strategyLabel", "مثلثی (والکس)", 120);
  const path = optionalText(input.path, "path", "IRT → LTC → USDT → IRT", 180);
  const coin = optionalText(input.coin, "coin", "LTC", 12).toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(coin)) {
    throw new PaperExecutionValidationError("coin is invalid");
  }
  const legs = normalizePaperLegs(input.legs);

  const configuredDefault = options.defaultCapitalIrt;
  const defaultCapital =
    typeof configuredDefault === "number" &&
    Number.isFinite(configuredDefault) &&
    configuredDefault > 0 &&
    configuredDefault <= MAX_SAFE_IRT
      ? configuredDefault
      : DEFAULT_CAPITAL_IRT;

  const rawCapital = optionalFiniteNumber(input.capitalIrt, "capitalIrt", defaultCapital);
  if (rawCapital <= 0) throw new PaperExecutionValidationError("capitalIrt must be positive");
  const capitalIrt = Math.max(
    Math.ceil(options.minCapitalIrt),
    roundedSafeIrt(rawCapital, "capitalIrt"),
  );
  if (!Number.isSafeInteger(capitalIrt)) {
    throw new PaperExecutionValidationError("capitalIrt is outside the supported IRT range");
  }

  const grossProfitIrt = roundedSafeIrt(
    optionalFiniteNumber(input.grossProfitIrt, "grossProfitIrt", 0),
    "grossProfitIrt",
  );
  const totalFeeIrt = roundedSafeIrt(
    optionalFiniteNumber(input.totalFeeIrt, "totalFeeIrt", 0),
    "totalFeeIrt",
  );
  const slippageIrt = roundedSafeIrt(
    optionalFiniteNumber(input.slippageIrt, "slippageIrt", 0),
    "slippageIrt",
  );
  if (totalFeeIrt < 0 || slippageIrt < 0) {
    throw new PaperExecutionValidationError("Fees and slippage cannot be negative");
  }
  const derivedNetProfitIrt = roundedSafeIrt(
    grossProfitIrt - totalFeeIrt - slippageIrt,
    "netProfitIrt",
  );
  if (input.netProfitIrt !== undefined) {
    const reportedNetProfitIrt = roundedSafeIrt(
      optionalFiniteNumber(input.netProfitIrt, "netProfitIrt", 0),
      "netProfitIrt",
    );
    if (reportedNetProfitIrt !== derivedNetProfitIrt) {
      throw new PaperExecutionValidationError(
        "netProfitIrt must equal gross profit minus fees and slippage",
      );
    }
  }
  const netProfitIrt = derivedNetProfitIrt;

  const executionMs = optionalFiniteNumber(
    input.estimatedExecutionMs,
    "estimatedExecutionMs",
    DEFAULT_EXECUTION_MS,
  );
  if (executionMs < 0 || executionMs > MAX_EXECUTION_MS) {
    throw new PaperExecutionValidationError(`estimatedExecutionMs must be between 0 and ${MAX_EXECUTION_MS}`);
  }

  return {
    strategyType: rawStrategyType as PaperExecutionNumbers["strategyType"],
    strategyLabel,
    path,
    coin,
    legs,
    capitalIrt,
    grossProfitIrt,
    totalFeeIrt,
    slippageIrt,
    netProfitIrt,
    estimatedExecutionMs: Math.round(executionMs),
  };
}
