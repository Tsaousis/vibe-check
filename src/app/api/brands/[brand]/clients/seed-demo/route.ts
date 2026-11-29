import type { PoliceIssue } from "@/domain";
import { getClientsDashboard, RetrievalLogNotEmptyError, seedClientsDemo } from "@/brand-service";
import { getBrandStore } from "@/brand-store";
import { appBaseUrl } from "@/lib/env";
import { requirePermission } from "@/lib/access-control";
import { formatPoliceSummary } from "@/lib/retrieval-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ brand: string }> };

/**
 * Logs a realistic sample set of Client agent events into ClickHouse `events`
 * so reviewers can explore the Clients page before connecting Claude Desktop.
 * Local requests only, and only while the Brand's Retrieval log is empty (events are append-only).
 */
export async function POST(req: Request, { params }: Ctx) {
  const access = requirePermission(req, "brand:write");
  if (access.response) return access.response;
  const { brand } = await params;
  const store = getBrandStore();
  const brands = await store.listBrands();
  if (!brands.includes(brand)) {
    return Response.json({ error: `Unknown Brand: ${brand}` }, { status: 404 });
  }

  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60 * 1000).toISOString();

  const tiktokIssues: PoliceIssue[] = [
    {
      rule: "Never show guests' faces",
      path: "identity/imagery.md",
      source: "slack:#marketing",
      severity: "hard",
      fix: "Replace close-up portrait clip at 00:04 with morning light over the table.",
    },
    {
      rule: "Sentence-case captions only",
      path: "identity/typography.md",
      source: "brandbook:p12",
      severity: "soft",
      fix: "Change 'WINTER STAYS IN KREUZBERG' to 'Winter stays in Kreuzberg'.",
    },
  ];

  const linkedinIssues: PoliceIssue[] = [
    {
      rule: "No hype words or exclamation stacks",
      path: "voice/vocabulary.md",
      source: "human:Head of Brand",
      severity: "soft",
      fix: "Remove 'game-changing' and replace with concrete stay details.",
    },
    {
      rule: "Sentence-case captions only",
      path: "identity/typography.md",
      source: "brandbook:p12",
      severity: "soft",
      fix: "Use sentence case for slide headline.",
    },
  ];

  const reelIssues: PoliceIssue[] = [
    {
      rule: "Never show guests' faces",
      path: "identity/imagery.md",
      source: "slack:#marketing",
      severity: "hard",
      fix: "Crop frame 2 to architectural interior detail without people.",
    },
    {
      rule: "No alcohol in frame",
      path: "identity/imagery.md",
      source: "slack:#marketing",
      severity: "hard",
      fix: "Swap wine glasses clip for morning coffee pour.",
    },
  ];

  const sampleEvents = [
    // Session 1: Claude Desktop — TikTok winter stays (failed v1 -> fixed v2 -> human keep -> rule)
    {
      ts: minsAgo(48),
      client: "claude-desktop",
      tool: "get_brand",
      args: { outputId: `demo-tiktok-${now}`, title: "TikTok — Winter stays in Kreuzberg" },
      resultSummary: "5 colours, 10 rules, 3 skills",
      score: null,
    },
    {
      ts: minsAgo(47),
      client: "claude-desktop",
      tool: "get_skill",
      args: { channel: "tiktok", outputId: `demo-tiktok-${now}` },
      resultSummary: `skills/${brand}-tiktok/SKILL.md v2`,
      score: null,
    },
    {
      ts: minsAgo(46),
      client: "claude-desktop",
      tool: "get_direction",
      args: { outputId: `demo-tiktok-${now}` },
      resultSummary: "direction/now.md v1",
      score: null,
    },
    {
      ts: minsAgo(45),
      client: "claude-desktop",
      tool: "get_references",
      args: { goal: "TikTok about winter stays in Kreuzberg", k: 3, outputId: `demo-tiktok-${now}` },
      resultSummary: "2 refs: references/kinfolk.md, references/aesop.md",
      score: null,
    },
    {
      ts: minsAgo(42),
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        kind: "tiktok",
        outputId: `demo-tiktok-${now}`,
        attempt: 1,
      },
      resultSummary: formatPoliceSummary("fail", 71, tiktokIssues),
      score: 71,
    },
    {
      ts: minsAgo(39),
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        kind: "tiktok",
        outputId: `demo-tiktok-${now}`,
        attempt: 2,
      },
      resultSummary: formatPoliceSummary("pass", 93, []),
      score: 93,
    },
    {
      ts: minsAgo(37),
      client: "studio",
      tool: "propose_change",
      args: {
        trigger: "studio",
        action: "keep",
        outputId: `demo-tiktok-${now}`,
        rule: "Open winter TikToks with warm architectural morning light within 1.5s",
      },
      resultSummary: "Proposal created: keep morning-light opening as Rule",
      score: null,
    },

    // Session 2: Claude Code — LinkedIn launch post
    {
      ts: minsAgo(195),
      client: "claude-code",
      tool: "get_brand",
      args: { outputId: `demo-linkedin-${now}`, title: "LinkedIn — New Kreuzberg apartments" },
      resultSummary: "5 colours, 10 rules, 3 skills",
      score: null,
    },
    {
      ts: minsAgo(194),
      client: "claude-code",
      tool: "get_skill",
      args: { channel: "linkedin", outputId: `demo-linkedin-${now}` },
      resultSummary: `skills/${brand}-linkedin/SKILL.md v1`,
      score: null,
    },
    {
      ts: minsAgo(192),
      client: "claude-code",
      tool: "brand_police",
      args: {
        kind: "linkedin",
        outputId: `demo-linkedin-${now}`,
        attempt: 1,
      },
      resultSummary: formatPoliceSummary("needs_human", 74, linkedinIssues),
      score: 74,
    },
    {
      ts: minsAgo(189),
      client: "claude-code",
      tool: "brand_police",
      args: {
        kind: "linkedin",
        outputId: `demo-linkedin-${now}`,
        attempt: 2,
      },
      resultSummary: formatPoliceSummary("pass", 91, []),
      score: 91,
    },

    // Session 3: Claude Desktop — Instagram autumn reel (yesterday)
    {
      ts: minsAgo(1440),
      client: "claude-desktop",
      tool: "get_brand",
      args: { outputId: `demo-ig-${now}`, title: "Instagram — Sunday morning light reel" },
      resultSummary: "5 colours, 10 rules, 3 skills",
      score: null,
    },
    {
      ts: minsAgo(1439),
      client: "claude-desktop",
      tool: "get_skill",
      args: { channel: "instagram", outputId: `demo-ig-${now}` },
      resultSummary: `skills/${brand}-instagram/SKILL.md v1`,
      score: null,
    },
    {
      ts: minsAgo(1436),
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        kind: "instagram",
        outputId: `demo-ig-${now}`,
        attempt: 1,
      },
      resultSummary: formatPoliceSummary("fail", 64, reelIssues),
      score: 64,
    },
    {
      ts: minsAgo(1433),
      client: "claude-desktop",
      tool: "brand_police",
      args: {
        kind: "instagram",
        outputId: `demo-ig-${now}`,
        attempt: 2,
      },
      resultSummary: formatPoliceSummary("pass", 88, []),
      score: 88,
    },

    // Session 4: mcp-smoke connectivity check
    {
      ts: minsAgo(15),
      client: "mcp-smoke",
      tool: "get_brand",
      args: {},
      resultSummary: "5 colours, 10 rules, 3 skills",
      score: null,
    },
    {
      ts: minsAgo(14),
      client: "mcp-smoke",
      tool: "search",
      args: { query: "winter video" },
      resultSummary: "3 hits",
      score: null,
    },
  ];

  let seeded: number;
  try {
    seeded = await seedClientsDemo(store, brand, sampleEvents);
  } catch (err) {
    if (err instanceof RetrievalLogNotEmptyError) return Response.json({ error: err.message }, { status: 409 });
    throw err;
  }

  const { brandName, dashboard } = await getClientsDashboard(store, brand);
  return Response.json({
    seeded,
    brand,
    brandName,
    brands,
    mcpUrl: `${appBaseUrl()}/api/mcp/${brand}`,
    generatedAt: new Date().toISOString(),
    dashboard,
  });
}
