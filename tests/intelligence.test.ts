import { afterAll, describe, expect, it } from "vitest";
import type { Llm } from "@/ai";
import { createBrandService } from "@/brand-service";
import { renderConflicts } from "@/intel/agents/onboarding/conflicts";
import { JUDGE_TASK } from "@/intel/brand-police";
import { seedFromDir } from "@/intel/brand-store";
import { fromPlatformStore } from "@/intel/brand-store/adapter";
import { brandPoliceTool } from "@/mcp/tools/brand-police";
import type { AccessPrincipal } from "@/lib/access-control";
import { getResearch } from "@/ai";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());

/** Platform Llm answering by task name, like the agents' recorded fixtures. */
const fakeLlm = (answers: Record<string, unknown>): Llm => ({
  async generate(req) {
    if (!req.task || !(req.task in answers)) throw new Error(`no fixture for task "${req.task}"`);
    const a = answers[req.task];
    return typeof a === "string" ? a : JSON.stringify(a);
  },
});

async function arbio() {
  const brand = uniqueBrand("arbio");
  await seedFromDir(fromPlatformStore(store), brand, "tests/fixtures/brands/arbio");
  return brand;
}

const POST = "New in Kreuzberg: twelve apartments, fully managed.\n\nOwners earn more, guests feel at home. Calm, simple, done for you.";

describe("brand-service intelligence on ClickHouse", () => {
  it("police passes an on-brand post and logs one Retrieval event", async () => {
    const brand = await arbio();
    const service = createBrandService({ store, llm: fakeLlm({ [JUDGE_TASK]: { score: 88, issues: [] } }), research: getResearch() });
    const v = await service.police(brand, "linkedin", { type: "text", text: POST }, { client: "claude-desktop" });
    expect(v).toEqual({ score: 88, verdict: "pass", issues: [] });
    const events = await store.listEvents(brand, { tool: "brand_police" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ client: "claude-desktop", score: 88 });
  });

  it("police fails a banned word with the Rule, File, Source and fix", async () => {
    const brand = await arbio();
    const service = createBrandService({ store, llm: fakeLlm({ [JUDGE_TASK]: { score: 90, issues: [] } }), research: getResearch() });
    const v = await service.police(brand, "linkedin", { type: "text", text: POST.replace("fully managed", "a cheap deal") });
    expect(v.verdict).toBe("fail");
    expect(v.issues).toContainEqual(expect.objectContaining({ path: "voice/tone.md", severity: "hard", source: "[src: brandbook:Arbio voice v2]" }));
  });

  it("the brand_police MCP tool returns the Verdict and leaves logging to the MCP server", async () => {
    const brand = await arbio();
    const service = createBrandService({ store, llm: fakeLlm({ [JUDGE_TASK]: { score: 70, issues: [] } }), research: getResearch() });
    const principal: AccessPrincipal = { subject: "test", name: "Test owner", role: "owner", kind: "user", scopes: [] };
    const out = await brandPoliceTool.handler({ kind: "linkedin", text: POST }, { brand, store, service, client: "claude-desktop", principal });
    expect(out.score).toBe(70);
    expect(out.summary).toBe("needs_human 70: 0 hard, 0 soft");
    expect(JSON.parse((out.result.content[0] as { text: string }).text)).toMatchObject({ verdict: "needs_human" });
    expect(await store.listEvents(brand, { tool: "brand_police" })).toHaveLength(0);

    const bad = await brandPoliceTool.handler({ kind: "linkedin", text: POST, url: "https://example.com/a.png" }, { brand, store, service, client: "x", principal });
    expect(bad.result.isError).toBe(true);
  });

  it("answerConflict writes the chosen Rule with a human Source and settles the Conflict", async () => {
    const brand = await arbio();
    const service = createBrandService({ store, llm: fakeLlm({}), research: getResearch() });
    await store.writeFile({
      brand,
      path: "conflicts.md",
      source: "onboarding",
      author: "onboarding-agent",
      content: renderConflicts(
        [
          {
            id: "c1",
            topic: "Faces",
            path: "identity/imagery.md",
            question: "Instagram shows guests' faces, but the brand book says no faces. Which is intentional?",
            options: [
              { label: "No faces", rule: "Never show guests' faces", sources: ["brandbook:Arbio imagery"] },
              { label: "Faces are fine", rule: "Guests' faces may appear", sources: ["instagram:arbio"] },
            ],
            status: "open",
          },
        ],
        "2026-11-29",
      ),
    });
    const written = await service.answerConflict(brand, { questionId: "c1", optionId: "1" });
    expect(written.map((f) => f.path)).toEqual(["identity/imagery.md", "conflicts.md"]);
    expect(written[0].content).toMatch(/- Never show guests' faces \[src: human:head-of-brand\] \[src: brandbook:Arbio imagery\]/);
    expect(written[1].content).toMatch(/c1 · Faces \(resolved\)/);
    await expect(service.answerConflict(brand, { questionId: "c1", optionId: "1" })).rejects.toThrow(/already resolved/);
  });

  it("accept regenerates Skills, falling back to the rule-section writer when the model is down", async () => {
    const brand = await arbio();
    const service = createBrandService({ store, llm: fakeLlm({}), research: getResearch() });
    const skill = `skills/${brand}-tiktok/SKILL.md`;
    await store.writeFile({ brand, path: skill, content: "---\nname: tiktok\n---\n# TikTok\n", source: "seed", author: "seed" });
    const { recordProposal } = await import("@/brand-service");
    const p = await recordProposal(store, {
      brand,
      trigger: "slack",
      summary: "Add rule: no faces",
      rules: [{ text: "Never show guests' faces", sources: [{ kind: "slack", detail: "#marketing" }], path: "identity/imagery.md" }],
      changes: [{ path: "identity/imagery.md", content: "# Imagery\n\n- Never show guests' faces [src: slack:#marketing]\n" }],
      affectedSkills: [skill],
      conflictingExemplary: [],
      source: { kind: "slack", detail: "#marketing" },
    });
    const res = await service.accept(brand, p.id, { decidedBy: "costas" });
    expect(res.regeneratedSkills).toEqual([skill]);
    expect((await store.readFile(brand, skill))!.content).toMatch(/Never show guests' faces/);
  });
});
