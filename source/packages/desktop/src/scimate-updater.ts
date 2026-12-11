import { app, dialog, net, shell, type BrowserWindow } from "electron";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { DesktopUpdateStatus, DesktopUpdaterCommandMessage } from "@prismshadow/penguin-server/api";
import {
  fetchRelease, isNewer, productionRegistry, releasePage, RegistryError, updateArtifact,
  type VerifiedRelease,
} from "../../server/src/scimate-release.mjs";
import { resolveProfile } from "./app-identity.js";
import { logLine } from "./desktop-log.js";
import { prepareInstall, verifyPlatformInstaller, type InstallPlan } from "./scimate-install.js";
import { downloadArtifact } from "./scimate-payload.mjs";
import { initialUpdateStatus, nextUpdateStatus, type UpdaterEvent } from "./updater-status.js";

const version = app.getVersion();
const registry = process.env.SCIMATE_BUILT_UPDATE_REGISTRY || productionRegistry;
const publicKey = process.env.SCIMATE_BUILT_UPDATE_KEY || "";
const fixture = process.env.SCIMATE_BUILT_UPDATE_KIND === "fixture";
const target = updateArtifact(process.platform, process.arch);
const profile = resolveProfile({ argv: process.argv, isPackaged: app.isPackaged });
const fetcher = (url: string, init?: RequestInit) => net.fetch(url, init);
const listeners = new Set<(status: DesktopUpdateStatus) => void>();
let status = initialUpdateStatus(version);
let offer: VerifiedRelease | null = null;
let downloaded: Awaited<ReturnType<typeof downloadArtifact>> | null = null;
let installPlan: InstallPlan | null = null;
let checking = false;
let installing = false;
let scheduled = false;
let windowGetter: () => BrowserWindow | null = () => null;

function support() {
  if (!app.isPackaged || profile !== "release" || !publicKey || !target ||
      process.env.SCIMATE_DESKTOP_PREVIEW === "1") return "dev";
  if (process.platform === "linux" && !process.env.APPIMAGE) return "linux-not-appimage";
  return null;
}

function publish(event?: UpdaterEvent) {
  const next = event ? nextUpdateStatus(status, event) : status;
  status = { ...next, seq: (status.seq ?? 0) + 1 };
  for (const listener of listeners) listener(status);
}

async function failed(error: unknown, step: "check" | "download" | "install", native: boolean) {
  const message = error instanceof Error ? error.message : "SciMate update failed.";
  logLine(`[updater] ${step} failed: ${message}`);
  if (step === "install") {
    // Require a fresh download after any pre-install validation failure.
    const stale = downloaded;
    downloaded = null;
    offer = null;
    await stale?.cleanup().catch(() => {});
  }
  publish({ kind: step === "install" ? "download-invalidated" : "error", message });
  if (native) await dialog.showMessageBox({ type: "error", message: "SciMate update failed.", detail: message });
}

function prompt(options: Electron.MessageBoxOptions) {
  const parent = windowGetter();
  return parent && !parent.isDestroyed() ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
}

async function check(native = false) {
  const blocked = support();
  if (blocked !== null) {
    publish({ kind: "unsupported", reason: blocked });
    if (native) {
      const answer = await prompt({ message: `SciMate ${version}`, detail: "Download the installer for this computer. Quit SciMate, replace the application and keep the existing profile.", buttons: ["Open SciMate releases", "Cancel"], cancelId: 1 });
      if (answer.response === 0) await shell.openExternal(releasePage);
    }
    return;
  }
  if (installing || checking || status.state === "checking" || status.state === "downloading") {
    publish();
    if (native) await prompt({ message: "A SciMate update check or download is running." });
    return;
  }
  if (status.state === "downloaded") {
    publish();
    if (native) await promptInstall();
    return;
  }
  if (status.state === "available" && offer) {
    publish();
    if (native) await promptDownload();
    return;
  }
  checking = true;
  offer = null;
  publish({ kind: "checking" });
  try {
    const release = await fetchRelease({ registry, publicKey, fetcher }).catch(error => {
      if (error instanceof RegistryError && error.reason === "not_found") return null;
      throw error;
    });
    offer = release && isNewer(release.manifest.version, version) ? release : null;
  } catch (error) {
    offer = null;
    await failed(error, "check", native);
    return;
  } finally {
    checking = false;
  }
  if (offer) {
    publish({ kind: "available", version: offer.manifest.version });
    if (native) await promptDownload();
  } else {
    publish({ kind: "not-available" });
    if (native) await prompt({ message: "Zhuyan SciMate is up to date.", detail: `Version ${version}` });
  }
}

