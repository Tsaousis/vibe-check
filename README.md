# Vibe Check

**The Brand home every AI agent reads before making anything public.**

Built for the Big Berlin Hack (Qontext track — *Brand as Software*). Vibe Check builds a structured, versioned **Brand home** from a company's website, brand book, Figma library and Slack, learns taste from what the team says in one tap, serves Brand context and **Skills** to any **Client agent** over MCP, and checks every output with **brand-police** before it goes public.

- Product spec: [`docs/spec.md`](docs/spec.md)
- Domain vocabulary: [`GLOSSARY.md`](GLOSSARY.md)
- Storage ADR: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](docs/adr/0001-clickhouse-append-only-brand-store.md)
- Technical reference for the jury (MCP tools, brand-police contract, Brand home layout): [`docs/technical-reference.md`](docs/technical-reference.md)
- Partner APIs, frameworks & tools: [`docs/tech-stack.md`](docs/tech-stack.md)
- Connecting Claude Desktop / Claude Code & Creation skills: [`docs/client-agents.md`](docs/client-agents.md)
- Security & Aikido scan: [`docs/security.md`](docs/security.md)
- 2-minute demo video script & submission checklist: [`docs/demo-script.md`](docs/demo-script.md)

---

## Architecture overview

Vibe Check is a **single Next.js (App Router) TypeScript application** with a companion **Slack Curator bot** running in Socket Mode, backed exclusively by **ClickHouse** in an append-only model ([ADR-0001](docs/adr/0001-clickhouse-append-only-brand-store.md)).

```text
  Client agents (Claude Desktop, Claude Code, Cursor, n8n)
        │  Streamable HTTP MCP (/api/mcp/<brand>)
        ▼
┌───────────────────────────────────────────────────────────────────┐
│  Next.js App (Web UI · Internal API · MCP Server · Asset Routes)  │
│                                                                   │
│  src/mcp/            Per-Brand MCP tools + Retrieval log hook     │
│  src/brand-service/  Operations: onboard, propose, accept/reject, │
│                      police, scoutReferences, figma, brandbook    │
│  src/agents/         Gemini agents (Curator on main; Onboarding,  │
│                      Skill writer, brand-police, Ref. scout: #2)  │
│  src/connectors/     RawSource[] fetchers (web, PDF, Figma, ...)  │
│  src/brand-store/    Core storage seam (hides ClickHouse & disk)  │
└───────────────┬───────────────────────────────────┬───────────────┘
                │                                   │
                ▼                                   ▼
   ┌─────────────────────────┐          ┌───────────────────────┐
   │  ClickHouse (ADR-0001)  │          │  Local disk Assets    │
   │  • file_versions        │          │  data/assets/<brand>/ │
   │  • proposal_events      │          │  + .meta/*.json       │
   │  • events (Retrieval)   │          └───────────────────────┘
   └────────────▲────────────┘
                │  Socket Mode (@slack/bolt)
   ┌────────────┴────────────┐
   │  Slack Curator Bot      │  ("no faces, no alcohol" → Yes/Edit/No)
   │  npm run slack          │
   └─────────────────────────┘
```

### Core seams & storage rules

- **`src/brand-store`**: The only module allowed to import `src/lib/clickhouse.ts`. Never runs `UPDATE` or `DELETE` (ADR-0001):
  - `file_versions`: every write inserts a new immutable **Version**; the current **File** is the latest Version per `(brand, path)`; deletion writes a Version with `deleted = 1`.
  - `proposal_events`: **Proposal** status transitions (`pending` → `accepted` | `rejected`); the latest event wins.
  - `events`: **Retrieval log** recording every MCP tool call and `brand-police` score.
  - **Assets**: stored on local disk at `ASSETS_DIR/<brand>/<path>` with sidecar metadata (original URL, fetch date, SHA-256) in `.meta/<path>.json`.
- **`src/brand-service`**: Second seam called by the UI, Slack bot, MCP tools, and CLI scripts. Accepting a **Proposal** writes new File Versions and regenerates affected **Skills** in one step.
- **Client agents create; Vibe Check never renders content itself**: Client agents bring their own **Creation skills** (e.g. Remotion for TikTok MP4s, `creation-skills/linkedin-post` for LinkedIn) and read this Brand's **Skills**, **Rules**, and **References** over MCP before calling `brand_police`.

