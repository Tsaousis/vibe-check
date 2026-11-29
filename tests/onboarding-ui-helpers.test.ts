import { describe, expect, it } from "vitest";
import {
  approvalBlockers,
  brandDisplayName,
  brandSlugFromFilename,
  brandSlugFromUrl,
  buildReadSummary,
  createInitialRunState,
  describeApprovalResponse,
  extractColorsFromMarkdown,
  extractFontsFromCss,
  extractFontsFromMarkdown,
  extractHexColorsFromCss,
  extractOneLinerFromMarkdown,
  normalizeWebsiteUrl,
  reduceOnboardEvent,
  resolveConflictInState,
  summarizeFiles,
  type SourceSelectionConfig,
} from "@/lib/onboarding-helpers";

describe("onboarding URL & Brand slug helpers", () => {
  it("normalises bare domains and full https URLs", () => {
    expect(normalizeWebsiteUrl("qontext.ai")).toBe("https://qontext.ai");
    expect(normalizeWebsiteUrl("  https://qontext.ai/  ")).toBe("https://qontext.ai");
    expect(normalizeWebsiteUrl("http://brand.telli.com/colors")).toBe("http://brand.telli.com/colors");
    expect(() => normalizeWebsiteUrl("")).toThrow();
    expect(() => normalizeWebsiteUrl("not-a-domain")).toThrow();
  });

  it("extracts valid BrandId slugs from URLs and brand-book filenames", () => {
    expect(brandSlugFromUrl("qontext.ai")).toBe("qontext");
    expect(brandSlugFromUrl("https://brand.telli.com")).toBe("telli");
    expect(brandSlugFromUrl("https://www.arbio.com/en")).toBe("arbio");
    expect(brandSlugFromUrl("https://acme-studio.co.uk")).toBe("acme-studio");
    expect(brandSlugFromFilename("Telli Brand Book 2026.pdf")).toBe("telli-2026");
    expect(brandDisplayName("acme-studio")).toBe("Acme Studio");
  });
});

describe("CSS & Markdown token extraction", () => {
  it("extracts and ranks hex colours from CSS custom properties and rules", () => {
    const css = `
      :root {
        --brand-cobalt: #2563eb;
        --surface-ink: #0b0d12;
        --bg-canvas: #fff;
      }
      .btn { background: #2563eb; color: #fff; border-color: #2563eb; }
      .card { background: #f4f5f7; color: #0b0d12; }
    `;
    const swatches = extractHexColorsFromCss(css, 5);
    const hexes = swatches.map((s) => s.hex);
    expect(hexes).toContain("#2563EB");
    expect(hexes).toContain("#0B0D12");
    expect(hexes).toContain("#FFFFFF");
    expect(swatches.find((s) => s.hex === "#2563EB")?.name).toBe("Cobalt");
  });

  it("extracts web fonts from Google Fonts links, @font-face and font-family", () => {
    const html = `<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=JetBrains+Mono&display=swap" rel="stylesheet">`;
    const css = `
      @font-face { font-family: "Haas Grot Disp"; src: url(/haas.woff2); }
      body { font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; }
    `;
    const fonts = extractFontsFromCss(css, html, 4);
    expect(fonts.map((f) => f.name)).toEqual(["Space Grotesk", "JetBrains Mono", "Haas Grot Disp", "Inter"]);
    expect(fonts.find((f) => f.name === "JetBrains Mono")?.role).toBe("Mono & labels");
  });

  it("extracts colour swatches, typefaces and tagline from Brand home Markdown Files", () => {
    const colorsMd = [
      "| Name | Hex | Use |",
      "| --- | --- | --- |",
      "| Arbio Lime | #DDF299 | Brand accent [src: css:main.css] |",
      "| Night | #121212 | Dark canvas [src: css:main.css] |",
    ].join("\n");
    const swatches = extractColorsFromMarkdown(colorsMd);
    expect(swatches).toEqual([
      { hex: "#DDF299", name: "Arbio Lime", role: "Brand accent" },
      { hex: "#121212", name: "Night", role: "Dark canvas" },
    ]);

    const typoMd = [
      "# Typography",
      "- Headlines: **Haas Grotesk Display**, tight and large. [src: css:main.css]",
      "- Body: **Inter**. [src: css:main.css]",
    ].join("\n");
    const fonts = extractFontsFromMarkdown(typoMd);
    expect(fonts.map((f) => f.name)).toEqual(["Haas Grotesk Display", "Inter"]);

    const plainTypoMd = [
      "# Typography",
      "- Primary body copy and functional interface typeface is Inter [src: css:deel.com]",
      "- Primary headline and display typeface is BagossCondensedFont [src: css:deel.com]",
      "- Secondary headline and variable display typeface is BagossStandardVF [src: css:deel.com]",
      "- System sans-serif fallback font uses Helvetica Neue [src: css:deel.com]",
      "- Headlines use sentence case rather than title case [src: web:deel.com]",
    ].join("\n");
    expect(extractFontsFromMarkdown(plainTypoMd).map((font) => font.name)).toEqual([
      "Inter",
      "BagossCondensedFont",
      "BagossStandardVF",
      "Helvetica Neue",
    ]);

    const readmeMd = `---\nhow_to_use: Start here\n---\n\n# Qontext\n\n## The Brand in one line\n\nShared context for every AI agent. [src: web:https://qontext.ai]\n`;
    expect(extractOneLinerFromMarkdown(readmeMd)).toBe("Shared context for every AI agent.");
  });
});

