# Technical Reference (Jury Guide)

This document details Vibe Check's core contracts for technical evaluation: the **MCP tool reference**, the **`brand-police` contract and scoring bands**, the **Brand home layout and Source tag grammar**, the **HTTP API**, the **configuration variables**, and pointers to our domain vocabulary and ADRs.

- Domain vocabulary: [`GLOSSARY.md`](../GLOSSARY.md)
- Storage architecture decision: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](adr/0001-clickhouse-append-only-brand-store.md)
- Product specification: [`docs/spec.md`](spec.md)
- Partner APIs & frameworks: [`docs/tech-stack.md`](tech-stack.md)


---

## 1. MCP Tool Reference

Every Brand exposes a dedicated, stateless **Streamable HTTP** MCP endpoint:

```text
POST /api/mcp/<brand>
```

- **Client attribution**: pass `?client=<name>` (or HTTP header `x-vibe-client: <name>`) to tag the Client agent in the Retrieval log; otherwise the request `User-Agent` is recorded.
- **Authorization boundary**: MCP and write APIs map each caller to a provider-neutral principal. Owners and managers receive Brand, approval, Skill, and Source write permissions; juniors and interns are read-only. Agents and services receive the intersection of their role permissions and explicitly delegated scopes. Local requests may use `x-vibe-demo-role`; production SSO claims are accepted only from a proxy authenticated with `VIBE_AUTH_PROXY_SECRET`.
- **Automatic Retrieval log**: every tool call (including failures) writes one immutable row to ClickHouse `events` (`ts`, `brand`, `client`, `tool`, `args`, `result_summary`, `score`).
- **Server instructions** (`src/mcp/server.ts`): every MCP session begins with instructions requiring the Client agent to:
  1. Call `get_brand` first, then `get_skill(channel)`, `get_direction`, and `get_references(goal)`.
  2. Use its own **Creation skills** (e.g. Remotion, `linkedin-post`) for format generation.
  3. Call `brand_police` before returning anything public and show the **Verdict** to the user.
  4. Never edit the Brand home directly; authorized writers use `propose_change`, and authorized approvers use `decide_change`.

### Tools exposed per Brand

| Tool | Input arguments | Returns | Purpose |
| --- | --- | --- | --- |
| `get_brand` | `max_rules?: number` (1–50, default 10) | Formatted summary: one-liner, colour tokens, typography, voice, top Rules with Sources, and available Skills | First call for any Client agent; compact essentials in one round-trip |
| `get_brand_context` | `task: string`, `limit?: number`, `pillars?: ("dna" \| "strategy" \| "identity" \| "expression" \| "activation")[]` | Only the approved Rules and facts relevant to `task`, each with Sources, Confidence, pillar and File path | Task-scoped context; empty until a human has approved the Brand |
| `list_skills` | *(none)* | Workflow, description, origin, path and Version for every Skill | Lets agents select and combine matching workflows |
| `get_skill` | `workflow?: string`, `channel?: "tiktok" \| "linkedin" \| "instagram"` | The selected `SKILL.md`, always suffixed with the `brand_police` requirement | Loads a customer-authored, imported or generated workflow; `channel` remains a legacy shortcut |
| `get_direction` | *(none)* | Contents of `direction/*.md` (`direction/now.md` first), suffixed with the `brand_police` requirement | Ensures content reflects what the Brand is pushing right now |
| `get_references` | `goal: string`, `k?: number` (1–20, default 3) | Top `k` References ranked by `weight × fit` for `goal`, with `scope`, what to borrow, and what to avoid | Bounded external inspiration; Brand Rules always override References |
| `ls` | `path?: string` | Newline-separated list of current File paths (filtered by optional prefix) | Qontext-style directory exploration of the Brand home |
| `cat` | `path: string`, `version?: number` | Raw Markdown content (including YAML frontmatter) of the latest Version or a specific historical Version | Reads any File verbatim ("view as agent") |
| `grep` | `pattern: string`, `path?: string`, `ignore_case?: boolean` (default `true`), `limit?: number` (1–500, default 100) | `path:line: text` matches across current Files (regex with literal fallback) | Exact Rule, hex colour, or keyword lookup |
| `search` | `query: string`, `limit?: number` (1–50, default 5) | Ranked File paths with relevance score and context snippets | Keyword discovery across the Brand home |
| `brand_police` | `kind`, plus any of `text`, `image_base64` + `mime_type`, `path`, `url`, `scene` (see Section 2) | `{ score, verdict, issues: [{ rule, path, source, severity, fix }] }` | Checks outputs against Rules & Exemplary work before publication |
| `propose_change` | `path`, `change`, `reason`, `source?` (e.g. `slack:#brand`) | Created **Proposal** ID (`status: "pending"`) for human Change review | Lets Client agents suggest taste updates without ever writing directly (needs `brand:write`) |
| `decide_change` | `proposal_id` (UUID), `action: "approve" \| "reject"`, `reason?` | Accepted: File Versions written and Skills regenerated; or rejected | Change review over MCP, only for principals with `brand:approve` |

