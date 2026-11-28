import { afterAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/brands/[brand]/assets/[...path]/route";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
(globalThis as unknown as { __vibeBrandStore?: unknown }).__vibeBrandStore = store;
afterAll(() => store.close());

const CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const get = (brand: string, ...path: string[]) =>
  GET(new Request("http://localhost/"), { params: Promise.resolve({ brand, path }) });

describe("Asset route", () => {
  it("serves allowlisted types with nosniff and the sandbox CSP", async () => {
    const brand = uniqueBrand("asset");
    await store.writeAsset(brand, "assets/logo/mark.svg", new TextEncoder().encode("<svg/>"), { contentType: "image/svg+xml" });
    await store.writeAsset(brand, "assets/photo.png", new Uint8Array([1, 2, 3]));
    for (const [path, type] of [[["logo", "mark.svg"], "image/svg+xml"], [["photo.png"], "image/png"]] as const) {
      const res = await get(brand, ...path);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(type);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toBe(CSP);
    }
  });

  it("never serves a recorded HTML/XHTML content type inline", async () => {
    const brand = uniqueBrand("asset");
    await store.writeAsset(brand, "assets/evil.svg", new TextEncoder().encode("<html><script>alert(1)</script></html>"), { contentType: "text/html" });
    await store.writeAsset(brand, "assets/page.html", new TextEncoder().encode("<html/>"), { contentType: "application/xhtml+xml" });
    for (const path of ["evil.svg", "page.html"]) {
      const res = await get(brand, path);
      expect(res.headers.get("content-type")).toBe("application/octet-stream");
      expect(res.headers.get("content-security-policy")).toBe(CSP);
    }
  });

  it("returns 404 for missing Assets", async () => {
    expect((await get(uniqueBrand("asset"), "nope.png")).status).toBe(404);
  });
});
