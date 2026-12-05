import brand from '../brand/brand.json' with {type:'json'};
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { hierarchyHttpPath } from './organizations.mjs';
import { anonymousModelsEnabled, freeModelConfig } from './free-models.mjs';

export const browserCookie = 'team_penguin_session';
const hopHeaders = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);

export function nativeClient({port, publicPort, webDist, mintToken, sockets}) {
  const { WebSocket, WebSocketServer } = sockets;
  const origin = `http://localhost:${port}`;
  const nativeCookie = `penguin_session_${port}`;
  function sessionCookie(header = '') {
    const entry = header.split(';').map(value => value.trim()).find(value => value.startsWith(`${browserCookie}=`));
    return entry ? nativeCookie + entry.slice(browserCookie.length) : '';
  }
  function responseHeaders(headers) {
    const result = Object.fromEntries(Object.entries(headers).filter(([key]) => !hopHeaders.has(key)));
    if (result['set-cookie']) result['set-cookie'] = result['set-cookie'].map(cookie => {
      const name = cookie.split('=', 1)[0];
      return name === nativeCookie || name === 'penguin_session' ? browserCookie + cookie.slice(name.length) : cookie;
    });
    return result;
  }
  function requestHeaders(req) {
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !hopHeaders.has(key) && !key.startsWith('x-forwarded-')));
    headers.host = new URL(origin).host;
    headers.cookie = sessionCookie(req.headers.cookie);
    if (headers.origin === `http://${req.headers.host}`) headers.origin = origin;
    if (headers.referer?.startsWith(`http://${req.headers.host}/`)) headers.referer = origin + headers.referer.slice(`http://${req.headers.host}`.length);
    return headers;
  }
  const model = anonymousModelsEnabled() ? freeModelConfig(publicPort) : undefined;
  // 付费连接由用户在模型库自行配置，初始化只使用经过实测的匿名服务。
  const internalSessions = new Map();
  async function fetchJson(path, method, data, cookie) {
    const result = await fetch(origin + path, {
      method, headers:{cookie, 'content-type':Buffer.isBuffer(data) ? 'application/octet-stream' : 'application/json', origin},
      body:data === undefined || Buffer.isBuffer(data) ? data : JSON.stringify(data), signal:AbortSignal.timeout(30000), redirect:'manual',
    });
    const type = result.headers.get('content-type') ?? '';
    const dataOut = result.status === 204 ? undefined : type.includes('application/json') ? await result.json() : Buffer.from(await result.arrayBuffer());
    return { status:result.status, data:dataOut };
  }
  const rpc = (req, path, method='GET', data) => fetchJson(path, method, data, sessionCookie(req.headers.cookie));
  async function systemRpc(path, method='GET', data, userId='admin') {
    const now = Date.now();
    for (const [id, entry] of internalSessions) {
      if (entry.expires <= now) internalSessions.delete(id);
    }
    let session = internalSessions.get(userId);
    if (!session) {
      const token = await mintToken(userId);
      session = {cookie:['penguin_session', token].join('='), expires:now+60_000};
      internalSessions.set(userId, session);
    }
    return fetchJson(path, method, data, session.cookie);
  }
  async function initialize() {
    const settings = await systemRpc('/api/admin/settings', 'PUT', {companyMode:true});
    if (settings.status >= 300) throw new Error(`无法初始化组织模式（HTTP ${settings.status}）。`);
    // 原生服务先监听端口，再异步完成内置账号及默认项目的供应。
    // 登录页可访问不等于项目已就绪；等待原生供应完成，不重复创建。
    const deadline=Date.now()+90000;
    for(;;){
      const project=await systemRpc('/api/projects');
      if(project.status===200&&project.data.projects.some(row=>row.projectId==='default_project'))break;
      if(Date.now()>=deadline)throw new Error(`Initial workspace is not ready (${project.status}).`);
      await delay(300);
    }
  }
  const index = readFileSync(join(webDist, 'index.html'));
  const mime = {js:'text/javascript', css:'text/css', svg:'image/svg+xml', woff2:'font/woff2', png:'image/png', webp:'image/webp', json:'application/json', wasm:'application/wasm'};
  function proxy(req, res) {
    const path = new URL(req.url, origin).pathname;
    const safe = req.method === 'GET' || req.method === 'HEAD';
    const [extension] = path.split('.').slice(-1);
    if (safe && /^\/assets\/[\w.-]+$/.test(path) && Object.hasOwn(mime, extension)) {
      const file=join(webDist,path);
      if (statSync(file,{throwIfNoEntry:false})?.isFile()) {
        res.writeHead(200, {'content-type':mime[extension], 'cache-control':'no-cache'});
        if(req.method==='HEAD') res.end();
        else createReadStream(file).pipe(res);
        return;
      }
    }
    const shell = safe && /^(?:\/$|\/(?:login|onboarding|org|chat|agents|apps|app|models|project-apps|project-assets|project-overview)(?:\/|$))/.test(path);
    const upstream = request(origin + req.url, {method:req.method, headers:requestHeaders(req)}, reply => {
      const headers = responseHeaders(reply.headers);
      if (path === '/api/auth/claim') {
        headers['cache-control'] = 'no-store';
        headers['referrer-policy'] = 'no-referrer';
      }
      if (shell && (reply.statusCode === 200 || reply.statusCode === 304) && (reply.statusCode === 304 || headers['content-type']?.includes('text/html'))) {
        reply.resume();
        delete headers.etag;
        delete headers['content-encoding'];
        headers['content-length'] = index.length;
        headers['cache-control'] = 'no-store';
        res.writeHead(200,headers).end(req.method==='HEAD'?undefined:index);
      } else {
        res.writeHead(reply.statusCode,headers);
        reply.pipe(res);
      }
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, {'content-type':'text/plain; charset=utf-8'});
      res.end(`${brand.name} 工作空间暂不可用。`);
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  }
  const apiSockets = new WebSocketServer({ noServer:true, maxPayload:8*1024*1024 });
  function upgradeApi(req, socket, head) {
    const target = new WebSocket(origin.replace('http:', 'ws:') + '/api/socket', {
      headers: {cookie:sessionCookie(req.headers.cookie), origin}, perMessageDeflate:false, handshakeTimeout:5000,
    });
    const abort = () => target.terminate();
    socket.once('close', abort);
    socket.once('error', abort);
    target.once('error', () => socket.destroy());
    target.once('open', () => apiSockets.handleUpgrade(req, socket, head, client => {
      target.on('message', (data, binary) => { if (client.readyState === WebSocket.OPEN) client.send(data, {binary}); });
      target.on('close', () => client.close());
      client.on('close', () => target.terminate());
      client.on('error', abort);
      client.on('message', (data, binary) => {
        try {
          const frame = JSON.parse(data.toString());
          if (typeof frame?.call?.path === 'string' && hierarchyHttpPath(frame.call.path)) {
            client.send(JSON.stringify({id:frame.id,status:421,headers:{date:new Date().toUTCString()},body:{error:{code:'not_on_socket',message:'This endpoint is served over HTTP only.'}}}));
          } else if (target.readyState === WebSocket.OPEN) target.send(data, {binary});
        } catch {
          client.close(1007, 'Invalid API frame');
        }
      });
    }));
  }
  function upgrade(req, socket, head) {
    if (req.headers.origin !== `http://${req.headers.host}` || !sessionCookie(req.headers.cookie)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (new URL(req.url, origin).pathname === '/api/socket') return upgradeApi(req, socket, head);
    const headers = {...requestHeaders(req), connection:'Upgrade', upgrade:req.headers.upgrade};
    const upstream = request(origin + req.url, {method:req.method, headers});
    upstream.on('upgrade', (reply, target, buffer) => {
      const header = reply.rawHeaders.reduce((out, value, i, all) => i % 2 === 0 ? out + `${value}: ${all[i + 1]}\r\n` : out, '');
      socket.write(`HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}\r\n${header}\r\n`);
      if (buffer.length) socket.write(buffer);
      if (head.length) target.write(head);
      socket.on('error', () => target.destroy());
      target.on('error', () => socket.destroy());
      target.pipe(socket).pipe(target);
    });
    upstream.on('response', reply => {
      reply.resume();
      socket.end(`HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}\r\nConnection: close\r\n\r\n`);
    });
    upstream.on('error', () => socket.destroy());
    upstream.end();
  }
  return {initialize, proxy, upgrade, rpc, systemRpc, model};
}