---

## Setup from a fresh clone

### Requirements

- **Node.js 20+** (tested on Node 24) and **npm**
- **Docker** (for local ClickHouse) — or a **ClickHouse Cloud** instance
- Optional for live AI / integrations: `GEMINI_API_KEY`, `TAVILY_API_KEY`, Slack tokens (`SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`), `FIGMA_TOKEN`, `NOTION_TOKEN`, a Canva app (`CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`), and `cloudflared` (for Claude Desktop)

### 1. Install and configure environment

```bash
git clone https://github.com/Costopoulos/vibe-check.git
cd vibe-check
npm install
cp .env.example .env
```

Default ClickHouse values in `.env.example` match `docker-compose.yml` (`http://localhost:8123`, user `default`, password `vibe`, database `vibe_check`). Add `GEMINI_API_KEY` (and optionally `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`) to `.env` or `.env.local`.

> **Using ClickHouse Cloud instead of Docker**: set `CLICKHOUSE_URL` (e.g. `https://<host>.clickhouse.cloud:8443`), `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, and `CLICKHOUSE_DATABASE` in `.env`, skip `npm run db:up`, and run `npm run migrate && npm run seed`.

### 2. Start ClickHouse, migrate, seed, and run

```bash
npm run db:up          # starts local ClickHouse on :8123
npm run migrate        # creates database and append-only tables
npm run seed           # loads pre-built Brand homes (telli, Arbio) from fixtures/brands/
npm run dev            # starts Next.js app on http://localhost:3000
```

Open:
- Brands index: http://localhost:3000
- Context view (Arbio): http://localhost:3000/brands/arbio
- Context view (telli): http://localhost:3000/brands/telli
- Per-Brand MCP endpoint: `http://localhost:3000/api/mcp/<brand>`

### 3. Demo reset (one command, offline)

Before any demo run or recording, restore the exact clean demo state — drops the ClickHouse database and local Assets, then re-seeds **telli** and **Arbio** only (leaving **Qontext** absent so it can be onboarded live):

```bash
npm run demo:reset
```

---

## Connecting Client agents (Claude Code & Claude Desktop)

Full instructions, Creation skills setup (Remotion for TikTok + `creation-skills/linkedin-post`), and example prompts live in [`docs/client-agents.md`](docs/client-agents.md).

### Claude Code (local, no tunnel needed)

```bash
claude mcp add --transport http arbio "http://localhost:3000/api/mcp/arbio?client=claude-code"
claude mcp list   # arbio: ... ✔ Connected
```

### Claude Desktop (via cloudflared quick tunnel)

Claude Desktop calls custom connectors from Anthropic's cloud, so `localhost` is exposed via a zero-config `cloudflared` quick tunnel:

```bash
npm run dev            # terminal 1
npm run tunnel         # terminal 2 (prints per-Brand HTTPS MCP URLs)
```

In Claude Desktop (or claude.ai): **Settings → Connectors → Add custom connector** → paste the printed `https://<random>.trycloudflare.com/api/mcp/arbio?client=claude-desktop` URL (leave OAuth blank).

Verify the endpoint and Retrieval log from the CLI:

```bash
npm run mcp:smoke -- "http://localhost:3000/api/mcp/arbio"
npm run events -- arbio 10
```

---

## Slack Curator bot

When someone states taste in Slack (e.g. `"@vibecheck bro, we don't do it this way. No faces of guests, and no alcohol. Ever."`), the **Curator** (Gemini) replies in-thread with a **Proposal** (*"Add these 2 rules?"*) and **Yes / Edit / No** buttons. Tapping **Yes** writes new File Versions, regenerates affected Skills, and replies *"Live. Skills regenerated (...)"*. Untagged messages in watched channels are monitored too; small talk is ignored. Decisions made in the web Change reviews UI sync back to Slack within ~5 seconds.

A mention is routed by what it asks for; anything else is taste for the Curator:

