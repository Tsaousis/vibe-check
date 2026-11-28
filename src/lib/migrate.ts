import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createClickHouse } from "./clickhouse";
import { clickhouseConfig, type ClickHouseConfig } from "./env";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "db/migrations");

/** Creates the database if needed and applies every db/migrations/*.sql not applied yet. */
export async function migrate(cfg: ClickHouseConfig = clickhouseConfig()): Promise<string[]> {
  const root = createClickHouse({ ...cfg, database: "default" });
  try {
    await root.command({ query: `CREATE DATABASE IF NOT EXISTS ${quoteIdent(cfg.database)}` });
  } finally {
    await root.close();
  }

  const ch = createClickHouse(cfg);
  try {
    await ch.command({
      query: `CREATE TABLE IF NOT EXISTS schema_migrations (name String, applied_at DateTime64(3, 'UTC') DEFAULT now64(3)) ENGINE = MergeTree ORDER BY name`,
    });
    const done = new Set(
      (await (await ch.query({ query: "SELECT name FROM schema_migrations", format: "JSONEachRow" })).json<{ name: string }>()).map(
        (r) => r.name,
      ),
    );
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
      for (const stmt of splitStatements(sql)) await ch.command({ query: stmt });
      await ch.insert({ table: "schema_migrations", values: [{ name: file }], format: "JSONEachRow" });
      applied.push(file);
    }
    return applied;
  } finally {
    await ch.close();
  }
}

export async function dropDatabase(cfg: ClickHouseConfig): Promise<void> {
  const root = createClickHouse({ ...cfg, database: "default" });
  try {
    await root.command({ query: `DROP DATABASE IF EXISTS ${quoteIdent(cfg.database)}` });
  } finally {
    await root.close();
  }
}

function splitStatements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Invalid database name: ${name}`);
  return name;
}
