import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy.ts";

process.env.ARBIX_SESSION_SECRET = "local-test-session-secret-at-least-32-characters";
process.env.ARBIX_OWNER_PASSWORD = "local-test-owner-password-123456";

test("owner-sensitive API routes reject requests without a valid session", async () => {
  const routes = ["/api/config", "/api/execute", "/api/rebalance", "/api/telegram"];

  for (const pathname of routes) {
    const response = proxy(new NextRequest(`https://arbix.test${pathname}`));
    assert.equal(response.status, 401, `${pathname} should require an owner session`);
    assert.equal((await response.json()).code, "OWNER_LOGIN_REQUIRED");
  }
});

test("self-authenticating bridge endpoints are passed to their route-level guards", () => {
  const routes = ["/api/bridge", "/api/bridge/sync", "/api/telegram/bridge"];

  for (const pathname of routes) {
    const response = proxy(new NextRequest(`https://arbix.test${pathname}`));
    assert.equal(response.headers.get("x-middleware-next"), "1");
  }
});
