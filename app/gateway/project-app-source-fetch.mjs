import { Resolver } from "node:dns/promises";
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { BlockList, isIP } from "node:net";
import { readBytes } from "./project-app-runtime.mjs";

const restricted = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
]) restricted.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
]) restricted.addSubnet(network, prefix, "ipv6");
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");

function fixtureOrigin(url) {
  return (
    url.protocol === "http:" && url.hostname === "127.0.0.1" && !!url.port &&
    url.origin === process.env.SCIMATE_APP_SOURCE_FIXTURE_ORIGIN
  );
}

export function sourceUrl(value) {
  const url = typeof value === "string" && value.length <= 2048 && URL.parse(value);
  if (!url || url.username || url.password || url.search || url.hash)
    throw Error("Expected a source URL without credentials, a query or a fragment.");
  if (!fixtureOrigin(url) && (
    url.protocol !== "https:" || !url.hostname.includes(".") ||
    isIP(url.hostname) || url.hostname.startsWith("[") ||
    url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")
  )) throw Error("Application sources require a public HTTPS hostname.");
  return url;
}

async function sourceAddress(hostname) {
  const resolver = new Resolver({ timeout: 2000, tries: 2 });
  const servers = process.env.SCIMATE_APP_SOURCE_DNS_SERVERS
    ?.split(",").map((server) => server.trim()).filter(Boolean);
  if (servers?.length) resolver.setServers(servers);
  const results = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
  const addresses = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const address = addresses.find((value) => isIP(value) === 4
    ? !restricted.check(value, "ipv4")
    : globalUnicast.check(value, "ipv6") && !restricted.check(value, "ipv6"));
  if (!address) throw Error("The source hostname does not resolve to a public address.");
  return address;
}

export class SourceHttpError extends Error {
  constructor(statusCode) {
    super(`Application source returned HTTP ${statusCode}.`);
    this.statusCode = statusCode;
  }
}

export async function fetchSource(url, limit, accept) {
  const local = fixtureOrigin(url);
  const address = local ? url.hostname : await sourceAddress(url.hostname);
  const get = local ? httpGet : httpsGet;
  const response = await new Promise((resolve, reject) => {
    // Pin the validated DNS result to the socket and keep the original TLS hostname.
    get(url, {
      agent: false,
      family: isIP(address),
      lookup: (_hostname, _options, callback) => callback(null, address, isIP(address)),
      headers: { accept, "accept-encoding": "identity" },
      signal: AbortSignal.timeout(12_000),
    }, resolve).once("error", reject);
  });
  try {
    if (response.statusCode !== 200) throw new SourceHttpError(response.statusCode);
    if (Number(response.headers["content-length"]) > limit)
      throw Error("The source response exceeds its size limit.");
    return await readBytes(response, limit);
  } finally {
    response.destroy();
  }
}
