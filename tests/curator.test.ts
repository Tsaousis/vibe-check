import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BrandStore } from "@/brand-store";
import { handleMessage, decideEdit, decideNo, decideYes, type SlackMessage } from "@/slack/flow";
import { editedTexts, editModal } from "@/slack/blocks";
import { sanitize } from "@/agents/curator";
import { startMcpHttpServer, testService, testStore, uniqueBrand } from "./helpers";

const store = testStore();
const service = testService(store);
let http: Awaited<ReturnType<typeof startMcpHttpServer>>;
beforeAll(async () => {
  http = await startMcpHttpServer(store);
});
afterAll(async () => {
  await http?.close();
  await store.close();
});

const BOT = "U0VIBE";
const MENTION = `<@${BOT}> bro, we don't do it this way. No faces of guests, and no alcohol. Ever.`;
const UNTAGGED = "Heads up team: from now on we never show guests' faces in our content. Staff from behind or hands only.";
const SMALL_TALK = "Anyone up for lunch at the canal place today? I'm starving and the coffee machine is broken again.";
const watched = { isWatched: (c: string) => c === "marketing" };

/** Copies the Arbio fixture Brand home into a fresh Brand id (prompts stay identical, so recordings replay). */
async function seedArbioAs(s: BrandStore, brand: string) {
  const root = path.resolve("fixtures/brands/arbio/files");
  const walk = async (dir: string): Promise<string[]> =>
    (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])))).flat();
  for (const full of (await walk(root)).sort()) {
    await s.writeFile({ brand, path: path.relative(root, full).split(path.sep).join("/"), content: await readFile(full, "utf8"), source: "seed", author: "fixture" });
  }
}

function msg(brand: string, text: string, channelName = "marketing"): SlackMessage {
  return { brand, text, user: "U0COSTO", userName: "costo", channel: "C0MKT", channelName, ts: "1764367200.000100", botUserId: BOT, date: new Date("2026-11-28T22:00:00Z") };
}

