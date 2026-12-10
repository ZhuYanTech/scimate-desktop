import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  packageTarballUrl, readResponse, registryResponse, sha256, tarballLimit,
} from '../../server/src/scimate-release.mjs';

export function decodeShardTarball(bytes, chunk) {
  // Read only the two npm pack files into memory. No archive path touches the filesystem.
  const tar = gunzipSync(bytes, { maxOutputLength: chunk.size + 64 * 1024 });
  const paths = new Map();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const path = header.subarray(0, 100).toString().split('\0')[0];
    const sizeField = header.subarray(124, 136).toString().replace(/\0+$/, '').trim();
    if (!/^[0-7]+$/.test(sizeField) || ![0, 48].includes(header[156]) ||
        !['package/package.json', 'package/payload.bin'].includes(path) ||
        !header.subarray(345, 500).every(byte => byte === 0) || paths.has(path)) {
      throw new Error('Unexpected SciMate npm shard content.');
    }
    const size = parseInt(sizeField, 8);
    const limit = path === 'package/payload.bin' ? chunk.size : 4096;
    if (!(size > 0 && size <= limit) || offset + 512 + size > tar.length) {
      throw new Error('Invalid SciMate npm shard size.');
    }
    paths.set(path, tar.subarray(offset + 512, offset + 512 + size));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  if (tar.length - offset < 1024 || !tar.subarray(offset).every(byte => byte === 0)) {
    throw new Error('Invalid SciMate npm shard archive.');
  }
  const metadata = paths.get('package/package.json');
  const payload = paths.get('package/payload.bin');
  const pkg = metadata && JSON.parse(metadata.toString('utf8'));
  if (pkg?.name !== chunk.package || pkg.version !== chunk.version ||
      Object.hasOwn(pkg, 'scripts') || !payload || payload.length !== chunk.size ||
      sha256(payload) !== chunk.sha256) {
    throw new Error('SciMate npm shard failed integrity verification.');
  }
  return { payload, offset: payload.byteOffset - tar.byteOffset, tarSize: tar.length };
}

export async function fetchShard({ registry, fetcher, chunk }) {
  const url = packageTarballUrl(registry, chunk.package, chunk.version);
  const response = await registryResponse(fetcher, url, AbortSignal.timeout(180_000));
  const bytes = await readResponse(response, tarballLimit);
  return decodeShardTarball(bytes, chunk).payload;
}

export async function verifyArtifact(path, artifact) {
  const info = await stat(path);
  if (!info.isFile() || info.size !== artifact.size) throw new Error('SciMate installer size changed.');
  const digest = createHash('sha256');
  for await (const bytes of createReadStream(path)) digest.update(bytes);
  if (digest.digest('hex') !== artifact.sha256) throw new Error('SciMate installer failed integrity verification.');
}

export async function downloadArtifact({ registry, fetcher = fetch, artifact, directory, progress = () => {} }) {
  const temp = await mkdtemp(join(directory, 'scimate-update-'));
  const file = join(temp, artifact.name);
  try {
    const output = await open(file, 'wx', 0o600);
    let size = 0;
    try {
      for (const chunk of artifact.chunks) {
        const payload = await fetchShard({ registry, fetcher, chunk });
        await output.writeFile(payload);
        size += payload.length;
        progress(Math.floor(100 * size / artifact.size));
      }
      await output.sync();
    } finally {
      await output.close();
    }
    await verifyArtifact(file, artifact);
    return { file, cleanup: () => rm(temp, { recursive: true, force: true }) };
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
}
