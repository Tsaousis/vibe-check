"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import {
  brandSlugFromFilename,
  brandSlugFromUrl,
  createInitialRunState,
  reduceOnboardEvent,
  resolveConflictInState,
  summarizeFiles,
  type ConflictItem,
  type DiscoveredFont,
  type DiscoveredSwatch,
  type OnboardingRunState,
  type SourceSelectionConfig,
  type StreamOnboardEvent,
} from "@/lib/onboarding-helpers";
import { ScreenBuilding } from "./screen-building";
import { ScreenHello } from "./screen-hello";
import { ScreenMeetBrand } from "./screen-meet-brand";
import { ScreenSources } from "./screen-sources";

type StepId = "1a" | "1b" | "1c" | "1d";

const STEPS: { id: StepId; label: string }[] = [
  { id: "1a", label: "Hello" },
  { id: "1b", label: "Sources" },
  { id: "1c", label: "Discovery" },
  { id: "1d", label: "Meet your brand" },
];

const DEFAULT_CONFIG: SourceSelectionConfig = {
  mode: "website",
  websiteUrl: "",
  brandbookUrl: "",
  researchChannels: {
    website: true,
    instagram: true,
    tiktok: true,
    linkedin: true,
    youtube: false,
    press: true,
  },
  connectors: {
    figma: false,
    figmaUrl: "",
    slack: false,
    slackChannel: "#brand",
    brandbook: false,
  },
};

