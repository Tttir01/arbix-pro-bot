import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflow = readFileSync(new URL("../../.github/workflows/main.yml", import.meta.url), "utf8");

test("third-party GitHub Actions in the CI workflow are pinned to immutable full commit SHAs", () => {
  const usesEntries = [...workflow.matchAll(/^\s+uses:\s*([^\s#]+)(?:\s+#\s*(v\S+))?\s*$/gm)];
  assert.ok(usesEntries.length > 0);
  for (const [, reference, versionTag] of usesEntries) {
    assert.match(reference, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[a-f0-9]{40}$/);
    assert.ok(versionTag, `keep a readable release tag comment for ${reference}`);
  }
  assert.match(workflow, /actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\s+# v7\.0\.1/);
  assert.match(workflow, /actions\/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce\s+# v7\.2\.0/);
});

test("CI audits development dependencies before pruning, then checks the production dependency set", () => {
  const fullAudit = workflow.indexOf("run: npm audit");
  const safetyTests = workflow.indexOf("run: npm run test:safety");
  const appBuild = workflow.indexOf("run: npm run build");
  const dockerBuild = workflow.indexOf("docker build --pull --tag arbix-pro-ci .");
  const productionPrune = workflow.indexOf("npm prune --omit=dev --legacy-peer-deps");
  const productionAudit = workflow.indexOf("npm audit --omit=dev");
  assert.ok(fullAudit >= 0 && fullAudit < safetyTests);
  assert.ok(productionPrune > safetyTests);
  assert.ok(productionAudit > productionPrune);
  assert.ok(dockerBuild > appBuild && dockerBuild < productionPrune);
});

test("CI smoke-tests the built image as non-root with all capabilities dropped", () => {
  assert.match(workflow, /Smoke-test the container privilege restrictions/);
  assert.match(workflow, /docker run --rm --cap-drop ALL --security-opt no-new-privileges --entrypoint sh arbix-pro-ci/);
  assert.match(workflow, /test \"\$\(id -u\)\" -ne 0/);
  assert.match(workflow, /CapEff:\[\[:space:\]\]\*0000000000000000/);
  assert.match(workflow, /NoNewPrivs:\[\[:space:\]\]\*1/);
});

test("CI validates Compose with a temporary private env file without starting containers", () => {
  assert.match(workflow, /Validate Docker Compose configuration/);
  assert.match(workflow, /umask 077[\s\S]*trap 'rm -f \.env' EXIT[\s\S]*cp \.env\.iran\.example \.env/);
  assert.match(workflow, /POSTGRES_PASSWORD=ci-compose-validation-only docker compose -f docker-compose\.iran\.yml config --quiet/);
  assert.doesNotMatch(workflow, /docker compose -f docker-compose\.iran\.yml up/);
});
