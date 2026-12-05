import { S } from "./strings";

export interface DistributionSource {
  provider?: "penguin" | "zhuyantech" | undefined;
  publisher?: string | undefined;
  author?: string;
  license?: string;
  upstreamAuthors?: string[];
}

/** Only structured provenance from the host, or the identity of a verified shipped entry. */
export function distributionProvider(value: unknown): DistributionSource["provider"] {
  if (typeof value !== "object" || value === null || !("provider" in value)) return;
  return value.provider === "penguin" || value.provider === "zhuyantech" ? value.provider : undefined;
}

export function distributionLabel(provider: DistributionSource["provider"]): string {
  return provider ? S.extensionCenter[provider] : S.extensionCenter.unknownProvider;
}

export function distributionPublisher(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !("publisher" in value)) return;
  return value.publisher === "ZhuYanTech" ? value.publisher : undefined;
}

export function upstreamAuthorsOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !("upstreamAuthors" in value) ||
    !Array.isArray(value.upstreamAuthors)) return;
  return value.upstreamAuthors.filter((author) => typeof author === "string" && author.trim()).join(", ") || undefined;
}
