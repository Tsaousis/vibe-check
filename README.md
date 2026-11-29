# Vibe Check

<img width="1619" height="848" alt="image" src="https://github.com/user-attachments/assets/f7ad42e1-992a-4726-836e-34ff926b1f9d" />

**Help your agents make content that is undeniably yours.**

Built for the Big Berlin Hack (Qontext track — *Brand as Software*). Vibe Check is the Brand home every AI agent reads before making anything public. It builds a structured, versioned **Brand home** from a company's website, brand book, Figma, Notion, Canva and Slack, learns taste from what the team says in one tap, serves Brand context and **Skills** to any **Client agent** over MCP, and checks every output with **brand-police** before it goes public.

- Product spec: [`docs/spec.md`](docs/spec.md)
- Domain vocabulary: [`GLOSSARY.md`](GLOSSARY.md)
- Storage ADR: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](docs/adr/0001-clickhouse-append-only-brand-store.md)
- Technical reference for the jury (MCP tools, HTTP API, access control, onboarding & approval, brand-police contract, Source sync, storage): [`docs/technical-reference.md`](docs/technical-reference.md)
- Partner APIs, frameworks & tools: [`docs/tech-stack.md`](docs/tech-stack.md)
- Connecting Claude Desktop / Claude Code & Creation skills: [`docs/client-agents.md`](docs/client-agents.md)
- Security & Aikido scan: [`docs/security.md`](docs/security.md)
- 2-minute demo video script & submission checklist: [`docs/demo-script.md`](docs/demo-script.md)

---

## Contents

