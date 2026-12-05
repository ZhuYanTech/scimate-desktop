import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { test } from "node:test";
import { packageRegistry } from "./project-app-packages.mjs";
import { projectAppSources } from "./project-app-sources.mjs";

const { zipSync } = createRequire(new URL("../../source/packages/server/package.json", import.meta.url))("fflate");
const { create } = createRequire(new URL("../../source/library/plugin/package.json", import.meta.url))("tar");
const path = "/api/project-app-sources";
const zipPath = "package/scimate-app.zip";
const packageName = "@example/research-fixture";
const appId = "research-fixture";

test("only explicitly reviewed and verified npm releases can change the app registry", async (t) => {
  const work = await mkdtemp(join(tmpdir(), "scimate-test-npm-"));
  t.after(() => rm(work, { recursive: true, force: true }));
  await mkdir(join(work, "package"));
  const builds = new Map();
  async function pack(version, { inner = version, paths = [zipPath] } = {}) {
    const files = {
      "frontend.js": Buffer.from("void 0"),
      "frontend.css": Buffer.from("body{}"),
      "backend.js": Buffer.from("function handle() { return {status:200,data:{}}; }"),
    };
    const integrity = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [
      name, createHash("sha256").update(bytes).digest("hex"),
    ]));
    const zip = zipSync({ ...files, "package.json": Buffer.from(JSON.stringify({
      name: appId, version: inner, scimate: {
        api: 1, title: "Research", titleZh: "科研", provider: "zhuyantech", storage: { file: "research.sqlite", table: "records" }, integrity,
      },
    })) });
    await writeFile(join(work, "package/package.json"), JSON.stringify({ name: packageName, version }));
    await writeFile(join(work, zipPath), zip);
    const name = `${version}.tgz`;
    await create({ cwd: work, gzip: true, file: join(work, name) }, ["package/package.json", ...paths]);
    const bytes = await readFile(join(work, name));
    builds.set(version, { bytes, integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` });
  }
  await pack("1.0.0");
  await pack("1.1.0");
  await pack("1.2.0", { inner: "1.1.0" });
  await pack("1.3.0", { paths: [zipPath, zipPath] });

  let version = "1.0.0";
  let tarballHits = 0;
  let corrupt = false;
  let offRegistry = false;
  let relativeTarball = false;
  let beforeTar;
  const server = createServer(async (req, res) => {
    const { integrity, bytes } = builds.get(version);
    const requestPath = decodeURIComponent(req.url);
    if (requestPath === "/catalog") {
      res.end(JSON.stringify({ schemaVersion: 1, apps: [{
        id: appId, package: packageName, version, hostApi: 1, integrity, title: "Research", titleZh: "科研", provider: "zhuyantech", publisher: "ZhuYanTech",
      }] }));
    } else if (requestPath === `/registry/${packageName}/${version}`) {
      const tarball = relativeTarball
        ? `/${packageName}/-/research-fixture-${version}.tgz`
        : `${offRegistry ? "https://example.com" : origin}/registry/${version}.tgz`;
      res.end(JSON.stringify({ name: packageName, version, dist: { tarball, integrity } }));
    } else if ([`/registry/${version}.tgz`, `/registry/${packageName}/-/research-fixture-${version}.tgz`].includes(requestPath)) {
      tarballHits++;
      await beforeTar?.();
      res.end(corrupt ? Buffer.concat([bytes, Buffer.from("corrupt")]) : bytes);
    } else res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const priorOrigin = process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN;
  process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN = origin;
  t.after(() => {
    if (priorOrigin === undefined) delete process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN;
    else process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN = priorOrigin;
  });
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const rpc = async (req) => ({ status: 200, data: { user: { isAdmin: req.admin } } });
  const packages = packageRegistry(db, rpc);
  const sources = projectAppSources(db, rpc, packages, () => false);
  const send = (method, suffix, data, admin = true, locale) => sources.handle(Object.assign(
    Readable.from([JSON.stringify(data ?? {})]), { method, admin, headers: { "content-type": "application/json" } },
  ), path + suffix, locale);
  const configuration = { catalog: `${origin}/catalog`, registry: `${origin}/registry` };
  const configure = (revision, config = configuration) => send("PUT", "", { revision, ...config });
  const summary = () => send("GET", "");
  const refresh = async (next) => {
    version = next;
    const { revision } = (await summary()).data;
    assert.equal((await send("POST", "/refresh", { revision })).status, 200);
  };
  const candidate = () => sources.available(packages.list())[0];
  const approve = (admin = true) => send("POST", "/approve", candidate(), admin);
  const current = () => packages.list()[0]?.version;

  assert.equal((await send("PUT", "", { revision: 0, ...configuration }, false)).status, 403);
  assert.equal((await configure(0, { ...configuration, catalog: "http://127.0.0.1:9/catalog" })).status, 400);
  assert.equal((await configure(0)).data.compatible, 1);
  assert.equal((await send("GET", "", null, true, "zh-CN")).data.registry, `${origin}/registry/`);
  assert.equal((await approve(false)).status, 403);
  assert.equal(current(), undefined);
  assert.equal(tarballHits, 0);
  assert.equal(candidate().provider, undefined);
  assert.equal(candidate().publisher, undefined);
  assert.equal((await approve()).status, 201);
  assert.equal(current(), "1.0.0");
  assert.equal(packages.list()[0].provider, undefined);
  assert.equal(packages.list()[0].publisher, undefined);

  await refresh("1.1.0");
  corrupt = true;
  assert.match((await approve()).data.error.message, /integrity check failed/);
  corrupt = false;
  offRegistry = true;
  const beforeOffRegistry = tarballHits;
  assert.match((await approve()).data.error.message, /configured registry/);
  assert.equal(tarballHits, beforeOffRegistry);
  offRegistry = false;
  beforeTar = async () => {
    const { revision } = (await summary()).data;
    assert.equal((await configure(revision, { catalog: "", registry: "" })).status, 200);
  };
  assert.equal((await approve()).data.error.code, "app_source_changed");
  beforeTar = undefined;
  assert.equal(current(), "1.0.0");
  const cleared = (await summary()).data;
  projectAppSources(db, rpc, packages, () => false);
  assert.deepEqual((await summary()).data, cleared);
  assert.equal(cleared.catalog, "");
  assert.equal((await configure((await summary()).data.revision)).status, 200);
  relativeTarball = true;
  assert.equal((await approve()).status, 201);
  relativeTarball = false;
  assert.equal(current(), "1.1.0");

  await refresh("1.2.0");
  assert.match((await approve()).data.error.message, /ZIP release does not match/);
  await refresh("1.3.0");
  assert.match((await approve()).data.error.message, /Duplicate entry/);
  assert.equal(current(), "1.1.0");

  const auto = await configure((await summary()).data.revision, { ...configuration, registry: "" });
  assert.equal(auto.data.automaticRegistry, true);
  assert.equal(auto.data.registry, "https://registry.npmjs.org/");
  const chinese = await send("GET", "", null, true, "zh-Hant-TW");
  assert.equal(chinese.data.registry, "https://repo.huaweicloud.com/repository/npm/");
  assert.equal(chinese.data.revision, auto.data.revision);
  assert.equal((await send("POST", "/approve", candidate(), true, "zh-CN")).data.error.code, "app_source_changed");
});
