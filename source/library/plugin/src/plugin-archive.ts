/**
 * A plugin package as a zip, both ways: what an admin uploads to install a plugin on the server,
 * and what Export downloads. The zip holds the package directory as npm has it — `package.json`
 * at its root, or inside exactly one top-level directory — without `node_modules/`, which an
 * install resolves.
 *
 * On the way in nothing is trusted that has not been checked: the caps are read from the
 * central directory before a byte inflates (as the Skill archive's are), every path is
 * zip-slip-checked, and the package passes unified admission (`vet.ts`): pure native/data
 * backing packages with a valid `package.json` are admitted without an `ifaces.json`; packages
 * declaring runtime modules require a valid `ifaces.json` and code entry; library plugins are
 * checked with the library's own reader. Installing it is then npm's (plugin/install.ts).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strFromU8, zipSync } from "fflate";
import { PLUGIN_NAME_PATTERN, readLibraryPackage } from "@prismshadow/penguin-core";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { PACKAGE_NAME } from "./loader.js";
import { packedFiles } from "./packlist.js";
import { vetPluginDirectory } from "./vet.js";
import { MAX_PLUGIN_ARCHIVE_BYTES, MAX_PLUGIN_ARCHIVE_FILES, MAX_PLUGIN_FILE_BYTES, MAX_PLUGIN_TOTAL_BYTES, pluginTooLarge, readPackageFiles } from "./package-files.js";
export { MAX_PLUGIN_ARCHIVE_BYTES, MAX_PLUGIN_ARCHIVE_FILES, MAX_PLUGIN_FILE_BYTES, MAX_PLUGIN_TOTAL_BYTES, pluginTooLarge } from "./package-files.js";

/** A release version: `1.2.3`, with an optional pre-release and build tag. */
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const invalid = (message: string) => new HttpError(400, "plugin_archive_invalid", message);

/** A package name without its scope: the plugin name the library lists it under. */
export function unscopedName(packageName: string): string {
  return packageName.slice(packageName.lastIndexOf("/") + 1);
}

/** An uploaded package, checked: what it is, and its files relative to the package directory. */
export interface PluginArchive {
  name: string;
  version: string;
  files: Map<string, Uint8Array>;
  /** It contributes Skills, a hook package, MCP servers or workbenches (the library lists it). */
  library: boolean;
  /** It carries server modules (a Project's plugin list loads it). */
  modules: boolean;
}

/**
 * Decodes and checks an uploaded plugin zip. Refuses (400 `plugin_archive_invalid`, saying why)
 * a corrupt or empty zip, a path leaving the package, `node_modules/`, a `.npmrc`, a layout without
 * package.json at the top, a package.json without a valid npm name — whose unscoped part is a
 * plugin name — or release version, and a package that is not a plugin or that the library
 * would not read; 413 `plugin_too_large` over the caps.
 */
export async function parsePluginArchive(archive: Uint8Array): Promise<PluginArchive> {
  const rel = readPackageFiles(archive);
  let manifest: { name?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(strFromU8(rel.get("package.json")!)) as typeof manifest;
  } catch {
    throw invalid("package.json is not valid JSON.");
  }
  const name = manifest.name;
  if (typeof name !== "string" || !PACKAGE_NAME.test(name)) {
    throw invalid(
      "package.json must name the package with a valid npm name (`name` or `@scope/name`).",
    );
  }
  if (!PLUGIN_NAME_PATTERN.test(unscopedName(name))) {
    throw invalid(
      `${JSON.stringify(name)} is not a plugin name: letters, digits, "_" and "-" only.`,
    );
  }
  if (typeof manifest.version !== "string" || !SEMVER.test(manifest.version)) {
    throw invalid("package.json must carry a release version such as 1.2.0.");
  }

  // Vet the exact publishable file set that `installFiles` will pack (applying package.json
  // `files` and `.npmignore` once), while returning the original validated `rel` map so the
  // installer runs that single pack pass once without dropping `.npmignore` exceptions.
  const published = new Map<string, Uint8Array>(
    packedFiles(rel).map((entry) => [entry, rel.get(entry)!]),
  );
  if (rel.has("ifaces.json") && !published.has("ifaces.json")) {
    throw invalid(
      `ifaces.json is present in the archive but excluded by package.json "files" — add "ifaces.json" to "files" so the plugin declaration survives packing.`,
    );
  }
  const { library, modules } = await checkWithLibrary(published);
  return { name, version: manifest.version, files: rel, library, modules };
}

