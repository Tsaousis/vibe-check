# Security & Aikido Scan

This document tracks the security posture of Vibe Check prior to the Big Berlin Hack submission, including automated dependency auditing, static code review, and the **Aikido Security** repository scan checklist.

---

## Automated & static checks completed

| Check | Scope | Result | Notes |
| --- | --- | --- | --- |
| **Dependency audit (SCA)** | `npm audit --omit=dev` | **0 vulnerabilities** | Clean production dependency tree (`@clickhouse/client`, `@modelcontextprotocol/sdk`, `@slack/bolt`, `next`, `react`, `unpdf`, `zod`). |
| **SQL injection (ClickHouse)** | `src/brand-store/clickhouse-store.ts` | **Pass** | All queries use ClickHouse typed parameter binding (`{brand:String}`, `{path:String}`, `{prefix:String}`, `{version:UInt32}`, `{tool:String}`, `{limit:UInt32}`). Append-only writes (no `UPDATE`/`DELETE`). |
| **Path traversal** | `src/brand-store/paths.ts`, `src/brand-store/assets.ts`, `src/lib/snapshot.ts` | **Partial** | `normalizePath()` strips empty/`.` segments and throws on `..`. `assertBrandId()` enforces `/^[a-z0-9][a-z0-9-]{0,62}$/` on every brand-store call, and the Asset route only serves paths under `assets/`, so `.meta/` sidecars are not reachable over HTTP. Open on `main`: `DiskAssets` does not reject `.meta/` paths passed directly to the store, and `snapshotBrand()` (CLI only, `npm run import:brandbook`) does not validate `brand` before `rm -rf fixtures/brands/<brand>`. |
| **Asset XSS hardening** | `src/app/api/brands/[brand]/assets/[...path]/route.ts`, `tests/asset-route.test.ts` | **Hardened** | Every Asset response sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, so scripts in imported SVG logos never run. `Content-Type` is restricted to an allowlist of image, font, video and PDF types; anything else (e.g. a recorded `text/html` or `application/xhtml+xml`) is served as `application/octet-stream`. |
| **Secrets & credential hygiene** | `.gitignore`, `.env.example`, `src/` | **Pass** | `.env`, `.env.local`, and `.env.*.local` are gitignored. Static scan across `src/` found zero hardcoded API keys (`GEMINI_API_KEY`, `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`) or private keys. |
| **SSRF & media fetch guards** | `src/connectors/http.ts`, `brand-police` | **Open (not on `main` yet)** | `src/connectors/http.ts` on `main` (and `src/brand-service/onboard-fallback.ts` in PR #11) fetch URLs without a private-address guard. The `agents-foundation` branch (PR #2) has a fetcher that blocks private/loopback/IPv4-mapped IPv6 addresses across every redirect hop and respects `robots.txt`, and its `brand-police` restricts remote URLs to `https://` (100 MB / 20 s cap) with `BRAND_POLICE_FILE_ROOTS` for local files. This row is only a Pass once those guards cover every outbound fetch on `main`. |
| **Role-based authorization** | `src/lib/access-control.ts`, MCP and write API routes | **Enforced** | Owners and managers can write and approve; juniors and interns are read-only. Agent and service identities require explicit delegated scopes. Local demo roles are supported, while production SSO can pass signed claims through a trusted proxy. |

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
