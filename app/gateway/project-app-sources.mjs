import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import {
  MAX_PLUGIN_ARCHIVE_BYTES,
  readPackageTarball,
} from "../../source/packages/server/dist/package-files.js";
import { failure, readBytes } from "./project-app-runtime.mjs";
import { compareVersions, releaseVersion } from "./project-app-packages.mjs";
import { fetchSource, sourceUrl } from "./project-app-source-fetch.mjs";
import { reservedApp } from "./system-apps.mjs";
import { isAppProvider } from "./app-provider.mjs";
import { appReleaseCatalog, decodeJson as json, npmRegistry, reviewedNpmTarball, sha512SRI } from "./app-release-sources.mjs";

const unpack = promisify(gunzip);
const maxMetadata = 256 * 1024;
const maxArt = 4 * 1024 * 1024;
const maxTar = MAX_PLUGIN_ARCHIVE_BYTES + 2 * maxArt + 512 * 1024;
const legacyCatalog = "https://zhuyantech.github.io/scimate-app-catalog/catalog.json";
const isOfficial = (url) => url === legacyCatalog || url === appReleaseCatalog;
function provenance(catalog, entry) {
  if (catalog === appReleaseCatalog && entry.package === `@zhuyan-tech/scimate-app-${entry.id}`)
    return { provider: entry.provider, publisher: "ZhuYanTech" };
  if (catalog === legacyCatalog && entry.id === "research-workspace" &&
      entry.package === "@zhuyan-tech/scimate-research-workspace")
    return { provider: "zhuyantech", publisher: "ZhuYanTech" };
  return {};
}
const chineseRegistry = "https://repo.huaweicloud.com/repository/npm/";
const effectiveRegistry = (registry, locale) => registry || (/^zh(?:-|$)/i.test(locale) ? chineseRegistry : npmRegistry);
const catalogInterval = 5 * 60_000;
const catalogRetry = 30_000;
const zipName = "scimate-app.zip";
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const appId = /^[a-z][a-z0-9-]{1,63}$/;
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const success = (data) => ({ status: 200, data });
const sourceChanged = () => failure(409, "app_source_changed", "Application source changed. Refresh and review again.");
const trimText = (value, max) => typeof value === "string" && value.trim() && value.length <= max;

function readCatalog(data) {
  if (data?.schemaVersion !== 1 || !Array.isArray(data.apps) || data.apps.length > 100)
    throw Error("Expected a schemaVersion 1 application catalog with at most 100 entries.");
  const ids = new Set();
  return data.apps.map((app) => {
    const { id, package: name, version, hostApi, integrity, title, titleZh, description, descriptionZh, provider } = app ?? {};
    if (
      typeof id !== "string" || !appId.test(id) || reservedApp(id) || ids.has(id) ||
      typeof name !== "string" || name.length > 214 || !packageName.test(name) ||
      !releaseVersion(version) || !Number.isSafeInteger(hostApi) || hostApi < 1 ||
      !sha512SRI(integrity) || !trimText(title, 100) || !trimText(titleZh, 100) ||
      (provider !== undefined && !isAppProvider(provider)) ||
      (description !== undefined && !trimText(description, 400)) ||
      (descriptionZh !== undefined && !trimText(descriptionZh, 400))
    ) throw Error("Invalid or duplicate application catalog entry.");
    ids.add(id);
    return { id, package: name, version, hostApi, integrity, title, titleZh, description, descriptionZh, provider };
  });
}

async function downloadCatalog(directory) {
  return JSON.stringify(readCatalog(json(await fetchSource(directory, maxMetadata, "application/json"))));
}

async function downloadPackage(registry, entry) {
  const tarball = await reviewedNpmTarball(registry, entry, maxTar);
  const archive = await unpack(tarball, { maxOutputLength: maxTar });
  const files = readPackageTarball(archive, { maxFiles: 100, maxUnpackedBytes: maxTar, packagePrefix: "package" });
  const npm = files.get("package.json")?.data;
  if (!npm || npm.byteLength > maxMetadata) throw Error("Missing or oversized npm package manifest.");
  const manifest = json(npm);
  if (manifest?.name !== entry.package || manifest?.version !== entry.version)
    throw Error("Tarball package name or version does not match the directory.");
  const zip = files.get(zipName)?.data;
  if (!zip || [...files.keys()].filter((path) => /\.zip$/i.test(path)).length !== 1)
    throw Error("Expected exactly one application ZIP at package/scimate-app.zip.");
  if (zip.byteLength > MAX_PLUGIN_ARCHIVE_BYTES) throw Error("Application ZIP exceeds its size limit.");
  const art = {};
  for (const kind of ["icon", "preview"]) {
    const file = files.get(`${kind}.png`)?.data;
    if (!file) continue;
    const bytes = Buffer.from(file);
    if (bytes.length > maxArt || !bytes.subarray(0, 8).equals(pngSignature))
      throw Error("Invalid application artwork.");
    art[kind] = bytes;
  }
  return { zip, art };
}

