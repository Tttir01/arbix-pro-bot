import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "./install/route.ts";

const originalRenderUrl = process.env.RENDER_EXTERNAL_URL;
const originalPublicUrl = process.env.NEXT_PUBLIC_APP_URL;

function restorePublicOrigins() {
  if (originalRenderUrl === undefined) delete process.env.RENDER_EXTERNAL_URL;
  else process.env.RENDER_EXTERNAL_URL = originalRenderUrl;
  if (originalPublicUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = originalPublicUrl;
}

test("public installer fails closed when no trusted HTTPS origin is configured", async () => {
  delete process.env.RENDER_EXTERNAL_URL;
  delete process.env.NEXT_PUBLIC_APP_URL;
  try {
    const response = await GET();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  } finally {
    restorePublicOrigins();
  }
});

test("public installer embeds only the configured HTTPS origin, not request-controlled host values", async () => {
  process.env.RENDER_EXTERNAL_URL = "http://attacker.example";
  process.env.NEXT_PUBLIC_APP_URL = "https://arbix.example/";
  try {
    const response = await GET();
    assert.equal(response.status, 200);
    const script = await response.text();
    assert.match(script, /https:\/\/arbix\.example\/api\/deploy\/bundle/);
    assert.doesNotMatch(script, /attacker\.example/);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  } finally {
    restorePublicOrigins();
  }
});
