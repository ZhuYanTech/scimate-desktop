import { createHash, timingSafeEqual } from "node:crypto";
import { fetchSource, sourceUrl } from "./project-app-source-fetch.mjs";

export const appReleaseCatalog = "https://zhuyantech.github.io/scimate-apps/catalog/v1/catalog.json";
export const npmRegistry = "https://registry.npmjs.org/";
export const officialSystemAppsEnabled = () => process.env.SCIMATE_ENABLE_OFFICIAL_SYSTEM_APPS === "1";
const maxMetadata = 256 * 1024;
export const decodeJson = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));

export function sha512SRI(value) {
  if (typeof value !== "string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(value)) return;
  const digest = Buffer.from(value.slice(7), "base64");
  if (`sha512-${digest.toString("base64")}` === value) return digest;
}

export async function reviewedNpmTarball(registry, { package: name, version, integrity }, limit) {
  const base = sourceUrl(registry);
  const metadataUrl = new URL(`${name.replace("/", "%2f")}/${version}`, base);
  const metadata = decodeJson(await fetchSource(metadataUrl, maxMetadata, "application/json"));
  if (metadata?.name !== name || metadata?.version !== version || metadata.dist?.integrity !== integrity)
    throw Error("Registry release metadata does not match the reviewed catalog entry.");
  const relative = `${name}/-/${name.split("/").at(-1)}-${version}.tgz`;
  const located = metadata.dist.tarball;
  const url = sourceUrl(located === `/${relative}` ? new URL(relative, base).href : located);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) ||
      !/^\/[a-zA-Z0-9@._~/-]+\.tgz$/.test(url.pathname) || url.pathname.includes("//"))
    throw Error("The registry tarball must be a .tgz at the configured registry.");
  const tarball = await fetchSource(url, limit, "application/octet-stream");
  if (!timingSafeEqual(sha512SRI(integrity), createHash("sha512").update(tarball).digest()))
    throw Error("Registry tarball integrity check failed.");
  return tarball;
}
