import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVAL_PATH, ApprovalError, approvalState, createBrandService, type SkillWriter } from "@/brand-service";
import { slackRawSources } from "@/brand-service/sync-slack";
import { loadApprovedKnowledge } from "@/intel/agents/skill-writer";
import { getLlm, getResearch } from "@/ai";
import type { SlackClient } from "@/connectors/slack";
import type { BrandStore } from "@/brand-store";
import { fromPlatformStore } from "@/intel/brand-store/adapter";
import { sourceTag } from "@/intel/connectors";
import { CONFLICTS_PATH, GRAPH_PATH, parseGraph, readConflicts, type BrandGraph } from "@/intel/agents/onboarding";
import { compileBrand, type CompileBrandResult } from "@/intel/agents/onboarding/compiler";
import type { AtomExtraction, AtomResolution, BrandAtomDraft } from "@/intel/agents/onboarding/compiler-schema";
import { renderConflicts } from "@/intel/agents/onboarding/conflicts";
import { buildGrounding, type Grounding } from "@/intel/agents/onboarding/render";
import { FakeLlm, type LlmRequest } from "@/intel/llm";
import { extractRules, parseFile } from "@/intel/markdown";
import type { RawSource, SourceTag } from "@/intel/types";
import { curatorLlm, testStore, uniqueBrand } from "./helpers";

/**
 * Brand-quality eval: deterministic checks that the Brand compiler and the approval path keep
 * knowledge sourced, deduplicated and human-reviewed. No live models: FakeLlm answers every stage.
 */

interface SlackFixture {
  workspace: string;
  channel: { id: string; name: string };
  user: { id: string; name: string };
  ts: string;
  permalink: string;
  text: string;
}

const SLACK = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/brand-quality/slack-blue-tiktok.json"), "utf8")) as SlackFixture;
const GENERATED_AT = "2026-11-29T10:00:00.000Z";
const UPDATED = "2026-11-29";

/** A one-channel Slack workspace holding the demo message, answering the Web API calls the Slack Source makes. */
const slackWorkspace: SlackClient = {
  async api(method, params = {}) {
    if (method === "auth.test") return { ok: true, url: SLACK.workspace };
    if (method === "conversations.list") return { ok: true, channels: [{ ...SLACK.channel, is_member: true }], response_metadata: { next_cursor: "" } };
    if (method === "users.info") return { ok: true, user: { profile: { display_name: SLACK.user.name } } };
    if (method === "conversations.history") {
      const messages = !params.oldest || Number(SLACK.ts) > Number(params.oldest) ? [{ ts: SLACK.ts, user: SLACK.user.id, text: SLACK.text }] : [];
      return { ok: true, messages, response_metadata: { next_cursor: "" } };
    }
    throw new Error(`unexpected Slack call ${method}`);
  },
  async download() {
    throw new Error("no files in the fixture");
  },
};

const noSkills: SkillWriter = { regenerate: async () => [] };

/** brand-service on the test store with the fixture Slack workspace; `curator` answers the Curator. */
function evalService(curator?: { rules: { text: string; path: string; replaces?: string }[]; summary?: string }) {
  return createBrandService({ store, llm: curator ? curatorLlm(curator) : getLlm(), research: getResearch(), slack: slackWorkspace, skillWriter: noSkills });
}

const raw = (kind: RawSource["kind"], url: string, text: string, fetched_at = GENERATED_AT): RawSource => ({
  brand: "eval",
  kind,
  url,
  fetched_at,
  text,
  assets: [],
});

const WEBSITE = raw("web", "https://example.com", "Example makes complex work feel simple. Our TikToks use blue as the signature color.");
const ABOUT = raw("web", "https://example.com/about", "Make complex work feel simple.");
const INSTAGRAM = raw("instagram", "https://instagram.com/example", "Complex work should feel simple.");

