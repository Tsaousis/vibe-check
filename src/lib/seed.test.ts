import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BrandStore } from "@/brand-store";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { seedFixtureBrand } from "./seed";

describe("seed path containment", () => {
  it("rejects path traversal brand IDs in seedFixtureBrand", async () => {
    const fakeStore = {} as BrandStore;
    for (const badBrand of ["../etc", "..\\etc", "arbio/../../secret", ".", "", "Brand_Upper"]) {
      await expect(seedFixtureBrand(fakeStore, badBrand)).rejects.toThrow(/invalid brand id/i);
    }
  });

  it("loads markdown files in seedFromDir", async () => {
    const dir = mkdtempSync(join(tmpdir(), "seed-from-dir-test-"));
    try {
      writeFileSync(join(dir, "tone.md"), "# Tone\nClear and direct.\n");
      const store = new InMemoryBrandStore();
      await seedFromDir(store, "arbio", dir);
      const file = await store.readFile("arbio", "tone.md");
      expect(file?.content).toContain("Clear and direct.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
