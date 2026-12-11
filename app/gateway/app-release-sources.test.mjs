import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { huaweiRegistry, npmRegistry, reviewedNpmTarball } from "./app-release-sources.mjs";
import { SourceHttpError } from "./project-app-source-fetch.mjs";

const archive = Buffer.from("reviewed tarball");
const name = "@example/sample";
const version = "0.1.1";
const integrity = `sha512-${createHash("sha512").update(archive).digest("base64")}`;
const entry = { package: name, version, integrity };
const indexPath = "@example%2fsample";
const exactPath = `${indexPath}/${version}`;
const tarballPath = `${name}/-/sample-${version}.tgz`;
const metadata = { name, version, dist: { integrity, tarball: huaweiRegistry + tarballPath } };
const index = { name, "dist-tags": { latest: "9.0.0" }, versions: { [version]: metadata } };
const missing = new SourceHttpError(404);
const json = value => Buffer.from(JSON.stringify(value));

// Each step expects exactly one request; even an ultimately failing retry must be visible.
async function check(steps, { registry = huaweiRegistry, error } = {}) {
  const requests = [];
  const read = async (url, limit, accept) => {
    const step = steps[requests.length];
    requests.push(url.href);
    assert.ok(step, `Unexpected request: ${url.href}`);
    assert.equal(url.href, registry + step[0]);
    const isTarball = step[0] === tarballPath;
    assert.equal(limit, isTarball ? archive.length : 256 * 1024);
    assert.equal(accept, isTarball ? "application/octet-stream" : "application/json");
    if (step[1] instanceof Error) throw step[1];
    return step[1];
  };
  const result = reviewedNpmTarball(registry, entry, archive.length, read);
  if (error instanceof Error) await assert.rejects(result, actual => actual === error);
  else if (error) await assert.rejects(result, error);
  else assert.deepEqual(await result, archive);
  assert.equal(requests.length, steps.length);
}

test("prefer exact release metadata and use Huawei's exact version from its bounded index on HTTP 404", async () => {
  await check([[exactPath, json(metadata)], [tarballPath, archive]]);
  await check([[exactPath, missing], [indexPath, json(index)], [tarballPath, archive]]);
});
test("only a structured HTTP 404 from the exact Huawei registry triggers fallback", async () => {
  for (const registry of [npmRegistry, `${huaweiRegistry}private/`, "https://example.com/repository/npm/"])
    await check([[exactPath, missing]], { registry, error: missing });
  for (const error of [new SourceHttpError(401), new SourceHttpError(403), new SourceHttpError(302),
    new SourceHttpError(503), Error("Application source returned HTTP 404."),
    Error("DNS lookup failed"), Error("TLS certificate verification failed"), Error("response exceeds size limit")])
    await check([[exactPath, error]], { error });
  await check([[exactPath, Buffer.from("invalid JSON")]], { error: /JSON/ });
  await check([[exactPath, missing], [indexPath, missing]], { error: missing });
});

test("a fallback index must identify the reviewed package and contain its exact version", async () => {
  for (const invalid of [{ ...index, name: "other" }, { ...index, versions: { "9.0.0": metadata } }])
    await check([[exactPath, missing], [indexPath, json(invalid)]], { error: /does not contain/ });
  for (const invalid of [{ ...metadata, name: "other" }, { ...metadata, version: "9.0.0" },
    { ...metadata, dist: { ...metadata.dist, integrity: "different" } }]) {
    const wrongRelease = { ...index, versions: { [version]: invalid } };
    await check([[exactPath, missing], [indexPath, json(wrongRelease)]], { error: /does not match/ });
  }
});

test("fallback tarballs retain registry, path and byte-integrity checks", async () => {
  for (const tarball of [npmRegistry + tarballPath, "https://repo.huaweicloud.com/other/sample.tgz"]) {
    const wrongTarball = { ...metadata, dist: { integrity, tarball } };
    const wrongIndex = { ...index, versions: { [version]: wrongTarball } };
    await check([[exactPath, missing], [indexPath, json(wrongIndex)]], { error: /configured registry/ });
  }
  await check([[exactPath, missing], [indexPath, json(index)], [tarballPath, Buffer.from("tampered")]],
    { error: /integrity check failed/ });
  await check([[exactPath, json(metadata)], [tarballPath, missing]], { error: missing });
});
