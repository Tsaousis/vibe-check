# APIs, Frameworks & Tools

Every partner technology, external API, framework, SDK, and client-side tool used in Vibe Check, what we use it for, and where it lives in the codebase.

---

## Partner technologies

| Technology | Category | What we use it for | Where in the repo |
| --- | --- | --- | --- |
| **Google Gemini** (`gemini-3.1-pro-preview`, `gemini-3.8-flash`) | LLM & Multimodal Vision | Powers all internal agents: **Onboarding agent** (grounded five-pillar compiler) (synthesising `RawSource[]` into sourced Files and Conflict questions), **Curator** (extracting taste Proposals from Slack/Studio feedback), **Skill writer** (regenerating channel `SKILL.md` files), and **`brand-police`** (multimodal vision checks on video frames/images + soft tone/brand-feel judge). Replayed from recorded fixtures in tests (`VIBE_RECORDED_FIXTURES=1`). | `src/ai/gemini.ts`, `src/ai/recorded.ts`, `src/agents/curator.ts`, `src/intel/agents/onboarding/`, `src/intel/agents/skill-writer/`, `src/intel/agents/reference-scout/`, `src/intel/brand-police/` |
| **Tavily** | AI Web Research API | Optional. Used only by the **Reference scout** for external Reference discovery and public-footprint research: it suggests References with weights and borrow/avoid guidance as Proposals. First-party Rules always outrank References. Replayed from recorded fixtures in tests. | `src/ai/tavily.ts`, `src/intel/connectors/tavily/`, `src/intel/agents/reference-scout/`, `src/brand-service/scout-references.ts` |
| **ClickHouse** (`@clickhouse/client`) | Append-only Brand Store & Analytics | Single source of truth per [ADR-0001](adr/0001-clickhouse-append-only-brand-store.md). Migration `001` creates `file_versions` (immutable File Versions), `proposal_events` (event-sourced Change reviews) and `events` (Retrieval log + `brand-police` scores); migration `002` adds `source_records`, `source_sync_runs` and `source_cursors` for Source sync. Runs locally via Docker Compose or on ClickHouse Cloud. | `src/lib/clickhouse.ts`, `src/brand-store/clickhouse-store.ts`, `db/migrations/`, `docker-compose.yml` |
| **Aikido Security** | SAST, SCA & Secrets Scanning | Pre-submission security posture review across source code, dependencies, and secrets hygiene. See [`docs/security.md`](security.md) for scan results and hardening applied. | `docs/security.md` |

---

## Core application frameworks & SDKs

