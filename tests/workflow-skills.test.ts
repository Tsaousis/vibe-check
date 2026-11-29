import { afterAll, describe, expect, it, vi } from "vitest";
import {
  assertWorkflow,
  getWorkflowSkill,
  listWorkflowSkills,
  saveWorkflowSkill,
  workflowSkillPath,
} from "@/brand-service/workflow-skills";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());

describe("workflow Skill library", () => {
  it("uses workflow paths rather than Brand pillar paths", () => {
    expect(assertWorkflow("Marketing/Create-Campaign")).toBe("marketing/create-campaign");
    expect(workflowSkillPath("identity/review-visual")).toBe("skills/identity/review-visual/SKILL.md");
    expect(() => assertWorkflow("identity")).toThrow(/2–4/);
    expect(() => assertWorkflow("../identity/review")).toThrow(/2–4/);
  });

  it("stores customer-authored Skills as immutable File Versions", async () => {
    const brand = uniqueBrand();
    const first = await saveWorkflowSkill(store, brand, {
      workflow: "marketing/create-campaign",
      content: "# Create a campaign\n\n1. Read the brief.",
      description: "Plan an approved marketing campaign.",
      author: "Brand team",
    });
    const second = await saveWorkflowSkill(store, brand, {
      workflow: "marketing/create-campaign",
      content: "# Create a campaign\n\n1. Read the brief.\n2. Call Brand Police.",
      description: "Plan an approved marketing campaign.",
      author: "Brand team",
    });

    expect(first.version.version).toBe(1);
    expect(second.version.version).toBe(2);
    expect((await store.fileHistory(brand, first.skill.path)).map((version) => version.version)).toEqual([2, 1]);
    expect(first.skill.origin).toBe("customer");
  });

  it("imports a public GitHub SKILL.md and preserves its source", async () => {
    const brand = uniqueBrand();
    const fetcher = vi.fn(async () => new Response("---\nname: launch\ndescription: Launch a product.\n---\n# Launch\n"));
    const result = await saveWorkflowSkill(
      store,
      brand,
      {
        workflow: "marketing/launch-product",
        url: "https://github.com/acme/skills/blob/main/launch/SKILL.md",
      },
      fetcher as typeof fetch,
    );

    expect(fetcher).toHaveBeenCalledWith(
      new URL("https://raw.githubusercontent.com/acme/skills/main/launch/SKILL.md"),
      { redirect: "error" },
    );
    expect(result.skill.origin).toBe("imported");
    expect(result.skill.source).toContain("github.com/acme/skills");
  });

  it("rejects non-GitHub imports and Skills without descriptions", async () => {
    const brand = uniqueBrand();
    await expect(
      saveWorkflowSkill(store, brand, {
        workflow: "social/create-post",
        url: "https://example.com/SKILL.md",
      }),
    ).rejects.toThrow(/GitHub/);
    await expect(
      saveWorkflowSkill(store, brand, {
        workflow: "social/create-post",
        content: "# Create a post",
      }),
    ).rejects.toThrow(/description/);
  });

  it("lists and resolves legacy generated channel Skills as workflows", async () => {
    const brand = uniqueBrand();
    await store.writeFile({
      brand,
      path: `skills/${brand}-tiktok/SKILL.md`,
      content: `---\nname: ${brand}-tiktok\ndescription: Create a TikTok.\n---\n# TikTok\n`,
      source: "brand-compiler",
      author: "skill-writer",
    });

    expect(await listWorkflowSkills(store, brand)).toEqual([
      expect.objectContaining({
        workflow: "social/create-tiktok",
        origin: "generated",
      }),
    ]);
    expect((await getWorkflowSkill(store, brand, "social/create-tiktok"))?.path).toBe(
      `skills/${brand}-tiktok/SKILL.md`,
    );
  });
});
