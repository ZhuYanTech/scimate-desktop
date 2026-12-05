import { createHash, createPublicKey, verify } from 'node:crypto';

export const desktopPackage = '@zhuyan-tech/scimate-desktop';
export const payloadPackage = '@zhuyan-tech/scimate-desktop-payload';
export const stableTag = 'scimate-stable';
export const productionRegistry = 'https://registry.npmjs.org/';
export const releasePage = 'https://github.com/ZhuYanTech/scimate-desktop/releases';
// Leave room for the npm tar headers and worst-case deflate overhead.
export const tarballLimit = 32 * 1024 * 1024;
export const chunkLimit = tarballLimit - 64 * 1024;
export const metadataLimit = 2 * 1024 * 1024;

export const artifactNames = Object.freeze({
  'darwin-arm64-zip': 'scimate-desktop-darwin-arm64.zip',
  'darwin-arm64-dmg': 'scimate-desktop-darwin-arm64.dmg',
  'darwin-x64-zip': 'scimate-desktop-darwin-x64.zip',
  'darwin-x64-dmg': 'scimate-desktop-darwin-x64.dmg',
  'win32-x64-nsis': 'scimate-desktop-win32-x64.exe',
  'linux-x64-appimage': 'scimate-desktop-linux-x86_64.AppImage',
});

const shaPattern = /^[a-f0-9]{64}$/;
const isSha256 = value => typeof value === 'string' && shaPattern.test(value);
const own = (obj, key) => Object.hasOwn(obj, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeSize = (number, max) => Number.isSafeInteger(number) && number > 0 && number <= max;

export function releaseVersion(value) {
  return typeof value === 'string' && /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value);
}

export function isNewer(version, current) {
  if (!releaseVersion(version) || !releaseVersion(current)) return false;
  const old = current.split('.').map(Number);
  for (const [i, part] of version.split('.').map(Number).entries()) {
    if (part !== old[i]) return part > old[i];
  }
  return false;
}

export function updateArtifact(platform, arch) {
  const format = { darwin: 'zip', win32: 'nsis', linux: 'appimage' }[platform];
  const target = `${platform}-${arch}-${format}`;
  return own(artifactNames, target) ? target : null;
}

export function chunkVersion(release, target, index) {
  // The payload package's first published version is a real shard at 0.1.0.
  if (target === 'darwin-arm64-zip' && index === 0) return release;
  return `${release}-${target}.${index + 1}`;
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function validArtifact(target, artifact, version) {
  if (!record(artifact) || artifact.name !== artifactNames[target] ||
      !safeSize(artifact.size, chunkLimit * 256) || !isSha256(artifact.sha256) ||
      !Array.isArray(artifact.chunks) || artifact.chunks.length !== Math.ceil(artifact.size / chunkLimit)) return false;
  let remaining = artifact.size;
  for (const [i, chunk] of artifact.chunks.entries()) {
    if (!record(chunk) || chunk.package !== payloadPackage || chunk.version !== chunkVersion(version, target, i) ||
        chunk.index !== i || chunk.size !== Math.min(chunkLimit, remaining) ||
        !isSha256(chunk.sha256)) return false;
    remaining -= chunk.size;
  }
  return remaining === 0;
}

export function checkManifest(manifest, version) {
  if (!record(manifest) || manifest.schema !== 1 || manifest.package !== desktopPackage ||
      !releaseVersion(version) || manifest.version !== version ||
      typeof manifest.publishedAt !== 'string' || !Number.isFinite(Date.parse(manifest.publishedAt)) ||
      !record(manifest.artifacts) || Object.keys(manifest.artifacts).length !== Object.keys(artifactNames).length ||
      !Object.keys(artifactNames).every(target =>
        own(manifest.artifacts, target) && validArtifact(target, manifest.artifacts[target], version))) {
    throw new Error('Invalid SciMate release manifest.');
  }
  return manifest;
}

export function readEnvelope(pkg, publicKey, expectedVersion) {
  const envelope = pkg?.scimateRelease;
  if (pkg?.name !== desktopPackage || !releaseVersion(pkg.version) ||
      (expectedVersion !== undefined && pkg.version !== expectedVersion) || !record(envelope) ||
      typeof envelope.manifest !== 'string' || typeof envelope.signature !== 'string') {
    throw new Error('Missing SciMate release signature.');
  }
  const bytes = Buffer.from(envelope.manifest, 'base64');
  const signature = Buffer.from(envelope.signature, 'base64');
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519' || signature.length !== 64 || !verify(null, bytes, key, signature)) {
    throw new Error('Invalid SciMate release signature.');
  }
  return { manifest: checkManifest(JSON.parse(bytes.toString('utf8')), pkg.version), digest: sha256(bytes) };
}

