# Vibe Check

The Brand home every AI agent reads before making anything public. Built for the Big Berlin Hack (Qontext track "Brand as Software"). Product spec: [`docs/spec.md`](docs/spec.md). Vocabulary: [`GLOSSARY.md`](GLOSSARY.md). Storage decision: [`docs/adr/0001-clickhouse-append-only-brand-store.md`](docs/adr/0001-clickhouse-append-only-brand-store.md).

## Setup

Requirements: Node 20+ (tested on 24), npm, Docker (for local ClickHouse).

```bash
npm install
cp .env.example .env          # fill in keys you have; ClickHouse defaults match docker-compose
npm run db:up                 # local ClickHouse on :8123 (user default / password vibe)
npm run migrate               # creates the database and tables
npm run seed                  # loads fixture Brand homes (Arbio) from fixtures/brands/
npm run dev                   # http://localhost:3000
```

- Context view: http://localhost:3000/brands/arbio
- MCP endpoint (streamable HTTP, one per Brand): `http://localhost:3000/api/mcp/<brand>`

Connect Claude Code:

```bash
claude mcp add --transport http arbio http://localhost:3000/api/mcp/arbio
claude mcp list   # arbio: ... ✔ Connected
```

For Claude Desktop, expose the app with a tunnel (`cloudflared tunnel --url http://localhost:3000`) and set `APP_BASE_URL` to the tunnel URL.

To use ClickHouse Cloud instead of Docker, set `CLICKHOUSE_URL` (e.g. `https://<host>.clickhouse.cloud:8443`), `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` and run `npm run migrate && npm run seed`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server (UI, API, MCP) |
| `npm run migrate` | Applies `db/migrations/*.sql` not yet applied |
| `npm run seed [brand...]` | Seeds fixture Brand homes; idempotent (new Version only on change) |
| `npm test` | Seam tests against a throwaway ClickHouse database (created and dropped per run) |
| `npm run typecheck` | `tsc --noEmit` |

Tests need ClickHouse running (`npm run db:up`). Gemini and Tavily are replaced by recorded fixtures (`fixtures/recordings/`); record new ones with real keys and `VIBE_RECORD_FIXTURES=1`.

## Architecture / where to add things

```
src/
  domain/          Shared types: BrandFile, FileVersion, Rule + source tags [src: kind:detail], Proposal,
                   PoliceResult/Verdict, RetrievalEvent, RawSource. Import from "@/domain".
  brand-store/     Core seam. BrandStore interface (types.ts) + ClickHouse implementation. Files, Versions,
                   grep/search, Assets (local disk), proposal_events, Retrieval log. Nothing else touches ClickHouse.
  brand-service/   Second seam. onboard, answerConflict, propose, accept, reject, police, scoutReferences.
                   UI, Slack bot, MCP tools and onboarding call this. accept/reject work; the rest are typed stubs.
  mcp/             MCP server per Brand. tools/<tool>.ts = one tool each (defineTool), registered in tools/index.ts.
                   Every tool call is written to the Retrieval log automatically.
  connectors/      One file per connector producing RawSource[]; register in connectors/index.ts.
  ai/              Llm (Gemini) and Research (Tavily) interfaces, live clients, recorded-fixture replay.
  app/             Next.js App Router: / (Brands), /brands/[brand] (Context view), /api/mcp/[brand] (MCP),
                   /api/brands/[brand]/assets/... (Assets).
  lib/             env, ClickHouse client, migrate, seed.
db/migrations/     ClickHouse SQL, applied in order by `npm run migrate`.
fixtures/brands/   Hand-written Brand homes: <brand>/files/**.md and <brand>/assets/**.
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

## Environment

See [`.env.example`](.env.example) for every variable (ClickHouse, Gemini, Tavily, Slack, Figma). `.env` and `.env.local` are gitignored; never commit secrets.

## Agents and brand-police (`src/lib/`)

Onboarding (VIB-7, VIB-12), brand-police (VIB-10, VIB-16), the Skill writer (VIB-17) and References (VIB-18) live under `src/lib/` with their own `BrandStore`, `Llm` and types seams. They still run on an in-memory store and are being moved onto `src/brand-store`, `src/domain` and `src/ai`. Their tests run offline with `FakeLlm` fixtures.

```bash
npm run onboard -- https://example.com   # website onboarding to a Brand home on disk
```
