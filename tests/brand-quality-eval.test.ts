import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPROVAL_PATH } from "@/brand-service";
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
import { curatorLlm, testService, testStore, uniqueBrand } from "./helpers";

/**
 * Brand-quality eval: deterministic checks that the Brand compiler and the approval path keep
 * knowledge sourced, deduplicated and human-reviewed. No live models: FakeLlm answers every stage.
 */

interface SlackFixture {
  channel: string;
  author: string;
  posted_at: string;
  permalink: string;
  text: string;
}

const SLACK = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/brand-quality/slack-blue-tiktok.json"), "utf8")) as SlackFixture;
const GENERATED_AT = "2026-11-29T10:00:00.000Z";
const UPDATED = "2026-11-29";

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
const SLACK_SOURCE = raw("slack", SLACK.permalink, `${SLACK.author} in ${SLACK.channel}: ${SLACK.text}`, SLACK.posted_at);

const tagOf = (s: RawSource): SourceTag => sourceTag(s.kind, s.url);
const key = (s: RawSource) => `${tagOf(s).kind}:${tagOf(s).detail}`;
const SLACK_KEY = key(SLACK_SOURCE);
const SLACK_TAG = tagOf(SLACK_SOURCE);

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

async function approveCurrentGraph(store: BrandStore, brand: string) {
  const graphFile = await store.readFile(brand, GRAPH_PATH);
  const graph = parseGraph(graphFile?.content) as BrandGraph;
  await store.writeFile({
    brand,
    path: APPROVAL_PATH,
    content: JSON.stringify({
      status: "approved",
      approved_at: "2026-11-29T11:00:00.000Z",
      approved_by: "Head of Brand",
      graph_version: graphFile!.version,
      graph_generated_at: graph.generated_at,
    }),
    source: "approval",
    author: "Head of Brand",
  });
}

const store = testStore();
const service = testService(store);
afterAll(() => store.close());

describe("Brand-quality eval", () => {
  const brand = uniqueBrand("eval");
  let compiled: Awaited<ReturnType<typeof compile>>;

  beforeAll(async () => {
    compiled = await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM, SLACK_SOURCE], [...WEBSITE_ATOMS, ...SLACK_ATOMS]);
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
    const graph = compiled.result.graph.atoms.map((a) => a.statement);
    expect(graph).toEqual(expect.arrayContaining([BLUE_RULE, NO_BLUE_RULE]));
    const imagery = (await store.readFile(brand, "expression/imagery.md"))?.content ?? "";
    expect(imagery).not.toContain("blue");
  });
});

describe("Brand-quality eval: approval path", () => {
  it("compiles nothing into approved knowledge without approval of that graph Version", async () => {
    const brand = uniqueBrand("eval");
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM], WEBSITE_ATOMS);
    expect(await store.readFile(brand, APPROVAL_PATH)).toBeNull();
    expect((await service.brandContext(brand, "complex work purpose", { log: false })).approved).toBe(false);

    await approveCurrentGraph(store, brand);
    const approved = await service.brandContext(brand, "complex work purpose", { log: false });
    expect(approved.approved).toBe(true);

    // New Slack knowledge recompiles the graph; the old approval must not carry over to it.
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM, SLACK_SOURCE], [...WEBSITE_ATOMS, ...SLACK_ATOMS]);
    expect(await store.readFile(brand, APPROVAL_PATH)).toMatchObject({ version: 1 });
    const stale = await service.brandContext(brand, "TikTok with blue", { log: false });
    expect(stale).toMatchObject({ approved: false, atoms: [] });

    // Approved while the Conflict is open: neither side reaches Client agents.
    await approveCurrentGraph(store, brand);
    const open = await service.brandContext(brand, "TikTok with blue", { log: false });
    expect(open.approved).toBe(true);
    expect(open.atoms.map((a) => a.statement)).not.toEqual(expect.arrayContaining([expect.stringContaining("blue")]));

    // A human settles the Conflict for the Slack Rule: only that side is served, still cited to Slack.
    const [conflict] = await readConflicts(fromPlatformStore(store), brand);
    await service.answerConflict(brand, { questionId: conflict.id, optionId: NO_BLUE_RULE });
    const settled = await service.brandContext(brand, "TikTok with blue", { log: false });
    expect(settled.atoms.map((a) => a.statement)).toContain(NO_BLUE_RULE);
    expect(settled.atoms.map((a) => a.statement)).not.toContain(BLUE_RULE);
    expect(settled.atoms.find((a) => a.statement === NO_BLUE_RULE)?.sources).toEqual([SLACK_TAG]);
  });

  it("turns the Slack message into a pending Proposal that changes nothing until a human accepts it", async () => {
    const brand = uniqueBrand("eval");
    await compile(store, brand, [WEBSITE, ABOUT, INSTAGRAM], WEBSITE_ATOMS);
    const target = "expression/imagery.md";
    const before = await store.readFile(brand, target);
    const curated = testService(store, curatorLlm({ rules: [{ text: NO_BLUE_RULE, path: target }], summary: "Ban blue in TikToks" }));

    const proposal = await curated.propose(brand, "slack", { text: SLACK.text, author: SLACK.author, source: SLACK_TAG });
    if (!proposal) throw new Error("expected a Proposal");
    expect(proposal.status).toBe("pending");
    expect(proposal.source).toEqual(SLACK_TAG);
    expect(proposal.rules.map((r) => [r.text, r.sources])).toEqual([[NO_BLUE_RULE, [SLACK_TAG]]]);
    expect(proposal.changes[0].content).toContain(`${NO_BLUE_RULE} [src: ${SLACK_KEY}]`);

    expect((await store.readFile(brand, target))?.version).toBe(before?.version);
    expect((await store.readFile(brand, target))?.content).not.toContain(NO_BLUE_RULE);
    expect(await store.readFile(brand, APPROVAL_PATH)).toBeNull();
    expect((await service.brandContext(brand, "TikTok with blue", { log: false })).approved).toBe(false);

    await curated.accept(brand, proposal.id, { decidedBy: "Head of Brand" });
    const after = await store.readFile(brand, target);
    expect(after?.version).toBe((before?.version ?? 0) + 1);
    expect(after?.content).toContain(`${NO_BLUE_RULE} [src: ${SLACK_KEY}]`);
    expect((await store.getProposal(brand, proposal.id))?.status).toBe("accepted");
  });
});
