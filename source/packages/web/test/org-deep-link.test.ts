// @vitest-environment jsdom
import { createElement as h } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationSummary } from "@prismshadow/penguin-server/api";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { OrgLayout, useOrg } from "@prismshadow/penguin-library-organization/web/company/org-layout";
import { S } from "../src/lib/strings";
import { AuthProvider, useAuth } from "../src/state/auth";
import { ProjectProvider } from "../src/state/project";
import { ThemeProvider } from "../src/state/theme";
import { ADMIN_ME } from "./helpers/admin-settings";
import { button, click, mount, run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { PROJECT } from "./helpers/project-settings";
import { stubLocalStorage } from "./helpers/storage";

const ORGANIZATION: OrganizationSummary = {
  projectId: PROJECT.projectId,
  orgId: "acme",
  name: "Acme test organization",
  mission: "",
  status: "active",
  employeeCount: 0,
  runningCount: 0,
  pausedCount: 0,
  openTickets: 0,
  blockedTickets: 0,
  createdBy: "user:admin",
  spend: { period: "2026-09", cost: 0 },
};

function SignedInShell() {
  return useAuth().user ? h(ProjectProvider, null, h(CompanyProvider, { children: h(Outlet) })) : null;
}

function OrganizationPage() {
  return h("h1", null, useOrg().org?.name);
}

beforeEach(() => {
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(unmountAll);

describe("an organization deep link", () => {
  it.each([true, false])("retries in place and uses the successful result (found: %s)", async (found) => {
    const first = Promise.withResolvers<Response>();
    const retry = Promise.withResolvers<Response>();
    let listRequests = 0;
    stubFetch(({ path }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/me/prefs") return json({ prefs: {} });
      if (path === "/api/projects") return json({ projects: [PROJECT] });
      if (path === `/api/projects/${PROJECT.projectId}/agents`) return json({ agents: [] });
      if (path === "/api/organizations") return ++listRequests === 1 ? first.promise : retry.promise;
      return apiError(404, "not_found");
    });
    const router = createMemoryRouter([{
      element: h(AuthProvider, null, h(ThemeProvider, null, h(SignedInShell))),
      children: [{
        path: "/org/:orgId",
        element: h(OrgLayout),
        children: [{ path: "overview", element: h(OrganizationPage) }],
      }],
    }], { initialEntries: ["/org/acme/overview?source=bookmark"] });
    const { container } = await mount(h(RouterProvider, { router }));
    const loading = () => container.querySelector('[aria-busy="true"]');
    await waitFor(() => listRequests === 1 && loading() !== null);
    expect(container.textContent).not.toContain(S.company.orgGoneTitle);

    await run(() => first.resolve(apiError(502, "organization_list_failed")));
    expect(container.textContent).toContain(S.company.orgListLoadFailed);
    expect(container.textContent).not.toContain(S.company.orgGoneTitle);
    expect(loading()).toBeNull();
    await click(button(S.common.retry));
    expect(listRequests).toBe(2);
    expect(loading()).not.toBeNull();
    expect(container.textContent).not.toContain(S.company.orgGoneTitle);

    await run(() => retry.resolve(json({ organizations: found ? [ORGANIZATION] : [] })));
    expect(loading()).toBeNull();
    expect(container.textContent).toContain(found ? ORGANIZATION.name : S.company.orgGoneTitle);
    expect(router.state.location).toMatchObject({ pathname: "/org/acme/overview", search: "?source=bookmark" });
  });
});
