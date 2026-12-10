import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fetchRelease, packageTarballUrl, readResponse, sha256, tarballLimit } from '../source/packages/server/src/scimate-release.mjs';
import { decodeShardTarball } from '../source/packages/desktop/src/scimate-payload.mjs';
import trust from '../app/release/update-trust.json' with { type: 'json' };

const site = 'https://zhuyantech.github.io/scimate-desktop/';
const registry = 'https://mirrors.huaweicloud.com/repository/npm/';
const version = '0.1.0';
const day = 86400000;

export async function verifyMirror({ registry, version, publicKey, checksums, origin, previous, fetcher = fetch }) {
  const checked = Date.now();
  const catalog = { version, registry, checked, artifacts: {} };
  const request = (url, options) => fetcher(url, { ...options, headers: { ...options.headers, Origin: origin },
    credentials: 'omit', redirect: 'error', cache: 'no-store' });
  const release = await fetchRelease({ registry, selector: version, publicKey, fetcher: request });
  catalog.manifestDigest = release.digest;
  for (const artifact of Object.values(release.manifest.artifacts)) {
    try {
      if (checksums.get(artifact.name) !== artifact.sha256) throw Error('Original release checksum differs');
      const old = previous?.registry === registry && previous?.manifestDigest === release.digest && previous?.artifacts?.[artifact.name];
      const parts = [];
      // Check even the last shard before transferring any payload during initial synchronization.
      for (const chunk of artifact.chunks) {
        const url = packageTarballUrl(registry, chunk.package, chunk.version).href;
        // This registry accepts ranged GETs but can reject HEAD on a synchronized tarball.
        const probe = await request(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(15000) });
        await probe.body?.cancel();
        if (!probe.ok) throw Error(`Shard ${chunk.index + 1}: HTTP ${probe.status}`);
        if (!['*', origin].includes(probe.headers.get('access-control-allow-origin'))) throw Error('Mirror disallows the website origin');
        const etag = probe.headers.get('etag');
        parts.push({ url, etag: etag && !etag.startsWith('W/') ? etag : null });
      }
      if (old && old.verified <= checked && checked - old.verified < 7 * day && parts.length === old.parts?.length &&
          parts.every((part, i) => part.etag && part.etag === old.parts[i].etag && part.url === old.parts[i].url)) {
        catalog.artifacts[artifact.name] = old;
        continue;
      }
      const digest = createHash('sha256');
      let size = 0;
      for (const chunk of artifact.chunks) {
        const part = parts[chunk.index];
        const response = await request(part.url, { signal: AbortSignal.timeout(180000) });
        if (!['*', origin].includes(response.headers.get('access-control-allow-origin'))) {
          await response.body?.cancel();
          throw Error('Mirror does not grant the website cross-origin access');
        }
        const compressed = await readResponse(response, tarballLimit);
        const { payload, offset, tarSize } = decodeShardTarball(compressed, chunk);
        digest.update(payload);
        size += payload.length;
        Object.assign(part, { etag: part.etag === response.headers.get('etag') ? part.etag : null,
          compressedSize: compressed.length, compressedHash: sha256(compressed), offset, tarSize, size: chunk.size, sha256: chunk.sha256 });
      }
      if (size !== artifact.size || digest.digest('hex') !== artifact.sha256) throw Error('Reassembled installer differs');
      catalog.artifacts[artifact.name] = { size, sha256: artifact.sha256, verified: checked, parts };
    } catch (error) {
      console.warn(`${artifact.name}: ${error.message}`);
    }
  }
  return catalog;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sums = await readFile(new URL(`../changelog/${version}/SHA256SUMS`, import.meta.url), 'utf8');
  const checksums = new Map(sums.trim().split('\n').map(line => line.split(/\s+/).reverse()));
  let catalog = { version, checked: Date.now(), artifacts: {} };
  if (process.env.SCIMATE_SITE_MIRROR_ENABLED === 'true' && trust.publicKey) {
    let previous;
    try {
      const r = await fetch(new URL('mirror-downloads.json', site), { redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (r.ok) previous = JSON.parse(await readResponse(r, 512 * 1024));
    } catch { /* A missing prior deployment requires full verification. */ }
    try {
      catalog = await verifyMirror({ registry, version, publicKey: trust.publicKey, checksums, origin: new URL(site).origin, previous });
    } catch (error) { console.warn(`GitHub downloads remain available: ${error.message}`); }
  }
  await writeFile(process.argv[2], JSON.stringify(catalog) + '\n');
}
