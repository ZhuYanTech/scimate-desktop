import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [, , sourceArg, snapshotArg, destinationArg] = process.argv;
if (!sourceArg || !snapshotArg || !destinationArg)
  throw Error("Usage: node scripts/restore-research-app-migration.mjs <stopped-native-root> <backup-directory> <new-native-root>");
const source = realpathSync(sourceArg);
const snapshot = realpathSync(snapshotArg);
const destination = join(realpathSync(dirname(resolve(destinationArg))), basename(resolve(destinationArg)));
if (destination.startsWith(source + sep) || lstatSync(destination, { throwIfNoEntry: false }) || existsSync(join(source, "server.lock")))
  throw Error("Stop the source instance and select a new destination outside its data root.");

const registry = "organization-hierarchy.sqlite";
const manifest = JSON.parse(readFileSync(join(snapshot, "snapshot.json"), "utf8"));
const files = manifest.files;
if (manifest.migration !== "research-workspace/research-pm" || !Array.isArray(files) ||
    !files.includes(registry) || new Set(files).size !== files.length || files.some((name) => name !== registry &&
      !/^projects\/[\w-]+\/bundled-apps\/research-workspace\/research\.sqlite$/.test(name)))
  throw Error("Invalid research migration backup.");

for (const name of files) {
  const file = join(snapshot, name);
  if (lstatSync(file).isSymbolicLink() || realpathSync(file) !== file)
    throw Error("Invalid research migration backup file.");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok") throw Error(`Corrupt backup: ${name}`);
  } finally {
    db.close();
  }
}

const stage = mkdtempSync(join(dirname(destination), ".scimate-restore-"));
try {
  cpSync(source, stage, { recursive: true, verbatimSymlinks: true });
  function clean(name) {
    const target = join(stage, name);
    if (realpathSync(dirname(target)) !== dirname(target)) throw Error("Invalid application data directory.");
    for (const ext of ["", "-journal", "-wal", "-shm"]) rmSync(target + ext, { force: true });
    return target;
  }
  const projects = join(stage, "projects");
  for (const project of existsSync(projects) ? readdirSync(projects, { withFileTypes: true }) : []) {
    if (!project.isDirectory()) continue;
    const directory = join("projects", project.name, "bundled-apps", "research-workspace");
    if (existsSync(join(stage, directory))) clean(join(directory, "research.sqlite"));
  }
  for (const name of files) {
    mkdirSync(dirname(join(stage, name)), { recursive: true, mode: 0o700 });
    const target = clean(name);
    cpSync(join(snapshot, name), target);
  }
  if (lstatSync(destination, { throwIfNoEntry: false }) || existsSync(join(source, "server.lock")))
    throw Error("Source or destination changed during recovery.");
  renameSync(stage, destination);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
console.log(destination);