| Framework / SDK | Version | What we use it for | Where in the repo |
| --- | --- | --- | --- |
| **Next.js (App Router)** | `^16.4.6` | Single full-stack TypeScript application serving the web UI (Context view, Change reviews, Version history, Studio, References, Retrieval logs), Asset delivery routes (`/api/brands/[brand]/assets/...`), the HTTP API (`src/app/api/`), and per-Brand MCP endpoints (`/api/mcp/[brand]`). | `src/app/`, `next.config.ts` |
| **React** | `^19.3.1` | Interactive UI components (File tree, visual swatches/type specimens, "view as agent" toggle, Change reviews, Studio v1 vs v2). | `src/app/`, `src/components/` |
| **Tailwind CSS** | `^4.3.5` | Minimal, Brand-first styling where the Brand's own colours are the only colour on screen. | `src/app/globals.css`, `postcss.config.mjs` |
| **TypeScript** | `~5.9.3` | Strict static typing across domain models, `brand-store`, `brand-service`, MCP tools, connectors, and UI. | `tsconfig.json`, `src/domain/types.ts` |
| **Model Context Protocol SDK** (`@modelcontextprotocol/sdk`) | `^1.32.2` | Stateless Streamable HTTP MCP server per Brand exposing `get_brand`, `get_brand_context`, `list_skills`, `get_skill`, `get_direction`, `get_references`, `brand_police`, `ls`, `cat`, `grep`, `search`, `propose_change` and `decide_change` (each gated by a permission), with server instructions and automatic Retrieval log recording. | `src/mcp/server.ts`, `src/mcp/http.ts`, `src/mcp/tools/` |
| **Zod** | `^4.6.7` | Runtime input schema validation for every MCP tool and structured agent output. | `src/mcp/tools/*.ts` |
| **Slack Bolt** (`@slack/bolt`) | `^5.1.0` | Companion Slack Curator bot running in **Socket Mode** (no public webhook required). Watches channels and `@vibecheck` mentions, posts Block Kit **Yes / Edit / No** Proposal cards, opens the Edit modal, and syncs decisions back from the web app. | `src/slack/bot.ts`, `src/slack/blocks.ts`, `src/slack/flow.ts`, `slack/manifest.yml` |
| **Figma REST API** | v1 | Connector reading Figma colour/text styles, Enterprise local variables (gracefully skipped on non-Enterprise plans), and SVG logo frames into `identity/*.md` and logo Assets at `logo/figma-*.svg`, with `--record` / `--replay` offline support. | `src/connectors/figma.ts`, `src/brand-service/figma.ts`, `scripts/figma.ts` |
| **Notion API** | REST, `Notion-Version: 2026-03-11` | Connector reading pages and databases into sourced five-pillar Brand Files, with cursor-backed continuous sync. | `src/connectors/notion.ts`, `src/brand-service/notion.ts`, `src/brand-service/sync-notion.ts` |
| **Canva Connect API** | OAuth | Connector reading designs (exported as PNG Assets), brand templates and uploaded images; `npm run canva:auth` stores a refreshable token. Continuous sync like Notion and Figma. | `src/connectors/canva.ts`, `src/connectors/canva-auth.ts`, `src/brand-service/canva.ts`, `src/brand-service/sync-canva.ts` |
| **Slack Web API** | via `@slack/bolt` | Slack as a scoped, read-only Brand Source: channel history, thread replies and shared files, backfilled once and then synced incrementally; new activity can open Change reviews. | `src/connectors/slack.ts`, `src/brand-service/sync-slack.ts`, `scripts/slack-sync.ts` |
| **`cheerio`** | `^1.2.0` | HTML parsing for the website and public-socials connectors (copy, meta tags, stylesheets, logo discovery). | `src/intel/connectors/website.ts`, `src/intel/connectors/socials.ts` |
| **`gray-matter`** | `^4.0.3` | YAML frontmatter for Files and workflow Skills. Malformed legacy frontmatter falls back to flat `key: value` parsing instead of failing Skill generation. | `src/intel/markdown.ts`, `src/brand-service/workflow-skills.ts` |
| **`unpdf`** | `^2.2.3` | Extracts text and structure from brand-book PDFs (e.g. Make's brand guidelines) into `RawSource[]` for high-Confidence `[src: brandbook:<page>]` Rules. | `src/connectors/brandbook-pdf.ts`, `scripts/import-brandbook.ts` |

---

## Infrastructure, tunnel & media tooling

| Tool | What we use it for | Where in the repo |
| --- | --- | --- |
| **`cloudflared`** | Zero-config Cloudflare quick tunnel (`npm run tunnel`) exposing the local Next.js MCP endpoint over HTTPS so **Claude Desktop** (running in Anthropic's cloud) can connect as a custom connector. | `scripts/tunnel.sh`, `docs/client-agents.md` |
| **Aikido Zen** (`@aikidosec/firewall` 1.9.1) | Runtime firewall preloaded by `npm run build && npm run start:zen`; reports with `AIKIDO_TOKEN`, blocks with `AIKIDO_BLOCK=true`. Not supported under `next dev`. | `package.json`, `docs/security.md` |
| **Docker Compose** | One-command local ClickHouse server (`npm run db:up`) with preconfigured credentials matching `.env.example`. | `docker-compose.yml` |
| **`ffmpeg` / `ffprobe` & `sharp`** | Used by `brand-police` to sample ~6 representative frames from MP4/MOV/WebM videos and decode images for deterministic ΔE2000 colour-palette checks and Gemini vision analysis. | `src/intel/brand-police/media.ts`, `src/brand-service/canva.ts` |
| **Gradium TTS** (`api.gradium.ai`) | Demo-video voiceover only: Voice Design (`/voice-generator/generate`, `/voices/from-embedding`) plus `/speech/tts` for the narrator and the Slack-line voice. Needs `GRADIUM_API_KEY`; not used by the app at runtime. | Media production, outside `src/` |
| **Vitest** (`^5.1.2`) & **`tsx`** | Deterministic, offline seam tests (`npm test`) running against a throwaway ClickHouse database created and dropped per run, plus TypeScript CLI scripts (`migrate`, `seed`, `demo:reset`, `mcp:smoke`, `events`, `slack`, `slack:sync`, `sources:sync`, `figma`, `notion`, `canva`, `import:brandbook`). | `tests/`, `scripts/`, `vitest.config.ts` |

---

## Client-side Creation skills (run by Client agents, not Vibe Check)

Vibe Check never creates or renders content itself. Client agents (**Claude Desktop** or **Claude Code**) pair our Brand-specific **Skills** (`get_skill`) with generic third-party **Creation skills**:

| Creation skill | Format | Source / location |
| --- | --- | --- |
| **Remotion Agent Skills** (`remotion-best-practices`, `remotion-create`, `remotion-captions`, `remotion-render`) | 9:16 TikTok MP4 videos rendered with React + Chrome Headless Shell | https://github.com/remotion-dev/skills (setup in [`docs/client-agents.md`](client-agents.md)) |
| **`linkedin-post`** | Structured LinkedIn posts | [`creation-skills/linkedin-post/SKILL.md`](../creation-skills/linkedin-post/SKILL.md) |
