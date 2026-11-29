import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBrandStore } from "@/intel/brand-store";
import { FakeLlm, type LlmRequest } from "@/intel/llm";
import { parseFile } from "@/intel/markdown";
import type { Proposal } from "@/intel/types";
import { APPROVAL_PATH, GRAPH_PATH, type BrandAtom } from "@/intel/agents/onboarding";
import { renderConflicts } from "@/intel/agents/onboarding/conflicts";
import { CHANNELS, SKILL_WRITER_TASK, applyAcceptedProposal, getSkill, regenerateSkills, skillPath } from "@/intel/agents/skill-writer";

const now = () => new Date("2026-11-29T10:00:00Z");
const brand = "example";

const atom = (id: string, a: Partial<BrandAtom>): BrandAtom => ({
  id,
  pillar: "dna",
  topic: "purpose",
  kind: "fact",
  statement: "Make complex work feel simple.",
  entities: [],
  relationships: [],
  sources: ["web:example.com/about"],
  confidence: 0.8,
  stability: "slow",
  ...a,
});

const ATOMS: BrandAtom[] = [
  atom("a-purpose", {}),
  atom("a-honest", { kind: "rule", statement: "Never overpromise outcomes.", sources: ["brandbook:Values p2"], confidence: 0.9 }),
  atom("a-audience", { pillar: "strategy", topic: "audience", statement: "Serves operations teams at mid-size companies." }),
  atom("a-navy", { pillar: "identity", topic: "colors", kind: "rule", statement: "Use deep navy as the primary Brand color.", value: "#112233", sources: ["css:example.com"], confidence: 0.9 }),
  atom("a-beat", { pillar: "identity", topic: "motion", kind: "rule", statement: "Cut on the beat of the soundtrack.", sources: ["tiktok:@example"], confidence: 0.6 }),
  atom("a-voice", { pillar: "expression", topic: "voice", kind: "rule", statement: "Write short, warm sentences without jargon.", sources: ["web:example.com", "instagram:@example"], confidence: 0.7 }),
  atom("a-li", { pillar: "expression", topic: "messaging", kind: "rule", statement: "On LinkedIn, open with one concrete number.", sources: ["linkedin:example"] }),
  atom("a-atlas", { pillar: "activation", topic: "campaigns", kind: "example", statement: "The Atlas spring launch post.", sources: ["web:example.com/atlas"], stability: "fast" }),
  atom("a-rel", { pillar: "strategy", topic: "architecture", kind: "relationship", statement: "Example owns Atlas.", relationships: [{ predicate: "owns", target: "Atlas" }] }),
  atom("a-loud", { pillar: "expression", topic: "voice", kind: "rule", statement: "Shout in all caps.", sources: ["instagram:@example"] }),
];

const draft = (req: LlmRequest) => {
  const { channel } = JSON.parse((req.parts[0] as { text: string }).text);
  return { description: `How Example does ${channel}.`, steps: ["Lead with the product [src: web:example.com]", "Run brand_police at the end"] };
};

const callsFor = (llm: FakeLlm, channel: string) =>
  llm.calls.filter((c) => JSON.parse((c.parts[0] as { text: string }).text).channel === channel).length;

async function writeGraph(store: InMemoryBrandStore, atoms: BrandAtom[], generatedAt: string, approve = true) {
  const graph = await store.writeFile({
    brand,
    path: GRAPH_PATH,
    content: JSON.stringify({ version: 1, brand, brand_name: "Example", generated_at: generatedAt, atoms }),
    source: "onboarding:brand-compiler",
    author: "brand-compiler",
  });
  if (approve) {
    const record = { status: "approved", approved_at: generatedAt, approved_by: "Anna", graph_version: graph.version };
    await store.writeFile({ brand, path: APPROVAL_PATH, content: JSON.stringify(record), source: "calibration:approval", author: "Anna" });
  }
}

