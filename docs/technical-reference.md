# Technical Reference (Jury Guide)

This document details Vibe Check's core contracts for technical evaluation: the **MCP tools**, the **HTTP API**, **access control**, **onboarding and approval**, the **`brand-police` contract and scoring bands**, **Source sync**, the **Brand home layout and Source tag grammar**, and **storage**.

- Domain vocabulary: [`GLOSSARY.md`](../GLOSSARY.md)
- Storage architecture decision: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](adr/0001-clickhouse-append-only-brand-store.md)
- Product specification: [`docs/spec.md`](spec.md)
- Partner APIs & frameworks: [`docs/tech-stack.md`](tech-stack.md)

---

## 1. MCP Tool Reference

Every Brand exposes a dedicated, stateless **Streamable HTTP** MCP endpoint (`src/mcp/http.ts`, a fresh server per request):

```text
POST /api/mcp/<brand>        (GET and DELETE are routed to the same handler)
```

- **Client attribution**: `?client=<name>` or header `x-vibe-client: <name>` names the Client agent in the Retrieval log; otherwise the `User-Agent` is recorded.
- **Permissions**: each tool declares a required permission (default `brand:read`). The server registers only the tools the caller may use, and re-checks the permission on every call (Section 3).
- **Retrieval log**: every tool call (including failures) appends one row to ClickHouse `events` (`ts`, `brand`, `client`, `tool`, `args`, `result_summary`, `score`).
- **Server instructions** (`src/mcp/server.ts`): read the Brand first (`get_brand`, `list_skills` / `get_skill`, `get_direction`, `get_references`), create with the Client agent's own **Creation skills**, call `brand_police` before returning anything public, and never edit the Brand home directly.

### Tools exposed per Brand

Registered in `src/mcp/tools/index.ts`, one file per tool under `src/mcp/tools/`. Schemas are the Zod `inputSchema` of each file.

| Tool | Permission | Input | Returns |
| --- | --- | --- | --- |
| `get_brand` | `brand:read` | `max_rules?: int` (1–50, default 10) | One-liner, colour tokens, typography, voice, top Rules with Sources, available Skills. Call first. |
| `get_brand_context` | `brand:read` | `task: string` (min 1), `limit?: int` (1–20, default 8), `pillars?: ("dna" \| "strategy" \| "identity" \| "expression" \| "activation")[]` | Task-relevant atoms (Rules first) from the **approved** Brand graph, each with Sources, Confidence, pillar/topic and File path, plus `structuredContent`. Returns nothing (with the reason) until the Brand is approved (Section 4). |
| `list_skills` | `brand:read` | *(none)* | Workflow, description, origin (`customer` / `imported` / `generated`), path and Version of every Skill. |
| `get_skill` | `brand:read` | `workflow?: string` (min 3, e.g. `social/create-tiktok`), `channel?: "tiktok" \| "linkedin" \| "instagram"` (legacy shortcut) | The `SKILL.md`, always suffixed with the `brand_police` instruction. |
| `get_direction` | `brand:read` | *(none)* | `direction/*.md`: what the Brand is pushing now. |
| `get_references` | `brand:read` | `goal: string` (min 1), `k?: int` (1–20, default 3) | Top References ranked by weight × fit for the goal, with scope, borrow and avoid. Brand Rules always win. |
| `brand_police` | `brand:read` | `kind: "tiktok" \| "linkedin" \| "instagram" \| "text" \| "image" \| "video"` plus **exactly one** of `text`, `image_base64` (+ `mime_type`, default `image/png`), `path` (local PNG/JPEG/MP4), `url` (https image or MP4), `scene` (object, e.g. Remotion props) | `{ score, verdict, issues: [{ rule, path, source, severity, fix }] }` (Section 5). |
| `ls` | `brand:read` | `path?: string` (directory, e.g. `identity`) | Current File paths. |
| `cat` | `brand:read` | `path: string`, `version?: int` (positive) | Raw Markdown with frontmatter, current or an older Version. |
| `grep` | `brand:read` | `pattern: string` (regex or plain text), `path?: string`, `ignore_case?: boolean` (default `true`), `limit?: int` (1–500, default 100) | `path:line: text` matches. |
| `search` | `brand:read` | `query: string` (min 1), `limit?: int` (1–50, default 5) | Ranked Files with snippets. |
| `propose_change` | `brand:write` | `path: string`, `change: string`, `reason: string` (all min 1), `source?: string` (`<kind>:<detail>`, e.g. `slack:#brand`; otherwise recorded as `human:<text>`; defaults to the Client agent) | A pending **Proposal** id for Change review, or "No Proposal created" when the Curator finds no lasting Rule. Never edits a File. |
| `decide_change` | `brand:approve` | `proposal_id: uuid`, `action: "approve" \| "reject"`, `reason?: string` (max 400) | Approve: File Versions written and Skills regenerated. Reject: Proposal closed. |

