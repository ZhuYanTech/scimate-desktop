import { unzipSync } from "fflate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import { assertSafeEntryPath } from "@prismshadow/penguin-library-http/skill-import-limits";

/** Decoded zip cap: the Skill archive's, which stays within the 20MB body limit after base64. */
export const MAX_PLUGIN_ARCHIVE_BYTES = 14 * 1024 * 1024;
/** A built package (dist/, type declarations, source maps) holds far more files than a Skill. */
export const MAX_PLUGIN_ARCHIVE_FILES = 2000;
export const MAX_PLUGIN_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_PLUGIN_TOTAL_BYTES = 50 * 1024 * 1024;

export function pluginTooLarge(): HttpError {
  return new HttpError(
    413,
    "plugin_too_large",
    `The plugin package exceeds the archive limits (${MAX_PLUGIN_ARCHIVE_FILES} files, 5MB per file, 50MB in all, a 14MB zip).`,
  );
}

const invalid = (message: string) => new HttpError(400, "plugin_archive_invalid", message);

/**
 * `unzipSync` bounded by the plugin caps, read from each entry's declared size before it inflates.
 * A directory entry is turned away before them: it carries no content, yet fflate inflates whatever
 * bytes an accepted entry holds, so it is never inflated, never returned and counts towards nothing.
 */
function unzipBounded(archive: Uint8Array): Record<string, Uint8Array> {
  let files = 0;
  let declared = 0;
  const seenRaw = new Set<string>();
  const seenFolded = new Map<string, string>();
  const seenDirs = new Map<string, string>();
  const seenFiles = new Set<string>();
  return unzipSync(archive, {
    filter: ({ name, originalSize }) => {
      if (name.endsWith("/")) return false;
      files += 1;
      declared += originalSize;
      if (
        files > MAX_PLUGIN_ARCHIVE_FILES ||
        originalSize > MAX_PLUGIN_FILE_BYTES ||
        declared > MAX_PLUGIN_TOTAL_BYTES
      ) {
        throw pluginTooLarge();
      }
      try {
        assertSafeEntryPath(name);
      } catch (err) {
        throw invalid(err instanceof Error ? err.message : String(err));
      }
      if (name.includes("\\") || name.startsWith("/") || name.includes("//")) {
        throw invalid(`Invalid zip entry path: ${name}`);
      }
      const segments = name.split("/");
      if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
        throw invalid(`Invalid zip entry path (non-canonical segment): ${name}`);
      }
      if (seenRaw.has(name)) {
        throw invalid(`Zip archive contains duplicate entry path '${name}'.`);
      }
      seenRaw.add(name);
      const folded = name.normalize("NFC").toLowerCase();
      const prior = seenFolded.get(folded);
      if (prior !== undefined) {
        throw invalid(
          `Zip archive contains colliding entry paths '${prior}' and '${name}' that resolve to the same destination.`,
        );
      }
      if (seenDirs.has(folded)) {
        throw invalid(`Zip archive entry '${name}' collides with a parent directory path.`);
      }
      for (let i = 1; i < segments.length; i++) {
        const rawDir = segments.slice(0, i).join("/");
        const dirPrefix = rawDir.normalize("NFC").toLowerCase();
        if (seenFiles.has(dirPrefix)) {
          throw invalid(`Zip archive entry '${name}' collides with a file at '${dirPrefix}'.`);
        }
        const existingDir = seenDirs.get(dirPrefix);
        if (existingDir !== undefined && existingDir !== rawDir) {
          throw invalid(
            `Zip archive contains colliding directory spellings '${existingDir}' and '${rawDir}'.`,
          );
        }
        seenDirs.set(dirPrefix, rawDir);
      }
      seenFolded.set(folded, name);
      seenFiles.add(folded);
      return true;
    },
  });
}

export function readPackageFiles(archive: Uint8Array): Map<string, Uint8Array> {
  if (archive.byteLength === 0) throw invalid("The zip archive is empty.");
  if (archive.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) throw pluginTooLarge();
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipBounded(archive);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw invalid("The upload is not a valid zip archive.");
  }
  const files = Object.entries(entries).filter(([name]) => !name.endsWith("/"));
  if (files.length === 0) throw invalid("The zip archive contains no files.");
  for (const [name] of files) {
    try {
      assertSafeEntryPath(name);
    } catch (err) {
      throw invalid(err instanceof Error ? err.message : String(err));
    }
    if (name.includes("\\") || name.startsWith("/") || name.includes("//")) {
      throw invalid(`Invalid zip entry path: ${name}`);
    }
    const segments = name.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
      throw invalid(`Invalid zip entry path (non-canonical segment): ${name}`);
    }
    if (segments.includes("node_modules")) {
      throw invalid(
        `node_modules is not part of a plugin package — installing it resolves the dependencies: ${name}`,
      );
    }
    // npm reads a .npmrc in the directory it runs in, and the package is packed in its own:
    // one in the zip would configure npm on the server. npm never packs one into a package.
    if (segments.at(-1) === ".npmrc") {
      throw invalid(
        `.npmrc is not part of a plugin package — it would configure npm on the server: ${name}`,
      );
    }
  }
  const names = files.map(([name]) => name);
  let prefix = "";
  if (!names.includes("package.json")) {
    const tops = new Set(names.map((name) => name.split("/", 1)[0]!));
    const dir = tops.size === 1 ? [...tops][0]! : undefined;
    if (dir === undefined || !names.includes(`${dir}/package.json`)) {
      throw invalid(
        "The zip must contain package.json at its root, or exactly one top-level directory containing it.",
      );
    }
    prefix = `${dir}/`;
  }
  const rel = new Map<string, Uint8Array>();
  const seenFolded = new Map<string, string>();
  for (const [name, data] of files) {
    const at = name.slice(prefix.length);
    // A file named like the top-level directory leaves nothing once the prefix is off.
    if (at === "") throw invalid(`Invalid zip entry path (names a directory): ${name}`);
    const folded = at.normalize("NFC").toLowerCase();
    const existing = seenFolded.get(folded);
    if (existing !== undefined) {
      throw invalid(
        `Zip archive contains colliding entry paths '${existing}' and '${at}' that resolve to the same destination.`,
      );
    }
    seenFolded.set(folded, at);
    rel.set(at, data);
  }

  return rel;
}
