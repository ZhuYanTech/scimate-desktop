import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch } from "../api/client";
import { useAuth } from "../state/auth";
import { useLocale } from "../state/locale";
import { useProject } from "../state/project";
import { apiErrorText } from "./api-error";
import { localizedText } from "./skill-use";
import type { OpenPage } from "./page-layout";
import type { DistributionSource } from "./distribution-source";

export interface ProjectApp extends DistributionSource {
  description?: string;
  descriptionZh?: string;
  icon?: string;
  preview?: string;
  id: string;
  aliases?: string[];
  title: string;
  titleZh: string;
  installed: boolean;
  enabled: boolean;
  available: boolean;
  version?: string;
  npmPackage?: string;
}
export interface ProjectAppCandidate extends DistributionSource {
  id: string;
  package: string;
  title: string;
  titleZh: string;
  description?: string;
  descriptionZh?: string;
  version: string;
  current: string | null;
  migrationFrom?: { id: string; version: string };
  revision: number;
  registry: string;
}
export const projectAppUpdateFrom = (candidate: ProjectAppCandidate) =>
  candidate.current ?? candidate.migrationFrom?.version;

interface Catalog {
  apps: ProjectApp[];
  canManage: boolean;
  pending?: ProjectAppCandidate[];
  sourceUnavailable?: boolean;
}

export const appUpdateCount = (catalog: Catalog | undefined) => catalog?.sourceUnavailable
  ? 0 : new Set(catalog?.pending?.filter(projectAppUpdateFrom).map((candidate) => candidate.id)).size;

export const projectAppBase = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/bundled-apps`;
export const projectAppSourcesPath = "/api/project-app-sources";
const changed = "scimate.project-apps.changed";

export function ProjectAppCatalogProvider({ children }: { children: ReactNode }) {
  const projectId = useProject().currentProject?.projectId;
  const { user } = useAuth();
  const userId = user?.userId;
  const isAdmin = user?.isAdmin === true;
  const { locale } = useLocale();
  const scope = JSON.stringify([userId, projectId, locale]);
  const [answer, setAnswer] = useState<{ scope: string; data?: Catalog; error?: string }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!projectId || !userId) return;
    const path = projectAppBase(projectId);
    let current = true;
    let sequence = 0;
    async function read() {
      const ask = ++sequence;
      try {
        const result = await apiFetch<Catalog>(path, { server: null, query: { locale } });
        if (isAdmin && result.sourceUnavailable === undefined && result.pending) {
          const source = await apiFetch<{ catalogError?: string }>(projectAppSourcesPath, {
            server: null, query: { locale },
          }).catch(() => null);
          if (source?.catalogError) result.sourceUnavailable = true;
        }
        if (current && ask === sequence) {
          setAnswer({ scope, data: result });
        }
      } catch (cause) {
        if (current && ask === sequence) {
          setAnswer({ scope, error: apiErrorText(cause) });
        }
      }
    }
    const refresh = () => {
      if (!document.hidden) void read();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === changed) refresh();
    };
    void read();
    window.addEventListener(changed, refresh);
    window.addEventListener("storage", storage);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    // Other users can change installation and membership while this page stays open.
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      current = false;
      window.clearInterval(timer);
      window.removeEventListener(changed, refresh);
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [projectId, userId, isAdmin, locale, scope, revision]);
  const result = answer?.scope === scope ? answer : undefined;
  return (
    <CatalogContext.Provider
      value={{ data: result?.data, error: result?.error, reload: () => setRevision((n) => n + 1) }}
    >
      {children}
    </CatalogContext.Provider>
  );
}

export function notifyProjectAppChange() {
  window.dispatchEvent(new Event(changed));
  try {
    localStorage.setItem(changed, crypto.randomUUID());
  } catch {
    /* Storage is optional. */
  }
}

const CatalogContext = createContext<{
  data: Catalog | undefined;
  error: string | undefined;
  reload: () => void;
}>({ data: undefined, error: undefined, reload: () => {} });

export const useProjectAppCatalog = () => useContext(CatalogContext);
export const projectAppEnabled = (app: ProjectApp) => app.available && app.installed && app.enabled;
export const matchesProjectApp = (app: ProjectApp, id: string | undefined) =>
  id !== undefined && (app.id === id || app.aliases?.includes(id) === true);

// Route-backed apps use the same page lifecycle as native host routes.
export function projectAppPage(projectId: string, app: ProjectApp, locale: "zh" | "en"): OpenPage {
  const path = `/project-apps/${encodeURIComponent(projectId)}/${encodeURIComponent(app.id)}`;
  return {
    kind: "system",
    id: "app:" + path,
    projectAppId: app.id,
    path,
    title: localizedText(locale, app.title, app.titleZh),
  };
}
