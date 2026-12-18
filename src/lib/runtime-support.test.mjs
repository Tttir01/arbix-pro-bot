import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const packageJson = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const packageLock = JSON.parse(readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

test("supported Node.js minimum is consistent with the maintained CI and Docker runtime", () => {
  const expected = ">=22.0.0";
  assert.equal(packageJson.engines?.node, expected);
  assert.equal(packageLock.packages?.[""]?.engines?.node, expected);
  assert.match(readme, /Node\.js \(نسخهٔ 22 یا بالاتر\)/);
  assert.match(readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8"), /^FROM node:22-alpine$/m);
  assert.match(readFileSync(new URL("../../.github/workflows/main.yml", import.meta.url), "utf8"), /node-version: 22/);
});
