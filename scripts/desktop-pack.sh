#!/bin/sh
# Package a snapshot of the working sources without reinstalling the running service's workspace.
set -eu
[ "$(uname -s)" = Darwin ] || { echo '此命令需要 macOS。' >&2; exit 1; }
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"
export SCIMATE_SOURCE_CHECKOUT="$root"
stage=$(mktemp -d "${TMPDIR:-/tmp}/SciMate Build.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
output="$root/artifacts/desktop"
if [ "${SCIMATE_DESKTOP_PREVIEW:-0}" = 1 ]; then output="$output/first-run-preview"; fi
if [ "${SCIMATE_DESKTOP_KIND:-local}" = fixture ]; then output="$output/update-fixture"; fi
output=${SCIMATE_DESKTOP_OUTPUT_DIR:-"$output"}
appname='Zhuyan SciMate.app'
mkdir -p "$output"
git ls-files -co --deduplicate --exclude-standard -z -- source app/brand app/gateway app/desktop app/release penguin-local scripts package.json NOTICE.md |
  node -e 'const fs = require("node:fs"); const paths = fs.readFileSync(0).toString().split("\0"); for (const path of paths) if (path && fs.existsSync(path)) process.stdout.write(path + "\0");' > "$stage/inputs"
rsync -a --from0 --files-from="$stage/inputs" ./ "$stage/"
cd "$stage"
# The upstream builder checks archive hashes even when reading its cache.
cache="$root/source/plugins/agent-state-git/node_modules/.cache/dugite"
[ -d "$cache" ] || cache="$HOME/Library/Caches/Zhuyan SciMate/dugite"
export DUGITE_CACHE_DIR="${DUGITE_CACHE_DIR:-$cache}"
sh scripts/build-desktop.sh
cd source/packages/desktop
set -- out/mac*/"$appname"
[ "$#" = 1 ] && [ -d "$1" ]
# Verify the staged copy on the destination volume before the atomic rename.
publish=$(mktemp -d "$output/.publish.XXXXXXXX")
trap 'rm -rf "$publish" "$stage"' EXIT
mv "$1" "$publish/$appname"
codesign --verify --deep --strict "$publish/$appname"
if [ -d "$output/$appname" ] && lsof "$output/$appname/Contents/MacOS/Zhuyan SciMate" >/dev/null; then
  echo '请先退出正在运行的桌面包，再替换它。' >&2
  exit 1
fi
"$stage/source/packages/desktop/build/generated/replace-bundle" "$publish/$appname" "$output/$appname"
echo "$output/$appname"
