# Security & Aikido Scan

This document tracks the security posture of Vibe Check prior to the Big Berlin Hack submission, including automated dependency auditing, static code review, and the **Aikido Security** repository scan checklist.

---

## Automated & static checks completed

| Check | Scope | Result | Notes |
| --- | --- | --- | --- |
| **Dependency audit (SCA)** | `npm audit --omit=dev` | **0 vulnerabilities** | Clean production dependency tree (`@clickhouse/client`, `@modelcontextprotocol/sdk`, `@slack/bolt`, `next`, `react`, `unpdf`, `zod`). |
| **SQL injection (ClickHouse)** | `src/brand-store/clickhouse-store.ts` | **Pass** | All queries use ClickHouse typed parameter binding (`{brand:String}`, `{path:String}`, `{prefix:String}`, `{version:UInt32}`, `{tool:String}`, `{limit:UInt32}`). Append-only writes (no `UPDATE`/`DELETE`). |
| **Path traversal** | `src/brand-store/paths.ts`, `src/brand-store/assets.ts`, `src/lib/snapshot.ts` | **Pass** | `normalizePath()` strips empty/`.` segments and throws on `..`. `assertBrandId()` enforces `/^[a-z0-9][a-z0-9-]{0,62}$/` on every brand-store call. `DiskAssets` rejects `.meta/` paths, so sidecar metadata is never readable or writable as an Asset, and `snapshotBrand()` validates the Brand id before deleting its fixture folder. |
| **Asset XSS hardening** | `src/app/api/brands/[brand]/assets/[...path]/route.ts`, `tests/asset-route.test.ts` | **Hardened** | Every Asset response sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, so scripts in imported SVG logos never run. `Content-Type` is restricted to an allowlist of image, font, video and PDF types; anything else (e.g. a recorded `text/html` or `application/xhtml+xml`) is served as `application/octet-stream`. |
| **Secrets & credential hygiene** | `.gitignore`, `.env.example`, `src/` | **Pass** | `.env`, `.env.local`, and `.env.*.local` are gitignored. Static scan across `src/` found zero hardcoded API keys (`GEMINI_API_KEY`, `TAVILY_API_KEY`, `SLACK_*`, `FIGMA_TOKEN`) or private keys. |
| **SSRF & media fetch guards** | `src/connectors/http.ts`, `src/lib/safe-fetch.ts`, `src/intel/connectors/fetcher.ts`, `src/intel/brand-police/media.ts` | **Pass** | Connector and onboarding fetches accept only public http(s) hosts: DNS answers resolving to loopback, private or link-local addresses are blocked, and `src/connectors/http.ts` re-checks every redirect hop. `brand-police` only fetches `https://` media (100 MB / 20 s cap) and reads local files only under `data/assets` or `BRAND_POLICE_FILE_ROOTS`. Figma, Notion and Canva onboarding run only from the local app. |
| **Role-based authorization** | `src/lib/access-control.ts`, MCP tools and write API routes | **Enforced** | Owners and managers can write and approve; juniors and interns are read-only. Agent and service identities get only explicitly delegated scopes, and invalid scope claims fail closed. Local demo roles (`x-vibe-demo-role`) work only on loopback requests and are off in production unless `VIBE_LOCAL_OWNER=1`; production SSO passes claims through a proxy authenticated with `VIBE_AUTH_PROXY_SECRET`. See [Access Control](technical-reference.md#3-access-control). |

---

## Aikido Security

Aikido covers the repository (code scanning) and the running app (Zen runtime firewall).

### Repository scan (SAST, dependencies, secrets, IaC)

1. Sign in at [app.aikido.dev](https://app.aikido.dev) with GitHub and install the Aikido GitHub app on `Tsaousis/vibe-check` (read-only).
2. Aikido scans `main` and every PR: SAST, open-source dependencies (SCA), leaked secrets, licenses and IaC (`docker-compose.yml`).
3. Turn on Aikido's PR checks for the repository so new Critical or High findings show up on each PR.

### Zen runtime firewall

`@aikidosec/firewall` (Zen) runs inside the Node process and detects SQL injection, SSRF, path traversal, shell injection and prototype pollution in outgoing `fetch` calls, the ClickHouse client, `fs` and `child_process`.

```sh
npm run build && npm run start:zen    # next start with Zen preloaded via NODE_OPTIONS -r
```

- Zen turns on only when `AIKIDO_TOKEN` or `AIKIDO_BLOCK=true` is set (in the shell or `.env.local`; `start:zen` reads the `AIKIDO_*` lines itself because Zen loads before Next.js reads `.env.local`).
- `AIKIDO_TOKEN` (from **Zen > Add app** in Aikido) reports attacks, outbound domains and routes to the dashboard. With a token and no `AIKIDO_BLOCK`, Zen only reports.
- `AIKIDO_BLOCK=true` blocks attacks, with or without a token.
- `AIKIDO_DEBUG=true` prints whether Zen started and which packages it protects.
- Zen only protects packages Next.js does not bundle: `@clickhouse/client` (in `serverExternalPackages`) and Node built-ins (`fs`, `http`, `child_process`...). It cannot be loaded from `instrumentation.ts`.
- `next dev` is not supported: Next.js 16 rewrites `NODE_OPTIONS` for its dev worker (`-r` becomes `--r=`), so Node refuses to start it.

### Malware check on installs

Install [safe-chain](https://github.com/AikidoSec/safe-chain) once per machine to block known-malicious npm packages before `npm install` downloads them:

```sh
npm install -g @aikidosec/safe-chain && safe-chain setup
```

### Submission checklist (Sun 29 Nov 14:00)

1. Repository connected in Aikido and the latest `main` scanned.
2. All SAST, SCA, Secrets and IaC findings reviewed.
3. 0 unresolved Critical or High findings (fix them, or record a hackathon-scope waiver in the table above).
4. Record the final scan (below).

### Aikido scan results (29 Nov 2026)

Every finding from the Aikido repository scan of `Tsaousis/vibe-check` was fixed on `main` (through `a0f49ec`):

| Severity | Finding | Fix |
| --- | --- | --- |
| Critical | Heap buffer overflow in `pillow` (`scripts/mock/requirements.txt`) | Upgraded to 13.0.0 ([#38](https://github.com/Tsaousis/vibe-check/pull/38)) |
| High | `sharp` bundles vulnerable `libvips` / `librsvg` | Upgraded to 0.35.6, deduplicated with Next.js ([#39](https://github.com/Tsaousis/vibe-check/pull/39)) |
| High | Potential file inclusion in `fetcher.ts` and `seed.ts` | Fixture filename allowlist, `realpath` containment, Brand id validation, symlinks skipped ([#40](https://github.com/Tsaousis/vibe-check/pull/40)) |
| Medium | XXE in `fonttools` (`scripts/mock/requirements.txt`) | Upgraded to 4.69.1 ([#41](https://github.com/Tsaousis/vibe-check/pull/41)) |
| Low | SSRF in the Figma connector and logo import | Figma host allowlist, no redirects, 10 MB logo cap ([#42](https://github.com/Tsaousis/vibe-check/pull/42)) |

- Open Critical findings: **0**. Open High findings: **0**.
- `npm audit`: 0 vulnerabilities.
