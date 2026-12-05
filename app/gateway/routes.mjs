import { organizationHierarchy } from './organizations.mjs';
import { keylessGateway } from './free-models.mjs';
import { onboardingService } from './onboarding.mjs';
import { timingSafeEqual } from 'node:crypto';
import { readBytes } from './project-app-runtime.mjs';

export function mountGateway({http, native, root, port, vite, appToolSecret}) {
  const hierarchy = organizationHierarchy({root, rpc:native.rpc, systemRpc:native.systemRpc, model:native.model,port});
  const onboarding=onboardingService({root,rpc:native.rpc,hierarchy});
  const keyless=keylessGateway();
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  function requestPath(req) {
    if (!hosts.has(req.headers.host) || !req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) return null;
    return new URL(req.url, 'http://localhost').pathname;
  }
  const retired = path => path === '/team' || path.startsWith('/team/');
  http.on('request', async (req,res) => {
    const path = requestPath(req);
    if (!path) { res.writeHead(400).end(); return; }
    if (retired(path)) {
      res.writeHead(410, {'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}).end('此入口已下线。请打开 /org。');
      return;
    }
    try {
      if (path === '/api/internal/project-app-tools') {
        const secret = Buffer.from(req.headers['x-scimate-app-tool'] ?? '');
        if (req.method !== 'POST' || req.headers.origin || !appToolSecret ||
            secret.length !== appToolSecret.length || !timingSafeEqual(secret, appToolSecret)) {
          return res.writeHead(404).end();
        }
        const result = await hierarchy.appTools(JSON.parse((await readBytes(req, 32768)).toString()));
        return res.writeHead(result.status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}).end(JSON.stringify(result.data));
      }
      const url = new URL(req.url, `http://${req.headers.host}`);
      if(await keyless(req,res,path))return;
      const guide=await onboarding.route(req,url);
      if(guide){res.writeHead(guide.status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}).end(JSON.stringify(guide.data));return;}
      const legacyOrg = req.method === 'GET' && hierarchy.redirectLegacy(url);
      if (legacyOrg) return res.writeHead(308, {location:legacyOrg}).end();
      const legacyApp = req.method === 'GET' && hierarchy.redirectSystemApp(url);
      if (legacyApp) return res.writeHead(302, {location:legacyApp, 'cache-control':'no-store'}).end();
      const result = (path.startsWith('/api/') || path.startsWith('/server/')) && await hierarchy.route(req, url);
      if (!result && vite && ['GET', 'HEAD'].includes(req.method) && !/^\/(?:api|server|workbench-runtime)(?:\/|$)/.test(path) && !/^\/assets\/modules(?:\.json$|\/)/.test(path)) {
        return vite.middlewares(req, res, () => native.proxy(req, res));
      }
      if (!result) return native.proxy(req,res);
      if (result.bytes !== undefined) {
        res.writeHead(result.status, {...result.headers,'cache-control':'no-store','x-content-type-options':'nosniff'}).end(result.bytes);
        return;
      }
      if (result.data === undefined) return res.writeHead(result.status).end();
      res.writeHead(result.status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}).end(JSON.stringify(result.data));
    } catch (error) {
      console.error('组织请求失败', path, error.message);
      const invalid = error instanceof SyntaxError && /JSON/.test(error.message);
      res.writeHead(invalid ? 400 : 502, {'content-type':'application/json; charset=utf-8'}).end(JSON.stringify({
        error:{code:invalid ? 'bad_request' : 'organization_request_failed', message:invalid ? '请求 JSON 无效。' : '组织请求未完成，请重试。'},
      }));
    }
  });
  http.on('upgrade', (req,socket,head) => {
    const path = requestPath(req);
    if (!path || retired(path)) return socket.destroy();
    if (vite && path === '/__scimate_hmr') return;
    native.upgrade(req,socket,head);
  });
  return hierarchy;
}
