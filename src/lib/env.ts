/** Central place for environment configuration. Never read process.env elsewhere for these. */
export interface ClickHouseConfig {
  url: string;
  username: string;
  password: string;
  database: string;
}

export function clickhouseConfig(overrides: Partial<ClickHouseConfig> = {}): ClickHouseConfig {
  return {
    url: process.env.CLICKHOUSE_URL || "http://localhost:8123",
    username: process.env.CLICKHOUSE_USER || "default",
    password: process.env.CLICKHOUSE_PASSWORD ?? "",
    database: process.env.CLICKHOUSE_DATABASE || "vibe_check",
    ...overrides,
  };
}

export function assetsDir(): string {
  return process.env.ASSETS_DIR || "./data/assets";
}

export function appBaseUrl(): string {
  return (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Replay recorded Gemini/Tavily fixtures; VIBE_RECORD_FIXTURES=1 also enables recording missing ones. */
export function useRecordedFixtures(): boolean {
  return process.env.VIBE_RECORDED_FIXTURES === "1" || process.env.VIBE_RECORD_FIXTURES === "1";
}

/** Figma personal access token for the Figma connector (empty when not configured). */
export function figmaToken(): string {
  return process.env.FIGMA_TOKEN || "";
}

/** Canva Connect API: a user access token (overrides the stored OAuth token) and the integration's OAuth client. */
export function canvaConfig() {
  return {
    token: process.env.CANVA_TOKEN || "",
    clientId: process.env.CANVA_CLIENT_ID || "",
    clientSecret: process.env.CANVA_CLIENT_SECRET || "",
    redirectUri: process.env.CANVA_REDIRECT_URI || "http://127.0.0.1:3001/oauth/redirect",
    /** Where `npm run canva:auth` stores the access + refresh token (gitignored, mode 600). */
    tokenFile: process.env.CANVA_TOKEN_FILE || ".canva-token.json",
    /** OAuth scopes requested by `npm run canva:auth` (space separated); each must be enabled on the integration. */
    scopes: (process.env.CANVA_SCOPES || "design:meta:read design:content:read asset:read brandtemplate:meta:read").split(/[\s,]+/).filter(Boolean),
  };
}

/** Notion personal access token or internal connection token, both Bearer (empty when not configured). */
export function notionToken(): string {
  return (process.env.NOTION_TOKEN || "").trim();
}

export function slackConfig() {
  return {
    botToken: process.env.SLACK_BOT_TOKEN ?? "",
    appToken: process.env.SLACK_APP_TOKEN ?? "",
    /** Brand this workspace's Curator writes to. */
    brand: process.env.SLACK_BRAND || "arbio",
    /** Channels read without a mention ("*" = every channel the bot is in). */
    watchChannels: (process.env.SLACK_WATCH_CHANNELS || "marketing").split(",").map((c) => c.trim().replace(/^#/, "")).filter(Boolean),
  };
}
