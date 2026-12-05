import { Fragment, createElement as h, useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { Button, EmptyState, FolderSection, GlyphIcon, Heading, ICONS, ICON_SIZE, Input, NavRow, Pill, PlusIcon, RuledSection, SidebarNavArea } from "@prismshadow/penguin-ui";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  batchSessions,
  getAppCenter,
  isLegacyPluginRoute,
  listAgents,
  listMembers,
  formatRelativeShort,
  parseOrgKey,
  useDocumentTitle,
  useAuth,
  useLocale,
  ProjectProvider,
  projectDisplayName,
  useProject,
  S,
  useCompany,
} from "@prismshadow/penguin-web/internal";
import { OrgEmptyLine, OrgPage, OrgPageSkeleton } from "./org-layout";
import { ErrorLine, TitleButton } from "./shared";
import { KpiCell } from "./overview-page";
import { CreateProjectDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/create-project-dialog";
import { ProjectSettingsDialog } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/project-settings-dialog";
import { AgentCard } from "@prismshadow/penguin-library-agent/web/agents/agents-page";
import { ProjectAccessDialog } from "./company-access";

export const PROJECT_OVERVIEW_PATH = "/project-overview";

export function companyProjectPath(projectId: string) {
  return `${PROJECT_OVERVIEW_PATH}?project=${encodeURIComponent(projectId)}`;
}

export function requestedWorkProject(pathname: string, search: string) {
  const appProject = /^\/project-apps\/([\w-]+)\//.exec(pathname);
  if (appProject) return appProject[1]!;
  return pathname === "/apps" || isLegacyPluginRoute(pathname) || pathname === "/benchmark" || pathname.startsWith("/benchmark/") ||
    pathname === "/chat/new" || pathname === PROJECT_OVERVIEW_PATH || pathname.startsWith("/project-assets/")
    ? new URLSearchParams(search).get("project") : null;
}

export function projectOrganizationPath(orgId: string | null | undefined) {
  return orgId ? `/org/${encodeURIComponent(orgId)}/overview` : "/org";
}

function useCompanyProjectScope() {
  const projectState = useProject();
  const company = useCompany();
  const { pathname } = useLocation();
  const routed = company.organizations.find(org => org.orgId === pathname.split("/")[2]);
  const key = routed ?? parseOrgKey(company.currentOrgKey ?? company.lastOrgKey);
  const orgId = key?.orgId ?? projectState.currentProject?.orgId ?? projectState.projects.find(project => project.orgId)?.orgId;
  return {
    ...projectState,
    projects: orgId ? projectState.projects.filter(project => !project.organizationHost && project.orgId === orgId) : [],
    canCreate: key !== null && projectState.projects.some(project => project.projectId === key.projectId && project.role === "owner"),
  };
}

export function SidebarAddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return h("button", {
    type: "button", "aria-label": label, "data-tooltip": label, onClick,
    className: "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors duration-150 hover:bg-gray-200/70 hover:text-gray-800 dark:text-gray-500 dark:hover:bg-gray-800 dark:hover:text-gray-200",
  }, h(PlusIcon, { size: ICON_SIZE.groupHeaderAction }));
}

export function CompanyProjects({ onNavigate }: { onNavigate?: () => void }) {
  const { projects, projectsLoading, reloadProjects, canCreate } = useCompanyProjectScope();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const create = canCreate ? h(SidebarAddButton, { label: S.project.create, onClick: () => setCreateOpen(true) }) : undefined;
  const list = projects.length ? h(SidebarNavArea, null, ...projects.map(project => h(NavRow, {
    key: project.projectId,
    label: projectDisplayName(project),
    glyph: ICONS.folderOpen,
    surface: "muted",
    onClick: () => {
      void navigate(companyProjectPath(project.projectId));
      onNavigate?.();
    },
  }))) : h(OrgEmptyLine, null, projectsLoading ? S.common.loading : S.project.workspaceViews.noProjects);
  const dialog = h(CreateProjectDialog, {
    open: createOpen,
    onClose: () => setCreateOpen(false),
    onCreated: async (projectId: string) => {
      setCreateOpen(false);
      await reloadProjects();
      void navigate(companyProjectPath(projectId));
      onNavigate?.();
    },
  });
  return h(Fragment, null, h(FolderSection, { label: S.project.workspaceViews.projects, open: expanded, action: create, onToggle: () => setExpanded(value => !value) }, list), dialog);
}

type Project = ReturnType<typeof useProject>["projects"][number];