const tagOf = (s: RawSource): SourceTag => sourceTag(s.kind, s.url);
const key = (s: RawSource) => `${tagOf(s).kind}:${tagOf(s).detail}`;
const SLACK_TAG: SourceTag = sourceTag("slack", SLACK.permalink);
const SLACK_KEY = `slack:${SLACK_TAG.detail}`;

/** Reads the fixture workspace through the real Slack Source and returns the stored conversation as compiler input. */
async function syncSlackFixture(service: ReturnType<typeof evalService>, brand: string, propose = false) {
  const run = await service.syncSlack(brand, { scope: { include: [SLACK.channel.name] }, propose });
  expect(run.status).toBe("ok");
  const [stored] = await slackRawSources(store, brand, [SLACK.channel.id]);
  // Same hand-off as onboarding: the stored Slack conversation becomes compiler input.
  const source = raw("slack", stored.url, stored.text, stored.fetched_at);
  expect(source.url).toBe(SLACK.permalink);
  expect(source.text).toContain(SLACK.text);
  return { run, source };
}

const BLUE_RULE = "Use blue as the signature color in TikToks.";
const NO_BLUE_RULE = "No TikTok with blue from now on.";
const PURPOSE = "Make complex work feel simple.";

const draft = (statement: string, sources: string[], overrides: Partial<BrandAtomDraft> = {}): BrandAtomDraft => ({
  pillar: "dna",
  topic: "purpose",
  kind: "fact",
  statement,
  entities: ["Example"],
  relationships: [],
  sources,
  confidence: 0.8,
  stability: "slow",
  ...overrides,
});

const imageryRule = (statement: string, sources: string[]) =>
  draft(statement, sources, { pillar: "expression", topic: "imagery", kind: "rule", stability: "medium", entities: ["TikTok"] });

const WEBSITE_ATOMS: BrandAtomDraft[] = [
  draft(PURPOSE, [key(ABOUT)]),
  draft("Make complex work feel simple", [key(WEBSITE)]),
  draft("Complex work should feel simple.", [key(INSTAGRAM)]),
  imageryRule(BLUE_RULE, [key(WEBSITE)]),
];

const SLACK_ATOMS: BrandAtomDraft[] = [
  imageryRule(NO_BLUE_RULE, [SLACK_KEY]),
  // Cites a Slack message that was never ingested: grounding must drop it.
  imageryRule("The CEO banned blue on every channel.", ["slack:acme.slack.com/archives/C0BRAND/p0000000000000000"]),
  // Cites the real Slack Source but the Source does not say it: the verifier must drop it.
  draft("Blue is the least liked color among customers.", [SLACK_KEY], { pillar: "strategy", topic: "audience" }),
];

const UNSUPPORTED = new Set(["Blue is the least liked color among customers."]);

/** Resolver fixture: purpose variants mean the same thing, blue vs no blue is a contradiction. */
function resolver(req: LlmRequest): AtomResolution {
  const atoms = JSON.parse((req.parts[0] as { text: string }).text) as { id: string; statement: string }[];
  const ids = (match: (s: string) => boolean) => atoms.filter((a) => match(a.statement.toLowerCase())).map((a) => a.id);
  return {
    groups: [
      { atom_ids: ids((s) => s.includes("complex work")), relation: "same", canonical_statement: PURPOSE, reason: "Same purpose." },
      {
        atom_ids: ids((s) => s.includes("tiktok") && s.includes("blue")),
        relation: "conflict",
        canonical_statement: "The Sources disagree about blue in TikToks.",
        reason: "Blue cannot be both the signature color and banned.",
      },
    ],
  };
}

function compilerLlm(atoms: BrandAtomDraft[]) {
  return new FakeLlm({
    "onboarding.atoms": { brand_name: "Example", atoms } satisfies AtomExtraction,
    "onboarding.verify": (req: LlmRequest) => {
      const text = (req.parts.at(-1) as { text: string }).text;
      const candidates = JSON.parse(text.slice(text.indexOf("["))) as { id: string; statement: string }[];
      return {
        verdicts: candidates.map((c) => ({ atom_id: c.id, supported: !UNSUPPORTED.has(c.statement), reason: "fixture" })),
      };
    },
    "onboarding.resolve": resolver,
  });
}

