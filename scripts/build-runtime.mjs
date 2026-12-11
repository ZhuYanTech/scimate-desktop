// Build the headless workspace closure in dependency order; do not link a global CLI.
import { spawnSync } from 'node:child_process';
import { cpSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkoutFacts } from '../source/scripts/build-git-stamp.mjs';
const source = fileURLToPath(new URL('../source/', import.meta.url));
// A Windows Git checkout may materialize the public brand symlink as a text file.
const brandLink = new URL('../source/packages/web/public/brand', import.meta.url);
if (lstatSync(brandLink).isFile() && readFileSync(brandLink, 'utf8').trim() === '../../../../app/brand/web') {
  unlinkSync(brandLink);
  cpSync(new URL('../app/brand/web/', import.meta.url), brandLink, { recursive: true });
}
// Record the checkout before workspace generators create their transient inputs.
const facts = checkoutFacts();
const buildEnv = {...process.env, PENGUIN_BUILD_JS_ONLY:process.env.PENGUIN_BUILD_JS_ONLY === '0' ? '0' : '1', SCIMATE_PRODUCT_CLI:'1'};
if (facts) buildEnv.SCIMATE_COMPILE_GIT = JSON.stringify(facts);
const pnpm = fileURLToPath(new URL('../penguin-local/node_modules/pnpm/bin/pnpm.mjs', import.meta.url));
const result = spawnSync(process.execPath, [pnpm,
  '--filter', '@prismshadow/penguin-cli...',
  '--filter', '@prismshadow/penguin-server...',
  '--filter', '@prismshadow/penguin-web^...',
  'build',
], {cwd:source, stdio:'inherit', env:buildEnv});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
// The production CLI serves its built-in reference manual from the server payload.
const { copyDocsBundle } = await import('../source/scripts/docs-bundle.mjs');
copyDocsBundle(source, fileURLToPath(new URL('../source/packages/server/dist/', import.meta.url)), { rebuild: true });
const extension = spawnSync(process.execPath, ['packages/browser-extension/scripts/build.mjs'], {
  cwd: source,
  stdio: 'inherit',
  env: {...process.env, SCIMATE_BUILD_BROWSER_EXTENSION:'1'},
});
if (extension.error) throw extension.error;
if (extension.status !== 0) process.exit(extension.status ?? 1);
const staged = spawnSync(process.execPath, ['scripts/stage-dev-plugins.mjs'], {cwd:source, stdio:'inherit'});
if (staged.error) throw staged.error;
process.exitCode = staged.status ?? 1;
