import { useEffect } from "react";
import type { PluginIndexResponse, PluginLibraryResponse } from "@prismshadow/penguin-server/api";
import { getPluginIndex } from "../api/endpoints";
import { createReadStore, useRead } from "./read-store";

// Shared by the catalog and its navigation indicator.
export const pluginLibrary = createReadStore<PluginLibraryResponse>({
  what: "the plugin library could not be read",
});
export const LIBRARY_KEY = "library";
export const pluginIndex = createReadStore<PluginIndexResponse>();
export const INDEX_KEY = "index";
export const INDEX_RECHECK_MS = 3_000;

/** The index may initially answer from its embedded source while the published releases load. */
export function useLocalPluginIndex(enabled: boolean) {
  const registry = useRead(pluginIndex, enabled ? INDEX_KEY : null, () => getPluginIndex(), {
    minAgeMs: 0,
  });
  const pending = registry.error === null ? (registry.value?.pending?.length ?? 0) : 0;
  useEffect(() => {
    if (!enabled || registry.reading || pending === 0) return;
    const timer = setTimeout(() => pluginIndex.invalidate(INDEX_KEY), INDEX_RECHECK_MS);
    return () => clearTimeout(timer);
  }, [enabled, registry.reading, pending]);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void pluginIndex.read(INDEX_KEY, () => getPluginIndex());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return registry;
}
