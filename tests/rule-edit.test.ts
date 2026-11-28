import { describe, expect, it } from "vitest";
import { replaceRuleText } from "@/lib/rule-edit";

const FILE = [
  "---",
  "how_to_use: Prices like $100 stay literal.",
  "updated: 2026-11-28",
  "---",
  "",
  "# Prices like $100",
  "",
  "## Rules",
  "",
  "- Show Prices like $100 as written. [src: human:anna]",
  "- Never round prices. [src: human:anna]",
  "",
].join("\n");

describe("replaceRuleText", () => {
  it("replaces literally, so $ sequences in the new text are kept", () => {
    const out = replaceRuleText(FILE, "Never round prices.", "Write $& and $1 and $$ as is.");
    expect(out).toContain("- Write $& and $1 and $$ as is. [src: human:anna]");
    expect(out).not.toContain("Never round prices.");
  });

  it("only touches Rule bullets, never the frontmatter or headings", () => {
    const out = replaceRuleText(FILE, "Prices like $100", "Prices like €90");
    expect(out).toContain("how_to_use: Prices like $100 stay literal.");
    expect(out).toContain("# Prices like $100");
    expect(out).toContain("- Show Prices like €90 as written. [src: human:anna]");
  });

  it("prefers the bullet that starts with the Rule and leaves the File alone when no bullet matches", () => {
    const file = "## Rules\n\n- Always be calm. Never shout.\n- Never shout.\n";
    expect(replaceRuleText(file, "Never shout.", "Speak softly.")).toBe("## Rules\n\n- Always be calm. Never shout.\n- Speak softly.\n");
    expect(replaceRuleText(file, "Not in the File", "x")).toBe(file);
  });
});