/** Mirrors onboarding: compile the Sources, then record any Conflicts for Change Review. */
async function compile(store: BrandStore, brand: string, sources: RawSource[], atoms: BrandAtomDraft[]) {
  const intelStore = fromPlatformStore(store);
  const grounding = buildGrounding(sources, [], [], tagOf);
  const result = await compileBrand({
    store: intelStore,
    llm: compilerLlm(atoms),
    brand,
    grounding,
    parts: [{ text: sources.map((s) => `${s.url}\n${s.text}`).join("\n\n") }],
    updated: UPDATED,
    generatedAt: sources.some((s) => s.kind === "slack") ? "2026-11-29T10:05:00.000Z" : GENERATED_AT,
  });
  if (result.conflicts.length) {
    await intelStore.writeFile({ brand, path: CONFLICTS_PATH, content: renderConflicts(result.conflicts, UPDATED), source: "onboarding:brand-compiler", author: "eval" });
  }
  return { result, grounding };
}

/** Lines that state Brand knowledge in compiled Files (topic index links are navigation, not claims). */
function claimLines(content: string): string[] {
  return parseFile(content)
    .body.split("\n")
    .filter((l) => /^\s*[-*]\s/.test(l) && !/^\s*[-*]\s+\[[^\]]+\]\([^)]+\.md\):/.test(l));
}

interface Scorecard {
  claims: number;
  uncitedClaims: string[];
  unknownSources: string[];
  duplicateClaims: string[];
  leakedContradictions: string[];
}

/** Scores compiled Files and the Brand graph; every list must be empty for the eval to pass. */
function score(result: CompileBrandResult, grounding: Grounding): Scorecard {
  const known = new Set(grounding.tags.keys());
  const contested = new Set(result.conflicts.flatMap((c) => c.options.map((o) => o.rule)));
  const card: Scorecard = { claims: 0, uncitedClaims: [], unknownSources: [], duplicateClaims: [], leakedContradictions: [] };
  for (const [file, content] of result.files) {
    if (!file.endsWith(".md")) continue;
    const seen = new Set<string>();
    for (const line of claimLines(content)) {
      card.claims++;
      const rule = extractRules(line)[0];
      if (!rule) {
        card.uncitedClaims.push(`${file}: ${line}`);
        continue;
      }
      for (const s of rule.sources) if (!known.has(`${s.kind}:${s.detail}`)) card.unknownSources.push(`${file}: ${s.kind}:${s.detail}`);
      const norm = rule.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (seen.has(norm) && file !== "README.md") card.duplicateClaims.push(`${file}: ${rule.text}`);
      seen.add(norm);
      if (contested.has(rule.text)) card.leakedContradictions.push(`${file}: ${rule.text}`);
    }
  }
  for (const atom of result.graph.atoms) {
    for (const s of atom.sources) if (!known.has(s)) card.unknownSources.push(`graph ${atom.id}: ${s}`);
    if (!atom.sources.length) card.uncitedClaims.push(`graph ${atom.id}: ${atom.statement}`);
  }
  return card;
}

const store = testStore();
afterAll(() => store.close());

const servedStatements = async (service: ReturnType<typeof evalService>, brand: string) => {
  const context = await service.brandContext(brand, "TikTok with blue", { log: false });
  return { approved: context.approved, statements: context.atoms.map((a) => a.statement), atoms: context.atoms };
};

