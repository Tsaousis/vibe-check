import { describe, expect, it } from "vitest";
import { extractRules } from "./markdown";

describe("extractRules", () => {
  it("keeps Rules sourced from Figma, Notion and Canva", () => {
    const rules = extractRules(
      [
        "- Primary ink is #111111 [src: figma:file/Primary-Ink]",
        "- Captions stay lowercase [src: notion:page-123]",
        "- Covers use the spring template [src: canva:DAF123]",
      ].join("\n"),
    );
    expect(rules.map((r) => r.sources[0].kind)).toEqual(["figma", "notion", "canva"]);
    expect(rules[0].text).toBe("Primary ink is #111111");
  });

  it("parses CRLF line endings", () => {
    const rules = extractRules("# Voice\r\n\r\n- Be brief [src: web:arbio.com]\r\n- No hype [src: human:Head of Brand]\r\n");
    expect(rules.map((r) => [r.text, r.line])).toEqual([
      ["Be brief", 3],
      ["No hype", 4],
    ]);
  });
});
