import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { snapshotBrand } from "@/lib/snapshot";
import { grepRegExp } from "@/brand-store/clickhouse-store";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());

describe("brand-store", () => {
  it("keeps every Version, reads the latest, lists history", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "---\nconfidence: low\n---\nv1", source: "test", author: "a" });
    await store.writeFile({ brand, path: "voice/tone.md", content: "---\nconfidence: high\n---\nv2", source: "test", author: "b" });

    const latest = await store.readFile(brand, "voice/tone.md");
    expect(latest?.version).toBe(2);
    expect(latest?.content).toContain("v2");
    expect(latest?.frontmatter.confidence).toBe("high");

    const first = await store.readFile(brand, "voice/tone.md", 1);
    expect(first?.content).toContain("v1");

    const history = await store.fileHistory(brand, "voice/tone.md");
    expect(history.map((v) => v.version)).toEqual([2, 1]);
    expect(history.map((v) => v.author)).toEqual(["b", "a"]);
  });

  it("lists current Files and treats a deletion as a Version", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "README.md", content: "hi", source: "test", author: "a" });
    await store.writeFile({ brand, path: "identity/colors.md", content: "#1F3D36", source: "test", author: "a" });
    expect((await store.listFiles(brand)).map((f) => f.path)).toEqual(["README.md", "identity/colors.md"]);
    expect((await store.listFiles(brand, { prefix: "identity" })).map((f) => f.path)).toEqual(["identity/colors.md"]);
    expect(await store.listBrands()).toContain(brand);
    expect(await store.hasBrand(brand)).toBe(true);
    expect(await store.hasBrand(uniqueBrand())).toBe(false);

    await store.deleteFile(brand, "identity/colors.md", { source: "test", author: "a" });
    expect((await store.listFiles(brand)).map((f) => f.path)).toEqual(["README.md"]);
    expect(await store.readFile(brand, "identity/colors.md")).toBeNull();
    expect((await store.fileHistory(brand, "identity/colors.md")).map((v) => v.deleted)).toEqual([true, false]);
  });

  it("greps and searches current Files", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "Plain words.\nNo hype words. [src: human:Head of Brand]", source: "t", author: "a" });
    await store.writeFile({ brand, path: "identity/colors.md", content: "Forest #1F3D36", source: "t", author: "a" });
    expect(await store.grep(brand, "hype")).toEqual([{ path: "voice/tone.md", line: 2, text: "No hype words. [src: human:Head of Brand]" }]);
    expect((await store.grep(brand, "#[0-9A-F]{6}")).map((m) => m.path)).toEqual(["identity/colors.md"]);
    const hits = await store.search(brand, "forest colors");
    expect(hits[0].path).toBe("identity/colors.md");
  });

  it("writes and reads Assets", async () => {
    const brand = uniqueBrand();
    const meta = await store.writeAsset(brand, "assets/logo/x.svg", Buffer.from("<svg/>"), { originalUrl: "https://example.com/x.svg" });
    expect(meta.sha256).toHaveLength(64);
    const asset = await store.readAsset(brand, "assets/logo/x.svg");
    expect(asset?.data.toString()).toBe("<svg/>");
    expect(asset?.meta.originalUrl).toBe("https://example.com/x.svg");
    expect((await store.listAssets(brand)).map((a) => a.path)).toEqual(["assets/logo/x.svg"]);
    expect(await store.readAsset(brand, ".meta/assets/logo/x.svg.json")).toBeNull();
    await expect(store.writeAsset(brand, ".meta/assets/logo/x.svg.json", Buffer.from("{}"))).rejects.toThrow(/Invalid Asset path/);
  });

  it("applies a decision recorded in the same millisecond as its pending event", async () => {
    const brand = uniqueBrand();
    const ts = new Date().toISOString();
    await store.appendProposalEvent({ proposalId: "p1", brand, status: "accepted", payload: { decidedBy: "x" }, ts });
    await store.appendProposalEvent({ proposalId: "p1", brand, status: "pending", payload: { summary: "s", changes: [] }, ts });
    expect((await store.getProposal(brand, "p1"))?.status).toBe("accepted");
  });

  it("matches catastrophic or overlong grep patterns as plain text", () => {
    for (const p of ["(a+)+$", "(a|aa)*b", "(x*)*y", "(a)\\1", "a".repeat(300)]) {
      const re = grepRegExp(p);
      const start = Date.now();
      re.test("a".repeat(40) + "!");
      expect(Date.now() - start).toBeLessThan(50);
      expect(re.source).not.toBe(p);
    }
    expect(grepRegExp("#[0-9A-F]{6}").source).toBe("#[0-9A-F]{6}");
    expect(grepRegExp("(foo|bar) baz").test("bar baz")).toBe(true);
  });
});

describe("snapshotBrand", () => {
  it("refuses a Brand id that would escape the fixtures dir before deleting anything", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vibe-snap-"));
    const outside = path.join(dir, "..", `keep-${path.basename(dir)}`);
    mkdirSync(outside);
    await expect(snapshotBrand(store, `../${path.basename(outside)}`, dir)).rejects.toThrow();
    expect(existsSync(outside)).toBe(true);
    rmSync(outside, { recursive: true });
  });
});
