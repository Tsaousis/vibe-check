import { createHash, randomBytes } from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { canvaConfig } from "@/lib/env";

/**
 * Canva Connect OAuth (authorization code + PKCE, https://www.canva.dev/docs/connect/authentication/).
 * `npm run canva:auth` stores the access + refresh token in CANVA_TOKEN_FILE (mode 600);
 * the connector reads it and refreshes the access token (valid ~4 h) when it expires.
 */

export const CANVA_AUTHORIZE_URL = "https://www.canva.com/api/oauth/authorize";
export const CANVA_TOKEN_URL = "https://api.canva.com/rest/v1/oauth/token";
/** Listing folder items (`--folder`) additionally needs folder:read: select it on the app and add it to CANVA_SCOPES. */
export const CANVA_FOLDER_SCOPE = "folder:read";

export type CanvaFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

export interface CanvaStoredToken {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  scope?: string;
  /** Epoch milliseconds when the access token expires. */
  expires_at?: number;
}

/** Hands out a valid access token; refresh() forces a new one (after a 401). */
export interface CanvaTokenSource {
  get(): Promise<string>;
  refresh?(): Promise<string>;
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(96).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function canvaAuthorizeUrl(p: { clientId: string; redirectUri: string; challenge: string; state: string; scopes?: string[] }): string {
  const q = new URLSearchParams({
    code_challenge: p.challenge,
    code_challenge_method: "s256",
    scope: (p.scopes ?? canvaConfig().scopes).join(" "),
    response_type: "code",
    client_id: p.clientId,
    state: p.state,
    redirect_uri: p.redirectUri,
  });
  return `${CANVA_AUTHORIZE_URL}?${q.toString().replace(/\+/g, "%20")}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
}

async function tokenRequest(fetchImpl: CanvaFetch, clientId: string, clientSecret: string, body: Record<string, string>): Promise<CanvaStoredToken> {
  if (!clientId || !clientSecret) throw new Error("CANVA_CLIENT_ID and CANVA_CLIENT_SECRET are required to get or refresh a Canva token");
  const res = await fetchImpl(CANVA_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body).toString(),
  });
  if (!res.ok) throw new Error(`Canva token request (${body.grant_type}) failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
  const t = (await res.json()) as TokenResponse;
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    token_type: t.token_type,
    scope: t.scope,
    expires_at: t.expires_in ? Date.now() + t.expires_in * 1000 : undefined,
  };
}

export function exchangeCanvaCode(
  p: { code: string; verifier: string; redirectUri: string; clientId: string; clientSecret: string },
  fetchImpl: CanvaFetch = (u, i) => fetch(u, i),
): Promise<CanvaStoredToken> {
  return tokenRequest(fetchImpl, p.clientId, p.clientSecret, {
    grant_type: "authorization_code",
    code_verifier: p.verifier,
    code: p.code,
    redirect_uri: p.redirectUri,
  });
}

export function refreshCanvaToken(
  p: { refreshToken: string; clientId: string; clientSecret: string },
  fetchImpl: CanvaFetch = (u, i) => fetch(u, i),
): Promise<CanvaStoredToken> {
  return tokenRequest(fetchImpl, p.clientId, p.clientSecret, { grant_type: "refresh_token", refresh_token: p.refreshToken });
}

export async function readCanvaToken(file = canvaConfig().tokenFile): Promise<CanvaStoredToken | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as CanvaStoredToken;
  } catch {
    return null;
  }
}

export async function writeCanvaToken(token: CanvaStoredToken, file = canvaConfig().tokenFile): Promise<void> {
  await writeFile(file, JSON.stringify(token, null, 2), { mode: 0o600 });
  await chmod(file, 0o600);
}

/** Refresh this long before the stored expiry so a long import never runs on a dead token. */
const EXPIRY_MARGIN_MS = 60_000;

export interface CanvaTokenSourceOptions {
  /** Explicit access token (or CANVA_TOKEN): used as-is, never refreshed. */
  token?: string;
  file?: string;
  clientId?: string;
  clientSecret?: string;
  fetch?: CanvaFetch;
  now?: () => number;
}

/** CANVA_TOKEN if set, else the token file written by `npm run canva:auth`, refreshed (and re-saved) when expired. */
export async function canvaTokenSource(opts: CanvaTokenSourceOptions = {}): Promise<CanvaTokenSource> {
  const cfg = canvaConfig();
  const fixed = opts.token ?? cfg.token;
  if (fixed) return { get: async () => fixed };

  const file = opts.file ?? cfg.tokenFile;
  let stored = await readCanvaToken(file);
  if (!stored?.access_token) {
    throw new Error(`CANVA_TOKEN is not set and ${file} has no token: run \`npm run canva:auth\` (see README, Canva connector)`);
  }
  const now = opts.now ?? Date.now;
  const clientId = opts.clientId ?? cfg.clientId;
  const clientSecret = opts.clientSecret ?? cfg.clientSecret;

  const refresh = async (): Promise<string> => {
    if (!stored?.refresh_token) throw new Error(`Canva access token expired and ${file} has no refresh token: run \`npm run canva:auth\``);
    const next = await refreshCanvaToken({ refreshToken: stored.refresh_token, clientId, clientSecret }, opts.fetch);
    // Refresh tokens are single-use: persist the new pair before using it.
    stored = { ...next, refresh_token: next.refresh_token ?? stored.refresh_token };
    await writeCanvaToken(stored, file);
    return stored.access_token;
  };

  return {
    async get() {
      if (stored!.expires_at && stored!.expires_at - EXPIRY_MARGIN_MS <= now()) return refresh();
      return stored!.access_token;
    },
    refresh: stored.refresh_token ? refresh : undefined,
  };
}
