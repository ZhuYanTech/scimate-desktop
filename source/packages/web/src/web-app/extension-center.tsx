import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import { Button, EmptyState, Notice, PageFrame, Tabs } from "@prismshadow/penguin-ui";
import { usePluginCenterUpdates } from "../lib/plugin-center-updates";
import { getPluginIndex } from "../api/endpoints";
import { pluginIndex, INDEX_KEY } from "../lib/plugin-catalog-reads";
import { useLocale } from "../state/locale";
import type { SystemPackage } from "../lib/system-policy";
import { apiFetch } from "../api/client";
import {
  APP_CENTER_PATH,
  PROJECT_APPS_PATH,
  pluginCenterPath,
  projectAppCenterPath,
  showingPlugins,
} from "../lib/app-center-path";
import { apiErrorText } from "../lib/api-error";
import { useCompany } from "../lib/company-context";
import { orgKey } from "../lib/company-nav";
import { usePaneFocus } from "../lib/page-focus";
import { appUpdateCount, notifyProjectAppChange, projectAppBase, projectAppSourcesPath, useProjectAppCatalog } from "../lib/project-app-catalog";
import { S } from "../lib/strings";
import { systemAppUpdateCount, useSystemPolicy } from "../lib/system-policy";
import { SystemAppReleaseDialog, type SystemReleaseReview } from "../lib/system-app-release";
import { useDocumentTitle } from "../lib/use-document-title";
import { useAuth } from "../state/auth";
import { useProject } from "../state/project";
import { useWebAppPages, useWebAppPagesPending } from "./contributions";

export function LegacyPluginsRedirect() {
  const { search, hash, state } = useLocation();
  const { currentProject } = useProject();
  const detail = useParams()["*"];
  const params = new URLSearchParams(search);
  if (detail && !params.has("plugin") && /^(?:@[\w.-]+\/)?[\w.-]+$/.test(detail)) {
    params.set("plugin", detail);
  }
  return <Navigate replace to={pluginCenterPath(currentProject?.projectId, params.toString()) + hash} state={state} />;
}

export function ExtensionCenter({ children }: { children: ReactNode }) {
  const copy = S.extensionCenter;
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const { currentProject, projects, projectsLoading } = useProject();
  const { available, organizations, setCurrentOrg, setWorkMode } = useCompany();
  const focused = usePaneFocus();
  const tab = showingPlugins(pathname, search) ? "plugins" : "apps";
  const params = new URLSearchParams(search);
  const requested = params.get("project");
  const requestedProject = projects.find((project) => project.projectId === requested);
  const plugins = usePluginCenterUpdates();
  const apps = useProjectAppCatalog();
  const system = useSystemPolicy();
  const projectOnly = Boolean(currentProject?.orgId && !currentProject.organizationHost);
  const { user } = useAuth();
  const { locale } = useLocale();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ tab: string; text: string }>();
  async function check() {
    if (checking) return;
    setChecking(true);
    setResult(undefined);
    try {
      let count: number;
      if (tab === "plugins") {
        const fresh = await getPluginIndex(null, true);
        if (fresh.failures?.length) {
          const received = new Set(fresh.plugins.map((plugin) => plugin.name));
          const previous = pluginIndex.get(INDEX_KEY).value?.plugins ?? [];
          pluginIndex.accept(INDEX_KEY, {
            ...fresh,
            plugins: [...fresh.plugins, ...previous.filter((plugin) => !received.has(plugin.name))],
          });
          setResult({ tab, text: copy.sourceUnavailable });
          return;
        }
        pluginIndex.accept(INDEX_KEY, fresh);
        count = fresh.plugins.filter((plugin) => plugin.localInstall?.updateAvailable).length;
      } else {
        if (!currentProject) return;
        const query = { locale };
        const path = projectAppSourcesPath;
        const source = await apiFetch<{ revision: number; catalog: string }>(path, { server: null, query });
        const [systemList, research] = await Promise.allSettled([
          apiFetch<{ apps: SystemPackage[]; catalogError?: string }>("/api/system-apps", { server: null, query: { force: 1 } }),
          (async () => {
            if (source.catalog) await apiFetch(`${path}/refresh`, { method: "POST", server: null, query, body: { revision: source.revision } });
            return apiFetch<NonNullable<typeof apps.data>>(projectAppBase(currentProject.projectId), { server: null, query });
          })(),
        ]);
        notifyProjectAppChange();
        void system.refresh();
        if (systemList.status === "rejected") throw systemList.reason;
        if (research.status === "rejected") throw research.reason;
        if (systemList.value.catalogError || research.value.sourceUnavailable) {
          setResult({ tab, text: copy.sourceUnavailable });
          return;
        }
        count = systemAppUpdateCount(systemList.value.apps) + appUpdateCount(research.value);
      }
      if (count === 0) setResult({ tab, text: copy.noPackageUpdates });
      else if (tab === "plugins" && !currentProject) setResult({ tab, text: copy.tabUpdates(copy.plugins, count) });
    } catch (error) {
      setResult({ tab, text: apiErrorText(error) });
    } finally {
      setChecking(false);
    }
  }
  const counts = {
    plugins: plugins.count,
    apps: projectOnly ? 0 : appUpdateCount(apps.data) + systemAppUpdateCount(system.apps),
  };
  const unavailable = {
    plugins: plugins.unavailable,
    apps: !projectOnly && Boolean(apps.data?.sourceUnavailable || system.catalogError),
  };
  const labels = { plugins: copy.plugins, apps: copy.apps };
  useDocumentTitle(copy.title);
  const organization = currentProject?.organizationHost
    ? organizations.find((entry) => entry.projectId === currentProject.projectId) : undefined;
  const scopedOrgKey = organization ? orgKey(organization.projectId, organization.orgId) : null;
  useEffect(() => {
    if (!focused || !available || !scopedOrgKey) return;
    setWorkMode("company");
    setCurrentOrg(scopedOrgKey);
  }, [focused, available, scopedOrgKey, setWorkMode, setCurrentOrg]);

  if (params.get("app") === "system_agent/plugins") return <LegacyPluginsRedirect />;
  if (pathname === APP_CENTER_PATH && tab === "apps" &&
    requestedProject && (requestedProject.organizationHost || requestedProject.orgId)) {
    const scopedPath = requestedProject.organizationHost ? "/org/apps" : PROJECT_APPS_PATH;
    return <Navigate replace to={{ pathname: scopedPath, search, hash }} state={state} />;
  }

  const select = (next: typeof tab) => {
    if (next === tab) return;
    const id = currentProject?.projectId;
    if (next === "plugins") {
      void navigate(pluginCenterPath(id));
      return;
    }
    void navigate(projectAppCenterPath(currentProject));
  };

  const awaitingProject = pathname === APP_CENTER_PATH && requested && currentProject?.projectId !== requested;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-4 pt-2 md:px-6">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            active={tab}
            onChange={select}
            items={(["plugins", "apps"] as const).map((key) => ({
              key,
              label: counts[key] ? copy.tabUpdates(labels[key], counts[key]) : labels[key],
              badge: unavailable[key] ? copy.sourceUnavailable : null,
            }))}
          />
          {user?.isAdmin && (tab === "plugins" || !projectOnly) && (
            <Button size="sm" loading={checking} onClick={() => void check()}>{copy.checkPackages}</Button>
          )}
          </div>
          {result?.tab === tab && <p className="py-1 text-sm" role="status">{result.text}</p>}
        </div>
      </div>
      <div className="min-h-0 grow" role="tabpanel" aria-label={labels[tab]}>
        {awaitingProject ? (
          <PageFrame><EmptyState title={projectsLoading || requestedProject
            ? S.common.loading : copy.projectUnavailable} /></PageFrame>
        ) : tab === "apps" ? children : <PluginManager key={currentProject?.projectId} />}
      </div>
    </div>
  );
}

