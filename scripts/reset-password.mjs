// The native CLI checks the running server lock and revokes administrator sessions.
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { localCli, nativeRoot, stateDirectory } from '../app/gateway/service-paths.mjs';

if (!existsSync(stateDirectory)) {
  console.error('未找到 SciMate 服务数据目录，请核对 TEAM_DATA_DIR。');
  process.exit(1);
}
const result = spawnSync(process.execPath, [localCli, 'server', 'reset-admin-password'], {
  env: { ...process.env, PENGUIN_HOME: nativeRoot(realpathSync(stateDirectory)) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
if (result.status === 0) {
  console.log('管理员密码已重置。使用相同数据目录启动 SciMate，打开该目录中的「首次设置.md」设置新密码。');
} else {
  const message = result.error?.message ?? result.stderr.toString().trim();
  console.error(message.replaceAll('penguin server reset-admin-password', 'npm run admin:reset-password')
    .replaceAll('PenguinHarness', 'Zhuyan SciMate'));
  process.exitCode = result.status ?? 1;
}