export class RegistryError extends Error {
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

export async function registryResponse(fetcher, url, signal) {
  let response;
  try {
    response = await fetcher(url.toString(), {
      headers: { accept: 'application/json, application/octet-stream' },
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      signal,
    });
  } catch {
    throw new RegistryError('network', 'SciMate npm registry is unavailable.');
  }
  return response;
}

export async function readResponse(response, maxBytes) {
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404) throw new RegistryError('not_found', 'SciMate release or shard was not found.');
    if (response.status === 403 || response.status === 429)
      throw new RegistryError('rate_limited', 'SciMate npm registry refused the request.');
    throw new RegistryError('bad_response', 'SciMate npm registry returned an error.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty SciMate npm response.');
  const blocks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('SciMate npm response exceeds the size limit.');
      blocks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(blocks, size);
}

function registryUrl(registry, path) {
  return new URL(path, registry);
}

export function packageVersionUrl(registry, name, selector) {
  return registryUrl(registry, `${name.replace('/', '%2f')}/${encodeURIComponent(selector)}`);
}

export function packageTarballUrl(registry, name, version) {
  return registryUrl(registry, `${name}/-/${name.split('/')[1]}-${version}.tgz`);
}

export async function readDistTags(registry, name = desktopPackage, fetcher = fetch) {
  const path = `-/package/${name.replace('/', '%2f')}/dist-tags`;
  const response = await registryResponse(fetcher, registryUrl(registry, path), AbortSignal.timeout(15_000));
  const tags = JSON.parse((await readResponse(response, metadataLimit)).toString('utf8'));
  if (!record(tags) || Object.values(tags).some(value => typeof value !== 'string')) {
    throw new Error('Invalid SciMate npm dist-tags.');
  }
  return tags;
}

export function activeReleaseVersion(tags) {
  // Registries may infer a latest tag or prohibit deleting it. Only explicit
  // publication to the matching stable channel enables product updates.
  return releaseVersion(tags.latest) && tags[stableTag] === tags.latest ? tags.latest : null;
}

export async function fetchRelease({ publicKey, registry = productionRegistry, selector = 'latest', fetcher = fetch }) {
  try {
    const version = selector === 'latest' ? activeReleaseVersion(await readDistTags(registry, desktopPackage, fetcher)) : selector;
    if (version === null) throw new RegistryError('not_found', 'No SciMate release is active.');
    if (!releaseVersion(version)) throw new Error('Invalid SciMate release selector.');
    const response = await registryResponse(fetcher, packageVersionUrl(registry, desktopPackage, version), AbortSignal.timeout(15_000));
    try {
      const bytes = await readResponse(response, metadataLimit);
      return readEnvelope(JSON.parse(bytes.toString('utf8')), publicKey, version);
    } catch (error) {
      if (selector === 'latest' && error instanceof RegistryError && error.reason === 'not_found') {
        throw new RegistryError('bad_response', 'The active SciMate release is missing.');
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof RegistryError) throw error;
    throw new RegistryError('bad_response', 'SciMate release manifest could not be verified.');
  }
}
