// Ship only the validated catalog inputs, excluding anything else in the operator's directory.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { localReleases } from "../app/gateway/local-app-catalog.mjs";
import { copyTrustedSystemCatalog } from "../app/gateway/system-app-packages.mjs";
import { MAX_PLUGIN_ARCHIVE_BYTES, shippedApps } from "../source/packages/server/dist/package-files.js";
for (const { manifest, zip, art } of localReleases(
  process.env.SCIMATE_APP_CATALOG,
  MAX_PLUGIN_ARCHIVE_BYTES,
)) {
  if (!/^[a-z][a-z0-9-]{1,63}$/.test(manifest.id))
    throw Error("Invalid catalog ID.");
  const dir = join(process.argv[2], manifest.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "catalog.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, manifest.archive), zip);
  for (const [key, bytes] of Object.entries(art))
    writeFileSync(join(dir, manifest[key]), bytes);
}

copyTrustedSystemCatalog(process.env.SCIMATE_SYSTEM_APP_CATALOG, shippedApps, (file, bytes) => {
  const dir = join(dirname(process.argv[2]), "system-app-catalog");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), bytes);
});
