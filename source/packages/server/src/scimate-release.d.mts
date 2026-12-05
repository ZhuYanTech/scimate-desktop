export const desktopPackage: string;
export const payloadPackage: string;
export const productionRegistry: string;
export const releasePage: string;
export const chunkLimit: number;
export const metadataLimit: number;
export const tarballLimit: number;
export const artifactNames: Readonly<Record<string, string>>;
export interface ReleaseChunk { package: string; version: string; index: number; size: number; sha256: string }
export interface ReleaseArtifact { name: string; size: number; sha256: string; chunks: ReleaseChunk[] }
export interface ReleaseManifest { schema: 1; package: string; version: string; publishedAt: string; artifacts: Record<string, ReleaseArtifact> }
export interface VerifiedRelease { manifest: ReleaseManifest; digest: string }
export type RegistryFetch = (input: string, init?: RequestInit) => Promise<Response>;
export class RegistryError extends Error {
  reason: 'not_found' | 'network' | 'rate_limited' | 'bad_response';
}
export function releaseVersion(value: unknown): value is string;
export function isNewer(version: string, current: string): boolean;
export function updateArtifact(platform: string, arch: string): string | null;
export function chunkVersion(release: string, target: string, index: number): string;
export function fetchRelease(opts: {
  publicKey: string; registry?: string; selector?: string; fetcher?: RegistryFetch
}): Promise<VerifiedRelease>;
