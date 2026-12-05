import { describe, expect, it } from "vitest";
import { pluginCenterPath, projectAppCenterPath, showingPlugins } from "../src/lib/app-center-path";
import { distributionProvider } from "../src/lib/distribution-source";

describe("插件·应用 addresses", () => {
  it("leaves regular App Center links on Apps", () => {
    expect(showingPlugins("/apps", "?app=default_agent%2Fbenchmark&at=%2Fresults")).toBe(false);
    expect(showingPlugins("/apps", "?tab=agents")).toBe(false);
    expect(showingPlugins("/apps", "?tab=plugins")).toBe(true);
  });

  it("preserves legacy plugin grouping, detail, machine and explicit Project", () => {
    expect(pluginCenterPath("active", "?tab=skills&plugin=goal&machine=laptop&project=linked"))
      .toBe("/apps?tab=plugins&plugin=goal&machine=laptop&project=linked&pluginTab=skills");
    const legacyCard = "?app=system_agent%2Fplugins";
    expect(pluginCenterPath("team-a", legacyCard)).toBe("/apps?tab=plugins&project=team-a");
  });

  it("returns each Project to its original Apps view", () => {
    expect(projectAppCenterPath({ projectId: "p" })).toBe("/apps?project=p");
    expect(projectAppCenterPath({ projectId: "host", orgId: "org", organizationHost: true })).toBe("/org/apps?project=host");
    expect(projectAppCenterPath({ projectId: "team-a", orgId: "org" })).toBe("/project-assets/apps?project=team-a");
  });
});

describe("distribution provenance", () => {
  it("accepts only the two structured provider identifiers", () => {
    expect(distributionProvider({ provider: "penguin" })).toBe("penguin");
    expect(distributionProvider({ provider: "zhuyantech" })).toBe("zhuyantech");
    expect(distributionProvider({ provider: "external", author: "ZhuYanTech" })).toBeUndefined();
    expect(distributionProvider({ type: "system", author: "PenguinHarness" })).toBeUndefined();
  });
});
