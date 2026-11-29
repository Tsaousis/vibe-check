# End-to-end validation

How we checked that the whole loop works on real Brands: ingest → compile → Calibration → approval → Skills → MCP → live Source sync → Change Review → regenerated Skills.

## Running it

```sh
npm run db:up && npx tsx scripts/migrate.ts      # local ClickHouse; point CLICKHOUSE_DATABASE at a throwaway database
npx tsx scripts/e2e-brands.ts                    # 10 Brands, writes e2e-report/<brand>.json
E2E_BRAND=halden E2E_NOTION=<page ids> E2E_FIGMA=<file url> \
  npx tsx scripts/e2e-live-sync.ts baseline      # first sync = baseline, no Change Reviews
# edit the Notion page / Figma file / Canva design, then:
npx tsx scripts/e2e-live-sync.ts resync          # syncs, accepts Change Reviews, compares Skill Versions
```

Never run these against the shared ClickHouse Cloud database.

## Ten Brands (onboard from website → approve → Skills → MCP `brand_context`)

| Brand | Group | Files | Conflicts | Approval | Skills | Context Rules returned | Time |
|---|---|---|---|---|---|---|---|
| qontext | Berlin partner | 22 | 0 | v1 | 3 | 2 | 102 s |
| tavily | partner | 23 | 0 | v1 | 3 | 1 | 115 s |
| aikido | partner | 22 | 0 | v1 | 3 | 2 | 84 s |
| clickhouse | partner | 19 | 0 | v1 | 3 | 1 | 76 s |
| gradium | partner | 24 | 0 | v1 | 3 | 1 | 95 s |
| zalando | big Berlin | 10 | 0 | v1 | 3 | 0 | 49 s |
| n26 | big Berlin | 14 | 0 | v1 | 3 | 0 | 81 s |
| hellofresh | big Berlin | 23 | 0 | v1 | 3 | 1 | 96 s |
| oatly | big | 20 | 0 | v1 | 3 | 4 | 85 s |
| einhorn | small Berlin | 24 | 0 | v1 | 3 | 4 | 104 s |

Skills per Brand: `social/create-tiktok`, `social/create-linkedin-post`, `social/create-instagram-post`.

## Live sync (Halden: real Notion pages, real Figma file, real Canva account)

| Step | Notion | Figma | Canva |
|---|---|---|---|
| Baseline | 1 new | 3 new, 2 skipped | 6 new, 1 skipped |
| After edits | 1 changed → 1 Change Review | rate-limited (`429`, retryable) | 6 unchanged |
| Change Review accepted | Rules: lowercase captions, Ember retired for social, Fjord Blue `#0099FF` for TikTok | – | – |
| Skills after accept | all 3 Skills v1 → v2 | – | – |

Approved Brand Files only changed after the Change Review was accepted.

## Bugs found and fixed

- **Redirect loops (N26):** the website fetcher dropped cookies between redirects. It now keeps a per-host cookie jar (`src/intel/connectors/fetcher.ts`).
- **Skills not written after Figma / brand-book import:** generated `how_to_use` frontmatter contained unquoted `:` and broke YAML parsing. Values are now JSON-quoted (`src/brand-service/figma.ts`, `src/brand-service/import-brandbook.ts`), and `parseFile` falls back to flat `key: value` parsing for older Versions (`src/intel/markdown.ts`).

## Known limitations

- Figma variables need an Enterprise plan; Canva brand templates need Pro/Teams.
- Figma's REST API rate-limits repeated file reads; sync records it as retryable and retries on the next run.
- A sync that crashes after storing Source Versions but before opening the Change Review loses that review (the next run sees the records as unchanged).
- Conflicts are rare from websites alone (0 across the 10 Brands); they show up when Sources disagree, e.g. Halden's Figma Ember vs. its brand book.
