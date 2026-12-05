import { getPluginLibrary } from "../api/endpoints";
import { useAuth } from "../state/auth";
import { useProject } from "../state/project";
import { useMachineAgents } from "./machine-agent-lists";
import { LIBRARY_KEY, pluginLibrary, useLocalPluginIndex } from "./plugin-catalog-reads";
import { useRead } from "./read-store";
import { useSystemPolicy } from "./system-policy";

export function usePluginCenterUpdates(showLocalAgentUpdates = true) {
  const { agents, currentProject } = useProject();
  const { user } = useAuth();
  const { disabled } = useSystemPolicy();
  const projectId = disabled && !disabled.includes("plugins") ? currentProject?.projectId ?? null : null;
  const enabled = projectId !== null;
  const registry = useLocalPluginIndex(enabled);
  const library = useRead(pluginLibrary, enabled ? LIBRARY_KEY : null, () => getPluginLibrary(null));
  const { lists } = useMachineAgents(projectId);
  if (!enabled) return { count: 0, unavailable: false };

  const packages = new Map(library.value?.groups.flatMap((group) =>
    group.plugins.map((plugin) => [plugin.name, plugin.package] as const)));
  const local = new Set((showLocalAgentUpdates ? agents : []).flatMap((agent) =>
    agent.pluginUpdates.map(({ name }) => packages.get(name) ?? name)));
  if (user?.isAdmin && !registry.error) {
    for (const entry of registry.value?.plugins ?? []) {
      if (entry.localInstall?.updateAvailable) local.add(entry.name);
    }
  }
  const remote = lists.reduce((count, list) => count + (list.live
    ? new Set(list.agents.flatMap((agent) => agent.pluginUpdates.map(({ name }) => name))).size : 0), 0);
  return {
    count: local.size + remote,
    unavailable: registry.error !== null || Boolean(registry.value?.failures?.length),
  };
}
