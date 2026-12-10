// @vitest-environment jsdom
/**
 * Given an administrator has no current Project, checking host plugins still requests the index.
 * Given a forced check returns a partial registry failure, the previously listed published
 * package stays visible, while the page reports the failed source.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { click, mount, unmountAll } from "./helpers/dom";
import { pluginIndex, INDEX_KEY } from "../src/lib/plugin-catalog-reads";
import { en } from "../src/lib/strings-en";
import { setActiveStrings } from "../src/lib/strings";

vi.mock("react-router", () => ({
  useLocation: () => ({ pathname: "/apps", search: "?tab=plugins", hash: "", state: null }),
  useNavigate: () => vi.fn(),
  useParams: () => ({}),
  Navigate: () => null,
}));
vi.mock("../src/state/project", () => ({
  useProject: () => ({ currentProject: null, projects: [], projectsLoading: false }),
}));
vi.mock("../src/state/auth", () => ({
  useAuth: () => ({ user: { isAdmin: true } }),
}));
vi.mock("../src/state/locale", () => ({ useLocale: () => ({ locale: "en" }) }));
vi.mock("../src/lib/company-context", () => ({
  useCompany: () => ({ available: false, organizations: [], setCurrentOrg: vi.fn(), setWorkMode: vi.fn() }),
}));
vi.mock("../src/lib/plugin-center-updates", () => ({
  usePluginCenterUpdates: () => ({ count: 0, unavailable: false }),
}));
vi.mock("../src/lib/project-app-catalog", () => ({
  useProjectAppCatalog: () => ({ data: undefined }),
  appUpdateCount: () => 0,
}));
vi.mock("../src/lib/system-policy", () => ({
  useSystemPolicy: () => ({ apps: [], disabled: [], catalogError: false, refresh: vi.fn() }),
  systemAppUpdateCount: () => 0,
}));
vi.mock("../src/web-app/contributions", () => ({
  useWebAppPages: () => [],
  useWebAppPagesPending: () => false,
}));
vi.mock("../src/api/endpoints", () => ({ getPluginIndex: vi.fn() }));
import { getPluginIndex } from "../src/api/endpoints";
import { ExtensionCenter } from "../src/web-app/extension-center";

const published = { name: "@example/published", version: "1.0.0", authors: [], description: "Published", license: "MIT" };

beforeEach(() => {
  vi.resetAllMocks();
  setActiveStrings(en);
});
afterEach(unmountAll);

describe("manual host package check", () => {
  it("checks without a current Project and preserves known packages on partial source failure", async () => {
    const previous = { plugins: [published], failures: [], pending: [] };
    pluginIndex.accept(INDEX_KEY, previous);
    vi.mocked(getPluginIndex).mockResolvedValue({ plugins: [], failures: [{ source: "https://index.example/index.json", error: "offline" }], pending: [] });
    await mount(h(ExtensionCenter, { children: h("div") }));
    const button = [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes(en.extensionCenter.checkPackages));
    expect(button).toBeDefined();
    await click(button!);
    expect(getPluginIndex).toHaveBeenCalledWith(null, true);
    expect(pluginIndex.get(INDEX_KEY).value).toEqual(previous);
    expect(document.body.textContent).toContain(en.extensionCenter.sourceUnavailable);
  });
});
