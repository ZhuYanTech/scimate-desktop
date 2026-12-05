import brand from "../../../../app/brand/brand.json";
import { readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";

export const MANIFEST_FILE = "manifest.webmanifest";
/** The generated manifest, served at `/manifest.webmanifest` and emitted into every build. */
export interface AppManifest {
  name: string;
  short_name: string;
  description: string;
  version: string;
  start_url: string;
  scope: string;
  display: "standalone";
  icons: { src: string; sizes: string; type: "image/png" }[];
}

/** The package.json this plugin reads: the fields the manifest is generated from. */
export interface ManifestPackage {
  name?: string;
  version?: string;
  description?: string;
  /** Overrides the install label when a release wants one shorter than "PenguinHarness". */
  penguin?: { shortName?: string };
}

/** Service identity and install icons, with the runtime version of this build. */
export function appManifest(pkg: ManifestPackage): AppManifest {
  return {
    name: brand.name,
    short_name: pkg.penguin?.shortName ?? brand.shortName,
    description: brand.description,
    version: pkg.version ?? "0.0.0",
    start_url: "/",
    scope: "/",
    display: "standalone",
    icons: ([192, 512] as const).map(size => ({src: brand.icons[size], sizes: `${size}x${size}`, type: "image/png"})),
  };
}

/** This package's `package.json`, read once per plugin. */
function readPackage(): ManifestPackage {
  return JSON.parse(
    readFileSync(new URL("../../web/package.json", import.meta.url), "utf8"),
  ) as ManifestPackage;
}

export interface PenguinManifestPlugin {
  name: string;
  /** The generated manifest as JSON, for the dev middleware and the build emitter. */
  generateBundle: (this: {
    emitFile(file: { type: "asset"; fileName: string; source: string }): string;
  }) => void;
}

/** The dev-server middleware: answers `/manifest.webmanifest` from the package.json. */
export function manifestMiddleware(
  manifest: AppManifest,
): (req: { url?: string }, res: ServerResponse, next: () => void) => void {
  const body = JSON.stringify(manifest, null, 2);
  return (req, res, next) => {
    if (req.url?.split("?")[0] !== `/${MANIFEST_FILE}`) return next();
    res.statusCode = 200;
    res.setHeader("content-type", "application/manifest+json; charset=utf-8");
    res.end(body);
  };
}

export function penguinManifest(): PenguinManifestPlugin {
  const pkg = readPackage();
  const manifest = appManifest(pkg);
  return {
    name: "penguin:manifest",
    // Build only: Vite never calls generateBundle from the dev server; there the
    // middleware above answers instead, from the same generated document.
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: MANIFEST_FILE,
        source: JSON.stringify(manifest, null, 2),
      });
    },
    // Vitest's config embeds vite 5 (see vitest.config.ts), so the dev-server hook is typed
    // structurally here rather than through vite's own Plugin type.
    configureServer(server: {
      middlewares: { use: (fn: ReturnType<typeof manifestMiddleware>) => void };
    }) {
      server.middlewares.use(manifestMiddleware(manifest));
    },
  } as PenguinManifestPlugin & { configureServer: unknown };
}