---

## 2. HTTP API Reference

All routes live in `src/app/api/**/route.ts` and call `src/brand-service` for every change. `<brand>` must match `^[a-z0-9][a-z0-9-]{0,62}$`. Routes marked with a permission call `requirePermission(req, <permission>)`, which returns `403 { error: "Forbidden", required, role, principal }` when the caller lacks it. Routes marked *open* have no permission check.

### MCP and onboarding

| Method & path | Permission | Body / query | Response |
| --- | --- | --- | --- |
| `GET`, `POST`, `DELETE /api/mcp/<brand>` | per tool (Section 1) | JSON-RPC (Streamable HTTP); `?client=` | JSON-RPC result; `404` for an unknown Brand |
| `POST /api/onboard` | `brand:write` | JSON `{ mode?: "website" \| "brandbook", url?, brand?, brandbookUrl?, research?: boolean (default true), researchChannels?, connectors?: string[], targets?: Record<string,string> }`, or `multipart/form-data` with `file` (PDF, max 25 MB), `url`, `brand`, `brandbookUrl`, `options` (JSON) | `text/event-stream` of `log` / `asset` / `file` / `conflict` / `error` / `done` events; a run that succeeds ends with `done`. `400` invalid input, `413` PDF too large, `403` when Figma, Notion or Canva is requested from a non-local request |
| `POST /api/onboard/conflict` | `brand:approve` | `{ brand, questionId, optionId?, text?, answerLabel? }` | `{ ok: true, written: [{ path, version }] }` |
| `GET /api/onboard/summary` | open | `?brand=<brand>` | Category counts, palette swatches, fonts, tagline and logo Asset for the "Meet your Brand" screen |

### Brand routes (`/api/brands/<brand>/...`)

