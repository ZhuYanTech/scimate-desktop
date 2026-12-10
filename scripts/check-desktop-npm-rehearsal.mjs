import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { mintApiToken } from '../source/packages/server/dist/auth-token.js';
import {
  artifactNames, chunkLimit, chunkVersion, desktopPackage, payloadPackage, packageTarballUrl, readEnvelope,
  sha256, stableTag, updateArtifact,
} from '../source/packages/server/src/scimate-release.mjs';

assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Run this test on a disposable GitHub Actions runner');
assert.equal(process.env.SCIMATE_REHEARSAL_RUNNER, 'github-hosted');
const { platform, arch } = process;
const win = platform === 'win32';
const mac = platform === 'darwin';
const desktop = resolve('source/packages/desktop');
const scratch = await mkdtemp(join(tmpdir(), 'scimate-npm-test-'));
const profile = win ? join(process.env.APPDATA, 'Zhuyan SciMate Update Fixture') : join(scratch, 'profile');
const data = join(profile, 'data');
const output = join(desktop, 'out');
const dist = join(desktop, 'dist');
const shell = win ? 'bash.exe' : 'bash';
const settings = join(scratch, 'test-build.json');
const windowsEvidence = resolve('windows-npm-evidence');
const target = updateArtifact(platform, arch);
const version = '0.1.1';
const product = 'Zhuyan SciMate';
const project = { projectId: 'npm_upgrade_proof', name: 'SciMate npm upgrade data proof' };
const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
let mode = 'bad-signature';
let gate;
let envelope;
let corrupt;
let requests = new Set();
const tarballs = new Map();
const registry = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (path === '/-/package/' + desktopPackage + '/dist-tags') {
    if (gate) await gate;
    return res.end(JSON.stringify({ latest: version, [stableTag]: version }));
  }
  if (path === '/' + desktopPackage + '/' + version) {
    return res.end(JSON.stringify(mode === 'bad-signature' ? corrupt : envelope));
  }
  const file = tarballs.get(path);
  if (!file || (mode === 'missing' && path === tarballs.keys().next().value)) return res.writeHead(404).end();
  requests.add(path);
  res.writeHead(200, { 'Content-Length': file.size });
  createReadStream(file.path).pipe(res);
});
await new Promise((done, fail) => registry.once('error', fail).listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + registry.address().port + '/';

function run(file, args, options = {}) {
  const result = spawnSync(file, args, { stdio: 'inherit', timeout: 240_000, ...options });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, file + ' failed: ' + (result.signal ?? result.status));
  return result.stdout;
}

function powershellArgs(action, file = 'unused') {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File',
    'scripts/check-desktop-test-authenticode.ps1', '-Action', action, '-Target', file, '-Scratch', scratch];
}

function powershell(action, file) {
  return run('powershell.exe', powershellArgs(action, file));
}

async function hash(file) {
  const value = createHash('sha256');
  for await (const bytes of createReadStream(file)) value.update(bytes);
  return value.digest('hex');
}

const prepared = ['app-catalog', 'system-app-catalog', 'install-image.gz', 'PenguinHarness-LICENSE',
  'PenguinHarness-THIRD-PARTY-NOTICES.md', 'SciMate-NOTICE.md'];
async function build(buildVersion) {
  await writeFile(settings, JSON.stringify({ version: buildVersion, registry: origin, publicKey }));
  const env = { ...process.env, SCIMATE_DESKTOP_BUILD: '1', SCIMATE_DESKTOP_KIND: 'fixture', SCIMATE_DESKTOP_FIXTURE: settings };
  const pnpm = resolve('penguin-local/node_modules/pnpm/bin/pnpm.mjs');
  run(process.execPath, [pnpm, '--dir', desktop, 'build'], { env });
  for (const name of prepared) await cp(join(scratch, 'prepared', name), join(dist, name), { recursive: true });
  await rm(output, { recursive: true, force: true });
  // The Intel Mac updater consumes the full ZIP. Standard CI already shipped its DMG.
  run(shell, ['scripts/build-desktop.sh', 'pack'], { env: mac ? { ...env, CI: 'false' } : env });
  const file = join(scratch, buildVersion + '-' + artifactNames[target]);
  await copyFile(join(output, artifactNames[target]), file);
  return { file, gateway: await hash(join(dist, 'gateway.js')) };
}

