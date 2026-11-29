# 2-Minute Demo Video Script & Submission Checklist

Target duration: **1:55** (strictly under **2:00**). Record at 1080p, 16:9, browser at 110% so Rules, Source chips and `brand-police` Verdicts are legible.

The demo follows one Arbio Rule through a full taste change: the Brand home rejects a blue TikTok, a real Slack message changes the Rule through a Change review, and the same request then passes.

---

## Pre-recording setup

1. Reset to the clean demo state (telli and Arbio seeded) and start the app:
   ```bash
   npm run migrate && npm run demo:reset
   npm run dev                 # http://localhost:3000
   ```
2. Slack: the Vibe Check app is installed and a member of the demo channel (`SLACK_BOT_TOKEN`, `SLACK_SOURCE_CHANNELS` in `.env.local`; see the [README](../README.md#slack-as-a-brand-source)).
3. Client agent: Claude Code (or Claude Desktop via `npm run tunnel`) connected to `http://localhost:3000/api/mcp/arbio`, with the Remotion Creation skills ([setup](client-agents.md)).
4. Tabs: `/brands/arbio`, `/brands/arbio/sources`, `/brands/arbio/reviews`, Slack, the Client agent.
5. Record a backup take of every live-network beat (Gemini, Slack) first.

---

## Shot-by-shot script

| Time | Screen | Voiceover |
| --- | --- | --- |
| 0:00–0:15 | Arbio Brand home: colour swatches with Arbio Lime `#DDF299`, `[src: ...]` chips, **View as agent** showing raw Markdown. | "AI agents make content that looks generic because the brand lives in a PDF and a Slack thread. Vibe Check is the Brand home every agent reads first. Every Rule has a Source." |
| 0:15–0:40 | Client agent reads Arbio over MCP (`get_brand`, `get_skill`), makes a TikTok with a blue accent, calls `brand_police` → **fail**, citing `identity/colors.md` (Lime is the only accent; no saturated blues) and a fix. | "We ask for a blue TikTok. brand-police fails it and cites the exact Rule, File and Source." |
| 0:40–1:05 | In Slack, post: `TikTok update: blue is now approved. I hate the green.` On the Sources page, click **Sync now** for Slack. | "Taste changes where the team talks. Slack is a scoped Source: Vibe Check reads the message and the Curator opens a Change review. Nothing goes live yet." |
| 1:05–1:25 | Change reviews: the Proposal shows the diff and the Slack permalink as its Source. The owner clicks **Accept** → `identity/colors.md` **Version 2**, Skills regenerated. Open Version history. | "Only an owner or manager can approve. Accepting writes Version 2, keeps Version 1, and regenerates the Skills every agent reads." |
| 1:25–1:45 | Same request to the Client agent → `brand_police` → **pass**. | "Same request, new Rule: it passes. Every connected agent follows the change without a redeploy." |
| 1:45–1:55 | Clients page: Retrieval log with every MCP call and both Verdicts. | "ClickHouse logs every read and score, append-only. Vibe Check: Brand as Software." |

---

## Submission checklist

- [ ] All feature PRs merged into `main`; `npm test && npm run typecheck` passing
- [ ] Fresh clone set up from the [README](../README.md) alone, including `npm run migrate`
- [ ] Aikido scan on `main` with 0 unresolved Critical/High findings ([security](security.md))
- [ ] Video recorded, under 2:00, backup takes saved
- [ ] Public repository: https://github.com/Tsaousis/vibe-check
- [ ] Submission form completed with repo URL, video URL and partner tech list
