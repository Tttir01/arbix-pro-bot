import test from "node:test";
import assert from "node:assert/strict";
import { API_CACHE_HEADERS, getResponseSecurityHeaders } from "./security-headers.ts";

test("response security headers add safe defaults without preventing cross-origin app previews", () => {
  const headers = getResponseSecurityHeaders(false);
  assert.deepEqual(headers, [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ]);
  assert.equal(headers.some(({ key }) => key === "X-Frame-Options"), false);
  assert.equal(headers.some(({ key }) => key === "Content-Security-Policy"), false);
});

test("API responses use an explicit no-store cache policy", () => {
  assert.deepEqual(API_CACHE_HEADERS, [{ key: "Cache-Control", value: "no-store" }]);
});

test("production responses advertise HSTS without imposing subdomain policy", () => {
  const headers = getResponseSecurityHeaders(true);
  assert.deepEqual(headers.at(-1), {
    key: "Strict-Transport-Security",
    value: "max-age=31536000",
  });
  assert.equal(headers.at(-1).value.includes("includeSubDomains"), false);
});
