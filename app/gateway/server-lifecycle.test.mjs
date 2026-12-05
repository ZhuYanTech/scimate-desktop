import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('./server.mjs', import.meta.url));
const host = '127.0.0.1';
async function listener(port = 0) {
  const server = createServer();
  await once(server.listen(port, host), 'listening');
  return server;
}
const close = server => new Promise(resolve => server.close(resolve));

async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'scimate-lifecycle-'));
  const cleanups = [];
  t.after(async () => {
    try { await Promise.all(cleanups.map(stop => stop())); }
    finally { rmSync(home, {recursive:true, force:true}); }
  });
  const publicSocket = await listener();
  const nativeSocket = await listener();
  const port = publicSocket.address().port;
  const nativePort = nativeSocket.address().port;
  await Promise.all([close(publicSocket), close(nativeSocket)]);
  function launch(args = [], nodeArgs = []) {
    const child = spawn(process.execPath, [...nodeArgs, entry, ...args], {
      env:{HOME:home, PATH:process.env.PATH, TEAM_DATA_DIR:home, TEAM_PORT:String(port), TEAM_NATIVE_PORT:String(nativePort)},
      stdio:['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { output += chunk; });
    const exited = once(child, 'exit');
    cleanups.push(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exited;
    });
    async function waitFor(text) {
      const deadline = Date.now() + 100_000;
      while (!output.includes(text)) {
        if (child.exitCode !== null || child.signalCode || Date.now() > deadline) assert.fail(output);
        await delay(50);
      }
    }
    async function exitCode(timeout = 12_000) {
      const [code, signal] = await Promise.race([
        exited,
        delay(timeout, null, {ref:false}).then(() => { throw new Error(`Gateway did not exit: ${output}`); }),
      ]);
      assert.equal(signal, null, output);
      return code;
    }
    return {child, waitFor, exitCode, output:() => output};
  }
  async function portsReleased() {
    for (const p of [port, nativePort]) await close(await listener(p));
  }
  return {home, port, nativePort, launch, portsReleased, origin:`http://localhost:${port}`};
}

test('an occupied public port fails before the native backend starts', async t => {
  const f = await fixture(t);
  const incumbent = await listener(f.port);
  try {
    const gateway = f.launch();
    assert.equal(await gateway.exitCode(), 1);
    assert.match(gateway.output(), /EADDRINUSE/);
    assert.doesNotMatch(gateway.output(), /backend \(/);
    assert.equal(existsSync(join(f.home, 'native-penguin')), false);
  } finally { await close(incumbent); }
  await f.portsReleased();
});

test('SIGTERM while the backend is starting cancels startup', async t => {
  const f = await fixture(t);
  const gateway = f.launch();
  await gateway.waitFor('backend (');
  gateway.child.kill('SIGTERM');
  assert.equal(await gateway.exitCode(), 0);
  await f.portsReleased();
});

test('--open reuses the running installation and opens its saved claim URL', async t => {
  const f = await fixture(t);
  const original = f.launch();
  await original.waitFor(`${f.origin}/`);
  // Intercept only the OS browser launch in this second process.
  const stub = `import cp from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    import {writeFileSync} from 'node:fs';
    cp.execFile = (file, [url], done) => {
      if (file !== '/usr/bin/open') throw new Error(file);
      writeFileSync(process.env.HOME + '/opened', url);
      done(null, '', '');
    };
    syncBuiltinESMExports();`;
  const second = f.launch(['--open'], ['--import', `data:text/javascript,${encodeURIComponent(stub)}`]);
  assert.equal(await second.exitCode(), 0, second.output());
  assert.doesNotMatch(second.output(), /backend \(/);
  const opened = readFileSync(join(f.home, 'opened'), 'utf8');
  assert.ok(opened.startsWith(`${f.origin}/api/auth/claim?token=`));
  assert.ok(readFileSync(join(f.home, '首次设置.md'), 'utf8').includes(`](${opened})`));
  original.child.kill('SIGTERM');
  assert.equal(await original.exitCode(), 0);
  await f.portsReleased();
});

for (const mode of ['service death', 'supervisor death', 'dev SIGTERM', 'dev service death']) {
  test(mode, async t => {
    const f = await fixture(t);
    const development = mode.startsWith('dev ');
    const normalShutdown = mode === 'dev SIGTERM';
    const gateway = f.launch(development ? ['--dev'] : []);
    await gateway.waitFor(`${f.origin}/`);
    const install = await fetch(`${f.origin}/api/install`).then(r => r.json());
    assert.ok(install.installId);
    const root = join(f.home, 'native-penguin');
    const {pid, port} = JSON.parse(readFileSync(join(root, 'server.lock')));
    assert.equal(port, f.nativePort);
    if (normalShutdown) {
      const client = await fetch(`${f.origin}/@vite/client`);
      assert.match(await client.text(), /vite-hmr/);
      const hmr = new WebSocket(`ws://localhost:${f.port}/__scimate_hmr`, 'vite-hmr');
      await once(hmr, 'open', {signal:AbortSignal.timeout(5000)});
      gateway.child.kill('SIGTERM');
    } else if (mode === 'supervisor death') {
      const supervisor = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)]).toString().trim());
      assert.equal(Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(supervisor)]).toString().trim()), gateway.child.pid);
      process.kill(supervisor, 'SIGKILL');
    } else {
      process.kill(pid, 'SIGKILL');
    }
    assert.equal(await gateway.exitCode(development ? 25_000 : 12_000), normalShutdown ? 0 : 1, gateway.output());
    if (mode === 'dev service death') assert.match(gateway.output(), /开发后端已停止/);
    await f.portsReleased();
    assert.throws(() => process.kill(pid, 0), {code:'ESRCH'});
  });
}
