import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dockerignore = readFileSync(new URL("../../.dockerignore", import.meta.url), "utf8");
const gitignore = readFileSync(new URL("../../.gitignore", import.meta.url), "utf8");
const dockerfile = readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8");
const deployRoutes = [
  "../app/api/deploy/bundle/route.ts",
  "../app/api/deploy/zip/route.ts",
  "../app/api/deploy/cloud-push/route.ts",
].map((relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8"));
const rules = dockerignore.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

test("Docker build context excludes credentials and local build/dependency artifacts", () => {
  for (const rule of [".env", ".env.*", "**/.env", "**/.env.*", ".git", "node_modules", ".next"]) {
    assert.ok(rules.includes(rule), `missing Docker ignore rule ${rule}`);
  }
  assert.ok(rules.indexOf("!.env.iran.example") > rules.indexOf("**/.env.*"));
  assert.equal(rules.at(-1), ".DS_Store");
});

test("Docker image builds and runs the application as the unprivileged node user", () => {
  assert.match(dockerfile, /RUN chown node:node \/app\s+USER node/);
  assert.match(dockerfile, /COPY --chown=node:node package\.json package-lock\.json/);
  assert.match(dockerfile, /COPY --chown=node:node \. \./);
  assert.ok(dockerfile.indexOf("USER node") < dockerfile.indexOf("CMD [\"npm\", \"run\", \"start\"]"));
});

test("all generated deployment sources include the Docker secret-exclusion policy", () => {
  for (const [index, routeSource] of deployRoutes.entries()) {
    assert.match(routeSource, /"\.dockerignore"/, `deploy route ${index} must copy .dockerignore`);
  }
});

test("git deployments ignore local dotenv secrets while keeping the safe template", () => {
  assert.match(gitignore, /^\.env\*$/m);
  assert.match(gitignore, /^!\.env\.iran\.example$/m);
  const cloudPushSource = deployRoutes[2];
  assert.match(cloudPushSource, /\.env\*\\n!\.env\.iran\.example\\n/);
  assert.match(deployRoutes[0], /"\.gitignore"/);
  assert.match(deployRoutes[1], /"\.gitignore"/);
});
