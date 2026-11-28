import { describe, expect, it } from "vitest";
import { fetchPublicSocials, socialPlatform, type Fetcher } from "@/intel/connectors";
import type { OnboardEvent } from "@/intel/types";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const tiktokHtml = `<html><head>
<meta property="og:title" content="Acme (@acme) | TikTok">
<meta property="og:description" content="Acme makes calm tools. 12k followers.">
<meta property="og:image" content="https://cdn.tiktok.example/acme.png">
</head><body><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
  user: { signature: "Calm tools for busy teams" },
  items: [{ desc: "Behind the scenes at our Berlin office #acme #buildinpublic" }, { desc: "New release is LIVE #acme" }],
})}</script></body></html>`;

function mapFetcher(routes: Record<string, { status?: number; type?: string; body: Uint8Array | string; finalUrl?: string }>) {
  const requested: string[] = [];
  const fetcher: Fetcher = async (url) => {
    requested.push(url);
    const r = routes[url];
    if (!r) return { url, finalUrl: url, status: 404, contentType: "text/plain", body: enc("") };
    return { url, finalUrl: r.finalUrl ?? url, status: r.status ?? 200, contentType: r.type ?? "text/html", body: typeof r.body === "string" ? enc(r.body) : r.body };
  };
  return { fetcher, requested };
}

describe("public socials connector", () => {
  it("recognises public Instagram, LinkedIn and TikTok profile URLs only", () => {
    expect(socialPlatform("https://www.instagram.com/acme/")).toBe("instagram");
    expect(socialPlatform("https://www.linkedin.com/company/acme")).toBe("linkedin");
    expect(socialPlatform("https://www.tiktok.com/@acme")).toBe("tiktok");
    expect(socialPlatform("https://www.instagram.com/p/abc123/")).toBeNull();
    expect(socialPlatform("https://twitter.com/acme")).toBeNull();
  });

  it("reads a public TikTok profile into a RawSource with captions and a hashed profile image", async () => {
    const { fetcher } = mapFetcher({
      "https://www.tiktok.com/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /@\nDisallow: /api/" },
      "https://www.tiktok.com/@acme": { body: tiktokHtml },
      "https://cdn.tiktok.example/acme.png": { type: "image/png", body: PNG },
    });
    const res = await fetchPublicSocials("acme", ["https://www.tiktok.com/@acme"], { fetcher });
    expect(res.skipped).toEqual([]);
    const [src] = res.sources;
    expect(src).toMatchObject({ brand: "acme", kind: "tiktok", url: "https://www.tiktok.com/@acme" });
    expect(src.text).toContain("Calm tools for busy teams");
    expect(src.text).toContain("Behind the scenes at our Berlin office");
    expect(res.assets[0].asset).toMatchObject({ mime: "image/png", originalUrl: "https://cdn.tiktok.example/acme.png" });
    expect(res.assets[0].asset.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("skips profiles whose robots.txt disallows access, without fetching them", async () => {
    const { fetcher, requested } = mapFetcher({
      "https://www.instagram.com/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /" },
    });
    const events: OnboardEvent[] = [];
    const res = await fetchPublicSocials("acme", ["https://www.instagram.com/acme/"], { fetcher, onEvent: (e) => events.push(e) });
    expect(res.sources).toEqual([]);
    expect(res.skipped[0].reason).toMatch(/robots/);
    expect(events).toEqual([expect.objectContaining({ type: "skipped", url: "https://www.instagram.com/acme/" })]);
    expect(requested).not.toContain("https://www.instagram.com/acme/");
  });

  it("skips login walls instead of bypassing them", async () => {
    const { fetcher } = mapFetcher({
      "https://www.linkedin.com/company/acme": { body: "<html>sign in</html>", finalUrl: "https://www.linkedin.com/authwall?trk=x" },
    });
    const res = await fetchPublicSocials("acme", ["https://www.linkedin.com/company/acme"], { fetcher });
    expect(res.sources).toEqual([]);
    expect(res.skipped[0].reason).toMatch(/login/);
  });
});
