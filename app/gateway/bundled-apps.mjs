import { reservedApp } from "./system-apps.mjs";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { packageRegistry, appFrame } from "./project-app-packages.mjs";
import { projectAppSources } from "./project-app-sources.mjs";
import { failure, runProjectApp } from "./project-app-runtime.mjs";
import { projectAppAuthorizations } from "./project-app-authorizations.mjs";

const route =
  /^\/api\/projects\/([\w-]+)\/bundled-apps(?:\/([\w-]+)(?:\/(api|frame|enabled)(\/.*)?)?)?$/;
const packages = /^\/api\/project-app-packages(?:\/([a-z][a-z0-9-]{1,63}))?$/;
export const isBundledAppPath = (path) =>
  /^\/api\/(?:projects\/[^/]+\/bundled-apps|project-app-packages|project-app-sources|app-catalog-art)(?:\/|$)/.test(
    path,
  );
const response = (data) => ({ status: 200, data });
const missing = () =>
  failure(404, "app_not_found", "Application unavailable in this project.");

export function projectApps({ db, root, projectsFor, rpc, catalog }) {
  const registry = packageRegistry(db, rpc, root);
  db.exec(`CREATE TABLE IF NOT EXISTS bundled_app_installs (
    project_id TEXT NOT NULL, project_created_at TEXT NOT NULL, app_id TEXT NOT NULL,
    PRIMARY KEY(project_id, project_created_at, app_id)
  )`);
  const columns = db.prepare("PRAGMA table_info(bundled_app_installs)").all();
  if (!columns.some((col) => col.name === "enabled")) {
    db.exec(
      "ALTER TABLE bundled_app_installs ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1",
    );
  }
  if (!columns.some((col) => col.name === "tool_generation")) {
    db.exec("ALTER TABLE bundled_app_installs ADD COLUMN tool_generation TEXT NOT NULL DEFAULT ''");
  }
  const records = db.prepare(
    "SELECT app_id,enabled FROM bundled_app_installs WHERE project_id=? AND project_created_at=?",
  );
  const installed = db.prepare(
    "SELECT enabled,tool_generation FROM bundled_app_installs WHERE project_id=? AND project_created_at=? AND app_id=?",
  );
  const install = db.prepare(
    "INSERT OR IGNORE INTO bundled_app_installs(project_id,project_created_at,app_id,tool_generation) VALUES (?,?,?,?)",
  );
  const uninstall = db.prepare(
    "DELETE FROM bundled_app_installs WHERE project_id=? AND project_created_at=? AND app_id=?",
  );
  const toggle = db.prepare(
    "UPDATE bundled_app_installs SET enabled=?,tool_generation=? WHERE project_id=? AND project_created_at=? AND app_id=?",
  );
  const active = new Map();
  const busy = (id) => [...active.values()].some((row) => row.id === id);
  const sources = rpc && projectAppSources(db, rpc, registry, busy);

  async function handle(req, url, path) {
    if (req.headers["x-penguin-server"] || url.searchParams.has("server"))
      return missing();
    const art = /^\/api\/app-catalog-art\/([a-z0-9-]+)\/(icon|preview)$/.exec(
      path,
    );
    if (art) return registry.artwork(req, art[1], art[2]);
    const manage = packages.exec(path);
    if (manage) return registry.manage(req, url, manage[1], busy);
    const locale = url.searchParams.get("locale");
    if (/^\/api\/project-app-sources(?:\/|$)/.test(path))
      return sources ? sources.handle(req, path, locale) : missing();
    const match = route.exec(path);
    if (!match) return missing();
    const [, projectId, requestedApp, action, suffix] = match;
    if (suffix && action !== "api") return missing();
    const available = await projectsFor(req);
    if (available.status !== 200) return available;
    const project = available.data.projects.find(
      (item) => item.projectId === projectId,
    );
    if (!project) return missing();
    const appId = registry.migration.routeId(requestedApp);
    if (appId && reservedApp(appId))
      return failure(
        403,
        "system_package",
        "System applications only support activation.",
      );
    const key = [projectId, project.createdAt];
    const canManage = project.role === "owner";
    const apps = catalog ?? registry.list();
    const describe = (id, app, row) => ({
      id,
      aliases: registry.migration.aliases(id),
      ...(app
        ? {
            description: app.description,
            descriptionZh: app.descriptionZh,
            icon: app.icon,
            preview: app.preview,
            npmPackage: app.npmPackage,
            provider: app.provider,
            publisher: app.publisher,
          }
        : {}),
      title: app?.title ?? id,
      titleZh: app?.titleZh ?? id,
      version: app?.version,
      available: !!app,
      installed: !!row,
      enabled: !!row?.enabled,
    });
    if (!appId && req.method === "GET") {
      const rows = new Map(records.all(...key).map((row) => [row.app_id, row]));
      const listed = apps.map((app) => describe(app.id, app, rows.get(app.id)));
      for (const [id, row] of rows)
        if (!listed.some((app) => app.id === id))
          listed.push(describe(id, null, row));
      const who = sources && await rpc(req, "/api/me");
      const isAdmin = who?.status === 200 && who.data.user.isAdmin;
      if (isAdmin) await sources.ensureOfficial();
      return response({
        canManage,
        ...(isAdmin ? { pending: sources.available(apps, locale),
          ...(sources.unavailable() ? { sourceUnavailable: true } : {}) } : {}),
        apps: listed.filter(
          (app) =>
            canManage || (app.installed && (app.enabled || !app.available)),
        ),
      });
    }
    const item = apps.find((app) => app.id === appId);
    const row = installed.get(...key, appId);
    if (!item && !row) return missing();
    const scope = JSON.stringify([...key, appId]);
    if (action === "api" || action === "frame") {
      if (!row?.enabled || !item) return missing();
      if (action === "frame" && req.method !== "GET") return missing();
      const lease = active.get(scope) ?? { id: appId, count: 0 };
      lease.count++;
      active.set(scope, lease);
      try {
        const app = catalog ? item : await registry.load(appId);
        if (action === "frame") return appFrame(app);
        const dataDir = join(
          root,
          "projects",
          projectId,
          "bundled-apps",
          registry.migration.storageId(appId),
        );
        mkdirSync(dataDir, { recursive: true, mode: 0o700 });
        const context = {
          req,
          path: suffix || "/",
          projectId,
          project,
          role: project.role,
          dataDir,
          rpc: (path, method, body) => rpc(req, path, method, body),
        };
        return catalog
          ? await app.handle(context)
          : await runProjectApp(app, context);
      } finally {
        if (--lease.count === 0) active.delete(scope);
      }
    }
    if (!action && req.method === "GET")
      return row?.enabled && item
        ? response(describe(appId, item, row))
        : missing();
    if (!["PUT", "DELETE"].includes(req.method))
      return failure(405, "method_not_allowed", "Method not allowed.");
    if (!canManage)
      return failure(
        403,
        "owner_required",
        "Only the project owner can manage applications.",
      );
    if (req.method === "DELETE" && active.has(scope))
      return failure(
        409,
        "app_busy",
        "An application request is in progress. Retry when it finishes.",
      );
    if (action === "enabled") {
      if (!row || (!item && req.method === "PUT")) return missing();
      const enabled = req.method === "PUT" ? 1 : 0;
      if (enabled !== row.enabled) toggle.run(enabled, randomUUID(), ...key, appId);
    } else if (req.method === "DELETE") uninstall.run(...key, appId);
    else if (item) install.run(...key, appId, randomUUID());
    else return missing();
    return response(describe(appId, item, installed.get(...key, appId)));
  }
  handle.registerDirectory = registry.registerDirectory;
  handle.toolAccess = { registry, records, installed, authorizations: projectAppAuthorizations(db) };
  return handle;
}
