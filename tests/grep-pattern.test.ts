import { describe, expect, it } from "vitest";
import { compileGrepPattern } from "@/brand-store/grep-pattern";

describe("compileGrepPattern", () => {
  it("keeps ordinary regexes", () => {
    expect(compileGrepPattern("#[0-9A-F]{6}", true).test("use #ddf299")).toBe(true);
    expect(compileGrepPattern("never|always").test("always do")).toBe(true);
  });

  it("matches invalid, oversized or backtracking-prone patterns as plain text", () => {
    expect(compileGrepPattern("(a+)+$").source).toBe("\\(a\\+\\)\\+\\$");
    expect(compileGrepPattern("(\\w*)*x").test("a".repeat(5000))).toBe(false);
    expect(compileGrepPattern("(a|aa)+b").test("(a|aa)+b")).toBe(true);
    expect(compileGrepPattern("(.)\\1").test("aa")).toBe(false);
    expect(compileGrepPattern("[unclosed").test("x [unclosed")).toBe(true);
    expect(compileGrepPattern("a".repeat(500)).source).toHaveLength(200);
  });
});
