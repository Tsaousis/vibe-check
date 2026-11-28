import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { FakeLlm } from "@/intel/llm";
import type { LlmRequest } from "@/intel/llm";
import { JUDGE_TASK, VISION_TASK, police } from "@/intel/brand-police";
import { loadBrandRules } from "./rules";

const BRAND = "arbio";
process.env.BRAND_POLICE_FILE_ROOTS = tmpdir();
let store: InMemoryBrandStore;

const png = (hex: string, w = 360, h = 640) =>
  sharp({ create: { width: w, height: h, channels: 3, background: hex } }).png().toBuffer();
const images = async (...hexes: string[]) => ({
  type: "images" as const,
  images: await Promise.all(hexes.map(async (h) => ({ base64: (await png(h)).toString("base64"), mime: "image/png" }))),
});

type Violation = { rule_id: string; where: string; evidence: string; fix: string };
const fake = (o: { score?: number; violations?: Violation[]; texts?: { where: string; text: string }[] } = {}) =>
  new FakeLlm({
    [JUDGE_TASK]: { score: o.score ?? 88, issues: [] },
    [VISION_TASK]: { violations: o.violations ?? [], texts: o.texts ?? [] },
  });
const ruleId = async (startsWith: string) => (await loadBrandRules(store, BRAND)).rules.find((r) => r.rule.startsWith(startsWith))!.id;
const imagesSent = (llm: FakeLlm, task: string) =>
  llm.calls.filter((c) => c.task === task).flatMap((c: LlmRequest) => c.parts.filter((p) => "inlineData" in p)).length;

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
function mp4(color: string, seconds = 3): string {
  const file = join(mkdtempSync(join(tmpdir(), "bp-test-")), "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=${color}:s=180x320:d=${seconds}`, "-pix_fmt", "yuv420p", "-y", file]);
  return file;
}

beforeEach(async () => {
  store = new InMemoryBrandStore();
  await seedFromDir(store, BRAND, "tests/fixtures/brands/arbio");
  await store.writeFile({
    brand: BRAND,
    path: "identity/motion.md",
    content: "---\nhow_to_use: Timing for every video.\nconfidence: 0.7\nupdated: 2026-11-29\n---\n- TikTok hook within the first 1.5 s [src: tiktok:@arbio]\n",
    source: "test",
    author: "test",
  });
});

describe("brand-police, visual path: images", () => {
  it("passes a frame in Brand colours with on-brand on-screen text", async () => {
    const llm = fake({ texts: [{ where: "image 1", text: "New in Kreuzberg" }] });
    const v = await police(store, llm, BRAND, { kind: "image", content: await images("#F7F5F0", "#0B1F3A") });
    expect(v).toEqual({ score: 88, verdict: "pass", issues: [] });
    expect(imagesSent(llm, VISION_TASK)).toBe(2);
  });

  it("fails an off-palette colour (ΔE > 10), citing the colour Rule and the nearest Brand colour", async () => {
    const v = await police(store, fake(), BRAND, { kind: "image", content: await images("#2E8B57") });
    expect(v.verdict).toBe("fail");
    const issue = v.issues.find((i) => i.path === "identity/colors.md");
    expect(issue).toMatchObject({ severity: "hard", source: expect.stringMatching(/^\[src: (css|web):/) });
    expect(issue!.fix).toMatch(/#2E8B57|#2[DE]8[AB]5[67]/i);
    expect(issue!.fix).toMatch(/#0B1F3A|#F7F5F0|#FF6B4A/);
  });

  it("fails a banned element the vision pass sees (guests' faces)", async () => {
    const id = await ruleId("Never show guests' faces");
    const llm = fake({ violations: [{ rule_id: id, where: "image 1", evidence: "a guest's face is visible", fix: "Crop or replace the shot with an empty room." }] });
    const v = await police(store, llm, BRAND, { kind: "instagram", content: await images("#F7F5F0") });
    expect(v.verdict).toBe("fail");
    expect(v.issues).toContainEqual(
      expect.objectContaining({ rule: "Never show guests' faces", path: "identity/imagery.md", source: "[src: slack:#brand 2026-11-28 Jamil]", severity: "hard" }),
    );
  });

  it("runs the text Rules on on-screen text", async () => {
    const llm = fake({ texts: [{ where: "image 1", text: "Book Your Dream Stay!!" }] });
    const v = await police(store, llm, BRAND, { kind: "image", content: await images("#F7F5F0") });
    expect(v.verdict).toBe("fail");
    expect(v.issues.map((i) => i.rule)).toEqual(
      expect.arrayContaining(['Never use "!!" or more than one exclamation mark', "Sentence case in headlines and captions"]),
    );
  });

  it("reads https URLs and rejects anything else", async () => {
    const bytes = await png("#0B1F3A");
    const fetch = (async () => new Response(new Uint8Array(bytes), { status: 200 })) as unknown as typeof globalThis.fetch;
    const v = await police(store, fake(), BRAND, { kind: "image", content: { type: "url", url: "https://cdn.example.com/a.png" } }, { media: { fetch, assertUrl: async () => {} } });
    expect(v.verdict).toBe("pass");
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "url", url: "http://example.com/a.png" } })).rejects.toThrow(/https/);
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "file", path: "/etc/passwd" } })).rejects.toThrow(/unsupported/);
  });

  it("refuses private addresses, including after a redirect", async () => {
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "url", url: "https://169.254.169.254/a.png" } })).rejects.toThrow(/not allowed/);
    const hops: string[] = [];
    const fetch = (async (u: string) => {
      hops.push(String(u));
      return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/a.png" } });
    }) as unknown as typeof globalThis.fetch;
    const assertUrl = async (u: string) => {
      if (new URL(u).hostname === "127.0.0.1") throw new Error("private");
    };
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "url", url: "https://cdn.example.com/a.png" } }, { media: { fetch, assertUrl } })).rejects.toThrow(/not allowed/);
    expect(hops).toEqual(["https://cdn.example.com/a.png"]);
  });

  it("refuses local files outside the allowed folders", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "bp-test-")), "a.png");
    writeFileSync(file, await png("#F7F5F0"));
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "file", path: file } }, { media: { fileRoots: [join(tmpdir(), "nope-allowed")] } })).rejects.toThrow(/not found in the allowed folders/);
    await expect(police(store, fake(), BRAND, { kind: "image", content: { type: "file", path: "/nope/missing.png" } }, { media: { fileRoots: [join(tmpdir(), "nope-allowed")] } })).rejects.toThrow(/not found in the allowed folders/);
  });

  it("reads a local image file", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "bp-test-")), "a.png");
    writeFileSync(file, await png("#F7F5F0"));
    const v = await police(store, fake(), BRAND, { kind: "image", content: { type: "file", path: file } });
    expect(v.verdict).toBe("pass");
  });
});

