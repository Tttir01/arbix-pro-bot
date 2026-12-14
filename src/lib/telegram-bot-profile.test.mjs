import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTelegramBotProfile } from "./telegram-bot-profile.ts";

test("Telegram bot profile accepts a bounded username and safe display name", () => {
  assert.deepEqual(normalizeTelegramBotProfile({
    ok: true,
    result: { username: "arbix_bot_2", first_name: "ربات Arbix" },
  }), { username: "arbix_bot_2", botName: "ربات Arbix" });
});

test("Telegram bot profile rejects malformed usernames and bounds display names", () => {
  for (const value of [
    null,
    [],
    { ok: false, result: { username: "arbix_bot" } },
    { ok: true, result: null },
    { ok: true, result: { username: "https://evil.example" } },
    { ok: true, result: { username: "bot/name" } },
    { ok: true, result: { username: "x".repeat(65) } },
  ]) assert.equal(normalizeTelegramBotProfile(value), null);

  assert.deepEqual(normalizeTelegramBotProfile({
    ok: true,
    result: { username: "arbix_bot", first_name: "n".repeat(129) },
  }), { username: "arbix_bot", botName: "Arbix Pro Bot" });
  assert.deepEqual(normalizeTelegramBotProfile({
    ok: true,
    result: { username: "arbix_bot", first_name: "Name\nInjected" },
  }), { username: "arbix_bot", botName: "Arbix Pro Bot" });
});