async function stillOffered(release: VerifiedRelease) {
  const latest = await fetchRelease({ registry, publicKey, fetcher });
  if (!isNewer(latest.manifest.version, version) || latest.digest !== release.digest) {
    throw new Error("This SciMate release has changed or was withdrawn. Check for updates again.");
  }
}

async function download(native = false) {
  const release = offer;
  const artifact = target && release?.manifest.artifacts[target];
  if (support() !== null || !release || !artifact || status.state !== "available") {
    publish();
    return;
  }
  publish({ kind: "download-started", version: release.manifest.version });
  let staging;
  try {
    await stillOffered(release);
    const directory = join(app.getPath("userData"), "updates");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    staging = await downloadArtifact({
      registry, fetcher, artifact, directory, progress: percent => publish({ kind: "progress", percent }),
    });
    await verifyPlatformInstaller(staging.file);
    downloaded = staging;
    publish({ kind: "downloaded", version: release.manifest.version });
  } catch (error) {
    offer = null;
    await staging?.cleanup().catch(() => {});
    await failed(error, "download", native);
    return;
  }
  if (native) await promptInstall();
}

async function install(native = false) {
  const release = offer;
  const artifact = target && release?.manifest.artifacts[target];
  if (support() !== null || installing || !release || !artifact || !downloaded) {
    publish();
    return;
  }
  installing = true;
  let plan: InstallPlan | undefined;
  try {
    await stillOffered(release);
    plan = await prepareInstall(downloaded.file, artifact, release.manifest.version, fixture);
    // Extraction and platform signature validation can take time on slower hardware.
    await stillOffered(release);
    installPlan = plan;
    app.quit();
  } catch (error) {
    await plan?.cancel().catch(() => {});
    installing = false;
    await failed(error, "install", native);
  }
}

async function promptDownload() {
  const response = await prompt({
    message: `SciMate ${offer?.manifest.version} is available.`,
    detail: "SciMate will continue running during download.",
    buttons: ["Download", "Later"], defaultId: 0, cancelId: 1,
  });
  if (response.response === 0) await download(true);
}

async function promptInstall() {
  const response = await prompt({
    message: `SciMate ${offer?.manifest.version} is ready to install.`,
    detail: "Restart to finish updating. Running tasks will be interrupted.",
    buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1,
  });
  if (response.response === 0) await install(true);
}

export function initUpdater(getWindow: () => BrowserWindow | null) {
  windowGetter = getWindow;
  const reason = support();
  if (reason !== null) publish({ kind: "unsupported", reason });
  else setTimeout(noteMainWindowShown, 60_000).unref();
}

export function noteMainWindowShown() {
  if (scheduled || support() !== null) return;
  scheduled = true;
  setTimeout(() => void check(), 20_000).unref();
  setInterval(() => void check(), 6 * 60 * 60 * 1000).unref();
}

export function checkForUpdatesManually() {
  return check(true);
}

export function updatesAvailableInThisForm() {
  return true;
}

export function getUpdaterStatus() { return status; }

export function onUpdaterStatus(listener: (status: DesktopUpdateStatus) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function handleUpdaterCommand(action: DesktopUpdaterCommandMessage["action"]) {
  if (action === "check") void check();
  else if (action === "download") void download();
  else void install();
}

/** Called from the final will-quit pass, after the server and its locks have stopped. */
export function finishUpdateOnQuit() {
  const plan = installPlan;
  installPlan = null;
  return plan?.launch();
}

/** The window's unsaved-changes prompt can cancel app.quit(). */
export function cancelUpdateQuit() {
  const plan = installPlan;
  if (!plan) return;
  installPlan = null;
  installing = false;
  void plan.cancel().catch(() => {});
}

/** Drives the same updater commands against a disposable registry from an isolated build. */
export function runFixtureUpdaterProbe() {
  if (!fixture || process.env.SCIMATE_DESKTOP_UPDATE_PROBE !== "1" || !process.env.SCIMATE_DESKTOP_DIR) return;
  let previousState: DesktopUpdateStatus["state"] | undefined;
  onUpdaterStatus(next => {
    const changed = previousState !== next.state;
    previousState = next.state;
    if (!changed && next.state !== "downloading") return;
    process.stdout.write(`SCIMATE-UPGRADE-PROBE ${JSON.stringify(next)}\n`);
    if (next.state === "available") queueMicrotask(() => handleUpdaterCommand("download"));
    else if (next.state === "downloaded") queueMicrotask(() => handleUpdaterCommand("install"));
    else if (["error", "up-to-date", "unsupported"].includes(next.state)) queueMicrotask(() => app.quit());
  });
  handleUpdaterCommand("check");
}
