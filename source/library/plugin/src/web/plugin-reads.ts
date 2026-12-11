/**
 * The plugin market's own server reads, kept for the page load (lib/read-store.ts), so a return
 * to the page starts from what it last showed and each answer is read again behind it:
 *
 * - `pluginLibrary`: this server's plugin library (`getPluginLibrary(null)`), under {@link LIBRARY_KEY}.
 * - `pluginIndex`: the registry, every module plugin the deployment could ask for, under
 *   {@link INDEX_KEY}.
 * - `pluginMarket`: the market's curation — the selected plugins and the art — under
 *   {@link MARKET_KEY}.
 * - `installedPlugins`: what a server runs of the module plugins and what the Project's tables
 *   list for it — this server's own (machine null) and a machine's when it is in view — under
 *   {@link installedPluginsKey}.
 *
 * None is remembered across a reload: this server answers them in one request each. The
 * per-Agent installs, which a reload would otherwise lose for every machine, are
 * agent-installs.ts.
 */
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { PluginMarketResponse } from "@prismshadow/penguin-library-plugin/types";
import { createReadStore, readKey } from "@prismshadow/penguin-web/internal";
export {
  INDEX_KEY, INDEX_RECHECK_MS, LIBRARY_KEY, pluginIndex, pluginLibrary, useLocalPluginIndex,
} from "@prismshadow/penguin-web/internal";

export const pluginMarket = createReadStore<PluginMarketResponse>();
export const MARKET_KEY = "market";

export const installedPlugins = createReadStore<InstalledPluginsResponse>();

/** The key of a server's module plugins for a Project: this server's (`machineId` null) or a machine's. */
export function installedPluginsKey(projectId: string, machineId: string | null): string {
  return readKey(projectId, machineId, "installed-plugins");
}
