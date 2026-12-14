/** Push only as a fast-forward; never overwrite an existing remote branch. */
export function nonDestructiveGitPushArgs(remote: string, branch = "main"): string[] {
  return ["push", remote, branch];
}

/** Keep GitHub credentials out of the remote URL and process arguments. */
export function authenticatedGitHubPushOptions(
  token: string,
  owner: string,
  repository: string,
  inheritedEnv: NodeJS.ProcessEnv = process.env,
) {
  const authorization = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`, "utf8").toString("base64")}`;
  return {
    args: nonDestructiveGitPushArgs(`https://github.com/${owner}/${repository}.git`),
    env: {
      ...inheritedEnv,
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
      GIT_CONFIG_VALUE_0: authorization,
      GIT_CONFIG_KEY_1: "http.followRedirects",
      GIT_CONFIG_VALUE_1: "false",
      GIT_TERMINAL_PROMPT: "0",
    },
  };
}