| Method & path | Permission | Body / query | Response |
| --- | --- | --- | --- |
| `GET approval` | open | — | `{ brand, graph, openConflicts, approval, approved }` |
| `POST approval` | `brand:approve` | `{ approvedBy? }` (the principal's name is recorded) | Approval Version plus regenerated Skills; `404` no Brand graph, `409` while Conflicts are open |
| `GET assets/<path...>` | open | — | The Asset under `assets/` with `nosniff`, a sandbox CSP, `same-origin` CORP and an allowlisted content type (anything else downloads as `application/octet-stream`) |
| `GET clients` | open | — | `{ brand, brandName, brands, mcpUrl, generatedAt, dashboard }`: Retrieval log, connected Client agents, weekly off-brand stats |
| `GET clients/probe` | open | — | MCP handshake + `tools/list` against `APP_BASE_URL/api/mcp/<brand>` (8 s timeout): `{ ok, mcpUrl, tools }` or `502 { ok: false, error }`. Calls no tool |
| `POST clients/seed-demo` | `brand:write` | — | Seeds sample Retrieval log events and returns the dashboard; `409` if the log is not empty |
| `GET proposals` | open | `?status=pending\|accepted\|rejected` | `{ proposals, counts }` |
| `POST proposals` | `brand:write` | `{ trigger?: "slack"\|"source_sync"\|"studio"\|"reference"\|"client_agent"\|"onboarding"\|"human" (default "human"), text, source: { kind, detail }, context? }` | `201 { proposal }`, or `{ proposal: null, message }` when the Curator finds no Rule |
| `GET proposals/<id>` | open | — | `{ proposal }`; `404` if not found |
| `POST proposals/<id>` | `brand:approve` | `{ action?: "accept"\|"reject"\|"yes"\|"no", decision?: same, reason?, edits?: { summary?, rules?, changes? } }` (`edits` apply on accept) | `{ status: "accepted", written, regeneratedSkills, ... }` or `{ status: "rejected", proposal }`; `404`, `409` already decided, `400` invalid edit |
| `GET skills` | open | — | `{ skills }` (same data as `list_skills`) |
| `POST skills` | `skills:write` | `{ workflow, content? \| url?, name?, description? }` (exactly one of `content` or `url`) | `201` saved Skill Version; `400` invalid workflow or import |
| `GET sources/<kind>/sync` | `brand:read` | `kind` = `slack` \| `notion` \| `figma` \| `canva` | Last run, last successful sync, cursor and next retry (`SourceSyncStatus`) |
| `POST sources/<kind>/sync` | `sources:write`, or `Authorization: Bearer <SOURCE_SYNC_SECRET>` | `{ targets?, target?, query?, folders?, brandTemplates? }`; without a target, the saved cursor scope is reused | The sync run summary; `400` when a first Notion or Figma sync has no target |
| `POST studio/feedback` | `brand:write` | `{ action: "keep"\|"never", pieceId, pieceTitle, channel, format?, versionLabel, note?, summaryContext?, frames?, postCopy? }` | `201 { proposal }`: a sourced pending Proposal |
| `POST studio/seed-demo` | `brand:write` | — | `201 { ok, brand, seeded }`: real `brand_police` and Retrieval log events for the Studio demo |

---

## 3. Access Control

`src/lib/access-control.ts` maps every request to a provider-neutral principal and checks one permission per route or MCP tool.

| Role | Permissions |
| --- | --- |
| `owner`, `manager` | `brand:read`, `brand:write`, `brand:approve`, `skills:write`, `sources:write`, `clients:read` |
| `junior` | `brand:read`, `clients:read` |
| `intern`, `service` | `brand:read` |

How the principal is found (first match wins):

1. **Bearer token**: `Authorization: Bearer <token>` looked up in `VIBE_AUTH_TOKENS` (JSON map of token to `{ subject, name, role, kind, scopes }`).
2. **Trusted SSO proxy**: header `x-vibe-auth-secret` equal to `VIBE_AUTH_PROXY_SECRET` (constant-time compare); identity from `x-vibe-role`, `x-vibe-user-id`, `x-vibe-user-name`, `x-vibe-principal-kind`, `x-vibe-scopes`.
3. **Local request** (loopback host, no Cloudflare or non-loopback forwarding headers): owner by default, or the role in `x-vibe-demo-role`. Disabled when `NODE_ENV=production` unless `VIBE_LOCAL_OWNER=1`.
4. Otherwise a **guest** with the `intern` role (read only).

Agents and services get the **intersection** of their role and explicitly delegated scopes. A user whose scope claim is present but lists no valid permission is denied (fail closed).

---

## 4. Onboarding, Brand Pillars and Approval

Onboarding (`src/intel/agents/onboarding/`, called through `src/brand-service/onboard.ts`) runs in three stages shown in the UI:

| Stage | What happens |
| --- | --- |
| **Ingestion** | Connectors read the selected Sources (website, brand book, Figma, Notion, Canva, Slack, public socials) into raw Sources. |
| **Digestion** | The grounded compiler turns raw Sources into sourced atoms, places each in one of five pillars, writes Files and the Brand graph (`.system/brand-graph.json`), and raises **Conflicts** where Sources disagree. |
| **Calibration** | A human settles each Conflict (`POST /api/onboard/conflict`) and approves the Brand (`POST /api/brands/<brand>/approval`). Approval appends a Version of `.system/approval.json` and regenerates Skills. |

The five Brand pillars (`src/intel/agents/onboarding/compiler-schema.ts`):

| Pillar | Holds |
| --- | --- |
| **DNA** | Purpose, beliefs, values, personality, enduring principles |
| **Strategy** | Audience, category, positioning, promise, Brand architecture |
| **Identity** | Naming, visual, typography, imagery, motion and sound systems |
| **Expression** | Voice, messaging, storytelling, composition, Brand behaviour |
| **Activation** | Current campaigns, collaborations, offers, approved executions |

`get_brand_context` serves atoms only when `.system/approval.json` approves exactly the current Version of `.system/brand-graph.json`; before that it returns nothing and the reason. Approval returns `409` while any Conflict is open.

---

## 5. `brand-police` Contract & Scoring Bands

`brand-police` (`src/intel/brand-police/`, called through `src/brand-service/police.ts`) evaluates any Client agent output against the Brand's current Rules and Exemplary work, returning concrete fixes tied directly to each Rule's File path and Source.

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

## 6. Source Sync and Change Reviews

Connected Sources keep syncing after onboarding. Synced material is stored as unreviewed `source_records`; it never changes a File until a human accepts a Change review.

| Source | How it syncs | Entry points |
| --- | --- | --- |
| **Slack** | Full backfill the first time, then only new messages and new replies in threads active in the last 30 days, per channel cursor. Scope: `SLACK_SOURCE_CHANNELS` minus `SLACK_SOURCE_EXCLUDE` (onboarding can narrow it with `targets.slack` / `targets.slackExclude`). | `src/brand-service/sync-slack.ts`, `npm run slack:sync [brand]`, `SLACK_SOURCE_SYNC_MINUTES` while `npm run slack` runs, `POST /api/brands/<brand>/sources/slack/sync` |
| **Notion, Figma, Canva** | Cursor-based polling. The first run records the provider scope and stable Source ids as a baseline; later runs compare content and stable Asset metadata, ignoring expiring download URLs. | `src/brand-service/sync-connected-source.ts`, `npm run sources:sync`, `npm run sources:watch` (every `SOURCE_SYNC_INTERVAL_MS`), `POST /api/brands/<brand>/sources/<kind>/sync` |

How a change becomes a Rule:

1. New, changed and removed items append `source_records` rows.
2. Changed evidence goes to the **Curator** (`src/agents/curator.ts`), which may open a pending **Proposal** citing the Source (e.g. a Slack permalink). Slack sends at most 10 conversations per sync; the CLI and `npm run slack` do so only with `SLACK_SOURCE_PROPOSE=1`, the HTTP sync route always does.
3. An owner or manager accepts or rejects it in Change reviews (web, Slack buttons or `decide_change`). Accepting writes new File Versions and regenerates affected Skills.

Every run appends a `SourceSyncRun` to `source_sync_runs`: status (`ok` / `partial` / `failed`), counts (new, changed, unchanged, skipped, failed), Change review ids, the saved cursor, retryability and the next retry time. A failed channel or item keeps its previous checkpoint, so the next run retries it.

## 7. Brand Home Layout & Source Tags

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
  .system/brand-graph.json          # Compiled five-pillar Brand graph (Digestion)
  .system/approval.json             # Human approval of one Brand graph Version (Calibration)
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
| `notion` | Notion page or database row read by the Notion connector | `[src: notion:<page-id>]` |
| `canva` | Canva design, brand template or uploaded image | `[src: canva:<design-id>]` |
| `slack` | Taste decision captured by the Slack Curator | `[src: slack:#marketing/1732820192.001200]` |
| `instagram` | Public Instagram profile / post signal | `[src: instagram:@arbio.stays]` |
| `linkedin` | Public LinkedIn post signal | `[src: linkedin:company/arbio]` |
| `tiktok` | Public TikTok signal | `[src: tiktok:@arbio]` |
| `ref` | External Reference | `[src: ref:references/hygge.md]` |
| `human` | Direct human decision or Conflict resolution | `[src: human:Jamil]` |
| `studio` | Studio *Keep this* / *Never this* reaction | `[src: studio:review-42]` |

### Agent Skills format

Skills follow the open Agent Skills convention (`name`, `description`, structured instructions) and are organized by workflow, such as `skills/marketing/create-campaign/SKILL.md`. The company authors a Skill in the library or imports a public GitHub SKILL.md; each save appends a File Version. Agents call `list_skills`, match descriptions to the task, and load one or more workflows with `get_skill`.

The library lives in `src/brand-service/workflow-skills.ts` and is managed from the Skills page or `POST /api/brands/<brand>/skills` (`skills:write`). A workflow has 2–4 lowercase slug segments and is stored at `skills/<workflow>/SKILL.md`. Imports accept only `https://github.com/...` or `raw.githubusercontent.com` URLs, and a Skill is at most 256 KB.

Generated Brand Skills under the legacy `skills/<brand>-<channel>/SKILL.md` paths remain optional and resolve to workflows such as `social/create-tiktok`. Whenever a **Proposal** is accepted, affected generated Skills are regenerated so connected Client agents receive the approved Rules, always ending with the `brand_police` verification step.

---

## 8. Storage Architecture & Vocabulary

- **Vocabulary ([`GLOSSARY.md`](../GLOSSARY.md))**: Strict domain terms are used across code, UI, MCP tools, and docs (*Brand*, *Brand home*, *File*, *Version*, *Rule*, *Source*, *Confidence*, *Conflict*, *Asset*, *Reference*, *Exemplary work*, *Proposal*, *Change review*, *Curator*, *Client agent*, *Skill*, *Creation skill*, *brand-police*, *Verdict*, *Retrieval log*).
- **Append-only ClickHouse ([`docs/adr/0001-clickhouse-append-only-brand-store.md`](adr/0001-clickhouse-append-only-brand-store.md))**:
  - `file_versions`: immutable Version history; current state resolved via `ORDER BY version DESC LIMIT 1 BY path` / `argMax(deleted, version)` without relying on background `ReplacingMergeTree` merges.
  - `proposal_events`: event-sourced Proposal lifecycle (`pending` → `accepted` | `rejected`).
  - `events`: append-only Retrieval log for observability, client governance, and recurring-mistake analysis.
  - `source_records`: raw material read from connected Sources (Slack messages, thread replies, shared files, Notion/Figma/Canva items), stored as read and **unreviewed**; the latest `fetched_at` per `(brand, kind, record_id)` wins.
  - `source_sync_runs`: one row per sync run with its status and full run report.
  - `source_cursors`: incremental sync position per Brand and Source kind; the latest row wins.
- **Migrations** (`db/migrations/`, applied in order by `npm run migrate`, which skips files already applied):

| Migration | Tables |
| --- | --- |
| `001_init.sql` | `file_versions`, `proposal_events`, `events` |
| `002_source_records.sql` | `source_records`, `source_cursors`, `source_sync_runs` |
