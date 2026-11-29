"use client";

import { useRef } from "react";
import { buildReadSummary, type SourceSelectionConfig } from "@/lib/onboarding-helpers";
import { IosSwitch } from "./ios-switch";

interface ScreenSourcesProps {
  config: SourceSelectionConfig;
  brandbookFile: File | null;
  onConfigChange: (updater: (prev: SourceSelectionConfig) => SourceSelectionConfig) => void;
  onBrandbookFileChange: (file: File | null) => void;
  onBack: () => void;
  onBuild: () => void;
}

const COMING_SOON_TILES = [
  { id: "sharepoint", name: "SharePoint", caption: "Libraries" },
  { id: "gdrive", name: "Google Drive", caption: "Asset Folders" },
  { id: "email", name: "Email", caption: "Newsletters" },
  { id: "discord", name: "Discord", caption: "Community" },
] as const;

/** Screen 1b — Where does your brand live?: Two combinable Apple glass cards + dynamic summary bar. */
export function ScreenSources({
  config,
  brandbookFile,
  onConfigChange,
  onBrandbookFileChange,
  onBack,
  onBuild,
}: ScreenSourcesProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const host = config.websiteUrl.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");

  const researchRows: {
    key: keyof SourceSelectionConfig["researchChannels"];
    label: string;
    detail: string;
  }[] = [
    { key: "website", label: "Website", detail: host || "Public pages, CSS palette & typography" },
    { key: "instagram", label: "Instagram", detail: "Public visual rhythm & captions" },
    { key: "tiktok", label: "TikTok", detail: "Public hook pacing & tone" },
    { key: "linkedin", label: "LinkedIn", detail: "Company voice & announcements" },
    { key: "youtube", label: "YouTube", detail: "Thumbnails, titles & video cues" },
    { key: "press", label: "Press", detail: "Public interviews & category coverage" },
  ];

  const hasAnySource =
    Object.values(config.researchChannels).some(Boolean) ||
    config.connectors.figma ||
    config.connectors.canva ||
    config.connectors.slack ||
    config.connectors.notion ||
    config.connectors.brandbook;

  const summaryConfig: SourceSelectionConfig = {
    ...config,
    brandbookFileName: brandbookFile?.name,
  };

  return (
    <section className="animate-apple-enter mx-auto flex max-w-[1120px] flex-col px-6 pb-12 pt-4">
      {/* Header */}
      <div className="mb-7 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/85 px-3.5 py-1 text-[13px] font-medium text-[#1D1D1F] shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
          <span className="h-2 w-2 rounded-full bg-[#34C759]" />
          {host || config.websiteUrl}
        </div>
        <h1 className="mt-3 text-[36px] font-semibold leading-[1.08] tracking-[-0.035em] text-[#1D1D1F] sm:text-[46px]">
          Where does your brand live?
        </h1>
        <p className="mt-2.5 text-[17px] tracking-[-0.01em] text-[#6E6E73]">
          Combine public research with connected sources. You stay in control of every signal we read.
        </p>
      </div>

      {/* Two combinable frosted glass cards side-by-side */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Card 1: Research me */}
        <div className="apple-glass flex flex-col rounded-[28px] p-6 sm:p-7">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">Research me</h2>
              <p className="mt-1 text-[13.5px] text-[#6E6E73]">
                Public pages read without a login. Blocked platforms are logged and skipped.
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-[#0071E3]/[0.09] px-2.5 py-1 text-[11px] font-semibold text-[#0071E3]">
              Public
            </span>
          </div>

          <div className="divide-y divide-black/[0.05]">
            {researchRows.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1">
                <div className="min-w-0">
                  <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">{row.label}</div>
                  <div className="truncate text-[12.5px] text-[#86868B]">{row.detail}</div>
                </div>
                <IosSwitch
                  checked={config.researchChannels[row.key]}
                  label={`Toggle ${row.label}`}
                  onChange={(checked) =>
                    onConfigChange((prev) => ({
                      ...prev,
                      researchChannels: { ...prev.researchChannels, [row.key]: checked },
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </div>

        {/* Card 2: Connect my sources */}
        <div className="apple-glass flex flex-col justify-between rounded-[28px] p-6 sm:p-7">
          <div>
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">Connect my sources</h2>
                <p className="mt-1 text-[13.5px] text-[#6E6E73]">
                  Direct design systems, guidelines and internal taste channels.
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[#34C759]/[0.1] px-2.5 py-1 text-[11px] font-semibold text-[#1E8E3E]">
                High confidence
              </span>
            </div>

            <div className="divide-y divide-black/[0.05]">
              {/* Figma */}
              <div className="py-3.5 first:pt-1">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">Figma</div>
                    <div className="text-[12.5px] text-[#86868B]">Import colour tokens, text styles & logo components</div>
                  </div>
                  <IosSwitch
                    checked={config.connectors.figma}
                    accent="blue"
                    label="Toggle Figma"
                    onChange={(checked) =>
                      onConfigChange((prev) => ({
                        ...prev,
                        connectors: { ...prev.connectors, figma: checked },
                      }))
                    }
                  />
                </div>
                {config.connectors.figma && (
                  <div className="animate-log-in mt-3">
                    <input
                      type="text"
                      value={config.connectors.figmaUrl}
                      onChange={(e) =>
                        onConfigChange((prev) => ({
                          ...prev,
                          connectors: { ...prev.connectors, figmaUrl: e.target.value },
                        }))
                      }
                      placeholder="Optional Figma file URL (https://figma.com/design/…)"
                      className="w-full rounded-[14px] border border-black/[0.08] bg-white/90 px-3.5 py-2 text-[13px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3]/50 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Canva */}
              <div className="py-3.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">Canva</div>
                    <div className="text-[12.5px] text-[#86868B]">Import designs as exemplary work, plus brand templates</div>
                  </div>
                  <IosSwitch
                    checked={config.connectors.canva}
                    accent="blue"
                    label="Toggle Canva"
                    onChange={(checked) =>
                      onConfigChange((prev) => ({
                        ...prev,
                        connectors: { ...prev.connectors, canva: checked },
                      }))
                    }
                  />
                </div>
                {config.connectors.canva && (
                  <div className="animate-log-in mt-3">
                    <input
                      type="text"
                      value={config.connectors.canvaTarget}
                      onChange={(e) =>
                        onConfigChange((prev) => ({
                          ...prev,
                          connectors: { ...prev.connectors, canvaTarget: e.target.value },
                        }))
                      }
                      placeholder="Optional design URLs or a search (empty: recent designs)"
                      className="w-full rounded-[14px] border border-black/[0.08] bg-white/90 px-3.5 py-2 text-[13px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3]/50 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Notion */}
              <div className="py-3.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">Notion</div>
                    <div className="text-[12.5px] text-[#86868B]">Read brand wiki pages & campaign databases with your NOTION_TOKEN</div>
                  </div>
                  <IosSwitch
                    checked={config.connectors.notion}
                    accent="blue"
                    label="Toggle Notion"
                    onChange={(checked) =>
                      onConfigChange((prev) => ({
                        ...prev,
                        connectors: { ...prev.connectors, notion: checked },
                      }))
                    }
                  />
                </div>
                {config.connectors.notion && (
                  <div className="animate-log-in mt-3">
                    <input
                      type="text"
                      value={config.connectors.notionUrls}
                      onChange={(e) =>
                        onConfigChange((prev) => ({
                          ...prev,
                          connectors: { ...prev.connectors, notionUrls: e.target.value },
                        }))
                      }
                      placeholder="Notion page or database URLs, space-separated (https://notion.so/…)"
                      className="w-full rounded-[14px] border border-black/[0.08] bg-white/90 px-3.5 py-2 text-[13px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3]/50 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Slack */}
              <div className="py-3.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">Slack</div>
                    <div className="text-[12.5px] text-[#86868B]">Capture recent brand decisions from your team channel</div>
                  </div>
                  <IosSwitch
                    checked={config.connectors.slack}
                    accent="blue"
                    label="Toggle Slack"
                    onChange={(checked) =>
                      onConfigChange((prev) => ({
                        ...prev,
                        connectors: { ...prev.connectors, slack: checked },
                      }))
                    }
                  />
                </div>
                {config.connectors.slack && (
                  <div className="animate-log-in mt-3">
                    <input
                      type="text"
                      value={config.connectors.slackChannel}
                      onChange={(e) =>
                        onConfigChange((prev) => ({
                          ...prev,
                          connectors: { ...prev.connectors, slackChannel: e.target.value },
                        }))
                      }
                      placeholder="#brand"
                      className="w-full rounded-[14px] border border-black/[0.08] bg-white/90 px-3.5 py-2 text-[13px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3]/50 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Brand book upload */}
              <div className="py-3.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[15px] font-medium tracking-[-0.01em] text-[#1D1D1F]">Brand book upload</div>
                    <div className="text-[12.5px] text-[#86868B]">Attach a PDF or published brand-book URL</div>
                  </div>
                  <IosSwitch
                    checked={config.connectors.brandbook}
                    accent="blue"
                    label="Toggle Brand book upload"
                    onChange={(checked) =>
                      onConfigChange((prev) => ({
                        ...prev,
                        connectors: { ...prev.connectors, brandbook: checked },
                      }))
                    }
                  />
                </div>
                {config.connectors.brandbook && (
                  <div className="animate-log-in mt-3 flex flex-wrap items-center gap-2">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={(e) => onBrandbookFileChange(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="cursor-pointer rounded-full border border-black/[0.1] bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#1D1D1F] hover:bg-[#F5F5F7]"
                    >
                      {brandbookFile ? `PDF: ${brandbookFile.name}` : "Choose PDF…"}
                    </button>
                    <input
                      type="text"
                      value={config.brandbookUrl ?? ""}
                      onChange={(e) =>
                        onConfigChange((prev) => ({
                          ...prev,
                          brandbookUrl: e.target.value,
                        }))
                      }
                      placeholder="or brand.company.com"
                      className="min-w-[160px] flex-1 rounded-full border border-black/[0.08] bg-white/90 px-3.5 py-1.5 text-[12.5px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3]/50 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Unimplemented connector tiles (Canva, SharePoint, Google Drive, Email, Discord) */}
          <div className="mt-5 border-t border-black/[0.06] pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
                More sources
              </span>
              <span className="text-[11px] text-[#86868B]">Coming soon</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {COMING_SOON_TILES.map((tile) => (
                <div
                  key={tile.id}
                  className="flex flex-col justify-between rounded-[14px] border border-black/[0.05] bg-[#F5F5F7]/75 px-3 py-2.5 opacity-80"
                >
                  <div className="text-[12.5px] font-medium text-[#1D1D1F]">{tile.name}</div>
                  <div className="mt-0.5 text-[11px] text-[#86868B]">{tile.caption}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live dynamic bottom summary bar: "What we'll read" */}
      <div className="apple-glass mt-6 flex flex-col items-start justify-between gap-4 rounded-[22px] px-6 py-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">What we&rsquo;ll read</div>
          <p className="mt-0.5 text-[14.5px] font-medium tracking-[-0.01em] text-[#1D1D1F]">
            {buildReadSummary(summaryConfig)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="apple-pill-secondary cursor-pointer px-5 py-2.5 text-[14px]"
          >
            Back
          </button>
          <button
            type="button"
            disabled={!hasAnySource}
            onClick={onBuild}
            className="apple-pill-primary cursor-pointer px-6 py-2.5 text-[14.5px]"
          >
            Build my brand
          </button>
        </div>
      </div>
    </section>
  );
}
