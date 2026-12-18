import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Allocate an unpredictable, exclusive, owner-only workspace for deployment files. */
export function createPrivateDeployWorkspace(): Promise<string> {
  return mkdtemp(join(tmpdir(), "arbix-gh-push-"));
}
