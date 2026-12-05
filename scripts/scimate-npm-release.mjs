import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import trust from '../app/release/update-trust.json' with { type: 'json' };
import {
  activeReleaseVersion, artifactNames, checkManifest, chunkLimit, chunkVersion, desktopPackage, fetchRelease,
  isNewer, metadataLimit, packageTarballUrl, packageVersionUrl, payloadPackage, productionRegistry, readEnvelope,
  readDistTags, readResponse, RegistryError, registryResponse, releaseVersion, sha256, stableTag, tarballLimit,
} from '../source/packages/server/src/scimate-release.mjs';
import { downloadArtifact, fetchShard } from '../source/packages/desktop/src/scimate-payload.mjs';

const repository = 'git+https://github.com/ZhuYanTech/scimate-desktop.git';
const candidateTag = version => releaseVersion(version) ? `candidate-${version.replaceAll('.', '-')}` : 'candidate';
const registry = new URL(process.env.SCIMATE_NPM_FIXTURE_REGISTRY || productionRegistry);
const fixture = registry.href !== productionRegistry;
if (fixture && (registry.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(registry.hostname) ||
    registry.pathname !== '/' || registry.username || registry.password || registry.hash || registry.search)) {
  throw new Error('The npm fixture registry must be on loopback.');
}
const publicKey = fixture ? process.env.SCIMATE_NPM_FIXTURE_PUBLIC_KEY : trust.publicKey;
const publishableVersion = version => releaseVersion(version) &&
  (fixture || version === '0.1.0' || isNewer(version, '0.1.0'));
