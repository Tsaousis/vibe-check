import "../src/lib/load-env";
import type { TestProject } from "vitest/node";
import { clickhouseConfig } from "../src/lib/env";
import { dropDatabase, migrate } from "../src/lib/migrate";

declare module "vitest" {
  export interface ProvidedContext {
    clickhouseDatabase: string;
  }
}

/** Creates a throwaway ClickHouse database for the run and drops it afterwards. */
export default async function setup(project: TestProject) {
  const cfg = clickhouseConfig({ database: `vibe_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}` });
  await migrate(cfg);
  project.provide("clickhouseDatabase", cfg.database);
  return async () => {
    if (process.env.VIBE_KEEP_TEST_DB !== "1") await dropDatabase(cfg);
  };
}