async function readProjectOverview(projectId: string, desktopMode: boolean) {
  const activity = async () => {
    const { agents } = await listAgents(projectId, null);
    const ids = agents.map(({ agentId }) => agentId);
    if (!ids.length) return { agents: 0, sessions: [], partial: false };
    try {
      const { results } = await batchSessions(projectId, ids.map(agentId => ({
        agentId, limit: 6, order: "activity", category: "active", excludeOrg: true,
      })), null);
      const sessions = results.flatMap(page => page.ok ? page.sessions : [])
        .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt)).slice(0, 6);
      return { agents: ids.length, sessions, partial: results.some(page => !page.ok) };
    } catch {
      return { agents: ids.length, sessions: null, partial: true };
    }
  };
  const [members, apps, data] = await Promise.all([
    // The desktop backend has a single local user and disables the member directory.
    // An unavailable count is expected there. null marks a failed service request.
    desktopMode ? undefined : listMembers(projectId).then(response => response.members.length, () => null),
    getAppCenter(projectId, null).then(response => response.shortcuts.length, () => null),
    activity().catch(() => ({ agents: null, sessions: null, partial: true })),
  ]);
  return { members, apps, ...data };
}

type ProjectSnapshot = Awaited<ReturnType<typeof readProjectOverview>>;

function useProjectOverview(projectIds: string[]) {
  const { desktopMode } = useAuth();
  const key = JSON.stringify(projectIds);
  const [data, setData] = useState<{ key: string; values: Map<string, ProjectSnapshot> }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    const ids: string[] = JSON.parse(key);
    const worker = async () => {
      for (let id = ids.shift(); live && id !== undefined; id = ids.shift()) {
        const snapshot = await readProjectOverview(id, desktopMode);
        if (!live) return;
        const projectId = id;
        setData(previous => {
          const values = new Map(previous?.key === key ? previous.values : undefined);
          values.set(projectId, snapshot);
          return { key, values };
        });
      }
    };
    setData(previous => previous?.key === key ? previous : { key, values: new Map() });
    const concurrency = Math.min(ids.length, 4);
    for (let index = 0; index < concurrency; index += 1) void worker();
    return () => { live = false; };
  }, [key, revision, desktopMode]);
  return { snapshots: data?.key === key ? data.values : undefined, retry: () => setRevision(value => value + 1) };
}

function incomplete(snapshot: ProjectSnapshot | undefined) {
  return snapshot && (snapshot.partial || snapshot.members === null || snapshot.apps === null);
}

function ProjectMetric({ glyph, label, value }: { glyph: string; label: string; value: number | string }) {
  const hint = `${label} · ${value}`;
  return h("span", {
    className: "inline-flex shrink-0 items-center gap-1 tabular-nums",
    "data-tooltip": hint,
    "aria-label": hint,
  }, h(GlyphIcon, { d: glyph, size: ICON_SIZE.inlineGlyph }), value);
}

function projectMetrics(snapshot: ProjectSnapshot | undefined) {
  const labels = S.project.workspaceViews;
  const value = (count: number | null | undefined) => count ?? (snapshot ? "—" : "…");
  return [
    { glyph: ICONS.users, label: labels.members, value: value(snapshot?.members) },
    { glyph: ICONS.robot, label: S.nav.agents, value: value(snapshot?.agents) },
    { glyph: ICONS.tiles, label: labels.apps, value: value(snapshot?.apps) },
    { glyph: ICONS.history, label: labels.recent, value: value(snapshot?.partial ? null : snapshot?.sessions?.length) },
  ];
}

function ProjectActivity({ sessions, projectName }: { sessions: SessionInfo[]; projectName?: Map<string, string> }) {
  const navigate = useNavigate();
  const { locale } = useLocale();
  return h("ul", { className: "space-y-1" }, ...sessions.map(session => {
    const name = session.title || session.sessionId;
    return h("li", { key: session.sessionId, className: "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm" },
      h(GlyphIcon, { d: ICONS.history, size: 16, className: "shrink-0 text-fg-subtle" }),
      h(TitleButton, { hint: name, className: "min-w-0 flex-1 truncate", onClick: () => { void navigate(`/chat/${encodeURIComponent(session.sessionId)}`); }, children: name }),
      projectName?.has(session.sessionId) && h("span", { className: "max-w-32 shrink-0 truncate text-xs text-fg-muted" }, projectName.get(session.sessionId)),
      h("span", { className: "shrink-0 text-xs text-fg-muted" }, formatRelativeShort(session.lastActiveAt, locale)));
  }));
}

function roleLabel(project: Project) {
  return project.role === "owner" ? S.project.workspaceViews.owner : S.project.workspaceViews.member;
}

