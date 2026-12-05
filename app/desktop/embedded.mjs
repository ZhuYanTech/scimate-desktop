import { fileURLToPath } from "node:url";
// Runs inside the shell's existing Electron utilityProcess. The native server keeps
// its parentPort (tray, window commands and shutdown) and owns its database lock.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as sockets from 'ws';
import { mintApiToken } from '@prismshadow/penguin-server/auth-token';
import { systemPolicyPath } from '../gateway/system-apps.mjs';
import { nativeClient } from '../gateway/native-client.mjs';
import { mountGateway } from '../gateway/routes.mjs';
import { installFreeModels } from '../gateway/free-models.mjs';

const root = process.env.PENGUIN_HOME;
const webDist = process.env.PENGUIN_WEB_DIST;
const portFile = process.env.PENGUIN_PORT_FILE;
const preferredPort = Number(process.env.PORT);
mkdirSync(root, {recursive:true, mode:0o700});
process.chdir(root);
const fresh = !existsSync(join(root, 'projects/default_project/.project_config.toml'));
const http = createServer();
http.listen(preferredPort, '127.0.0.1');
await once(http, 'listening');
const publicPort = http.address().port;

// Announce only the public gateway to the window, once its routes and data are ready.
process.env.PORT = '0';
const appToolSecret = Buffer.from(randomBytes(32).toString('hex'));
process.env.PENGUIN_SCIMATE_TOOL_PORT = String(publicPort);
process.env.PENGUIN_SCIMATE_TOOL_SECRET = appToolSecret.toString();
process.env.SCIMATE_SYSTEM_POLICY_DB = systemPolicyPath(root);
delete process.env.PENGUIN_PORT_FILE;
delete process.env.PENGUIN_WEB_DB;
delete process.env.PENGUIN_SEED_ADMIN_PASSWORD;
process.env.PENGUIN_TRUST_PROXY = '0';
process.env.PENGUIN_UPDATE_CHECK = 'off';
process.env.SCIMATE_PRODUCT_VERSION = process.env.SCIMATE_PRODUCT_BUILD_VERSION;
await import(new URL('./server.js', import.meta.url).href);
const lock = JSON.parse(readFileSync(join(root, 'server.lock'), 'utf8'));
if (lock.pid !== process.pid) throw new Error('桌面后端未持有数据目录锁。');
const native = nativeClient({
  port:lock.port, publicPort, webDist, sockets,
  mintToken(userId) {
    const result = mintApiToken(root, {userId, ttlMs:90_000});
    if (result.outcome !== 'minted') throw new Error('无法创建本机网关会话。');
    return result.token;
  },
});
if (fresh) await native.initialize();
await installFreeModels(native.systemRpc, 'default_project', publicPort);
const packedCatalog = fileURLToPath(new URL("./app-catalog/", import.meta.url));
if (!process.env.SCIMATE_APP_CATALOG && existsSync(packedCatalog)) process.env.SCIMATE_APP_CATALOG = packedCatalog;
const packedSystemCatalog = fileURLToPath(new URL("./system-app-catalog/", import.meta.url));
if (!process.env.SCIMATE_SYSTEM_APP_CATALOG && existsSync(packedSystemCatalog)) process.env.SCIMATE_SYSTEM_APP_CATALOG = packedSystemCatalog;
const hierarchy = mountGateway({http, native, root, port:publicPort, appToolSecret});
await hierarchy.start();
const tmp = portFile + '.' + process.pid + '.tmp';
writeFileSync(tmp, String(publicPort), {mode:0o600});
renameSync(tmp, portFile);
