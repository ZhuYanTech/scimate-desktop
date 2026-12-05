import { useOrgPages } from "./use-org-pages";
import {
  useLocale,
  glyphOf,
  S,
  COMPANY_NAV_KEYS,
  isOrgRoute,
  showingPlugins,
  orgPagePath,
  parseOrgKey,
  type ModeNavItem,
  type ModeState,
  type SidebarMode,
  type SidebarSection,
  useProject,
  useSessions,
  isOrgSession,
  orgRoot,
} from "@prismshadow/penguin-web/internal";

/**
 * Company mode in the sidebar (`SidebarModule.modes` and `.sections`): the work mode beside
 * development, with the organization's six pages and the company-mode pages plugins contribute
 * as its nav rows, and its four sections — the organization switcher where the Project switcher
 * stands; the channel list where the conversation list is (or, with no organization yet, the
 * block that creates one); the organization's ROADMAPS below it, while the roadmaps plugin is
 * there; and the organization's 工位 group, one row per employee's desk, with its Temporary
 * entries.
 */
import { useLocation, useMatch } from "react-router";
import { RailDivider } from "@prismshadow/penguin-ui";

import { useCompany } from "./company-state";
import { CompanyBetaBadge } from "./company-beta";
import { COMPANY_NAV_ICONS } from "./company-nav-icons";

import { isCompanyResourceRoute, personalStartPath } from "./company-resources";
import { NoOrganizationsSidebar, OrgSwitcher } from "./org-switcher";
import { ChannelRailRows, ChannelSidebar, DefaultChannelRailRow } from "./channel-sidebar";
import { DeskRailRows, OrgSessionGroups, TempSessionRailRows } from "./org-session-groups";
import { CompanyProjects } from "./company-projects";

/** The organization the sidebar points at: the open one, else the one last opened (the switcher names the same). */
function useNavOrg(): { projectId: string; orgId: string } | null {
  const company = useCompany();
  const { pathname, search } = useLocation();
  const { currentProject } = useProject();
  if ((showingPlugins(pathname, search) || pathname === "/org/apps") && currentProject?.organizationHost) {
    const org = company.organizations.find(candidate => candidate.projectId === currentProject.projectId);
    if (org) return org;
  }
  return parseOrgKey(company.currentOrgKey ?? company.lastOrgKey);
}

function useCompanyMode(): ModeState {
  const company = useCompany();
  const { pathname, search } = useLocation();
  const { projects, currentProject } = useProject();
  const chatId = useMatch("/chat/:sessionId")?.params.sessionId;
  const { sessions } = useSessions();
  const isCompanyChat = chatId !== undefined && sessions.some((session) => session.sessionId === chatId && isOrgSession(session));
  const navOrg = useNavOrg();
  const { locale } = useLocale();
  const contributedPages = useOrgPages().filter((page) => page.released);
  return {
    available: company.available,
    current: company.available && (isOrgRoute(pathname) ||
      (showingPlugins(pathname, search) && currentProject?.organizationHost === true) ||
      (company.workMode === "company" && isCompanyResourceRoute(pathname)) || isCompanyChat),
    select: (on) => {
      company.setWorkMode(on ? "company" : "dev");
      return on ? "/org" : personalStartPath(projects);
    },
    // The organization's six pages — channels are not among them, they are the list below —
    // drawn as plain rows at the top of the column's scroll area. With no
    // organization the six keep their places, disabled: the pages exist, they just have no
    // organization to show yet, and a nav that empties itself reads as a broken shell rather
    // than as an empty one.
    navItems: [
      ...COMPANY_NAV_KEYS.map((key) => ({
        key,
        to: navOrg === null ? null : orgPagePath(navOrg.projectId, navOrg.orgId, key),
        label: S.nav.org[key],
        icon: COMPANY_NAV_ICONS[key],
      })),
      { key: "company-projects", to: navOrg ? `${orgRoot(navOrg.orgId)}/projects` : "/org/projects", label: S.project.workspaceViews.manage, icon: "folderOpen" },
      { key: "company-agents", to: navOrg === null ? null : "/org/agents", label: S.project.workspaceViews.agentCenter, icon: "robot" },
      { key: "company-apps", to: navOrg === null ? null : `/org/apps?${new URLSearchParams({ project: navOrg.projectId })}`, label: S.extensionCenter.title, icon: "tiles" },
      ...orgNavRowsOf(
        contributedPages,
        (page) =>
          navOrg === null
            ? null
            : `${orgRoot(navOrg.orgId)}/${page.path.replace(/^\/+/, "")}`,
        (page) => (locale === "zh" ? page.titleZh : page.title) ?? page.title ?? page.key,
        (page) => glyphOf(page.icon ?? page.key),
      ),
    ],
  };
}

