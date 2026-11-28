# Vibe Check

The home for a company's brand that every AI agent reads before making anything public. Spec: Linear VIB-5. Vocabulary: `GLOSSARY.md`. Storage: `docs/adr/0001-clickhouse-append-only-brand-store.md`.

## Develop

```bash
npm install
npm run dev        # Next.js app on http://localhost:3000
npm test           # vitest (offline; Gemini/Tavily are faked with fixtures)
npm run typecheck
npm run lint
```

Env: `GEMINI_API_KEY` (optional `GEMINI_MODEL_PRO`, `GEMINI_MODEL_FLASH`), `TAVILY_API_KEY`.

## Layout

| Path | What |
|---|---|
| `src/lib/types.ts` | Shared domain types (File Version, RawSource, Proposal, Verdict, OnboardEvent, ...) |
| `src/lib/brand-store/` | The brand-store seam. `InMemoryBrandStore` until the ClickHouse store lands (VIB-6) |
| `src/lib/markdown.ts` | Frontmatter and `[src: kind:detail]` Rule parsing |
| `src/lib/llm/` | `Llm` seam: `GeminiLlm` for real calls, `FakeLlm` for tests |
| `src/lib/connectors/` | Connectors producing `RawSource` (website, socials, brand book, Slack) |
| `src/lib/agents/` | Gemini agents: onboarding, curator, skill-writer, reference-scout |
| `src/lib/police/` | brand-police |
| `src/lib/brand-service/` | The second seam the UI, Slack bot, MCP and onboarding call |
| `test/fixtures/brands/arbio/` | Fixture Brand home used by tests |
