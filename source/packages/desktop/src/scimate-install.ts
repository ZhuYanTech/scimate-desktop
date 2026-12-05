import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, chmod, copyFile, lstat, mkdtemp, realpath, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { verifyWindowsUpdateSignature } from "./windows-update-signature.js";
import { verifyArtifact } from "./scimate-payload.mjs";
import type { ReleaseArtifact } from "../../server/src/scimate-release.mjs";

const exec = promisify(execFile);

export interface InstallPlan {
  launch: () => void;
  cancel: () => Promise<void>;
}

function startDetached(file: string, args: string[], cwd: string) {
  const child = spawn(file, args, { cwd, detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", error => console.error("SciMate update launcher failed", error));
  child.unref();
}

function startWindowsInstaller(file: string, fixture: boolean) {
  const powershell = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = `
$ErrorActionPreference = 'Stop'
function WriteFixtureTrace($message) {
  if ($env:SCIMATE_FIXTURE_INSTALLER_TRACE) {
    Add-Content -LiteralPath $env:SCIMATE_FIXTURE_INSTALLER_TRACE -Value $message
  }
}
try {
  WriteFixtureTrace 'Waiting for the old desktop process.'
  Wait-Process -Id $env:SCIMATE_INSTALLER_PARENT -ErrorAction SilentlyContinue
  $installer = Start-Process -FilePath $env:SCIMATE_INSTALLER_FILE -ArgumentList '--updated --force-run' -PassThru
  WriteFixtureTrace "Started native installer PID $($installer.Id)."
} catch {
  WriteFixtureTrace $_.Exception.Message
  throw
}
`;
  const child = spawn(powershell, [
    "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64"),
  ], {
    cwd: dirname(file), detached: true, stdio: "ignore", windowsHide: true,
    env: {
      ...process.env, SCIMATE_INSTALLER_PARENT: String(process.pid), SCIMATE_INSTALLER_FILE: file,
      SCIMATE_FIXTURE_INSTALLER_TRACE: fixture && process.env.SCIMATE_DESKTOP_DIR
        ? join(process.env.SCIMATE_DESKTOP_DIR, "windows-installer-launch.txt") : "",
    },
  });
  child.on("error", error => console.error("SciMate NSIS launcher failed", error));
  child.unref();
}

// The installer is launched only after main has stopped its embedded server and closed its
// windows. Wait for main to actually exit before replacing or starting a new single instance.
const waitForQuit = `while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
shift`;

const macReplace = `${waitForQuit}
helper=$1 candidate=$2 destination=$3 stage=$4 executable=$5 download=$6
shift 6
"$helper" --replace "$candidate" "$destination" || exit 1
/bin/rm -rf -- "$stage" "$download"
exec "$destination/Contents/MacOS/$executable" "$@"`;

const appImageReplace = `${waitForQuit}
candidate=$1 destination=$2 stage=$3 download=$4
shift 4
[ -f "$destination" ] && [ ! -L "$destination" ] || exit 1
/bin/mv -f -- "$candidate" "$destination" || exit 1
/bin/rm -rf -- "$stage" "$download"
unset APPIMAGE APPDIR ARGV0 OWD
exec "$destination" "$@"`;

async function macPlist(bundle: string, property: string) {
  const { stdout } = await exec("/usr/libexec/PlistBuddy", [
    "-c", `Print :${property}`, join(bundle, "Contents", "Info.plist"),
  ]);
  return stdout.trim();
}

async function prepareMac(file: string, artifact: ReleaseArtifact, version: string, fixture: boolean): Promise<InstallPlan> {
  const current = dirname(dirname(dirname(await realpath(process.execPath))));
  if (!current.endsWith(".app")) throw new Error("Could not locate the running SciMate app bundle.");
  const stage = await mkdtemp(join(dirname(current), ".scimate-replace-"));
  // Outside Electron's fs wrapper, .asar resources are ordinary files.
  const cancel = async () => { await exec("/bin/rm", ["-rf", "--", stage]); };
  try {
    const releaseBundleName = "Zhuyan SciMate.app";
    const candidate = join(stage, releaseBundleName);
    const executable = basename(process.execPath);
    const helper = join(stage, "replace-bundle");
    await copyFile(join(process.resourcesPath, "replace-bundle"), helper, constants.COPYFILE_EXCL);
    await chmod(helper, 0o700);
    await exec("/usr/bin/ditto", ["-x", "-k", file, stage], { timeout: 120_000 });
    await verifyArtifact(file, artifact);
    const expectedId = fixture ? await macPlist(current, "CFBundleIdentifier") : "com.zhuyan.scimate";
    if (!(await lstat(candidate)).isDirectory() ||
        await macPlist(candidate, "CFBundleIdentifier") !== expectedId ||
        await macPlist(candidate, "CFBundleShortVersionString") !== version ||
        await macPlist(candidate, "CFBundleExecutable") !== executable) {
      throw new Error("The SciMate update bundle identity does not match.");
    }
    const args = ["--verify", "--deep", "--strict"];
    if (!fixture) {
      const { stderr } = await exec("/usr/bin/codesign", ["-d", "-r-", current]);
      const requirement = stderr.match(/^designated => (.+)$/m)?.[1];
      if (!requirement?.includes("anchor apple generic") || !requirement.includes("certificate")) {
        throw new Error("The running SciMate bundle has no Apple signing requirement.");
      }
      args.push("-R", requirement);
    }
    await exec("/usr/bin/codesign", [...args, candidate], { timeout: 120_000 });
    return {
      launch: () => startDetached("/bin/sh", [
        "-c", macReplace, "scimate-update", String(process.pid), helper, candidate,
        current, stage, executable, dirname(file), ...process.argv.slice(1),
      ], dirname(current)),
      cancel,
    };
  } catch (error) {
    await cancel();
    throw error;
  }
}

async function prepareAppImage(file: string, artifact: ReleaseArtifact): Promise<InstallPlan> {
  const image = process.env.APPIMAGE;
  const mount = process.env.APPDIR;
  if (!image || !mount || !isAbsolute(image) || !isAbsolute(mount)) {
    throw new Error("Could not locate the running SciMate AppImage.");
  }
  const current = await realpath(image);
  const executable = relative(await realpath(mount), await realpath(process.execPath));
  if (!executable || executable.startsWith("..") || isAbsolute(executable) || !(await lstat(current)).isFile()) {
    throw new Error("Invalid running SciMate AppImage.");
  }
  const stage = await mkdtemp(join(dirname(current), ".scimate-replace-"));
  const candidate = join(stage, "replacement.AppImage");
  const cancel = () => rm(stage, { recursive: true, force: true });
  try {
    await copyFile(file, candidate, constants.COPYFILE_EXCL);
    await chmod(candidate, 0o755);
    await verifyArtifact(candidate, artifact);
    return {
      launch: () => startDetached("/bin/sh", [
        "-c", appImageReplace, "scimate-update", String(process.pid), candidate,
        current, stage, dirname(file), ...process.argv.slice(1),
      ], dirname(current)),
      cancel,
    };
  } catch (error) {
    await cancel();
    throw error;
  }
}

export async function verifyPlatformInstaller(file: string): Promise<void> {
  if (process.platform === "win32" && await verifyWindowsUpdateSignature(file) !== null) {
    throw new Error("The SciMate installer failed Windows Authenticode verification.");
  }
}

export async function prepareInstall(file: string, artifact: ReleaseArtifact, version: string, fixture: boolean): Promise<InstallPlan> {
  const installer = resolve(file);
  await verifyArtifact(installer, artifact);
  switch (process.platform) {
    case "darwin":
      return prepareMac(installer, artifact, version, fixture);
    case "linux":
      return prepareAppImage(installer, artifact);
    case "win32":
      await verifyPlatformInstaller(installer);
      await access(installer, constants.R_OK);
      // NSIS handles the existing per-machine/per-user registry entry and its own elevation.
      // Keep the installer away from the old program directory the uninstaller replaces.
      return {
        launch: () => startWindowsInstaller(installer, fixture),
        cancel: async () => {},
      };
    default:
      throw new Error("No native updater for this platform.");
  }
}
