import { describe, expect, it } from "vitest";
import {
  parseFrontmatter,
  type AssetMeta,
  type BrandFile,
  type BrandId,
  type FileEntry,
  type FilePath,
  type FileVersion,
  type Proposal,
  type ProposalEvent,
  type RetrievalEvent,
  type WriteFileInput,
} from "@/domain";
import type { BrandStore } from "@/brand-store";
import { createBrandService, createStudioFeedbackProposal } from "@/brand-service";
import {
  buildDemoSeedEvents,
  buildWhyChips,
  extractRedPenAnnotations,
  groupStudioPieces,
  highlightSegments,
  type RedPenAnnotation,
} from "@/lib/studio";
import { isLocalWriteRequest } from "@/lib/local-only";

/** Minimal append-only in-memory BrandStore for fast, deterministic Studio unit tests. */
function createMemoryBrandStore(): BrandStore {
  const fileVersions: FileVersion[] = [];
  const proposalEvents: ProposalEvent[] = [];
  const events: RetrievalEvent[] = [];

  const latestByPath = (brand: BrandId): Map<FilePath, FileVersion> => {
    const map = new Map<FilePath, FileVersion>();
    for (const v of fileVersions) {
      if (v.brand !== brand) continue;
      const prev = map.get(v.path);
      if (!prev || v.version > prev.version) map.set(v.path, v);
    }
    return map;
  };

  return {
    async listBrands() {
      const set = new Set<string>();
      for (const v of fileVersions) if (!v.deleted) set.add(v.brand);
      return [...set].sort();
    },
    async hasBrand(brand) {
      return (await this.listBrands()).includes(brand);
    },
    async listFiles(brand, opts = {}) {
      const prefix = opts.prefix ?? "";
      const out: FileEntry[] = [];
      for (const v of latestByPath(brand).values()) {
        if (v.deleted || !v.path.startsWith(prefix)) continue;
        out.push({ path: v.path, version: v.version, ts: v.ts, size: Buffer.byteLength(v.content) });
      }
      return out.sort((a, b) => a.path.localeCompare(b.path));
    },
    async readFile(brand, path, version) {
      const matching = fileVersions.filter((v) => v.brand === brand && v.path === path);
      if (matching.length === 0) return null;
      if (version !== undefined) return matching.find((v) => v.version === version) ?? null;
      const latest = matching.sort((a, b) => b.version - a.version)[0];
      return latest.deleted ? null : latest;
    },
    async writeFile(input: WriteFileInput) {
      const existing = fileVersions.filter((v) => v.brand === input.brand && v.path === input.path);
      const max = existing.reduce((m, v) => Math.max(m, v.version), 0);
      const deleted = input.deleted === true;
      const content = deleted ? "" : input.content;
      const version: FileVersion = {
        brand: input.brand,
        path: input.path,
        version: max + 1,
        content,
        frontmatter: deleted ? {} : parseFrontmatter(content).frontmatter,
        source: input.source,
        author: input.author,
        deleted,
        ts: new Date().toISOString(),
      };
      fileVersions.push(version);
      return version;
    },
    async deleteFile(brand, path, meta) {
      return this.writeFile({ brand, path, content: "", deleted: true, ...meta });
    },
    async fileHistory(brand, path) {
      return fileVersions
        .filter((v) => v.brand === brand && v.path === path)
        .sort((a, b) => b.version - a.version);
    },
    async grep() {
      return [];
    },
    async search() {
      return [];
    },
    async writeAsset(_brand, path, _data, meta = {}): Promise<AssetMeta> {
      return { path, ...meta };
    },
    async readAsset() {
      return null;
    },
    async listAssets() {
      return [];
    },
    async appendProposalEvent(event) {
      proposalEvents.push({ ...event, ts: event.ts ?? new Date().toISOString() });
    },
    async listProposals(brand, opts = {}) {
      const byId = new Map<string, Proposal>();
      for (const ev of proposalEvents) {
        if (ev.brand !== brand) continue;
        const prev = byId.get(ev.proposalId);
        if (ev.status === "pending") {
          byId.set(ev.proposalId, {
            ...(ev.payload as unknown as Proposal),
            id: ev.proposalId,
            brand,
            status: "pending",
            createdAt: ev.ts,
          });
        } else if (prev) {
          byId.set(ev.proposalId, {
            ...prev,
            ...(ev.payload.proposal as Partial<Proposal> | undefined),
            status: ev.status,
            decidedAt: ev.ts,
            decidedBy: (ev.payload.decidedBy as string | undefined) ?? prev.decidedBy,
          });
        }
      }
      return [...byId.values()]
        .filter((p) => !opts.status || p.status === opts.status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getProposal(brand, id) {
      return (await this.listProposals(brand)).find((p) => p.id === id) ?? null;
    },
    async logEvent(event) {
      events.push({ ...event, ts: event.ts ?? new Date().toISOString() });
    },
    async logEvents(batch) {
      for (const e of batch) events.push({ ...e, ts: e.ts ?? new Date().toISOString() });
    },
    async listEvents(brand, opts = {}) {
      return events
        .filter((e) => e.brand === brand && (!opts.tool || e.tool === opts.tool))
        .slice(-(opts.limit ?? 100))
        .reverse();
    },
    async appendSourceRecords() {},
    async listSourceRecords() {
      return [];
    },
    async saveSourceCursor() {},
    async readSourceCursor() {
      return null;
    },
    async appendSourceSyncRun() {},
    async listSourceSyncRuns() {
      return [];
    },
    async close() {},
  };
}

function makeFile(path: string, content: string, frontmatter: BrandFile["frontmatter"] = {}): BrandFile {
  return {
    brand: "arbio",
    path,
    version: 1,
    content,
    frontmatter,
    source: "seed",
    author: "seed",
    deleted: false,
    ts: "2026-11-28T10:00:00.000Z",
  };
}

const SAMPLE_ARBIO_FILES: BrandFile[] = [
  makeFile(
    "identity/colors.md",
    "---\nhow_to_use: Use only these colours.\nconfidence: high\n---\n# Colours\n| Arbio Lime | #DDF299 | Accent |\n",
    { how_to_use: "Use only these colours.", confidence: "high" },
  ),
  makeFile(
    "identity/typography.md",
    "---\nhow_to_use: Use Inter and Haas Grotesk.\nconfidence: high\n---\n# Typography\n",
    { how_to_use: "Use Inter and Haas Grotesk.", confidence: "high" },
  ),
  makeFile(
    "identity/imagery.md",
    "---\nhow_to_use: Apply to every photo and video frame.\nconfidence: high\n---\n# Imagery\n\n## Rules\n\n- Never show guests' faces. [src: slack:@lena]\n- No alcohol in any visual or copy. [src: slack:@lena]\n",
    { how_to_use: "Apply to every photo and video frame.", confidence: "high" },
  ),
  makeFile(
    "direction/now.md",
    "---\nhow_to_use: Winter stays.\nconfidence: medium\n---\n# Now\n- Winter stays in Kreuzberg. [src: web:https://arbio.com]\n",
    { how_to_use: "Winter stays.", confidence: "medium" },
  ),
  makeFile(
    "references/airbnb.md",
    "---\nhow_to_use: Borrow belonging.\nweight: 0.5\nscope: guest stories, imagery\n---\n# Reference: Airbnb\n- Belonging: guests feel at home anywhere. [src: ref:https://www.airbnb.com]\n",
    { how_to_use: "Borrow belonging.", weight: 0.5, scope: "guest stories, imagery" },
  ),
  makeFile(
    "voice/tone.md",
    "---\nhow_to_use: Apply to every sentence.\nconfidence: high\n---\n# Tone\n\n## Rules\n\n- No hype words. [src: human:Head of Brand]\n",
    { how_to_use: "Apply to every sentence.", confidence: "high" },
  ),
  makeFile(
    "skills/arbio-tiktok/SKILL.md",
    "---\nname: arbio-tiktok\nhow_to_use: Follow these steps.\n---\n# Arbio on TikTok\n1. Open on Kreuzberg.\n",
    { name: "arbio-tiktok", how_to_use: "Follow these steps." },
  ),
];

describe("Studio piece grouping, red-pen annotations & why chips", () => {
  it("groups brand_police RetrievalEvents by piece into v1 -> v2 timelines", () => {
    const events = buildDemoSeedEvents("arbio", Date.parse("2026-11-28T12:00:00.000Z"));
    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);

    expect(pieces.length).toBe(2);
    const tiktok = pieces.find((p) => p.id === "arbio-tiktok-kreuzberg-winter");
    expect(tiktok).toBeDefined();
    expect(tiktok!.format).toBe("video");
    expect(tiktok!.versions).toHaveLength(2);
    expect(tiktok!.versions[0].label).toBe("v1");
    expect(tiktok!.versions[0].score).toBe(62);
    expect(tiktok!.versions[0].verdict).toBe("fail");
    expect(tiktok!.versions[1].label).toBe("v2");
    expect(tiktok!.versions[1].score).toBe(94);
    expect(tiktok!.versions[1].verdict).toBe("pass");
    expect(tiktok!.diffSummary.length).toBe(2);

    const linkedin = pieces.find((p) => p.id === "arbio-linkedin-kreuzberg");
    expect(linkedin).toBeDefined();
    expect(linkedin!.format).toBe("text");
    expect(linkedin!.versions).toHaveLength(2);
    expect(linkedin!.versions[0].verdict).toBe("fail");
    expect(linkedin!.versions[1].verdict).toBe("pass");
  });

  it("groups unnamed brand_police events by (client, kind) session proximity", () => {
    const events: RetrievalEvent[] = [
      {
        ts: "2026-11-28T10:00:00.000Z",
        brand: "arbio",
        client: "claude-desktop",
        tool: "brand_police",
        args: { kind: "linkedin", text: "Our revolutionary units are a game-changer." },
        resultSummary: "fail (55): [hard] No hype words",
        score: 55,
      },
      {
        ts: "2026-11-28T10:08:00.000Z",
        brand: "arbio",
        client: "claude-desktop",
        tool: "brand_police",
        args: { kind: "linkedin", text: "12 new homes by the Landwehr canal." },
        resultSummary: "pass (91)",
        score: 91,
      },
    ];

    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].versions).toHaveLength(2);
    expect(pieces[0].versions[0].verdict).toBe("fail");
    expect(pieces[0].versions[1].verdict).toBe("pass");
  });

  it("extracts red-pen annotations pinned to offending frames and copy phrases", () => {
    const events = buildDemoSeedEvents("arbio", Date.parse("2026-11-28T12:00:00.000Z"));
    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);
    const tiktokV1 = pieces.find((p) => p.id === "arbio-tiktok-kreuzberg-winter")!.versions[0];

    expect(tiktokV1.annotations).toHaveLength(2);
    expect(tiktokV1.annotations[0].frameIndex).toBe(2);
    expect(tiktokV1.annotations[0].label).toContain("face");
    expect(tiktokV1.annotations[0].severity).toBe("hard");
    expect(tiktokV1.annotations[1].frameIndex).toBe(4);
    expect(tiktokV1.annotations[1].label).toContain("alcohol");

    const textAnnotations = extractRedPenAnnotations(
      [
        {
          rule: 'No hype words: "game-changer", "revolutionary".',
          path: "voice/tone.md",
          source: "human:Head of Brand",
          severity: "hard",
          fix: 'Remove "game-changer".',
        },
      ],
      "text",
      undefined,
      "Our Kreuzberg apartments are a game-changer for winter stays.",
    );
    expect(textAnnotations).toHaveLength(1);
    expect(textAnnotations[0].targetType).toBe("line");
    expect(textAnnotations[0].lineText).toBe("game-changer");
  });

  it("resolves Why chips to real Brand home Files, References, Slack rules and v1 red-pen fixes", () => {
    const events = buildDemoSeedEvents("arbio", Date.parse("2026-11-28T12:00:00.000Z"));
    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);
    const tiktok = pieces.find((p) => p.id === "arbio-tiktok-kreuzberg-winter")!;
    const chips = buildWhyChips({
      brand: "arbio",
      channel: "tiktok",
      format: "video",
      versionIndex: 1,
      version: tiktok.versions[1],
      previousVersion: tiktok.versions[0],
      events,
      files: SAMPLE_ARBIO_FILES,
    });

    const refChip = chips.find((c) => c.kind === "reference");
    expect(refChip).toBeDefined();
    expect(refChip!.label).toBe("ref:airbnb 0.5");
    expect(refChip!.href).toBe("/brands/arbio?path=references%2Fairbnb.md");

    const slackChip = chips.find((c) => c.kind === "slack");
    expect(slackChip).toBeDefined();
    expect(slackChip!.label).toBe("slack:@lena");
    expect(slackChip!.href).toBe("/brands/arbio?path=identity%2Fimagery.md");

    const colorsChip = chips.find((c) => c.label === "colors.md");
    expect(colorsChip?.href).toBe("/brands/arbio?path=identity%2Fcolors.md");

    const neverThisChip = chips.find((c) => c.kind === "never-this");
    expect(neverThisChip).toBeDefined();
    expect(neverThisChip!.label).toBe("never-this v1");
    expect(neverThisChip!.annotationId).toBe(tiktok.versions[0].annotations[0].id);
  });
});

