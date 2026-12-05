#!/bin/zsh
set -eu
cd "${0:A:h}"
umask 077
if [[ ! -x penguin-local/node_modules/.bin/node || ! -d source/node_modules || ! -d penguin-local/node_modules/quickjs-emscripten-core || ! -d penguin-local/node_modules/@jitl/quickjs-singlefile-cjs-release-sync ]]; then
  npm run setup
fi
if [[ ! -f source/packages/server/dist/package-files.js || ! -f source/packages/server/dist/index.js || ! -f source/packages/cli/dist/penguin.js || ! -f source/packages/web/dist/index.html ]]; then
  npm run build
fi
exec npm start -- --open "$@"
