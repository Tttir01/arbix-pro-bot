import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { authenticatedGitHubPushOptions, nonDestructiveGitPushArgs } from "./non-destructive-git-push.ts";

test("deployment git pushes are fast-forward-only and never force overwrite", () => {
  const args = nonDestructiveGitPushArgs("https://github.com/example/arbix-pro.git");
  assert.deepEqual(args, ["push", "https://github.com/example/arbix-pro.git", "main"]);
  assert.equal(args.includes("-f"), false);
  assert.equal(args.includes("--force"), false);
});

test("GitHub deploy credentials stay out of command arguments and redirects are disabled", () => {
  const token = "ghp-example-secret-token";
  const invocation = authenticatedGitHubPushOptions(token, "example", "arbix-pro");
  assert.deepEqual(invocation.args, ["push", "https://github.com/example/arbix-pro.git", "main"]);
  assert.equal(invocation.args.some((argument) => argument.includes(token)), false);
  assert.equal(invocation.env.GIT_TERMINAL_PROMPT, "0");
  assert.equal(
    execFileSync("git", ["config", "--get-all", "http.https://github.com/.extraheader"], {
      encoding: "utf8",
      env: invocation.env,
    }).trim(),
    `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
  );
  assert.equal(
    execFileSync("git", ["config", "--get", "http.followRedirects"], {
      encoding: "utf8",
      env: invocation.env,
    }).trim(),
    "false",
  );
});
