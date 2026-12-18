import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const telegramPoller = readFileSync(new URL("../../.github/workflows/telegram-poll.yml", import.meta.url), "utf8");
const walletBridge = readFileSync(new URL("../../.github/workflows/wallet-bridge.yml", import.meta.url), "utf8");

test("Telegram and wallet workflows grant only OIDC token permission, not repository contents access", () => {
  for (const [name, workflow] of [["Telegram poller", telegramPoller], ["wallet bridge", walletBridge]]) {
    assert.match(workflow, /permissions:\n  contents: none\n  id-token: write/, `${name} should grant only OIDC token access`);
    assert.match(workflow, /cancel-in-progress: false/, `${name} must not abort a server-side request mid-write`);
  }
});

test("Telegram bot and GitHub OIDC credentials are supplied to curl through config stdin, not argv", () => {
  assert.match(telegramPoller, /export -n TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL/);
  assert.match(telegramPoller, /unset TOKEN_RESPONSE ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL/);
  assert.match(telegramPoller, /unset OIDC_TOKEN TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID/);
  assert.match(telegramPoller, /umask 077/);
  assert.match(telegramPoller, /trap 'rm -f "\$UPDATES_FILE"' EXIT/);
  assert.match(telegramPoller, /curl "\$@" --config - <<CURL_CONFIG/);
  assert.match(telegramPoller, /url = "https:\/\/api\.telegram\.org\/bot\$\{TELEGRAM_BOT_TOKEN\}\/\$\{endpoint\}"/);
  assert.match(telegramPoller, /header = "Authorization: Bearer \$\{OIDC_TOKEN\}"/);
  assert.match(telegramPoller, /header = "Authorization: bearer \$\{ACTIONS_ID_TOKEN_REQUEST_TOKEN\}"/);
  assert.doesNotMatch(telegramPoller, /-H\s+"Authorization:\s+Bearer \$OIDC_TOKEN"/);
  assert.doesNotMatch(telegramPoller, /-H\s+"Authorization:\s+bearer \$ACTIONS_ID_TOKEN_REQUEST_TOKEN"/);
  assert.doesNotMatch(telegramPoller, /curl[^\n]*api\.telegram\.org\/bot\$\{TELEGRAM_BOT_TOKEN\}/);
});

test("wallet bridge OIDC request and authorization token stay out of curl arguments", () => {
  assert.match(walletBridge, /export -n ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL/);
  assert.match(walletBridge, /unset TOKEN_RESPONSE ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL/);
  assert.match(walletBridge, /unset OIDC_TOKEN/);
  assert.match(walletBridge, /curl --fail --silent --show-error --config - <<CURL_CONFIG/);
  assert.match(walletBridge, /header = "Authorization: bearer \$\{ACTIONS_ID_TOKEN_REQUEST_TOKEN\}"/);
  assert.match(walletBridge, /header = "Authorization: Bearer \$\{OIDC_TOKEN\}"/);
  assert.doesNotMatch(walletBridge, /-H\s+"Authorization:\s+Bearer \$OIDC_TOKEN"/);
  assert.doesNotMatch(walletBridge, /-H\s+"Authorization:\s+bearer \$ACTIONS_ID_TOKEN_REQUEST_TOKEN"/);
  assert.match(walletBridge, /umask 077/);
  assert.match(walletBridge, /trap 'rm -f "\$RESPONSE_FILE"' EXIT/);
  assert.doesNotMatch(walletBridge, /cat "\$RESPONSE_FILE"/);
});
