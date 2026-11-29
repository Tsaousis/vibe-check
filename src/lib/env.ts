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

/** Google Drive Asset storage (OAuth refresh token for the folder owner); null when not configured. */
export function driveAssetsConfig(): { clientId: string; clientSecret: string; refreshToken: string; folderId: string } | null {
  const clientId = (process.env.GOOGLE_DRIVE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_DRIVE_CLIENT_SECRET || "").trim();
  const refreshToken = (process.env.GOOGLE_DRIVE_REFRESH_TOKEN || "").trim();
  const folder = (process.env.GOOGLE_DRIVE_FOLDER || "").trim();
  const folderId = folder.match(/folders\/([\w-]+)/)?.[1] ?? folder;
  if (!clientId || !clientSecret || !refreshToken || !folderId) return null;
  return { clientId, clientSecret, refreshToken, folderId };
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

/** Canva Connect API: a user access token override and the integration's OAuth client. */
export function canvaConfig() {
  return {
    token: process.env.CANVA_TOKEN || "",
    clientId: process.env.CANVA_CLIENT_ID || "",
    clientSecret: process.env.CANVA_CLIENT_SECRET || "",
    redirectUri: process.env.CANVA_REDIRECT_URI || "http://127.0.0.1:3001/oauth/redirect",
    tokenFile: process.env.CANVA_TOKEN_FILE || ".canva-token.json",
    scopes: (process.env.CANVA_SCOPES || "design:meta:read design:content:read asset:read brandtemplate:meta:read")
      .split(/[\s,]+/)
      .filter(Boolean),
  };
}

/** Notion personal access token or internal connection token, both Bearer (empty when not configured). */
export function notionToken(): string {
  return (process.env.NOTION_TOKEN || "").trim();
}

/** Bearer secret accepted by the remote Source-sync endpoint; local requests need no secret. */
export function sourceSyncSecret(): string {
  return (process.env.SOURCE_SYNC_SECRET || "").trim();
}

/** Local demo owner access is disabled in production unless explicitly enabled. */
export function localOwnerAccessEnabled(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.VIBE_LOCAL_OWNER === "1";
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

const channelList = (value: string) => value.split(",").map((c) => c.trim().replace(/^#/, "")).filter(Boolean);

/** Slack as a Brand Source: which channels to ingest ("*" = all the app can access), admin exclusions, sync interval. */
export function slackSourceConfig() {
  return {
    include: channelList(process.env.SLACK_SOURCE_CHANNELS || process.env.SLACK_WATCH_CHANNELS || "marketing"),
    exclude: channelList(process.env.SLACK_SOURCE_EXCLUDE || ""),
    /** Minutes between incremental syncs while the bot runs; 0 = off. */
    syncMinutes: Math.max(0, Number(process.env.SLACK_SOURCE_SYNC_MINUTES || 0) || 0),
    /** Send new Slack activity to the Curator so taste opens Proposals for Change review. */
    propose: /^(1|true|yes)$/i.test(process.env.SLACK_SOURCE_PROPOSE || ""),
  };
}
