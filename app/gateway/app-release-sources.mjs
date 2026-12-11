import { createHash, timingSafeEqual } from "node:crypto";
import { fetchSource, SourceHttpError, sourceUrl } from "./project-app-source-fetch.mjs";

export const appReleaseCatalog = "https://zhuyantech.github.io/scimate-apps/catalog/v1/catalog.json";
export const npmRegistry = "https://registry.npmjs.org/";
export const huaweiRegistry = "https://repo.huaweicloud.com/repository/npm/";
export const officialSystemAppsEnabled = () => process.env.SCIMATE_ENABLE_OFFICIAL_SYSTEM_APPS === "1";
const maxMetadata = 256 * 1024;
export const decodeJson = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));

export function sha512SRI(value) {
  if (typeof value !== "string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(value)) return;
  const digest = Buffer.from(value.slice(7), "base64");
  if (`sha512-${digest.toString("base64")}` === value) return digest;
}

async function releaseMetadata(base, name, version, read) {
  const packageUrl = new URL(name.replace("/", "%2f"), base);
  let bytes;
  try {
    bytes = await read(new URL(`${packageUrl.href}/${version}`), maxMetadata, "application/json");
  } catch (error) {
    if (base.href !== huaweiRegistry || !(error instanceof SourceHttpError) || error.statusCode !== 404)
      throw error;
    // Huawei can serve the version in the package index before its version endpoint is available.
    const index = decodeJson(await read(packageUrl, maxMetadata, "application/json"));
    if (index?.name !== name || !index.versions || !Object.hasOwn(index.versions, version))
      throw Error("The registry package index does not contain the reviewed release.");
    return index.versions[version];
  }
  return decodeJson(bytes);
}

export async function reviewedNpmTarball(registry, { package: name, version, integrity }, limit, read = fetchSource) {
  const base = sourceUrl(registry);
  const metadata = await releaseMetadata(base, name, version, read);
  if (metadata?.name !== name || metadata?.version !== version || metadata.dist?.integrity !== integrity)
    throw Error("Registry release metadata does not match the reviewed catalog entry.");
  const relative = `${name}/-/${name.split("/").at(-1)}-${version}.tgz`;
  const located = metadata.dist.tarball;
  const url = sourceUrl(located === `/${relative}` ? new URL(relative, base).href : located);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
      !/^\/[a-zA-Z0-9@._~/-]+\.tgz$/.test(url.pathname) || url.pathname.includes("//"))
    throw Error("The registry tarball must be a .tgz at the configured registry.");
  const tarball = await read(url, limit, "application/octet-stream");
  if (!timingSafeEqual(sha512SRI(integrity), createHash("sha512").update(tarball).digest()))
    throw Error("Registry tarball integrity check failed.");
  return tarball;
}
