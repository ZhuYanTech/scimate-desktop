import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "@prismshadow/penguin-core";
import { openDatabaseReadOnly } from "@prismshadow/penguin-library-db/database";
import { parseWorkbenchArchive, writeWorkbenchSource } from "@prismshadow/penguin-library-workbench/archive";
import { readFolder, workbenchesDir } from "@prismshadow/penguin-library-workbench/store";
import { shippedApps } from "./shipped-apps.js";

const workbenches = shippedApps.filter((app) => !app.key.startsWith("system_agent/"));
const policyPath = () => process.env.SCIMATE_SYSTEM_POLICY_DB;

export function systemWorkbenchDisabled(agentId: string, id: string): boolean {
  const file = policyPath();
  const app = workbenches.find((app) => app.key === `${agentId}/${id}`);
  if (!app || !file || !existsSync(file)) return false;
  const db = openDatabaseReadOnly(file);
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='disabled_system_apps'").get()) return false;
    return !!db.prepare("SELECT 1 FROM disabled_system_apps WHERE id=?").get(app.id);
  } finally {
    db.close();
  }
}

type Release = { integrity: string; manifest: string };
type Marker = { integrity: string; source: string; pending?: boolean };

export class ManagedSystemWorkbenches {
  private readonly applying = new Map<string, Promise<void>>();

  constructor(private readonly root: string, private readonly log: (message: string) => void) {}

  async update(projectId: string, agentId: string): Promise<void> {
    const file = policyPath();
    const active = workbenches.filter((app) => app.key.startsWith(`${agentId}/`));
    if (!file || active.length === 0 || !existsSync(file)) return;
    for (const { id } of active) {
      if (systemWorkbenchDisabled(agentId, id)) continue;
      const base = workbenchesDir(this.root, projectId, agentId);
      const directory = path.join(base, id);
      let pending = this.applying.get(directory);
      if (!pending) {
        pending = this.apply(file, directory, id).catch((error) => {
          this.log(`[system apps] ${projectId}/${agentId}/${id}: ${error.message}`);
        }).finally(() => { this.applying.delete(directory); });
        this.applying.set(directory, pending);
      }
      await pending;
    }
  }

  private async apply(file: string, directory: string, id: string): Promise<void> {
    const release = this.read(file, id);
    if (!release) return;
    const existing = await fs.lstat(directory).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (existing && (!existing.isDirectory() || await fs.realpath(directory) !== directory))
      throw Error("Invalid system workbench directory.");
    const markerFile = path.join(directory, ".scimate-system-release.json");
    const markerStat = await fs.lstat(markerFile).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (markerStat && !markerStat.isFile()) throw Error("Invalid system workbench release marker.");
    const marker = await fs.readFile(markerFile, "utf8")
      .then((raw) => JSON.parse(raw) as Marker)
      .catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    if (marker?.integrity === release.integrity && !marker.pending) return;

    const bytes = this.read(file, id, release.integrity);
    if (!bytes) return; // The next request reads a concurrently selected release.
    const parsed = parseWorkbenchArchive(bytes);
    if (parsed.id !== id) throw Error("Managed archive names a different workbench.");
    const next = sourceRevision(parsed.files);
    const expected = JSON.parse(release.manifest).legacyRevision;
    const folder = await readFolder(directory, id);
    if (folder?.refused.length) throw Error("Workbench has redirected source files.");
    const current = folder && new Map(await Promise.all(folder.files.map(async (name) =>
      [name, await fs.readFile(path.join(directory, name))] as const)));
    const actual = current && sourceRevision(current);
    if (actual && actual !== next && actual !== expected && actual !== marker?.source && !marker?.pending)
      throw Error("Workbench source has local edits. The installed source was preserved.");
    if (actual !== next) {
      const old = current?.get("package.json");
      if (old) {
        const show = JSON.parse(Buffer.from(old).toString("utf8")).penguin?.appCenter?.show;
        if (typeof show === "boolean") {
          const pkg = JSON.parse(Buffer.from(parsed.files.get("package.json")!).toString("utf8"));
          if (pkg.penguin?.appCenter) {
            pkg.penguin.appCenter.show = show;
            parsed.files.set("package.json", Buffer.from(JSON.stringify(pkg, null, 2) + "\n"));
          }
        }
      }
      await fs.mkdir(directory, { recursive: true });
      if (await fs.realpath(directory) !== directory) throw Error("Invalid system workbench directory.");
      await atomicWriteFile(markerFile, JSON.stringify({ integrity: release.integrity, source: next, pending: true }));
      await writeWorkbenchSource(directory, parsed.files);
    }
    await atomicWriteFile(markerFile, JSON.stringify({ integrity: release.integrity, source: next }));
  }

  private read(file: string, id: string): Release | undefined;
  private read(file: string, id: string, integrity: string): Uint8Array | undefined;
  private read(file: string, id: string, integrity?: string): Release | Uint8Array | undefined {
    const db = openDatabaseReadOnly(file);
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='managed_system_apps'").get()) return;
      return integrity === undefined
        ? db.prepare("SELECT integrity,manifest FROM managed_system_apps WHERE id=? AND kind='workbench'").get(id) as Release | undefined
        : db.prepare("SELECT payload FROM managed_system_apps WHERE id=? AND integrity=? AND kind='workbench'").get(id, integrity)?.payload as Uint8Array | undefined;
    } finally {
      db.close();
    }
  }
}

function sourceRevision(files: ReadonlyMap<string, Uint8Array>): string {
  const entries = [...files.keys()].sort().map((name) => {
    let data = files.get(name)!;
    if (name === "package.json") {
      const pkg = JSON.parse(Buffer.from(data).toString("utf8"));
      if (pkg.penguin?.appCenter) delete pkg.penguin.appCenter.show;
      data = Buffer.from(JSON.stringify(pkg));
    }
    return [name, createHash("sha256").update(data).digest("hex")];
  });
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}
