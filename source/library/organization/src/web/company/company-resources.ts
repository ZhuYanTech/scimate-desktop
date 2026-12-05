import { createElement as h, useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { EmptyState, PageFrame, PageHeader, PrefRow, Segmented, NoticeStrip } from "@prismshadow/penguin-ui";
import {
  apiFetch,
  apiErrorText,
  S,
  SystemAppPage,
  useDocumentTitle,
  usePaneFocus,
  type SettingsSectionKey,
  ProjectProvider,
  useProject,
  parseOrgKey,
  showingPlugins,
  isLegacyPluginRoute,
  useCompany,
  type WorkspaceAvailability,
} from "@prismshadow/penguin-web/internal";
import type { UiPrefs } from "@prismshadow/penguin-server/api";
import { ModelsPage } from "@prismshadow/penguin-library-model/web/models/models-page";
import { SettingsDialog } from "@prismshadow/penguin-library-setting/web/settings-dialog";


export const COMPANY_SETTINGS_PATH = "/org/settings";
export const WORKSPACE_SETTINGS_PATH = "/settings";
export const COMPANY_AGENTS_PATH = "/org/agents";
export const COMPANY_APPS_PATH = "/org/apps";

export function isCompanyResourceRoute(pathname: string) {
  return pathname === COMPANY_AGENTS_PATH || pathname === COMPANY_APPS_PATH;
}

const isPersonalProject = (project: { orgId?: string | null; organizationHost?: boolean }) => !project.orgId && !project.organizationHost;

export function WorkspaceAvailabilityRow() {
  const company = useCompany();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!company.serverEnabled) return null;
  const copy = S.project.workspaceViews;
  const update = async (value: WorkspaceAvailability) => {
    if (busy || value === company.workspaceAvailability) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await apiFetch<{prefs: UiPrefs}>("/api/me/prefs", {
        method: "PUT",
        body: { workspaceAvailability: value, companyMode: value !== "personal", workMode: value === "both" ? company.workMode : value === "organization" ? "company" : "dev" },
      });
      company.applyWorkspacePrefs(result.prefs);
    } catch (cause) {
      setError(apiErrorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return h(PrefRow, { label: copy.workspaceAvailability, info: copy.workspaceAvailabilityHint, children: h("div", null,
    h(Segmented<WorkspaceAvailability>, { cols: 3, value: company.workspaceAvailability, onChange: update, options: [
      {value: "personal", label: copy.personalOnly}, {value: "organization", label: copy.organizationOnly}, {value: "both", label: copy.bothModes},
    ] }),
    error && h(NoticeStrip, { tone: "attention", children: error })) });
}

export function personalStartPath(projects: readonly { projectId: string; orgId?: string | null; organizationHost?: boolean }[]) {
  const personal = projects.filter(project => !project.orgId && !project.organizationHost);
  const project = personal.find(item => item.projectId === "default_project" || item.projectId.endsWith("-default_project")) ?? personal[0];
  return project ? `/chat/new?project=${encodeURIComponent(project.projectId)}` : "/chat";
}

export function CompanyModelsRedirect() {
  const company = useCompany();
  const { search, hash, state } = useLocation();
  const focused = usePaneFocus();
  if (!company.available || company.workMode !== "company") return h(SystemAppPage, { id: "models", children: h(ModelsPage) });
  if (!focused) return null;
  const query = new URLSearchParams(search);
  query.set("section", "models");
  return h(Navigate, { to: { pathname: COMPANY_SETTINGS_PATH, search: `?${query}`, hash }, replace: true, state });
}

function CompanyModelsSettings() {
  const company = useCompany();
  const { currentProject, projectsLoading } = useProject();
  if (company.available && company.currentOrg && company.currentOrg.projectId === currentProject?.projectId) {
    return h(SystemAppPage, { id: "models", children: h(ModelsPage) });
  }
  const message = company.available && (!company.orgsLoaded || projectsLoading)
    ? S.common.loading : S.company.selectOrgForModels;
  return h(PageFrame, null, h(PageHeader, { title: S.models.title }), h(EmptyState, { title: message }));
}

const closeCompanySettings = () => {};

export function CompanySettingsPage() {
  const { available, setWorkMode } = useCompany();
  const focused = usePaneFocus();
  useEffect(() => { if (available && focused) setWorkMode("company"); }, [available, focused, setWorkMode]);
  const { search } = useLocation();
  const navigate = useNavigate();
  const section = new URLSearchParams(search).get("section") as SettingsSectionKey | null;
  useDocumentTitle(S.settings.title);
  return h(SettingsDialog, {
    open: true,
    onClose: closeCompanySettings,
    ...(section === null ? {} : { section }),
    page: {
      onSelect: (key: SettingsSectionKey) => {
        const query = new URLSearchParams({ section: key });
        void navigate({ pathname: COMPANY_SETTINGS_PATH, search: `?${query}` });
      },
      models: h(CompanyModelsSettings),
    },
  });
}

// The resource pages and their native action layers share the organization's host Project.
export function CompanyResources({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const company = useCompany();
  const { projects, projectsLoading, currentProject, setCurrentProjectId } = useProject();
  const settings = pathname === COMPANY_SETTINGS_PATH;
  const orgRoute = pathname === "/org" || pathname.startsWith("/org/");
  const orgResource = isCompanyResourceRoute(pathname);
  const appProject = /^\/project-apps\/([\w-]+)\//.exec(pathname)?.[1];
  const requested = appProject ?? new URLSearchParams(search).get("project");
  const target = projects.find(project => project.projectId === requested) ?? currentProject;
  const projectRoute = pathname === "/project-overview" || pathname.startsWith("/project-assets/");
  const pluginCenter = showingPlugins(pathname, search) || isLegacyPluginRoute(pathname) ||
    (pathname === "/apps" && new URLSearchParams(search).get("app") === "system_agent/plugins");
  const orgProject = !!target && !isPersonalProject(target);
  const personalResource = pathname === "/agents" ||
    (pathname === "/apps" && !pluginCenter && !(requested && orgProject));
  const personal = projects.find(isPersonalProject);
  const restorePersonal = !projectsLoading && personal && currentProject && !isPersonalProject(currentProject) && (personalResource || (!company.available && !orgRoute && !projectRoute));
  useEffect(() => {
    if (restorePersonal) setCurrentProjectId(personal.projectId);
  }, [restorePersonal, personal, setCurrentProjectId]);
  if (!company.available && (orgRoute || projectRoute || orgProject && requested)) return h(Navigate, { to: personalStartPath(projects), replace: true });
  if (!company.personalAvailable && !orgRoute && !projectRoute && (personalResource || !orgProject && !projectsLoading)) return h(Navigate, { to: "/org", replace: true });
  if (restorePersonal || personalResource && (projectsLoading || !currentProject || !isPersonalProject(currentProject))) return null;
  if (!settings && !orgResource) return children;

  const requestedOwner = pathname === COMPANY_APPS_PATH && requested
    ? company.organizations.find(org => org.projectId === requested) : undefined;
  const owner = requestedOwner ?? parseOrgKey(company.currentOrgKey ?? company.lastOrgKey);
  if (projectsLoading || !company.orgsLoaded) return settings ? children : null;
  const exists = owner && projects.some(project => project.projectId === owner.projectId) &&
    company.organizations.some(org => org.projectId === owner.projectId && org.orgId === owner.orgId);
  if (!owner || !exists) {
    if (settings) return children;
    
    return h(Navigate, { to: "/org", replace: true });
  }

  return h(ProjectProvider, { key: owner.projectId, initialProjectId: owner.projectId, children });
}