const npmEnv = { ...process.env };
delete npmEnv.SCIMATE_UPDATE_SIGNING_KEY;
const npm = (args, options = {}) => {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    stdio: 'inherit', env: npmEnv, ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${args[0]} failed (${result.status}).`);
};

async function pack(destination, pkg, payload) {
  const work = await mkdtemp(join(tmpdir(), 'scimate-npm-pack-'));
  try {
    await writeFile(join(work, 'package.json'), JSON.stringify({
      ...pkg,
      repository: { type: 'git', url: repository },
      files: payload ? ['payload.bin'] : [],
    }) + '\n');
    if (payload) await writeFile(join(work, 'payload.bin'), payload);
    npm(['pack', '--ignore-scripts', '--quiet', '--pack-destination', destination], { cwd: work });
    const archive = archivePath(destination, pkg.name, pkg.version);
    if (payload && (await stat(archive)).size > tarballLimit) throw new Error('Packed npm shard exceeds 32 MiB.');
    return archive;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function archivePath(dir, name, version) {
  return join(dir, `${name.slice(1).replace('/', '-')}-${version}.tgz`);
}

async function prepare(version, artifactDir, destination, publishedAt) {
  if (!publishableVersion(version) || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) {
    throw new Error('prepare requires a stable version and the immutable release source timestamp.');
  }
  const key = createPrivateKey({
    key: Buffer.from(process.env.SCIMATE_UPDATE_SIGNING_KEY || '', 'base64'), type: 'pkcs8', format: 'der',
  });
  if (key.asymmetricKeyType !== 'ed25519' ||
      createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') !== publicKey) {
    throw new Error('Manifest signing key does not match the configured desktop public key.');
  }
  await mkdir(destination, { recursive: true });
  if ((await readdir(destination)).length) throw new Error('Prepare into a new empty directory.');
  const artifacts = {};
  for (const [target, name] of Object.entries(artifactNames)) {
    const file = join(artifactDir, name);
    const info = await stat(file);
    if (!info.isFile() || info.size < 1 || info.size > chunkLimit * 256) throw new Error(`Invalid artifact ${name}.`);
    const digest = createHash('sha256');
    const input = await open(file, 'r');
    const chunks = [];
    try {
      for (let start = 0; start < info.size; start += chunkLimit) {
        const payload = Buffer.alloc(Math.min(chunkLimit, info.size - start));
        let offset = 0;
        while (offset < payload.length) {
          const { bytesRead } = await input.read(payload, offset, payload.length - offset, start + offset);
          if (bytesRead === 0) throw new Error(`Artifact changed while reading ${name}.`);
          offset += bytesRead;
        }
        digest.update(payload);
        const index = chunks.length;
        const pkg = { name: payloadPackage, version: chunkVersion(version, target, index) };
        await pack(destination, pkg, payload);
        chunks.push({ package: pkg.name, version: pkg.version, index, size: payload.length, sha256: sha256(payload) });
      }
    } finally {
      await input.close();
    }
    artifacts[target] = { name, size: info.size, sha256: digest.digest('hex'), chunks };
  }
  const manifest = checkManifest({ schema: 1, package: desktopPackage, version, publishedAt, artifacts }, version);
  const bytes = Buffer.from(JSON.stringify(manifest));
  const pkg = {
    name: desktopPackage, version,
    scimateRelease: { manifest: bytes.toString('base64'), signature: sign(null, bytes, key).toString('base64') },
  };
  readEnvelope(pkg, publicKey, version);
  await pack(destination, pkg);
  await writeFile(join(destination, 'envelope.json'), JSON.stringify(pkg, null, 2) + '\n');
  await writeFile(join(destination, 'SHA256SUMS.desktop'), checksums(manifest));
}

function checksums(manifest) {
  return Object.values(manifest.artifacts).map(artifact => `${artifact.sha256}  ${artifact.name}\n`).join('');
}

async function absent(fetcher) {
  try {
    return await fetcher();
  } catch (error) {
    if (error instanceof RegistryError && error.reason === 'not_found') return null;
    throw error;
  }
}

async function metadata(name, selector) {
  const url = packageVersionUrl(registry, name, selector);
  const response = await registryResponse(fetch, url, AbortSignal.timeout(15_000));
  return JSON.parse((await readResponse(response, metadataLimit)).toString('utf8'));
}

async function retry404(get) {
  for (const delay of [0, 1500, 3000, 5000, 9000, 15000]) {
    if (delay) await new Promise(done => setTimeout(done, delay));
    const result = await absent(get);
    if (result !== null) return result;
  }
  throw new Error('The published object could not be read anonymously.');
}

async function publishOnce(dir, name, version, validate) {
  const existing = await absent(() => metadata(name, version));
  if (existing === null) {
    let publishError;
    try {
      npm(['publish', archivePath(dir, name, version), '--ignore-scripts', '--access=public', '--tag=' + candidateTag(version), '--registry=' + registry]);
    } catch (error) {
      publishError = error;
    }
    try {
      await retry404(() => metadata(name, version));
    } catch (error) {
      throw publishError || error;
    }
  }
  // A retry of an immutable version only succeeds when its existing bytes match.
  await validate();
}

async function publish(dir) {
  const pkg = JSON.parse(await readFile(join(dir, 'envelope.json'), 'utf8'));
  const prepared = readEnvelope(pkg, publicKey);
  if (!publishableVersion(pkg.version)) throw new Error('Public desktop publishing starts at 0.1.0.');
  const previousTags = await readDistTags(registry);
  await readDistTags(registry, payloadPackage);
  if (pkg.version === '0.1.0') await verifyFirstPublish(dir);
  const previous = activeReleaseVersion(previousTags);
  for (const artifact of Object.values(prepared.manifest.artifacts)) {
    for (const chunk of artifact.chunks) {
      await publishOnce(dir, chunk.package, chunk.version, () => retry404(() => fetchShard({ registry, fetcher: fetch, chunk })));
    }
  }
  await publishOnce(dir, desktopPackage, pkg.version, async () => {
    const remote = await fetchRelease({ registry, selector: pkg.version, publicKey });
    if (remote.digest !== prepared.digest) throw new Error('Existing npm manifest differs from the prepared manifest.');
  });
  const after = await readDistTags(registry);
  if (after[stableTag] !== previousTags[stableTag] || activeReleaseVersion(after) !== previous) {
    throw new Error('The stable npm channel changed during candidate publication.');
  }
}

async function firstPublishFiles(dir) {
  const pkg = JSON.parse(await readFile(join(dir, 'envelope.json'), 'utf8'));
  const { manifest } = readEnvelope(pkg, publicKey, '0.1.0');
  const firstShard = manifest.artifacts['darwin-arm64-zip'].chunks[0];
  return Promise.all([firstShard.package, desktopPackage].map(async name => {
    const file = archivePath(dir, name, manifest.version);
    return { file, name, version: manifest.version, sha: sha256(await readFile(file)) };
  }));
}

async function firstPublishInstructions(dir) {
  for (const { file, sha } of await firstPublishFiles(dir)) {
    console.log(`${sha}  ${basename(file)}`);
    console.log(`npm publish "${basename(file)}" --ignore-scripts --access=public --tag=${candidateTag('0.1.0')} --registry=${registry}`);
  }
}

async function verifyFirstPublish(dir, requireInactive = false) {
  for (const { name, version, sha } of await firstPublishFiles(dir)) {
    const tags = await readDistTags(registry, name);
    if (tags[candidateTag(version)] !== version) throw new Error(`Missing approved initial candidate for ${name}.`);
    if (requireInactive && name === desktopPackage && tags[stableTag] !== undefined) {
      throw new Error('Remove the SciMate stable tag before first-publication approval.');
    }
    const response = await registryResponse(fetch, packageTarballUrl(registry, name, version), AbortSignal.timeout(180_000));
    if (sha256(await readResponse(response, tarballLimit)) !== sha) {
      throw new Error(`Initial npm tarball bytes differ from the audited archive for ${name}.`);
    }
    console.log(`Verified ${name}@${version} under ${candidateTag(version)}: ${sha}`);
    if (requireInactive && name === desktopPackage && tags.latest !== undefined) {
      console.warn('The registry reports latest, but the SciMate stable tag is absent and updates are disabled.');
    }
  }
}

async function verifyRemote(version) {
  if (!releaseVersion(version)) throw new Error('An exact stable release version is required.');
  const verified = await fetchRelease({ registry, selector: version, publicKey });
  const directory = await mkdtemp(join(tmpdir(), 'scimate-npm-verify-'));
  try {
    for (const artifact of Object.values(verified.manifest.artifacts)) {
      const artifactFile = await downloadArtifact({ registry, artifact, directory });
      await artifactFile.cleanup();
      console.log(`${artifact.sha256}  ${artifact.name}`);
    }
    return verified;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function github(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'GitHub release readback failed.');
  return result.stdout;
}

function validateAssets(version, expected) {
  const id = github(['release', 'view', `v${version}`, '--json', 'databaseId', '--jq', '.databaseId']).trim();
  return new Map(JSON.parse(github(['api', `repos/ZhuYanTech/scimate-desktop/releases/${id}/assets`]))
    .map(({ name, digest }) => {
      if (expected.has(name) && digest !== 'sha256:' + expected.get(name)) {
        throw new Error(`GitHub release asset ${name} differs from the signed manifest.`);
      }
      return [name, digest];
    }));
}

async function githubAssets(version, files) {
  if (!releaseVersion(version)) throw new Error('An exact stable release version is required.');
  const { manifest, digest } = await fetchRelease({ registry, selector: version, publicKey });
  const expected = new Map(Object.values(manifest.artifacts).map(artifact => [artifact.name, artifact.sha256]));
  const names = [...expected.keys(), 'envelope.json', 'SHA256SUMS.desktop'];
  if (files.length) {
    if (files.length !== names.length || !names.every(name => files.some(file => basename(file) === name))) {
      throw new Error('Release upload requires every expected asset, envelope and checksum file.');
    }
    for (const file of files) {
      const name = basename(file);
      if (expected.has(name)) {
        const digest = createHash('sha256');
        const stream = (await open(file, 'r')).createReadStream();
        for await (const bytes of stream) digest.update(bytes);
        if (digest.digest('hex') !== expected.get(name)) throw new Error(`Local asset ${name} differs from the signed manifest.`);
      }
    }
    const existing = validateAssets(version, expected);
    for (const file of files) {
      if (!existing.has(basename(file))) github(['release', 'upload', `v${version}`, file]);
    }
  }
  const remote = validateAssets(version, expected);
  if (!names.every(name => remote.has(name))) throw new Error('GitHub release assets are incomplete.');
  const remoteEnvelope = github(['release', 'download', `v${version}`, '--pattern', 'envelope.json', '--output', '-']);
  const remoteSums = github(['release', 'download', `v${version}`, '--pattern', 'SHA256SUMS.desktop', '--output', '-']);
  if (readEnvelope(JSON.parse(remoteEnvelope), publicKey, version).digest !== digest || remoteSums !== checksums(manifest)) {
    throw new Error('GitHub release envelope or checksum file differs from the verified npm manifest.');
  }
}

async function latest() {
  return absent(() => fetchRelease({ registry, publicKey }));
}

function setTag(tag, version) {
  if (version === null) npm(['dist-tag', 'rm', desktopPackage, tag, '--registry=' + registry]);
  else npm(['dist-tag', 'add', `${desktopPackage}@${version}`, tag, '--registry=' + registry]);
}

async function waitForTags(matches) {
  for (const delay of [0, 1500, 3000, 5000, 9000, 15000]) {
    if (delay) await new Promise(done => setTimeout(done, delay));
    if (matches(await readDistTags(registry))) return;
  }
  throw new Error('Anonymous npm channel readback did not match the requested state.');
}

async function writeChannel(version) {
  const tags = await readDistTags(registry);
  if (version !== null) {
    if (tags.latest !== version) setTag('latest', version);
    await waitForTags(tags => tags.latest === version);
    if (tags[stableTag] !== version) setTag(stableTag, version);
    await waitForTags(tags => activeReleaseVersion(tags) === version);
    return;
  }
  if (tags[stableTag] !== undefined) setTag(stableTag, null);
  await waitForTags(tags => tags[stableTag] === undefined);
  if (tags.latest !== undefined) {
    try {
      setTag('latest', null);
    } catch {
      console.warn('The registry refused to remove npm latest. The SciMate stable channel is disabled.');
    }
  }
  const after = await readDistTags(registry);
  if (after.latest !== undefined) console.warn('The registry still reports latest without an active SciMate stable channel.');
}

async function changeLatest(version, expected, withdrawal = false) {
  if (expected !== '-' && !releaseVersion(expected)) throw new Error('Supply the exact active version or - for a disabled channel.');
  const tag = activeReleaseVersion(await readDistTags(registry));
  const next = version === '-' ? null : await verifyRemote(version);
  const before = await latest();
  const previous = before?.manifest.version ?? '-';
  if (tag !== (before?.manifest.version ?? null)) throw new Error('The stable channel changed while verifying this operation.');
  if (previous !== expected) throw new Error(`Expected latest ${expected}; observed ${previous}.`);
  if (previous === version) return;
  if (!withdrawal && (!next || (before && !isNewer(version, previous)))) throw new Error('Promotion must advance latest.');
  if (withdrawal && (!before || (next && !isNewer(previous, version)))) throw new Error('Withdrawal must restore a prior verified channel or remove latest.');
  try {
    await writeChannel(next ? version : null);
    if (((await latest())?.digest ?? null) !== (next?.digest ?? null)) throw new Error('Anonymous release readback differed.');
  } catch (error) {
    try {
      await writeChannel(tag);
      if (((await latest())?.digest ?? null) !== (before?.digest ?? null)) throw new Error('Prior release readback differed.');
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], 'Channel operation failed and automatic recovery could not be verified.');
    }
    throw error;
  }
  console.log(`Verified SciMate stable channel changed from ${previous} to ${version}.`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'prepare' && args.length === 4) await prepare(args[0], resolve(args[1]), resolve(args[2]), args[3]);
else if (command === 'publish' && args.length === 1) await publish(resolve(args[0]));
else if (command === 'verify' && args.length === 1) await verifyRemote(args[0]);
else if (command === 'promote' && args.length === 2) await changeLatest(args[0], args[1]);
else if (command === 'withdraw' && args.length === 2) await changeLatest(args[0], args[1], true);
else if (command === 'first-publish' && args.length === 1) await firstPublishInstructions(resolve(args[0]));
else if (command === 'verify-first-publish' && args.length === 1) await verifyFirstPublish(resolve(args[0]), true);
else if (command === 'github-assets' && args.length >= 1 && !fixture) await githubAssets(args[0], args.slice(1).map(file => resolve(file)));
else throw new Error('Usage: prepare VERSION ARTIFACTS OUTPUT COMMIT_TIME | first-publish OUTPUT | verify-first-publish OUTPUT | publish OUTPUT | verify VERSION | promote VERSION EXPECTED_ACTIVE | withdraw VERSION_OR_DASH EXPECTED_ACTIVE | github-assets VERSION [FILES]');