function ProjectKPIs({ metrics }: { metrics: ReturnType<typeof projectMetrics> }) {
  return h("div", { className: "@container" }, h("div", { className: "grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line-muted bg-surface-muted @xl:grid-cols-4" },
    ...metrics.map(metric => h(KpiCell, { key: metric.label, label: h("span", { className: "inline-flex items-center gap-1.5" }, h(GlyphIcon, { d: metric.glyph, size: 16 }), metric.label), value: metric.value, detail: null }))));
}

export function CompanyProjectsPage() {
  const { available } = useCompany();
  const { projects, projectsLoading, reloadProjects, canCreate } = useCompanyProjectScope();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [accessProjectId, setAccessProjectId] = useState<string>();
  const [settingsProjectId, setSettingsProjectId] = useState<string>();
  const { snapshots, retry } = useProjectOverview(available ? projects.map(project => project.projectId) : []);
  const labels = S.project.workspaceViews;
  useDocumentTitle(labels.manage);
  if (!available) return h(Navigate, { to: "/chat", replace: true });

  const loaded = projects.every(project => snapshots?.has(project.projectId));
  const stats = [
    { glyph: ICONS.folderOpen, label: labels.projects, value: projectsLoading ? "…" : projects.length },
    ...projectMetrics(undefined).slice(0, 3).map((metric, index) => {
      const field = (["members", "agents", "apps"] as const)[index]!;
      const values = projects.map(project => snapshots?.get(project.projectId)?.[field]);
      return { ...metric, label: index === 0 ? labels.memberships : metric.label, value: !loaded ? "…" : values.some(count => count == null) ? "—" : values.reduce<number>((sum, count) => sum + (count ?? 0), 0) };
    }),
  ];
  const projectName = new Map<string, string>();
  const recent = projects.flatMap(project => (snapshots?.get(project.projectId)?.sessions ?? []).map(session => {
    projectName.set(session.sessionId, projectDisplayName(project));
    return session;
  })).sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt)).slice(0, 6);
  const open = (id: string) => { void navigate(companyProjectPath(id)); };
  const needle = query.trim().toLowerCase();
  const shown = projects.filter(project => `${projectDisplayName(project)} ${project.projectId}`.toLowerCase().includes(needle));
  const accessProject = canCreate ? projects.find(project => project.projectId === accessProjectId) : undefined;
  const settingsProject = projects.find(project => project.projectId === settingsProjectId);
  const create = canCreate ? h(Button, { size: "sm", variant: "primary", onClick: () => setCreateOpen(true) }, h(GlyphIcon, { d: ICONS.plus }), S.project.create) : undefined;
  const actions = h(Fragment, null,
    h("div", { className: "min-w-0 flex-1 sm:w-56 sm:flex-none" }, h(Input, { size: "sm", placeholder: labels.searchProjects,
      "aria-label": labels.searchProjects, value: query, onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value) })),
    create);

  return h(OrgPage, { title: labels.manage, actions, children: h(Fragment, null,
    h("div", { className: "mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line-muted pb-3 text-xs text-fg-subtle" },
      stats.map(metric => h(ProjectMetric, { key: metric.label, ...metric }))),
    projects.some(project => incomplete(snapshots?.get(project.projectId))) && h(ErrorLine, { className: "mb-4", message: labels.partial, onRetry: retry }),
    projectsLoading && projects.length === 0 ? h(OrgPageSkeleton) : shown.length === 0
      ? h(EmptyState, { title: needle ? labels.noMatchingProjects : labels.noProjects })
      : h("ul", { className: "space-y-3", "aria-label": labels.projects }, shown.map(project => {
          const name = projectDisplayName(project);
          const openProject = () => open(project.projectId);
          return h("li", { key: project.projectId }, h(AgentCard, { onOpen: openProject, children: h(Fragment, null,
            h("div", { className: "min-w-0 flex-[1_1_18rem]" },
              h("div", { className: "flex min-w-0 items-center gap-2" },
                h(GlyphIcon, { d: ICONS.folderOpen, size: 18, className: "shrink-0 text-fg-muted" }),
                h(TitleButton, { hint: name, className: "min-w-0 truncate text-base font-bold", onClick: openProject, children: name }),
                h(Pill, null, roleLabel(project))),
              h("div", { className: "mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle" },
                h("span", { className: "max-w-full truncate font-mono", title: project.projectId }, project.projectId),
                project.workspace && h("span", { className: "max-w-full truncate", title: project.workspace }, project.workspace)),
              h("div", { className: "mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-subtle" },
                projectMetrics(snapshots?.get(project.projectId)).map(metric => h(ProjectMetric, { key: metric.label, ...metric })))),
            h("div", { className: "flex max-w-full flex-wrap items-center gap-2" },
              h(Button, { size: "sm", "aria-label": `${S.project.settings} · ${name}`, onClick: () => setSettingsProjectId(project.projectId) },
                h(GlyphIcon, { d: ICONS.gear }), S.project.settings),
              canCreate && h(Button, { size: "sm", "aria-label": `${labels.access} · ${name}`, onClick: () => setAccessProjectId(project.projectId) },
                h(GlyphIcon, { d: ICONS.key }), labels.access),
              h(Button, { size: "sm", variant: "primary", "aria-label": `${labels.overview} · ${name}`, onClick: openProject },
                h(GlyphIcon, { d: ICONS.arrowRightCentered }), labels.overview))) }));
        })),
    settingsProject && h(ProjectProvider, {
      key: settingsProject.projectId,
      initialProjectId: settingsProject.projectId,
      children: h(ProjectSettingsDialog, {
        open: true,
        onClose: () => {
          setSettingsProjectId(undefined);
          void reloadProjects().catch(() => undefined);
          retry();
        },
      }),
    }),
    accessProject?.orgId && h(ProjectAccessDialog, {
      key: `${accessProject.orgId}/${accessProject.projectId}`,
      orgId: accessProject.orgId,
      projectId: accessProject.projectId,
      projectName: projectDisplayName(accessProject),
      onClose: () => setAccessProjectId(undefined),
      onChanged: retry,
    }),
    projects.length > 0 && h(RuledSection, { title: labels.activity, className: "mt-8" },
      recent.length ? h(ProjectActivity, { sessions: recent, projectName }) : h(OrgEmptyLine, null, loaded ? labels.noActivity : S.common.loading)),
    h(CreateProjectDialog, { open: createOpen, onClose: () => setCreateOpen(false), onCreated: async id => {
      setCreateOpen(false);
      await reloadProjects();
      open(id);
    } }),
  ) });
}

