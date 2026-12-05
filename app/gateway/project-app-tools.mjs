import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { evaluateApp, loadEngine } from "../../penguin-local/project-app-engine.mjs";
import { failure, projectAppPrincipal, withAppState } from "./project-app-runtime.mjs";
import { matchesToolSchema, toolLinks } from "./project-app-tool-schema.mjs";

const unavailable = () => failure(404, "app_tool_unavailable", "Application tool is unavailable in this project.");
const denied = () => failure(403, "app_tool_denied", "Application does not permit this tool for the current member.");
const invalidInput = () => failure(400, "invalid_tool_input", "Tool arguments do not match the application declaration.");
const success = (data) => ({ status: 200, data });
const identifier = /^[a-zA-Z0-9_-]{1,100}$/;

export function projectAppTools({ root, registry, records, installed, authorizations, projectsFor, systemRpc, canUseAgent = () => true }) {
  return async function handle({ scope, operation, appId, binding, input, call }) {
    const isManagement = ["authorizations", "grant", "revoke"].includes(operation);
    if (!scope || ![scope.projectId, scope.agentId, scope.userId, ...(!isManagement ? [scope.sessionId] : [])].every((id) =>
      typeof id === "string" && identifier.test(id)) || typeof scope.agentCreatedAt !== "string" ||
      (!isManagement && !["select", "list", "read", "prepare", "write", "validate"].includes(operation)))
      return invalidInput();
    const { projectId, userId } = scope;
    const rpc = (path) => systemRpc(path, "GET", undefined, userId);
    const available = await projectsFor(rpc);
    const project = available.data?.projects?.find((item) => item.projectId === projectId);
    if (!project || !["owner", "member"].includes(project.role) || project.createdAt !== scope.createdAt)
      return unavailable();
    const agentAllowed = () => canUseAgent(projectId, scope.agentId);
    if (!agentAllowed()) return unavailable();

    const key = [projectId, project.createdAt];
    if (["grant", "revoke", "select"].includes(operation) &&
        (typeof appId !== "string" || !identifier.test(appId))) return invalidInput();
    if (isManagement) {
      const canManage = project.role === "owner";
      if (operation !== "authorizations" && !canManage)
        return failure(403, "owner_required", "Only the project owner can manage application authorizations.");
      if (operation === "revoke") {
        authorizations.revoke(scope, appId);
        return success({ authorized: false });
      }
      if (operation === "grant") {
        const app = await registry.load(appId);
        if (!agentAllowed() || !app?.tools.length || !registry.current(app) || !installed.get(...key, appId)?.enabled)
          return unavailable();
        authorizations.grant(scope, appId);
        return success({ authorized: true });
      }
      const catalog = new Map(registry.list().map((app) => [app.id, app]));
      const apps = await Promise.all(records.all(...key).map(async (row) => {
        const id = row.app_id;
        const app = catalog.get(id);
        const loaded = app && await registry.load(id);
        return { id, title: app?.title ?? id, titleZh: app?.titleZh ?? id, enabled: !!installed.get(...key, id)?.enabled,
          hasTools: !!loaded?.tools.length && registry.current(loaded),
          authorized: !!authorizations.revision(scope, id) };
      }));
      return agentAllowed() ? success({ canManage, projectName: project.name || projectId, apps }) : unavailable();
    }

    if (operation === "select") {
      const app = await registry.load(appId);
      const authorization = authorizations.revision(scope, appId);
      const row = installed.get(...key, appId);
      if (!agentAllowed() || !app?.tools.length || !registry.current(app) || !row?.enabled) return unavailable();
      if (!authorization)
        return failure(403, "app_authorization_required", "A project owner must authorize this application for the conversation's agent.");
      return success({ appId, authorization, generation: row.tool_generation, hash: app.hash });
    }

    const isList = operation === "list";
    const ids = isList ? records.all(...key).filter((row) => row.enabled &&
      authorizations.revision(scope, row.app_id) && (!scope.selection || row.app_id === scope.selection.appId))
      .map((row) => row.app_id) : [binding?.appId];
    if (ids.length === 0) return success([]);
    const engine = await loadEngine();
    const apps = await Promise.all(ids.filter((id) => typeof id === "string" && identifier.test(id))
      .map((id) => registry.load(id)));
    if (!apps.some((app) => app?.tools.length)) return isList ? success([]) : unavailable();

    // Read membership after loading packages, then enter the synchronous lifecycle and storage
    // section. No async work can interleave a local disable, uninstall or replacement here.
    const principal = await projectAppPrincipal(project, rpc, userId);
    if (!agentAllowed() || !principal.context || !principal.membership ||
        !principal.context.members.some((member) => member.userId === userId))
      return unavailable();
    const tools = [];
    for (const app of apps) {
      if (!app?.tools.length || !registry.current(app)) continue;
      const row = installed.get(...key, app.id);
      if (!row?.enabled) continue;
      const authorization = authorizations.revision(scope, app.id);
      if (!authorization || (scope.selection && (scope.selection.appId !== app.id ||
          scope.selection.authorization !== authorization || scope.selection.generation !== row.tool_generation ||
          scope.selection.hash !== app.hash))) continue;
      const dataDir = join(root, "projects", projectId, "bundled-apps", registry.migration.storageId(app.id));
      const revision = { appId: app.id, hash: app.hash, generation: row.tool_generation, membership: principal.membership, authorization };
      const guest = (tool, state, phase, value) => evaluateApp(engine, app.code, {
        ...principal.context, state, tool: tool.name, phase, input: value,
      }, "handleTool");
      if (isList) {
        const visible = withAppState(app, { project, dataDir, write: false }, (state) =>
          success(app.tools.filter((tool) => guest(tool, state, "authorize")?.allowed === true)
            .map((tool) => ({ binding: { ...revision, name: tool.qualifiedName }, access: tool.access,
              name: tool.qualifiedName, description: tool.description, parameters: tool.input }))));
        if (visible.status === 200) tools.push(...visible.data);
        continue;
      }

      if (revision.hash !== binding.hash || revision.generation !== binding.generation ||
          revision.membership !== binding.membership || revision.authorization !== binding.authorization) return unavailable();
      const tool = app.tools.find((item) => item.qualifiedName === binding.name);
      if (operation === "validate")
        return tool ? withAppState(app, { project, dataDir, write: false }, (state) =>
          guest(tool, state, "authorize")?.allowed === true ? success(null) : denied()) : unavailable();
      if (!tool || (operation === "read") !== (tool.access === "read")) return unavailable();
      const write = operation === "write";
      if (!matchesToolSchema(write ? tool.draft : tool.input, input)) return invalidInput();
      if (write && (typeof call !== "string" || !identifier.test(call))) return invalidInput();
      const receipt = write ? { key: JSON.stringify([scope, revision, tool.name, call]), draft: JSON.stringify(input) } : undefined;
      if (write) mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      return withAppState(app, { project, dataDir, write, receipt }, (state, prior) => {
        if (guest(tool, state, "authorize")?.allowed !== true) return denied();
        if (prior) return success(prior);
        const result = guest(tool, state, operation, input);
        if (!result || !Number.isInteger(result.status) || result.status < 200 || result.status > 499)
          throw Error("Invalid application tool response.");
        if (result.status >= 400)
          return failure(result.status, "app_tool_rejected", String(result.data?.error?.message ?? "Application rejected the call.").slice(0, 500));
        if (operation === "prepare") {
          if (!matchesToolSchema(tool.draft, result.data) || Buffer.byteLength(JSON.stringify(result.data)) > 6000)
            throw Error("Invalid application tool draft.");
          return success({ app: app.title, appZh: app.titleZh, project: project.name || projectId, projectId, fields: result.data });
        }
        if (!matchesToolSchema(tool.output, result.data) || Buffer.byteLength(JSON.stringify(result.data)) > 12000 ||
            (write && result.state === undefined)) throw Error("Invalid application tool result.");
        const data = { result: result.data, links: toolLinks(projectId, app.id, result.records) };
        return { ...success(data), ...(write ? { state: result.state } : {}) };
      });
    }
    return isList ? success(tools.slice(0, 40)) : unavailable();
  };
}