export function OnboardingFlow() {
  const [step, setStep] = useState<StepId>("1a");
  const [config, setConfig] = useState<SourceSelectionConfig>(DEFAULT_CONFIG);
  const [brandbookFile, setBrandbookFile] = useState<File | null>(null);
  const [runState, setRunState] = useState<OnboardingRunState>(() => createInitialRunState("brand"));
  const abortRef = useRef<AbortController | null>(null);

  const enrichSummaryFromStore = useCallback(async (brand: string) => {
    try {
      const res = await fetch(`/api/onboard/summary?brand=${encodeURIComponent(brand)}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        brandName?: string;
        tagline?: string;
        toneSummary?: string;
        swatches?: DiscoveredSwatch[];
        fonts?: DiscoveredFont[];
        logoUrl?: string;
        files?: string[];
      };
      setRunState((prev) => {
        const mergedFiles = data.files?.length ? [...new Set([...prev.files, ...data.files])] : prev.files;
        return {
          ...prev,
          brandName: data.brandName || prev.brandName,
          tagline: data.tagline || prev.tagline,
          toneSummary: data.toneSummary || prev.toneSummary,
          swatches: data.swatches?.length ? data.swatches : prev.swatches,
          fonts: data.fonts?.length ? data.fonts : prev.fonts,
          logos:
            data.logoUrl && !prev.logos.some((l) => l.url === data.logoUrl)
              ? [{ url: data.logoUrl, path: "assets/logo", alt: `${data.brandName ?? prev.brandName} logo` }, ...prev.logos]
              : prev.logos,
          files: mergedFiles,
          summary: summarizeFiles(mergedFiles),
        };
      });
    } catch {
      // Keep streamed state if summary fetch fails.
    }
  }, []);

  const streamOnboarding = useCallback(
    async (brandSlug: string, fetchInit: RequestInit) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setRunState(createInitialRunState(brandSlug));
      setStep("1c");

      try {
        const response = await fetch("/api/onboard", {
          ...fetchInit,
          method: "POST",
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          let message = `Onboarding failed (${response.status})`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) message = errJson.error;
          } catch {}
          setRunState((prev) =>
            reduceOnboardEvent(
              reduceOnboardEvent(prev, { type: "error", message, source: "system" }),
              { type: "done", brand: brandSlug, files: prev.files },
            ),
          );
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalBrand = brandSlug;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            const rawChunk = buffer.slice(0, boundary).trim();
            buffer = buffer.slice(boundary + 2);

            for (const line of rawChunk.split("\n")) {
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (!payload) continue;
              try {
                const ev = JSON.parse(payload) as StreamOnboardEvent;
                if (ev.type === "done" && ev.brand) finalBrand = ev.brand;
                setRunState((prev) => reduceOnboardEvent(prev, ev));
              } catch {
                // Ignore malformed SSE chunk
              }
            }
            boundary = buffer.indexOf("\n\n");
          }
        }

        await enrichSummaryFromStore(finalBrand);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setRunState((prev) =>
          reduceOnboardEvent(
            reduceOnboardEvent(prev, {
              type: "error",
              message: (err as Error).message || "Connection interrupted",
              source: "system",
            }),
            { type: "done", brand: brandSlug, files: prev.files },
          ),
        );
      }
    },
    [enrichSummaryFromStore],
  );

  const handleContinueWebsite = (normalizedUrl: string) => {
    setConfig((prev) => ({
      ...prev,
      mode: "website",
      websiteUrl: normalizedUrl,
    }));
    setStep("1b");
  };

  const handleStartBrandbook = (input: { url: string; file: File | null; brandOverride?: string }) => {
    const bbUrl = input.url.trim();
    setConfig((prev) => ({
      ...prev,
      mode: "brandbook",
      brandbookUrl: bbUrl,
    }));
    setBrandbookFile(input.file);

    const slug =
      input.brandOverride?.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") ||
      (bbUrl ? brandSlugFromUrl(bbUrl) : brandSlugFromFilename(input.file?.name ?? "brand"));

    if (input.file) {
      const form = new FormData();
      form.append("mode", "brandbook");
      form.append("brand", slug);
      if (bbUrl) form.append("brandbookUrl", bbUrl);
      form.append("file", input.file);
      void streamOnboarding(slug, { body: form });
    } else {
      void streamOnboarding(slug, {
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: "brandbook",
          brand: slug,
          brandbookUrl: bbUrl,
        }),
      });
    }
  };

  const handleBuildFromSources = () => {
    const slug = brandSlugFromUrl(config.websiteUrl);
    const research = Object.values(config.researchChannels).some(Boolean);
    const connectors: string[] = [];
    const targets: Record<string, string> = {};

    if (config.connectors.figma) {
      connectors.push("figma");
      if (config.connectors.figmaUrl.trim()) targets.figma = config.connectors.figmaUrl.trim();
    }
    if (config.connectors.slack) {
      connectors.push("slack");
      if (config.connectors.slackChannel.trim()) targets.slack = config.connectors.slackChannel.trim();
    }
    if (config.connectors.brandbook) {
      connectors.push("brandbook");
      if (config.brandbookUrl?.trim()) targets.brandbook = config.brandbookUrl.trim();
    }

    if (config.connectors.brandbook && brandbookFile) {
      const form = new FormData();
      form.append("mode", "website");
      form.append("url", config.websiteUrl);
      form.append("brand", slug);
      if (config.brandbookUrl?.trim()) form.append("brandbookUrl", config.brandbookUrl.trim());
      form.append("file", brandbookFile);
      form.append(
        "options",
        JSON.stringify({
          research,
          researchChannels: config.researchChannels,
          connectors,
          targets,
        }),
      );
      void streamOnboarding(slug, { body: form });
      return;
    }

    void streamOnboarding(slug, {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: "website",
        url: config.websiteUrl,
        brand: slug,
        research,
        researchChannels: config.researchChannels,
        connectors,
        targets,
      }),
    });
  };

  const handleAnswerConflict = async (
    item: ConflictItem,
    answer: { optionId?: string; text?: string; answerLabel: string },
  ) => {
    setRunState((prev) => ({
      ...prev,
      conflicts: prev.conflicts.map((c) =>
        c.question.id === item.question.id ? { ...c, status: "submitting" } : c,
      ),
    }));

    try {
      await fetch("/api/onboard/conflict", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brand: runState.brand,
          questionId: item.question.id,
          optionId: answer.optionId,
          text: answer.text,
          answerLabel: answer.answerLabel,
          affectedPaths: item.question.affectedPaths,
          question: item.question.question,
        }),
      });
    } catch {
      // Keep UI responsive even if storage is offline.
    }

    setRunState((prev) =>
      resolveConflictInState(prev, item.question.id, {
        optionId: answer.optionId,
        answerLabel: answer.answerLabel,
      }),
    );
  };

  const handleStartOver = () => {
    abortRef.current?.abort();
    setConfig(DEFAULT_CONFIG);
    setBrandbookFile(null);
    setRunState(createInitialRunState("brand"));
    setStep("1a");
  };

  const currentStepIdx = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="apple-canvas min-h-screen text-[#1D1D1F]">
      {/* Minimal frosted Apple top bar */}
      <header className="sticky top-0 z-30 border-b border-black/[0.05] bg-[#FBFBFD]/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F] transition-opacity hover:opacity-75"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#1D1D1F] text-[12px] font-bold text-white">
              V
            </span>
            <span>Vibe Check</span>
          </Link>

          <nav aria-label="Onboarding steps" className="hidden items-center gap-1.5 sm:flex">
            {STEPS.map((s, idx) => {
              const isActive = s.id === step;
              const isPast = idx < currentStepIdx;
              return (
                <div key={s.id} className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                      isActive
                        ? "bg-black/[0.06] text-[#1D1D1F]"
                        : isPast
                          ? "text-[#1D1D1F]"
                          : "text-[#A1A1A6]"
                    }`}
                  >
                    {s.label}
                  </span>
                  {idx < STEPS.length - 1 && <span className="text-[11px] text-[#C7C7CC]">/</span>}
                </div>
              );
            })}
          </nav>

          <Link
            href="/"
            className="text-[13.5px] font-medium text-[#6E6E73] transition-colors hover:text-[#1D1D1F]"
          >
            All brands
          </Link>
        </div>
      </header>

      <main>
        {step === "1a" && (
          <ScreenHello
            initialUrl={config.websiteUrl.replace(/^https?:\/\//i, "")}
            initialMode={config.mode}
            initialBrandbookUrl={(config.brandbookUrl ?? "").replace(/^https?:\/\//i, "")}
            initialBrandbookFile={brandbookFile}
            onContinueWebsite={handleContinueWebsite}
            onStartBrandbook={handleStartBrandbook}
          />
        )}

        {step === "1b" && (
          <ScreenSources
            config={config}
            brandbookFile={brandbookFile}
            onConfigChange={setConfig}
            onBrandbookFileChange={setBrandbookFile}
            onBack={() => setStep("1a")}
            onBuild={handleBuildFromSources}
          />
        )}

        {step === "1c" && (
          <ScreenBuilding
            state={runState}
            onAnswerConflict={handleAnswerConflict}
            onContinueToMeetBrand={() => {
              void enrichSummaryFromStore(runState.brand);
              setStep("1d");
            }}
          />
        )}

        {step === "1d" && <ScreenMeetBrand state={runState} onStartOver={handleStartOver} />}
      </main>
    </div>
  );
}
