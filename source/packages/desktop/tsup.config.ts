import { defineConfig } from "tsup";
// Inlines this checkout's git identity into the artifact — see the helper's module doc:
// the app bundles the server and the CLI whole, and a shipped bundle has no path back to the checkout it came from.
import { buildGitDefine } from "../../scripts/build-git-stamp.mjs";
// The CJS globals these ESM bundles have to declare for the dependencies they absorb —
// see the helper's module doc for what the shim covers and where it only approximates.
import { ESM_CJS_BANNER } from "../../scripts/esm-cjs-banner.mjs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * Six self-contained bundles, no shared chunks: the shell itself, the server it forks as a
 * utilityProcess, the CLI its bin/ launchers start on the app's Electron runtime, core's
 * penguin-kit that the CLI's `plugin build` runs, and the two modules scripts/build-assets.mjs
 * imports (plain node, no Electron) to produce the rest of the build — launcher.ts writes the
 * launcher scripts, pty-payload.ts stages node-pty.
 *
 * The server and the CLI are bundled from their own packages' build output, so the app runs
 * exactly what an `npm install` of those packages would, linked into one file each.
 *
 * A seventh, the main window's preload (src/preload.ts), is built by a config of its own: a
 * sandboxed preload cannot load an ES module, so it is CommonJS, and it may require nothing but
 * Electron's renderer modules, so it carries no banner. The shell's config cleans dist/ around it
 * rather than racing it — tsup runs the two at once.
 *
 * Bundling absorbs every JavaScript dependency, so the app carries no JavaScript dependency
 * tree. Two things cannot be absorbed: node-pty, a native module the server reaches through a
 * runtime `require` whose loader resolves the binary relative to its own package directory —
 * build-assets.mjs stages a package directory for it at dist/node_modules/node-pty (see
 * src/pty-payload.ts) — and the @penguinharness/* plugin packages, data directories the
 * bundled core loader resolves by package name from the bundle's own location, which travel
 * as this package's declared dependencies (electron-builder collects them, pnpm links them).
 */
const sciMate = process.env.SCIMATE_DESKTOP_BUILD === "1";
const config = sciMate ? createRequire(import.meta.url)("../../../app/desktop/build-config.cjs").desktopBuildConfig() : null;

export default defineConfig([
  {
    entry: {
      ...(sciMate ? { gateway: "../../../app/desktop/embedded.mjs" } : {}),
      main: "src/main.ts",
      launcher: "src/launcher.ts",
      "pty-payload": "src/pty-payload.ts",
      server: "../server/dist/index.js",
      penguin: "../cli/dist/penguin.js",
      // `penguin plugin build` runs core's penguin-kit as a script of its own, found beside the CLI
      // bundle; it resolves the compiler beside itself, from the typescript staged in dist/.
      // Bundled from core's source, not its dist: core's own penguin-kit bundle already carries the
      // CJS banner, and this config's second copy would be a duplicate declaration.
      "penguin-kit": "../core/src/penguin-kit/cli.ts",
    },
    format: ["esm"],
    removeNodeProtocol: false, // node:sqlite has no bare "sqlite" equivalent.
    target: "node24",
    platform: "node",
    // Everything but the preload, which the second config writes beside these at the same time.
    clean: ["!preload.cjs", "!preload.cjs.map"],
    // Generated for a source run; electron-builder.yml keeps the .map files out of installers,
    // where they would roughly triple what these bundles add.
    sourcemap: true,
    splitting: false,
    // Load-bearing: bundled CJS dependencies reference `require` (yaml, tar, smol-toml,
    // commander, mmsp) and `__dirname` (@larksuiteoapi/node-sdk) inside their own wrapper,
    // and an ESM bundle supplies neither. scripts/deploy.mjs uses the same banner.
    banner: { js: ESM_CJS_BANNER },
    // `electron` is a runtime builtin inside the Electron main process, and its npm package is
    // only a shim that reads the binary's path from disk — bundling that shim is what a bare
    // `noExternal: [/.*/]` gets you. Everything else is bundled by default: tsup externalizes
    // this package's `dependencies`, and the only ones it declares are the data-only plugin
    // packages, which nothing imports.
    external: ["electron"],
    esbuildPlugins: sciMate ? [{
      name: "scimate-updater",
      setup(build) {
        build.onResolve({ filter: /^\.\/updater\.js$/ }, () => ({
          path: fileURLToPath(new URL("src/scimate-updater.ts", import.meta.url)),
        }));
      },
    }] : [],
    esbuildOptions(options) {
      options.nodePaths = ["node_modules", "../server/node_modules"];
    },
    define: {
      ...buildGitDefine(),
      "process.env.SCIMATE_DESKTOP_BUILD": JSON.stringify(sciMate ? "1" : "0"),
      "process.env.SCIMATE_DESKTOP_PREVIEW": JSON.stringify(process.env.SCIMATE_DESKTOP_PREVIEW === "1" ? "1" : "0"),
      "process.env.SCIMATE_PRODUCT_BUILD_VERSION": JSON.stringify(config?.version ?? ""),
      "process.env.SCIMATE_BUILT_UPDATE_KIND": JSON.stringify(config?.kind ?? "upstream"),
      "process.env.SCIMATE_BUILT_UPDATE_REGISTRY": JSON.stringify(config?.registry ?? ""),
      "process.env.SCIMATE_BUILT_UPDATE_KEY": JSON.stringify(config?.publicKey ?? ""),
      ...(config?.kind === "release" ? {
        "process.env.PENGUIN_DESKTOP_SMOKE": '""',
        "process.env.PENGUIN_DESKTOP_SMOKE_SHOT": '""',
        "process.env.SCIMATE_DESKTOP_UPDATE_PROBE": '""',
        "process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN": '""',
      } : {}),
    },
  },
  {
    entry: { preload: "src/preload.ts" },
    format: ["cjs"],
    target: "node24",
    platform: "node",
    clean: false,
    sourcemap: true,
    splitting: false,
    external: ["electron"],
  },
]);