async function getSkill(brand: string, channel: string): Promise<string> {
  const client = new Client({ name: "seam-test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(http.url(brand)));
  const res = await client.callTool({ name: "get_skill", arguments: { channel } });
  await client.close();
  return (res.content as { text: string }[]).map((c) => c.text).join("");
}

describe("Slack Curator", () => {
  it("a @vibecheck taste message becomes an in-thread Proposal of 2 Rules; Yes makes it live in seconds", async () => {
    const brand = uniqueBrand("cur");
    await seedArbioAs(store, brand);
    const result = await handleMessage(service, msg(brand, MENTION), watched);
    expect(result.kind).toBe("proposal");
    if (result.kind !== "proposal") return;
    const { proposal } = result;

    expect(proposal.trigger).toBe("slack");
    expect(proposal.rules).toHaveLength(2);
    expect(proposal.rules.map((r) => r.text).join(" ")).toMatch(/face/i);
    expect(proposal.rules.map((r) => r.text).join(" ")).toMatch(/alcohol/i);
    expect(proposal.source).toEqual({ kind: "slack", detail: "@costo 2026-11-28" });
    expect(proposal.context?.trigger).toBe("slack · costo · #marketing");
    expect(proposal.affectedSkills).toEqual(expect.arrayContaining(["skills/arbio-tiktok/SKILL.md", "skills/arbio-instagram/SKILL.md"]));
    expect(proposal.conflictingExemplary).toContain("exemplary/tiktok-kreuzberg-loft.md");
    expect(proposal.changes.length).toBeGreaterThan(0);
    for (const c of proposal.changes) expect(c.content).toContain("[src: slack:@costo 2026-11-28]");
    expect(result.text).toMatch(/^Add these 2 rules\?/);
    expect(JSON.stringify(result.blocks)).toMatch(/"Yes".*"Edit".*"No"/);

    // Same Proposal is pending in Change reviews.
    expect((await store.listProposals(brand, { status: "pending" })).map((p) => p.id)).toEqual([proposal.id]);

    const before = await store.readFile(brand, "skills/arbio-tiktok/SKILL.md");
    const started = Date.now();
    const reply = await decideYes(service, brand, proposal.id, "costo");
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(reply.text).toMatch(/^Live\. Skills regenerated \(.*tiktok v2.*\)\. Every agent connected to Arbio now follows these rules\.$/);

    const skill = await getSkill(brand, "tiktok");
    expect(skill).toMatch(/face/i);
    expect(skill).toContain("[src: slack:@costo 2026-11-28]");
    expect((await store.readFile(brand, "skills/arbio-tiktok/SKILL.md"))?.version).toBe(before!.version + 1);
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
  });

  it("an untagged taste statement in a watched channel gets a Proposal; small talk and unwatched channels don't", async () => {
    const brand = uniqueBrand("cur");
    await seedArbioAs(store, brand);
    const taste = await handleMessage(service, msg(brand, UNTAGGED), watched);
    expect(taste.kind).toBe("proposal");
    if (taste.kind === "proposal") expect(taste.proposal.rules.length).toBeGreaterThanOrEqual(1);

    expect((await handleMessage(service, msg(brand, SMALL_TALK), watched)).kind).toBe("ignore");
    expect((await handleMessage(service, msg(brand, "lol thanks!"), watched)).kind).toBe("ignore");
    // Unwatched channel: not even sent to the Curator (no recording exists for it).
    expect((await handleMessage(service, msg(brand, UNTAGGED, "random"), watched)).kind).toBe("ignore");
    expect(await store.listProposals(brand)).toHaveLength(1);
  });

  it("Edit applies the edited Rules and No rejects; both show up in Change reviews", async () => {
    const brand = uniqueBrand("cur");
    await seedArbioAs(store, brand);
    const first = await handleMessage(service, msg(brand, MENTION), watched);
    const second = await handleMessage(service, msg(brand, UNTAGGED), watched);
    if (first.kind !== "proposal" || second.kind !== "proposal") throw new Error("expected proposals");

    // Edit: rewrite rule 1, drop rule 2.
    const modal = editModal(first.proposal, JSON.stringify({ id: first.proposal.id })) as { blocks: { block_id: string }[] };
    expect(modal.blocks.map((b) => b.block_id)).toEqual(["rule_0", "rule_1", "rule_new"]);
    const texts = editedTexts({ rule_0: { text: { value: "Never show guests' faces, not even blurred." } }, rule_1: { text: { value: "" } } }, first.proposal.rules.map((r) => r.text));
    const edited = await decideEdit(service, brand, first.proposal, texts, "costo");
    expect(edited.text).toMatch(/^Live\. .*follows this rule\.$/);
    const accepted = await store.getProposal(brand, first.proposal.id);
    expect(accepted?.status).toBe("accepted");
    expect(accepted?.rules.map((r) => r.text)).toEqual(["Never show guests' faces, not even blurred."]);
    const path0 = first.proposal.rules[0].path!;
    expect((await store.readFile(brand, path0))?.content).toContain("Never show guests' faces, not even blurred. [src: slack:@costo 2026-11-28]");

    const no = await decideNo(service, brand, second.proposal.id, "costo");
    expect(no.text).toMatch(/Rejected by costo/);
    expect((await store.getProposal(brand, second.proposal.id))?.status).toBe("rejected");
    expect((await store.listProposals(brand)).map((p) => p.status).sort()).toEqual(["accepted", "rejected"]);
  });

  it.todo("a TikTok that passed brand-police before the Slack rule fails after it, citing slack:@costo (needs brand-police)");
});

describe("Slack Edit modal", () => {
  it("keeps Rules past MAX_EDIT_RULES instead of dropping them", () => {
    const originals = Array.from({ length: 10 }, (_, i) => `Rule ${i}`);
    const texts = editedTexts({ rule_0: { text: { value: "Edited" } }, rule_new: { text: { value: "Extra" } } }, originals);
    expect(texts).toEqual(["Edited", "", "", "", "", "", "", "", "Rule 8", "Rule 9", "Extra"]);
  });
});

describe("Curator sanitize", () => {
  it("drops Rules whose path escapes with .. or empty segments", () => {
    const d = sanitize(
      {
        isTaste: true,
        rules: [
          { text: "ok", path: "voice/tone.md" },
          { text: "escape", path: "voice/../skills/arbio-linkedin/SKILL.md" },
          { text: "empty", path: "voice//tone.md" },
        ],
      },
      [],
    );
    expect(d.rules.map((r) => r.text)).toEqual(["ok"]);
  });
});
