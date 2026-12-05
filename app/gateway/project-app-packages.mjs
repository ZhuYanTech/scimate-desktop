import { localReleases } from "./local-app-catalog.mjs";
import { reservedApp } from "./system-apps.mjs";
import { createHash, randomBytes } from "node:crypto";
import { Script } from "node:vm";
import {
  readPackageFiles,
  MAX_PLUGIN_ARCHIVE_BYTES,
} from "../../source/packages/server/dist/package-files.js";
import {
  loadEngine,
  evaluateApp,
} from "../../penguin-local/project-app-engine.mjs";
import { failure, readBytes } from "./project-app-runtime.mjs";
import { projectToolDeclarations } from "./project-app-tool-schema.mjs";
import { researchAppMigration } from "./research-app-migration.mjs";
import { isAppProvider } from "./app-provider.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const entries = ["frontend.js", "frontend.css", "backend.js"];
const invalid = (message) => {
  throw new Error(message);
};
const keysAre = (object, keys) =>
  object && Object.keys(object).sort().join("|") === [...keys].sort().join("|");
const title = (value) =>
  typeof value === "string" && value.trim() && value.length <= 100;
export const releaseVersion = (value) =>
  typeof value === "string" && /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(value);
export const compareVersions = (next, current) => next.localeCompare(current, "en", { numeric: true });

async function validate(zip) {
  const files = readPackageFiles(zip);
  if (files.size !== 4 || !entries.every((name) => files.has(name)))
    invalid("Unexpected package contents.");
  const pkg = JSON.parse(Buffer.from(files.get("package.json")).toString());
  if (
    !keysAre(pkg, ["name", "version", "scimate"]) ||
    typeof pkg.name !== "string" ||
    !/^[a-z][a-z0-9-]{1,63}$/.test(pkg.name) ||
    !releaseVersion(pkg.version)
  )
    invalid("Invalid application ID or release version.");
  if (reservedApp(pkg.name)) invalid("System application IDs are reserved.");
  const spec = pkg.scimate;
  if (
    !keysAre(spec, ["api", "title", "titleZh", "storage", "integrity", ...(spec?.tools === undefined ? [] : ["tools"]), ...(spec?.provider === undefined ? [] : ["provider"])]) ||
    spec.api !== 1 ||
    (spec.provider !== undefined && !isAppProvider(spec.provider)) ||
    !title(spec.title) ||
    !title(spec.titleZh)
  )
    invalid("Invalid manifest or incompatible runtime version.");
  if (
    !keysAre(spec.storage, ["file", "table"]) ||
    typeof spec.storage.file !== "string" ||
    typeof spec.storage.table !== "string" ||
    spec.storage.table.startsWith("sqlite_") ||
    (spec.tools?.length && spec.storage.table === "scimate_tool_receipts") ||
    !/^[a-z][a-z0-9_-]{0,60}\.sqlite$/.test(spec.storage.file) ||
    !/^[a-z][a-z0-9_]{0,60}$/.test(spec.storage.table)
  )
    invalid("Invalid storage declaration.");
  if (
    !keysAre(spec.integrity, entries) ||
    entries.some((name) => digest(files.get(name)) !== spec.integrity[name])
  )
    invalid("Application file integrity check failed.");
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  const script = utf8.decode(files.get("frontend.js"));
  if (!script.trim()) invalid("Missing frontend entry.");
  new Script(script); // Syntax check only. The host never evaluates frontend code.
  const code = utf8.decode(files.get("backend.js"));
  const tools = projectToolDeclarations(pkg.name, spec.tools);
  const engine = await loadEngine();
  evaluateApp(engine, code);
  if (tools.length) evaluateApp(engine, code, undefined, "handleTool");
  const probe = evaluateApp(engine, code, {
    method: "GET",
    path: "/",
    body: null,
    state: null,
    project: { projectId: "validation" },
    members: [],
    userId: "validation",
  });
  if (probe?.status !== 200 || probe.data == null)
    invalid("Application did not pass the initial read check.");
  return {
    id: pkg.name,
    version: pkg.version,
    title: spec.title,
    titleZh: spec.titleZh,
    storage: spec.storage,
    provider: spec.provider,
    tools,
    hash: digest(zip),
    code,
    script,
    css: utf8.decode(files.get("frontend.css")),
  };
}