> Every tool is implemented in its own file under `src/mcp/tools/<name>.ts` using `defineTool(...)` and registered in `src/mcp/tools/index.ts`.

---

## 2. `brand-police` Contract & Scoring Bands

`brand-police` (`src/intel/brand-police/`, called through `brand-service.police`) evaluates any Client agent output against the Brand's current Rules and Exemplary work, returning concrete fixes tied directly to each Rule's File path and Source.

### Input contract

```ts
type PoliceKind = "tiktok" | "linkedin" | "instagram" | "text" | "image" | "video";

type PoliceContent =
  | { type: "text"; text: string }
  | { type: "image_base64"; data: string; mimeType: string }
  | { type: "file"; path: string }          // local image or MP4/MOV/WebM
  | { type: "url"; url: string }            // https image or video (max 100 MB, 20 s timeout)
  | { type: "scene_spec"; spec: Record<string, unknown> }; // e.g. Remotion props
```

- **Video handling**: ~6 representative frames are extracted with `ffmpeg`/`ffprobe` and decoded with `sharp` for deterministic colour analysis plus multimodal vision inspection.
- **Channel scoping**: Rules that explicitly name a channel (`TikTok`, `LinkedIn`, `Instagram`) apply only when checking that channel.

### Output contract

```ts
type Verdict = "pass" | "needs_human" | "fail";

interface PoliceIssue {
  rule: string;                // exact Rule statement broken
  path: string;                // File path in the Brand home (e.g. "identity/imagery.md")
  source: string;              // Source tag (e.g. "[src: slack:#marketing/p173...]")
  severity: "hard" | "soft";   // hard = deterministic/banned violation; soft = taste/tone
  fix: string;                 // concrete actionable change the Client agent can apply
}

interface PoliceResult {
  score: number;               // 0–100
  verdict: Verdict;
  issues: PoliceIssue[];
}
```

### Hard vs. Soft checks

