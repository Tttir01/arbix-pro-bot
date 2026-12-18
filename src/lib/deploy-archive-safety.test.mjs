import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedDeployArchiveSize,
  MAX_DEPLOY_ARCHIVE_BYTES,
  tryAcquireDeployArchiveGeneration,
} from "./deploy-archive-safety.ts";

test("deployment archive size guard accepts only bounded non-negative safe byte counts", () => {
  assert.equal(isAllowedDeployArchiveSize(1), true);
  assert.equal(isAllowedDeployArchiveSize(MAX_DEPLOY_ARCHIVE_BYTES), true);
  for (const size of [0, -1, MAX_DEPLOY_ARCHIVE_BYTES + 1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(isAllowedDeployArchiveSize(size), false);
  }
});

test("deployment archive generation gate permits one local generation and releases idempotently", () => {
  const release = tryAcquireDeployArchiveGeneration();
  assert.equal(typeof release, "function");
  assert.equal(tryAcquireDeployArchiveGeneration(), null);
  release();
  release();
  const nextRelease = tryAcquireDeployArchiveGeneration();
  assert.equal(typeof nextRelease, "function");
  assert.equal(tryAcquireDeployArchiveGeneration(), null);
  nextRelease();
});