export function projectAppSources(db, rpc, packages, busy) {
  const officialCatalog = appReleaseCatalog;
  db.exec(`CREATE TABLE IF NOT EXISTS project_app_source (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    revision INTEGER NOT NULL, catalog TEXT NOT NULL, registry TEXT NOT NULL, entries TEXT NOT NULL
  );`);
  db.prepare(`INSERT OR IGNORE INTO project_app_source VALUES (1,0,?,'','[]')`).run(officialCatalog);
  // The previous release created an empty revision-zero row before the first save.
  db.prepare(`UPDATE project_app_source SET catalog=?,entries='[]' WHERE singleton=1
    AND revision=0 AND registry='' AND (catalog='' OR catalog=?)`).run(officialCatalog, legacyCatalog);
  const read = db.prepare("SELECT revision,catalog,registry,entries FROM project_app_source WHERE singleton=1");
  const write = db.prepare(`UPDATE project_app_source SET revision=revision+1,catalog=?,registry=?,entries=?
    WHERE singleton=1 AND revision=?`);
  let checkAfter = 0;
  let checking;
  let catalogError;

  async function ensureOfficial() {
    const stored = read.get();
    if (!isOfficial(stored.catalog) || Date.now() < checkAfter) return;
    checking ??= (async () => {
      try {
        const entries = await downloadCatalog(sourceUrl(stored.catalog));
        if (read.get().revision !== stored.revision) return;
        if (entries !== stored.entries) write.run(stored.catalog, stored.registry, entries, stored.revision);
        checkAfter = Date.now() + catalogInterval;
        catalogError = undefined;
      } catch (err) {
        if (read.get().revision !== stored.revision) return;
        checkAfter = Date.now() + catalogRetry;
        catalogError = String(err.message).slice(0, 240);
      } finally {
        checking = undefined;
      }
    })();
    await checking;
  }

  function available(installed, locale) {
    const { revision, entries, registry, catalog } = read.get();
    return JSON.parse(entries).flatMap(({ integrity: _integrity, hostApi, provider, ...entry }) => {
      if (packages.migration.archived(entry.id)) return [];
      const current = installed.find((app) => app.id === entry.id)?.version ?? null;
      const migrationFrom = packages.migration.candidate(entry.id, entry.version);
      return hostApi === 1 && (current === null || compareVersions(entry.version, current) > 0)
        ? [{ ...entry, ...provenance(catalog, { ...entry, provider }), current, revision,
            registry: effectiveRegistry(registry, locale), ...(migrationFrom ? { migrationFrom } : {}) }]
        : [];
    });
  }

  function settings(locale) {
    const { entries, catalog, registry, revision } = read.get();
    const apps = JSON.parse(entries);
    return {
      revision, catalog, defaultCatalog: officialCatalog,
      registry: catalog ? effectiveRegistry(registry, locale) : "",
      automaticRegistry: !!catalog && !registry,
      count: apps.length, compatible: apps.filter((app) => app.hostApi === 1).length,
      ...(isOfficial(catalog) && catalogError ? { catalogError } : {}),
    };
  }

  async function handle(req, path, locale) {
    const who = await rpc(req, "/api/me");
    if (who.status !== 200) return who;
    if (!who.data.user.isAdmin) return failure(403, "admin_required", "Administrator required.");
    if (path === "/api/project-app-sources" && req.method === "GET") {
      await ensureOfficial();
      return success(settings(locale));
    }
    const approve = path === "/api/project-app-sources/approve" && req.method === "POST";
    const refresh = path === "/api/project-app-sources/refresh" && req.method === "POST";
    const configure = path === "/api/project-app-sources" && req.method === "PUT";
    if (!approve && !refresh && !configure)
      return failure(405, "method_not_allowed", "Method not allowed.");
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? ""))
      return failure(415, "invalid_content_type", "Expected JSON.");

    try {
      const body = json(await readBytes(req, 8192));
      const stored = read.get();
      if (body?.revision !== stored.revision) return sourceChanged();
      if (approve) {
        const entry = JSON.parse(stored.entries).find((item) => item.id === body.id);
        if (!entry || entry.hostApi !== 1 || entry.version !== body.version ||
            (body.current !== null && !releaseVersion(body.current))) return sourceChanged();
        const current = packages.list().find((app) => app.id === entry.id)?.version ?? null;
        if (current !== body.current || (current !== null && compareVersions(entry.version, current) <= 0))
          return sourceChanged();
        const migrationFrom = packages.migration.candidate(entry.id, entry.version);
        if (migrationFrom ? body.migrationFrom?.id !== migrationFrom.id || body.migrationFrom?.version !== migrationFrom.version : body.migrationFrom != null)
          return sourceChanged();
        const registry = effectiveRegistry(stored.registry, locale);
        if ((!stored.registry || body.registry !== undefined) && body.registry !== registry) return sourceChanged();
        const { zip, art } = await downloadPackage(registry, entry);
        // Fetch and validation may yield while another administrator changes the source or release.
        // The ZIP installer checks both versions again immediately before committing.
        return await packages.apply(zip, {
          busy,
          replace: current,
          reviewed: { entry, art, current, migrationFrom, provenance: provenance(stored.catalog, entry),
            stillCurrent: () => read.get().revision === stored.revision },
        });
      }

      const catalog = configure ? body.catalog : stored.catalog;
      const registry = configure ? body.registry : stored.registry;
      if (catalog === "" && registry === "" && configure) {
        if (!write.run("", "", "[]", stored.revision).changes) return sourceChanged();
      } else {
        const directory = sourceUrl(catalog);
        const base = registry === "" ? null : sourceUrl(registry);
        if (base && !base.pathname.endsWith("/")) base.pathname += "/";
        const entries = await downloadCatalog(directory);
        if (!write.run(directory.href, base?.href ?? "", entries, stored.revision).changes)
          return sourceChanged();
        if (isOfficial(directory.href)) {
          checkAfter = Date.now() + catalogInterval;
          catalogError = undefined;
        }
      }
      return success(settings(locale));
    } catch (err) {
      return failure(
        err.status === 413 ? 413 : 400,
        approve ? "invalid_source_package" : "invalid_app_source",
        String(err.message).slice(0, 240),
      );
    }
  }
  return { available, ensureOfficial, handle,
    unavailable: () => Boolean(catalogError && isOfficial(read.get().catalog)) };
}
