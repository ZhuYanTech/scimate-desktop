import { join } from "node:path";
import { shippedApps as definitions } from "../../source/packages/server/dist/package-files.js";
import { failure } from "./project-app-runtime.mjs";
import { systemAppPackages } from "./system-app-packages.mjs";

export const systemPolicyPath = (root) => join(root, "organization-hierarchy.sqlite");
export const reservedApp = (id) =>
  definitions.some((app) => app.id === id) ||
  ["apps", "terminal", "builtin-browser"].includes(id);
export const systemPath = (path) => /^\/api\/system-apps(?:\/|$)/.test(path);
const stopped = () =>
  failure(
    409,
    "system_app_disabled",
    "System application disabled by the administrator.",
  );

// These are the dedicated management surfaces. Read APIs also used by chat, model
// routing, machine forwarding, metering and per-session tools remain available.
export function managementApp(path, method) {
  const tool =
    /^\/api\/(terminals|builtin-browser)\/projects\/[^/]+\/session-resources(?:\/|$)/.exec(
      path,
    );
  if (tool)
    return tool[1] === "terminals"
      ? "session-tools-terminal"
      : "session-tools-builtin-browser";
  if (/^\/api\/plugins\/(market|registry)(?:\/|$)/.test(path)) return "plugins";
  const project =
    /^\/api\/projects\/[^/]+\/(usage|benchmarks|models|machines)(?:\/(.*))?$/.exec(
      path,
    );
  if (!project) return;
  const [, area, sub] = project;
  if (area === "usage") return "usage";
  if (area === "benchmarks") return "benchmark";
  if (
    area === "models" &&
    (method === "PUT" ||
      /^(providers|sync-presets|test|detect|detect-vision|list|balance)(?:\/|$)/.test(
        sub ?? "",
      ))
  )
    return "models";
  if (area === "machines" && sub && !sub.endsWith("/dirs")) return "machines";
}

export function systemAppPolicy(db, rpc, directory) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS disabled_system_apps (id TEXT PRIMARY KEY)",
  );
  const packages = systemAppPackages(db, definitions, directory);
  const off = db.prepare("SELECT 1 FROM disabled_system_apps WHERE id=?");
  async function refusal(req, path, result) {
    const project = path.match(/\/projects\/([^/]+)/)?.[1];
    const auth = await rpc(req,project ? "/api/projects" : "/api/me");
    if (auth.status !== 200) return auth;
    if (project && !auth.data.projects.some(item => item.projectId === project))
      return failure(404,"project_not_found","Project unavailable.");
    return result;
  }
  const handle = async (req, path) => {
    if (systemPath(path)) {
      const me = await rpc(req, "/api/me");
      if (me.status !== 200) return me;
      const admin = me.data.user.isAdmin;
      const [, , , id, action, extra] = path.split("/");
      if (!id && req.method === "GET") {
        const force = new URL(req.url ?? "/", "http://localhost").searchParams.get("force") === "1";
        if (force && !admin) return failure(403, "admin_required", "Administrator required.");
        if (admin) await packages.refresh(force);
        const disabled = db.prepare("SELECT id FROM disabled_system_apps").all().map((row) => row.id);
        const catalogError = admin && packages.catalogError();
        return {
          status: 200,
          data: { disabled, apps: packages.list(admin, new Set(disabled)), ...(catalogError ? { catalogError } : {}) },
        };
      }
      if (action === "module" && extra && path === `/api/system-apps/${id}/module/${extra}` && req.method === "GET") {
        if (id === "machines" && !admin) return failure(403, "admin_required", "Administrator required.");
        return off.get(id) ? stopped() : packages.page(id, extra);
      }
      if (!definitions.some((app) => app.id === id) || extra || !id)
        return failure(404, "not_found", "Unknown system application.");
      if (!action && req.method === "GET")
        return id === "machines" && !admin
          ? failure(403, "admin_required", "Administrator required.")
          : off.get(id)
            ? stopped()
            : { status: 200, data: { enabled: true } };
      if (action === "package" && req.method === "PUT")
        return admin ? packages.install(req, id) : failure(403, "admin_required", "Administrator required.");
      if (action !== "enabled" || !["PUT", "DELETE"].includes(req.method))
        return failure(
          405,
          "system_package",
          "System applications support trusted releases and activation.",
        );
      if (!admin)
        return failure(403, "admin_required", "Administrator required.");
      if (req.method === "PUT")
        db.prepare("DELETE FROM disabled_system_apps WHERE id=?").run(id);
      else
        db.prepare("INSERT OR IGNORE INTO disabled_system_apps VALUES(?)").run(
          id,
        );
      return { status: 200, data: { enabled: req.method === "PUT" } };
    }
    const management = managementApp(path, req.method);
    if (management && off.get(management)) return refusal(req, path, stopped());
    // These workbenches run in the two shipped agent slots. Other agents' workbenches
    // can use the same short name. Do not change their installations or shared services.
    const match =
      /^\/api\/projects\/[^/]+\/agents\/([^/]+)\/workbenches\/([^/]+)(?:\/(.*))?$/.exec(
        path,
      );
    const app =
      match &&
      definitions.find((item) => item.key === match[1] + "/" + match[2]);
    if (
      app &&
      (match[3] === "archive" || (!match[3] && req.method === "DELETE"))
    )
      return refusal(
        req,
        path,
        failure(
          403,
          "system_package",
          "System application archives are protected.",
        ),
      );
    if (app && match[3] !== "app-center/icon" && off.get(app.id))
      return refusal(req, path, stopped());
  };
  handle.redirect = packages.redirect;
  return handle;
}
