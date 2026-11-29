import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Recorded fixtures: each call is keyed by a hash of its request and stored as
 * fixtures/recordings/<service>/<hash>.json. In replay mode a missing fixture is an error,
 * so tests stay deterministic and offline. Set VIBE_RECORD_FIXTURES=1 to call the real
 * service and save its response.
 */
export const RECORDINGS_DIR = path.resolve(process.cwd(), "fixtures/recordings");

export function fixtureKey(request: unknown): string {
  // CRLF and LF checkouts must hash to the same fixture.
  const json = JSON.stringify(request).replace(/\\r\\n/g, "\\n");
  return createHash("sha256").update(json).digest("hex").slice(0, 16);
}

export async function withRecording<T>(service: string, request: unknown, live: () => Promise<T>): Promise<T> {
  const file = path.join(RECORDINGS_DIR, service, `${fixtureKey(request)}.json`);
  if (existsSync(file)) return (JSON.parse(readFileSync(file, "utf8")) as { response: T }).response;
  if (process.env.VIBE_RECORD_FIXTURES !== "1") {
    throw new Error(`No recorded ${service} fixture for request (${file}). Run with VIBE_RECORD_FIXTURES=1 and real keys to record it.`);
  }
  const response = await live();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ request, response }, null, 2));
  return response;
}
