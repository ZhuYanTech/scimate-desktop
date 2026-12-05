/**
 * The App Center's route. A workbench opened full page from the App Center carries it, with the
 * query of the view it left (`?app=…` for an app's window), as its `returnTo`, and the full
 * page's exit goes back there rather than to Chat.
 */
export const APP_CENTER_PATH = "/apps";
export const PROJECT_APPS_PATH = "/project-assets/apps";
export const LEGACY_PLUGINS_PATH = "/plugins";
export const PLUGIN_SECTION_PARAM = "pluginTab";

export function isLegacyPluginRoute(pathname: string): boolean {
  return pathname === LEGACY_PLUGINS_PATH || pathname.startsWith(LEGACY_PLUGINS_PATH + "/");
}

export function projectAppCenterPath(project: {
  projectId: string;
  orgId?: string | null;
  organizationHost?: boolean;
} | null): string {
  if (!project) return APP_CENTER_PATH;
  const path = project.organizationHost ? "/org/apps" : project.orgId ? PROJECT_APPS_PATH : APP_CENTER_PATH;
  return `${path}?${new URLSearchParams({ project: project.projectId })}`;
}

export function showingPlugins(pathname: string, search: string): boolean {
  return pathname === APP_CENTER_PATH && new URLSearchParams(search).get("tab") === "plugins";
}

export function pluginCenterPath(projectId?: string | null, legacySearch = ""): string {
  const query = new URLSearchParams(legacySearch);
  const section = query.get("tab");
  if (section !== null) query.set(PLUGIN_SECTION_PARAM, section);
  query.set("tab", "plugins");
  if (projectId && !query.has("project")) query.set("project", projectId);
  if (query.get("app") === "system_agent/plugins") query.delete("app");
  return `${APP_CENTER_PATH}?${query}`;
}

export function isAppCenterRoute(pathname: string): boolean {
  return pathname === APP_CENTER_PATH || pathname === "/org/apps" || pathname === PROJECT_APPS_PATH;
}

/** Machine ids and Agent ids are opaque; local links keep their original key. */
export function locatedAppKey(
  agentId: string,
  workbenchId: string,
  machineId?: string | null,
): string {
  return `${machineId ? machineId + ":" : ""}${agentId}/${workbenchId}`;
}

/** The App Center with one app (`<agentId>/<workbenchId>`) open in its window. */
export function appWindowPath(appId: string): string {
  return `${APP_CENTER_PATH}?${new URLSearchParams({ app: appId })}`;
}

/** Whether a full page's `returnTo` is the App Center: its grid, or one of its windows. */
export function isAppCenterPath(path: unknown): path is string {
  return typeof path === "string" && /^\/(?:apps|org\/apps|project-assets\/apps)(?:\?[^#]*)?$/.test(path);
}
