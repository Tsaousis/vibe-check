import { describe, expect, it } from "vitest";
import { formatSourceTag, parseFrontmatter, parseRules, verdictFor } from "@/domain";

describe("domain", () => {
  it("parses Rules with source tags", () => {
    const rules = parseRules("# Tone\n- No hype words. [src: human:Head of Brand]\nplain line\n- Linen only [src: web:https://arbio.com] [src: css:x.css]", "voice/tone.md");
    expect(rules).toEqual([
      { text: "No hype words.", sources: [{ kind: "human", detail: "Head of Brand" }], path: "voice/tone.md", line: 2 },
      { text: "Linen only", sources: [{ kind: "web", detail: "https://arbio.com" }, { kind: "css", detail: "x.css" }], path: "voice/tone.md", line: 4 },
    ]);
    expect(formatSourceTag({ kind: "slack", detail: "#brand" })).toBe("[src: slack:#brand]");
  });

  it("parses frontmatter", () => {
    expect(parseFrontmatter("---\nhow_to_use: Read me\nconfidence: high\n---\nbody").frontmatter).toEqual({ how_to_use: "Read me", confidence: "high" });
  });

  it("maps scores to Verdicts", () => {
    const hard = [{ rule: "r", path: "p", source: "s", severity: "hard" as const, fix: "f" }];
    expect(verdictFor(95, hard)).toBe("fail");
    expect(verdictFor(80, [])).toBe("pass");
    expect(verdictFor(60, [])).toBe("needs_human");
    expect(verdictFor(59, [])).toBe("fail");
  });
});
