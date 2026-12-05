import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { promisify } from 'node:util';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import brand from '../brand/brand.json' with {type:'json'};
import { stateDirectory, nativeRoot } from './service-paths.mjs';
import { nativeWeb } from './native-web.mjs';
import { mountGateway } from './routes.mjs';
import { randomBytes } from 'node:crypto';

const base = fileURLToPath(new URL('./', import.meta.url));
const configuredState = stateDirectory;
mkdirSync(configuredState, {recursive:true, mode:0o700});
// macOS /tmp and /var aliases must not trip the organization's real-directory guard.
const state = realpathSync(configuredState);
const port = Number(process.env.TEAM_PORT || 7465);
const origin = `http://localhost:${port}`;
const setupFile = join(state, '首次设置.md');
const openRequested = process.argv.includes('--open') && !process.argv.includes('--no-open') && !process.env.PENGUIN_DESKTOP_TOKEN?.trim();
const openBrowser = promisify(execFile);

async function openWorkbench() {
  const saved = existsSync(setupFile) ? readFileSync(setupFile, 'utf8').match(/\]\((http:\/\/[^)]+)\)/)?.[1] : undefined;
  const localLink = saved && URL.canParse(saved) ? new URL(saved) : null;
  const url = localLink?.origin === origin && localLink.pathname === '/api/auth/claim' ? localLink.href : origin;
  try {
    await openBrowser('/usr/bin/open', [url]);
  } catch {
    throw new Error('无法打开默认浏览器。可从本机「首次设置.md」进入工作台。');
  }
}

async function checkRunningWorkbench() {
  const result = await fetch(`${origin}/api/install`, {signal:AbortSignal.timeout(2000), redirect:'manual'}).catch(() => null);
  if (!result) return false;
  const installed = await result.json().catch(() => null);
  const installFile = join(nativeRoot(state), 'install-id');
  const expected = existsSync(installFile) ? readFileSync(installFile, 'utf8').trim() : '';
  if (!expected || installed?.installId !== expected) throw new Error(`端口 ${port} 已由其他实例占用。`);
  return true;
}

const development = process.argv.includes('--dev');
const webRoot = join(base, '../../source/packages/web');
const webDist = resolve(process.env.PENGUIN_COMPANY_WEB_DIST ?? (development ? webRoot : join(webRoot, 'dist')));
if (!existsSync(join(webDist, 'index.html'))) throw new Error('缺少前端构建。运行 npm run build 或使用 npm run dev。');
const lifetime = new AbortController();
const appToolSecret = Buffer.from(randomBytes(32).toString('hex'));
function reportFailure(error) {
  console.error(error.message);
  process.exitCode = 1;
}
function shutdown(error) {
  if (lifetime.signal.aborted) return;
  if (error) reportFailure(error);
  lifetime.abort(error);
}
const native = nativeWeb({
  signal:lifetime.signal, onFailure:shutdown,
  root: nativeRoot(state), port: Number(process.env.TEAM_NATIVE_PORT || 17465), webDist,
  setupFile: join(state, '首次设置.md'), publicPort:port, development, appToolSecret,
});
const http = createServer();
const sockets = new Set();
let ready = false;
http.on('connection', socket => {
  // The listener reserves the public port before any startup work can touch the backend.
  if (!ready) return socket.destroy();
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
});

const {signal} = lifetime;
const stop = () => shutdown();
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, stop);
let stopNative;
signal.addEventListener('abort', () => {
  ready = false;
  stopNative = native.stop().catch(reportFailure);
}, {once:true});

let vite;
let hierarchy;
async function serve() {
  try {
    await once(http.listen(port, '127.0.0.1'), 'listening');
  } catch (error) {
    signal.throwIfAborted();
    if (error.code !== 'EADDRINUSE' || !openRequested || !await checkRunningWorkbench()) throw error;
    signal.throwIfAborted();
    await openWorkbench();
    return;
  }
  http.on('error', shutdown);
  signal.throwIfAborted();
  if (development) {
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const requireWeb = createRequire(join(webRoot, 'package.json'));
    const { createServer: createVite } = await import(pathToFileURL(requireWeb.resolve('vite')));
    signal.throwIfAborted();
    vite = await createVite({root: webRoot, server: {middlewareMode: true, fs: {allow: [join(base, '../../source'), join(base, '../brand')]}, hmr: {server: http, path: '/__scimate_hmr'}}});
  }
  signal.throwIfAborted();
  await native.start();
  signal.throwIfAborted();
  hierarchy = mountGateway({http, native, root:nativeRoot(state), port, vite, appToolSecret});
  await hierarchy.start();
  signal.throwIfAborted();
  ready = true;
  console.log(`${brand.name} ${origin}/`);
  if (openRequested) void openWorkbench().catch(error => console.error(error.message));
  await once(signal, 'abort');
}

try {
  await serve();
} catch (error) {
  shutdown(error);
} finally {
  shutdown();
  const closeHttp = http.listening ? promisify(http.close).call(http) : undefined;
  // HTTP's closeAllConnections does not include upgraded WebSocket connections.
  for (const socket of sockets) socket.destroy();
  const results = await Promise.allSettled([
    stopNative, closeHttp,
    Promise.resolve().then(() => vite?.close()),
    Promise.resolve().then(() => hierarchy?.close()),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') reportFailure(result.reason);
  }
  for (const name of ['SIGINT', 'SIGTERM']) process.off(name, stop);
}