export function ProjectOverviewPage() {
  const { search } = useLocation();
  const { projects, projectsLoading, currentProject } = useProject();
  const { organizations } = useCompany();
  const navigate = useNavigate();
  const requested = new URLSearchParams(search).get("project");
  const project = requested ? projects.find(item => item.projectId === requested) : currentProject;
  const projectId = project?.orgId && !project.organizationHost ? project.projectId : undefined;
  const { snapshots, retry } = useProjectOverview(projectId ? [projectId] : []);
  const labels = S.project.workspaceViews;
  useDocumentTitle(labels.overview);
  if (projectsLoading || (projectId && projectId !== currentProject?.projectId)) return h(OrgPage, { title: labels.overview, children: h(OrgPageSkeleton) });
  if (!project || !projectId) return h(Navigate, { to: "/org/projects", replace: true });
  const snapshot = snapshots?.get(projectId);
  const org = organizations.find(item => item.orgId === project.orgId);
  const newChat = () => { void navigate(`/chat/new?project=${encodeURIComponent(projectId)}`); };
  return h(OrgPage, { title: labels.overview, actions: h(Button, { variant: "primary", disabled: !snapshot?.agents, title: snapshot?.agents === 0 ? labels.noAgents : undefined, onClick: newChat }, h(GlyphIcon, { d: ICONS.plus }), S.chat.newSessionMenu), children: h(Fragment, null,
    h("header", { className: "mb-5 min-w-0 border-b border-line-muted pb-5" },
      h(Heading, { level: 2, className: "break-words" }, projectDisplayName(project)),
      h("div", { className: "mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-fg-muted" },
        org && h("span", { className: "inline-flex items-center gap-1.5" }, h(GlyphIcon, { d: ICONS.building, size: 16 }), org.name),
        h("span", { className: "inline-flex items-center gap-1.5" }, h(GlyphIcon, { d: ICONS.users, size: 16 }), roleLabel(project)),
        h("span", { className: "truncate font-mono text-xs" }, projectId)),
      project.workspace && h("p", { className: "mt-2 flex items-start gap-1.5 break-all text-xs text-fg-muted" }, h(GlyphIcon, { d: ICONS.folderOpen, size: 16, className: "shrink-0" }), project.workspace)),
    h(ProjectKPIs, { metrics: projectMetrics(snapshot) }),
    incomplete(snapshot) && h(ErrorLine, { className: "mt-5", message: labels.partial, onRetry: retry }),
    h(RuledSection, { title: labels.activity, className: "mt-8" },
      snapshot?.sessions?.length ? h(ProjectActivity, { sessions: snapshot.sessions }) : h(OrgEmptyLine, null, !snapshot ? S.common.loading : snapshot.partial ? labels.partial : labels.noActivity)),
  ) });
}
