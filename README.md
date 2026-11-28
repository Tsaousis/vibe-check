# Vibe Check

The Brand home every AI agent reads before making anything public. Built for the Big Berlin Hack (Qontext track "Brand as Software"). Product spec: [`docs/spec.md`](docs/spec.md). Vocabulary: [`GLOSSARY.md`](GLOSSARY.md). Storage decision: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](docs/adr/0001-clickhouse-append-only-brand-store.md).

## Setup

Requirements: Node 20+ (tested on 24), npm, Docker (for local ClickHouse).

```bash
npm install
cp .env.example .env          # fill in keys you have; ClickHouse defaults match docker-compose
npm run db:up                 # local ClickHouse on :8123 (user default / password vibe)
npm run migrate               # creates the database and tables
npm run seed                  # loads fixture Brand homes (telli, Arbio) from fixtures/brands/
npm run dev                   # http://localhost:3000
```

- Context view: http://localhost:3000/brands/arbio
- MCP endpoint (streamable HTTP, one per Brand): `http://localhost:3000/api/mcp/<brand>`

Connect Claude Code:

```bash
claude mcp add --transport http arbio "http://localhost:3000/api/mcp/arbio?client=claude-code"
claude mcp list   # arbio: ... ✔ Connected
```

For Claude Desktop, run `npm run tunnel` (cloudflared quick tunnel) and add the printed URL as a custom connector. Tools, tunnel, connector setup and the demo Creation skills (Remotion for TikTok, a LinkedIn skill): [`docs/client-agents.md`](docs/client-agents.md).

To use ClickHouse Cloud instead of Docker, set `CLICKHOUSE_URL` (e.g. `https://<host>.clickhouse.cloud:8443`), `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` and run `npm run migrate && npm run seed`.

## Slack Curator bot

Someone states taste in Slack ("@vibecheck bro, we don't do it this way. No faces of guests, and no alcohol. Ever."); the Curator (Gemini) replies in-thread with a Proposal ("Add these 2 rules?") and Yes / Edit / No buttons. Yes writes new File Versions, regenerates the affected Skills and replies "Live. Skills regenerated (...)". Untagged messages in watched channels are read too; small talk is ignored. The same Proposal shows up in Change reviews (`proposal_events`); a decision made there updates the Slack message within ~5 s.

The bot runs next to the app in Socket Mode (no public URL):

1. https://api.slack.com/apps → Create New App → From a manifest → paste [`slack/manifest.yml`](slack/manifest.yml) → install to the demo workspace.
2. Basic Information → App-Level Tokens → generate one with `connections:write` → `SLACK_APP_TOKEN` (`xapp-...`). OAuth & Permissions → Bot User OAuth Token → `SLACK_BOT_TOKEN` (`xoxb-...`). Put both in `.env.local`, plus `GEMINI_API_KEY`.
3. Optional: `SLACK_BRAND` (default `arbio`) and `SLACK_WATCH_CHANNELS` (default `marketing`; comma-separated, `*` = every channel the bot is in).
4. In Slack: create #marketing and `/invite @vibecheck`.
5. `npm run dev` in one terminal, `npm run slack` in another.

Code: `src/agents/curator.ts` (Gemini prompt + validation), `src/brand-service/propose.ts` (Curator → Proposal with File changes), `src/brand-service/skills.ts` (default Skill writer used by `accept`; VIB-17 can replace it via `skillWriter`), `src/slack/flow.ts` (Slack-free message → Proposal → decision flow, tested in `tests/curator.test.ts`), `src/slack/blocks.ts` (Block Kit + Edit modal), `src/slack/bot.ts` (`@slack/bolt` wiring).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server (UI, API, MCP) |
| `npm run migrate` | Applies `db/migrations/*.sql` not yet applied |
| `npm run slack` | Slack Curator bot (Socket Mode); needs `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`, `GEMINI_API_KEY` |
| `npm run seed [brand...]` | Seeds fixture Brand homes; idempotent (new Version only on change) |
| `npm run figma -- <brand> <figma-file-url>` | Imports a Figma library (colour/text styles, variables, logo frames) into the Brand's identity Files and Assets. `--record <name>` saves the API responses as a fixture, `--replay <name>` uses one instead of the API |
| `npm run demo:reset` | Restores the exact demo state offline: drops the database and Assets, re-seeds telli + Arbio only (Qontext absent, to onboard live) |
| `npm run import:brandbook -- <brand> <url\|file.pdf>... [--snapshot]` | Imports a brand book (guidelines site and/or PDF) into high-Confidence Files tagged `[src: brandbook:<page>]`; `--snapshot` writes the Brand home to `fixtures/brands/<brand>/` |
| `npm test` | Seam tests against a throwaway ClickHouse database (created and dropped per run) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run tunnel [-- port]` | cloudflared quick tunnel to the app; prints per-Brand MCP URLs for Claude Desktop / Claude Code |
| `npm run mcp:smoke -- [url]` | Real MCP client against an endpoint (default `$APP_BASE_URL/api/mcp/arbio`): lists tools, calls the brand tools |
| `npm run events -- [brand] [limit]` | Latest Retrieval log Events from ClickHouse |

Tests need ClickHouse running (`npm run db:up`). Gemini and Tavily are replaced by recorded fixtures (`fixtures/recordings/`); record new ones with real keys and `VIBE_RECORD_FIXTURES=1`.

## Architecture / where to add things

```
src/
  domain/          Shared types: BrandFile, FileVersion, Rule + source tags [src: kind:detail], Proposal,
                   PoliceResult/Verdict, RetrievalEvent, RawSource. Import from "@/domain".
  brand-store/     Core seam. BrandStore interface (types.ts) + ClickHouse implementation. Files, Versions,
                   grep/search, Assets (local disk), proposal_events, Retrieval log. Nothing else touches ClickHouse.
  brand-service/   Second seam. onboard, answerConflict, propose, accept, reject, police, scoutReferences.
                   UI, Slack bot, MCP tools and onboarding call this. propose/accept/reject work; the rest are typed stubs.
  agents/          Gemini agents, one file each (curator.ts). Called only from brand-service.
  slack/           Curator Slack bot: flow.ts (Slack-free logic), blocks.ts (Block Kit), bot.ts (@slack/bolt).
  mcp/             MCP server per Brand. tools/<tool>.ts = one tool each (defineTool), registered in tools/index.ts.
                   Every tool call is written to the Retrieval log automatically.
  connectors/      One file per connector producing RawSource[]; register in connectors/index.ts.
  ai/              Llm (Gemini) and Research (Tavily) interfaces, live clients, recorded-fixture replay.
  app/             Next.js App Router: / (Brands), /brands/[brand] (Context view), /api/mcp/[brand] (MCP),
                   /api/brands/[brand]/assets/... (Assets).
  lib/             env, ClickHouse client, migrate, seed.
