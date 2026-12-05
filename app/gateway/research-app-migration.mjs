import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { failure } from "./project-app-runtime.mjs";

const legacyId = "research-workspace";
const nextId = "research-pm";
const firstRelease = "0.1.0";
const file = "research.sqlite";
const storage = JSON.stringify([file, "boards"]);
const accepted = {
  "1.1.3": "e5d04eab377e3d7d5f55cb8e281a30837af8edb20cf0f98110600731a97beba4",
  "1.1.4": "b232ec7ca418d70adaffb572ed242376a5f30bfc1e3721cedb90ddea7d558b1d",
};

export function researchAppMigration(db, root) {
  db.exec(`CREATE TABLE IF NOT EXISTS research_app_migration (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), legacy_version TEXT NOT NULL,
    legacy_hash TEXT NOT NULL, backup TEXT NOT NULL, applied_at TEXT NOT NULL
  )`);
  const applied = db.prepare("SELECT 1 FROM research_app_migration WHERE singleton=1");
  const archived = (id) => id === legacyId && !!applied.get();
  const routeId = (id) => archived(id) ? nextId : id;
  const storageId = (id) => id === nextId && applied.get() ? legacyId : id;
  const aliases = (id) => storageId(id) !== id ? [legacyId] : undefined;
  const status = () => root && db.prepare(
    "SELECT version,hash,storage FROM project_app_packages WHERE id=?",
  ).get(legacyId);
  const verified = (row) => row && accepted[row.version] === row.hash && row.storage === storage;
  function candidate(id, version) {
    if (id !== nextId || version !== firstRelease || applied.get()) return;
    const row = status();
    if (verified(row)) return { id: legacyId, version: row.version };
  }

  function prepare(app, { replace, busy, trustedDirectory, reviewed }) {
    if (archived(app.id)) return { error: failure(409, "app_migrated", "This package was replaced by research-pm.") };
    if (root && app.id === legacyId && db.prepare("SELECT 1 FROM project_app_packages WHERE id=?").get(nextId))
      return { error: failure(409, "research_migration_conflict", "Research PM is already installed on this host.") };
    if (!root || app.id !== nextId || applied.get()) return {};
    const old = status();
    const installs = db.prepare("SELECT 1 FROM bundled_app_installs WHERE app_id=? LIMIT 1");
    const projectsDir = join(root, "projects");
    const projectDirectory = lstatSync(projectsDir, { throwIfNoEntry: false });
    if (projectDirectory && !projectDirectory.isDirectory()) throw Error("Invalid project application storage root.");
    const projects = projectDirectory
      ? readdirSync(projectsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
      : [];
    const dirs = (id) => projects.map((project) => join(projectsDir, project, "bundled-apps", id));
    const previous = dirs(legacyId);
    if (!old && !installs.get(legacyId) && !previous.some(exists)) return {};
    if (!verified(old) || app.version !== firstRelease || JSON.stringify([app.storage.file, app.storage.table]) !== storage)
      return { error: failure(409, "research_migration_unverified", "Migration requires the verified research-workspace 1.1.3 or 1.1.4 archive and research-pm 0.1.0.") };
    const bytes = db.prepare("SELECT zip FROM project_app_packages WHERE id=?").get(legacyId).zip;
    if (createHash("sha256").update(bytes).digest("hex") !== old.hash)
      return { error: failure(409, "research_migration_unverified", "The stored legacy ZIP does not match its verified release.") };
    if (installs.get(nextId) || dirs(nextId).some(exists))
      return { error: failure(409, "research_migration_conflict", "Research PM already has project data or installations.") };
    if (reviewed && reviewed.migrationFrom?.version !== old.version)
      return { error: failure(409, "app_source_changed", "The application migration changed. Review again.") };
    if (!trustedDirectory && !reviewed && replace !== old.version) {
      const error = failure(409, "confirm_update", "Confirm migration from research-workspace to research-pm.");
      Object.assign(error.data.error, { current: old.version, next: app.version, previousId: legacyId });
      return { error };
    }
    if (busy?.(legacyId) || busy?.(nextId))
      return { error: failure(409, "app_busy", "An application request is in progress. Retry when it finishes.") };
    return { snapshot: () => backup(db, root, projectsDir, previous), old };
  }

  function commit(old, snapshot) {
    // Authorization row keys move before the install keys. Updating an install does
    // not trigger the existing DELETE cascade used to discard grants on uninstall.
    db.prepare("UPDATE project_app_authorizations SET app_id=?, revision=lower(hex(randomblob(16))) WHERE app_id=?")
      .run(nextId, legacyId);
    db.prepare("UPDATE bundled_app_installs SET app_id=?, tool_generation=lower(hex(randomblob(16))) WHERE app_id=?")
      .run(nextId, legacyId);
    db.prepare("INSERT INTO research_app_migration VALUES (1,?,?,?,?)")
      .run(old.version, old.hash, snapshot, new Date().toISOString());
  }

  return { archived, routeId, storageId, aliases, candidate, prepare, commit };
}

const exists = (path) => !!lstatSync(path, { throwIfNoEntry: false });

function backup(db, root, projectsDir, directories) {
  const parent = join(root, "app-migration-backups");
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  if (realpathSync(parent) !== resolve(parent)) throw Error("Invalid migration backup directory.");
  const snapshot = mkdtempSync(join(parent, "research-pm-"));
  const files = [];
  db.prepare("VACUUM INTO ?").run(join(snapshot, "organization-hierarchy.sqlite"));
  for (const dir of directories) {
    if (!exists(dir)) continue;
    const source = join(dir, file);
    if (realpathSync(dir) !== resolve(dir) || ["", "-wal", "-shm", "-journal"].some((suffix) => {
      const stat = lstatSync(source + suffix, { throwIfNoEntry: false });
      return stat && !stat.isFile();
    })) throw Error("Invalid legacy application storage directory.");
    if (!exists(source)) continue;
    const name = relative(projectsDir, source);
    const output = join(snapshot, "projects", name);
    mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
    const projectDb = new DatabaseSync(source, { readOnly: true });
    try {
      projectDb.prepare("VACUUM INTO ?").run(output);
    } finally {
      projectDb.close();
    }
    files.push("projects/" + name);
  }
  writeFileSync(join(snapshot, "snapshot.json"), JSON.stringify({
    migration: "research-workspace/research-pm", files: ["organization-hierarchy.sqlite", ...files],
  }) + "\n", { mode: 0o600 });
  return relative(root, snapshot);
}
