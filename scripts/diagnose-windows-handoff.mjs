import { spawn, spawnSync } from 'node:child_process';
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
const simple = "[System.IO.File]::WriteAllText($env:HANDOFF_TRACE, 'PowerShell entered the script')";
const file = join(root, 'launch.ps1');
await writeFile(file, command, 'utf8');
const runnerTrace = join(evidence, 'standalone-powershell.txt');
const standalone = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(simple, 'utf16le').toString('base64')], {
  cwd: install, windowsHide: true, timeout: 9_000, encoding: 'utf8', env: {...process.env, HANDOFF_TRACE: runnerTrace},
});
console.log('standalone', standalone.status, standalone.error?.message ?? '', standalone.stderr, existsSync(runnerTrace));
const harness = join(root, 'probe.cjs');
await writeFile(harness, `
  const { app } = require('electron');
  const { appendFileSync, openSync } = require('node:fs');
  const { spawn } = require('node:child_process');
  const { dirname } = require('node:path');
  app.setPath('userData', process.env.HANDOFF_APP_PROFILE);
  const log = line => appendFileSync(process.env.HANDOFF_PARENT_LOG, line + '\\n');
  function launch() {
    const env = { ...process.env, SCIMATE_INSTALLER_PARENT: String(process.pid) };
    const fd = openSync(env.HANDOFF_STDERR, 'a');
    const opts = { cwd: dirname(env.SCIMATE_INSTALLER_FILE), detached: true, stdio: ['ignore', fd, fd], windowsHide: true, env };
    const file = env.HANDOFF_MODE === 'direct' ? env.SCIMATE_INSTALLER_FILE : env.HANDOFF_POWERSHELL;
    const flags = ['-NoProfile', '-NonInteractive', '-InputFormat', 'None'];
    const args = env.HANDOFF_MODE === 'direct' ? [] : env.HANDOFF_MODE === 'script-file'
      ? [...flags, '-ExecutionPolicy', 'RemoteSigned', '-File', env.HANDOFF_SCRIPT]
      : [...flags, '-EncodedCommand', env.HANDOFF_COMMAND];
    const child = spawn(file, args, opts);
    log('spawn returned PID: ' + child.pid);
    child.on('spawn', () => log('emitted spawn for PID: ' + child.pid));
    child.on('error', error => log('spawn error: ' + error.stack));
    child.on('exit', (code, signal) => log('launcher exit: ' + JSON.stringify({code, signal})));
    child.unref();
  }
  let quitPass = 0;
  app.on('will-quit', event => {
    if (++quitPass === 1) {
      log('first will-quit, simulate async server stop');
      event.preventDefault();
      setTimeout(() => app.quit(), 50);
      return;
    }
    log('final will-quit, old PID: ' + process.pid);
    if (process.env.HANDOFF_MODE === 'early') return;
    launch();
    event.preventDefault();
    setTimeout(() => app.exit(), 6000);
  });
  app.whenReady().then(() => {
    if (process.env.HANDOFF_MODE === 'early') {
      launch();
      setTimeout(() => app.quit(), 5500);
    } else app.quit();
  });
`);
const modes = ['early', 'encoded', 'script-file', 'simple', 'direct'];
await Promise.all(modes.map(async mode => {
  const parent = join(evidence, mode + '-parent.txt');
  const child = join(evidence, mode + '-trace.txt');
  const stderr = join(evidence, mode + '-stderr.txt');
  const proc = spawn(exe, [harness], {
    cwd: root, stdio: 'inherit', windowsHide: true, env: {
      ...process.env, HANDOFF_CAPTURE: '1', HANDOFF_PARENT_LOG: parent,
      HANDOFF_APP_PROFILE: join(root, mode), HANDOFF_MODE: mode, HANDOFF_SCRIPT: file,
      HANDOFF_TRACE: child, HANDOFF_STDERR: stderr, HANDOFF_POWERSHELL: powershell,
      HANDOFF_COMMAND: Buffer.from(mode === 'simple' ? simple : command, 'utf16le').toString('base64'), SCIMATE_INSTALLER_FILE: target,
    },
  });
  const result = await new Promise((done, fail) => {
    proc.once('exit', (code, signal) => done({code, signal}));
    proc.once('error', fail);
  });
  console.log(mode, 'electron exit', JSON.stringify(result));
  const deadline = Date.now() + 11_000;
  while (Date.now() < deadline) {
    if (mode === 'direct' || mode === 'simple' && existsSync(child) ||
        existsSync(child) && (await readFile(child, 'utf8')).includes('Native target exit')) break;
    await sleep(200);
  }
  const data = await readFile(parent, 'utf8');
  const pid = data.match(/spawn returned PID: (\d+)/)?.[1];
  if (pid) {
    const process = spawnSync('tasklist.exe', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    console.log(mode, 'final launcher PID readback', process.stdout.trim());
  }
  for (const file of [parent, child, stderr]) console.log(file, existsSync(file) ? await readFile(file, 'utf8') : '(absent)');
 }));
