import test from "node:test";
import assert from "node:assert/strict";
import { cancelResponseBody, readBoundedBytes, readBoundedJson } from "./bounded-json.ts";

function makeRequest(body, headers = {}) {
  return new Request("https://arbix.test/api/bridge", {
    method: "POST",
    headers,
    body,
  });
}

test("response cleanup cancels unread bodies and tolerates already-locked streams", async () => {
  let cancelled = false;
  cancelResponseBody({ body: new ReadableStream({ cancel() { cancelled = true; } }) });
  await Promise.resolve();
  assert.equal(cancelled, true);

  const lockedBody = new ReadableStream();
  const reader = lockedBody.getReader();
  assert.doesNotThrow(() => cancelResponseBody({ body: lockedBody }));
  reader.releaseLock();
});

test("bounded JSON reader accepts valid objects within the configured byte budget", async () => {
  assert.deepEqual(
    await readBoundedJson(makeRequest(JSON.stringify({ action: "balance_sync" })), 128),
    { ok: true, value: { action: "balance_sync" } },
  );
});

test("bounded JSON reader rejects malformed JSON, malformed UTF-8, and invalid budgets", async () => {
  for (const body of ["{bad", new Uint8Array([0xc3, 0x28])]) {
    assert.deepEqual(await readBoundedJson(makeRequest(body), 128), {
      ok: false,
      reason: "invalid_json",
    });
  }
  await assert.rejects(() => readBoundedJson(makeRequest("{}"), 0), RangeError);
});

test("bounded JSON reader also accepts upstream Response streams", async () => {
  assert.deepEqual(
    await readBoundedJson(new Response(JSON.stringify({ result: { balances: {} } })), 128),
    { ok: true, value: { result: { balances: {} } } },
  );
  assert.deepEqual(await readBoundedJson(new Response("x".repeat(129)), 128), {
    ok: false,
    reason: "too_large",
  });
});

test("bounded byte reader cancels stalled streams at the configured time budget", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() { cancelled = true; },
  });
  const result = await readBoundedBytes({ headers: new Headers(), body }, 128, 10);
  assert.deepEqual(result, { ok: false, reason: "invalid_body" });
  assert.equal(cancelled, true);
  await assert.rejects(() => readBoundedBytes({ headers: new Headers(), body: null }, 128, 0), RangeError);
});

test("bounded JSON reader handles highly fragmented streams within the byte budget", async () => {
  const text = '{"ok":true}' + " ".repeat(5_000);
  const encoded = new TextEncoder().encode(text);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of encoded) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  const result = await readBoundedJson({ headers: new Headers(), body }, 6_000);
  assert.deepEqual(result, { ok: true, value: { ok: true } });
});

test("bounded JSON reader cancels oversized declared bodies and enforces streamed byte limits", async () => {
  let cancelled = false;
  const oversizedBody = new ReadableStream({
    cancel() { cancelled = true; },
  });
  assert.deepEqual(
    await readBoundedJson({ headers: new Headers({ "content-length": "129" }), body: oversizedBody }, 128),
    { ok: false, reason: "too_large" },
  );
  await Promise.resolve();
  assert.equal(cancelled, true);
  assert.deepEqual(await readBoundedJson(makeRequest(" ".repeat(129)), 128), {
    ok: false,
    reason: "too_large",
  });
});
