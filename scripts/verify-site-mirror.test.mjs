import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { artifactNames, chunkLimit, chunkVersion, desktopPackage, payloadPackage, packageTarballUrl, packageVersionUrl, sha256 } from '../source/packages/server/src/scimate-release.mjs';
import { saveInstaller } from '../website/assets/mirror-downloads.mjs';
import { verifyMirror } from './verify-site-mirror.mjs';

const registry = 'https://mirrors.huaweicloud.com/repository/npm/';
const version = '0.1.0';
const origin = 'https://zhuyantech.github.io';

test('a missing, corrupt, or cross-origin-blocked shard falls back independently and a synchronized release can be saved', async t => {
  const work = await mkdtemp(join(tmpdir(), 'site-npm-shards-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const pkgDir = join(work, 'package');
  await mkdir(pkgDir);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const manifest = { schema: 1, package: desktopPackage, version, publishedAt: new Date().toISOString(), artifacts: {} };
  const urls = new Map();
  const originals = new Map();
  for (const [target, name] of Object.entries(artifactNames)) {
    const data = target === 'win32-x64-nsis' ? randomBytes(chunkLimit + 900) : Buffer.from(name);
    originals.set(name, sha256(data));
    const chunks = [];
    for (let offset = 0; offset < data.length; offset += chunkLimit) {
      const bytes = data.subarray(offset, offset + chunkLimit);
      const index = chunks.length;
      const exact = chunkVersion(version, target, index);
      await writeFile(join(pkgDir, 'package.json'), JSON.stringify({ name: payloadPackage, version: exact }));
      await writeFile(join(pkgDir, 'payload.bin'), bytes);
      const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', work], { cwd: pkgDir }));
      urls.set(packageTarballUrl(registry, payloadPackage, exact).href, await readFile(join(work, filename)));
      chunks.push({ package: payloadPackage, version: exact, index, size: bytes.length, sha256: sha256(bytes) });
    }
    manifest.artifacts[target] = { name, size: data.length, sha256: sha256(data), chunks };
  }
  const bytes = Buffer.from(JSON.stringify(manifest));
  const envelope = { name: desktopPackage, version, scimateRelease: { manifest: bytes.toString('base64'), signature: sign(null, bytes, privateKey).toString('base64') } };
  const metadataUrl = packageVersionUrl(registry, desktopPackage, version).href;
  const win = manifest.artifacts['win32-x64-nsis'];
  const last = packageTarballUrl(registry, payloadPackage, win.chunks[1].version).href;
  let failure = 'missing';
  async function fetcher(url, opts) {
    if (url === metadataUrl) return Response.json(envelope);
    if (!urls.has(url) || (url === last && failure === 'missing')) return new Response(null, { status: 404 });
    const headers = { 'access-control-allow-origin': failure === 'cors' && url === last ? 'https://other.example' : '*', etag: '"v1"' };
    const content = failure === 'corrupt' && url === last ? Buffer.from('broken') : urls.get(url);
    return new Response(opts.method === 'HEAD' ? null : content, { headers });
  }
  const config = { registry, version, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), checksums: originals, origin, fetcher };
  for (failure of ['missing', 'corrupt', 'cors']) {
    const { artifacts } = await verifyMirror(config);
    assert.equal(artifacts[win.name], undefined);
    assert.equal(Object.keys(artifacts).length, 5);
  }
  failure = null;
  const catalog = await verifyMirror(config);
  failure = 'cors';
  assert.equal((await verifyMirror({ ...config, previous: catalog })).artifacts[win.name], undefined);
  failure = null;
  const ready = catalog.artifacts[win.name];
  assert.equal(ready.sha256, originals.get(win.name));
  let aborted = false;
  let closed = false;
  let saved = [];
  const handle = { createWritable: async () => ({ write: async bytes => saved.push(bytes), close: async () => { closed = true; }, abort: async () => { saved = []; aborted = true; } }) };
  await saveInstaller(ready, handle, () => {}, fetcher);
  assert.equal(sha256(Buffer.concat(saved)), originals.get(win.name));
  assert.ok(closed);
  for (failure of ['missing', 'corrupt']) {
    closed = false; aborted = false; saved = [];
    await assert.rejects(saveInstaller(ready, handle, () => {}, fetcher));
    assert.ok(aborted && !closed && !saved.length);
  }
  await assert.rejects(verifyMirror({ ...config, publicKey: generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }));
});
