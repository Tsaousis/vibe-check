import { describe, expect, it } from "vitest";
import { DriveAssets } from "@/brand-store/drive-assets";

/** In-memory stand-in for the Drive token, upload, list and download endpoints. */
function fakeDrive() {
  const files: { id: string; name: string; description: string; appProperties: Record<string, string>; data: Buffer }[] = [];
  const fetchFn = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "t", expires_in: 3600 });
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer t");
    if (url.pathname.startsWith("/upload/")) {
      const raw = Buffer.from(init.body as Buffer).toString("latin1");
      const boundary = new Headers(init.headers).get("content-type")!.split("boundary=")[1];
      const [metaPart, dataPart] = raw.split(`--${boundary}`).slice(1, 3);
      const meta = JSON.parse(metaPart.split("\r\n\r\n")[1].trim());
      const data = Buffer.from(dataPart.split("\r\n\r\n").slice(1).join("\r\n\r\n").replace(/\r\n$/, ""), "latin1");
      files.unshift({ id: String(files.length + 1), ...meta, data });
      return Response.json({ id: files[0].id });
    }
    const id = url.pathname.split("/files/")[1];
    if (id) return new Response(new Uint8Array(files.find((f) => f.id === id)!.data));
    const q = url.searchParams.get("q")!;
    expect(q).toContain("'folder1' in parents");
    const [, key, value] = q.match(/key='(\w+)' and value='([\w-]+)'/)!;
    return Response.json({ files: files.filter((f) => f.appProperties[key] === value) });
  }) as typeof fetch;
  return { files, fetchFn };
}

describe("DriveAssets", () => {
  const cfg = { clientId: "c", clientSecret: "s", refreshToken: "r", folderId: "folder1" };

  it("writes append-only Drive files and reads the newest Version of a path", async () => {
    const drive = fakeDrive();
    const assets = new DriveAssets(cfg, drive.fetchFn);
    await assets.write("arbio", "logo/arbio.svg", Buffer.from("<svg>v1</svg>"), { contentType: "image/svg+xml" });
    const meta = await assets.write("arbio", "logo/arbio.svg", Buffer.from("<svg>v2</svg>"), { contentType: "image/svg+xml" });
    await assets.write("arbio", "fonts/a.woff2", Buffer.from([0, 1, 2, 255]));

    expect(drive.files).toHaveLength(3);
    expect(drive.files.map((f) => f.name)).toContain("arbio/logo/arbio.svg");
    const read = await assets.read("arbio", "logo/arbio.svg");
    expect(read?.data.toString()).toBe("<svg>v2</svg>");
    expect(read?.meta).toMatchObject({ path: "logo/arbio.svg", sha256: meta.sha256, contentType: "image/svg+xml" });
    expect([...(await assets.read("arbio", "fonts/a.woff2"))!.data]).toEqual([0, 1, 2, 255]);
    expect((await assets.list("arbio")).map((m) => m.path)).toEqual(["fonts/a.woff2", "logo/arbio.svg"]);
    expect(await assets.read("arbio", "missing.png")).toBeNull();
    expect(await assets.list("telli")).toEqual([]);
  });

  it("rejects the internal .meta path", async () => {
    const assets = new DriveAssets(cfg, fakeDrive().fetchFn);
    await expect(assets.write("arbio", ".meta/x.json", Buffer.from("x"))).rejects.toThrow(/Invalid Asset path/);
  });
});