export function appFrame(app) {
  const nonce = randomBytes(20).toString("base64");
  const policy = `sandbox allow-scripts allow-forms allow-popups; default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
  return {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": policy,
      "referrer-policy": "no-referrer",
    },
    bytes: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${app.css.replace(/<\/style/gi, "<\\/style")}</style></head><body><div id="root"></div><script nonce="${nonce}">${app.script.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
  };
}

export function packageRegistry(db, rpc, root) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS project_app_packages (id TEXT PRIMARY KEY, version TEXT NOT NULL, title TEXT NOT NULL, titleZh TEXT NOT NULL, hash TEXT NOT NULL, storage TEXT NOT NULL, zip BLOB NOT NULL)",
  );
  db.exec(`CREATE TABLE IF NOT EXISTS project_app_source_art (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL, package TEXT NOT NULL,
    description TEXT, descriptionZh TEXT, icon BLOB, preview BLOB
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS project_app_source_provider (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL, provider TEXT, publisher TEXT
  )`);
  const sourceColumns = db.prepare("PRAGMA table_info(project_app_source_provider)").all();
  if (!sourceColumns.some(({ name }) => name === "publisher"))
    db.exec("ALTER TABLE project_app_source_provider ADD COLUMN publisher TEXT");
  const migration = researchAppMigration(db, root);
  const sourceArt = db.prepare("SELECT icon,preview FROM project_app_source_art WHERE id=? AND hash=?");
  const listed = db.prepare(`SELECT p.id,p.version,p.title,p.titleZh,p.hash,
    a.package AS npmPackage,a.description,a.descriptionZh,sp.provider,sp.publisher,a.icon IS NOT NULL AS hasIcon,
    a.preview IS NOT NULL AS hasPreview FROM project_app_packages p
    LEFT JOIN project_app_source_art a ON p.id=a.id AND p.hash=a.hash
    LEFT JOIN project_app_source_provider sp ON p.id=sp.id AND p.hash=sp.hash ORDER BY p.id`);
  const putSourceArt = db.prepare(`INSERT OR REPLACE INTO project_app_source_art
    (id,hash,package,description,descriptionZh,icon,preview) VALUES(?,?,?,?,?,?,?)`);
  const putSourceProvider = db.prepare("INSERT OR REPLACE INTO project_app_source_provider VALUES(?,?,?,?)");
  const dropSourceProvider = db.prepare("DELETE FROM project_app_source_provider WHERE id=?");
  const dropSourceArt = db.prepare("DELETE FROM project_app_source_art WHERE id=?");
  const storedPackage = db.prepare("SELECT version,hash,storage FROM project_app_packages WHERE id=?");
  const cache = new Map();
  const catalogArt = new Map();
  async function registerDirectory(directory) {
    const releases = localReleases(
      directory,
      MAX_PLUGIN_ARCHIVE_BYTES,
    );
    if (releases.some(({ manifest }) => manifest.id === "research-pm") && releases.some(({ manifest }) => manifest.id === "research-workspace"))
      throw Error("Local catalog cannot contain both identities of the research application.");
    for (const { manifest, zip, art } of releases) {
      const app = await validate(zip);
      if (
        ["id", "version", "title", "titleZh", "provider"].some(
          (key) => app[key] !== manifest[key],
        )
      )
        throw Error("Catalog does not match archive manifest.");
      // A local catalog contributes trusted releases on first use. Manual upgrades take precedence.
      if (!storedPackage.get(app.id) && !migration.archived(app.id)) {
        const result = install(app, zip, { trustedDirectory: true });
        if (result.status !== 201) {
          const { code, message } = result.data.error;
          if (code === "research_migration_unverified" || code === "research_migration_conflict") {
            console.warn(message);
            continue;
          }
          throw Error(message);
        }
      }
      catalogArt.set(app.id, { manifest, art });
    }
  }
  const list = () =>
    listed.all()
      .filter((row) => !reservedApp(row.id) && !migration.archived(row.id))
      .map(({ hash, npmPackage, description, descriptionZh, hasIcon, hasPreview, provider, publisher, ...row }) => {
        const release = catalogArt.get(row.id);
        const local = release?.manifest.sha256 === hash ? release : undefined;
        if (!npmPackage && !local) return row;
        const path = "/api/app-catalog-art/" + row.id + "/";
        return {
          ...row,
          ...(npmPackage ? { npmPackage } : {}),
          ...(publisher ? { publisher, ...(provider ? { provider } : {}) } : {}),
          description: description ?? local?.manifest.description,
          descriptionZh: descriptionZh ?? local?.manifest.descriptionZh,
          ...(hasIcon || local?.art.icon ? { icon: path + "icon" } : {}),
          ...(hasPreview || local?.art.preview ? { preview: path + "preview" } : {}),
        };
      });
  async function load(id) {
    if (migration.archived(id)) return;
    if (!cache.has(id)) {
      const row = db
        .prepare("SELECT hash,zip FROM project_app_packages WHERE id=?")
        .get(id);
      if (!row) return;
      // A concurrent import can replace this version while the interpreter initializes.
      const value = await validate(row.zip);
      if (storedPackage.get(id)?.hash === row.hash && !cache.has(id)) cache.set(id, value);
      if (!cache.has(id)) return load(id);
    }
    return migration.archived(id) ? undefined : cache.get(id);
  }

  async function manage(req, url, id, busy) {
    const who = await rpc(req, "/api/me");
    if (who.status !== 200) return who;
    if (!who.data.user.isAdmin)
      return failure(403, "admin_required", "Administrator required.");
    if (id && reservedApp(id))
      return failure(
        403,
        "system_package",
        "System applications cannot be exported.",
      );
    if (req.method === "GET" && !id)
      return { status: 200, data: { apps: list() } };
    if (req.method === "GET" && id) {
      const row = db
        .prepare("SELECT version,zip FROM project_app_packages WHERE id=?")
        .get(id);
      if (!row) return failure(404, "package_not_found", "Package not found.");
      return {
        status: 200,
        bytes: row.zip,
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${id}-${row.version}.zip"`,
        },
      };
    }
    if (req.method !== "POST" || id)
      return failure(405, "method_not_allowed", "Method not allowed.");
    if (req.headers["content-type"] !== "application/zip")
      return failure(
        415,
        "invalid_content_type",
        "Expected an application ZIP.",
      );
    try {
      return await apply(await readBytes(req, MAX_PLUGIN_ARCHIVE_BYTES), {
        replace: url.searchParams.get("replace"), busy,
      });
    } catch (err) {
      return failure(err.status ?? 400, "invalid_package", String(err.message).slice(0, 240));
    }
  }

  async function apply(zip, options) {
    try {
      const app = await validate(zip);
      return install(app, zip, options);
    } catch (err) {
      return failure(
        err.status === 413 ? 413 : 400,
        options.reviewed ? "invalid_source_package" : "invalid_package",
        String(err.message).slice(0, 240),
      );
    }
  }

  function install(app, zip, { replace, busy, reviewed, trustedDirectory }) {
    if (reviewed && (app.id !== reviewed.entry.id || app.version !== reviewed.entry.version ||
        (reviewed.entry.provider !== undefined && app.provider !== reviewed.entry.provider)))
      return failure(400, "invalid_source_package", "Application ZIP release does not match the reviewed catalog entry.");
    const hash = app.hash;
    const old = storedPackage.get(app.id);
    if (reviewed && (!reviewed.stillCurrent() || (old?.version ?? null) !== reviewed.current))
      return failure(409, "app_source_changed", "Application source or installed release changed. Review again.");
    const change = migration.prepare(app, { replace, busy, trustedDirectory, reviewed });
    if (change.error) return change.error;
    if (old?.hash === hash)
      return {
        status: 200,
        data: { id: app.id, version: app.version, unchanged: true },
      };
    if (old) {
      const compare = compareVersions(app.version, old.version);
      if (compare <= 0)
        return failure(
          409,
          "version_conflict",
          "A release must have a new, higher version.",
        );
      if (
        old.storage !== JSON.stringify([app.storage.file, app.storage.table])
      )
        return failure(
          409,
          "storage_conflict",
          "An update must preserve existing storage.",
        );
      if (replace !== old.version)
        return {
          status: 409,
          data: {
            error: {
              code: "confirm_update",
              message: "Confirm update of " + app.id,
              current: old.version,
              next: app.version,
            },
          },
        };
      if (busy(app.id))
        return failure(
          409,
          "app_busy",
          "Application is busy. Retry shortly.",
        );
    }
    const snapshot = change.snapshot?.();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT OR REPLACE INTO project_app_packages VALUES(?,?,?,?,?,?,?)").run(
        app.id, app.version, app.title, app.titleZh, hash,
        JSON.stringify([app.storage.file, app.storage.table]), zip,
      );
      if (reviewed) {
        const { entry, art } = reviewed;
        putSourceArt.run(app.id, hash, entry.package, entry.description ?? null,
          entry.descriptionZh ?? null, art.icon ?? null, art.preview ?? null);
      } else {
        dropSourceArt.run(app.id);
      }
      if (reviewed?.provenance?.publisher)
        putSourceProvider.run(app.id, hash, reviewed.provenance.provider ?? "", reviewed.provenance.publisher);
      else dropSourceProvider.run(app.id);
      if (snapshot) migration.commit(change.old, snapshot);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    cache.set(app.id, app);
    return { status: 201, data: { id: app.id, version: app.version } };
  }
  async function artwork(req, id, kind) {
    const me = await rpc(req, "/api/me");
    if (me.status !== 200) return me;
    const hash = storedPackage.get(id)?.hash;
    const release = catalogArt.get(id);
    const bytes = hash && (
      sourceArt.get(id, hash)?.[kind] ?? (release?.manifest.sha256 === hash && release.art[kind])
    );
    return bytes && req.method === "GET"
      ? { status: 200, headers: { "content-type": "image/png", "cache-control": "private, no-store", "x-content-type-options": "nosniff" }, bytes }
      : failure(404, "not_found", "Artwork unavailable.");
  }
  return { list, load, manage, registerDirectory, artwork, apply, migration,
    current: (app) => !migration.archived(app.id) && storedPackage.get(app.id)?.hash === app.hash };
}
