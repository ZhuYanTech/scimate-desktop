import type { SlashMatch } from "./slash-token";

/** A single # at a word boundary. Markdown headings, escapes, and code stay literal. */
export function matchAppShortcut(text: string, caret: number): SlashMatch | null {
  const before = text.slice(0, caret);
  const match = /(?:^|\s)#([\p{L}\p{N}_-]*)$/u.exec(before);
  if (!match) return null;
  const query = match[1]!;
  const start = caret - query.length - 1;
  const after = text.slice(caret);
  if (!query && /^[# \t]/.test(after)) return null;
  const preceding = text.slice(0, start);
  let fence: string | undefined;
  for (const line of preceding.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!marker) continue;
    if (!fence) fence = marker;
    else if (marker.startsWith(fence) && line.trim() === marker) fence = undefined;
  }
  const line = preceding.slice(preceding.lastIndexOf("\n") + 1);
  const codeSpans = line.match(/(?<!\\)`+/g) ?? [];
  let span = 0;
  for (const marker of codeSpans) {
    if (!span) span = marker.length;
    else if (span === marker.length) span = 0;
  }
  if (fence || span || /^ {4}|^\t/.test(line)) return null;
  return { start, end: caret + (/^[\p{L}\p{N}_-]*/u.exec(after)?.[0].length ?? 0), query };
}