1. [Architecture overview](#architecture-overview)
2. [How Vibe Check works](#how-vibe-check-works): AI ingestion pipeline, async streaming, live Source sync, Change reviews, MCP, Skills, brand-police, access control
3. [Setup from a fresh clone](#setup-from-a-fresh-clone)
4. [Connecting Client agents](#connecting-client-agents-claude-code--claude-desktop)
5. [Slack Curator bot](#slack-curator-bot)
6. [Connectors](#connectors)
7. [Scripts](#scripts)
8. [Sample Brand homes](#sample-brand-homes)
9. [Repository structure](#repository-structure)
10. [Hosting on Render](#hosting-on-render-free-tier)
11. [Environment variables](#environment-variables)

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
│  src/brand-service/  Operations: onboard, approve, propose,       │
│                      accept/reject, police, Skills, Source sync   │
│  src/agents/         Curator (Slack/Studio/Source taste → Rules)  │
│  src/intel/          Onboarding agent, Skill writer, brand-police,│
│                      Reference scout, web/socials/Tavily fetchers │
│  src/connectors/     Brand book, Figma, Notion, Canva, Slack      │
│  src/brand-store/    Core storage seam (hides ClickHouse & disk)  │
└───────────────┬───────────────────────────────────┬───────────────┘
                │                                   │
                ▼                                   ▼
   ┌─────────────────────────┐          ┌───────────────────────┐
   │  ClickHouse (ADR-0001)  │          │  Local disk Assets    │
   │  • file_versions        │          │  data/assets/<brand>/ │
   │  • proposal_events      │          │  + .meta/*.json       │
   │  • events (Retrieval)   │
   │  • source_records,      │
   │    source_sync_runs,    │
   │    source_cursors       │          └───────────────────────┘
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
  - `source_records`, `source_sync_runs`, `source_cursors` (migration 002): unreviewed material read from connected Sources, sync run reports, and incremental cursors.
  - **Assets**: stored on local disk at `ASSETS_DIR/<brand>/<path>` with sidecar metadata (original URL, fetch date, SHA-256) in `.meta/<path>.json`. When `GOOGLE_DRIVE_*` is set, Assets go to a Google Drive folder instead: each write is a new Drive file `<brand>/<path>` (metadata in its description) and reads take the newest one. Run `npm run drive:auth` once, then `npm run drive:upload-assets` to copy existing disk Assets.
- **`src/brand-service`**: Second seam called by the UI, Slack bot, MCP tools, and CLI scripts. Accepting a **Proposal** writes new File Versions and regenerates affected **Skills** in one step.
- **Client agents create; Vibe Check never renders content itself**: Client agents bring their own **Creation skills** (e.g. Remotion for TikTok MP4s, `creation-skills/linkedin-post` for LinkedIn) and read this Brand's **Skills**, **Rules**, and **References** over MCP before calling `brand_police`.
- **Workflow Skill library**: companies author SKILL.md files or import them from GitHub under paths such as `skills/marketing/create-campaign/SKILL.md`. Vibe Check stores every immutable Version, exposes descriptions through `list_skills`, and serves the selected workflow through `get_skill`. Generated Brand Skills are optional and coexist with customer-owned Skills.

---

## How Vibe Check works

The lifecycle of a Brand, in the order the system runs it. Contracts and schemas for every step are in [`docs/technical-reference.md`](docs/technical-reference.md).

```text
Sources ──► Ingestion ──► Digestion ──► Calibration ──► approved Brand graph ──► MCP ──► Client agent ──► brand_police
   ▲                                        (human)              ▲
   └── continuous sync ──► source_records ──► Curator ──► Change review (human) ──┘
```

### 1. Onboarding

Started from **Add Brand** in the UI or `POST /api/onboard` (`src/app/api/onboard/route.ts` → `src/brand-service/onboard.ts`). It runs three stages:

| Stage | What happens | Code |
| --- | --- | --- |
| **Ingestion** | Reads the selected Sources: website (pages, CSS, logo and image Assets), brand book (PDF, URL, or the brand-guide PDF inside a dropped brand-folder ZIP), Figma, Notion, Canva, Slack and public socials. Each item becomes a `RawSource` with a stable Source tag. | `src/intel/connectors/`, `src/connectors/` |
| **Digestion** | The grounded compiler turns Sources into atoms (Rules and facts), each with its Sources, Confidence and pillar. Atoms are rendered into Markdown Files under the five pillars and stored as the Brand graph (`.system/brand-graph.json`). A claim that no Source supports is dropped. Sources that disagree become **Conflicts** in `conflicts.md`: at most three, each with at least two options and a grounded Source. | `src/intel/agents/onboarding/compiler.ts`, `conflicts.ts`, `render.ts` |
| **Calibration** | A human answers each Conflict (`POST /api/onboard/conflict` → `answerConflict`) and approves the Brand (`approve`). Approval is blocked while a Conflict is open. It writes a Version of `.system/approval.json` pinned to the graph Version and generates the Brand's Skills. | `src/brand-service/answer-conflict.ts`, `approve.ts` |

The five pillars are **DNA** (purpose, beliefs, values), **Strategy** (audience, category, positioning, promise, architecture), **Identity** (colour, typography, imagery, motion, logo), **Expression** (voice, messaging, terminology) and **Activation** (campaigns, collaborations, offers, approved executions).

Until a Brand is approved, `get_brand_context` returns `approved: false` and no atoms, so a Client agent never works from an unreviewed graph.

### 2. AI ingestion and Brand compiler

Onboarding is an agent pipeline, not one prompt that generates a Brand profile. It keeps Source acquisition, extraction, grounding, conflict resolution, human approval and publication as separate steps:

```text
website / PDF / ZIP / connected Sources
  │
  ├─ connectors: fetch, parse and normalize evidence
  │     ├─ HTML metadata, headings and key pages
  │     ├─ CSS palette, fonts and motion
  │     ├─ images, logos and public social patterns
  │     └─ PDF pages and connected-tool records
  │
  ├─ Brand compiler: extract → ground → verify → resolve → render
  │     ├─ candidate atoms: fact | Rule | example | relationship
  │     ├─ five pillars, Confidence and slow/medium/fast stability
  │     ├─ exact Source tags required for every atom
  │     ├─ a second model pass verifies each claim against cited evidence
  │     └─ duplicates merge; contradictions become human questions
  │
  └─ immutable Files + .system/brand-graph.json
        └─ Calibration approval → approved context + generated Skills
```

The pipeline uses Gemini through the internal `Llm` interface, so model calls have typed task names and JSON schemas rather than free-form output. `GeminiLlm` maps `pro` to `GEMINI_MODEL_PRO` (default `gemini-3.1-pro-preview`) and `flash` to `GEMINI_MODEL_FLASH` (default `gemini-3.8-flash`). The Brand compiler and Brand Police use the Pro tier for high-judgement extraction, verification, resolution and qualitative evaluation. The Curator and Skill Writer use Flash for fast, structured classification and drafting. Tests and recorded demos can replace Gemini with deterministic recorded or fake adapters.

The compiler in `src/intel/agents/onboarding/compiler.ts` runs three schema-constrained model passes:

1. **Extract** turns raw evidence into atomic facts, Rules, examples and relationships. Each atom declares one of the five pillars, a topic, entities, Confidence, stability and exact Source tags.
2. **Ground and verify** first removes atoms whose tags do not exist in the ingested Source map, then asks a verifier to accept only claims explicitly stated or directly demonstrated by those cited Sources. Unsupported inference and invented precision are rejected.
3. **Resolve** compares the verified atoms, merges semantic duplicates, and separates direct contradictions. Contradictory atoms are withheld from the published Files and rendered as at most three grounded Calibration questions.

The result is deterministic application data around model judgement: structured JSON is validated, unsafe or uncited atoms are removed, stable IDs are derived from content, previous graph knowledge is merged, and only changed Files receive new immutable Versions. The generated graph stores the full atoms; Markdown Files under `dna/`, `strategy/`, `identity/`, `expression/` and `activation/` are its human-readable projection.

The other AI components operate on that graph:

| Component | Job | Guardrail |
| --- | --- | --- |
| **Onboarding agent** | Orchestrates connector reads, compilation and progress events. Independent identity, voice, direction and conflict work runs concurrently. | Never publishes approved context; Calibration does that. |
| **Curator** | Classifies Slack or synced evidence as lasting Brand taste, maps it to Rules and Files, identifies affected Skills and work that may now conflict. | Creates a Proposal only; it never writes Brand Files directly. |
| **Skill Writer** | Compiles approved Brand knowledge into versioned workflow `SKILL.md` files for jobs such as TikTok, campaigns and LinkedIn. | Regenerates only affected Skills after an accepted Proposal. |
| **Brand Police** | Combines deterministic text, font, timing and CIEDE2000 colour checks with Pro-tier text/vision judgement for qualitative Brand fit. | Every issue cites a Rule and Source; verdict thresholds are deterministic. |
| **Context retriever** | Ranks approved atoms against the Client agent's task and returns the most relevant grounded context through MCP. | Returns no atoms unless the approval pins the current graph Version. |
| **Reference scout** | Uses Tavily research to propose outside examples when explicitly requested. | References remain evidence/inspiration, not approved Brand Rules. |

### 3. Asynchronous onboarding stream

Onboarding takes one to two minutes, so it never blocks a request/response cycle:

- `POST /api/onboard` answers immediately with `text/event-stream` (Server-Sent Events). The agent is an async generator (`onboard()` in `src/intel/agents/onboarding/onboard.ts`) that pushes events onto a channel while the run continues in the background.
- Events arrive in order: `reading` / `found` / `skipped` (one per Source), `file` (one per compiled File, written as it is ready), `question` (one per Conflict), then `done`. The onboarding UI renders Sources, pillars and Quick questions from this stream as they appear.
- Independent Gemini calls run concurrently, and each written File is an immutable Version, so a failed run leaves earlier Versions intact and can be re-run.
- CLIs and tests use `runOnboarding()`, which drains the same generator to completion. `scripts/onboard-partners.ts` runs several Brands in parallel this way.

### 4. Live Source sync

Connected Sources keep syncing after onboarding. Synced material is stored as unreviewed `source_records`; it never changes a File directly.

| Source | How it syncs | Entry points |
| --- | --- | --- |
| **Slack** | Full backfill once, then only new messages and new replies in threads active in the last 30 days, per channel cursor. | `npm run slack:sync`, interval via `SLACK_SOURCE_SYNC_MINUTES` while `npm run slack` runs, **Sync now** in the UI |
| **Notion, Figma, Canva** | Cursor-based polling. The first run records a baseline; later runs detect new, changed and removed items, ignoring expiring download URLs. | `npm run sources:sync`, `npm run sources:watch`, `POST /api/brands/<brand>/sources/<source>/sync` |

Every run appends a report to `source_sync_runs` (status, counts, Change review ids, saved cursor, retry details). A failed channel or item keeps its previous checkpoint, so the next run retries it.

Live updates follow the same governance boundary as onboarding. Connector cursors detect created, changed and removed provider records; each observation is appended as a `source_records` Version. The Curator may convert relevant evidence into a Proposal. Accepting that Proposal writes new File and graph Versions, carries the existing approval to the new reviewed graph Version, and regenerates affected Skills. Rejecting it records the decision without changing approved context. No connector or model updates approved Brand knowledge by itself.

### 5. Change reviews

Every change to an approved Brand goes through a **Proposal** and a human decision:

1. Evidence arrives: a Slack mention ("no alcohol in promotional imagery"), new Source activity, Studio feedback, or a Client agent calling `propose_change`.
2. The **Curator** (`src/agents/curator.ts`) turns it into a pending Proposal: the target File, the exact Rule to add or replace, and the Source it cites.
3. An `owner` or `manager` accepts or rejects it in the web UI, with the Slack **Yes / Edit / No** buttons, or through `decide_change`.
4. Accepting writes new File Versions and regenerates only the affected Skills, in one `brand-service` operation. Rejecting closes the Proposal. Both are appended to `proposal_events`.

Every connected Client agent reads the new Version on its next call; nothing is cached on the client.

### 6. MCP server

Each Brand has its own stateless Streamable HTTP endpoint, `POST /api/mcp/<brand>` (`src/mcp/`), with one file per tool:

| Group | Tools |
| --- | --- |
| Read the Brand | `get_brand`, `get_brand_context`, `get_direction`, `get_references` |
| Skills | `list_skills`, `get_skill` |
| Browse Files | `ls`, `cat`, `grep`, `search` |
| Check work | `brand_police` |
| Change the Brand | `propose_change` (`brand:write`), `decide_change` (`brand:approve`) |

The server registers only the tools the caller's role allows and re-checks the permission on each call. Every call, including failures, appends one row to the Retrieval log (`events`), which feeds the **Clients** page.

### 7. Skills

A Skill is a versioned `SKILL.md` that tells a Client agent how to do one workflow for this Brand.

- **Generated**: on approval, the Skill writer (`src/intel/agents/skill-writer`) writes `skills/<brand>-tiktok`, `-linkedin` and `-instagram` from the approved Rules.
- **Customer-owned or imported**: teams author or import workflow Skills under paths such as `skills/marketing/create-campaign/SKILL.md` (`src/brand-service/workflow-skills.ts`).
- `list_skills` returns each Skill's workflow, description, origin and Version; `get_skill` returns the file with the `brand_police` instruction appended.

Vibe Check does not render content. The Client agent creates with its own **Creation skills** (for example `creation-skills/linkedin-post`) and reads the Brand's Skills, Rules and References first.

### 8. brand-police

`brand_police` (`src/intel/brand-police/`) checks text, images, MP4s, URLs and scene specs against the Brand's current Rules. Mechanical checks (colours, fonts, hook timing) run in code; judgement checks run on Gemini. It returns a score, a Verdict and issues, each with the Rule, its File, its Source, a severity and a concrete fix.

Verdict bands (`verdictFor` in `src/domain/types.ts`): any `hard` issue fails; otherwise 80 and above is `pass`, 60 to 79 is `needs_human`, below 60 is `fail`. Scores are logged to the Retrieval log and shown in **Studio**.

### 9. Access control

Roles are `owner`, `manager`, `junior`, `intern` and `service`; permissions are `brand:read`, `brand:write`, `brand:approve`, `skills:write`, `sources:write` and `clients:read` (`src/lib/access-control.ts`). The same check guards the UI routes, the HTTP API and each MCP tool. See [Roles and access](#roles-and-access).

---


## Setup from a fresh clone

### Requirements

- **Node.js 20+** (tested on Node 24) and **npm**
- **Docker** (for local ClickHouse) — or a **ClickHouse Cloud** instance
- Optional for live AI / integrations: `GEMINI_API_KEY`, `TAVILY_API_KEY`, Slack tokens (`SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`), `FIGMA_TOKEN`, `NOTION_TOKEN`, and `cloudflared` (for Claude Desktop)

### 1. Install and configure environment

```bash
git clone https://github.com/Tsaousis/vibe-check.git
cd vibe-check
npm install
cp .env.example .env
```

Default ClickHouse values in `.env.example` match `docker-compose.yml` (`http://localhost:8123`, user `default`, password `vibe`, database `vibe_check`). Add `GEMINI_API_KEY` (and optionally `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`, `NOTION_TOKEN`, `CANVA_*`) to `.env` or `.env.local` (scripts and tests read `.env.local` first, then `.env`). Without keys, set `VIBE_RECORDED_FIXTURES=1` to replay recorded Gemini/Tavily responses.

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

### Upgrading an existing database

After pulling new code, run `npm run migrate` before `npm run dev`. It applies only the migrations your database is missing. Databases created before `002_source_records.sql` lack `source_records`, `source_sync_runs` and `source_cursors`, and the Sources page fails until it runs.

### Roles and access

MCP tools and write APIs check one permission per call ([details](docs/technical-reference.md#3-access-control)):

| Role | Can do |
| --- | --- |
| `owner`, `manager` | Read, propose (`brand:write`), approve Brands and Change reviews (`brand:approve`), manage Skills (`skills:write`) and Sources (`sources:write`), see the Agents tab (`clients:read`) |
| `junior` | Read Brand and the Agents tab |
| `intern`, `service`, guests | Read Brand only |

- **Local development**: requests to `localhost` act as `owner`; send `x-vibe-demo-role: junior` (etc.) to try another role. This is off when `NODE_ENV=production` unless `VIBE_LOCAL_OWNER=1`.
- **Agents and services**: bearer tokens mapped in `VIBE_AUTH_TOKENS` to `{ subject, name, role, kind, scopes }`; they get only their delegated scopes.
- **Production SSO**: a trusted proxy sends identity headers together with `VIBE_AUTH_PROXY_SECRET`.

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
- **Change reviews**: `SLACK_SOURCE_PROPOSE=1` sends conversations with new activity to the Curator (max 10 per sync); taste opens a Proposal citing the Slack permalink, and nothing goes live until an owner or manager accepts it. The **Sync now** button on the Sources page (`POST /api/brands/<brand>/sources/slack/sync`) always sends new activity to the Curator.
- **Status**: every sync is appended to `source_sync_runs` with `status` (`ok` / `partial` / `failed`), counts (new, changed, unchanged, skipped, failed), the Change reviews it opened, the saved checkpoint, and an error with `retryable`, `retryAt` and the `action` to take. `BrandService.slackSyncStatus(brand)` returns the last run, last successful sync and next retry. A channel that fails keeps its checkpoint, so the next sync retries it.
- **Scopes**: `channels:read`, `groups:read`, `channels:history`, `groups:history`, `users:read`, `files:read` (reinstall the app after adding `files:read`).

---

## Connectors

### Figma connector quick try (offline)

`src/connectors/figma.ts` reads colour/text styles, local variables (Enterprise; skipped gracefully otherwise), and logo frames (exported as SVG) into `identity/colors.md`, `identity/typography.md`, `identity/tokens.md`, and `identity/logo.md` inside `<!-- figma:start -->...<!-- figma:end -->` markers with `[src: figma:<fileKey>/<style>]` tags:

```bash
npm run figma -- arbio aRb1oBrandL1brary --replay arbio-library
```

### Notion connector

`src/connectors/notion.ts` reads Notion pages and databases through the official REST API with a personal access token or internal connection token (`Notion-Version: 2026-03-11`). It converts bounded, paginated page and database content to raw Sources; `src/brand-service/notion.ts` then sends those Sources through the grounded Brand compiler. The compiler decides DNA, Strategy, Identity, Expression, or Activation placement and preserves `[src: notion:<page>]` evidence in the Brand graph and compiled Files.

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

### Canva connector

`src/connectors/canva.ts` reads designs, PNG exports, brand templates, and uploaded-image references through the Canva Connect API. `src/brand-service/canva.ts` stores exports and thumbnails as Assets, measures prominent colours mechanically, and compiles the resulting raw Sources through the same grounded five-pillar compiler. Canva does not expose Brand Kit colours, fonts, or logos through this API, so measured colours stay explicitly observational.

Create an Outside Canva app with `design:meta:read`, `design:content:read`, `asset:read`, and `brandtemplate:meta:read`, set `CANVA_CLIENT_ID` and `CANVA_CLIENT_SECRET`, then run `npm run canva:auth`. The local onboarding UI accepts design URLs or a search query; `npm run canva -- halden --query halden --replay halden` runs the synthetic offline fixture.

### Continuous connected-Source sync

Notion, Figma, and Canva can be polled continuously with `npm run sources:watch`. The first run records a baseline. Later new, changed, or removed provider items append immutable `source_records` Versions and open Change Reviews; they never mutate approved Brand Files directly. Temporary export URLs are excluded from change detection, so a refreshed Canva or Figma download URL does not create a false review.

Every run appends a `source_sync_runs` report with counts, skipped and failed items, Change Review ids, the saved cursor, last successful sync, and actionable retry details. Run one remote sync with (`slack` works on the same route):

```http
POST /api/brands/<brand>/sources/<notion|figma|canva>/sync
Authorization: Bearer <SOURCE_SYNC_SECRET>
Content-Type: application/json

{"target":"<page, database, file, design, or search query>"}
```

`GET` on the same URL returns current sync health. Without the bearer secret, the caller needs `sources:write` (local requests are `owner`). A scheduler or provider webhook relay can call the `POST` endpoint; if the payload omits its target after the baseline, the saved cursor scope is reused.

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server (UI, API, MCP) |
| `npm run build` | Production build |
| `npm run start` | Serves the production build |
| `npm run start:render` | Render entry point: migrate, then the app, MCP and Slack bot in one process ([hosting](#hosting-on-render-free-tier)) |
| `npm run start:zen` | Production server with the Aikido Zen firewall ([security](docs/security.md)) |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Seam tests against a throwaway ClickHouse database (created & dropped per run; offline via recorded fixtures) |
| `npm run db:up` | Starts local ClickHouse via `docker-compose.yml` |
| `npm run migrate` | Applies pending SQL files in `db/migrations/` |
| `npm run seed [brand...]` | Seeds fixture Brand homes idempotently (new Version only on change) |
| `npm run demo:reset` | Drops DB + Assets, re-seeds and approves `telli` + `arbio` (offline Brand graph from their sourced Rules) and logs their Studio loop; `qontext` absent for live onboarding |
| `npm run slack` | Starts the Slack Curator bot in Socket Mode |
| `npm run slack:sync [brand]` | Backfills, then incrementally syncs, Slack into unreviewed Source records |
| `npm run sources:sync -- <brand> <notion\|figma\|canva> [target]` | Runs one cursor-backed connector sync |
| `npm run sources:watch -- <brand> <notion\|figma\|canva> [target]` | Keeps polling a connector (`SOURCE_SYNC_INTERVAL_MS`, default 60 seconds) |
| `npm run tunnel [-- port]` | Opens a `cloudflared` quick tunnel and prints per-Brand MCP URLs |
| `npm run mcp:smoke -- [url]` | Runs a real MCP client against an endpoint and verifies Brand tools |
| `npm run events -- [brand] [limit]` | Prints latest Retrieval log events from ClickHouse |
| `npm run figma -- <brand> <url>` | Imports Figma colour/text styles, variables, and SVG logo frames (`--replay arbio-library` for offline demo) |
| `npm run notion -- <brand> <url...>` | Compiles Notion pages and databases into sourced five-pillar Brand Files (`--replay halden` for offline demo) |
| `npm run canva:auth` | Authorizes the Canva connector and stores a refreshable local OAuth token |
| `npm run canva -- <brand> [--design <id\|url>]... [--query <text>]` | Saves Canva media as Assets and compiles its observations into sourced five-pillar Brand Files (`--replay halden` for offline demo) |
| `npm run import:brandbook -- <brand> <url\|file.pdf>` | Imports a brand book (web or PDF) into high-Confidence Files tagged `[src: brandbook:<page>]` |
| `npm run mock:halden` | Onboards the synthetic Halden Brand offline from `fixtures/mock/halden/` |
| `npm run mock:generate` | Regenerates the synthetic Halden fixture Sources |
| `npx tsx scripts/onboard-partners.ts id=url...` | Onboards and approves Brands from public websites in parallel ([Sample Brand homes](#sample-brand-homes)) |
| `npx tsx scripts/partner-linkedin.ts <brand...>` / `partner-tiktok.ts` | Writes a LinkedIn post or TikTok storyboard through each Brand and checks it with brand-police |

> Tests require a running ClickHouse (`npm run db:up`). Gemini, Tavily, and HTTP fetches replay from `fixtures/recordings/`; record missing fixtures with real keys and `VIBE_RECORDED_FIXTURES=1 VIBE_RECORD_FIXTURES=1` (replay mode must stay on; `VIBE_RECORD_FIXTURES=1` alone calls the live services without saving).

---

## Sample Brand homes

`scripts/onboard-partners.ts` onboards Brands from their public websites through the real pipeline, answers any Conflicts, and approves them. Twelve sample Brands were built this way: `telli`, `make`, `code-berlin`, `almedia`, `cortea`, `distil-labs`, `f13`, `reonic`, `tavily`, `aikido`, `clickhouse` and `gradium`. `arbio` and `telli` also ship as offline fixtures for `npm run demo:reset`.

```bash
npx tsx scripts/onboard-partners.ts reonic=https://reonic.com/en-gb/ cortea=https://www.cortea.ai   # ONBOARD_CONCURRENCY sets parallel runs (default 3)
npx tsx scripts/partner-linkedin.ts reonic cortea    # post from brandContext + the linkedin Skill, checked by brand-police, revised until it passes
npx tsx scripts/partner-tiktok.ts reonic cortea      # 9:16 storyboard, checked by brand-police as a scene spec
```

Outputs are written to [`partner-report/`](partner-report): the onboarding summary per Brand, `linkedin/<brand>.md` with its Verdict (`.v1.md` is the first draft), and `tiktok/<brand>.json`. Generated content is kept outside the Brand homes.


### A TikTok for every track partner

Every sample Brand has a finished 9:16 TikTok, served by the app itself from [`public/tiktoks/`](public/tiktoks) as `/tiktoks/<brand>-tiktok.mp4`. There are fifteen: the twelve track partners (`telli`, `make`, `code-berlin`, `almedia`, `cortea`, `distil-labs`, `f13`, `reonic`, `tavily`, `aikido`, `clickhouse`, `gradium`) plus `arbio`, `deel` and `qontext`.

The landing page shows them under "Your source of truth". Pick a Brand, press **Create a TikTok**, and the section walks through the three MCP calls a Client agent makes for this job, then plays that Brand's video:

1. `get_brand_context` reads the approved Brand graph.
2. `get_skill` loads the `social / create-tiktok` Skill.
3. `brand_police` runs the output preflight.

The steps on the landing page are a walkthrough of that flow and the videos are pre-rendered, so the page loads instantly and needs no model key. To run the same flow for real, connect a Client agent to the MCP server (see [Connecting Client agents](#connecting-client-agents-claude-code--claude-desktop)) or use `scripts/partner-tiktok.ts` above.

---


## Repository structure

```text
src/
  domain/          Shared types: BrandFile, FileVersion, Rule, [src: kind:detail], Proposal,
                   PoliceResult/Verdict, RetrievalEvent, RawSource. Import from "@/domain".
  brand-store/     Core seam (BrandStore + ClickHouseBrandStore + DiskAssets). Only module touching ClickHouse.
  brand-service/   Second seam: onboard, approve, answerConflict, propose, accept, reject, police, Skills,
                   scoutReferences, figma, notion, canva, brandbook, Source sync (sync-*.ts).
  agents/          Curator (curator.ts): turns Slack, Studio and Source evidence into Proposals.
  intel/           agents/onboarding, agents/skill-writer, agents/reference-scout, brand-police,
                   connectors (website, socials, css, tavily), llm adapters.
  slack/           Slack Curator bot: flow.ts (Slack-free logic), blocks.ts (Block Kit), bot.ts (@slack/bolt).
  mcp/             Per-Brand MCP server. One file per tool in tools/<tool>.ts, registered in tools/index.ts.
  connectors/      RawSource[] connectors (brandbook-web, brandbook-pdf, figma, notion, canva, ...), registered in connectors/index.ts.
  ai/              Llm (Gemini) and Research (Tavily) interfaces, live clients, recorded-fixture replay.
  app/             Next.js App Router: / (Brands), /onboarding, /brands/[brand] (tabs: Context, Change reviews, Sources,
                   Skills, Agents at /clients), /api/mcp/[brand] (MCP), /api/onboard, /api/brands/[brand]/...
  lib/             env, access-control, ClickHouse client, migrate, seed, demo-reset, snapshot, safe-fetch.
creation-skills/   Client-side Creation skills (linkedin-post/SKILL.md).
db/migrations/     Append-only ClickHouse SQL migrations.
partner-report/    Onboarding summaries, LinkedIn posts and TikTok storyboards for the sample Brands.
docs/              Spec, ADRs, jury technical reference, tech stack, Client agent guide, security, demo script.
fixtures/          Demo Brand homes (arbio, telli), brand-book PDFs, and recorded AI/HTTP fixtures.
slack/             Slack App manifest (manifest.yml).
tests/             Seam tests (brand-store, brand-service, MCP over HTTP, Curator, Figma, Notion, Canva, brand-book).
```

---

## Hosting on Render (free tier)

`render.yaml` describes one free Render web service (`npm run start:render`: migrate, then the Next.js app with MCP plus the Slack Curator bot in the same process). It uses ClickHouse Cloud for Brand homes and Google Drive for Assets (`GOOGLE_DRIVE_*`), because the free instance has no persistent disk. Free services sleep after 15 minutes without traffic, which also stops the Slack bot; `.github/workflows/keep-awake.yml` pings the service every 10 minutes (set the `RENDER_URL` repository variable if the URL differs). `VIBE_LOCAL_OWNER=1` lets every visitor approve Proposals; remove it to require `VIBE_AUTH_TOKENS`. Run only one Slack bot per Slack app: stop local `npm run slack` while Render runs it.

---

## Environment variables

See [`.env.example`](.env.example) for the complete list (`CLICKHOUSE_*`, `ASSETS_DIR`, `GOOGLE_DRIVE_*`, `APP_BASE_URL`, `GEMINI_*`, `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`, `NOTION_TOKEN`, `CANVA_*`, `SOURCE_SYNC_SECRET`, `SOURCE_SYNC_INTERVAL_MS`, `VIBE_AUTH_TOKENS`, `VIBE_AUTH_PROXY_SECRET`, `AIKIDO_*`, `VIBE_RECORDED_FIXTURES`). Optional, not in the example: `VIBE_LOCAL_OWNER`, `BRAND_POLICE_FILE_ROOTS`, `FFMPEG_PATH`, `FFPROBE_PATH`. `.env`, `.env.local`, and `.canva-token.json` are gitignored; never commit secrets.

---

## Client agent status

Verified through a `cloudflared` quick tunnel: `npm run mcp:smoke` and Claude Code (`claude mcp list` ✔ Connected) reach the Arbio endpoint; `get_brand`, `get_skill("tiktok")`, `get_direction`, `search` and `get_references` return Arbio content and log one Event per call in ClickHouse. Claude Desktop uses the same endpoint as a custom connector ([setup](docs/client-agents.md)); if it cannot render video, Claude Code renders locally.
