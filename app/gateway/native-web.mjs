import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import brand from '../brand/brand.json' with {type:'json'};
import product from '../../package.json' with {type:'json'};
import updateTrust from '../release/update-trust.json' with {type:'json'};
import { localCli as cli } from './service-paths.mjs';
import { systemPolicyPath } from './system-apps.mjs';
import { nativeClient } from './native-client.mjs';
import { installFreeModels } from './free-models.mjs';

const sockets = createRequire(new URL('../../source/packages/server/package.json', import.meta.url))('ws');

const exec = promisify(execFile);

export function nativeWeb({root, port, webDist, setupFile, publicPort, development = false, signal, onFailure, appToolSecret}) {
  const origin = `http://localhost:${port}`;
  const useProcessGroup = process.platform !== 'win32';
  let child;
  let childClosed;

  function signalBackend(name) {
    if (!child?.pid) return false;
    try {
      process.kill(useProcessGroup ? -child.pid : child.pid, name);
      return true;
    } catch (error) {
      if (error.code === 'ESRCH') return false;
      throw error;
    }
  }

  async function stop() {
    if (signalBackend('SIGTERM')) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && signalBackend(0)) await delay(50);
      if (signalBackend('SIGKILL')) {
        const killDeadline = Date.now() + 1000;
        while (Date.now() < killDeadline && signalBackend(0)) await delay(50);
      }
    }
    // A descendant can inherit the pipes even after the immediate child has exited.
    child?.stdout.destroy();
    child?.stderr.destroy();
    await childClosed;
  }

  async function watchDevelopmentService() {
    // tsx watch survives a crashed worker. Allow it time to replace the worker on a source edit.
    const {liveServerLock} = await import('../../source/packages/server/dist/lock.js');
    let lastAlive = Date.now();
    for (;;) {
      await delay(1000, undefined, {signal});
      if ((await liveServerLock(root))?.port === port) lastAlive = Date.now();
      else if (Date.now() - lastAlive >= 15_000) throw new Error(`${brand.name} 开发后端已停止。`);
    }
  }

  async function mintToken(userId) {
    const {stdout} = await exec(process.execPath, [cli, 'auth', 'token', '--root', root, '--user-id', userId, '--ttl-seconds', '90'], {timeout:5000, signal});
    return stdout.trim();
  }
  const client = nativeClient({port, publicPort, webDist, mintToken, sockets});
  const { initialize, systemRpc } = client;
  async function start() {
    mkdirSync(root, {recursive:true, mode:0o700});
    const fresh = !existsSync(join(root, 'web.db'));
    const env = {...process.env, PENGUIN_HOME:root, SCIMATE_SYSTEM_POLICY_DB:systemPolicyPath(root), PENGUIN_WEB_DIST:webDist, PORT:String(port), HOST:'127.0.0.1', PENGUIN_CLI_ENTRY:cli,
      SCIMATE_PRODUCT_VERSION:product.version, SCIMATE_PRODUCT_UPDATE_KEY:updateTrust.publicKey ?? ''};
    if (appToolSecret) {
      env.PENGUIN_SCIMATE_TOOL_PORT = String(publicPort);
      env.PENGUIN_SCIMATE_TOOL_SECRET = appToolSecret.toString();
    }
    delete env.TEAM_MODEL_KEY;
    delete env.PENGUIN_SEED_ADMIN_PASSWORD;
    // 桌面壳把本次启动的一次性 token 交给原生服务，并在窗口中访问原生认领路由。
    const desktopLaunch = Boolean(env.PENGUIN_DESKTOP_TOKEN?.trim());
    const sourceRoot = fileURLToPath(new URL('../../source/', import.meta.url));
    const args = development
      ? [join(sourceRoot, 'scripts/dev-server.mjs'), '--tsconfig', join(sourceRoot, 'packages/server/tsconfig.json'), join(sourceRoot, 'packages/server/src/index.ts')]
      : [cli, 'server', '--host', '127.0.0.1', '--port', String(port)];
    child = spawn(process.execPath, args, {cwd:fileURLToPath(new URL('../../', import.meta.url)), env, detached:useProcessGroup, stdio:['ignore','pipe','pipe']});
    childClosed = new Promise(resolve => child.once('close', resolve));
    child.once('error', onFailure);
    child.once('exit', (code, reason) => onFailure(new Error(`${brand.name} 服务已退出（${reason ?? code}）。`)));
    console.log(`${brand.name} backend (${development ? 'source watch' : 'local build'})`);
    let setupLink;
    let ready = false;
    function saveSetup(link) {
      const next = `${setupFile}.${randomUUID()}.tmp`;
      const entry = link ? `[开始首次设置](${link})` : `[打开工作台](http://localhost:${publicPort}/login)`;
      writeFileSync(next, `# ${brand.name} 首次设置\n\n${entry}\n`, {mode:0o600,flag:'wx'});
      renameSync(next, setupFile);
    }
    // 认领凭据只写入本机受限文件，公开入口继续走原生认证。
    const lines = createInterface({input:child.stdout});
    lines.on('line', line => {
      const match = line.match(/http:\/\/(?:localhost|127\.0\.0\.1):\d+\/api\/auth\/claim\?token=([^\s|]+)/);
      if (match) {
        setupLink = `http://localhost:${publicPort}/api/auth/claim?token=${match[1]}`;
        // A source watcher restart can renew the first-login link before a password is set.
        if (ready && !desktopLaunch && !signal.aborted) {
          try { saveSetup(setupLink); } catch (error) { onFailure(error); }
        }
      }
    });
    lines.on('error', onFailure);
    child.stderr.on('error', onFailure).resume();
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const response = await fetch(origin + '/login', {signal:AbortSignal.any([signal, AbortSignal.timeout(700)])}).catch(() => null);
      if (response) await response.body?.cancel();
      signal.throwIfAborted();
      if (response?.ok) {
        if (fresh || !existsSync(join(root,'projects/default_project/.project_config.toml'))) await initialize();
        signal.throwIfAborted();
        await installFreeModels(systemRpc, 'default_project', publicPort);
        signal.throwIfAborted();
        if (development) void watchDevelopmentService().catch(onFailure);
        if (desktopLaunch) return;
        const account = await systemRpc('/api/me');
        signal.throwIfAborted();
        if (account.status !== 200) throw new Error(`无法确认首次设置状态（HTTP ${account.status}）。`);
        if (account.data.user.passwordIsInitial) {
          const linkDeadline = Date.now() + 5000;
          while (!setupLink && Date.now() < linkDeadline) await delay(100, undefined, {signal});
          if (!setupLink) throw new Error('原生服务没有生成首次设置链接。');
        }
        if (setupLink || existsSync(setupFile)) saveSetup(setupLink);
        ready = true;
        return;
      }
      await delay(150, undefined, {signal});
    }
    throw new Error(`${brand.name} 服务启动超时。`);
  }
  return {...client, start, stop};
}
