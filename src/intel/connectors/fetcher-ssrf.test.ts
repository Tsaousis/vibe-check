import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeText, fixtureFetcher, httpFetcher, isPublicAddress } from "./fetcher";

describe("httpFetcher only reaches public addresses", () => {
  it("classifies private, loopback and link-local ranges as non-public", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe"])
      expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses to fetch a URL that points at a private host", async () => {
    const r = await httpFetcher()("http://169.254.169.254/latest/meta-data/");
    expect(r.status).toBe(0);
    expect(r.contentType).toMatch(/blocked/);
    const mapped = await httpFetcher()("http://[::ffff:127.0.0.1]/");
    expect(mapped.contentType).toMatch(/blocked/);
  });
});

describe("fixtureFetcher path containment", () => {
  it("replays valid gzipped fixture files and rejects traversal or invalid filenames", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fixture-fetcher-test-"));
    try {
      writeFileSync(join(dir, "valid123.gz"), gzipSync(Buffer.from("hello brand")));
      writeFileSync(
        join(dir, "index.json"),
        JSON.stringify([
          { url: "https://example.com/ok", finalUrl: "https://example.com/ok", status: 200, contentType: "text/plain", file: "valid123.gz" },
          { url: "https://example.com/traversal", finalUrl: "https://example.com/traversal", status: 200, contentType: "text/plain", file: "../outside.gz" },
          { url: "https://example.com/abs", finalUrl: "https://example.com/abs", status: 200, contentType: "text/plain", file: "/etc/passwd" },
          { url: "https://example.com/nested", finalUrl: "https://example.com/nested", status: 200, contentType: "text/plain", file: "sub/file.gz" },
        ]),
      );

      const fetchFixture = fixtureFetcher(dir);
      const ok = await fetchFixture("https://example.com/ok");
      expect(ok.status).toBe(200);
      expect(decodeText(ok.body)).toBe("hello brand");

      await expect(fetchFixture("https://example.com/traversal")).rejects.toThrow(/Invalid fixture file name/);
      await expect(fetchFixture("https://example.com/abs")).rejects.toThrow(/Invalid fixture file name/);
      await expect(fetchFixture("https://example.com/nested")).rejects.toThrow(/Invalid fixture file name/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
