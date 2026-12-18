export const MAX_SAFE_CONFIG_IRT = Number.MAX_SAFE_INTEGER;
export const MAX_CONFIG_COOLDOWN_SECONDS = 2_147_483_647;

const CONFIG_SECRET_FIELD_LIMITS: ReadonlyArray<readonly [string, number]> = [
  ["wallexApiKey", 4_096],
  ["nobitexApiToken", 4_096],
  ["telegramBotToken", 512],
  ["telegramChatId", 512],
];

export function getInvalidConfigSecretField(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  for (const [field, maxLength] of CONFIG_SECRET_FIELD_LIMITS) {
    if (!Object.hasOwn(input, field)) continue;
    const value = input[field];
    if (typeof value !== "string" || value.length > maxLength) return field;
  }
  return null;
}

export function isFiniteConfigNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isSafeConfigPercent(value: unknown, minimum = 0): value is number {
  return isFiniteConfigNumber(value) && value >= minimum && value <= 100;
}

export function isSafeConfigIrtAmount(value: unknown, minimum: number): value is number {
  return isFiniteConfigNumber(value) && value >= minimum && value <= MAX_SAFE_CONFIG_IRT;
}

export function isSafeConfigCooldown(value: unknown): value is number {
  return (
    isFiniteConfigNumber(value) &&
    value >= 2 &&
    value <= MAX_CONFIG_COOLDOWN_SECONDS
  );
}

export function normalizeHttpsBaseUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2_048) return null;
  const candidate = value.trim();
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    // Use the URL parser's canonical form rather than returning raw input. This
    // prevents backslash/dot-segment spellings from being interpreted
    // differently by URL consumers after validation.
    return parsed.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function normalizeHttpsOrigin(value: unknown): string | null {
  const normalized = normalizeHttpsBaseUrl(value);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (parsed.pathname !== "/") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getInvalidConfigUrlField(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  for (const field of ["wallexBaseUrl", "nobitexBaseUrl", "telegramApiBaseUrl"]) {
    if (Object.hasOwn(input, field) && !normalizeHttpsBaseUrl(input[field])) return field;
  }
  return null;
}

export function getInvalidConfigNumericField(
  body: unknown,
  minCapitalIrt: number,
): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const validators: Array<[string, (value: unknown) => boolean]> = [
    ["defaultCapitalIrt", (value) => isSafeConfigIrtAmount(value, minCapitalIrt)],
    ["spikeAlertThresholdPct", (value) => isSafeConfigPercent(value, 0.1)],
    ["minNetProfitPct", isSafeConfigPercent],
    ["maxSlippagePct", isSafeConfigPercent],
    ["wallexIrtFeePct", isSafeConfigPercent],
    ["wallexUsdtFeePct", isSafeConfigPercent],
    ["nobitexIrtFeePct", isSafeConfigPercent],
    ["nobitexUsdtFeePct", isSafeConfigPercent],
    ["dailyMaxLossIrt", (value) => isSafeConfigIrtAmount(value, 5_000)],
    ["maxOrderCapitalIrt", (value) => isSafeConfigIrtAmount(value, minCapitalIrt)],
    ["cooldownSeconds", isSafeConfigCooldown],
  ];

  for (const [field, validate] of validators) {
    if (Object.hasOwn(input, field) && !validate(input[field])) return field;
  }
  return null;
}
