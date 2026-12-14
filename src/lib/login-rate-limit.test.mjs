import test from "node:test";
import assert from "node:assert/strict";
import { LoginAttemptLimiter } from "./login-rate-limit.ts";

test("login limiter blocks at the configured threshold and releases after the window", () => {
  const limiter = new LoginAttemptLimiter(1_000, 3, 10, 100);
  limiter.recordFailure("ip-a", 10);
  limiter.recordFailure("ip-a", 20);
  assert.equal(limiter.isBlocked("ip-a", 30), false);
  limiter.recordFailure("ip-a", 40);
  assert.equal(limiter.isBlocked("ip-a", 41), true);
  assert.equal(limiter.isBlocked("ip-a", 1_040), false);
});

test("login limiter bounds memory and prunes expired client records", () => {
  const limiter = new LoginAttemptLimiter(100, 2, 2, 10);
  limiter.recordFailure("a", 0);
  limiter.recordFailure("b", 0);
  assert.equal(limiter.size, 2);
  assert.equal(limiter.isBlocked("c", 5), true);
  assert.equal(limiter.size, 2);
  assert.equal(limiter.isBlocked("c", 101), false);
  assert.equal(limiter.size, 0);
  limiter.recordFailure("c", 101);
  assert.equal(limiter.size, 1);
});

test("login limiter rejects invalid limits", () => {
  assert.throws(() => new LoginAttemptLimiter(0, 8, 100));
  assert.throws(() => new LoginAttemptLimiter(1_000, Number.MAX_SAFE_INTEGER + 1, 10));
});