| Mention | What happens |
| --- | --- |
| `@vibecheck what accent colour do we use?` | Answers with the matching Rules, their File, Confidence and `[src: …]` tags; says so when the Brand home has no answer |
| `@vibecheck check: <caption>` / a link / an attached image | Runs brand-police and replies with the Verdict, score and issues (Rule, File, Source, fix) |
| `@vibecheck why no hotel lobbies?` | Explains the Rule: its File and Version, every Source, the File's Confidence and who last changed it |
| `@vibecheck no faces of guests. Ever.` | Proposal with Yes / Edit / No; Yes goes through Change review and regenerates only the affected Skills |

The bot runs in **Socket Mode** (no public webhook needed):

1. Go to https://api.slack.com/apps → **Create New App → From a manifest** → paste [`slack/manifest.yml`](slack/manifest.yml) → install to your workspace.
2. **Basic Information → App-Level Tokens** → generate a token with `connections:write` → set `SLACK_APP_TOKEN` (`xapp-...`).
3. **OAuth & Permissions → Bot User OAuth Token** → set `SLACK_BOT_TOKEN` (`xoxb-...`). Add both plus `GEMINI_API_KEY` to `.env.local`.
4. Optional: `SLACK_BRAND` (default `arbio`) and `SLACK_WATCH_CHANNELS` (default `marketing`; comma-separated or `*`).
5. Create `#marketing` in Slack and run `/invite @vibecheck`.
6. Run `npm run dev` in terminal 1 and `npm run slack` in terminal 2.

### Slack as a Brand Source

The same app reads Slack (read-only) as a **Source**: every message, thread reply and shared file (text and PDF content) in the channels it is a member of, with author, time, channel and permalink. Records are stored as read in `source_records` and stay **unreviewed**: they feed the onboarding compiler, where Rules cite each conversation as `[src: slack:<workspace>.slack.com/archives/<channel>/p<ts>]`, and never become Rules on their own.

- **Scope**: `SLACK_SOURCE_CHANNELS` (default `*` = every channel the app is in; names or ids) minus `SLACK_SOURCE_EXCLUDE` (admin exclusions). Onboarding can narrow it with `targets.slack` / `targets.slackExclude`.
- **Setup backfill**: selecting Slack in onboarding (or `npm run slack:sync [brand]`) backfills full history the first time.
- **Keep syncing**: later runs read only what is new since the saved cursor (new messages, and new replies in threads active in the last 30 days). Set `SLACK_SOURCE_SYNC_MINUTES` to sync on an interval while `npm run slack` runs.
- **Change reviews**: `SLACK_SOURCE_PROPOSE=1` sends conversations with new activity to the Curator (max 10 per sync); taste opens a Proposal, nothing goes live without Yes.
- **Status**: every sync is appended to `source_sync_runs` with `status` (`ok` / `partial` / `failed`), counts (new, changed, unchanged, skipped, failed), the Change reviews it opened, the saved checkpoint, and an error with `retryable`, `retryAt` and the `action` to take. `BrandService.slackSyncStatus(brand)` returns the last run, last successful sync and next retry. A channel that fails keeps its checkpoint, so the next sync retries it.
- **Scopes**: `channels:read`, `groups:read`, `channels:history`, `groups:history`, `users:read`, `files:read` (reinstall the app after adding `files:read`).

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server (UI, API, MCP) |
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Seam tests against a throwaway ClickHouse database (created & dropped per run; offline via recorded fixtures) |
| `npm run db:up` | Starts local ClickHouse via `docker-compose.yml` |
| `npm run migrate` | Applies pending SQL files in `db/migrations/` |
| `npm run seed [brand...]` | Seeds fixture Brand homes idempotently (new Version only on change) |
| `npm run demo:reset` | Drops DB + Assets and re-seeds `telli` + `arbio` only (`qontext` absent for live onboarding) |
| `npm run slack` | Starts the Slack Curator bot in Socket Mode |
| `npm run slack:sync [brand]` | Backfills, then incrementally syncs, Slack into unreviewed Source records |
| `npm run tunnel [-- port]` | Opens a `cloudflared` quick tunnel and prints per-Brand MCP URLs |
| `npm run mcp:smoke -- [url]` | Runs a real MCP client against an endpoint and verifies Brand tools |
| `npm run events -- [brand] [limit]` | Prints latest Retrieval log events from ClickHouse |
| `npm run figma -- <brand> <url>` | Imports Figma colour/text styles, variables, and SVG logo frames (`--replay arbio-library` for offline demo) |
| `npm run canva:auth` | Canva OAuth (authorization code + PKCE) on `127.0.0.1:3001`; stores the access + refresh token in `.canva-token.json` (mode 600) |
| `npm run canva -- <brand> [--design <id\|url>]... [--query <text>]` | Imports Canva designs (PNG exports as Assets + `exemplary/canva-<slug>.md`), observed colours and brand templates (`--replay halden` for offline demo) |
| `npm run notion -- <brand> <url...>` | Imports Notion pages and databases readable with `NOTION_TOKEN` into voice/identity/direction Files (`--replay halden` for offline demo) |
| `npm run import:brandbook -- <brand> <url\|file.pdf>` | Imports a brand book (web or PDF) into high-Confidence Files tagged `[src: brandbook:<page>]` |

