const SAFE_ERROR_CATEGORIES = new Set([
  "AbortError",
  "TimeoutError",
  "TypeError",
  "SyntaxError",
  "RangeError",
  "Error",
]);

/** Logs only a stable class label; exception messages may embed URLs, tokens, or user input. */
export function safeErrorCategory(error: unknown): string {
  if (!(error instanceof Error)) return "NonError";
  return SAFE_ERROR_CATEGORIES.has(error.name) ? error.name : "Error";
}

export function redactSensitiveText(
  input: unknown,
  secrets: readonly string[] = [],
  maxLength = 500,
): string {
  let text = typeof input === "string" ? input : "Request failed";
  for (const secret of secrets) {
    if (secret.length > 0) text = text.split(secret).join("[redacted]");
  }
  text = text
    .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/(\bBearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim();
  return text.slice(0, Math.max(0, maxLength));
}