describe("skill-writer (approved five-pillar Brand knowledge)", () => {
  let store: InMemoryBrandStore;
  let llm: FakeLlm;

  beforeEach(async () => {
    store = new InMemoryBrandStore();
    llm = new FakeLlm({ [SKILL_WRITER_TASK]: draft });
    await store.writeFile({
      brand,
      path: "conflicts.md",
      content: renderConflicts(
        [{ id: "c1", topic: "voice", path: "expression/voice.md", question: "Loud?", status: "open", options: [
          { label: "Loud", rule: "Shout in all caps.", sources: ["instagram:@example"] },
          { label: "Calm", rule: "Stay calm.", sources: ["web:example.com"] },
        ] }],
        "2026-11-29",
      ),
      source: "onboarding",
      author: "onboarding",
    });
  });

  it("refuses to generate Skills until the current Brand graph is approved", async () => {
    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z", false);
    await expect(regenerateSkills({ store, llm, now }, brand, { source: "test" })).rejects.toThrow(/not approved/);

    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z");
    await store.writeFile({ brand, path: GRAPH_PATH, content: JSON.stringify({ version: 1, brand, brand_name: "Example", generated_at: "later", atoms: ATOMS }), source: "onboarding:brand-compiler", author: "brand-compiler" });
    await expect(regenerateSkills({ store, llm, now }, brand, { source: "test" })).rejects.toThrow(/does not match/);

    expect(llm.calls).toHaveLength(0);
    for (const channel of CHANNELS) expect(await getSkill(store, brand, channel)).toBeNull();
  });

  it("puts only channel-relevant approved knowledge in each Skill, with its Sources", async () => {
    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z");
    // Legacy Rule written by a non-human Source is not approved knowledge.
    await store.writeFile({ brand, path: "identity/imagery.md", content: "# Imagery\n\n- Use stock photos [src: web:example.com/old]\n", source: "seed", author: "fixture" });

    const results = await regenerateSkills({ store, llm, now }, brand, { source: "approval:v1" });
    expect(results.map((r) => r.channel)).toEqual([...CHANNELS]);
    const skills = Object.fromEntries(await Promise.all(CHANNELS.map(async (c) => [c, (await getSkill(store, brand, c))!.content] as const)));

    for (const channel of CHANNELS) {
      const { frontmatter, body } = parseFile(skills[channel]);
      expect(frontmatter.name).toBe(`${brand}-${channel}`);
      expect(frontmatter.knowledge_sha).toMatch(/^[0-9a-f]{16}$/);
      expect(body).toContain("### Identity");
      expect(body).toContain("Use deep navy as the primary Brand color. `#112233` [src: css:example.com]");
      expect(body).toContain("Write short, warm sentences without jargon. [src: web:example.com] [src: instagram:@example]");
      expect(body).toMatch(/## Anti-patterns \(never\)\n\n### DNA\n- Never overpromise outcomes\. \[src: brandbook:Values p2\]/);
      expect(body).toContain("## Examples");
      expect(body).toContain("The Atlas spring launch post. [src: web:example.com/atlas]");
      // DNA/Strategy facts, relationships, contested and unapproved Rules stay out.
      for (const absent of ["Make complex work feel simple", "operations teams", "Example owns Atlas", "Shout in all caps", "stock photos"]) {
        expect(body).not.toContain(absent);
      }
      expect(body.trimEnd().split("\n").at(-1)).toMatch(/^\d+\. .*brand_police/);
      expect(body.match(/brand_police/g)).toHaveLength(1);
    }

    expect(skills.linkedin).toContain("On LinkedIn, open with one concrete number. [src: linkedin:example]");
    expect(skills.tiktok).not.toContain("On LinkedIn");
    expect(skills.instagram).not.toContain("On LinkedIn");
    expect(skills.tiktok).toContain("Cut on the beat of the soundtrack. [src: tiktok:@example]");
    expect(skills.linkedin).not.toContain("Cut on the beat");
  });

  it("keeps earlier Skill Versions and skips the model when nothing relevant changed", async () => {
    await store.writeFile({ brand, path: skillPath(brand, "tiktok"), content: "# Example on TikTok\n", source: "seed", author: "fixture" });
    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z");
    await regenerateSkills({ store, llm, now }, brand, { source: "test" });
    expect((await store.history(brand, skillPath(brand, "tiktok"))).map((v) => v.content.includes("Cut on the beat"))).toEqual([false, true]);

    const calls = llm.calls.length;
    const again = await regenerateSkills({ store, llm, now: () => new Date("2026-12-01") }, brand, { source: "test" });
    expect(again.every((r) => !r.changed)).toBe(true);
    expect(llm.calls).toHaveLength(calls);
    expect(await store.history(brand, skillPath(brand, "linkedin"))).toHaveLength(1);
  });

  it("re-approving a new graph regenerates only the Skills whose knowledge changed", async () => {
    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z");
    await regenerateSkills({ store, llm, now }, brand, { source: "approval:v1" });
    const before = Object.fromEntries(await Promise.all(CHANNELS.map(async (c) => [c, (await getSkill(store, brand, c))!.version] as const)));
    llm.calls.length = 0;

    const sound = atom("a-sound", { pillar: "identity", topic: "sound", kind: "rule", statement: "Use original music, never trending audio.", sources: ["tiktok:@example"] });
    await writeGraph(store, [...ATOMS, sound], "2026-11-30T09:00:00Z");
    const results = await regenerateSkills({ store, llm, now }, brand, { source: "approval:v2" });

    expect(results.filter((r) => r.changed).map((r) => r.channel)).toEqual(["tiktok", "instagram"]);
    expect(callsFor(llm, "linkedin")).toBe(0);
    expect((await getSkill(store, brand, "linkedin"))!.version).toBe(before.linkedin);
    expect((await getSkill(store, brand, "tiktok"))!.version).toBe(before.tiktok + 1);
    expect((await getSkill(store, brand, "tiktok"))!.content).toContain("Use original music, never trending audio. [src: tiktok:@example]");
  });

  it("an accepted Proposal adds its sourced Rule and regenerates only the affected Skill", async () => {
    await writeGraph(store, ATOMS, "2026-11-29T09:00:00Z");
    await store.writeFile({ brand, path: "identity/colors.md", content: "# Colors\n\n- Use deep navy as the primary Brand color. [src: css:example.com]\n", source: "onboarding:brand-compiler", author: "brand-compiler" });
    await regenerateSkills({ store, llm, now }, brand, { source: "approval:v1" });
    const before = Object.fromEntries(await Promise.all(CHANNELS.map(async (c) => [c, (await getSkill(store, brand, c))!.version] as const)));
    const colors = (await store.readFile(brand, "identity/colors.md"))!.content;

    const proposal: Proposal = {
      id: "p1",
      brand,
      trigger: "slack",
      input: "no alcohol in any shot please",
      source: { kind: "slack", detail: "#brand 2026-11-29 Costas" },
      summary: "Add 1 rule: no alcohol",
      changes: [{ path: "identity/colors.md", content: `${colors}- No alcohol in any shot [src: slack:#brand 2026-11-29 Costas]\n` }],
      affectedSkills: [`${brand}-tiktok`],
      conflictingExemplary: [],
      status: "accepted",
      createdAt: "2026-11-29T10:00:00Z",
    };
    const result = await applyAcceptedProposal({ store, llm, now }, proposal, { author: "Costas" });

    const tiktok = (await getSkill(store, brand, "tiktok"))!;
    expect(tiktok.version).toBe(before.tiktok + 1);
    expect(tiktok.source).toBe("proposal:p1");
    expect(tiktok.content).toMatch(/## Anti-patterns \(never\)[\s\S]*- No alcohol in any shot \[src: slack:#brand 2026-11-29 Costas\]/);
    expect(parseFile(tiktok.content).frontmatter.generated_from).toContainEqual(expect.stringMatching(/^identity\/colors\.md#r-/));
    // The compiler's own copy of an approved atom is not duplicated.
    expect(tiktok.content.match(/Use deep navy/g)).toHaveLength(1);
    expect((await getSkill(store, brand, "linkedin"))!.version).toBe(before.linkedin);
    expect((await getSkill(store, brand, "instagram"))!.version).toBe(before.instagram);
    expect(result.message).toBe(`Live. Skills regenerated: ${brand}-tiktok`);
  });

  it("refuses a Proposal that is not accepted", async () => {
    await expect(
      applyAcceptedProposal({ store, llm, now }, { id: "p2", brand, status: "pending", changes: [], affectedSkills: [] } as unknown as Proposal),
    ).rejects.toThrow(/not accepted/);
  });
});