> Tests require a running ClickHouse (`npm run db:up`). Gemini, Tavily, and HTTP fetches replay from `fixtures/recordings/`; record missing fixtures with real keys and `VIBE_RECORDED_FIXTURES=1 VIBE_RECORD_FIXTURES=1` (replay mode must stay on; `VIBE_RECORD_FIXTURES=1` alone calls the live services without saving).

---

## Repository structure

```text
src/
  domain/          Shared types: BrandFile, FileVersion, Rule, [src: kind:detail], Proposal,
                   PoliceResult/Verdict, RetrievalEvent, RawSource. Import from "@/domain".
  brand-store/     Core seam (BrandStore + ClickHouseBrandStore + DiskAssets). Only module touching ClickHouse.
  brand-service/   Second seam: onboard, answerConflict, propose, accept, reject, police, scoutReferences, figma, notion, canva, brandbook.
  agents/          Gemini agents: Curator (src/agents/curator.ts); Onboarding, Skill writer, brand-police, Reference scout land with PR #2.
  slack/           Slack Curator bot: flow.ts (Slack-free logic), blocks.ts (Block Kit), bot.ts (@slack/bolt).
  mcp/             Per-Brand MCP server. One file per tool in tools/<tool>.ts, registered in tools/index.ts.
  connectors/      RawSource[] connectors (brandbook-web, brandbook-pdf, figma, notion, canva, ...), registered in connectors/index.ts.
  ai/              Llm (Gemini) and Research (Tavily) interfaces, live clients, recorded-fixture replay.
  app/             Next.js App Router: / (Brands), /brands/[brand] (Context), /api/mcp/[brand] (MCP), /api/brands/[brand]/assets/...
  lib/             env, ClickHouse client, migrate, seed, demo-reset, snapshot.
creation-skills/   Client-side Creation skills (linkedin-post/SKILL.md).
db/migrations/     Append-only ClickHouse SQL migrations.
docs/              Spec, ADRs, jury technical reference, tech stack, Client agent guide, security, demo script.
fixtures/          Demo Brand homes (arbio, telli), brand-book PDFs, and recorded AI/HTTP fixtures.
slack/             Slack App manifest (manifest.yml).
tests/             Seam tests (brand-store, brand-service, MCP over HTTP, Curator, Figma, Notion, Canva, brand-book).
```

### Figma connector quick try (offline)

`src/connectors/figma.ts` reads colour/text styles, local variables (Enterprise; skipped gracefully otherwise), and logo frames (exported as SVG) into `identity/colors.md`, `identity/typography.md`, `identity/tokens.md`, and `identity/logo.md` inside `<!-- figma:start -->...<!-- figma:end -->` markers with `[src: figma:<fileKey>/<style>]` tags:

```bash
npm run figma -- arbio aRb1oBrandL1brary --replay arbio-library
```

### Canva connector

