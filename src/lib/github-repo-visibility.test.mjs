import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  repositoryVisibilityMatchesRequested,
  shouldCreatePrivateGitHubRepository,
} from "./github-repo-visibility.ts";

const deployerUi = readFileSync(new URL("../components/CloudOneClickDeployer.tsx", import.meta.url), "utf8");
const cloudPushRoute = readFileSync(new URL("../app/api/deploy/cloud-push/route.ts", import.meta.url), "utf8");

test("new GitHub repositories default to private unless public visibility is explicitly requested", () => {
  for (const value of [undefined, null, true, "false", 0]) {
    assert.equal(shouldCreatePrivateGitHubRepository(value), true);
  }
  assert.equal(shouldCreatePrivateGitHubRepository(false), false);
});

test("cloud push refuses existing repositories with mismatched or unknown visibility", () => {
  assert.equal(repositoryVisibilityMatchesRequested(true, true), true);
  assert.equal(repositoryVisibilityMatchesRequested(false, false), true);
  assert.equal(repositoryVisibilityMatchesRequested(false, true), false);
  assert.equal(repositoryVisibilityMatchesRequested(true, false), false);
  assert.equal(repositoryVisibilityMatchesRequested(undefined, true), false);
});

test("deployment UI defaults to private and sends the explicit owner choice", () => {
  assert.match(deployerUi, /const \[isPrivate, setIsPrivate\] = useState\(true\)/);
  assert.match(deployerUi, /\n\s+isPrivate,\n\s+koyebApiToken/);
  assert.match(deployerUi, /finally \{\s+setGithubToken\(""\);\s+setKoyebToken\(""\);/);
});

test("repository privacy is confirmed for existing and newly created repositories before pushing", () => {
  const existingRepoVisibilityCheck = cloudPushRoute.indexOf("GITHUB_REPOSITORY_VISIBILITY_MISMATCH");
  const createdRepoVisibilityCheck = cloudPushRoute.indexOf("GITHUB_CREATED_REPOSITORY_VISIBILITY_UNCONFIRMED");
  const workspaceCreation = cloudPushRoute.indexOf("createPrivateDeployWorkspace()");
  const prePushCheck = cloudPushRoute.indexOf("GITHUB_PRE_PUSH_VISIBILITY_MISMATCH");
  const gitPush = cloudPushRoute.indexOf('execFileAsync("git", pushOptions.args');
  assert.ok(existingRepoVisibilityCheck >= 0);
  assert.ok(createdRepoVisibilityCheck > existingRepoVisibilityCheck);
  assert.ok(workspaceCreation > createdRepoVisibilityCheck);
  assert.ok(prePushCheck > workspaceCreation);
  assert.ok(gitPush > prePushCheck);
  assert.equal(repositoryVisibilityMatchesRequested(undefined, true), false);
});
