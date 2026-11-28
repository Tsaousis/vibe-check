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

export function useRecordedFixtures(): boolean {
  return process.env.VIBE_RECORDED_FIXTURES === "1";
}

/** Figma personal access token for the Figma connector (empty when not configured). */
export function figmaToken(): string {
  return process.env.FIGMA_TOKEN || "";
}
