import { describe, expect, it } from "vitest";
import { httpFetcher, isPublicAddress } from "./fetcher";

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
