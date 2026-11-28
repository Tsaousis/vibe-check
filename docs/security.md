# Security & Aikido Scan

This document tracks the security posture of Vibe Check prior to the Big Berlin Hack submission, including automated dependency auditing, static code review, and the **Aikido Security** repository scan checklist.

---

## Automated & static checks completed

| Check | Scope | Result | Notes |
| --- | --- | --- | --- |
| **Dependency audit (SCA)** | `npm audit --omit=dev` | **0 vulnerabilities** | Clean production dependency tree (`@clickhouse/client`, `@modelcontextprotocol/sdk`, `@slack/bolt`, `next`, `react`, `unpdf`, `zod`). |
| **SQL injection (ClickHouse)** | `src/brand-store/clickhouse-store.ts` | **Pass** | All queries use ClickHouse typed parameter binding (`{brand:String}`, `{path:String}`, `{prefix:String}`, `{version:UInt32}`, `{tool:String}`, `{limit:UInt32}`). Append-only writes (no `UPDATE`/`DELETE`). |
| **Path traversal** | `src/brand-store/paths.ts`, `src/brand-store/assets.ts` | **Pass** | `normalizePath()` strips empty/`.` segments and throws on `..`. `assertBrandId()` enforces `/^[a-z0-9][a-z0-9-]{0,62}$/`. |
| **SVG Asset XSS hardening** | `src/app/api/brands/[brand]/assets/[...path]/route.ts` | **Hardened** | Asset responses set `X-Content-Type-Options: nosniff`; `image/svg+xml` responses also enforce `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` to prevent script execution in imported SVG logos. |
| **Secrets & credential hygiene** | `.gitignore`, `.env.example`, `src/` | **Pass** | `.env`, `.env.local`, and `.env.*.local` are gitignored. Static scan across `src/` found zero hardcoded API keys (`GEMINI_API_KEY`, `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`) or private keys. |
| **SSRF & media fetch guards** | `src/connectors/`, `brand-police` | **Documented** | On the `agents-foundation` branch, outbound connector fetches block private/loopback/IPv4-mapped IPv6 addresses across every redirect hop and respect `robots.txt`. `brand-police` restricts remote URLs to `https://` (100 MB / 20 s cap) and supports `BRAND_POLICE_FILE_ROOTS` for local file sandboxing. |
| **Hackathon auth scope** | `src/app/api/mcp/[brand]/route.ts` | **Accepted (by design)** | Per [`docs/spec.md`](spec.md) ("Out of Scope"), MCP endpoints are intentionally unauthenticated for the local-first hackathon demo (consent screen hands out the per-Brand URL). OAuth/API-key auth is the first post-hackathon step for hosted deployment. |

---

## Aikido Security repository scan checklist

Before submitting at **Sun 29 Nov 14:00**:

1. Connect the public GitHub repository (`github.com/Costopoulos/vibe-check`) in the **Aikido Security** dashboard (or run Aikido Local Scanner / CI action on the final `main` branch after all feature PRs merge).
2. Review all **SAST**, **SCA**, **Secrets**, and **IaC** (`docker-compose.yml`) findings.
3. Confirm **0 unresolved Critical or High findings** (fix any surfaced issues directly or document explicit hackathon-scope waivers above).
4. Record final scan status below before submission:
   - Scan date/commit: *(update after final merge to `main`)*
   - Critical findings: `0` (pending final Aikido cloud run on `main`)
   - High findings: `0` (pending final Aikido cloud run on `main`)
