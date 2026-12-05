import type { RegistryFetch, ReleaseArtifact } from '../../server/src/scimate-release.mjs';
export function verifyArtifact(path: string, artifact: ReleaseArtifact): Promise<void>;
export function downloadArtifact(opts: {
  registry: string;
  fetcher?: RegistryFetch;
  artifact: ReleaseArtifact;
  directory: string;
  progress?: (percent: number) => void;
}): Promise<{ file: string; cleanup: () => Promise<void> }>;
