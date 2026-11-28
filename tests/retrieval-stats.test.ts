import { describe, expect, it } from "vitest";
import type { RetrievalEvent } from "@/domain";
import {
  buildClientsDashboardData,
  computeConnectedClients,
  computeOffBrandStats,
  formatBrandDisplayName,
  formatClientName,
  formatPoliceSummary,
  groupRetrievalTimelines,
  inferVerdict,
  parsePoliceIssues,
  scrubEventArgs,
} from "@/lib/retrieval-stats";

const NOW = new Date("2026-11-28T18:00:00.000Z");

function isoAgo(ms: number): string {
  return new Date(NOW.getTime() - ms).toISOString();
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function ev(partial: Partial<RetrievalEvent> & Pick<RetrievalEvent, "ts" | "client" | "tool">): RetrievalEvent {
  return {
    brand: "arbio",
    args: {},
    resultSummary: "",
    score: null,
    ...partial,
  };
}

describe("retrieval-stats", () => {
  describe("computeConnectedClients", () => {
    it("counts 7-day reads, all-time fallback reads, checks and average brand_police score per Client agent", () => {
      const events: RetrievalEvent[] = [
        // claude-desktop: 3 reads in 7d + 1 old read (10d ago), 2 scored checks (71, 93 => avg 82) + 1 null-score check
        ev({ ts: isoAgo(10 * DAY), client: "claude-desktop", tool: "cat", args: { path: "README.md" } }),
        ev({ ts: isoAgo(2 * HOUR), client: "claude-desktop", tool: "get_brand" }),
        ev({ ts: isoAgo(119 * MIN), client: "claude-desktop", tool: "get_skill", args: { channel: "tiktok" } }),
        ev({ ts: isoAgo(118 * MIN), client: "claude-desktop", tool: "get_references", args: { goal: "winter" } }),
        ev({ ts: isoAgo(115 * MIN), client: "claude-desktop", tool: "brand_police", score: 71, resultSummary: "fail (71)" }),
        ev({ ts: isoAgo(112 * MIN), client: "claude-desktop", tool: "brand_police", score: 93, resultSummary: "pass (93)" }),
        ev({ ts: isoAgo(110 * MIN), client: "claude-desktop", tool: "brand_police", score: null, resultSummary: "error: timeout" }),
        ev({ ts: isoAgo(108 * MIN), client: "claude-desktop", tool: "propose_change", args: { rule: "Warm light" } }),

        // claude-code: 2 reads in 7d, 1 check (86)
        ev({ ts: isoAgo(30 * MIN), client: "claude-code", tool: "ls" }),
        ev({ ts: isoAgo(29 * MIN), client: "claude-code", tool: "grep", args: { pattern: "faces" } }),
        ev({ ts: isoAgo(25 * MIN), client: "claude-code", tool: "brand_police", score: 86, resultSummary: "pass (86)" }),

        // cursor: only older than 7 days (all-time fallback)
        ev({ ts: isoAgo(12 * DAY), client: "cursor", tool: "search", args: { query: "palette" } }),
        ev({ ts: isoAgo(12 * DAY - MIN), client: "cursor", tool: "brand_police", score: 65, resultSummary: "needs_human (65)" }),
      ];

      const clients = computeConnectedClients(events, { now: NOW });

      // Ordered by lastActive descending: claude-code (25m), claude-desktop (108m), cursor (12d)
      expect(clients.map((c) => c.client)).toEqual(["claude-code", "claude-desktop", "cursor"]);

      const desktop = clients.find((c) => c.client === "claude-desktop")!;
      expect(desktop.displayName).toBe("Claude Desktop");
      expect(desktop.reads7d).toBe(3);
      expect(desktop.readsTotal).toBe(4);
      expect(desktop.checks7d).toBe(3);
      expect(desktop.avgScore7d).toBe(82);
      expect(desktop.avgScore).toBe(82);
      expect(desktop.proposals7d).toBe(1);
      expect(desktop.scopes).toEqual(["read", "skills", "police", "propose"]);
      expect(desktop.noDirectEdit).toBe(true);

      const code = clients.find((c) => c.client === "claude-code")!;
      expect(code.reads7d).toBe(2);
      expect(code.checks7d).toBe(1);
      expect(code.avgScore7d).toBe(86);

      const cursor = clients.find((c) => c.client === "cursor")!;
      expect(cursor.reads7d).toBe(0);
      expect(cursor.readsTotal).toBe(1);
      expect(cursor.checks7d).toBe(0);
      expect(cursor.checksTotal).toBe(1);
      expect(cursor.avgScore7d).toBeNull();
      expect(cursor.avgScore).toBe(65);
    });
  });

  describe("groupRetrievalTimelines", () => {
    it("groups events into chronological output timelines with narrative chips and scores", () => {
      const events: RetrievalEvent[] = [
        // Deliberately unsorted input (newest first, as ClickHouse returns)
        ev({
          ts: isoAgo(30 * MIN),
          client: "studio",
          tool: "propose_change",
          args: { trigger: "studio", action: "keep", rule: "Warm morning light" },
          resultSummary: "Proposal created",
        }),
        ev({
          ts: isoAgo(32 * MIN),
          client: "claude-desktop",
          tool: "brand_police",
          args: { kind: "tiktok" },
          resultSummary: "pass (93) · 0 issues",
          score: 93,
        }),
        ev({
          ts: isoAgo(35 * MIN),
          client: "claude-desktop",
          tool: "brand_police",
          args: { kind: "tiktok" },
          resultSummary: formatPoliceSummary("fail", 71, [
            { rule: "Never show guests' faces", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: "Swap clip" },
            { rule: "Sentence-case captions only", path: "identity/typography.md", source: "brandbook:p12", severity: "soft", fix: "Lowercase" },
          ]),
          score: 71,
        }),
        ev({
          ts: isoAgo(38 * MIN),
          client: "claude-desktop",
          tool: "get_references",
          args: { goal: "TikTok about winter stays in Kreuzberg" },
          resultSummary: "2 refs",
        }),
        ev({
          ts: isoAgo(39 * MIN),
          client: "claude-desktop",
          tool: "get_skill",
          args: { channel: "tiktok" },
          resultSummary: "skills/arbio-tiktok/SKILL.md v2",
        }),
        ev({
          ts: isoAgo(40 * MIN),
          client: "claude-desktop",
          tool: "get_brand",
          resultSummary: "5 colours, 10 rules, 3 skills",
        }),
      ];

      const timelines = groupRetrievalTimelines(events);
      expect(timelines).toHaveLength(1);

      const t = timelines[0];
      expect(t.client).toBe("claude-desktop");
      expect(t.channel).toBe("tiktok");
      expect(t.title).toBe("TikTok about winter stays in Kreuzberg");
      expect(t.initialScore).toBe(71);
      expect(t.finalScore).toBe(93);
      expect(t.finalVerdict).toBe("pass");
      expect(t.readCount).toBe(3);
      expect(t.policeCount).toBe(2);

      // Steps must be strictly chronological
      expect(t.steps.map((s) => s.chipLabel)).toEqual([
        "get_brand",
        "get_skill(tiktok)",
        "get_references",
        "brand_police 71 ✗2",
        "brand_police 93 ✓",
        "human keep → rule",
      ]);
      expect(t.steps[3].chipTone).toBe("fail");
      expect(t.steps[4].chipTone).toBe("pass");
      expect(t.steps[5].chipTone).toBe("proposal");
    });

    it("splits back-to-back outputs when a fresh get_brand starts after a passing brand_police", () => {
      const events: RetrievalEvent[] = [
        ev({ ts: isoAgo(60 * MIN), client: "claude-code", tool: "get_brand" }),
        ev({ ts: isoAgo(58 * MIN), client: "claude-code", tool: "get_skill", args: { channel: "linkedin" } }),
        ev({ ts: isoAgo(55 * MIN), client: "claude-code", tool: "brand_police", args: { kind: "linkedin" }, score: 89, resultSummary: "pass (89)" }),

        // 2 minutes later, same client starts a new output
        ev({ ts: isoAgo(53 * MIN), client: "claude-code", tool: "get_brand" }),
        ev({ ts: isoAgo(52 * MIN), client: "claude-code", tool: "get_skill", args: { channel: "instagram" } }),
        ev({ ts: isoAgo(50 * MIN), client: "claude-code", tool: "brand_police", args: { kind: "instagram" }, score: 92, resultSummary: "pass (92)" }),
      ];

      const timelines = groupRetrievalTimelines(events);
      expect(timelines).toHaveLength(2);
      // Returned newest-first
      expect(timelines[0].channel).toBe("instagram");
      expect(timelines[0].finalScore).toBe(92);
      expect(timelines[1].channel).toBe("linkedin");
      expect(timelines[1].finalScore).toBe(89);
    });
  });

  describe("computeOffBrandStats & parsePoliceIssues", () => {
    it("parses structured JSON, semicolon-delimited summaries, and rule: patterns", () => {
      const jsonEvent = ev({
        ts: isoAgo(1 * HOUR),
        client: "claude-desktop",
        tool: "brand_police",
        score: 68,
        resultSummary: JSON.stringify({
          verdict: "fail",
          score: 68,
          issues: [{ rule: "No alcohol in frame", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: "Remove glass" }],
        }),
      });
      expect(parsePoliceIssues(jsonEvent)).toEqual([
        { rule: "No alcohol in frame", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: "Remove glass" },
      ]);

      const textEvent = ev({
        ts: isoAgo(1 * HOUR),
        client: "claude-code",
        tool: "brand_police",
        score: 72,
        resultSummary: formatPoliceSummary("fail", 72, [
          { rule: "Never show guests' faces", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: "Swap" },
          { rule: "Sentence-case captions only", path: "identity/typography.md", source: "brandbook:p12", severity: "soft", fix: "Fix case" },
        ]),
      });
      expect(parsePoliceIssues(textEvent)).toEqual([
        { rule: "Never show guests' faces", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: null },
        { rule: "Sentence-case captions only", path: "identity/typography.md", source: "brandbook:p12", severity: "soft", fix: null },
      ]);

      const rulePatternEvent = ev({
        ts: isoAgo(1 * HOUR),
        client: "cursor",
        tool: "brand_police",
        score: 70,
        resultSummary: "fail | rule: No hype words | rule: Warm palette only",
      });
      expect(parsePoliceIssues(rulePatternEvent).map((i) => i.rule)).toEqual([
        "No hype words",
        "Warm palette only",
      ]);
    });

    it("aggregates weekly off-brand issues grouped by Rule, sorted descending for the bar chart", () => {
      const events: RetrievalEvent[] = [
        // 3x Never show guests' faces (case-insensitive merge), 2x Sentence-case captions only, 1x No alcohol in frame
        ev({
          ts: isoAgo(1 * DAY),
          client: "claude-desktop",
          tool: "brand_police",
          score: 65,
          resultSummary: formatPoliceSummary("fail", 65, [
            { rule: "Never show guests' faces", path: "identity/imagery.md", source: "slack:#marketing", severity: "hard", fix: "Swap" },
            { rule: "Sentence-case captions only", path: "identity/typography.md", source: "brandbook:p12", severity: "soft", fix: "Fix" },
          ]),
        }),
        ev({
          ts: isoAgo(2 * DAY),
          client: "claude-code",
          tool: "brand_police",
          score: 71,
          resultSummary: "fail (71) · issues: hard: never show guests' faces [identity/imagery.md]; soft: Sentence-case captions only",
        }),
        ev({
          ts: isoAgo(3 * DAY),
          client: "claude-desktop",
          tool: "brand_police",
          score: 60,
          resultSummary: "fail (60) · issues: Never show guests' faces; No alcohol in frame [identity/imagery.md] [src: slack:#marketing]",
        }),
        // Passing check (no issues)
        ev({
          ts: isoAgo(4 * HOUR),
          client: "claude-desktop",
          tool: "brand_police",
          score: 94,
          resultSummary: "pass (94) · 0 issues",
        }),
        // Outside 7-day window — must be excluded from weekly stats
        ev({
          ts: isoAgo(9 * DAY),
          client: "claude-desktop",
          tool: "brand_police",
          score: 50,
          resultSummary: "fail (50) · issues: Old rule from last month",
        }),
      ];

      const stats = computeOffBrandStats(events, { now: NOW, windowDays: 7 });

      expect(stats.totalChecks).toBe(4);
      expect(stats.passedChecks).toBe(1);
      expect(stats.failedChecks).toBe(3);
      expect(stats.passRate).toBe(25);
      expect(stats.totalIssues).toBe(6);

      expect(stats.rules.map((r) => ({ rule: r.rule, count: r.count, share: r.share }))).toEqual([
        { rule: "Never show guests' faces", count: 3, share: 50 },
        { rule: "Sentence-case captions only", count: 2, share: 33 },
        { rule: "No alcohol in frame", count: 1, share: 17 },
      ]);
      expect(stats.rules[0].path).toBe("identity/imagery.md");
      expect(stats.rules[0].source).toBe("slack:#marketing");
      expect(stats.rules[0].severity).toBe("hard");
      expect(stats.rules[0].clients).toEqual(["claude-code", "claude-desktop"]);
    });
  });

  describe("buildClientsDashboardData & helpers", () => {
    it("handles empty events cleanly and formats brand names", () => {
      const empty = buildClientsDashboardData([], { now: NOW });
      expect(empty.summary).toEqual({
        connectedClientsCount: 0,
        activeClients7d: 0,
        reads7d: 0,
        readsTotal: 0,
        checks7d: 0,
        checksTotal: 0,
        avgScore7d: null,
        avgScore: null,
        offBrandCaught7d: 0,
        totalEvents: 0,
      });
      expect(empty.eventsTruncated).toBe(false);
      expect(empty.connectedClients).toEqual([]);
      expect(empty.timelines).toEqual([]);
      expect(empty.offBrandStats.rules).toEqual([]);

      expect(formatBrandDisplayName("arbio", "# Arbio — Brand home\n\nQuiet stays.")).toBe("Arbio");
      expect(formatBrandDisplayName("my-brand", null)).toBe("My Brand");
    });
  });

  describe("untrusted Retrieval log input", () => {
    it("never returns inherited prototype values as client labels", () => {
      for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
        expect(formatClientName(name)).toBe(name);
      }
      expect(formatClientName("Claude-Desktop")).toBe("Claude Desktop");
    });

    it("ignores issues smuggled in tool args and count-only summaries", () => {
      const spoofed = ev({
        ts: isoAgo(1 * HOUR),
        client: "cursor",
        tool: "brand_police",
        args: { kind: "text", issues: [{ rule: "Fake rule", severity: "hard" }] },
        resultSummary: "pass 91: 0 hard, 0 soft",
        score: 91,
      });
      expect(parsePoliceIssues(spoofed)).toEqual([]);
      expect(inferVerdict(spoofed, [])).toBe("pass");

      const counted = ev({ ts: isoAgo(1 * HOUR), client: "cursor", tool: "brand_police", resultSummary: "fail 55: 1 hard, 0 soft", score: 55 });
      expect(parsePoliceIssues(counted)).toEqual([]);
      expect(inferVerdict(counted, [])).toBe("fail");
    });

    it("reads the Verdict from the start of the summary only", () => {
      const hardFail = ev({ ts: isoAgo(1 * HOUR), client: "c", tool: "brand_police", resultSummary: "fail (55) · 1 issue: hard: Escalate, needs human sign-off [voice/tone.md]", score: 55 });
      expect(inferVerdict(hardFail, parsePoliceIssues(hardFail))).toBe("fail");
      const pass = ev({ ts: isoAgo(1 * HOUR), client: "c", tool: "brand_police", resultSummary: "pass (90) · fixed previous fail", score: 90 });
      expect(inferVerdict(pass, parsePoliceIssues(pass))).toBe("pass");
      const unknown = ev({ ts: isoAgo(1 * HOUR), client: "c", tool: "brand_police", resultSummary: "error: timeout", score: 70 });
      expect(inferVerdict(unknown, [])).toBe("needs_human");
    });

    it("scrubs drafts, media and local paths from public args", () => {
      expect(
        scrubEventArgs({
          kind: "image",
          text: "secret draft",
          images: [{ base64: "AAAA", mime: "image/png" }],
          image_base64: "AAAA",
          scene: { a: 1 },
          path: "/Users/me/Desktop/draft.mp4",
          goal: "x".repeat(300),
        }),
      ).toEqual({ kind: "image", path: "draft.mp4", goal: `${"x".repeat(119)}…` });

      const data = buildClientsDashboardData(
        [ev({ ts: isoAgo(1 * MIN), client: "", tool: "brand_police", args: { kind: "text", text: "draft" }, resultSummary: "fail 70: 1 hard, 0 soft", score: 70 })],
        { now: NOW },
      );
      expect(data.allEvents[0].args).toEqual({ kind: "text" });
      expect(data.allEvents[0].verdict).toBe("fail");
      expect(data.allEvents[0].client).toBe("unknown");
      expect(data.timelines[0].steps[0].args).toEqual({ kind: "text" });
    });
  });

  describe("timeline grouping edge cases", () => {
    it("starts a new timeline on a second get_brand within the window and groups empty clients as unknown", () => {
      const events: RetrievalEvent[] = [
        ev({ ts: isoAgo(20 * MIN), client: "claude-desktop", tool: "get_brand" }),
        ev({ ts: isoAgo(19 * MIN), client: "claude-desktop", tool: "get_skill", args: { channel: "tiktok" } }),
        ev({ ts: isoAgo(15 * MIN), client: "claude-desktop", tool: "get_brand" }),
        ev({ ts: isoAgo(14 * MIN), client: "claude-desktop", tool: "get_skill", args: { channel: "linkedin" } }),
        ev({ ts: isoAgo(10 * MIN), client: "", tool: "get_brand" }),
        ev({ ts: isoAgo(9 * MIN), client: "unknown", tool: "ls" }),
      ];
      const timelines = groupRetrievalTimelines(events);
      expect(timelines.map((t) => [t.client, t.steps.length, t.channel])).toEqual([
        ["unknown", 2, null],
        ["claude-desktop", 2, "linkedin"],
        ["claude-desktop", 2, "tiktok"],
      ]);
    });

    it("attaches a human follow-up to the most recently active timeline", () => {
      const events: RetrievalEvent[] = [
        ev({ ts: isoAgo(15 * MIN), client: "claude-code", tool: "get_brand" }),
        ev({ ts: isoAgo(12 * MIN), client: "cursor", tool: "get_brand" }),
        ev({ ts: isoAgo(5 * MIN), client: "claude-code", tool: "brand_police", args: { kind: "tiktok" }, resultSummary: "pass (90)", score: 90 }),
        ev({ ts: isoAgo(3 * MIN), client: "studio", tool: "propose_change", args: { trigger: "studio" } }),
      ];
      const timelines = groupRetrievalTimelines(events);
      const claude = timelines.find((t) => t.client === "claude-code")!;
      expect(claude.steps.map((s) => s.tool)).toEqual(["get_brand", "brand_police", "propose_change"]);
    });
  });
});
