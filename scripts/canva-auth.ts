/**
 * Canva OAuth (authorization code + PKCE): opens a local callback server, prints the authorize URL,
 * exchanges the code and stores the access + refresh token in CANVA_TOKEN_FILE (default .canva-token.json, mode 600).
 *   npm run canva:auth
 * Needs a public ("Anyone on Canva") app: CANVA_CLIENT_ID + CANVA_CLIENT_SECRET from Outside Canva > Configuration > Credentials,
 * the CANVA_SCOPES selected under Scopes, and the redirect URL (default http://127.0.0.1:3001/oauth/redirect)
 * registered under Outside Canva > Redirect URLs.
 */
import "../src/lib/load-env";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { canvaAuthorizeUrl, exchangeCanvaCode, pkcePair, writeCanvaToken } from "../src/connectors/canva-auth";
import { canvaConfig } from "../src/lib/env";

const cfg = canvaConfig();
if (!cfg.clientId || !cfg.clientSecret) {
  console.error(
    "Set CANVA_CLIENT_ID and CANVA_CLIENT_SECRET in .env (https://www.canva.com/developers/apps > your app > Outside Canva > Configuration > Credentials).",
  );
  process.exit(1);
}
const redirect = new URL(cfg.redirectUri);
const { verifier, challenge } = pkcePair();
const state = randomBytes(32).toString("base64url");
const authorizeUrl = canvaAuthorizeUrl({ clientId: cfg.clientId, redirectUri: cfg.redirectUri, challenge, state, scopes: cfg.scopes });

const page = (title: string, text: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;padding:3rem"><h1>${title}</h1><p>${text}</p></body>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirect.origin);
  if (url.pathname !== redirect.pathname) {
    res.writeHead(404).end();
    return;
  }
  const finish = (status: number, title: string, text: string, code: number) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" }).end(page(title, text));
    server.close();
    process.exitCode = code;
  };
  const error = url.searchParams.get("error");
  if (error) {
    console.error(`Canva returned ${error}. Check that every scope in CANVA_SCOPES is selected under Outside Canva > Configuration > Scopes.`);
    return finish(400, "Canva authorization failed", `${error}: ${url.searchParams.get("error_description") ?? ""}`, 1);
  }
  if (url.searchParams.get("state") !== state) return finish(400, "Canva authorization failed", "state mismatch", 1);
  const code = url.searchParams.get("code");
  if (!code) return finish(400, "Canva authorization failed", "no code in the redirect", 1);
  try {
    const token = await exchangeCanvaCode({ code, verifier, redirectUri: cfg.redirectUri, clientId: cfg.clientId, clientSecret: cfg.clientSecret });
    await writeCanvaToken(token, cfg.tokenFile);
    console.log(`Saved the Canva token to ${cfg.tokenFile} (mode 600). Scopes: ${token.scope ?? cfg.scopes.join(" ")}`);
    finish(200, "Canva connected", "You can close this tab and run <code>npm run canva -- &lt;brand&gt;</code>.", 0);
  } catch (e) {
    console.error((e as Error).message);
    finish(500, "Canva token exchange failed", "See the terminal.", 1);
  }
});

server.listen(Number(redirect.port || 80), redirect.hostname, () => {
  console.log(`Listening on ${redirect.origin}${redirect.pathname}`);
  console.log(`Scopes: ${cfg.scopes.join(" ")}`);
  console.log(`Open this URL, sign in to Canva and allow access:\n\n${authorizeUrl}\n`);
});
