#!/bin/sh
set -eu
source_root=$(cd "$1" && pwd -P)
bindings=${2:?pass bindings built by scripts/build-linux-pty.sh}
[ -f "$bindings/linux-x64/pty.node" ] && [ -f "$bindings/linux-arm64/pty.node" ] || {
  echo 'Both SciMate portable Linux PTY bindings are required.' >&2
  exit 1
}
node "$source_root/scripts/check-native-glibc.mjs" \
  --expect linux-x64/pty.node --expect linux-arm64/pty.node "$bindings"
node "$source_root/scripts/stage-linux-pty.mjs" "$bindings"