describe("Studio Keep this / Never this Proposals", () => {
  it("creates a Keep this Proposal that writes exemplary/<slug>.md on Yes", async () => {
    const store = createMemoryBrandStore();
    const service = createBrandService({
      store,
      llm: { generate: async () => "" },
      research: { search: async () => [], crawl: async () => [] },
    });
    const brand = "arbio";

    await store.writeFile({
      brand,
      path: "identity/imagery.md",
      content:
        "---\nhow_to_use: Apply to every frame.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Imagery\n\n## Rules\n\n- Natural daylight. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "test",
    });
    await store.writeFile({
      brand,
      path: "skills/arbio-tiktok/SKILL.md",
      content: "---\nname: arbio-tiktok\nhow_to_use: TikTok steps.\n---\n\n# TikTok\n",
      source: "seed",
      author: "test",
    });

    const proposal = await createStudioFeedbackProposal(store, brand, {
      action: "keep",
      pieceId: "arbio-tiktok-kreuzberg-winter",
      pieceTitle: "Arbio TikTok — Kreuzberg winter stays",
      channel: "tiktok",
      versionLabel: "v2",
      note: "Love the golden hour canal opening",
      summaryContext: "1. Landwehr canal at golden hour.",
    });

    expect(proposal.status).toBe("pending");
    expect(proposal.trigger).toBe("studio");
    expect(proposal.source).toEqual({ kind: "studio", detail: "arbio-tiktok-kreuzberg-winter" });
    const exemplaryChange = proposal.changes.find((c) => c.path.startsWith("exemplary/"));
    expect(exemplaryChange).toBeDefined();
    expect(exemplaryChange!.content).toContain("confidence: high");
    expect(exemplaryChange!.content).toContain("[src: studio:arbio-tiktok-kreuzberg-winter]");

    const accepted = await service.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(accepted.proposal.status).toBe("accepted");

    const writtenExemplary = await store.readFile(brand, exemplaryChange!.path);
    expect(writtenExemplary).not.toBeNull();
    expect(writtenExemplary!.content).toContain("Love the golden hour canal opening");
    expect(accepted.regeneratedSkills).toContain("skills/arbio-tiktok/SKILL.md");
  });

  it("creates a Never this Rule Proposal tagged [src: studio:<piece>] and regenerates Skills on Yes", async () => {
    const store = createMemoryBrandStore();
    const service = createBrandService({
      store,
      llm: { generate: async () => "" },
      research: { search: async () => [], crawl: async () => [] },
    });
    const brand = "arbio";

    await store.writeFile({
      brand,
      path: "identity/imagery.md",
      content:
        "---\nhow_to_use: Apply to every frame.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Imagery\n\n## Rules\n\n- Warm natural light. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "test",
    });
    await store.writeFile({
      brand,
      path: "skills/arbio-tiktok/SKILL.md",
      content: "---\nname: arbio-tiktok\nhow_to_use: TikTok steps.\n---\n\n# TikTok\n",
      source: "seed",
      author: "test",
    });

    const proposal = await createStudioFeedbackProposal(store, brand, {
      action: "never",
      pieceId: "arbio-tiktok-kreuzberg-winter",
      pieceTitle: "Arbio TikTok — Kreuzberg winter stays",
      channel: "tiktok",
      versionLabel: "v1",
      note: "Too bright, keep interior shots calm and low-contrast",
    });

    expect(proposal.status).toBe("pending");
    expect(proposal.trigger).toBe("studio");
    expect(proposal.source).toEqual({ kind: "studio", detail: "arbio-tiktok-kreuzberg-winter" });
    expect(proposal.rules).toHaveLength(1);
    expect(proposal.changes[0].path).toBe("identity/imagery.md");
    expect(proposal.changes[0].content).toContain("[src: studio:arbio-tiktok-kreuzberg-winter]");
    expect(proposal.affectedSkills).toContain("skills/arbio-tiktok/SKILL.md");

    const accepted = await service.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(accepted.proposal.status).toBe("accepted");
    expect(accepted.regeneratedSkills).toContain("skills/arbio-tiktok/SKILL.md");

    const updatedImagery = await store.readFile(brand, "identity/imagery.md");
    expect(updatedImagery!.version).toBe(2);
    expect(updatedImagery!.content).toContain("Avoid: too bright, keep interior shots calm and low-contrast.");
    expect(updatedImagery!.content).toContain("[src: studio:arbio-tiktok-kreuzberg-winter]");

    const updatedSkill = await store.readFile(brand, "skills/arbio-tiktok/SKILL.md");
    expect(updatedSkill!.content).toContain("Avoid: too bright, keep interior shots calm and low-contrast.");
  });
});