describe("Brand-quality eval", () => {
  const brand = uniqueBrand("eval");
  let compiled: Awaited<ReturnType<typeof compile>>;

  beforeAll(async () => {
    const { source } = await syncSlackFixture(evalService(), brand);
    compiled = await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM, source], [...WEBSITE_ATOMS, ...SLACK_ATOMS]);
  });

  it("scores clean: every claim cited by an ingested Source, no duplicates, no contradiction applied", () => {
    const card = score(compiled.result, compiled.grounding);
    expect(card.claims).toBeGreaterThan(0);
    expect(card).toEqual({ ...card, uncitedClaims: [], unknownSources: [], duplicateClaims: [], leakedContradictions: [] });
  });

  it("drops invented Slack citations and claims the cited Source does not support", () => {
    const statements = compiled.result.graph.atoms.map((a) => a.statement);
    expect(statements).not.toContain("The CEO banned blue on every channel.");
    expect(statements).not.toContain("Blue is the least liked color among customers.");
  });

  it("keeps the blue Rule tied to its Slack permalink", () => {
    const atom = compiled.result.graph.atoms.find((a) => a.statement === NO_BLUE_RULE);
    expect(atom?.sources).toEqual([SLACK_KEY]);
    expect(SLACK_KEY).toBe("slack:acme.slack.com/archives/C0BRAND/p1764406800000100");
  });

  it("deduplicates equivalent claims into one atom that keeps every Source", () => {
    const purpose = compiled.result.graph.atoms.filter((a) => a.statement.toLowerCase().includes("complex work"));
    expect(purpose).toHaveLength(1);
    expect(purpose[0].statement).toBe(PURPOSE);
    expect(new Set(purpose[0].sources)).toEqual(new Set([key(ABOUT), key(WEBSITE), key(INSTAGRAM)]));
  });

  it("preserves the blue contradiction as an open Conflict with both sides and their Sources", async () => {
    const [conflict] = await readConflicts(fromPlatformStore(store), brand);
    expect(conflict.status).toBe("open");
    expect(conflict.options.map((o) => [o.rule, o.sources])).toEqual(
      expect.arrayContaining([
        [BLUE_RULE, [key(WEBSITE)]],
        [NO_BLUE_RULE, [SLACK_KEY]],
      ]),
    );
    expect(compiled.result.graph.atoms.map((a) => a.statement)).toEqual(expect.arrayContaining([BLUE_RULE, NO_BLUE_RULE]));
    expect((await store.readFile(brand, "expression/imagery.md"))?.content ?? "").not.toContain("blue");
  });
});

