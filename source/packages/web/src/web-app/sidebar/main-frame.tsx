import { useCompany } from "../../lib/company-context";
import type { ReactNode } from "react";
import {
  DRAFT_SESSION_ID,
  MainSidebarFragments,
  renderMainSessionDialogs,
  renderMainSessionList,
} from "@prismshadow/penguin-library-session/web";
import { sectionsIn } from "../../lib/sidebar-modes";
import { NavRow, Segmented, SidebarFrame, SidebarNavArea } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";

import { NEW_CHAT_ICON } from "../../lib/main-sidebar-persistence";
import type { MainSidebarView } from "./main-navigation";

export function renderMainSidebarFrame(scope: MainSidebarView) {
  const {
    activeSessionId,
    sections,
    modeKey,
    renderSections,
    inCompany,
    rootRef,
    newChatTitle,
    collapseTitle,
    canDrag,
    newChat,
    navEntries,
    renderNavEntry,
    accountRow,
    onNavigate,
    onCollapse,
    initialSearchOpen,
  } = scope;
  const dialogs = renderMainSessionDialogs(scope);
  const mainSessionList = renderMainSessionList(scope);

  /**
   * The fixed block under the switcher, which never scrolls: New chat, then the nav's entries
   * (Agents and the App Center), one run with one row spacing. No entry can be starred, dragged
   * or folded away (PRFC-0033). New chat is a page row like the nav's (no fill at rest), told
   * apart by its place and its weight, and lit while on the draft page. Company mode has no New
   * chat — a channel is made rarely, so "New channel" is the channel list's own header action
   * rather than a permanent row (channel-sidebar.tsx) — and its rows scroll with its lists, so it
   * has no fixed block (the frame keeps the gap).
   */
  const fixedNav: ReactNode | undefined = inCompany ? undefined : (
    <SidebarNavArea>
      <NavRow
        surface="muted"
        label={S.chat.newSessionMenu}
        tooltip={newChatTitle}
        // The title adds the shortcut when one is bound.
        tooltipExtra={newChatTitle !== S.chat.newSessionMenu}
        glyph={NEW_CHAT_ICON}
        active={activeSessionId === DRAFT_SESSION_ID}
        onClick={() => newChat()}
        primary
        className="font-medium"
      />
      {navEntries.map(renderNavEntry)}
    </SidebarNavArea>
  );

  const { personalAvailable } = useCompany();
  const frame = (
    <SidebarFrame
      rootRef={rootRef}
      // The scroll area (the Session list, or company mode's rows and lists) is one find-in-page
      // region (components/find/).
      findRegion="sessions"
      {...(personalAvailable && scope.offeredModes.length > 0 ? {
        modeSwitch: {
          label: S.company.workMode,
          control: <Segmented cols={2} value={scope.currentProject?.orgId ? "company" : modeKey} onChange={scope.switchMode}
            options={[
              { value: "dev", label: S.company.modeDev },
              ...scope.offeredModes.map(({key, title, titleZh}) => ({ value: key, label: scope.locale === "zh" ? titleZh : title })),
            ]} />,
        },
      } : {})}
      {...(onCollapse
        ? {
            collapse: { label: S.nav.collapseSidebar, tooltip: collapseTitle, onClick: onCollapse },
          }
        : {})}
      switcher={renderSections("header")}
      {...(fixedNav === undefined ? {} : { pinned: fixedNav })}
      account={accountRow}
      overlays={
        <>
          {dialogs}
          {sections.map(({ id, section: { Overlays } }) =>
            Overlays ? <Overlays key={id} /> : null,
          )}
        </>
      }
    >
      {/* Company mode's rows (the organization's pages) at the top of the scroll area, above its
          channel list: plain rows that scroll with the lists under them. */}
      {inCompany && navEntries.length > 0 && (
        <nav>
          <SidebarNavArea>{navEntries.map(renderNavEntry)}</SidebarNavArea>
        </nav>
      )}

      {inCompany ? (
        renderSections("body")
      ) : (
        <MainSidebarFragments.Provider value={{ sessionList: mainSessionList }}>
          {sectionsIn(sections, "dev", "body").map(({ id, section: { Full } }) => (
            <Full key={id} {...(onNavigate ? { onNavigate } : {})} />
          ))}
        </MainSidebarFragments.Provider>
      )}
    </SidebarFrame>
  );
  return sections.reduceRight<ReactNode>(
    (inner, { id, mode, section: { Scope } }) =>
      Scope ? (
        <Scope
          key={id}
          current={mode === modeKey}
          canDrag={canDrag}
          rootRef={rootRef}
          initialSearchOpen={initialSearchOpen}
          {...(onNavigate ? { onNavigate } : {})}
        >
          {inner}
        </Scope>
      ) : (
        inner
      ),
    frame,
  );
}
