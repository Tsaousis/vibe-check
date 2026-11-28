import { afterEach, describe, expect, it, vi } from "vitest";
import { assertPublicUrl, liveGet } from "@/connectors/http";

afterEach(() => vi.unstubAllGlobals());

describe("connector HTTP", () => {
  it("blocks non-http(s) URLs and private, loopback and metadata addresses", async () => {
    for (const url of ["file:///etc/passwd", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/", "http://[::1]/", "http://[::ffff:192.168.1.1]/", "http://localhost/"]) {
      await expect(assertPublicUrl(url), url).rejects.toThrow(/Blocked/);
    }
    await expect(assertPublicUrl("https://93.184.215.14/logo.svg")).resolves.toBeInstanceOf(URL);
  });

  it("re-checks every redirect hop", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(liveGet("https://93.184.215.14/logo.svg")).rejects.toThrow(/Blocked/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("caps chunked responses without content-length at maxBytes", async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(1024));
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(stream, { status: 200, headers: { "content-type": "image/png" } })));
    const res = await liveGet("https://93.184.215.14/huge.png", { maxBytes: 4096 });
    expect(res.status).toBe(413);
    expect(res.body.byteLength).toBe(0);
  });
});
