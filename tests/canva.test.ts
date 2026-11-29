import { stat } from "node:fs/promises";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { parseRules, parseSourceTags } from "@/domain";
import { getConnector } from "@/connectors";
import { canvaTargetOptions, fetchCanvaLibrary, parseCanvaDesignId } from "@/connectors/canva";
import { canvaAuthorizeUrl, canvaTokenSource, pkcePair, readCanvaToken, writeCanvaToken, CANVA_TOKEN_URL } from "@/connectors/canva-auth";
import { canvaRecordingKey, loadCanvaRecording, replayCanvaFetch, type CanvaRecording } from "@/connectors/canva-recording";
import { importCanvaLibrary, onboardCanva } from "@/brand-service/canva";
import type { OnboardEvent } from "@/brand-service";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const rec: CanvaRecording = await loadCanvaRecording("halden");
const POST_ID = "DAGhLt01Room";
const POSTER_ID = "DAGhLt02Help";
const POST_URL = `https://www.canva.com/design/${POST_ID}/view`;
const POSTER_URL = `https://www.canva.com/design/${POSTER_ID}/view`;
const opts = { token: "t", fetch: replayCanvaFetch(rec), pollIntervalMs: 0 };

async function collect(events: AsyncIterable<OnboardEvent>): Promise<OnboardEvent[]> {
  const out: OnboardEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

describe("Canva connector", () => {
  it("parses design ids from Canva URLs", () => {
    expect(parseCanvaDesignId(`https://www.canva.com/design/${POST_ID}/aBcD123/edit?utm_source=share`)).toBe(POST_ID);
    expect(parseCanvaDesignId(POST_ID)).toBe(POST_ID);
    expect(() => parseCanvaDesignId("https://www.canva.com/api/design/synthetic-edit-1")).toThrow(/Not a Canva/);
    expect(canvaTargetOptions(`${POST_URL}, ${POSTER_ID}`)).toEqual({ designs: [POST_ID, POSTER_ID] });
    expect(canvaTargetOptions("autumn market")).toEqual({ query: "autumn market" });
    expect(canvaTargetOptions("")).toEqual({});
  });

  it("searches designs, exports PNG pages and lists brand templates as RawSources", async () => {
    const connector = getConnector("canva")!;
    expect(connector.available).toBe(true);
    // The mock export job returns page 1 only; serve two pages to cover multi-page exports.
    const twoPages = rec.responses["https://export-download.canva.com/DAGhLt02Help/0/0001-the-long-table-ig-story.png"];
    const fetch = replayCanvaFetch(rec, {
      "GET /v1/exports/ehLt02Helpx": {
        json: { job: { id: "ehLt02Helpx", status: "success", urls: ["https://export-download.canva.com/DAGhLt02Help/0/0001-the-long-table-ig-story.png", "https://export-download.canva.com/DAGhLt02Help/0/0002.png"] } },
      },
      "https://export-download.canva.com/DAGhLt02Help/0/0002.png": twoPages,
    });
    const sources = await connector.fetch({ brand: "halden", target: "halden", options: { ...opts, fetch } });
    expect(sources.every((s) => s.kind === "canva" && s.brand === "halden")).toBe(true);
    expect(sources.filter((s) => s.url.includes("/design/DAG"))).toHaveLength(4);
    const story = sources.find((s) => s.url === POSTER_URL)!;
    expect(story.text).toBe('Canva design "The Long Table / IG story / Plates for the second helping" (design, portrait, 3 pages)');
    expect(story.assets.map((a) => a.alt)).toEqual([
      "The Long Table / IG story / Plates for the second helping, page 1",
      "The Long Table / IG story / Plates for the second helping, page 2",
    ]);
    expect(sources.find((s) => s.url.endsWith("brand-templates"))!.text).toContain("Halden / IG post 4:5 / The Long Table");
  });

  it("reads selected designs and images in folders", async () => {
    const lib = await fetchCanvaLibrary({ ...opts, designs: [POST_URL], folders: ["FAGhStud10x"] });
    expect(lib.designs.map((d) => d.id)).toEqual([POST_ID]);
    expect(lib.designs[0].exports).toHaveLength(1);
    expect(lib.images.map((i) => i.name)).toEqual(["Studio vase, speckled glaze"]);
    expect(lib.skipped).toEqual([]);
  });

  it("skips brand templates, folders and exports it may not read instead of failing", async () => {
    const forbidden = { status: 403, json: { code: "permission_denied", message: "Missing scope" } };
    const exportKey = canvaRecordingKey("https://api.canva.com/rest/v1/exports", {
      method: "POST",
      body: JSON.stringify({ design_id: POST_ID, format: { type: "png", pages: [1] } }),
    });
    const fetch = replayCanvaFetch(rec, {
      "GET /v1/brand-templates?limit=25": forbidden,
      "GET /v1/folders/FAGhStud10x/items?item_types=image&limit=50": forbidden,
      [exportKey]: forbidden,
    });
    const lib = await fetchCanvaLibrary({ ...opts, fetch, designs: [POST_ID], folders: ["FAGhStud10x"] });
    expect(lib.brandTemplates).toEqual([]);
    expect(lib.images).toEqual([]);
    expect(lib.designs[0].exportError).toMatch(/403/);
    expect(lib.skipped.join("\n")).toMatch(/brand templates.*brandtemplate:meta:read[\s\S]*folder FAGhStud10x.*folder:read/);
  });

  it("requires a token", async () => {
    vi.stubEnv("CANVA_TOKEN", "");
    vi.stubEnv("CANVA_TOKEN_FILE", path.join(mkdtempSync(path.join(tmpdir(), "canva-")), "none.json"));
    await expect(fetchCanvaLibrary()).rejects.toThrow(/canva:auth/);
  });
});

describe("Canva OAuth", () => {
  it("builds the PKCE authorize URL with the configured scopes", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    const url = new URL(canvaAuthorizeUrl({ clientId: "OCid", redirectUri: "http://127.0.0.1:3001/oauth/redirect", challenge, state: "s" }));
    expect(url.origin + url.pathname).toBe("https://www.canva.com/api/oauth/authorize");
    expect(url.searchParams.get("code_challenge_method")).toBe("s256");
    expect(url.searchParams.get("scope")).toBe("design:meta:read design:content:read asset:read brandtemplate:meta:read");
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3001/oauth/redirect");
  });

  it("refreshes an expired stored token, saves the new pair (mode 600) and retries after a 401", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "canva-")), "token.json");
    await writeCanvaToken({ access_token: "old", refresh_token: "r1", expires_at: 1000 }, file);
    const calls: { url: string; body?: string; auth?: string }[] = [];
    let n = 0;
    const fetch = async (url: string, init?: { headers?: Record<string, string>; body?: string }) => {
      calls.push({ url, body: init?.body, auth: init?.headers?.Authorization });
      n++;
      return Response.json({ access_token: `new${n}`, refresh_token: `r${n + 1}`, expires_in: 14400, token_type: "Bearer" });
    };
    const tokens = await canvaTokenSource({ token: "", file, clientId: "id", clientSecret: "secret", fetch, now: () => 5000 });
    expect(await tokens.get()).toBe("new1");
    expect(calls[0].url).toBe(CANVA_TOKEN_URL);
    expect(calls[0].body).toBe("grant_type=refresh_token&refresh_token=r1");
    expect(calls[0].auth).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
    expect((await readCanvaToken(file))!.refresh_token).toBe("r2");
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    // A 401 from the API forces one refresh and a retry.
    const api = async (url: string, init?: { headers?: Record<string, string>; body?: string }) =>
      url === CANVA_TOKEN_URL
        ? fetch(url, init)
        : init?.headers?.Authorization === "Bearer new1"
          ? new Response("expired", { status: 401 })
          : replayCanvaFetch(rec)(url, init);
    const lib = await fetchCanvaLibrary({ tokenSource: tokens, fetch: api, designs: [POST_ID], brandTemplates: false, pollIntervalMs: 0 });
    expect(lib.designs[0].title).toBe("The Long Table / IG post / Room for one more");
    expect(calls.at(-1)!.body).toBe("grant_type=refresh_token&refresh_token=r2");
  });
});