/** The rail's top slot in company mode: the organization's all-hands channel. */
function DefaultChannelRail() {
  return <DefaultChannelRailRow org={useNavOrg()} />;
}

export const companyMode: SidebarMode = {
  useMode: useCompanyMode,
  RailTop: DefaultChannelRail,
  listName: () => S.company.channels.drawerLabel,
  badge: { Node: CompanyBetaBadge, name: () => S.company.beta },
};

export const companySwitcher: SidebarSection = { Full: OrgSwitcher };

function Channels({ onNavigate }: { onNavigate?: () => void }) {
  const navOrg = useNavOrg();
  return (
    <>
      <CompanyProjects {...(onNavigate ? { onNavigate } : {})} />
      {navOrg === null ? (
        <NoOrganizationsSidebar {...(onNavigate ? { onNavigate } : {})} />
      ) : (
        <ChannelSidebar projectId={navOrg.projectId} orgId={navOrg.orgId} {...(onNavigate ? { onNavigate } : {})} />
      )}
    </>
  );
}

/**
 * The rail's other channels (the all-hands one has the top slot); each carries its own unread
 * count, and the rows draw their own hairline, only when there are any.
 */
function ChannelsRail() {
  const navOrg = useNavOrg();
  if (navOrg === null) return null;
  return <ChannelRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />;
}

export const companyChannels: SidebarSection = { Full: Channels, Rail: ChannelsRail };

function Desks({ onNavigate }: { onNavigate?: () => void }) {
  const navOrg = useNavOrg();
  const activeSessionId = useMatch("/chat/:sessionId")?.params.sessionId ?? null;
  if (navOrg === null) return null;
  return (
    <OrgSessionGroups
      projectId={navOrg.projectId}
      orgId={navOrg.orgId}
      activeSessionId={activeSessionId}
      {...(onNavigate ? { onNavigate } : {})}
    />
  );
}

/** The rail's desks and then its Temporary entries, after a hairline; each carries its running dot. */
function DesksRail() {
  const navOrg = useNavOrg();
  if (navOrg === null) return null;
  return (
    <>
      <RailDivider />
      <DeskRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />
      <TempSessionRailRows projectId={navOrg.projectId} orgId={navOrg.orgId} />
    </>
  );
}

export const companyDesks: SidebarSection = { Full: Desks, Rail: DesksRail };

/**
 * The company-mode nav rows for the organization's contributed pages, with each page's
 * hierarchy honored: a page with a `parent` that is one of these pages hangs as an indented
 * child row under it; a page without a `parent` sits at the top level in table order. A page
 * whose `parent` is not among these pages has nowhere to hang here — the table kept it routed
 * (it passed parentedPagesOf over the merged table), but the company nav lists only what it
 * can place. The children carry no children of their own (one level only, as parentedPagesOf
 * holds for the whole table).
 */
export interface OrgNavPage {
  key: string;
  path: string;
  parent?: string;
  /** The row's name in English and in Chinese, and its glyph's name in the icon registry. */
  title?: string;
  titleZh?: string;
  icon?: string;
}

export function orgNavRowsOf(
  pages: readonly OrgNavPage[],
  toOf: (page: OrgNavPage) => string | null,
  labelOf: (page: OrgNavPage) => string,
  iconOf: (page: OrgNavPage) => string,
): readonly ModeNavItem[] {
  const itemOf = (page: OrgNavPage): ModeNavItem => ({
    key: page.key,
    to: toOf(page),
    label: labelOf(page),
    icon: iconOf(page),
  });
  const byKey = new Map(pages.map((page) => [page.key, page]));
  const childrenOf = new Map<string, ModeNavItem[]>();
  const top: ModeNavItem[] = [];
  for (const page of pages) {
    if (page.parent === undefined) top.push(itemOf(page));
    else {
      const parent = byKey.get(page.parent);
      if (parent === undefined) continue;
      const children = childrenOf.get(parent.key) ?? [];
      children.push(itemOf(page));
      childrenOf.set(parent.key, children);
    }
  }
  return top.map((item) =>
    childrenOf.has(item.key) ? { ...item, children: childrenOf.get(item.key) } : item,
  );
}