describe("OnboardEvent state reduction", () => {
  it("fills the colour palette from the website connector's 'Found swatch' log lines", () => {
    let state = createInitialRunState("qontext");
    for (const hex of ["#0099ff", "#1F232B", "#fff", "#0099FF"]) {
      state = reduceOnboardEvent(state, { type: "log", message: `Found swatch: ${hex}`, source: "[src: css:qontext.ai]" });
    }
    expect(state.swatches.map((s) => s.hex)).toEqual(["#0099FF", "#1F232B", "#FFFFFF"]);
    expect(state.swatches.every((s) => s.name.length > 0)).toBe(true);
    expect(state.logs).toHaveLength(4);
  });

  it("reduces streaming events into swatches, fonts, logos, stages, conflicts and summary counts", () => {
    let state = createInitialRunState("qontext");
    expect(state.brandName).toBe("Qontext");
    expect(state.activeStage).toBe("identity");

    state = reduceOnboardEvent(state, {
      type: "log",
      message: "Fetched https://qontext.ai",
      source: "web",
    });
    expect(state.logs).toHaveLength(1);

    state = reduceOnboardEvent(state, {
      type: "asset",
      asset: { path: "assets/logo/qontext-logo.svg", contentType: "image/svg+xml" },
    });
    expect(state.logos).toHaveLength(1);
    expect(state.logos[0].url).toBe("/api/brands/qontext/assets/logo/qontext-logo.svg");

    state = reduceOnboardEvent(state, {
      type: "file",
      path: "identity/colors.md",
      version: 1,
      content: "| Qontext Cobalt | #2563EB | Primary accent [src: css:app.css] |",
    });
    expect(state.swatches).toEqual([{ hex: "#2563EB", name: "Qontext Cobalt", role: "Primary accent" }]);

    state = reduceOnboardEvent(state, {
      type: "file",
      path: "identity/typography.md",
      version: 1,
      content: "- Display: **Inter** [src: css:app.css]",
    });
    expect(state.fonts.map((f) => f.name)).toEqual(["Inter"]);

    state = reduceOnboardEvent(state, {
      type: "log",
      message: "Found font: BagossCondensedFont",
      source: "[src: css:deel.com]",
    });
    expect(state.fonts.map((f) => f.name)).toEqual(["Inter", "BagossCondensedFont"]);

    state = reduceOnboardEvent(state, {
      type: "file",
      path: "voice/tone.md",
      version: 1,
      content: "# Tone\n- Direct and grounded. [src: web:https://qontext.ai]",
    });
    expect(state.activeStage).toBe("voice");
    expect(state.completedStages).toContain("identity");
    expect(state.toneSummary).toBe("Direct and grounded.");

    state = reduceOnboardEvent(state, {
      type: "conflict",
      question: {
        id: "c1",
        question: "Which tone on LinkedIn?",
        options: [
          { id: "opt-a", label: "Editorial", source: { kind: "web", detail: "https://qontext.ai" } },
          { id: "opt-b", label: "Warm", source: { kind: "linkedin", detail: "@qontext" } },
        ],
        affectedPaths: ["voice/tone.md"],
      },
    });
    expect(state.conflicts).toHaveLength(1);
    expect(state.conflicts[0].status).toBe("open");

    state = resolveConflictInState(state, "c1", { optionId: "opt-a", answerLabel: "Editorial" });
    expect(state.conflicts[0].status).toBe("resolved");
    expect(state.conflicts[0].answerLabel).toBe("Editorial");

    state = reduceOnboardEvent(state, { type: "file", path: "references/craft.md", version: 1 });
    expect(state.activeStage).toBe("references");

    state = reduceOnboardEvent(state, { type: "file", path: "skills/qontext-tiktok/SKILL.md", version: 1 });
    state = reduceOnboardEvent(state, { type: "file", path: "skills/qontext-linkedin/SKILL.md", version: 1 });
    expect(state.activeStage).toBe("skills");

    state = reduceOnboardEvent(state, {
      type: "done",
      brand: "qontext",
      files: [
        "README.md",
        "identity/colors.md",
        "identity/typography.md",
        "voice/tone.md",
        "references/craft.md",
        "skills/qontext-tiktok/SKILL.md",
        "skills/qontext-linkedin/SKILL.md",
      ],
    });
    expect(state.status).toBe("done");
    expect(state.completedStages).toEqual(["identity", "voice", "references", "skills"]);
    expect(state.summary).toEqual({
      dna: 0,
      strategy: 0,
      identity: 2,
      expression: 0,
      activation: 0,
      voice: 1,
      references: 1,
      skills: 2,
      totalFiles: 7,
      skillNames: ["TikTok", "LinkedIn"],
    });
  });

  it("caps surfaced Conflict questions at 3 per spec", () => {
    let state = createInitialRunState("arbio");
    for (let i = 1; i <= 5; i++) {
      state = reduceOnboardEvent(state, {
        type: "conflict",
        question: {
          id: `q-${i}`,
          question: `Conflict ${i}`,
          options: [],
          affectedPaths: ["voice/tone.md"],
        },
      });
    }
    expect(state.conflicts).toHaveLength(3);
  });

  it("builds plain-English 'What we'll read' summaries for Screen 1b", () => {
    const cfg: SourceSelectionConfig = {
      mode: "website",
      websiteUrl: "https://qontext.ai",
      researchChannels: {
        website: true,
        instagram: true,
        tiktok: false,
        linkedin: true,
        youtube: false,
        press: false,
      },
      connectors: {
        figma: true,
        figmaUrl: "https://figma.com/design/abc",
        canva: true,
        canvaTarget: "",
        slack: true,
        slackChannel: "#brand",
        brandbook: false,
        notion: false,
        notionUrls: "",
      },
    };
    expect(buildReadSummary(cfg)).toBe(
      "We'll read qontext.ai, Instagram and LinkedIn, your Figma design library, your recent Canva designs, Slack notes from #brand.",
    );

    expect(
      summarizeFiles([
        "dna/README.md",
        "strategy/README.md",
        "identity/colors.md",
        "identity/logo.md",
        "expression/voice.md",
        "activation/campaigns.md",
        "references/aesop.md",
        "skills/arbio-instagram/SKILL.md",
      ]),
    ).toEqual({
      dna: 1,
      strategy: 1,
      identity: 2,
      expression: 1,
      activation: 1,
      voice: 0,
      references: 1,
      skills: 1,
      totalFiles: 8,
      skillNames: ["Instagram"],
    });
  });
});

