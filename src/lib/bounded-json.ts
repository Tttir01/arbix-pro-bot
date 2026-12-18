export interface BoundedJsonBodySource {
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}

export type BoundedBytesResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "invalid_body" | "too_large" };

export type BoundedJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; reason: "invalid_json" | "too_large" };

export const MAX_BOUNDED_BODY_READ_MS = 15_000;

/** Stop consuming an upstream response when its body is intentionally not needed. */
export function cancelResponseBody(response: { body: ReadableStream<Uint8Array> | null }): void {
  try {
    void response.body?.cancel().catch(() => {});
  } catch {
    // Cleanup must never replace the primary response handling path.
  }
}

/** Read a byte-limited stream with bounded memory and duration independent of chunk count. */
export async function readBoundedBytes(
  request: BoundedJsonBodySource,
  maxBytes: number,
  maxDurationMs = MAX_BOUNDED_BODY_READ_MS,
): Promise<BoundedBytesResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("maxBytes must be a positive safe integer");
  }
  if (!Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1) {
    throw new RangeError("maxDurationMs must be a positive safe integer");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxBytes) {
    if (request.body) {
      try {
        void request.body.cancel().catch(() => {});
      } catch {
        // Keep the declared size violation authoritative if the stream cannot be cancelled.
      }
    }
    return { ok: false, reason: "too_large" };
  }
  if (!request.body) return { ok: false, reason: "invalid_body" };

  const reader = request.body.getReader();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, maxDurationMs);
  let buffer = new Uint8Array(Math.min(maxBytes, 1_024));
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - totalBytes) {
        try {
          await reader.cancel();
        } catch {
          // Keep the size violation authoritative if stream cancellation fails.
        }
        return { ok: false, reason: "too_large" };
      }
      const required = totalBytes + value.byteLength;
      if (required > buffer.byteLength) {
        let capacity = buffer.byteLength;
        while (capacity < required) capacity = Math.min(maxBytes, capacity * 2);
        const grown = new Uint8Array(capacity);
        grown.set(buffer.subarray(0, totalBytes));
        buffer = grown;
      }
      buffer.set(value, totalBytes);
      totalBytes = required;
    }
    if (timedOut) return { ok: false, reason: "invalid_body" };
    return { ok: true, bytes: buffer.subarray(0, totalBytes) };
  } catch {
    return { ok: false, reason: "invalid_body" };
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
}

/** Read JSON without buffering more than the route's explicit byte budget. */
export async function readBoundedJson(
  request: BoundedJsonBodySource,
  maxBytes: number,
): Promise<BoundedJsonResult> {
  const body = await readBoundedBytes(request, maxBytes);
  if (!body.ok) {
    return { ok: false, reason: body.reason === "too_large" ? "too_large" : "invalid_json" };
  }
  try {
    const value: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body.bytes),
    );
    return { ok: true, value };
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
}
