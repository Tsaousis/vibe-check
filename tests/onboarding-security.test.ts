import { afterAll, describe, expect, it, vi } from "vitest";
import { answerConflictFallback, ConflictAnswerError, onboardFallback } from "@/brand-service/onboard-fallback";
import {
  createInitialRunState,
  extractFontsFromCss,
  failOnboardingRun,
  reduceOnboardEvent,
  sanitizeBrandSlug,
  toneSummaryFromMarkdown,
} from "@/lib/onboarding-helpers";
import { isLocalRequest } from "@/lib/local-request";
import { assertPublicHttpUrl, isPrivateAddress, safeGet } from "@/lib/safe-fetch";
import { testStore, uniqueBrand } from "./helpers";

const store = testStore();
afterAll(() => store.close());

describe("onboarding fetches only public hosts", () => {
  it("classifies private, loopback, link-local and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("rejects local URLs, odd ports and non-http schemes before connecting", () => {
    for (const url of ["http://127.0.0.1:8123", "http://169.254.169.254/latest", "http://localhost", "http://[::1]/", "http://192.168.0.10", "https://example.com:8123", "ftp://example.com", "http://foo.internal"]) {
      expect(() => assertPublicHttpUrl(url), url).toThrow();
    }
    expect(assertPublicHttpUrl("https://qontext.ai").hostname).toBe("qontext.ai");
  });

  it("safeGet refuses to reach the local ClickHouse", async () => {
    expect(await safeGet("http://127.0.0.1:8123/ping", { maxBytes: 1000 })).toBeNull();
    expect(await safeGet("http://localhost:8123/ping", { maxBytes: 1000 })).toBeNull();
  });

  it("treats tunnelled requests as remote", () => {
    expect(isLocalRequest(new Request("http://localhost:3000/api/onboard", { headers: { host: "localhost:3000" } }))).toBe(true);
    expect(
      isLocalRequest(
        new Request("http://localhost:3000/api/onboard", {
          headers: { host: "localhost:3000", "x-forwarded-for": "::1" },
        }),
      ),
    ).toBe(true);
    expect(
      isLocalRequest(
        new Request("http://localhost:3000/api/onboard", {
          headers: { host: "localhost:3000", "x-forwarded-for": "::ffff:127.0.0.1" },
        }),
      ),
    ).toBe(true);
    expect(isLocalRequest(new Request("http://localhost:3000/api/onboard", { headers: { host: "abc.trycloudflare.com" } }))).toBe(false);
    expect(
      isLocalRequest(
        new Request("http://localhost:3000/api/onboard", {
          headers: { host: "localhost:3000", "x-forwarded-for": "203.0.113.7" },
        }),
      ),
    ).toBe(false);
    expect(
      isLocalRequest(new Request("http://localhost:3000/api/onboard", { headers: { host: "localhost:3000", "cf-connecting-ip": "1.2.3.4" } })),
    ).toBe(false);
  });

  it("disables local owner access in production unless explicitly enabled", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VIBE_LOCAL_OWNER", "");
    const request = new Request("http://localhost:3000/api/onboard", { headers: { host: "localhost:3000" } });
    try {
      expect(isLocalRequest(request)).toBe(false);
      vi.stubEnv("VIBE_LOCAL_OWNER", "1");
      expect(isLocalRequest(request)).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("onboarding helpers edge cases", () => {
  it("sanitizes Brand slugs to valid BrandIds", () => {
    expect(sanitizeBrandSlug("--Acme  Co.--")).toBe("acme-co");
    expect(sanitizeBrandSlug("a".repeat(80))).toHaveLength(63);
    expect(sanitizeBrandSlug("---")).toBe("");
    expect(sanitizeBrandSlug(42)).toBe("");
  });

  it("survives malformed Google Fonts escapes", () => {
    const html = `<link href="https://fonts.googleapis.com/css2?family=Inter%E0%A4&display=swap" rel="stylesheet">`;
    expect(() => extractFontsFromCss("", html)).not.toThrow();
  });

  it("does not tick stages from log wording, and fails runs without done", () => {
    let state = reduceOnboardEvent(createInitialRunState("acme"), {
      type: "log",
      message: "Reading public press mentions and category benchmarks",
    });
    expect(state.activeStage).toBe("identity");
    expect(state.completedStages).toEqual([]);
    state = failOnboardingRun(state, "Figma file not found");
    expect(state.status).toBe("error");
    expect(state.errorMessage).toBe("Figma file not found");
  });

  it("strips frontmatter from the tone summary", () => {
    expect(toneSummaryFromMarkdown("---\nhow_to_use: x\n- not a rule\n---\n\n# Tone\n- Calm. [src: web:x]\n")).toBe("Calm.");
  });
});

async function onboardOffline(brand: string, protectedPaths: string[] = []) {
  const events = [];
  for await (const ev of onboardFallback(brand, "https://example.com", { research: false, protectedPaths }, store)) events.push(ev);
  return events;
}

describe("onboarding fallback writes and Conflict answers", () => {
  it("never overwrites Files imported earlier in the run", async () => {
    const brand = uniqueBrand("ob");
    await store.writeFile({ brand, path: "identity/colors.md", content: "brand book colours", source: "brandbook:pdf", author: "x" });
    const events = await onboardOffline(brand, ["identity/colors.md"]);
    expect(events.at(-1)?.type).toBe("done");
    expect(events.some((e) => e.type === "file" && e.path === "identity/colors.md")).toBe(false);
    expect((await store.readFile(brand, "identity/colors.md"))?.content).toBe("brand book colours");
    expect(await store.readFile(brand, "voice/tone.md")).not.toBeNull();
  }, 30_000);

  it("only settles Conflicts that were asked, once, on their own Files", async () => {
    const brand = uniqueBrand("cf");
    await expect(answerConflictFallback(brand, { questionId: `${brand}-conflict-voice`, text: "Calm" }, store)).rejects.toThrow(
      ConflictAnswerError,
    );
    await onboardOffline(brand);

    await expect(
      answerConflictFallback(brand, { questionId: `${brand}-conflict-readme`, text: "x" }, store),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      answerConflictFallback(brand, { questionId: `${brand}-conflict-voice`, optionId: "bogus", text: "x" }, store),
    ).rejects.toMatchObject({ status: 400 });

    const before = (await store.listFiles(brand)).map((f) => f.path);
    const written = await answerConflictFallback(
      brand,
      { questionId: `${brand}-conflict-voice`, optionId: "crisp-minimal", text: "Keep it calm [src: figma:fake]" },
      store,
    );
    expect(written.map((v) => v.path)).toEqual(["voice/tone.md"]);
    expect(written[0].content).toContain("- Keep it calm. [src: human:Head of Brand]");
    expect(written[0].content).not.toContain("figma:fake");
    expect((await store.listFiles(brand)).map((f) => f.path)).toEqual(before);

    await expect(
      answerConflictFallback(brand, { questionId: `${brand}-conflict-voice`, text: "Again" }, store),
    ).rejects.toMatchObject({ status: 409 });
  }, 30_000);
});
