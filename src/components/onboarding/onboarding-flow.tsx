"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { pdfFromZip } from "@/lib/zip-pdf";
import {
  brandSlugFromFilename,
  brandSlugFromUrl,
  createInitialRunState,
  failConflictInState,
  failOnboardingRun,
  reduceOnboardEvent,
  resolveConflictInState,
  sanitizeBrandSlug,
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
import { ProductMark } from "@/components/product-mark";

type StepId = "1a" | "1b" | "1c" | "1d";

type ProcessStage = "ingestion" | "digestion" | "calibration";

const PROCESS_STAGES: { id: ProcessStage; label: string }[] = [
  { id: "ingestion", label: "Ingestion" },
  { id: "digestion", label: "Digestion" },
  { id: "calibration", label: "Calibration" },
];

const DEFAULT_CONFIG: SourceSelectionConfig = {
  mode: "brandbook",
  brandName: "",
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
    canva: false,
    canvaTarget: "",
    slack: false,
    slackChannel: "",
    brandbook: false,
    notion: false,
    notionUrls: "",
  },
};

export function OnboardingFlow() {
  const [step, setStep] = useState<StepId>("1a");
  const [config, setConfig] = useState<SourceSelectionConfig>(DEFAULT_CONFIG);
  const [brandbookFile, setBrandbookFile] = useState<File | null>(null);
  const [brandFiles, setBrandFiles] = useState<File[]>([]);
  const [runState, setRunState] = useState<OnboardingRunState>(() => createInitialRunState("brand"));
  const abortRef = useRef<AbortController | null>(null);
  const lastRunRef = useRef<{ brand: string; init: RequestInit } | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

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
      lastRunRef.current = { brand: brandSlug, init: fetchInit };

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
          if (controller.signal.aborted) return;
          setRunState((prev) => failOnboardingRun(prev, message));
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalBrand = brandSlug;
        let sawDone = false;
        let lastError = "";

        const handleChunk = (rawChunk: string) => {
          for (const line of rawChunk.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            let ev: StreamOnboardEvent;
            try {
              ev = JSON.parse(payload) as StreamOnboardEvent;
            } catch {
              continue; // Ignore malformed SSE chunk
            }
            if (ev.type === "done") {
              sawDone = true;
              if (ev.brand) finalBrand = ev.brand;
            }
            if (ev.type === "error") lastError = ev.message;
            setRunState((prev) => reduceOnboardEvent(prev, ev));
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            handleChunk(buffer.slice(0, boundary).trim());
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");
          }
          if (done) break;
        }
        if (buffer.trim()) handleChunk(buffer.trim());
        if (controller.signal.aborted) return;

        if (!sawDone) {
          setRunState((prev) =>
            failOnboardingRun(prev, lastError || "Onboarding stopped before the Brand home was finished."),
          );
          return;
        }
        await enrichSummaryFromStore(finalBrand);
      } catch (err) {
        if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
        setRunState((prev) => failOnboardingRun(prev, (err as Error).message || "Connection interrupted"));
      }
    },
    [enrichSummaryFromStore],
  );

  const handleContinueBrandFiles = async (input: { files: File[]; websiteUrl: string }) => {
    const zip = input.files.find((file) => file.name.toLowerCase().endsWith(".zip"));
    const pdf =
      input.files.find((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) ??
      (zip ? await pdfFromZip(zip).catch(() => null) : null);
    setConfig((prev) => ({
      ...prev,
      mode: input.websiteUrl ? "website" : "brandbook",
      websiteUrl: input.websiteUrl,
      connectors: { ...prev.connectors, brandbook: Boolean(pdf) },
      researchChannels: { ...prev.researchChannels, website: Boolean(input.websiteUrl) },
    }));
    setBrandFiles(input.files);
    setBrandbookFile(pdf);
    setStep("1b");
  };

  const handleBuildFromSources = () => {
    const slug =
      sanitizeBrandSlug(config.brandName) ||
      (config.websiteUrl
        ? brandSlugFromUrl(config.websiteUrl)
        : brandSlugFromFilename(brandbookFile?.name ?? brandFiles[0]?.name ?? "brand"));
    const research = Object.entries(config.researchChannels).some(([channel, selected]) => channel !== "website" && selected);
    const connectors: string[] = [];
    const targets: Record<string, string> = {};

    if (config.connectors.figma) {
      connectors.push("figma");
      if (config.connectors.figmaUrl.trim()) targets.figma = config.connectors.figmaUrl.trim();
    }
    if (config.connectors.notion) {
      connectors.push("notion");
      if (config.connectors.notionUrls.trim()) targets.notion = config.connectors.notionUrls.trim();
    }
    if (config.connectors.canva) {
      connectors.push("canva");
      if (config.connectors.canvaTarget.trim()) targets.canva = config.connectors.canvaTarget.trim();
    }
    if (config.connectors.slack) {
      connectors.push("slack");
      if (config.connectors.slackChannel.trim()) targets.slack = config.connectors.slackChannel.trim();
    }
    if (config.connectors.brandbook) {
      connectors.push("brandbook");
      if (config.brandbookUrl?.trim()) targets.brandbook = config.brandbookUrl.trim();
    }

    if (brandbookFile && !config.websiteUrl) {
      const form = new FormData();
      form.append("mode", "brandbook");
      form.append("brand", slug);
      if (config.brandbookUrl?.trim()) form.append("brandbookUrl", config.brandbookUrl.trim());
      form.append("file", brandbookFile);
      void streamOnboarding(slug, { body: form });
      return;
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

    let error = "";
    try {
      const res = await fetch("/api/onboard/conflict", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brand: runState.brand,
          questionId: item.question.id,
          optionId: answer.optionId,
          text: answer.text,
          answerLabel: answer.answerLabel,
        }),
      });
      if (!res.ok) {
        error = `Couldn't save this answer (${res.status})`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) error = data.error;
        } catch {}
      }
    } catch (err) {
      error = (err as Error).message || "Couldn't reach the server";
    }

    setRunState((prev) =>
      error
        ? failConflictInState(prev, item.question.id, error)
        : resolveConflictInState(prev, item.question.id, {
            optionId: answer.optionId,
            answerLabel: answer.answerLabel,
          }),
    );
  };

  const handleRetry = () => {
    const last = lastRunRef.current;
    if (last) void streamOnboarding(last.brand, last.init);
  };

  const handleStartOver = () => {
    abortRef.current?.abort();
    setConfig(DEFAULT_CONFIG);
    setBrandbookFile(null);
    setRunState(createInitialRunState("brand"));
    setStep("1a");
  };

  const currentProcessStage: ProcessStage = step === "1a" || step === "1b" ? "ingestion" : step === "1c" ? "digestion" : "calibration";
  const currentStageIdx = PROCESS_STAGES.findIndex((stage) => stage.id === currentProcessStage);

  return (
    <div className="apple-canvas min-h-screen text-[#1F232B]">
      {/* Monochrome Brand shell with Qontext blue as the single accent. */}
      <header className="sticky top-0 z-30 border-b border-black/[0.05] bg-[#FAFAFA]/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 text-[15px] font-medium tracking-[-0.02em] text-[#1F232B] transition-opacity hover:opacity-75"
          >
            <ProductMark />
          </Link>

          <nav aria-label="Onboarding steps" className="hidden items-center gap-1.5 sm:flex">
            {PROCESS_STAGES.map((stage, idx) => {
              const isActive = stage.id === currentProcessStage;
              const isPast = idx < currentStageIdx;
              return (
                <div key={stage.id} className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                      isActive
                        ? "bg-[#E8F6FF] text-[#117595]"
                        : isPast
                          ? "text-[#1F232B]"
                          : "text-[#A4A7AE]"
                    }`}
                  >
                    {stage.label}
                  </span>
                  {idx < PROCESS_STAGES.length - 1 && <span className="text-[11px] text-[#C7C7CC]">/</span>}
                </div>
              );
            })}
          </nav>

          <Link
            href="/"
            className="text-[13.5px] font-medium text-[#535862] transition-colors hover:text-[#1F232B]"
          >
            All brands
          </Link>
        </div>
      </header>

      <main>
        {step === "1a" && (
          <ScreenHello
            initialFiles={brandFiles}
            initialWebsiteUrl={config.websiteUrl}
            onContinue={handleContinueBrandFiles}
          />
        )}

        {step === "1b" && (
          <ScreenSources
            config={config}
            brandFiles={brandFiles}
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
            onRetry={handleRetry}
            onBack={() => setStep(config.mode === "brandbook" ? "1a" : "1b")}
            onContinueToMeetBrand={() => {
              void enrichSummaryFromStore(runState.brand);
              setStep("1d");
            }}
          />
        )}

        {step === "1d" && (
          <ScreenMeetBrand state={runState} onStartOver={handleStartOver} onResolveConflicts={() => setStep("1c")} />
        )}
      </main>
    </div>
  );
}
