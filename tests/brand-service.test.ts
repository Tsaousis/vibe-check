import { afterAll, describe, expect, it } from "vitest";
import { recordProposal } from "@/brand-service";
import { buildChanges } from "@/brand-service/propose";
import { withRules } from "@/brand-service/skills";
import { decideEdit } from "@/slack/flow";
import { curatorLlm, testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
afterAll(() => store.close());

/** brand-service whose Curator always returns these Rules (no taste when empty). */
function curatorService(rules: { text: string; path: string }[], affectedSkills: string[] = []) {
  return testService(store, curatorLlm({ rules, affectedSkills }));
}

describe("brand-service", () => {
  it("propose → accept writes a new Version and regenerates the affected Skills", async () => {
    const brand = uniqueBrand();
    await store.writeFile({
      brand,
      path: "identity/imagery.md",
      content: "---\nhow_to_use: Follow for photos.\nconfidence: high\nupdated: 2026-11-28\n---\n\n# Imagery\n\n## Rules\n\n- Use natural daylight. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "fixture",
    });
    await store.writeFile({ brand, path: "skills/arbio-tiktok/SKILL.md", content: "---\nname: arbio-tiktok\n---\n", source: "seed", author: "fixture" });

    const curated = curatorService([{ text: "Never show guests' faces", path: "identity/imagery.md" }], ["skills/arbio-tiktok/SKILL.md"]);
    const proposal = await curated.propose(brand, "slack", {
      text: "Never show guests' faces",
      source: { kind: "slack", detail: "Anna · #brand" },
    });
    if (!proposal) throw new Error("expected a Proposal");

    expect(proposal.status).toBe("pending");
    expect(proposal.trigger).toBe("slack");
    expect(proposal.changes).toHaveLength(1);
    expect(proposal.changes[0].baseVersion).toBe(1);
    expect(proposal.affectedSkills).toEqual(["skills/arbio-tiktok/SKILL.md"]);
    // Pending Proposal must not mutate the File yet.
    expect((await store.readFile(brand, "identity/imagery.md"))?.version).toBe(1);

    const { written, regeneratedSkills } = await curated.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(written.map((v) => [v.path, v.version])).toEqual([["identity/imagery.md", 2], ["skills/arbio-tiktok/SKILL.md", 2]]);
    expect(regeneratedSkills).toEqual(["skills/arbio-tiktok/SKILL.md"]);

    const updated = await store.readFile(brand, "identity/imagery.md");
    expect(updated?.content).toContain("Never show guests' faces [src: slack:Anna · #brand]");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
    await expect(curated.accept(brand, proposal.id)).rejects.toThrow(/already accepted/);
  });

  it("propose resolves to null when the Curator finds no taste", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "# Tone\n", source: "seed", author: "fixture" });
    const proposal = await curatorService([]).propose(brand, "client_agent", {
      text: "lunch at noon?",
      source: { kind: "human", detail: "claude" },
    });
    expect(proposal).toBeNull();
    expect(await store.listProposals(brand)).toEqual([]);
  });

  it("propose → accept with Rule edits applies the edited text", async () => {
    const brand = uniqueBrand();
    await store.writeFile({
      brand,
      path: "voice/tone.md",
      content: "---\nupdated: 2026-11-28\n---\n\n# Tone\n\n## Rules\n\n- Plain English. [src: web:https://arbio.com]\n",
      source: "seed",
      author: "fixture",
    });

    const curated = curatorService([{ text: "Never use exclamation marks", path: "voice/tone.md" }]);
    const proposal = await curated.propose(brand, "studio", {
      text: "Never use exclamation marks",
      source: { kind: "studio", detail: "output-42" },
    });
    if (!proposal) throw new Error("expected a Proposal");

    const { written } = await curated.accept(brand, proposal.id, {
      decidedBy: "Head of Brand",
      edits: { rules: [{ ...proposal.rules[0], text: "Avoid exclamation marks in headlines" }] },
    });

    expect(written[0].version).toBe(2);
    const updated = await store.readFile(brand, "voice/tone.md");
    expect(updated?.content).toContain("Avoid exclamation marks in headlines");
    expect(updated?.content).not.toContain("Never use exclamation marks");
  });

  it("accept refuses edits that write Files outside the Proposal", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });
    await store.writeFile({ brand, path: "identity/colors.md", content: "c1", source: "seed", author: "fixture" });
    const proposal = await recordProposal(store, {
      brand,
      trigger: "client_agent",
      summary: "x",
      rules: [{ text: "Plain words", path: "voice/tone.md", sources: [{ kind: "human", detail: "claude" }] }],
      changes: [{ path: "voice/tone.md", content: "v2", baseVersion: 1 }],
      affectedSkills: [],
      conflictingExemplary: [],
      source: { kind: "human", detail: "claude" },
    });

    await expect(
      service.accept(brand, proposal.id, { edits: { changes: [{ path: "identity/colors.md", content: "pwned" }] } }),
    ).rejects.toThrow(/Invalid edit: identity\/colors\.md is not part of Proposal/);
    await expect(
      service.accept(brand, proposal.id, { edits: { rules: [{ text: "pwned", path: "identity/colors.md", sources: [] }] } }),
    ).rejects.toThrow(/Invalid edit/);
    expect((await store.readFile(brand, "identity/colors.md"))?.content).toBe("c1");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("pending");

    const { written } = await service.accept(brand, proposal.id, { edits: { changes: [{ path: "voice/tone.md", content: "v2 edited", baseVersion: 99 }] } });
    expect(written.map((v) => [v.path, v.content])).toEqual([["voice/tone.md", "v2 edited"]]);
  });

  it("propose → reject leaves the File unchanged and refuses a second decision", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });
    const proposal = await curatorService([{ text: "Write only in lowercase", path: "voice/tone.md" }]).propose(brand, "reference", {
      text: "Write only in lowercase",
      source: { kind: "ref", detail: "aesop" },
    });
    if (!proposal) throw new Error("expected a Proposal");

    const rejected = await service.reject(brand, proposal.id, { decidedBy: "Head of Brand", reason: "not us" });
    expect(rejected.status).toBe("rejected");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("rejected");
    expect((await store.readFile(brand, "voice/tone.md"))?.content).toBe("v1");
    await expect(service.reject(brand, proposal.id)).rejects.toThrow(/already rejected/);
    await expect(service.accept(brand, proposal.id)).rejects.toThrow(/already rejected/);
  });

  it("accepting a recorded Proposal writes a new Version and records the decision", async () => {
    const brand = uniqueBrand();
    await store.writeFile({ brand, path: "voice/tone.md", content: "v1", source: "seed", author: "fixture" });
    const proposal = await recordProposal(store, {
      brand,
      trigger: "slack",
      summary: "Add rule: no faces",
      rules: [{ text: "Never show guests' faces", sources: [{ kind: "slack", detail: "#brand/123" }] }],
      changes: [{ path: "voice/tone.md", content: "v1\n- Never show guests' faces [src: slack:#brand/123]", baseVersion: 1 }],
      affectedSkills: [],
      conflictingExemplary: [],
      source: { kind: "slack", detail: "#brand/123" },
    });
    expect((await store.listProposals(brand, { status: "pending" })).map((p) => p.id)).toEqual([proposal.id]);

    const { written } = await service.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    expect(written.map((v) => v.version)).toEqual([2]);
    expect((await store.readFile(brand, "voice/tone.md"))?.content).toContain("Never show guests' faces");
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
    await expect(service.accept(brand, proposal.id)).rejects.toThrow(/already accepted/);
    await expect(service.reject(brand, proposal.id)).rejects.toThrow(/already accepted/);
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
  });

  it("an edited Proposal still replaces the Rule the original replaced", async () => {
    const brand = uniqueBrand();
    const source = { kind: "slack" as const, detail: "@costo 2026-11-28" };
    await store.writeFile({ brand, path: "voice/tone.md", content: "# Tone\n\n## Rules\n\n- Faces are fine with consent. [src: web:x]\n", source: "seed", author: "fixture" });
    const rules = [{ text: "Never show guests' faces.", path: "voice/tone.md", sources: [source] }];
    const replaces = { "Never show guests' faces.": "Faces are fine with consent." };
    const proposal = await recordProposal(store, {
      brand,
      trigger: "slack",
      summary: "No faces",
      rules,
      changes: await buildChanges(store, brand, rules, replaces),
      affectedSkills: [],
      conflictingExemplary: [],
      source,
      context: { replaces },
    });
    await decideEdit(service, brand, proposal, ["Never show guests' faces, not even blurred."], "costo");
    const tone = (await store.readFile(brand, "voice/tone.md"))!.content;
    expect(tone).toContain("Never show guests' faces, not even blurred.");
    expect(tone).not.toContain("Faces are fine with consent.");
    expect((await store.getProposal(brand, proposal.id))?.context?.replaces).toEqual({ "Never show guests' faces, not even blurred.": "Faces are fine with consent." });
  });

  it("Skill rules go before the steps and drop the Rules they replace", () => {
    const skill = "---\nname: x\n---\n\n# Arbio on LinkedIn\n\n1. Write.\n2. Call `brand_police`.\n";
    const once = withRules(skill, ["- Faces are fine with consent. [src: web:x]"]);
    expect(once.indexOf("## Brand rules (always)")).toBeLessThan(once.indexOf("1. Write."));
    expect(once.indexOf("# Arbio on LinkedIn")).toBeLessThan(once.indexOf("## Brand rules (always)"));
    const twice = withRules(once, ["- Never show guests' faces. [src: slack:@costo 2026-11-28]"], ["Faces are fine with consent."]);
    expect(twice).toContain("Never show guests' faces.");
    expect(twice).not.toContain("Faces are fine with consent.");
    expect(twice.match(/## Brand rules/g)).toHaveLength(1);
  });
});