db/migrations/     ClickHouse SQL, applied in order by `npm run migrate`.
fixtures/brands/   Demo Brand homes: <brand>/files/**.md, <brand>/assets/** and assets.json (original Asset URLs).
                   telli is imported from brand.telli.com; Arbio is curated from arbio.com.
fixtures/brandbooks/ Public brand-book PDFs used as fixtures (Make's brand guidelines).
tests/             Seam tests (brand-store, brand-service, MCP over HTTP).
```

- **New MCP tool**: add `src/mcp/tools/<name>.ts` exporting `defineTool({...})`, add it to `src/mcp/tools/index.ts`, add a case to `tests/mcp.test.ts`.
- **New brand-service operation**: implement it in `src/brand-service/<op>.ts` and replace the stub in `src/brand-service/index.ts`.
- **New connector**: add `src/connectors/<id>.ts` implementing `Connector`, register it in `src/connectors/index.ts`.
- **Schema change**: add `db/migrations/00N_<name>.sql` (append-only: never UPDATE/DELETE Files).

### Storage model (ADR-0001)

- `file_versions`: every write inserts a new Version; the current File is the latest Version per `(brand, path)`; a deletion is a Version with `deleted = 1`.
- `proposal_events`: Proposal status transitions (`pending` → `accepted` | `rejected`); the latest event wins.
- `events`: Retrieval log (what each Client agent read, brand-police scores).
- Assets: `ASSETS_DIR/<brand>/<path>` on disk, metadata (original URL, date, sha256) in a sidecar.

### Figma connector

`src/connectors/figma.ts` reads a Figma file with `FIGMA_TOKEN`: colour and text styles (file + published styles), local variables (Enterprise plan only; skipped and logged otherwise) and logo frames (frames/components named like `logo`, `wordmark`, `logomark`, exported as SVG). `src/brand-service/figma.ts` writes them into `identity/colors.md`, `identity/typography.md`, `identity/tokens.md` and `identity/logo.md` inside a `<!-- figma:start -->...<!-- figma:end -->` section (replaced on re-import, new Version only on change), with every Rule tagged `[src: figma:<fileKey>/<style>]`, and stores logo exports as Assets under `logo/figma-*.svg`. Onboarding runs it with `onboard(brand, url, { connectors: ["figma"], targets: { figma: "<figma-file-url>" } })`. Try it offline: `npm run figma -- arbio aRb1oBrandL1brary --replay arbio-library`.

## Environment

See [`.env.example`](.env.example) for every variable (ClickHouse, Gemini, Tavily, Slack, Figma). `.env` and `.env.local` are gitignored; never commit secrets.

## Claude Desktop dry run (pending human run)

Status: **pending human run**. Already verified from the dev VM (not Claude Desktop): through a cloudflared quick tunnel, a real MCP client (`npm run mcp:smoke`) and Claude Code (`claude mcp list` ✔ Connected) reach the Arbio endpoint; `get_brand`, `get_skill("tiktok")`, `get_direction`, `search` and `get_references` return Arbio content, and each call writes one Event to ClickHouse.

Run on a laptop with Claude Desktop (steps in [`docs/client-agents.md`](docs/client-agents.md)) and fill in the results:

- [ ] `npm run dev` + `npm run tunnel`; custom connector added with the printed URL (`...?client=claude-desktop`). Connector shows the tools: yes / no
- [ ] In a chat, `get_brand`, `get_skill("tiktok")`, `get_direction` and `search` ("winter") return Arbio content: yes / no
- [ ] `npm run events -- arbio 10` shows one Event per call with client `claude-desktop`: yes / no
- [ ] Claude mentions or follows the brand_police instruction (server instructions / end of `get_skill`): yes / no
- [ ] Remotion skills uploaded (Settings > Capabilities > Skills, code execution on); Claude can create a Remotion project in the sandbox (`npm install` works): yes / no
- [ ] `npx remotion render` produces an MP4 in the sandbox (Chrome Headless Shell download + render): **render works / doesn't** (error: ...)
- [ ] The rendered MP4 (or frames / scene spec) can be sent to `brand_police` from Desktop (once VIB-10 lands): **brand_police reachable / not**
- [ ] LinkedIn post via `creation-skills/linkedin-post` + `get_skill("linkedin")`: yes / no

Decision: **Desktop / Code** for the on-stage Client agent (go/no-go). Fallback per spec: Claude Code (local render, local MCP) if Desktop can't render or reach brand_police.

