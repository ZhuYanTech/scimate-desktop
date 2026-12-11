#!/bin/sh
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
mode=${1:?missing command}
shift
if [ "$mode" = setup ]; then
  (cd penguin-local && npm ci)
  node scripts/prepare-local-tools.mjs
  export PATH="$root/penguin-local/node_modules/.bin:$PATH"
  # Select only the headless backend/CLI and Web dependency closure, not Electron.
  pnpm --dir source --filter '@prismshadow/penguin-cli...' --filter '@prismshadow/penguin-server...' --filter '@prismshadow/penguin-web...' --filter '@prismshadow/penguin-docs...' install --frozen-lockfile
  exec node scripts/build-runtime.mjs
fi
export PATH="$root/penguin-local/node_modules/.bin:$PATH"
if [ ! -x penguin-local/node_modules/.bin/node ]; then
  echo '请先执行 npm run setup。' >&2
  exit 1
fi
case "$mode" in
  dev) node scripts/build-runtime.mjs; pnpm --dir source/packages/web run gen:ifaces; exec node app/gateway/server.mjs --dev "$@" ;;
  build) node scripts/build-runtime.mjs; exec pnpm --dir source/packages/web run build ;;
  admin:reset-password) exec node scripts/reset-password.mjs ;;
  start) exec node app/gateway/server.mjs "$@" ;;
  setup:compat) exec npm ci --prefix penguin-compat ;;
  build:compat) exec node penguin-compat/build-company-web.mjs ;;
  *) exit 2 ;;
esac
