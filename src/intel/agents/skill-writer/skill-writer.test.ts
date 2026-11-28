import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBrandStore, seedFromDir } from "@/intel/brand-store";
import { FakeLlm, type LlmRequest } from "@/intel/llm";
import { parseFile } from "@/intel/markdown";
import type { Proposal } from "@/intel/types";
import {
  CHANNELS,
  SKILL_WRITER_TASK,
  applyAcceptedProposal,
  getSkill,
  regenerateSkills,
  skillPath,
} from "@/intel/agents/skill-writer";

const now = () => new Date("2026-11-29T10:00:00Z");

// Recorded-style fixture: a channel-specific draft, including a stray brand-police step the writer must not duplicate.
const draft = (req: LlmRequest) => {
  const { channel } = JSON.parse((req.parts[0] as { text: string }).text);
  return {
    description: `How Arbio does ${channel}. Combine with your own Creation skill.`,
    steps: [
      `Open with a bright, natural-light interior [src: instagram:@arbio]`,
      `Sentence-case captions in Inter [src: web:arbio.com/en]`,
      `Run brand_police at the end`,
    ],
  };
};

function slackProposal(imagery: string): Proposal {
  return {
    id: "p1",
    brand: "arbio",
    trigger: "slack",
    input: "no alcohol in any shot please",
    source: { kind: "slack", detail: "#brand 2026-11-29 Costas" },
    summary: "Add 1 rule: no alcohol",
    changes: [
      {
        path: "identity/imagery.md",
        content: `${imagery.trimEnd()}\n- No alcohol in any shot [src: slack:#brand 2026-11-29 Costas]\n`,
      },
    ],
    affectedSkills: ["arbio-tiktok"],
    conflictingExemplary: [],
    status: "accepted",
    createdAt: "2026-11-29T10:00:00Z",
  };
}

describe("skill-writer", () => {
  let store: InMemoryBrandStore;
  let llm: FakeLlm;

  beforeEach(async () => {
    store = new InMemoryBrandStore();
    await seedFromDir(store, "arbio", "tests/fixtures/brands/arbio");
    llm = new FakeLlm({ [SKILL_WRITER_TASK]: draft });
  });

  it("generates a sourced Agent Skill per channel that ends with brand_police", async () => {
    const results = await regenerateSkills({ store, llm, now }, "arbio", { source: "test" });
    expect(results.map((r) => r.channel)).toEqual([...CHANNELS]);

    for (const channel of CHANNELS) {
      const skill = await getSkill(store, "arbio", channel);
      expect(skill?.path).toBe(skillPath("arbio", channel));
      const { frontmatter, body } = parseFile(skill!.content);
      expect(frontmatter.name).toBe(`arbio-${channel}`);
      expect(frontmatter.description).toContain(channel);
      expect(frontmatter.how_to_use).toMatch(/brand_police/);

      // Rules, References and Exemplary work reach the Skill with their Sources.
      expect(body).toContain("Never show guests' faces [src: slack:#brand 2026-11-28 Jamil]");
      expect(body).toContain('Banned words: "cheap", "deal", "hustle" [src: brandbook:Arbio voice v2]');
      expect(body).toContain("[src: ref:aesop.com]");
      expect(body).toContain("exemplary/linkedin-kreuzberg.md");

      const lastLine = body.trimEnd().split("\n").at(-1)!;
      expect(lastLine).toMatch(/^\d+\. .*brand_police/);
      expect(body.match(/brand_police/g)).toHaveLength(1);
    }
  });

  it("keeps the fixture Skill as history and writes a new Version (append-only)", async () => {
    await regenerateSkills({ store, llm, now }, "arbio", { channels: ["tiktok"], source: "test" });
    const history = await store.history("arbio", skillPath("arbio", "tiktok"));
    expect(history.map((v) => v.version)).toEqual([1, 2]);
    expect(history[0].content).toContain("# Arbio on TikTok");
  });

  it("does not write a new Version when nothing changed", async () => {
    await regenerateSkills({ store, llm, now }, "arbio", { source: "test" });
    const again = await regenerateSkills({ store, llm, now: () => new Date("2026-12-01") }, "arbio", { source: "test" });
    expect(again.every((r) => !r.changed)).toBe(true);
    expect(await store.history("arbio", skillPath("arbio", "linkedin"))).toHaveLength(1);
  });

  it("accepting a Slack Proposal writes the Rule Version and regenerates only the affected Skill", async () => {
    await regenerateSkills({ store, llm, now }, "arbio", { source: "test" });
    const before = {
      linkedin: (await getSkill(store, "arbio", "linkedin"))!.version,
      instagram: (await getSkill(store, "arbio", "instagram"))!.version,
      tiktok: (await getSkill(store, "arbio", "tiktok"))!.version,
    };
    const imagery = (await store.readFile("arbio", "identity/imagery.md"))!.content;

    const result = await applyAcceptedProposal({ store, llm, now }, slackProposal(imagery), { author: "Costas" });

    const rule = (await store.history("arbio", "identity/imagery.md")).at(-1)!;
    expect(rule.version).toBe(2);
    expect(rule.source).toBe("proposal:p1");
    expect(rule.content).toContain("No alcohol in any shot");
    expect((await store.readFile("arbio", "identity/imagery.md", 1))!.content).toBe(imagery);

    const tiktok = (await getSkill(store, "arbio", "tiktok"))!;
    expect(tiktok.version).toBe(before.tiktok + 1);
    expect(tiktok.source).toBe("proposal:p1");
    expect(tiktok.content).toContain("No alcohol in any shot [src: slack:#brand 2026-11-29 Costas]");
    expect(parseFile(tiktok.content).frontmatter.generated_from).toContain("identity/imagery.md@v2");

    expect((await getSkill(store, "arbio", "linkedin"))!.version).toBe(before.linkedin);
    expect((await getSkill(store, "arbio", "instagram"))!.version).toBe(before.instagram);
    expect(result.skills.map((s) => s.name)).toEqual(["arbio-tiktok"]);
    expect(result.message).toBe("Live. Skills regenerated: arbio-tiktok");
  });

  it("regenerates every channel when the Proposal names no affected Skills", async () => {
    const imagery = (await store.readFile("arbio", "identity/imagery.md"))!.content;
    const result = await applyAcceptedProposal({ store, llm, now }, { ...slackProposal(imagery), affectedSkills: [] });
    expect(result.skills.map((s) => s.channel)).toEqual([...CHANNELS]);
  });

  it("refuses a Proposal that is not accepted", async () => {
    const imagery = (await store.readFile("arbio", "identity/imagery.md"))!.content;
    await expect(
      applyAcceptedProposal({ store, llm, now }, { ...slackProposal(imagery), status: "pending" }),
    ).rejects.toThrow(/not accepted/);
    expect(await store.history("arbio", "identity/imagery.md")).toHaveLength(1);
  });
});