`src/connectors/canva.ts` uses the [Canva Connect API](https://www.canva.dev/docs/connect/) and writes through `src/brand-service/canva.ts` (new Versions only, inside `<!-- canva:start -->...<!-- canva:end -->` markers, every Rule tagged `[src: canva:https://www.canva.com/design/<id>/view]`):

| Canva API | Brand home |
| --- | --- |
| `GET /v1/designs` (search, `--query`) or `GET /v1/designs/{id}` (`--design`) + PNG export job (`POST /v1/exports`, polled) | `assets/canva/<slug>[-p<n>].png` Assets and `exemplary/canva-<slug>.md` (Confidence high) |
| Large flat colours measured in those PNGs (no LLM) | a "From Canva" section in `identity/colors.md` (Confidence medium, observed) |
| `GET /v1/brand-templates` (Canva plan with brand templates: Pro, Teams, Enterprise) | `references/canva.md` + template thumbnail Assets |
| `GET /v1/folders/{id}/items?item_types=image` (`--folder <id>`, needs `folder:read`) | uploaded images listed in `references/canva.md` + thumbnail Assets |

The Connect API exposes no Brand Kit (colours, fonts, logos), so the connector does not claim any: colours are measured from exported designs and labelled as observed. Brand templates, folders and exports the token may not read are skipped with a log line, not an error.

Setup (once):

1. In the Canva Developer Portal, open [Your apps](https://www.canva.com/developers/apps) > **Create an app**, choose **Anyone on Canva** (a public app: OAuth authorization code + PKCE on behalf of the signed-in user; you can use it on your own account without Canva's review). Don't pick "No Canva sign-in required": service apps use client credentials, need a Business/Teams/Nonprofit plan plus API credits, and this connector does not support them.
2. Go to **Outside Canva** > **Start integrating**, then on **Outside Canva > Configuration** check that **Canva REST APIs** is on.
3. Under **Credentials** on the same page, note the **Client ID** and click **Generate secret** (shown once). Put them in `.env` as `CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET`; never commit them.
4. Under **Scopes** select Read for `design:meta`, `design:content`, `asset` and `brandtemplate:meta`, i.e. the scope names `design:meta:read design:content:read asset:read brandtemplate:meta:read` (`CANVA_SCOPES` default). For `--folder` also select Read for `folder` and add `folder:read` to `CANVA_SCOPES`: Canva rejects requests for scopes the app hasn't selected, and a write scope doesn't imply read.
5. On **Outside Canva > Redirect URLs** set URL 1 to `http://127.0.0.1:3001/oauth/redirect` (`CANVA_REDIRECT_URI` default; the redirect must match a registered URL exactly, so use `127.0.0.1`, not `localhost`).
6. `npm run canva:auth`, open the printed URL, allow access. The token lands in `.canva-token.json` (gitignored, mode 600). Access tokens last about 4 hours; the connector refreshes them with the stored refresh token and saves the new pair. `CANVA_TOKEN` overrides the file with a raw access token (never refreshed).

Run:

```bash
npm run canva -- halden --query halden                      # search designs + brand templates
npm run canva -- halden --design https://www.canva.com/design/DAG.../edit --design DAG...
npm run canva -- halden                                     # the 6 most recently edited designs
npm run canva -- halden --query halden --replay halden      # offline, synthetic Halden recording
npm run canva -- halden --query halden --record my-brand    # save live responses as a fixture (no tokens)
```

Onboarding's "Connect my sources" has a Canva toggle (local app only) taking optional design URLs or a search. `fixtures/recordings/canva/halden.json` is synthetic: the fictional Copenhagen ceramics studio from `fixtures/mock/halden/canva` (four designs: IG post, IG story, newsletter header, Pinterest pin; two brand templates; their PNG exports) in this connector's recording format, plus a hand-written folder with one uploaded image.

### Notion connector

`src/connectors/notion.ts` reads Notion pages and databases through the official REST API with a personal access token or internal connection token (`Notion-Version: 2026-03-11`): each page's blocks (paginated, nested children, child pages and linked databases) are converted to Markdown, and database rows are read through the database's data source. Reading is bounded (25 pages, 400 blocks per page, nested blocks 3 levels deep, 25 rows per database, child pages 1 level below a target; all overridable via `NotionOptions`); anything cut off is logged, never silently dropped. `src/brand-service/notion.ts` then routes each heading section by its title (voice, values, colours, typography, logo, imagery, campaigns) to `voice/`, `identity/` or `direction/` Files: list items, to-dos and table rows become Rules tagged `[src: notion:<page url>]` (Confidence high, sections under a "Don't" heading become "Don't:" Rules), paragraphs stay as context. Each File gets one `<!-- notion:start -->...<!-- notion:end -->` section that is replaced on re-import, so unchanged pages write no new Version and the team's own Rules are never touched. No LLM is involved.

`NOTION_TOKEN` takes either kind of Notion token; both are sent as `Authorization: Bearer <token>`:

1. **Personal access token (recommended):** in the [Developer portal](https://app.notion.com/developers/connections) → **Personal access tokens** → **New token**, give it the **Notion API** capability. It acts as you, so it reads every page and database you can open; no page sharing needed.
2. **Internal connection (alternative, e.g. a shared bot):** in the [Developer portal](https://app.notion.com/developers/connections) → **New connection** → **Internal**, pick the workspace and keep only the **Read content** capability. Then share each page or database with it: open it in Notion → **•••** → **Connections** → add the connection (sharing a parent page shares its children). Unshared pages come back as 404 and are reported as skipped.
3. Put the token in `.env.local` as `NOTION_TOKEN=ntn_...` (never commit it).
4. Import (copy URLs with **Share → Copy link**; bare 32-character IDs work too):

```bash
npm run notion -- halden https://www.notion.so/halden/Brand-voice-<id> https://www.notion.so/halden/<database-id>?v=<view>
npm run notion -- halden <url...> --record halden   # also save the API responses to fixtures/recordings/notion/halden.json
npm run notion -- halden --replay halden            # offline: synthetic Halden recording, no token needed
```

In the onboarding UI, toggle **Notion** and paste one or more URLs (space-separated); it runs on the local app only, like Figma. With `VIBE_RECORDED_FIXTURES=1` and no `NOTION_TOKEN`, onboarding replays every recording under `fixtures/recordings/notion/`. The Halden recording there is synthetic (a fictional Copenhagen ceramics studio), not a real workspace.

---

## Environment variables

See [`.env.example`](.env.example) for the complete list (`CLICKHOUSE_*`, `ASSETS_DIR`, `APP_BASE_URL`, `GEMINI_*`, `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`, `NOTION_TOKEN`, `CANVA_*`, `VIBE_RECORDED_FIXTURES`). `.env`, `.env.local` and `.canva-token.json` are gitignored; never commit secrets.

---

## Claude Desktop dry run (pending human run)

Status: **pending human run**. Already verified from the dev VM (not Claude Desktop): through a `cloudflared` quick tunnel, `npm run mcp:smoke` and Claude Code (`claude mcp list` ✔ Connected) reach the Arbio endpoint; `get_brand`, `get_skill("tiktok")`, `get_direction`, `search`, and `get_references` return Arbio content and log one Event per call in ClickHouse.

Run on the demo laptop with Claude Desktop (steps in [`docs/client-agents.md`](docs/client-agents.md)) and fill in the results:

- [ ] `npm run dev` + `npm run tunnel`; custom connector added (`...?client=claude-desktop`) and tools visible
- [ ] `get_brand`, `get_skill("tiktok")`, `get_direction`, and `search` return Arbio content
- [ ] `npm run events -- arbio 10` shows one Event per call with client `claude-desktop`
- [ ] Claude follows the `brand_police` instruction from server instructions / `get_skill`
- [ ] Remotion skills uploaded (Code execution enabled); `npx remotion render` produces MP4 in sandbox (fallback: Claude Code local render)
- [ ] Rendered MP4 / frames / scene spec sent to `brand_police`
- [ ] LinkedIn post generated via `creation-skills/linkedin-post` + `get_skill("linkedin")`

Decision: **Desktop / Code** for the on-stage Client agent (go/no-go). Fallback per spec: Claude Code (local render, local MCP) if Desktop can't render or reach `brand_police`.
