# AGENTS.md

- Spec is Linear issue VIB-5 (team "Vibe Check Berlin"); tickets are VIB-6..VIB-23. Use `GLOSSARY.md` terms in code, UI and docs.
- Storage follows ADR-0001: append-only. Never update or delete a File in place; write a new Version.
- Everything that touches data goes through the `BrandStore` interface (`src/lib/brand-store/types.ts`); never import a concrete store inside agents or brand-police — take it as a parameter.
- Every LLM call goes through the `Llm` interface (`src/lib/llm/types.ts`) with a stable `task` name, so tests use `FakeLlm` fixtures and run offline.
- Tests exercise seams (brand-service, MCP) and external behaviour only, never prompt wording or internals.
- Run `npm test`, `npm run typecheck` and `npm run lint` before pushing.
- Don't add `Co-authored-by:` trailers or "Generated with" lines for AI tools to commits or PRs.
- Before an architectural or product decision not settled in the spec, ADR or glossary, ask Constantinos (Costo, @Costopoulos) and Costas (Tsaou, @Tsaousis).
