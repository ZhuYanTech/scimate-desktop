import { spawnSync } from 'node:child_process';

const [name, ...args] = process.argv.slice(2);
const manager = process.env.npm_execpath;
if (!name || !manager) throw Error('Run this command through the workspace package manager.');
const result = spawnSync(process.execPath, [manager, 'run', name, ...args], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
