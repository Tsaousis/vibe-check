import { createClient, type ClickHouseClient } from "@clickhouse/client";
import { clickhouseConfig, type ClickHouseConfig } from "./env";

/** Internal: only brand-store and db scripts may import this. */
export function createClickHouse(cfg: ClickHouseConfig = clickhouseConfig()): ClickHouseClient {
  return createClient({
    url: cfg.url,
    username: cfg.username,
    password: cfg.password,
    database: cfg.database,
    clickhouse_settings: { date_time_input_format: "best_effort" },
  });
}