describe.skipIf(!hasFfmpeg)("brand-police, visual path: TikTok MP4", () => {
  it("samples about six frames from an MP4 and passes an on-palette video", async () => {
    const llm = fake();
    const v = await police(store, llm, BRAND, { kind: "tiktok", content: { type: "file", path: mp4("0x0B1F3A") }, client: "claude-desktop" });
    expect(v.verdict).toBe("pass");
    expect(imagesSent(llm, VISION_TASK)).toBe(6);
    expect((await store.events(BRAND)).at(-1)).toMatchObject({ tool: "brand_police", score: 88, client: "claude-desktop" });
  });

  it("fails an off-palette MP4, naming the frame", async () => {
    const v = await police(store, fake(), BRAND, { kind: "tiktok", content: { type: "file", path: mp4("0x2E8B57") } });
    expect(v.verdict).toBe("fail");
    expect(v.issues.find((i) => i.path === "identity/colors.md")?.fix).toMatch(/^frame 1 \(/);
  });
});

describe("brand-police, visual path: scene spec", () => {
  const v1 = {
    fps: 30,
    durationInFrames: 450,
    scenes: [
      { from: 0, background: "#000000", image: "logo intro" },
      { from: 90, role: "hook", caption: "Discover Your Dream Kreuzberg Home", fontFamily: "Comic Sans MS", color: "#FFFFFF" },
      { from: 240, caption: "Twelve apartments, fully managed", fontFamily: "Inter, sans-serif", color: "#F7F5F0" },
    ],
  };
  const v2 = {
    fps: 30,
    durationInFrames: 450,
    scenes: [
      { from: 0, role: "hook", caption: "New in Kreuzberg", fontFamily: "Inter", background: "#0B1F3A", color: "#F7F5F0" },
      { from: 120, caption: "Twelve apartments, fully managed", fontFamily: "Inter, sans-serif", color: "#F7F5F0", accent: "#FF6B4A" },
    ],
  };

  it("fails v1 with concrete fixes for colour, font, hook timing and caption case, then passes the fixed v2", async () => {
    const first = await police(store, fake(), BRAND, { kind: "tiktok", content: { type: "scene", spec: v1 } });
    expect(first.verdict).toBe("fail");
    const byPath = (p: string) => first.issues.filter((i) => i.path === p && i.severity === "hard");
    expect(byPath("identity/colors.md")[0].fix).toContain("#000000");
    expect(byPath("identity/typography.md")[0].fix).toMatch(/Comic Sans MS.*Inter/);
    expect(byPath("identity/motion.md")[0]).toMatchObject({ source: "[src: tiktok:@arbio]", fix: expect.stringContaining("3.0 s") });
    expect(byPath("voice/tone.md").map((i) => i.rule)).toContain("Sentence case in headlines and captions");

    const second = await police(store, fake(), BRAND, { kind: "tiktok", content: { type: "scene", spec: v2 } });
    expect(second).toEqual({ score: 88, verdict: "pass", issues: [] });
  });

  it("fails the same v2 once a Slack Rule lands that the video breaks", async () => {
    const imagery = (await store.readFile(BRAND, "identity/imagery.md"))!;
    await store.writeFile({
      brand: BRAND,
      path: "identity/imagery.md",
      content: `${imagery.content.trimEnd()}\n- No alcohol in any shot [src: slack:#brand 2026-11-29 Costas]\n`,
      source: "proposal:p2",
      author: "curator",
    });
    const id = await ruleId("No alcohol");
    const spec = { ...v2, scenes: [...v2.scenes, { from: 300, image: "two glasses of wine on the balcony" }] };
    const llm = fake({ violations: [{ rule_id: id, where: "scene 3", evidence: "wine glasses", fix: "Replace with a coffee cup or an empty balcony." }] });
    const v = await police(store, llm, BRAND, { kind: "tiktok", content: { type: "scene", spec } });
    expect(v.verdict).toBe("fail");
    expect(v.issues).toContainEqual(
      expect.objectContaining({ rule: "No alcohol in any shot", source: "[src: slack:#brand 2026-11-29 Costas]", severity: "hard" }),
    );
  });
});
