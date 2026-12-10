import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { readPackageTarball } from "../../source/packages/server/dist/package-files.js";
import { failure, readBytes } from "./project-app-runtime.mjs";
import { fetchSource, sourceUrl } from "./project-app-source-fetch.mjs";
import { appReleaseCatalog, decodeJson, npmRegistry, officialSystemAppsEnabled, reviewedNpmTarball, sha512SRI } from "./app-release-sources.mjs";

const maxBytes = 25 * 1024 * 1024;
const filename = /^[a-z][a-z0-9-]{1,63}-\d+\.\d+\.\d+\.json$/;
const release = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const compare = (a, b) => a.localeCompare(b, "en", { numeric: true });
const ok = (data) => ({ status: 200, data });
const bad = (message) => failure(400, "invalid_system_package", message);
const updated = () => failure(409, "system_package_changed", "The installed release changed. Review again.");
const packageName = (id) => `@zhuyan-tech/scimate-app-${id}`;
const kindOf = (definition) => definition.id === "plugins" ? "adapter" :
  definition.key.startsWith("system_agent/") ? "page" : "workbench";
const fileFor = { page: "page.mjs", workbench: "workbench.zip", adapter: "adapter.json" };
const archiveFor = (id, version) => `zhuyan-tech-scimate-app-${id}-${version}.tgz`;
const text = (value, max) => typeof value === "string" && value.trim() && value.length <= max;

function readFile(dir, name, limit) {
  const file = join(dir, name);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > limit) throw Error(`Invalid system application input: ${name}`);
  return readFileSync(file);
}

export function systemPackageEntries(directory, definitions) {
  if (!directory) return [];
  if (!lstatSync(directory).isDirectory()) throw Error("System catalog must be a directory.");
  return readdirSync(directory).filter((name) => filename.test(name)).sort().map((name) => {
    const row = JSON.parse(readFile(directory, name, 16384));
    if (name !== `${row.id}-${row.version}.json` || row.archive !== archiveFor(row.id, row.version))
      throw Error(`Invalid system application catalog entry: ${name}`);
    return { ...catalogEntry(row, definitions), archive: row.archive, file: name, directory };
  });
}

function catalogEntry(row, definitions) {
  const definition = definitions.find((app) => app.id === row?.id);
  if (!definition || row.hostApi !== 1 || row.kind !== kindOf(definition) || row.provider !== "penguin" ||
      !release.test(row.version) || row.package !== packageName(row.id) || !sha512SRI(row.integrity) ||
      !text(row.title, 100) || !text(row.titleZh, 100) || !text(row.description, 400) || !text(row.descriptionZh, 400))
    throw Error("Invalid system application catalog entry.");
  const { id, version, hostApi, provider, kind, title, titleZh, description, descriptionZh, integrity, package: name } = row;
  return { id, version, hostApi, provider, kind, title, titleZh, description, descriptionZh, integrity, package: name, definition };
}

function trustedRemoteCatalog(definitions) {
  let entries = [];
  let due = 0;
  let inflight;
  let error;
  async function refresh(force = false) {
    if (!officialSystemAppsEnabled() || (!force && Date.now() < due)) return;
    inflight ??= (async () => {
      try {
        const catalog = decodeJson(await fetchSource(sourceUrl(appReleaseCatalog), 256 * 1024, "application/json"));
        if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.systemApps) || catalog.systemApps.length > definitions.length)
          throw Error("Invalid system application catalog.");
        const checked = catalog.systemApps.map((row) => ({
          ...catalogEntry(row, definitions), publisher: "ZhuYanTech",
        }));
        if (new Set(checked.map(({ id }) => id)).size !== checked.length)
          throw Error("Duplicate system application ID.");
        entries = checked;
        due = Date.now() + 300_000;
        error = undefined;
      } catch (cause) {
        due = Date.now() + 30_000;
        error = String(cause.message).slice(0, 240);
      } finally {
        inflight = undefined;
      }
    })();
    await inflight;
  }
  return { refresh, entries: () => entries, error: () => error };
}

