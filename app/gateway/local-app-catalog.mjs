// The deployment selects this directory. Neither application manifests nor HTTP
// requests can select a filesystem path, a remote URL or an executable.
import { readFileSync, lstatSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

function localFile(dir, name, limit) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name))
    throw Error("Invalid catalog filename.");
  const path = join(dir, name);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > limit) throw Error("Invalid catalog file.");
  return readFileSync(path);
}
export function localReleases(directory, archiveLimit) {
  if (!directory) return [];
  const root = resolve(directory);
  const dirs = existsSync(join(root, "catalog.json"))
    ? [root]
    : readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(root, entry.name));
  return dirs.map((dir) => {
    const manifest = JSON.parse(localFile(dir, "catalog.json", 16384));
    for (const key of [
      "id",
      "version",
      "title",
      "titleZh",
      "description",
      "descriptionZh",
    ]) {
      if (
        typeof manifest[key] !== "string" ||
        !manifest[key].trim() ||
        manifest[key].length > 400
      )
        throw Error("Incomplete catalog metadata.");
    }
    const zip = localFile(dir, manifest.archive, archiveLimit);
    if (createHash("sha256").update(zip).digest("hex") !== manifest.sha256)
      throw Error("Catalog archive checksum mismatch.");
    const art = {};
    for (const name of ["icon", "preview"]) {
      if (!manifest[name]) continue;
      const png = localFile(dir, manifest[name], 4 * 1024 * 1024);
      if (!png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
        throw Error("Invalid catalog artwork.");
      art[name] = png;
    }
    return { manifest, zip, art };
  });
}
