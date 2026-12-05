/**
 * slash-token.ts unit tests: positional slash matching (any caret position, whitespace
 * boundary, no URL/path false positives) and token removal on command run.
 */
import { describe, expect, it } from "vitest";
import {
  matchSlash,
  removeSlashToken,
} from "@prismshadow/penguin-library-session/web/chat/slash-token";
import { matchAppShortcut } from "@prismshadow/penguin-library-session/web/chat/app-shortcut";

describe("matchAppShortcut", () => {
  it("finds a single hash at the caret and removes only its token", () => {
    expect(matchAppShortcut("#", 1)).toEqual({ start: 0, end: 1, query: "" });
    const text = "查一下 #科研应用 的任务";
    const selected = matchAppShortcut(text, 7)!;
    expect(selected.query).toBe("科研");
    expect(removeSlashToken(text, selected)).toBe("查一下 的任务");
  });

  it("leaves ordinary hashes, Markdown headings and code alone", () => {
    expect(matchAppShortcut("C#", 2)).toBeNull();
    expect(matchAppShortcut("\\#科研", 4)).toBeNull();
    expect(matchAppShortcut("# 研究", 1)).toBeNull();
    expect(matchAppShortcut("##研究", 4)).toBeNull();
    expect(matchAppShortcut("    #科研", 7)).toBeNull();
    expect(matchAppShortcut("`sample #科研", 11)).toBeNull();
    expect(matchAppShortcut("~~~\nsample #科研", 14)).toBeNull();
    expect(matchAppShortcut("https://example.test/#科研", 24)).toBeNull();
  });
});

describe("matchSlash", () => {
  it("matches at the start of the text", () => {
    expect(matchSlash("/comp", 5)).toEqual({ start: 0, end: 5, query: "comp" });
  });

  it("matches mid-text after whitespace, with the token extending past the caret", () => {
    // caret in the middle of "/compact" (after "/com")
    expect(matchSlash("please /compact now", 11)).toEqual({ start: 7, end: 15, query: "com" });
  });

  it("does not treat paths or URLs as commands (no whitespace before the slash)", () => {
    expect(matchSlash("see a/b", 7)).toBeNull();
    expect(matchSlash("https://x", 9)).toBeNull();
  });

  it("stops matching once non-command characters follow the slash", () => {
    expect(matchSlash("/comp act", 9)).toBeNull(); // caret after the space: query has a space
    expect(matchSlash("/comp act", 5)).toEqual({ start: 0, end: 5, query: "comp" });
  });
});

describe("removeSlashToken", () => {
  it("removes just the token and keeps the rest of the text", () => {
    const m = matchSlash("please /compact now", 11)!;
    expect(removeSlashToken("please /compact now", m)).toBe("please now");
  });

  it("clears a token-only input to empty", () => {
    const m = matchSlash("/compact", 8)!;
    expect(removeSlashToken("/compact", m)).toBe("");
    // Whitespace-only leftovers count as empty too.
    expect(removeSlashToken("  /compact", matchSlash("  /compact", 10)!)).toBe("");
  });

  it("keeps multi-space runs elsewhere in the body verbatim", () => {
    const text = "a  b /compact";
    expect(removeSlashToken(text, matchSlash(text, text.length)!)).toBe("a  b ");
  });

  it("keeps indentation of a multi-line body verbatim", () => {
    const text = "steps:\n  - one\n    - nested\n/compact";
    expect(removeSlashToken(text, matchSlash(text, text.length)!)).toBe(
      "steps:\n  - one\n    - nested\n",
    );
  });
});
