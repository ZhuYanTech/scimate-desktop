import { createElement as h, useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router";
import type { AgentSummary, AppCenterShortcut } from "@prismshadow/penguin-server/api";
import { AgentAvatar, Button, Checkbox, ConfirmModal, EmptyState, GlyphIcon, ICONS, Input, Modal, NoticeStrip, Pill, Segmented, Select, Skeleton, Switch } from "@prismshadow/penguin-ui";
import {
  apiFetch,
  apiErrorText,
  useProject,
  useLocale,
  S,
  useDocumentTitle,
  useAgentAvatarSrc,
} from "@prismshadow/penguin-web/internal";
import { AgentsPage } from "@prismshadow/penguin-library-agent/web/agents/agents-page";
import { AppCenterPage } from "@prismshadow/penguin-library-workbench/web/app-center/app-center-page";
import { TileIcon } from "@prismshadow/penguin-library-workbench/web/app-center/app-tile";
import { OrgPage, OrgPageSkeleton } from "./org-layout";
import { ErrorLine } from "./shared";

type Grant = { project_id: string; kind: "agent" | "app"; resource_id: string };
type Catalog = { agents: AgentSummary[]; apps: AppCenterShortcut[]; projects: { projectId: string }[]; grants: Grant[] };
type AccessResource = { id: string; kind: Grant["kind"]; name: string; description: string; agent?: AgentSummary; app?: AppCenterShortcut };
type AccessProgress = { done: number; total: number; key: string };
type AccessOutcome = { ok: number; failed: number };
type ProjectAccessProps = {
  orgId: string;
  projectId: string;
  projectName: string;
  onClose: () => void;
  onChanged: () => void;
};

const accessKey = (resource: Pick<AccessResource, "kind" | "id">) => `${resource.kind}/${resource.id}`;

export function ProjectAccessDialog({ orgId, projectId, projectName, onClose, onChanged }: ProjectAccessProps) {
  const base = `/api/organizations/${encodeURIComponent(orgId)}/resources`;
  const { locale } = useLocale();
  const labels = S.project.workspaceViews;
  const avatarSrc = useAgentAvatarSrc();
  const [kind, setKind] = useState<Grant["kind"]>("agent");
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<AccessProgress | null>(null);
  const [outcome, setOutcome] = useState<AccessOutcome | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<AccessResource[]>([]);
  const [data, setData] = useState<Catalog>();
  // 在 React 更新按钮状态前挡住重复提交，批量写入按顺序执行。
  const writing = useRef(false);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError("");
    void apiFetch<Catalog>(base).then(value => {
      if (live) {
        setData(value);
        setFailures({});
        setSelected(new Set());
      }
    }).catch((cause: unknown) => {
      if (live) setLoadError(apiErrorText(cause));
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [base, revision]);

  const available = data?.projects.some(project => project.projectId === projectId) ?? false;
  const grantedKeys = new Set(data?.grants.filter(grant => grant.project_id === projectId).map(accessKeyFromGrant));
  const resources: AccessResource[] = kind === "agent"
    ? (data?.agents ?? []).map(agent => ({ id: agent.agentId, kind: "agent", name: agent.name || agent.agentId, description: agent.description || "", agent }))
    : (data?.apps ?? []).map(app => ({ id: `${app.agentId}/${app.workbenchId}`, kind: "app", name: locale === "zh" ? app.titleZh || app.title : app.title, description: app.agentName || app.agentId, app }));
  const needle = filter.trim().toLowerCase();
  const shown = resources.filter(resource => {
    const granted = grantedKeys.has(accessKey(resource));
    return (status === "all" || (status === "granted" ? granted : !granted)) &&
      `${resource.name} ${resource.id} ${resource.description}`.toLowerCase().includes(needle);
  });
  const picked = shown.filter(resource => selected.has(accessKey(resource)));
  const toGrant = picked.filter(resource => !grantedKeys.has(accessKey(resource)));
  const toRevoke = picked.filter(resource => grantedKeys.has(accessKey(resource)));
  const locked = progress !== null || loading;
  const grantedCount = (resourceKind: Grant["kind"]) => resourceKind === "agent"
    ? data?.agents.filter(agent => grantedKeys.has(`agent/${agent.agentId}`)).length ?? 0
    : data?.apps.filter(app => grantedKeys.has(`app/${app.agentId}/${app.workbenchId}`)).length ?? 0;

  async function change(targets: AccessResource[], grant: boolean) {
    if (!available || writing.current || loading || targets.length === 0) return;
    writing.current = true;
    setConfirmRevoke([]);
    setOutcome(null);
    setFailures(previous => {
      const next = { ...previous };
      for (const resource of targets) delete next[accessKey(resource)];
      return next;
    });
    let ok = 0;
    let failed = 0;
    try {
      for (const [index, resource] of targets.entries()) {
        const key = accessKey(resource);
        setProgress({ done: index, total: targets.length, key });
        try {
          const path = resource.id.split("/").map(encodeURIComponent).join("/");
          await apiFetch(`${base}/${encodeURIComponent(projectId)}/${resource.kind}/${path}`, { method: grant ? "PUT" : "DELETE" });
          setData(previous => previous && { ...previous, grants: [
            ...previous.grants.filter(item => !(item.project_id === projectId && accessKeyFromGrant(item) === key)),
            ...(grant ? [{ project_id: projectId, kind: resource.kind, resource_id: resource.id }] : []),
          ] });
          setSelected(previous => { const next = new Set(previous); next.delete(key); return next; });
          ok += 1;
        } catch (cause) {
          failed += 1;
          setFailures(previous => ({ ...previous, [key]: apiErrorText(cause) }));
        }
        setProgress({ done: index + 1, total: targets.length, key });
      }
      setOutcome({ ok, failed });
    } finally {
      writing.current = false;
      setProgress(null);
      if (ok > 0) onChanged();
    }
  }

  const switchKind = (value: string) => { if (!writing.current) { setKind(value as Grant["kind"]); setSelected(new Set()); } };
  const togglePicked = (key: string, checked: boolean) => setSelected(previous => {
    const next = new Set(previous);
    if (checked) next.add(key); else next.delete(key);
    return next;
  });
  const selectAll = (checked: boolean) => setSelected(checked ? new Set(shown.map(accessKey)) : new Set());
  const row = (resource: AccessResource) => {
    const key = accessKey(resource);
    const granted = grantedKeys.has(key);
    const saving = progress?.key === key;
    const problem = failures[key];
    return h("li", { key, className: "flex min-w-0 items-start gap-3 border-b border-line-muted px-2 py-3" },
      h("div", { className: "flex shrink-0 items-center py-2" }, h(Checkbox, { checked: selected.has(key), disabled: locked,
        "aria-label": `${labels.selectResource} · ${resource.name}`, onChange: (checked: boolean) => togglePicked(key, checked) })),
      h("div", { className: "shrink-0 pt-1" }, resource.agent ? h(AgentAvatar, { id: resource.id, size: 32, src: avatarSrc(resource.id, null) })
        : h(TileIcon, { shortcut: resource.app!, title: resource.name, size: 32 })),
      h("div", { className: "min-w-0 flex-1" },
        h("div", { className: "flex min-w-0 flex-wrap items-center gap-2" },
          h("span", { className: "break-words text-sm font-semibold" }, resource.name),
          resource.agent && h("span", { className: "text-xs text-fg-subtle" }, `v${resource.agent.version}`)),
        h("p", { className: "mt-1 break-words text-xs text-fg-muted" }, resource.description || resource.id),
        resource.agent && h("div", { className: "mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-subtle" },
          h("span", { className: "inline-flex items-center gap-1" }, h(GlyphIcon, { d: ICONS.puzzle, size: 13 }), `${labels.resourceSkills} ${resource.agent.skillCount ?? 0}`),
          h("span", { className: "font-mono" }, resource.id)),
        problem && h("div", { className: "mt-2" }, h(NoticeStrip, { tone: "danger", className: "rounded-md px-2 py-1 text-xs", role: "alert" },
          h("span", { "data-slot": "body" }, problem),
          h(Button, { size: "sm", variant: "ghost", disabled: locked, onClick: () => void change([resource], !granted) }, S.common.retry)))),
      h("div", { className: "flex shrink-0 flex-col items-end gap-2 pt-1" },
        h(Switch, { checked: granted, disabled: locked, "aria-label": `${labels.access} · ${resource.name}`,
          onChange: (checked: boolean) => void change([resource], checked) }),
        h("span", { className: "text-xs text-fg-muted", role: saving ? "status" : undefined }, saving ? labels.saving : granted ? labels.granted : labels.ungranted)));
  };

  return h(Modal, { open: true, title: `${labels.access} · ${projectName}`, widthClass: "sm:max-w-3xl",
    onClose: () => { if (!writing.current) onClose(); },
    footer: h("div", { className: "flex w-full flex-wrap items-center justify-between gap-2" },
      h("span", { className: "text-xs text-fg-muted", role: "status", "aria-live": "polite" },
        progress ? `${labels.saving} ${progress.done}/${progress.total}` : outcome
          ? `${labels.savedCount} ${outcome.ok}${outcome.failed ? ` · ${labels.failedCount} ${outcome.failed}` : ""}` : labels.accessImmediate),
      h(Button, { size: "sm", disabled: progress !== null, onClick: () => { if (!writing.current) onClose(); } }, S.common.close)),
    children: h("div", { className: "space-y-4" },
      h("p", { className: "text-xs text-fg-muted" }, labels.accessHint),
      loadError && h(ErrorLine, { message: loadError, onRetry: () => { if (!writing.current) setRevision(value => value + 1); } }),
      !data && loading ? h("div", { className: "space-y-3", "aria-busy": true }, [0, 1, 2].map(key => h(Skeleton, { key, className: "h-20" })))
        : data && !available ? h(EmptyState, { title: labels.noProjects }) : !data ? null : h("div", { className: "space-y-3" },
          h("div", { className: "flex flex-wrap items-center justify-between gap-3" },
            h("div", { className: "w-full sm:w-72", "aria-label": labels.resourceType }, h(Segmented, { cols: 2, value: kind, onChange: switchKind,
              options: [
                { value: "agent", label: `${S.nav.agents} ${grantedCount("agent")}/${data.agents.length}` },
                { value: "app", label: `${labels.apps} ${grantedCount("app")}/${data.apps.length}` },
              ] })),
            h(Pill, null, `${labels.granted} ${grantedCount("agent") + grantedCount("app")}`)),
          h("div", { className: "flex items-center gap-2" },
            h("div", { className: "min-w-0 flex-1" }, h(Input, { size: "sm", placeholder: labels.searchResources, "aria-label": labels.searchResources,
              disabled: locked, value: filter, onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setFilter(event.target.value); setSelected(new Set()); } })),
            h("div", { className: "w-32 shrink-0" }, h(Select, { size: "sm", "aria-label": labels.accessStatus, value: status, disabled: locked,
              onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { setStatus(event.target.value); setSelected(new Set()); } },
              h("option", { value: "all" }, labels.allResources), h("option", { value: "granted" }, labels.granted), h("option", { value: "ungranted" }, labels.ungranted)))),
          h("div", { className: "flex min-h-8 flex-wrap items-center justify-between gap-2 border-b border-line-muted pb-2" },
            h(Checkbox, { checked: shown.length > 0 && picked.length === shown.length, indeterminate: picked.length > 0 && picked.length < shown.length,
              disabled: locked || shown.length === 0, onChange: selectAll, label: `${labels.selectVisible} · ${shown.length}` }),
            picked.length > 0 && h("div", { className: "flex flex-wrap items-center gap-2" },
              h("span", { className: "text-xs text-fg-muted" }, `${labels.selectedCount} ${picked.length}`),
              h(Button, { size: "sm", variant: "primary", disabled: locked || toGrant.length === 0, onClick: () => void change(toGrant, true) }, `${labels.grantSelected} ${toGrant.length}`),
              h(Button, { size: "sm", disabled: locked || toRevoke.length === 0, onClick: () => setConfirmRevoke(toRevoke) }, `${labels.revokeSelected} ${toRevoke.length}`))),
          h("div", { className: "overflow-y-auto", style: { maxHeight: "min(48vh, 30rem)" }, "aria-busy": progress !== null },
            shown.length ? h("ul", { "aria-label": kind === "agent" ? S.nav.agents : labels.apps }, shown.map(row))
              : h(EmptyState, { title: needle || status !== "all" ? labels.noMatchingResources : labels.noResources,
                  ...(needle || status !== "all" ? { action: h(Button, { size: "sm", onClick: () => { setFilter(""); setStatus("all"); setSelected(new Set()); } }, labels.clearFilters) } : {}) }))),
      h(ConfirmModal, { open: confirmRevoke.length > 0, title: `${labels.revokeSelected} · ${confirmRevoke.length}`,
        confirmLabel: labels.revoke, cancelLabel: S.common.cancel, onClose: () => setConfirmRevoke([]),
        onConfirm: () => void change(confirmRevoke, false),
        children: h("div", { className: "space-y-2" }, h("p", { className: "text-sm text-fg-muted" }, labels.revokeHint),
          h("ul", { className: "max-h-40 overflow-y-auto text-sm" }, confirmRevoke.map(resource => h("li", { key: accessKey(resource), className: "py-1" }, resource.name)))) })) });
}

function accessKeyFromGrant(grant: Grant) { return `${grant.kind}/${grant.resource_id}`; }

export function ProjectAssetsPage() {
  const { pathname, search } = useLocation();
  const appsPage = pathname.endsWith("/apps");
  const { projects, currentProject, projectsLoading } = useProject();
  const requested = new URLSearchParams(search).get("project");
  const project = requested ? projects.find(item => item.projectId === requested) : currentProject;
  const projectId = project?.orgId && !project.organizationHost ? project.projectId : undefined;
  const title = appsPage ? S.project.workspaceViews.apps : S.nav.agents;
  useDocumentTitle(title);
  if (projectsLoading || (projectId && projectId !== currentProject?.projectId)) {
    return h(OrgPage, { title, children: h(OrgPageSkeleton) });
  }
  if (!projectId) return h(Navigate, { to: "/org/projects", replace: true });
  return appsPage ? h(AppCenterPage, { key: projectId, useOnly: true }) : h(AgentsPage, { key: projectId, useOnly: true });
}