describe("Studio review fixes", () => {
  it("reads real brand_police events (flat args + summary) without misclassifying hard fails", () => {
    const events: RetrievalEvent[] = [
      {
        ts: "2026-11-28T10:00:00.000Z",
        brand: "arbio",
        client: "claude-code",
        tool: "brand_police",
        args: { kind: "tiktok", type: "url", url: "https://cdn.example.com/out.mp4" },
        resultSummary: "fail 62: 2 hard, 0 soft",
        score: 62,
      },
      {
        ts: "2026-11-28T10:05:00.000Z",
        brand: "arbio",
        client: "claude-code",
        tool: "brand_police",
        args: { kind: "tiktok", scene: { scenes: [{ start: 0, text: "Sunday, 9am." }, { start: 3, text: "Keys on your phone." }] } },
        resultSummary: "needs_human 72: 0 hard, 1 soft",
        score: 72,
      },
      {
        ts: "2026-11-28T11:00:00.000Z",
        brand: "arbio",
        client: "claude-code",
        tool: "brand_police",
        args: { kind: "instagram", images: [{ base64: "AAAA", mime: "image/png" }] },
        resultSummary: "pass 88: 0 hard, 0 soft",
        score: 88,
      },
    ];
    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);
    const video = pieces.find((p) => p.channel === "tiktok")!;
    expect(video.versions[0].format).toBe("video");
    expect(video.versions[0].mediaUrl).toBe("https://cdn.example.com/out.mp4");
    expect(video.versions[0].verdict).toBe("fail");
    expect(video.versions[1].frames?.map((f) => f.caption)).toEqual(["Sunday, 9am.", "Keys on your phone."]);
    expect(video.versions[1].verdict).toBe("needs_human");
    const image = pieces.find((p) => p.channel === "instagram")!;
    expect(image.versions[0].format).toBe("image");
    expect(image.versions[0].imageUrl).toBe("data:image/png;base64,AAAA");
    expect(image.versions[0].verdict).toBe("pass");
  });

  it("highlights every annotated phrase on a line", () => {
    const ann = (id: string, lineText: string) => ({ id, lineText }) as RedPenAnnotation;
    const segments = highlightSegments("Excited to unleash 12 new units in Kreuzberg", [
      ann("a", "unleash"),
      ann("b", "units"),
    ]);
    expect(segments.filter((s) => s.ann).map((s) => [s.text, s.ann!.id])).toEqual([
      ["unleash", "a"],
      ["units", "b"],
    ]);
    expect(segments.map((s) => s.text).join("")).toBe("Excited to unleash 12 new units in Kreuzberg");
  });

  it("gives every seeded demo run its own pieces and seeds nothing for Brands without a demo loop", () => {
    const now = Date.parse("2026-11-28T12:00:00.000Z");
    const events = [...buildDemoSeedEvents("arbio", now, "run1"), ...buildDemoSeedEvents("arbio", now + 1000, "run2")];
    const pieces = groupStudioPieces("arbio", events, SAMPLE_ARBIO_FILES);
    expect(pieces).toHaveLength(4);
    for (const p of pieces) expect(p.versions.map((v) => v.label)).toEqual(["v1", "v2"]);
    expect(buildDemoSeedEvents("qontext", now)).toEqual([]);
  });

  it("refuses Studio Proposals for missing Brands and keeps frontmatter and Source tags intact", async () => {
    const store = createMemoryBrandStore();
    await expect(
      createStudioFeedbackProposal(store, "ghost", {
        action: "keep",
        pieceId: "p1",
        pieceTitle: "T",
        channel: "tiktok",
        versionLabel: "v1",
      }),
    ).rejects.toThrow(/not found/);

    await store.writeFile({
      brand: "arbio",
      path: "identity/imagery.md",
      content: "---\nhow_to_use: Apply.\n---\n\n# Imagery\n\n## Rules\n\n- Daylight. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "test",
    });
    const proposal = await createStudioFeedbackProposal(store, "arbio", {
      action: "keep",
      pieceId: "evil]\n---\nconfidence: low",
      pieceTitle: "Title\n---",
      channel: "tiktok\nconfidence: low",
      versionLabel: "v2]\nx: y",
    });
    const content = proposal.changes[0].content;
    const frontmatter = parseFrontmatter(content).frontmatter;
    expect(frontmatter.confidence).toBe("high");
    expect(Object.keys(frontmatter).sort()).toEqual(["confidence", "how_to_use", "updated"]);
    expect(proposal.source.detail).toMatch(/^[a-zA-Z0-9._-]+$/);
    expect(content).toContain(`[src: studio:${proposal.source.detail}]`);
  });

  it("negates Never this notes into a Rule", async () => {
    const store = createMemoryBrandStore();
    await store.writeFile({
      brand: "arbio",
      path: "identity/imagery.md",
      content: "---\nhow_to_use: Apply.\n---\n\n# Imagery\n\n## Rules\n\n- Daylight. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "test",
    });
    const base = { action: "never" as const, pieceId: "p1", pieceTitle: "T", channel: "tiktok", versionLabel: "v1" };
    const a = await createStudioFeedbackProposal(store, "arbio", { ...base, note: "Too bright" });
    expect(a.rules[0].text).toBe("Avoid: too bright.");
    const b = await createStudioFeedbackProposal(store, "arbio", { ...base, note: "Never show faces" });
    expect(b.rules[0].text).toBe("Never show faces.");
  });

  it("only accepts Brand home writes from the local app", () => {
    const req = (headers: Record<string, string>) => new Request("http://localhost:3000/api/x", { method: "POST", headers });
    expect(isLocalWriteRequest(req({ host: "localhost:3000" }))).toBe(true);
    expect(isLocalWriteRequest(req({ host: "127.0.0.1:3000" }))).toBe(true);
    expect(isLocalWriteRequest(req({ host: "abc-def.trycloudflare.com" }))).toBe(false);
    expect(isLocalWriteRequest(req({ host: "localhost:3000", "cf-connecting-ip": "1.2.3.4", "x-forwarded-host": "abc.trycloudflare.com" }))).toBe(false);
    expect(isLocalWriteRequest(req({ host: "localhost:3000", "cf-ray": "x" }))).toBe(false);
  });
});