function unpack(entry, bytes) {
  if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== entry.integrity)
    throw Error("System application archive integrity check failed.");
  const files = readPackageTarball(gunzipSync(bytes, { maxOutputLength: maxBytes }), {
    maxFiles: 10, maxUnpackedBytes: maxBytes, packagePrefix: "package",
  });
  const expectedFile = fileFor[entry.kind];
  for (const file of files.keys()) {
    if (!["package.json", "scimate-system-app.json", "README.md", "LICENSE", "THIRD-PARTY-NOTICES.md", expectedFile].includes(file))
      throw Error(`Unexpected system application file: ${file}`);
  }
  const pkg = JSON.parse(fileText(files, "package.json"));
  const app = JSON.parse(fileText(files, "scimate-system-app.json"));
  const payload = files.get(expectedFile)?.data;
  if (pkg.name !== entry.package || pkg.version !== entry.version || pkg.scripts || pkg.dependencies || pkg.optionalDependencies ||
      ["id", "version", "hostApi", "provider", "kind", "title", "titleZh", "description", "descriptionZh"].some((key) => app[key] !== entry[key]) ||
      app.key !== entry.definition.key || app.path !== entry.definition.path ||
      (app.kind === "adapter" ? app.target !== "/apps?tab=plugins" : app.target !== undefined) ||
      (app.kind === "workbench" ? !/^[0-9a-f]{64}$/.test(app.legacyRevision) : app.legacyRevision !== undefined) ||
      !payload?.length || app.integrity?.[expectedFile] !== createHash("sha256").update(payload).digest("hex"))
    throw Error("Package does not match the approved system application contract.");
  if (app.kind === "adapter") {
    const adapter = decodeJson(payload);
    if (adapter.target !== app.target || adapter.legacySection !== "pluginTab" || adapter.legacyWindow !== "system_agent/plugins")
      throw Error("Invalid plugin management adapter.");
  }
  return { app, payload };
}

function fileText(files, name) {
  const data = files.get(name)?.data;
  if (!data || data.byteLength > 16384) throw Error(`Invalid package file: ${name}`);
  return new TextDecoder("utf-8", { fatal: true }).decode(data);
}

export function copyTrustedSystemCatalog(directory, definitions, write) {
  for (const entry of systemPackageEntries(directory, definitions)) {
    const bytes = readFile(entry.directory, entry.archive, maxBytes);
    unpack(entry, bytes);
    write(entry.archive, bytes);
    write(entry.file, readFile(entry.directory, entry.file, 16384));
  }
}

