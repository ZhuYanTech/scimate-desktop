import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const { platform, arch } = process;
const out = resolve('source/packages/desktop/out');
const earlier = process.argv[2] && resolve(process.argv[2]);
const scratch = mkdtempSync(join(tmpdir(), 'scimate-candidate-'));
const profile = join(scratch, 'profile');
const program = join(scratch, 'program');
mkdirSync(program);
const product = 'Zhuyan SciMate';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { timeout: 240_000, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${basename(command)} exited with ${result.signal ?? result.status}`);
  return result.stdout;
}

function install(directory, upgrade = false) {
  if (platform === 'darwin') {
    const mount = join(scratch, 'mounted');
    run('hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mount,
      join(directory, `scimate-desktop-darwin-${arch}.dmg`)]);
    const bundle = join(program, `${product}.app`);
    try {
      const staged = join(scratch, `staged-${product}.app`);
      run('ditto', [join(mount, `${product}.app`), staged]);
      if (upgrade) renameSync(bundle, join(scratch, `previous-${product}.app`));
      renameSync(staged, bundle);
    } finally {
      run('hdiutil', ['detach', mount]);
    }
    run('codesign', ['--verify', '--deep', '--strict', bundle]);
    return { executable: join(bundle, 'Contents', 'MacOS', product), args: [] };
  }
  if (platform === 'win32') {
    run(join(directory, 'scimate-desktop-win32-x64.exe'), [...(upgrade ? ['--updated'] : []), '/S', `/D=${program}`]);
    return { executable: join(program, `${product}.exe`), args: [] };
  }
  const name = readdirSync(directory).find((file) => file.endsWith('.AppImage'));
  assert(name, 'AppImage is missing');
  const installed = join(program, name);
  const staged = join(scratch, name);
  copyFileSync(join(directory, name), staged);
  run('chmod', ['+x', staged]);
  renameSync(staged, installed);
  return { executable: 'xvfb-run', args: ['-a', installed, '--no-sandbox'] };
}

const launch = ({ executable, args }) => {
  const stdout = run(executable, args, {
    cwd: scratch,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      APPIMAGE_EXTRACT_AND_RUN: '1',
      PENGUIN_DESKTOP_SMOKE: '1',
      SCIMATE_DESKTOP_DIR: profile,
    },
  });
  const line = stdout.split(/\r?\n/).find((text) => text.startsWith('DESKTOP-SMOKE-RESULT '));
  assert(line, 'The installed application produced no desktop smoke result');
  const result = JSON.parse(line.slice('DESKTOP-SMOKE-RESULT '.length));
  assert.equal(result.embedded, true);
  assert.equal(result.session?.status, 200);
  assert.equal(result.session?.via, 'desktop');
  assert.match(result.title, /Zhuyan SciMate/);
  assert(!existsSync(join(profile, 'data', 'server.lock')), 'The native lock survived a clean exit');
  console.log(line);
  return result;
};

async function checkClosed(origin) {
  const open = await new Promise((resolve) => {
    const socket = connect(Number(origin.port), '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
  assert.equal(open, false, 'The desktop gateway survived a clean exit');
}

const installIdPath = join(profile, 'data', 'install-id');
const firstInstaller = install(earlier || out);
const first = launch(firstInstaller);
await checkClosed(new URL(first.origin));
const installId = readFileSync(installIdPath, 'utf8').trim();
assert(installId);
const second = launch(earlier ? install(out, true) : firstInstaller);
await checkClosed(new URL(second.origin));
assert.equal(readFileSync(installIdPath, 'utf8').trim(), installId);
if (earlier) {
  assert.equal(first.version, '0.1.0');
  assert.equal(second.version, '0.1.1');
  console.log('Installed 0.1.0 and upgraded to 0.1.1 in the same isolated installation and profile.');
} else {
  console.log('Candidate installer opened twice with the same isolated data and released its port.');
}
