<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Vibe Check rules for agents

- Use the vocabulary in `GLOSSARY.md` (Brand, Brand home, File, Version, Rule, Source, Proposal, Verdict...). Read `docs/spec.md` and `docs/adr/` before coding.
- Storage is ClickHouse, append-only (ADR-0001): never UPDATE/DELETE; go through `src/brand-store`, never import `src/lib/clickhouse.ts` elsewhere.
- UI, Slack bot, MCP tools and onboarding call `src/brand-service` for workflows and mutations (propose, accept, onboard...); plain reads may use `src/brand-store` directly. Extend brand-service one file per operation.
- One file per MCP tool (`src/mcp/tools/`) and per connector (`src/connectors/`), registered in the folder's `index.ts`.
- `npm test` must pass (needs a running ClickHouse; tests create and drop a throwaway database).
- Commits: English, prefixed with the Linear ticket id (`VIB-N: ...`), no `Co-authored-by` trailers. Branches: `feat/<what>`.
