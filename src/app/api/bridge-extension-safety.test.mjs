import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GET } from "./bridge/kiwi-extension/route.ts";

test("generated wallet bridge uses bounded incremental buffering for upstream responses", async () => {
  const response = await GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "arbix-extension-test-"));
  const archivePath = path.join(tempDir, "extension.zip");
  try {
    await writeFile(archivePath, new Uint8Array(await response.arrayBuffer()));
    const backgroundJs = execFileSync("unzip", ["-p", archivePath, "background.js"], {
      encoding: "utf8",
      maxBuffer: 2 * 1024 * 1024,
    });
    assert.match(backgroundJs, /let bytes = new Uint8Array\(Math\.min\(maxBytes, 1024\)\)/);
    assert.match(backgroundJs, /part\.value\.byteLength > maxBytes - total/);
    assert.match(backgroundJs, /setTimeout\(\(\) => \{[\s\S]*?\}, 15000\)/);
    assert.match(backgroundJs, /AbortSignal\.timeout\(10_000\)/);
    assert.equal((backgroundJs.match(/redirect: "error"/g) ?? []).length, 3);
    assert.match(backgroundJs, /redirect: "error",\s*signal: AbortSignal\.timeout\(15_000\),\s*body: JSON\.stringify\(\{ action: "balance_sync", balances \}\)/);
    assert.doesNotMatch(backgroundJs, /const chunks = \[\]/);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