describe("Brand-quality eval: approval path", () => {
  it("compiled Slack knowledge needs Calibration approval, which refuses while the blue Conflict is open", async () => {
    const brand = uniqueBrand("eval");
    const service = evalService();
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM], WEBSITE_ATOMS);
    expect(await store.readFile(brand, APPROVAL_PATH)).toBeNull();
    expect((await servedStatements(service, brand)).approved).toBe(false);

    await service.approve(brand, { approvedBy: "Head of Brand" });
    expect(await servedStatements(service, brand)).toMatchObject({ approved: true, statements: [BLUE_RULE] });

    // Slack knowledge recompiles the graph; the old approval must not carry over to it.
    const { source } = await syncSlackFixture(service, brand);
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM, source], [...WEBSITE_ATOMS, ...SLACK_ATOMS]);
    expect(await servedStatements(service, brand)).toMatchObject({ approved: false, statements: [] });

    const refused = await service.approve(brand, { approvedBy: "Head of Brand" }).catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(ApprovalError);
    expect(refused).toMatchObject({ status: 409 });
    expect((await approvalState(store, brand)).approved).toBe(false);

    // A human settles the Conflict for the Slack Rule, then approves: only that side is served, still cited to Slack.
    const [conflict] = await readConflicts(fromPlatformStore(store), brand);
    await service.answerConflict(brand, { questionId: conflict.id, optionId: NO_BLUE_RULE });
    await service.approve(brand, { approvedBy: "Head of Brand" });
    const settled = await servedStatements(service, brand);
    expect(settled).toMatchObject({ approved: true, statements: [NO_BLUE_RULE] });
    expect(settled.atoms[0].sources).toEqual([SLACK_TAG]);
  });

  it("an accepted Slack Proposal stops the approved Brand context serving the Rule it replaces", async () => {
    const brand = uniqueBrand("eval");
    const target = "expression/imagery.md";
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM], WEBSITE_ATOMS);
    const service = evalService({ rules: [{ text: NO_BLUE_RULE, path: target, replaces: BLUE_RULE }], summary: "Ban blue in TikToks" });
    await service.approve(brand, { approvedBy: "Head of Brand" });
    const graphBefore = await store.readFile(brand, GRAPH_PATH);
    const fileBefore = await store.readFile(brand, target);
    expect(fileBefore?.content).toContain(BLUE_RULE);

    // The real Slack sync sends the new conversation to the Curator, which opens a pending Proposal.
    const { run } = await syncSlackFixture(service, brand, true);
    expect(run.changeReviews).toHaveLength(1);
    const proposal = (await store.getProposal(brand, run.changeReviews[0]))!;
    expect(proposal).toMatchObject({ status: "pending", trigger: "slack", source: SLACK_TAG });
    expect(proposal.rules.map((r) => [r.text, r.sources])).toEqual([[NO_BLUE_RULE, [SLACK_TAG]]]);
    expect(proposal.changes[0].content).toContain(`${NO_BLUE_RULE} [src: ${SLACK_KEY}]`);

    // Pending changes nothing: same File, same graph, the approved context is unchanged.
    expect((await store.readFile(brand, target))?.version).toBe(fileBefore?.version);
    expect((await store.readFile(brand, GRAPH_PATH))?.version).toBe(graphBefore?.version);
    expect(await servedStatements(service, brand)).toMatchObject({ approved: true, statements: [BLUE_RULE] });

    // Accepting is the human decision: the Rule is replaced in the File and the graph, and the
    // approved context serves only the Slack Rule from the next request on.
    await service.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    const fileAfter = (await store.readFile(brand, target))!;
    expect(fileAfter.content).toContain(`${NO_BLUE_RULE} [src: ${SLACK_KEY}]`);
    expect(fileAfter.content).not.toContain(BLUE_RULE);
    const graphAfter = (await store.readFile(brand, GRAPH_PATH))!;
    expect(graphAfter.version).toBe(graphBefore!.version + 1);
    const atoms = (parseGraph(graphAfter.content) as BrandGraph).atoms;
    expect(atoms.map((a) => a.statement)).not.toContain(BLUE_RULE);
    expect(atoms.find((a) => a.statement === NO_BLUE_RULE)).toMatchObject({ pillar: "expression", topic: "imagery", kind: "rule", sources: [SLACK_KEY] });
    expect(await store.readFile(brand, APPROVAL_PATH)).toMatchObject({ source: `proposal:${proposal.id}`, author: "Head of Brand" });
    const served = await servedStatements(service, brand);
    expect(served).toMatchObject({ approved: true, statements: [NO_BLUE_RULE] });
    expect(served.atoms[0].sources).toEqual([SLACK_TAG]);
    // Skills are generated from the same approved knowledge, so they drop the replaced Rule too.
    const skillRules = (await loadApprovedKnowledge(fromPlatformStore(store), brand)).knowledge.map((k) => k.statement);
    expect(skillRules).toContain(NO_BLUE_RULE);
    expect(skillRules).not.toContain(BLUE_RULE);
  });

  it("accepting a Proposal on an unapproved Brand does not approve it", async () => {
    const brand = uniqueBrand("eval");
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM], WEBSITE_ATOMS);
    const service = evalService({ rules: [{ text: NO_BLUE_RULE, path: "expression/imagery.md", replaces: BLUE_RULE }] });
    const { run } = await syncSlackFixture(service, brand, true);
    await service.accept(brand, run.changeReviews[0], { decidedBy: "Head of Brand" });
    expect(await store.readFile(brand, APPROVAL_PATH)).toBeNull();
    expect(await servedStatements(service, brand)).toMatchObject({ approved: false, statements: [] });
  });
});
