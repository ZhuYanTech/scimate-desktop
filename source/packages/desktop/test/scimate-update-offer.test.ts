/*
 * Given a signed newer release is already offered, when the user checks again and asks to
 * download, the download command reaches a fresh registry check instead of being swallowed.
 * Given that registry check reports the release was withdrawn, no artifact is downloaded.
 */
import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  artifactNames,
  chunkVersion,
  desktopPackage,
  payloadPackage,
  updateArtifact,
} from "../../server/src/scimate-release.mjs";

const edge = vi.hoisted(() => ({ fetch: vi.fn(), prompt: vi.fn() }));
vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => "0.1.0", getPath: () => "/tmp" },
  dialog: { showMessageBox: edge.prompt },
  net: { fetch: edge.fetch },
  shell: { openExternal: vi.fn() },
}));

function release() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const version = "0.1.1";
  const hash = "a".repeat(64);
  const manifest = Buffer.from(JSON.stringify({
    schema: 1,
    package: desktopPackage,
    version,
    publishedAt: "2026-12-05T00:00:00.000Z",
    artifacts: Object.fromEntries(Object.entries(artifactNames).map(([target, name]) => [target, {
      name,
      size: 1,
      sha256: hash,
      chunks: [{ package: payloadPackage, version: chunkVersion(version, target, 0), index: 0, size: 1, sha256: hash }],
    }])),
  }));
  return {
    key: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    envelope: {
      name: desktopPackage,
      version,
      scimateRelease: {
        manifest: manifest.toString("base64"),
        signature: sign(null, manifest, privateKey).toString("base64"),
      },
    },
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe.skipIf(!updateArtifact(process.platform, process.arch))("a held SciMate release offer", () => {
  it("keeps Download working after a manual check and refuses a withdrawn release", async () => {
    const { key, envelope } = release();
    vi.stubEnv("APPIMAGE", "/tmp/SciMate.AppImage");
    vi.stubEnv("SCIMATE_BUILT_UPDATE_KEY", key);
    vi.stubEnv("SCIMATE_BUILT_UPDATE_REGISTRY", "http://127.0.0.1:7499/");
    edge.prompt.mockResolvedValue({ response: 1 });
    let withdrawn = false;
    edge.fetch.mockImplementation(async (url: string) => {
      if (url.endsWith("/dist-tags")) return Response.json(withdrawn
        ? { latest: "0.1.1", "scimate-stable": "0.1.0" }
        : { latest: "0.1.1", "scimate-stable": "0.1.1" });
      if (url.endsWith("/0.1.1")) return Response.json(envelope);
      throw new Error(`Unexpected registry request: ${url}`);
    });
    vi.resetModules();
    const updater = await import("../src/scimate-updater.js");
    const available = new Promise<void>((resolve) => {
      const stop = updater.onUpdaterStatus((status) => {
        if (status.state === "available") { stop(); resolve(); }
      });
    });
    updater.handleUpdaterCommand("check");
    await available;
    expect(updater.getUpdaterStatus()).toMatchObject({ state: "available", version: "0.1.1" });
    await updater.checkForUpdatesManually();
    expect(updater.getUpdaterStatus()).toMatchObject({ state: "available", version: "0.1.1" });

    withdrawn = true;
    const refused = new Promise<void>((resolve) => {
      const stop = updater.onUpdaterStatus((status) => {
        if (status.state === "error") { stop(); resolve(); }
      });
    });
    updater.handleUpdaterCommand("download");
    expect(updater.getUpdaterStatus().state).toBe("downloading");
    await refused;
    expect(updater.getUpdaterStatus()).toMatchObject({ state: "error", message: expect.stringContaining("No SciMate release is active") });
    expect(edge.fetch).toHaveBeenCalledTimes(3);
  });
});
