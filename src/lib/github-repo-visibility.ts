/** New deployment repositories stay private unless the owner explicitly opts into public visibility. */
export function shouldCreatePrivateGitHubRepository(isPrivateInput: unknown): boolean {
  return isPrivateInput !== false;
}

/** Never push source into a pre-existing repository with a different visibility than requested. */
export function repositoryVisibilityMatchesRequested(
  actualPrivate: unknown,
  requestedPrivate: boolean,
): boolean {
  return typeof actualPrivate === "boolean" && actualPrivate === requestedPrivate;
}
