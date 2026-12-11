#!/bin/sh
# Build in a disposable checkout. CI and local snapshots run exactly this pipeline.
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$root"
phase=${1:-all}
case "$phase" in all|prepare|pack) ;; *) exit 2 ;; esac
export SCIMATE_DESKTOP_BUILD=1
export SCIMATE_DESKTOP_KIND=${SCIMATE_DESKTOP_KIND:-local}
platform=$(node -p process.platform)
arch=$(node -p process.arch)
node -e 'require("./app/desktop/build-config.cjs").desktopBuildConfig()'
if [ "$SCIMATE_DESKTOP_KIND" = release ]; then
  # Packaging inputs are explicit; do not inherit an operator's instance catalogues.
  export SCIMATE_APP_CATALOG="${SCIMATE_BUNDLED_APP_CATALOG:-}"
  export SCIMATE_SYSTEM_APP_CATALOG="${SCIMATE_BUNDLED_SYSTEM_APP_CATALOG:-}"
  if [ "$phase" != pack ]; then
    test -d "${SCIMATE_APP_CATALOG:?Provide the reviewed research application catalog}" &&
      test -d "${SCIMATE_SYSTEM_APP_CATALOG:?Provide the reviewed system application catalog}" || {
      echo 'Release application catalog directories are unavailable.' >&2
      exit 1
    }
  fi
  if [ "$phase" != prepare ]; then
    case "$platform" in
      darwin) : "${CSC_LINK:?Apple Developer ID certificate required}" "${APPLE_API_KEY:?notarization key path required}" ;;
      win32) : "${WIN_CSC_LINK:?Windows signing certificate required}" ;;
    esac
  fi
else
  export CSC_IDENTITY_AUTO_DISCOVERY=false
  unset CSC_LINK WIN_CSC_LINK CSC_KEY_PASSWORD WIN_CSC_KEY_PASSWORD
fi
bootstrap_node=$(command -v node)
export PATH="$root/penguin-local/node_modules/.bin:$PATH"
prepare() (
  unset CSC_LINK WIN_CSC_LINK CSC_KEY_PASSWORD WIN_CSC_KEY_PASSWORD APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER
  npm ci --prefix penguin-local
  "$bootstrap_node" scripts/prepare-local-tools.mjs
  (cd source && pnpm --filter '@prismshadow/penguin-desktop...' --filter '@prismshadow/penguin-web...' --filter '@prismshadow/penguin-docs...' --filter './plugins/*...' install --frozen-lockfile)
  node source/packages/desktop/node_modules/electron/install.js
  if [ -z "${SCIMATE_PTY_DIR:-}" ]; then
    SCIMATE_PTY_DIR="$root/.scimate-linux-pty"
    NODE_RUNTIME_VERSION=$(node -p process.version) sh source/scripts/build-linux-pty.sh "$SCIMATE_PTY_DIR" x64 arm64
  fi
  sh scripts/stage-linux-pty.sh source "$SCIMATE_PTY_DIR"
  # pnpm's build lifecycle syncs the generated server declarations to desktop's injected dependency.
  PENGUIN_BUILD_JS_ONLY=0 sh scripts/workspace.sh build
  pnpm --dir source/packages/desktop typecheck
  pnpm --dir source/packages/desktop build
  cd source/packages/desktop
  node ../../../scripts/stage-app-catalog.mjs dist/app-catalog
  node scripts/preflight.mjs
  pnpm run image
  node ../../scripts/check-native-glibc.mjs \
    --expect "install-image.gz!archives/node-pty.tgz!node_modules/node-pty/prebuilds/linux-x64/pty.node" \
    --expect "install-image.gz!archives/node-pty.tgz!node_modules/node-pty/prebuilds/linux-arm64/pty.node" \
    dist/install-image.gz
  cp ../../LICENSE dist/PenguinHarness-LICENSE
  cp ../../THIRD-PARTY-NOTICES.md dist/PenguinHarness-THIRD-PARTY-NOTICES.md
  cp ../../../NOTICE.md dist/SciMate-NOTICE.md
)
if [ "$phase" != pack ]; then prepare; fi
if [ "$phase" = prepare ]; then exit 0; fi
cd source/packages/desktop
test -s dist/main.js && test -s dist/gateway.js && test -s dist/install-image.gz || exit 1
if [ "$SCIMATE_DESKTOP_KIND" = release ]; then
  if [ -z "$(find dist/app-catalog -type f -name '*.zip' -print -quit)" ] ||
     [ -z "$(find dist/system-app-catalog -type f -name '*.tgz' -print -quit)" ]; then
    echo 'The prepared release payload must contain both reviewed application catalogs.' >&2
    exit 1
  fi
fi
if [ "$SCIMATE_DESKTOP_KIND" = release ] &&
   grep -E 'PENGUIN_UPDATE_FEED_URL|PENGUIN_UPDATE_SPEED_PROBE|PENGUIN_DESKTOP_SMOKE|SCIMATE_DESKTOP_UPDATE_PROBE|SCIMATE_APP_SOURCE_FIXTURE_ORIGIN' dist/main.js dist/gateway.js; then
  echo 'Release shell contains an update or smoke test override.' >&2
  exit 1
fi
case "$platform" in
  darwin)
    case "$arch" in
      arm64) mac_arch=arm64 ;;
      x64) mac_arch=x86_64 ;;
      *) exit 2 ;;
    esac
    mkdir -p build/generated
    /usr/bin/cc -Wall -Wextra -Werror -arch "$mac_arch" ../../../scripts/publish-macos-bundle.c -o build/generated/replace-bundle
    target=dir
    if [ "$SCIMATE_DESKTOP_KIND" = release ] || [ "${CI:-}" = true ]; then target=dmg; fi
    pnpm exec electron-builder --mac "$target" "--$arch" --publish never --config ../../../app/desktop/electron-builder.cjs
    set -- out/mac*/'Zhuyan SciMate.app'
    [ "$#" = 1 ] && [ -d "$1" ]
    codesign --verify --deep --strict "$1"
    if [ "$SCIMATE_DESKTOP_KIND" != local ] || [ "${CI:-}" = true ]; then
      /usr/bin/ditto -c -k --sequesterRsrc --keepParent "$1" "out/scimate-desktop-darwin-$arch.zip"
    fi
    if [ "$SCIMATE_DESKTOP_KIND" = release ]; then
      xcrun stapler validate "$1"
      dmg="out/scimate-desktop-darwin-$arch.dmg"
      codesign --verify --verbose=2 "$dmg"
      xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY" --key-id "${APPLE_API_KEY_ID:?}" --issuer "${APPLE_API_ISSUER:?}" --wait --timeout 30m
      xcrun stapler staple "$dmg"
      xcrun stapler validate "$dmg"
    fi
    ;;
  win32)
    [ "$arch" = x64 ]
    [ -x build/minigit/cmd/git.exe ] || [ -f build/minigit/cmd/git.exe ]
    pnpm exec electron-builder --win nsis --x64 --publish never --config ../../../app/desktop/electron-builder.cjs
    ;;
  linux)
    [ "$arch" = x64 ]
    pnpm exec electron-builder --linux AppImage --x64 --publish never --config ../../../app/desktop/electron-builder.cjs
    ;;
  *) exit 2 ;;
esac
