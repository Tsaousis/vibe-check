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
4. Record the final scan:
   - Scan date/commit: *(fill in after the final merge to `main`)*
   - Critical findings: *(from the Aikido dashboard)*
   - High findings: *(from the Aikido dashboard)*