function PluginManager() {
  const { user } = useAuth();
  const policy = useSystemPolicy();
  const pages = useWebAppPages();
  const pending = useWebAppPagesPending();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [review, setReview] = useState<SystemReleaseReview | null>(null);
  const page = pages.find((candidate) => candidate.id === "plugins.list" && candidate.released);
  const adapter = policy.apps.find((app) => app.id === "plugins");
  const candidate = adapter?.candidates?.[0];
  const disabled = policy.disabled?.includes("plugins");
  const copy = S.extensionCenter;
  const recovery = user?.isAdmin && adapter && !adapter.installed && candidate ? (
    <Button variant="primary" size="sm" onClick={() => setReview({
      app: adapter, release: candidate, title: S.plugins.pageTitle,
    })}>{copy.restoreMissingPluginManager}</Button>
  ) : null;
  const dialog = review && <SystemAppReleaseDialog review={review} onClose={() => setReview(null)} />;
  if (policy.disabled && !disabled && page) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {recovery && (
          <div className="shrink-0 px-4 pt-3 md:px-6">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 text-sm">
              <span>{copy.pluginManagerAdapterMissing}</span>
              {recovery}
            </div>
          </div>
        )}
        <div className="min-h-0 grow"><page.Component /></div>
        {dialog}
      </div>
    );
  }

  const restore = async () => {
    setBusy(true);
    setFailure("");
    try {
      await apiFetch("/api/system-apps/plugins/enabled", { method: "PUT", server: null });
      await policy.refresh();
      try {
        localStorage.setItem("scimate.system-apps", String(Date.now()));
      } catch {}
    } catch (error) {
      setFailure(apiErrorText(error));
    } finally {
      setBusy(false);
    }
  };
  const loading = !policy.disabled || (!page && pending);
  return (
    <PageFrame>
      <EmptyState
        title={loading ? policy.error || S.common.loading
          : disabled ? copy.pluginManagerDisabled : copy.pluginManagerMissing}
        action={loading ? policy.error && (
          <Button onClick={() => void policy.refresh()}>{S.common.retry}</Button>
        ) : disabled && user?.isAdmin ? (
          <Button variant="primary" loading={busy} onClick={() => void restore()}>
            {copy.restorePluginManager}
          </Button>
        ) : recovery ?? <p>{copy.askForPluginManager}</p>}
      />
      {disabled && recovery}
      {failure && <Notice tone="attention">{failure}</Notice>}
      {dialog}
    </PageFrame>
  );
}
