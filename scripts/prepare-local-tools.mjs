import { constants, accessSync, writeFileSync } from 'node:fs';

if (process.platform === 'win32') {
  const modules = new URL('../penguin-local/node_modules/', import.meta.url);
  accessSync(new URL('node/bin/node.exe', modules), constants.F_OK);
  // npm can generate its wrappers before node-bin-setup switches its bin to node.exe.
  writeFileSync(new URL('.bin/node', modules),
    '#!/bin/sh\nexec "$(dirname "$0")/../node/bin/node.exe" "$@"\n');
  writeFileSync(new URL('.bin/node.cmd', modules), '@"%~dp0\\..\\node\\bin\\node.exe" %*\r\n');
  writeFileSync(new URL('.bin/pnpm.cmd', modules),
    '@"%~dp0\\..\\node\\bin\\node.exe" "%~dp0\\..\\pnpm\\bin\\pnpm.mjs" %*\r\n');
}