/**
 * Vets a package's publishable tree (in a temp copy, removed after) under the same unified
 * admission rule used on installed directories: pure native/data backing packages pass without
 * an `ifaces.json`; packages declaring runtime modules require a valid `ifaces.json` and entry;
 * library plugins are additionally checked with `readLibraryPackage`.
 */
async function checkWithLibrary(
  files: ReadonlyMap<string, Uint8Array>,
): Promise<{ library: boolean; modules: boolean }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-plugin-check-"));
  const inPackage = (err: unknown) =>
    invalid(
      (err instanceof Error ? err.message : String(err))
        .split(dir + path.sep)
        .join("")
        .split(dir)
        .join("."),
    );
  try {
    for (const [rel, bytes] of files) {
      const file = path.join(dir, ...rel.split("/"));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes);
    }
    const vetted = vetPluginDirectory(dir);
    if (!vetted.ok) {
      throw invalid(vetted.reason);
    }
    if (vetted.library) {
      try {
        readLibraryPackage(dir);
      } catch (err) {
        throw inPackage(err);
      }
    }
    return { library: vetted.library, modules: vetted.modules };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * A package directory as the zip Export downloads: every regular file under a single top-level
 * `<rootName>/` directory, `node_modules/` and `.git/` left out, symlinks skipped. The import
 * caps hold on the way out — a package past them could not be imported back (413).
 */
export async function zipPluginPackage(dir: string, rootName: string): Promise<Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const seenFolded = new Map<string, string>();
  const seenDirs = new Map<string, string>();
  let count = 0;
  let total = 0;
  const walk = async (at: string, rel: string): Promise<void> => {
    const entries = await fs.readdir(at, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const child = path.join(at, entry.name);
      const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(child, childRel);
      } else if (entry.isFile()) {
        const fullEntryPath = `${rootName}/${childRel}`;
        const segments = fullEntryPath.split("/");
        const folded = fullEntryPath.normalize("NFC").toLowerCase();
        const prior = seenFolded.get(folded);
        if (prior !== undefined) {
          throw invalid(
            `Package contains colliding paths '${prior}' and '${fullEntryPath}' that cannot round-trip.`,
          );
        }
        if (seenDirs.has(folded)) {
          throw invalid(
            `Package path '${fullEntryPath}' collides with directory '${seenDirs.get(folded)}' and cannot round-trip.`,
          );
        }
        for (let i = 1; i < segments.length; i++) {
          const rawDir = segments.slice(0, i).join("/");
          const dirKey = rawDir.normalize("NFC").toLowerCase();
          if (seenFolded.has(dirKey)) {
            throw invalid(
              `Package directory '${rawDir}' collides with file '${seenFolded.get(dirKey)}' and cannot round-trip.`,
            );
          }
          const existingDir = seenDirs.get(dirKey);
          if (existingDir !== undefined && existingDir !== rawDir) {
            throw invalid(
              `Package contains colliding directory spellings '${existingDir}' and '${rawDir}' that cannot round-trip.`,
            );
          }
          seenDirs.set(dirKey, rawDir);
        }
        seenFolded.set(folded, fullEntryPath);
        const bytes = await fs.readFile(child);
        count += 1;
        total += bytes.byteLength;
        if (
          count > MAX_PLUGIN_ARCHIVE_FILES ||
          bytes.byteLength > MAX_PLUGIN_FILE_BYTES ||
          total > MAX_PLUGIN_TOTAL_BYTES
        ) {
          throw pluginTooLarge();
        }
        out[fullEntryPath] = new Uint8Array(bytes);
      }
    }
  };
  await walk(dir, "");
  const zip = zipSync(out);
  if (zip.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) throw pluginTooLarge();
  return zip;
}

/** The download: the zip as an attachment named `<name>-v<version>.zip` (`<name>.zip` without a version). */
export function pluginArchiveResponse(
  zip: Uint8Array,
  packageName: string,
  version: string,
): Response {
  const name = unscopedName(packageName);
  const fileName = version === "" ? `${name}.zip` : `${name}-v${version}.zip`;
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
