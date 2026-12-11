import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { mountSite } from '../source/scripts/mount-site.mjs';
import { buildShareLinks } from './product-share-links.mjs';

const source = fileURLToPath(new URL('../source/', import.meta.url));
const [destination] = process.argv.slice(2);
if (!destination) throw new Error('Pass the prepared site staging directory.');
const run = (...args) => execFileSync('npx', ['--yes', 'pnpm@11.18.0', '--dir', source, ...args], { stdio: 'inherit' });
run('--filter', '@prismshadow/penguin-docs...', 'install', '--frozen-lockfile', '--ignore-scripts');
run('--filter', '@prismshadow/penguin-docs^...', 'build');
run('--filter', '@prismshadow/penguin-docs', 'build:references');
buildShareLinks(resolve(destination));
mountSite(resolve(destination), [['docs/reference', join(source, 'packages/docs/references/dist/references')]]);
