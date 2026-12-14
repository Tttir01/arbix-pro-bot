import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { redactSensitiveText, safeErrorCategory } from "./safe-error.ts";

const cloudPushRoute = readFileSync(new URL("../app/api/deploy/cloud-push/route.ts", import.meta.url), "utf8");

test("redacts configured credentials, credential-bearing URLs, and bearer tokens", () => {
  const message = "git failed https://x-access-token:ghp_secret@github.com/repo: Bearer koyeb_secret";
  assert.equal(
    redactSensitiveText(message, ["ghp_secret", "koyeb_secret"]),
    "git failed https://[redacted]@github.com/repo: Bearer [redacted]",
  );
});

test("error logging exposes only a stable class, never attacker-controlled messages or names", () => {
  const error = new Error("https://user:secret@example.invalid/path?token=do-not-log");
  assert.equal(safeErrorCategory(error), "Error");
  error.name = "secret-token-value";
  assert.equal(safeErrorCategory(error), "Error");
  assert.equal(safeErrorCategory(new TypeError("sensitive details")), "TypeError");
  assert.equal(safeErrorCategory("sensitive details"), "NonError");
});

test("deployment error logs expose only a stable error category", () => {
  assert.match(cloudPushRoute, /console\.error\("POST \/api\/deploy\/cloud-push failed:", safeErrorCategory\(error\)\)/);
  assert.doesNotMatch(cloudPushRoute, /console\.error\([^\n]*error\.message/);
});

test("redacted error text is bounded and stripped of control characters", () => {
  assert.equal(redactSensitiveText("line\n" + "x".repeat(20), [], 10), "line xxxxx");
  assert.equal(redactSensitiveText({ message: "secret" }), "Request failed");
});
