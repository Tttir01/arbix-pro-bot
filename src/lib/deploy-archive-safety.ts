export const MAX_DEPLOY_ARCHIVE_BYTES = 20 * 1024 * 1024;

const deployArchiveState = globalThis as typeof globalThis & {
  __arbixDeployArchiveGenerationActive?: boolean;
};

export function tryAcquireDeployArchiveGeneration(): (() => void) | null {
  if (deployArchiveState.__arbixDeployArchiveGenerationActive) return null;
  deployArchiveState.__arbixDeployArchiveGenerationActive = true;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    deployArchiveState.__arbixDeployArchiveGenerationActive = false;
  };
}

export function isAllowedDeployArchiveSize(size: number): boolean {
  return Number.isSafeInteger(size) && size >= 1 && size <= MAX_DEPLOY_ARCHIVE_BYTES;
}