1. **Hard checks** (compiled dynamically from the Brand's current Rules — nothing hard-coded per Brand):
   - **Banned words / phrases**: quoted terms in prohibitive Rules (e.g. `Banned words: "cheap"`, `Never use "!!"`).
   - **Copy mechanics**: exclamation mark limits, sentence-case / lowercase caption rules, word/character/hashtag caps, emoji bans.
   - **Palette compliance**: hex codes extracted from `identity/colors.md`; flat colours covering ≥ 12% of a frame and all colours in a scene spec must stay within **ΔE2000 ≤ 10** of a Brand colour.
   - **Typography**: `fontFamily` values in scene specs must belong to the Brand's declared font families.
   - **Hook timing**: `"hook within the first N s"` Rules checked against the scene spec's hook start time.
   - **Banned visual elements**: prohibitive visual Rules (e.g. `"Never show guests' faces"`, `"No alcohol"`) evaluated via Gemini vision (`brand-police.vision`); any violation is marked `severity: "hard"`.
2. **Soft judge** (`brand-police.judge`, Gemini Pro):
   - Scores tone, brand feel, and alignment (`0–100`) against the Brand's Rules and **Exemplary work**.
   - Every soft issue must cite a real Rule ID from the Brand home (uncited hallucinations are dropped).

### Scoring bands (`verdictFor` in `src/domain/types.ts`)

| Condition | Verdict | Meaning |
| --- | --- | --- |
| **Any** `severity: "hard"` issue | `fail` | Hard Brand Rule broken (score capped at ≤ 59); Client agent must fix and re-check |
| No hard issues and `score >= 80` | `pass` | On-brand; safe to return to the user |
| No hard issues and `60 <= score <= 79` | `needs_human` | Borderline taste judgment; surfaced for human review instead of guessing |
| No hard issues and `score < 60` | `fail` | Off-brand tone/execution; Client agent must revise using the returned `fix` list |

Every `brand_police` invocation is written to ClickHouse `events` with `tool = "brand_police"`, `score`, and a summary so the Retrieval log and Studio can trace v1 → v2 improvements.

---

## 3. Continuous Source Sync

Slack has event-driven and cursor-based incremental ingestion. Notion, Figma, and Canva use the same append-only Source contracts through cursor-based polling:

1. The first run records the provider scope and stable Source ids as a baseline.
2. Later runs compare content and stable Asset metadata, ignoring expiring download URLs.
3. New, changed, and removed items append `source_records` Versions.
4. Changed evidence is sent to the Curator and may open a pending Change Review.
5. Brand Files remain untouched until an authorized human accepts that review.

`POST /api/brands/{brand}/sources/{kind}/sync` runs a sync for `notion`, `figma`, or `canva`; `GET` returns `SourceSyncStatus`. Remote calls require `Authorization: Bearer <SOURCE_SYNC_SECRET>`. The long-running `sources:watch` CLI polls every `SOURCE_SYNC_INTERVAL_MS`.

Each `SourceSyncRun` records status, counts, skipped and failed items, Change Review ids, cursor, retryability, and the next retry time. Failed runs preserve the previous checkpoint.

## 4. Brand Home Layout & Source Tags

Each Brand home is a Qontext-style tree of Markdown **Files** stored as immutable **Versions** in ClickHouse `file_versions`, paired with binary **Assets** on disk.

### Standard directory layout

```text
<brand>/
  README.md                         # 5-minute overview for new joiners and agents
  identity/
    logo.md                         # Logo usage, clearspace, asset paths
    colors.md                       # Hex tokens, roles, contrast rules
    typography.md                   # Font families, hierarchy, casing
    imagery.md                      # Photography, framing, banned elements (e.g. no faces)
    motion.md                       # Pacing, transitions, hook timing
    tokens.md                       # Optional Figma design tokens
  voice/
    tone.md                         # Voice traits, do/don't examples
    values.md                       # Brand values and positioning
    vocabulary.md                   # Preferred terms and banned words
  direction/
    now.md                          # Current campaign focus and priorities
  exemplary/
    *.md                            # Approved outputs kept so later agents don't undo them
  references/
    <ref>.md                        # External References with weight (0–1), scope, borrow/avoid
  skills/
    marketing/create-campaign/SKILL.md  # Customer-authored or imported workflow Skill
    social/create-tiktok/SKILL.md       # Workflow path, independently versioned
    <brand>-tiktok/SKILL.md             # Optional generated Brand Skill (legacy-compatible)
  taste-log/                        # Historical taste decisions
  assets/                           # Binary Assets on disk (logos, fonts, photos) + .meta/*.json sidecars
```

### File frontmatter

Every File starts with YAML frontmatter guiding agents on how to apply it:

```yaml
---
how_to_use: Apply these colour tokens strictly on all visual outputs and captions.
confidence: high          # high | medium | low
updated: 2026-11-28
---
```

### Source tag grammar (`src/domain/source-tag.ts`)

Every **Rule** line ends with one or more inline source tags of the form:

```text
[src: <kind>:<detail>]
```

Supported `SourceKind` values:

| Kind | Meaning | Example |
| --- | --- | --- |
| `web` | Crawled Brand website page | `[src: web:https://arbio.com/about]` |
| `css` | Extracted stylesheet / computed design token | `[src: css:arbio.com/tokens.css]` |
| `brandbook` | Imported brand guidelines site or PDF | `[src: brandbook:brand.telli.com/colors]` |
| `figma` | Imported Figma style, variable, or logo frame | `[src: figma:aRb1oBrandL1brary/Primary-Ink]` |
| `slack` | Taste decision captured by the Slack Curator | `[src: slack:#marketing/1732820192.001200]` |
| `instagram` | Public Instagram profile / post signal | `[src: instagram:@arbio.stays]` |
| `linkedin` | Public LinkedIn post signal | `[src: linkedin:company/arbio]` |
| `tiktok` | Public TikTok signal | `[src: tiktok:@arbio]` |
| `ref` | External Reference | `[src: ref:references/hygge.md]` |
| `human` | Direct human decision or Conflict resolution | `[src: human:Jamil]` |
| `studio` | Studio *Keep this* / *Never this* reaction | `[src: studio:review-42]` |

### Agent Skills format

Skills follow the open Agent Skills convention (`name`, `description`, structured instructions) and are organized by workflow, such as `skills/marketing/create-campaign/SKILL.md`. The company authors a Skill in the library or imports a public GitHub SKILL.md; each save appends a File Version. Agents call `list_skills`, match descriptions to the task, and load one or more workflows with `get_skill`.

Generated Brand Skills under the legacy `skills/<brand>-<channel>/SKILL.md` paths remain optional and resolve to workflows such as `social/create-tiktok`. Whenever a **Proposal** is accepted, affected generated Skills are regenerated so connected Client agents receive the approved Rules, always ending with the `brand_police` verification step.

---

## 5. Storage Architecture & Vocabulary

- **Vocabulary ([`GLOSSARY.md`](../GLOSSARY.md))**: Strict domain terms are used across code, UI, MCP tools, and docs (*Brand*, *Brand home*, *File*, *Version*, *Rule*, *Source*, *Confidence*, *Conflict*, *Asset*, *Reference*, *Exemplary work*, *Proposal*, *Change review*, *Curator*, *Client agent*, *Skill*, *Creation skill*, *brand-police*, *Verdict*, *Retrieval log*).
- **Append-only ClickHouse ([`docs/adr/0001-clickhouse-append-only-brand-store.md`](adr/0001-clickhouse-append-only-brand-store.md))**:
  - `file_versions`: immutable Version history; current state resolved via `ORDER BY version DESC LIMIT 1 BY path` / `argMax(deleted, version)` without relying on background `ReplacingMergeTree` merges.
  - `proposal_events`: event-sourced Proposal lifecycle (`pending` → `accepted` | `rejected`).
  - `events`: append-only Retrieval log for observability, client governance, and recurring-mistake analysis.

---

## 6. HTTP API Reference

All routes live under `src/app/api/` and go through `src/brand-service` for every change. `<brand>` must match `^[a-z0-9][a-z0-9-]{0,62}$`; unknown or invalid Brands return `404` (or `400` on onboarding routes). Write routes check a permission with `requirePermission` (`src/lib/access-control.ts`): owners and managers hold every write permission, juniors and interns are read-only, and agents or services get only their delegated scopes.

| Method & path | Permission | Purpose |
| --- | --- | --- |
| `POST /api/mcp/<brand>` | per tool (`brand:write` for `propose_change`, `brand:approve` for `decide_change`) | Stateless Streamable HTTP MCP endpoint (Section 1) |
| `POST /api/onboard` | `brand:write`; Figma import is localhost-only (`403` otherwise) | Starts onboarding from a website URL, brand-book PDF/URL and selected connectors; streams `log` / `asset` / `file` / `conflict` / `error` / `done` events (`text/event-stream`) |
| `POST /api/onboard/conflict` | `brand:approve` | Answers a Conflict asked during onboarding; writes the chosen Rule tagged `[src: human:…]` |
| `GET /api/onboard/summary?brand=<brand>` | read | Category counts, palette swatches, fonts, tagline and logo Asset for the "Meet your Brand" screen |
| `GET /api/brands/<brand>/assets/<path>` | read | Serves an Asset with `nosniff`, a sandbox CSP and an allowlisted content type |
| `GET /api/brands/<brand>/proposals?status=` | read | Lists Proposals (`pending` / `accepted` / `rejected`) |
| `POST /api/brands/<brand>/proposals` | `brand:write` | Records a new pending Proposal |
| `GET /api/brands/<brand>/proposals/<id>` | read | One Proposal with its changes |
| `POST /api/brands/<brand>/proposals/<id>` | `brand:approve` | Change review: `{ action: "accept" \| "reject", edits?, reason? }`. `404` not found, `409` already decided, `400` invalid |
| `GET` / `POST /api/brands/<brand>/approval` | read / `brand:approve` | Reads the Brand graph, open Conflicts and latest approval, or approves it (`409` while Conflicts are open) and regenerates Skills; `get_brand_context` serves only approved Brands |
| `GET` / `POST /api/brands/<brand>/skills` | read / `skills:write` | Lists Skills, or saves a customer Skill from `content` or `url` |
| `GET` / `POST /api/brands/<brand>/sources/<kind>/sync` | `brand:read` / `sources:write` (or `Authorization: Bearer $SOURCE_SYNC_SECRET`) | Cursor-backed incremental sync for `notion`, `figma` or `canva` |
| `POST /api/brands/<brand>/studio/feedback` | `brand:write` | Studio "Keep this" / "Never this", recorded as a sourced Proposal |
| `POST /api/brands/<brand>/studio/seed-demo` | `brand:write` | Seeds real `brand_police` and Retrieval log events for the Studio demo loop |
| `GET /api/brands/<brand>/clients` | read | Retrieval log, connected Client agents and weekly off-brand stats |
| `GET /api/brands/<brand>/clients/probe` | read | Calls the Brand's public MCP endpoint (`APP_BASE_URL`) to check that Client agents can reach it |
| `POST /api/brands/<brand>/clients/seed-demo` | `brand:write` | Seeds demo Retrieval log events; `409` if the log is not empty |
| `GET /api/wall` | read | Read-only Multi-brand wall payload (same brief across Brands, real Verdicts or "not checked") |

---

## 7. Configuration

Every variable is listed with comments in [`.env.example`](../.env.example).

| Variable | Used by |
| --- | --- |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | `src/lib/clickhouse.ts` (local Docker or ClickHouse Cloud) |
| `ASSETS_DIR` | Asset storage on disk (default `./data/assets`) |
| `APP_BASE_URL` | MCP URLs shown in the UI and the Clients probe (set to the tunnel URL for Claude Desktop) |
| `BRAND_WRITE_HOSTS` | Extra hosts allowed to write; tunnelled requests are refused unless listed |
| `VIBE_AUTH_TOKENS`, `VIBE_AUTH_PROXY_SECRET`, `VIBE_LOCAL_OWNER` | Access control: bearer tokens for agents and services, signed SSO claims from a trusted proxy, local owner access in production |
| `GEMINI_API_KEY`, `GEMINI_MODEL_PRO`, `GEMINI_MODEL_FLASH` | All Gemini agents and the `brand-police` judge |
| `TAVILY_API_KEY` | Onboarding research and Reference scout |
| `VIBE_RECORDED_FIXTURES`, `VIBE_RECORD_FIXTURES` | Replay or record Gemini/Tavily fixtures (tests always replay) |
| `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`, `SLACK_BRAND`, `SLACK_WATCH_CHANNELS`, `SLACK_SOURCE_*` | Slack Curator bot and Slack as a read-only Source |
| `FIGMA_TOKEN`, `NOTION_TOKEN`, `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_TOKEN*` | Figma, Notion and Canva connectors |
| `SOURCE_SYNC_SECRET`, `SOURCE_SYNC_INTERVAL_MS` | Remote Source-sync endpoint and `npm run sources:watch` |
| `BRAND_POLICE_FILE_ROOTS`, `FFMPEG_PATH`, `FFPROBE_PATH` | `brand-police` local-file sandbox and video frame sampling |
| `AIKIDO_TOKEN`, `AIKIDO_BLOCK` | Aikido Zen runtime firewall (`npm run start:zen`) |