describe("Calibration approval helpers", () => {
  const question = (id: string, text: string) => ({ id, question: text, options: [], affectedPaths: [] });

  it("blocks approval on unsettled Conflicts from the run and the Brand home", () => {
    const state = createInitialRunState("example");
    state.conflicts = [
      { question: question("a", "Calm or loud?"), status: "open" },
      { question: question("b", "One accent?"), status: "resolved" },
    ];
    expect(approvalBlockers(state)).toEqual(["Calm or loud?"]);
    expect(approvalBlockers(state, { openConflicts: [{ id: "c1", question: "Faces or no faces?", path: "voice/tone.md" }] })).toEqual([
      "Calm or loud?",
      "Faces or no faces?",
    ]);
    state.conflicts = state.conflicts.map((c) => ({ ...c, status: "resolved" as const }));
    expect(approvalBlockers(state, { openConflicts: [] })).toEqual([]);
  });

  it("reports Skill generation honestly", () => {
    const approval = { status: "approved", approved_at: "2026-11-29T10:00:00Z", approved_by: "Anna", graph_version: 3, version: 2 };
    expect(describeApprovalResponse(200, { approval, reused: false, skills: { status: "generated", paths: ["a", "b", "c"] } })).toEqual({
      kind: "approved",
      version: 2,
      skills: ["a", "b", "c"],
      message: "Brand approved. 3 Skills regenerated.",
    });
    expect(describeApprovalResponse(200, { approval, reused: true, skills: { status: "generated", paths: [] } }).message).toBe(
      "Brand approved. Skills already up to date.",
    );
    expect(describeApprovalResponse(200, { approval, reused: false, skills: { status: "failed", error: "quota" } })).toEqual({
      kind: "skills-failed",
      version: 2,
      message: "Brand approved, but Skill generation failed: quota",
    });
    expect(describeApprovalResponse(409, { error: "Settle 1 open Conflict(s) before approving: c1" })).toEqual({
      kind: "error",
      message: "Settle 1 open Conflict(s) before approving: c1",
    });
    expect(describeApprovalResponse(500, null)).toEqual({ kind: "error", message: "Approval failed (500)" });
  });
});
