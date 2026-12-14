import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTelegramBridgeBatch } from "./telegram-bridge-payload.ts";

test("Telegram bridge batch trims valid commands and preserves bounded callback IDs", () => {
  assert.deepEqual(normalizeTelegramBridgeBatch([
    { updateId: 12, command: "  /status  " },
    { updateId: 13, command: "/menu", callbackQueryId: "cbq-13" },
  ], 15), {
    ok: true,
    updates: [
      { updateId: 12, command: "/status" },
      { updateId: 13, command: "/menu", callbackQueryId: "cbq-13" },
    ],
  });
  assert.deepEqual(normalizeTelegramBridgeBatch([], 0), { ok: true, updates: [] });
});

test("Telegram bridge rejects oversized, malformed, duplicate, or cursor-inconsistent batches", () => {
  assert.deepEqual(normalizeTelegramBridgeBatch(Array.from({ length: 101 }, (_, i) => ({ updateId: i, command: "/status" })), 100), {
    ok: false,
    reason: "invalid_batch",
  });
  assert.deepEqual(normalizeTelegramBridgeBatch([{ updateId: 1, command: "/status" }, null], 1), {
    ok: false,
    reason: "invalid_update",
  });
  assert.deepEqual(normalizeTelegramBridgeBatch([
    { updateId: 1, command: "/status" },
    { updateId: 1, command: "/menu" },
  ], 1), { ok: false, reason: "duplicate_update_id" });
  assert.deepEqual(normalizeTelegramBridgeBatch([{ updateId: 5, command: "/status" }], 4), {
    ok: false,
    reason: "cursor_behind_batch",
  });
  assert.deepEqual(normalizeTelegramBridgeBatch([
    { updateId: 8, command: "/status" },
    { updateId: 7, command: "/menu" },
  ], 8), { ok: false, reason: "out_of_order_update_id" });
  assert.deepEqual(normalizeTelegramBridgeBatch([{ updateId: 7, command: "/status" }], 7, 7), {
    ok: false,
    reason: "stale_update_id",
  });
  for (const update of [
    { updateId: -1, command: "/status" },
    { updateId: 1.5, command: "/status" },
    { updateId: 1, command: " " },
    { updateId: 1, command: "x".repeat(4_001) },
    { updateId: 1, command: "/menu", callbackQueryId: "bad\nid" },
    { updateId: 1, command: "/menu", callbackQueryId: "c".repeat(257) },
  ]) assert.deepEqual(normalizeTelegramBridgeBatch([update], 1), { ok: false, reason: "invalid_update" });
});
