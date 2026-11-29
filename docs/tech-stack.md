# APIs, Frameworks & Tools

Every partner technology, external API, framework, SDK, and client-side tool used in Vibe Check, what we use it for, and where it lives in the codebase.

> **Status on `main`:** the Curator (`src/agents/curator.ts`) and the MCP read tools are merged. The Onboarding agent, Skill writer, `brand-police` and Reference scout land with PR #2 (`agents-foundation`), and `propose_change` with PR #8 (VIB-11). Rows that mention them describe the submission build once those PRs merge.

---

## Partner technologies

| Technology | Category | What we use it for | Where in the repo |
| --- | --- | --- | --- |
| **Google Gemini** (`gemini-3.1-pro-preview`, `gemini-3.8-flash`) | LLM & Multimodal Vision | Powers all internal agents: **Onboarding agent** (synthesising `RawSource[]` into sourced Files and Conflict questions), **Curator** (extracting taste Proposals from Slack/Studio feedback), **Skill writer** (regenerating channel `SKILL.md` files), and **`brand-police`** (multimodal vision checks on video frames/images + soft tone/brand-feel judge). Replayed from recorded fixtures in tests (`VIBE_RECORDED_FIXTURES=1`). | `src/ai/gemini.ts`, `src/ai/recorded.ts`, `src/agents/curator.ts` (other agents: PR #2) |
| **Tavily** | AI Web Research API | Researches a Brand's public footprint during onboarding and powers the **Reference scout** to suggest category-leading Brands and References with weights and borrow/avoid guidance. Replayed from recorded fixtures in tests. | `src/ai/tavily.ts`, `src/ai/recorded.ts` |
| **ClickHouse** (`@clickhouse/client`) | Append-only Brand Store & Analytics | Single source of truth per [ADR-0001](adr/0001-clickhouse-append-only-brand-store.md). Stores `file_versions` (immutable File Versions), `proposal_events` (event-sourced Change reviews), and `events` (Retrieval log + `brand-police` scores). Runs locally via Docker Compose or on ClickHouse Cloud. | `src/lib/clickhouse.ts`, `src/brand-store/clickhouse-store.ts`, `db/migrations/001_init.sql`, `docker-compose.yml` |
| **Aikido Security** | SAST, SCA & Secrets Scanning | Pre-submission security posture review across source code, dependencies, and secrets hygiene. See [`docs/security.md`](security.md) for scan results and hardening applied. | `docs/security.md` |

---

## Core application frameworks & SDKs

| Framework / SDK | Version | What we use it for | Where in the repo |
| --- | --- | --- | --- |
| **Next.js (App Router)** | `^16.4.6` | Single full-stack TypeScript application serving the web UI (Context view, Change reviews, Version history, Studio, References, Retrieval logs), Asset delivery routes (`/api/brands/[brand]/assets/...`), and per-Brand MCP endpoints (`/api/mcp/[brand]`). | `src/app/`, `next.config.ts` |
| **React** | `^19.3.1` | Interactive UI components (File tree, visual swatches/type specimens, "view as agent" toggle, Change reviews, Studio v1 vs v2). | `src/app/`, `src/components/` |
| **Tailwind CSS** | `^4.3.5` | Minimal, Brand-first styling where the Brand's own colours are the only colour on screen. | `src/app/globals.css`, `postcss.config.mjs` |
| **TypeScript** | `~5.9.3` | Strict static typing across domain models, `brand-store`, `brand-service`, MCP tools, connectors, and UI. | `tsconfig.json`, `src/domain/types.ts` |
| **Model Context Protocol SDK** (`@modelcontextprotocol/sdk`) | `^1.32.2` | Stateless Streamable HTTP MCP server per Brand exposing `get_brand`, `get_skill`, `get_direction`, `get_references`, `ls`, `cat`, `grep`, `search` (on `main`), plus `brand_police` (PR #2) and `propose_change` (PR #8), with server instructions and automatic Retrieval log recording. | `src/mcp/server.ts`, `src/mcp/http.ts`, `src/mcp/tools/` |
| **Zod** | `^4.6.7` | Runtime input schema validation for every MCP tool and structured agent output. | `src/mcp/tools/*.ts` |
| **Slack Bolt** (`@slack/bolt`) | `^5.1.0` | Companion Slack Curator bot running in **Socket Mode** (no public webhook required). Watches channels and `@vibecheck` mentions, posts Block Kit **Yes / Edit / No** Proposal cards, opens the Edit modal, and syncs decisions back from the web app. | `src/slack/bot.ts`, `src/slack/blocks.ts`, `src/slack/flow.ts`, `slack/manifest.yml` |
| **Figma REST API** | v1 | Connector reading Figma colour/text styles, Enterprise local variables (gracefully skipped on non-Enterprise plans), and SVG logo frames into `identity/*.md` and logo Assets at `logo/figma-*.svg`, with `--record` / `--replay` offline support. | `src/connectors/figma.ts`, `src/brand-service/figma.ts`, `scripts/figma.ts` |
| **Notion REST API** | `2022-06-28` | Connector reading pages, databases and nested blocks (paginated, bounded recursion) into Markdown Sources for the five-pillar compiler; cursor-backed re-sync opens Change Reviews for new, edited or removed pages. | `src/connectors/notion.ts`, `src/brand-service/notion.ts`, `src/brand-service/sync-notion.ts` |
| **Canva Connect API** | v1 (OAuth 2.0 + PKCE) | Lists designs, exports PNGs as Assets (thumbnail fallback on `403`), reads brand templates on Pro/Teams plans; `npm run canva:auth` stores and refreshes the token in `.canva-token.json`. | `src/connectors/canva.ts`, `src/brand-service/canva.ts`, `src/brand-service/sync-canva.ts`, `scripts/canva-auth.ts` |
| **`gray-matter`** | `^4` | Parses and writes File frontmatter (`how_to_use`, `confidence`, `updated`). Malformed legacy frontmatter falls back to flat `key: value` parsing instead of failing Skill generation. | `src/intel/markdown.ts` |
| **`unpdf`** | `^2.2.3` | Extracts text and structure from brand-book PDFs (e.g. Make's brand guidelines) into `RawSource[]` for high-Confidence `[src: brandbook:<page>]` Rules. | `src/connectors/brandbook-pdf.ts`, `scripts/import-brandbook.ts` |

---

## Infrastructure, tunnel & media tooling

| Tool | What we use it for | Where in the repo |
| --- | --- | --- |
| **`cloudflared`** | Zero-config Cloudflare quick tunnel (`npm run tunnel`) exposing the local Next.js MCP endpoint over HTTPS so **Claude Desktop** (running in Anthropic's cloud) can connect as a custom connector. | `scripts/tunnel.sh`, `docs/client-agents.md` |
| **Docker Compose** | One-command local ClickHouse server (`npm run db:up`) with preconfigured credentials matching `.env.example`. | `docker-compose.yml` |
| **`ffmpeg` / `ffprobe` & `sharp`** | Used by `brand-police` to sample ~6 representative frames from MP4/MOV/WebM videos and decode images for deterministic ΔE2000 colour-palette checks and Gemini vision analysis. | `brand-police` media pipeline (PR #2) |
| **Aikido Zen** (`@aikidosec/firewall` 1.9.1) | Runtime firewall preloaded by `npm run build && npm run start:zen`; reports with `AIKIDO_TOKEN`, blocks with `AIKIDO_BLOCK=true`. Not supported under `next dev`. | `package.json`, `docs/security.md` |
| **Gradium TTS** (`api.gradium.ai`) | Demo-video voiceover only: Voice Design (`/voice-generator/generate`, `/voices/from-embedding`) plus `/speech/tts` for the narrator and the Slack-line voice. Needs `GRADIUM_API_KEY`; not used by the app at runtime. | Media production, outside `src/` |
| **Vitest** (`^5.1.2`) & **`tsx`** | Deterministic, offline seam tests (`npm test`) running against a throwaway ClickHouse database created and dropped per run, plus TypeScript CLI scripts (`migrate`, `seed`, `demo:reset`, `mcp:smoke`, `events`, `slack`, `figma`, `import:brandbook`). | `tests/`, `scripts/`, `vitest.config.ts` |

---

## Client-side Creation skills (run by Client agents, not Vibe Check)

Vibe Check never creates or renders content itself. Client agents (**Claude Desktop** or **Claude Code**) pair our Brand-specific **Skills** (`get_skill`) with generic third-party **Creation skills**:

| Creation skill | Format | Source / location |
| --- | --- | --- |
| **Remotion Agent Skills** (`remotion-best-practices`, `remotion-create`, `remotion-captions`, `remotion-render`) | 9:16 TikTok MP4 videos rendered with React + Chrome Headless Shell | https://github.com/remotion-dev/skills (setup in [`docs/client-agents.md`](client-agents.md)) |
| **`linkedin-post`** | Structured LinkedIn posts | [`creation-skills/linkedin-post/SKILL.md`](../creation-skills/linkedin-post/SKILL.md) |