describe("Canva import into the Brand home", () => {
  it("stores PNG exports as Assets and writes exemplary Files, observed colours and brand templates", async () => {
    const brand = uniqueBrand("halden");
    const events = await collect(onboardCanva({ store, fetch: opts.fetch }, brand, { ...opts, query: "halden" }));
    expect(events.at(-1)).toEqual({
      type: "done",
      brand,
      files: [
        "exemplary/canva-the-long-table-ig-post-room-for-one-more.md",
        "exemplary/canva-the-long-table-ig-story-plates-for-the-second-helping.md",
        "exemplary/canva-letters-from-the-studio-december-header.md",
        "exemplary/canva-pinterest-so-bowl-sunday-porridge.md",
        "identity/colors.md",
        "references/canva.md",
      ],
    });

    const assets = await store.listAssets(brand);
    expect(assets.map((a) => a.path).sort()).toEqual([
      "assets/canva/letters-from-the-studio-december-header.png",
      "assets/canva/pinterest-so-bowl-sunday-porridge.png",
      "assets/canva/templates/halden-ig-post-4-5-the-long-table.png",
      "assets/canva/templates/halden-ig-story-9-16-the-long-table.png",
      "assets/canva/the-long-table-ig-post-room-for-one-more.png",
      "assets/canva/the-long-table-ig-story-plates-for-the-second-helping.png",
    ]);
    const posterAsset = assets.find((a) => a.path === "assets/canva/the-long-table-ig-story-plates-for-the-second-helping.png")!;
    expect(posterAsset.originalUrl).toBe(POSTER_URL);
    expect(posterAsset.contentType).toBe("image/png");
    expect((await store.readAsset(brand, posterAsset.path))!.data.subarray(1, 4).toString()).toBe("PNG");

    const post = (await store.readFile(brand, "exemplary/canva-the-long-table-ig-post-room-for-one-more.md"))!;
    expect(post.version).toBe(1);
    expect(post.frontmatter.confidence).toBe("high");
    expect(post.content).toContain("](assets/canva/the-long-table-ig-post-room-for-one-more.png)");
    expect(post.content).toContain("design, portrait, 1 page");
    expect(parseSourceTags(post.content).every((s) => s.kind === "canva" && s.detail === POST_URL)).toBe(true);
    expect(post.content).toMatch(/Large flat colours in the export: #3F6B70 \(\d+%\), #2B2724/i);

    const colors = (await store.readFile(brand, "identity/colors.md"))!;
    expect(colors.frontmatter.confidence).toBe("medium");
    expect(colors.content).toContain("does not expose the Brand Kit");
    const kilnBlack = parseRules(colors.content).find((r) => r.text.includes("#2B2724"))!;
    expect(kilnBlack.text).toContain("2 of 4 Canva designs");
    expect(kilnBlack.sources[0].kind).toBe("canva");

    const refs = (await store.readFile(brand, "references/canva.md"))!.content;
    expect(refs).toContain('Brand template "Halden / IG post 4:5 / The Long Table"');
    expect(refs).toContain("[src: canva:https://www.canva.com/design/EAGhLtIgPost/view]");
  });

  it("re-importing appends a Version only for Files that changed", async () => {
    const brand = uniqueBrand("halden");
    await store.writeFile({ brand, path: "identity/colors.md", content: "---\nconfidence: high\n---\n\n# Colours\n\n- Ember is #C2673E. [src: human:founder]\n", source: "seed", author: "fixture" });
    const lib = await fetchCanvaLibrary({ ...opts, designs: [POST_ID, POSTER_ID] });
    await collect(importCanvaLibrary({ store, fetch: opts.fetch }, brand, lib));
    const colors = (await store.readFile(brand, "identity/colors.md"))!;
    expect(colors.version).toBe(2);
    expect(colors.content).toContain("Ember is #C2673E. [src: human:founder]");

    const again = await collect(importCanvaLibrary({ store, fetch: opts.fetch }, brand, lib));
    expect(again.filter((e) => e.type === "file")).toEqual([]);

    lib.designs[1] = { ...lib.designs[1], title: lib.designs[1].title, updatedAt: 1767225600 };
    const changed = await collect(importCanvaLibrary({ store, fetch: opts.fetch }, brand, lib));
    expect(changed.filter((e) => e.type === "file")).toEqual([{ type: "file", path: "exemplary/canva-the-long-table-ig-story-plates-for-the-second-helping.md", version: 2 }]);
    const history = await store.fileHistory(brand, "exemplary/canva-the-long-table-ig-story-plates-for-the-second-helping.md");
    expect(history.map((v) => v.version).sort()).toEqual([1, 2]);
  });

  it("brand-service onboard with only the Canva toggle runs the real connector", async () => {
    const brand = uniqueBrand("halden");
    vi.stubEnv("CANVA_TOKEN", "t");
    vi.stubGlobal("fetch", replayCanvaFetch(rec));
    const events = await collect(service.onboard(brand, "https://halden.dk", { connectors: ["canva"], targets: { canva: POST_URL } }));
    expect(events.filter((e) => e.type === "file").map((e) => (e as { path: string }).path)).toContain("exemplary/canva-the-long-table-ig-post-room-for-one-more.md");
    expect(events.some((e) => e.type === "error")).toBe(false);
  });
});
