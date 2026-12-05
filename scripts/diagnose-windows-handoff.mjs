import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') throw new Error('Disposable Windows runner required.');
const root = await mkdtemp(join(tmpdir(), 'scimate-handoff-'));
const evidence = resolve('handoff-evidence');
const exe = resolve(process.argv[2]);
const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const install = join(root, 'app profile with spaces', 'updates with spaces');
await mkdir(install, { recursive: true });
await mkdir(evidence);
const target = join(install, 'scimate-desktop-win32-x64.exe');
await copyFile(join(process.env.SystemRoot, 'System32', 'whoami.exe'), target);
const command = `
$ErrorActionPreference = 'Stop'
try {
  Add-Content -LiteralPath $env:HANDOFF_TRACE -Value "PowerShell PID $PID before Wait-Process"
  Wait-Process -Id $env:SCIMATE_INSTALLER_PARENT -ErrorAction SilentlyContinue
  Add-Content -LiteralPath $env:HANDOFF_TRACE -Value 'Old Electron PID is gone'
  $installer = Start-Process -FilePath $env:SCIMATE_INSTALLER_FILE -ArgumentList '--updated --force-run' -PassThru
  Add-Content -LiteralPath $env:HANDOFF_TRACE -Value "Started native target PID $($installer.Id)"
  $installer.WaitForExit()
  Add-Content -LiteralPath $env:HANDOFF_TRACE -Value "Native target exit $($installer.ExitCode) (test program rejects installer flags)"
} catch {
  Add-Content -LiteralPath $env:HANDOFF_TRACE -Value ($_ | Out-String)
  exit 1
}
`;
const harness = join(root, 'probe.cjs');
await writeFile(harness, `
  const { app } = require('electron');
  const { appendFileSync, openSync } = require('node:fs');
  const { spawn } = require('node:child_process');
  const { dirname } = require('node:path');
  app.setPath('userData', process.env.HANDOFF_APP_PROFILE);
  const log = line => appendFileSync(process.env.HANDOFF_PARENT_LOG, line + '\\n');
  let quitPass = 0;
  app.on('will-quit', event => {
    if (++quitPass === 1) {
      log('first will-quit, simulate async server stop');
      event.preventDefault();
      setTimeout(() => app.quit(), 50);
      return;
    }
    log('final will-quit, old PID: ' + process.pid);
    const env = { ...process.env, SCIMATE_INSTALLER_PARENT: String(process.pid) };
    const opts = { cwd: dirname(env.SCIMATE_INSTALLER_FILE), detached: env.HANDOFF_DETACHED === '1', stdio: 'ignore', windowsHide: env.HANDOFF_HIDE === '1', env };
    if (env.HANDOFF_CAPTURE === '1') {
      const fd = openSync(env.HANDOFF_STDERR, 'a');
      opts.stdio = ['ignore', fd, fd];
    }
    try {
      const flags = env.HANDOFF_INPUT_NONE === '1' ? ['-InputFormat', 'None'] : [];
      const child = spawn(env.HANDOFF_POWERSHELL, ['-NoProfile', '-NonInteractive', ...flags, '-EncodedCommand', env.HANDOFF_COMMAND], opts);
      log('spawn returned PID: ' + child.pid);
      child.on('error', error => log('spawn error: ' + error.stack));
      child.on('exit', (code, signal) => log('launcher early exit: ' + JSON.stringify({code, signal})));
      child.unref();
    } catch (error) {
      log('synchronous error: ' + error.stack);
    }
    if (env.HANDOFF_CAPTURE === '1' && quitPass === 2) {
      event.preventDefault();
      setTimeout(() => app.exit(), 1400);
    }
  });
  app.whenReady().then(() => app.quit());
`);
const modes = [
  ['detached-hidden', true, true, false],
  ['detached-visible', true, false, false],
  ['attached-hidden', false, true, false],
  ['attached-visible', false, false, false],
  ['detached-input-none', true, true, true],
  ['attached-input-none', false, true, true],
];
await Promise.all(modes.map(async ([mode, detached, hide, inputNone]) => {
  const parent = join(evidence, mode + '-parent.txt');
  const child = join(evidence, mode + '-trace.txt');
  const stderr = join(evidence, mode + '-stderr.txt');
  const proc = spawn(exe, [harness], {
    cwd: root, stdio: 'inherit', windowsHide: true, env: {
      ...process.env, HANDOFF_CAPTURE: '1', HANDOFF_PARENT_LOG: parent,
      HANDOFF_APP_PROFILE: join(root, mode), HANDOFF_DETACHED: detached ? '1' : '0',
      HANDOFF_HIDE: hide ? '1' : '0', HANDOFF_INPUT_NONE: inputNone ? '1' : '0',
      HANDOFF_TRACE: child, HANDOFF_STDERR: stderr, HANDOFF_POWERSHELL: powershell,
      HANDOFF_COMMAND: Buffer.from(command, 'utf16le').toString('base64'), SCIMATE_INSTALLER_FILE: target,
    },
  });
  const result = await new Promise((done, fail) => {
    proc.once('exit', (code, signal) => done({code, signal}));
    proc.once('error', fail);
  });
  console.log(mode, 'electron exit', JSON.stringify(result));
  const deadline = Date.now() + 11_000;
  while (Date.now() < deadline) {
    if (existsSync(child) && (await readFile(child, 'utf8')).includes('Native target exit')) break;
    await sleep(200);
  }
  for (const file of [parent, child, stderr]) console.log(file, existsSync(file) ? await readFile(file, 'utf8') : '(absent)');
 }));
