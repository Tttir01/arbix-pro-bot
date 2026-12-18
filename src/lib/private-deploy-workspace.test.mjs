import test from "node:test";
import assert from "node:assert/strict";
import { rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrivateDeployWorkspace } from "./private-deploy-workspace.ts";

test("deployment workspaces are unique and private to their owner", async () => {
  const first = await createPrivateDeployWorkspace();
  let second;
  try {
    second = await createPrivateDeployWorkspace();
    assert.notEqual(first, second);
    assert.equal(first.startsWith(join(tmpdir(), "arbix-gh-push-")), true);
    assert.equal((await stat(first)).mode & 0o777, 0o700);
    assert.equal((await stat(second)).mode & 0o777, 0o700);
  } finally {
    await Promise.all([
      rm(first, { recursive: true, force: true }),
      ...(second ? [rm(second, { recursive: true, force: true })] : []),
    ]);
  }
});