async function releaseArtifact(file) {
  const npmRoot = run(shell, ['-c', 'npm root --global'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  const nodeDir = dirname(process.execPath);
  const npmCli = [npmRoot, join(nodeDir, 'node_modules'), join(nodeDir, '..', 'lib', 'node_modules')]
    .map(directory => join(directory, 'npm', 'bin', 'npm-cli.js')).find(existsSync);
  assert(npmCli, 'Could not locate npm bundled with the runner Node');
  const shards = join(scratch, 'shards');
  const packageDir = join(scratch, 'npm-package');
  await mkdir(shards);
  await mkdir(packageDir);
  const size = (await stat(file)).size;
  const input = await open(file);
  const chunks = [];
  try {
    for (let offset = 0; offset < size; offset += chunkLimit) {
      const index = chunks.length;
      const chunk = Buffer.alloc(Math.min(chunkLimit, size - offset));
      let filled = 0;
      while (filled < chunk.length) {
        const { bytesRead } = await input.read(chunk, filled, chunk.length - filled, offset + filled);
        assert(bytesRead);
        filled += bytesRead;
      }
      const key = chunkVersion(version, target, index);
      await writeFile(join(packageDir, 'package.json'), JSON.stringify({ name: payloadPackage, version: key, files: ['payload.bin'] }));
      await writeFile(join(packageDir, 'payload.bin'), chunk);
      run(process.execPath, [npmCli, 'pack', '--ignore-scripts', '--quiet', '--pack-destination', shards], { cwd: packageDir });
      const path = join(shards, 'zhuyan-tech-scimate-desktop-payload-' + key + '.tgz');
      const url = packageTarballUrl(origin, payloadPackage, key).pathname;
      tarballs.set(url, { path, size: (await stat(path)).size });
      chunks.push({ package: payloadPackage, version: key, index, size: chunk.length, sha256: sha256(chunk) });
    }
  } finally {
    await input.close();
  }
  const marker = sha256(Buffer.alloc(1));
  const verified = { name: artifactNames[target], size, sha256: await hash(file), chunks };
  const artifacts = Object.fromEntries(Object.entries(artifactNames).map(([id, name]) => [id,
    id === target ? verified : { name, size: 1, sha256: marker, chunks: [
      { package: payloadPackage, version: chunkVersion(version, id, 0), index: 0, size: 1, sha256: marker },
    ] },
  ]));
  const manifest = Buffer.from(JSON.stringify({ schema: 1, package: desktopPackage, version, publishedAt: '2026-12-05T00:00:00Z', artifacts }));
  const signature = sign(null, manifest, keys.privateKey);
  envelope = { name: desktopPackage, version, scimateRelease: { manifest: manifest.toString('base64'), signature: signature.toString('base64') } };
  readEnvelope(envelope, publicKey, version);
  signature[0] ^= 1;
  corrupt = { ...envelope, scimateRelease: { ...envelope.scimateRelease, signature: signature.toString('base64') } };
  return verified;
}

async function until(check, message, milliseconds = 45_000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(200);
  }
  throw new Error(message);
}

function launch(file) {
  const app = spawn(file, platform === 'linux' ? ['--no-sandbox'] : [], {
    cwd: scratch,
    env: { ...process.env, SCIMATE_DESKTOP_DIR: profile, SCIMATE_DESKTOP_UPDATE_PROBE: '1', APPIMAGE_EXTRACT_AND_RUN: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let probe = '';
  app.stdout.on('data', bytes => { probe += bytes; process.stdout.write(bytes); });
  app.stderr.pipe(process.stderr);
  const done = new Promise((resolve, reject) => {
    app.once('error', reject);
    app.once('exit', code => resolve({ code, probe }));
  });
  return { app, done };
}

function holdRegistry() {
  let release;
  gate = new Promise(done => { release = done; });
  return () => { gate = null; release(); };
}

async function gateway(expected, oldPid) {
  return until(async () => {
    try {
      const port = Number(await readFile(join(profile, 'server-port'), 'utf8'));
      const { pid } = JSON.parse(await readFile(join(data, 'server.lock'), 'utf8'));
      if (!port || pid === oldPid) return null;
      const auth = mintApiToken(data, { userId: 'admin', ttlMs: 60_000, via: 'desktop' });
      if (auth.outcome !== 'minted') return null;
      const endpoint = 'http://localhost:' + port;
      const request = async (path, body, timeoutMs = 30_000) => {
        const response = await fetch(endpoint + path, { method: body ? 'POST' : 'GET',
          headers: { cookie: 'team_penguin_session=' + auth.token, origin: endpoint, 'content-type': 'application/json' },
          body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
        assert(response.ok, path + ' returned HTTP ' + response.status);
        return response.json();
      };
      if ((await request('/api/version', undefined, 3000)).version !== expected) return null;
      return { pid, request };
    } catch {
      return null;
    }
  }, 'Desktop gateway did not reach version ' + expected, 95_000);
}

async function waitExit(child, message) {
  return until(async () => child.app.exitCode !== null && child.done, message, 100_000);
}

let installed;
let programIdentity;
try {
  await mkdir(join(scratch, 'prepared'));
  await mkdir(profile, { recursive: false });
  if (win) await mkdir(windowsEvidence);
  for (const name of prepared) await cp(join(dist, name), join(scratch, 'prepared', name), { recursive: true });
  if (win) powershell('init');
  const base = await build('0.1.0');
  const next = await build(version);
  if (win) powershell('sign', next.file);
  const released = await releaseArtifact(next.file);
  const baseSha256 = await hash(base.file);
  console.log('NPM-INPUT ' + JSON.stringify({ target, baseSha256, updateSha256: released.sha256, shards: released.chunks.length }));
  if (win) {
    await writeFile(join(windowsEvidence, 'signed-manifest.json'), JSON.stringify(envelope, null, 2) + '\n');
    await writeFile(join(windowsEvidence, 'ed25519-public-key.txt'), publicKey + '\n');
    await copyFile(next.file, join(windowsEvidence, 'scimate-desktop-win32-x64-test-update.exe'));
  }

  if (mac) {
    run('/usr/bin/ditto', ['-x', '-k', base.file, scratch]);
    const bundle = join(scratch, product + '.app');
    installed = join(bundle, 'Contents', 'MacOS', product);
    programIdentity = join(bundle, 'Contents', 'Resources', 'app', 'dist', 'gateway.js');
  } else if (win) {
    const program = join(scratch, 'program');
    await mkdir(program);
    run(base.file, ['/S', '/currentuser', '/D=' + program]);
    installed = join(program, product + '.exe');
    programIdentity = join(program, 'resources', 'app', 'dist', 'gateway.js');
  } else {
    installed = base.file;
    programIdentity = base.file;
  }
  const original = await hash(programIdentity);
  assert.equal(original, platform === 'linux' ? baseSha256 : base.gateway);
  const releaseGate = holdRegistry();
  const invalid = launch(installed);
  let identity;
  let first;
  try {
    first = await gateway('0.1.0');
    await first.request('/api/projects', project);
    identity = (await readFile(join(data, 'install-id'), 'utf8')).trim();
    assert(identity);
  } finally {
    releaseGate();
  }
  const rejected = await waitExit(invalid, 'Bad-signature candidate did not exit');
  assert.equal(rejected.code, 0);
  assert.match(rejected.probe, /manifest could not be verified/);
  assert.equal(await hash(programIdentity), original);
  assert.equal(requests.size, 0);

  mode = 'missing';
  const missing = await waitExit(launch(installed), 'Missing-shard candidate did not exit');
  assert.equal(missing.code, 0);
  assert.match(missing.probe, /release or shard was not found/);
  assert.equal(await hash(programIdentity), original);
  console.log('Both invalid manifest signature and missing shard preserved the original installed bytes.');

  mode = 'normal';
  requests = new Set();
  const releaseOld = holdRegistry();
  const upgrading = launch(installed);
  const installerObserver = win ? spawn('powershell.exe', powershellArgs('observe-installer', profile), {
    stdio: 'inherit', windowsHide: true,
  }) : null;
  const observedInstaller = installerObserver && new Promise(done => {
    installerObserver.once('exit', code => done({ code }));
    installerObserver.once('error', error => done({ error }));
  });
  let old;
  try {
    old = await gateway('0.1.0');
  } finally {
    releaseOld();
  }
  const completed = await waitExit(upgrading, 'The update process did not exit into its native replacement');
  assert.equal(completed.code, 0);
  assert.match(completed.probe, /"state":"downloaded"/);
  assert.equal(requests.size, released.chunks.length);

  const releaseNew = holdRegistry();
  try {
    const restarted = await gateway(version, old.pid);
    const { projects } = await restarted.request('/api/projects');
    assert.deepEqual(projects.find(row => row.projectId === project.projectId)?.name, project.name);
    assert.equal((await readFile(join(data, 'install-id'), 'utf8')).trim(), identity);
    const expected = platform === 'linux' ? released.sha256 : next.gateway;
    assert.equal(await hash(programIdentity), expected);
    assert.notEqual(expected, original);
    if (observedInstaller) assert.deepEqual(await observedInstaller, { code: 0 });
    const result = { platform, arch, version, projectId: project.projectId,
      installIdPreserved: true, oldServerPid: old.pid, newServerPid: restarted.pid, shards: released.chunks.length,
      baseSha256, updateSha256: released.sha256 };
    console.log('NPM-UPGRADE-PASS ' + JSON.stringify(result));
    if (win) await writeFile(join(windowsEvidence, 'upgrade-result.json'), JSON.stringify(result, null, 2) + '\n');
  } finally {
    if (installerObserver?.exitCode === null) installerObserver.kill();
    releaseNew();
  }
  if (!win) await until(() => !existsSync(join(data, 'server.lock')), 'Updated application did not release its data lock');
} finally {
  registry.closeAllConnections();
  registry.close();
  if (win) {
    const log = join(profile, 'logs', 'desktop.log');
    if (existsSync(log)) {
      const events = (await readFile(log, 'utf8')).split(/\r?\n/).filter(line =>
        /\[updater\]|starting \(Electron|Received desktop-shutdown|server exited/.test(line));
      await writeFile(join(windowsEvidence, 'desktop-handoff.txt'), events.join('\n') + '\n');
    }
    if (existsSync(join(scratch, 'authenticode-test-thumbprint'))) powershell('cleanup');
  }
}