export function systemAppPackages(db, definitions, directory) {
  db.exec(`CREATE TABLE IF NOT EXISTS managed_system_apps (
    id TEXT PRIMARY KEY, version TEXT NOT NULL, integrity TEXT NOT NULL,
    kind TEXT NOT NULL, manifest TEXT NOT NULL, payload BLOB NOT NULL, publisher TEXT
  )`);
  const columns = db.prepare("PRAGMA table_info(managed_system_apps)").all();
  if (!columns.some(({ name }) => name === "publisher"))
    db.exec("ALTER TABLE managed_system_apps ADD COLUMN publisher TEXT");
  let local = systemPackageEntries(directory, definitions);
  let localDue = Date.now() + 60_000;
  let localError;
  const remote = trustedRemoteCatalog(definitions);
  async function refresh(force = false) {
    if (directory && (force || Date.now() >= localDue)) {
      try {
        local = systemPackageEntries(directory, definitions);
        localError = undefined;
      } catch (error) {
        local = [];
        localError = String(error.message).slice(0, 240);
      }
      localDue = Date.now() + 60_000;
    }
    await remote.refresh(force);
  }
  const entries = () => [...remote.entries(), ...local.filter((item) => !remote.entries().some((entry) =>
    entry.id === item.id && entry.version === item.version))];
  const current = db.prepare("SELECT version,integrity,kind,manifest,publisher FROM managed_system_apps WHERE id=?");
  const payload = db.prepare("SELECT payload FROM managed_system_apps WHERE id=? AND version=? AND kind='page'");
  const adapterPayload = db.prepare("SELECT payload FROM managed_system_apps WHERE id='plugins' AND kind='adapter'");
  const put = db.prepare(`INSERT INTO managed_system_apps VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET version=excluded.version,integrity=excluded.integrity,kind=excluded.kind,
    manifest=excluded.manifest,payload=excluded.payload,publisher=excluded.publisher`);
  const list = (admin, disabled) => definitions.filter((app) => admin || app.id !== "machines").map((app) => {
    const installed = current.get(app.id);
    const meta = installed && JSON.parse(installed.manifest);
    const available = admin ? entries().filter((row) => row.id === app.id && (!installed || compare(row.version, installed.version) > 0))
      .sort((a, b) => compare(b.version, a.version))
      .map(({ version, package: name, integrity, provider, publisher }) => ({
        version, package: name, integrity, ...(publisher ? { provider, publisher } : {}),
      })) : [];
    return {
      ...app, ...meta, provider: !installed || installed.publisher === "ZhuYanTech" ? "penguin" : undefined,
      publisher: !installed ? "ZhuYanTech" : installed.publisher ?? undefined,
      kind: kindOf(app), version: installed?.version ?? null,
      enabled: !disabled.has(app.id), installed: !!installed,
      ...(app.id === "plugins" ? { target: "/apps?tab=plugins" } : {}),
      ...(installed?.kind === "page" ? { module: `/api/system-apps/${app.id}/module/${installed.version}` } : {}),
      ...(admin ? { candidates: available } : {}),
    };
  });

  async function install(req, id) {
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? ""))
      return failure(415, "invalid_content_type", "Expected JSON.");
    try {
      const { version, current: expected, integrity } = JSON.parse((await readBytes(req, 8192)).toString());
      const old = current.get(id);
      if (expected !== (old?.version ?? null)) return updated();
      if (old?.version === version && old.integrity === integrity) return ok({ id, version, unchanged: true });
      if (old && compare(String(version), old.version) <= 0) return updated();
      const find = () => entries().find((entry) => entry.id === id && entry.version === version && entry.integrity === integrity);
      let next = find();
      if (!next) {
        await remote.refresh();
        next = find();
      }
      if (!next) return failure(404, "system_package_not_found", "No matching trusted system application release.");
      const bytes = next.directory ? readFile(next.directory, next.archive, maxBytes)
        : await reviewedNpmTarball(npmRegistry, next, maxBytes);
      if ((current.get(id)?.version ?? null) !== expected || find() !== next) return updated();
      const { app, payload } = unpack(next, bytes);
      put.run(id, version, integrity, app.kind, JSON.stringify(app), payload, next.publisher ?? null);
      return { status: 201, data: { id, version } };
    } catch (error) {
      return bad(String(error.message).slice(0, 240));
    }
  }

  function page(id, version) {
    const row = payload.get(id, version);
    return row ? { status: 200, bytes: row.payload, headers: { "content-type": "text/javascript; charset=utf-8" } }
      : failure(404, "system_package_not_found", "No matching system application module.");
  }

  function redirect(url) {
    if (url.pathname !== "/plugins" && !url.pathname.startsWith("/plugins/")) return;
    const row = adapterPayload.get();
    if (!row) return;
    const adapter = decodeJson(row.payload);
    const target = new URL(adapter.target, url);
    for (const [key, value] of url.searchParams) {
      if (key === "tab" && value !== "plugins") target.searchParams.append(adapter.legacySection, value);
      else if (key !== "tab" && (key !== "app" || value !== adapter.legacyWindow)) target.searchParams.append(key, value);
    }
    let detail = "";
    try { detail = decodeURIComponent(url.pathname.slice("/plugins/".length)); } catch {}
    if (!target.searchParams.has("plugin") && /^(?:@[\w.-]+\/)?[\w.-]+$/.test(detail)) target.searchParams.set("plugin", detail);
    return target.pathname + target.search;
  }

  return { list, install, page, redirect, refresh, catalogError: () => localError || remote.error() };
}
