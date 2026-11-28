import { describe, expect, it } from "vitest";
import { compactDiff, diffLines } from "@/lib/diff";

describe("diffLines", () => {
  it("detects added, removed and unchanged lines", () => {
    const diff = diffLines("a\nb\nc", "a\nb2\nc\nd");
    expect(diff).toEqual([
      { type: "context", text: "a", oldLine: 1, newLine: 1 },
      { type: "remove", text: "b", oldLine: 2 },
      { type: "add", text: "b2", newLine: 2 },
      { type: "context", text: "c", oldLine: 3, newLine: 3 },
      { type: "add", text: "d", newLine: 4 },
    ]);
  });

  it("compacts unchanged context outside radius and inserts gap markers", () => {
    const before = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\n");
    const after = before.replace("line 1\n", "line 1!\n").replace("line 12", "line 12!");
    const compact = compactDiff(diffLines(before, after), 1);
    expect(compact).toContain(null);
    expect(compact.filter((l) => l && l.type === "add")).toHaveLength(2);
    expect(compact.filter((l) => l && l.type === "remove")).toHaveLength(2);
  });

  it("returns empty compact diff for identical texts", () => {
    expect(compactDiff(diffLines("same\nlines", "same\nlines"))).toEqual([]);
  });
});
