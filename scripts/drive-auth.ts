/**
 * Google Drive OAuth for Asset storage: opens a local callback server, prints the consent URL,
 * exchanges the code and writes GOOGLE_DRIVE_REFRESH_TOKEN into .env.local.
 *   npm run drive:auth
 * Needs GOOGLE_DRIVE_CLIENT_ID + GOOGLE_DRIVE_CLIENT_SECRET from a "Desktop app" OAuth client
 * (console.cloud.google.com > APIs & Services > Credentials) with the Google Drive API enabled.
 */
import "../src/lib/load-env";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const clientId = (process.env.GOOGLE_DRIVE_CLIENT_ID || "").trim();
const clientSecret = (process.env.GOOGLE_DRIVE_CLIENT_SECRET || "").trim();
if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in .env.local first.");
  process.exit(1);
}
const port = Number(process.env.GOOGLE_DRIVE_AUTH_PORT || 3004);
const redirectUri = `http://127.0.0.1:${port}/oauth/google`;
const state = randomBytes(24).toString("base64url");
const consentUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive",
    access_type: "offline",
    prompt: "consent",
    state,
  });

function saveRefreshToken(token: string) {
  const file = ".env.local";
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => !l.startsWith("GOOGLE_DRIVE_REFRESH_TOKEN=")) : [];
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  lines.push(`GOOGLE_DRIVE_REFRESH_TOKEN=${token}`, "");
  writeFileSync(file, lines.join("\n"), { mode: 0o600 });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  if (url.pathname !== "/oauth/google") return void res.writeHead(404).end();
  const done = (text: string, code: number) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<body style="font-family:system-ui;padding:3rem"><h1>${text}</h1>`);
    server.close();
    process.exitCode = code;
  };
  if (url.searchParams.get("state") !== state || !url.searchParams.get("code")) return done(`Google consent failed: ${url.searchParams.get("error") ?? "bad state"}`, 1);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: url.searchParams.get("code")!, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const body = (await tokenRes.json()) as { refresh_token?: string; error?: string };
  if (!body.refresh_token) return done(`No refresh token: ${body.error ?? tokenRes.status}`, 1);
  saveRefreshToken(body.refresh_token);
  console.log("Saved GOOGLE_DRIVE_REFRESH_TOKEN to .env.local");
  done("Drive connected. You can close this tab.", 0);
});
server.listen(port, "127.0.0.1", () => console.log(`Open this URL and click Allow:\n${consentUrl}`));
