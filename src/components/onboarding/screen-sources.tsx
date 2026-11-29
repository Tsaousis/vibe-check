"use client";

import { useState } from "react";
import { buildReadSummary, type SourceSelectionConfig } from "@/lib/onboarding-helpers";

interface ScreenSourcesProps {
  config: SourceSelectionConfig;
  brandFiles: File[];
  brandbookFile: File | null;
  onConfigChange: (updater: (prev: SourceSelectionConfig) => SourceSelectionConfig) => void;
  onBrandbookFileChange: (file: File | null) => void;
  onBack: () => void;
  onBuild: () => void;
}

type ConnectorId = "figma" | "slack" | "notion" | "drive" | "canva";

const CONNECTORS: { id: ConnectorId; name: string; detail: string; mark: string; available: boolean }[] = [
  { id: "figma", name: "Figma", detail: "Design system and components", mark: "F", available: true },
  { id: "slack", name: "Slack", detail: "Brand decisions from your team", mark: "S", available: true },
  { id: "notion", name: "Notion", detail: "Brand wiki and guidelines", mark: "N", available: true },
  { id: "drive", name: "Google Drive", detail: "Asset folders and documents", mark: "D", available: false },
  { id: "canva", name: "Canva", detail: "Designs and brand templates", mark: "C", available: true },
];

function connectorConnected(id: ConnectorId, config: SourceSelectionConfig, previewConnections: Set<ConnectorId>) {
  if (id === "figma") return config.connectors.figma;
  if (id === "slack") return config.connectors.slack;
  if (id === "notion") return config.connectors.notion;
  return previewConnections.has(id);
}

export function ScreenSources({
  config,
  brandFiles,
  brandbookFile,
  onConfigChange,
  onBack,
  onBuild,
}: ScreenSourcesProps) {
  const [activeConnector, setActiveConnector] = useState<ConnectorId | null>(null);
  const [previewConnections, setPreviewConnections] = useState<Set<ConnectorId>>(new Set());
  const [showSocials, setShowSocials] = useState(false);

  const socialRows: { key: keyof SourceSelectionConfig["researchChannels"]; label: string }[] = [
    { key: "instagram", label: "Instagram" },
    { key: "tiktok", label: "TikTok" },
    { key: "linkedin", label: "LinkedIn" },
    { key: "youtube", label: "YouTube" },
    { key: "press", label: "Press" },
  ];

  const active = CONNECTORS.find((connector) => connector.id === activeConnector);
  const hasReadableSource = Boolean(brandbookFile || config.websiteUrl.trim() || config.brandbookUrl?.trim());
  const packageName =
    brandFiles.length === 1 ? brandFiles[0].name : `${brandFiles.length} files from your brand folder`;
  const summaryConfig: SourceSelectionConfig = {
    ...config,
    brandbookFileName: brandbookFile?.name ?? (brandFiles.length ? packageName : undefined),
  };

  const connect = (id: ConnectorId) => {
    if (id === "figma") {
      onConfigChange((previous) => ({
        ...previous,
        connectors: { ...previous.connectors, figma: true },
      }));
    } else if (id === "slack") {
      onConfigChange((previous) => ({
        ...previous,
        connectors: { ...previous.connectors, slack: true },
      }));
    } else if (id === "notion") {
      onConfigChange((previous) => ({
        ...previous,
        connectors: { ...previous.connectors, notion: true },
      }));
    } else {
      setPreviewConnections((previous) => new Set(previous).add(id));
    }
    setActiveConnector(null);
  };

  return (
    <section className="animate-apple-enter mx-auto flex max-w-[1080px] flex-col px-6 pb-12 pt-5">
      <div className="mb-8 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#34C759]/20 bg-[#34C759]/[0.08] px-3.5 py-1 text-[12.5px] font-medium text-[#248A3D]">
          <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1">
            <path d="m4 10.5 3.5 3.5L16 5.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {brandFiles.length ? "Brand files added" : "Website added"}
        </div>
        <h1 className="mt-4 text-[40px] font-semibold leading-[1.06] tracking-[-0.042em] text-[#1D1D1F] sm:text-[52px]">
          Add more context.
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-[17px] leading-relaxed text-[#6E6E73]">
          Your folder is enough to start. Connect anything else that helps us understand how your Brand looks, sounds,
          and makes decisions.
        </p>
      </div>

      {brandFiles.length > 0 && (
      <div className="apple-glass flex items-center justify-between gap-4 rounded-[22px] px-5 py-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-[#1D1D1F] text-white">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4.5 7.5h5l1.7 2h8.3v8.25A2.25 2.25 0 0 1 17.25 20H6.75a2.25 2.25 0 0 1-2.25-2.25V7.5Z" />
              <path d="M4.5 7.5V6.25A2.25 2.25 0 0 1 6.75 4h3l1.8 2h5.7a2.25 2.25 0 0 1 2.25 2.25V9" />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-[#1D1D1F]">{packageName}</p>
            <p className="mt-0.5 text-[12.5px] text-[#6E6E73]">
              {brandbookFile ? "Brand guide found and ready to read" : "Assets ready; add a website or published guide for written Rules"}
            </p>
          </div>
        </div>
        <button type="button" onClick={onBack} className="shrink-0 text-[13px] font-medium text-[#0071E3] hover:underline">
          Change files
        </button>
      </div>
      )}

      <div className={`${brandFiles.length ? "mt-6" : ""} grid grid-cols-1 gap-6 lg:grid-cols-[1.05fr_1fr]`}>
        <div className="apple-glass rounded-[28px] p-6 sm:p-7">
          <div className="flex items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-[#0071E3]/10 text-[#0071E3]">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M3.5 9h17M3.5 15h17M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
              </svg>
            </span>
            <div>
              <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">Website</h2>
              <p className="mt-1 text-[13px] leading-relaxed text-[#6E6E73]">
                We stay on your domain and read a small set of key public pages.
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-center rounded-[16px] border border-black/[0.08] bg-white px-4 transition focus-within:border-[#0071E3]/50 focus-within:ring-4 focus-within:ring-[#0071E3]/10">
            <span className="text-[13px] text-[#86868B]">https://</span>
            <input
              value={config.websiteUrl.replace(/^https?:\/\//i, "")}
              onChange={(event) =>
                onConfigChange((previous) => ({
                  ...previous,
                  mode: "website",
                  websiteUrl: event.target.value,
                  researchChannels: { ...previous.researchChannels, website: Boolean(event.target.value.trim()) },
                }))
              }
              placeholder="yourcompany.com"
              autoComplete="url"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent py-3 text-[14px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:outline-none"
            />
            {config.websiteUrl && (
              <span className="ml-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#34C759] text-white">
                <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m3.5 8.2 3 3L12.8 5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowSocials((current) => !current)}
            className="mt-5 flex w-full items-center justify-between rounded-[16px] bg-[#F5F5F7] px-4 py-3 text-left"
          >
            <span>
              <span className="block text-[13.5px] font-medium text-[#1D1D1F]">Public channels</span>
              <span className="mt-0.5 block text-[11.5px] text-[#86868B]">Optional social and press research</span>
            </span>
            <span className={`text-[#86868B] transition-transform ${showSocials ? "rotate-180" : ""}`}>⌄</span>
          </button>

          {showSocials && (
            <div className="animate-log-in mt-3 flex flex-wrap gap-2">
              {socialRows.map((row) => {
                const selected = config.researchChannels[row.key];
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() =>
                      onConfigChange((previous) => ({
                        ...previous,
                        researchChannels: {
                          ...previous.researchChannels,
                          [row.key]: !previous.researchChannels[row.key],
                        },
                      }))
                    }
                    className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition ${
                      selected
                        ? "border-[#0071E3]/25 bg-[#0071E3]/[0.08] text-[#0071E3]"
                        : "border-black/[0.07] bg-white text-[#6E6E73]"
                    }`}
                  >
                    {selected ? "✓ " : ""}
                    {row.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="apple-glass rounded-[28px] p-6 sm:p-7">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">Connect your workspace</h2>
            <p className="mt-1 text-[13px] text-[#6E6E73]">Pull from the tools where your Brand already lives.</p>
          </div>

          <div className="mt-5 space-y-2.5">
            {CONNECTORS.map((connector) => {
              const connected = connectorConnected(connector.id, config, previewConnections);
              return (
                <div
                  key={connector.id}
                  className={`flex items-center justify-between gap-3 rounded-[17px] border px-3.5 py-3 transition ${
                    connected ? "border-[#34C759]/25 bg-[#34C759]/[0.045]" : "border-black/[0.06] bg-white/70 hover:border-black/[0.12]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-[13px] font-bold ${
                        connector.id === "figma"
                          ? "bg-[#1D1D1F] text-white"
                          : connector.id === "slack"
                            ? "bg-[#4A154B] text-white"
                            : "bg-[#F1F1F3] text-[#1D1D1F]"
                      }`}
                    >
                      {connector.mark}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-[#1D1D1F]">{connector.name}</p>
                      <p className="truncate text-[11.5px] text-[#86868B]">{connector.detail}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (connected) return;
                      setActiveConnector(connector.id);
                    }}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-semibold ${
                      connected ? "bg-[#34C759]/12 text-[#248A3D]" : "bg-[#1D1D1F] text-white hover:bg-black"
                    }`}
                  >
                    {connected ? "✓ Connected" : "Connect"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="apple-glass mt-6 flex flex-col items-start justify-between gap-4 rounded-[22px] px-6 py-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">Ready to build</div>
          <p className="mt-0.5 max-w-2xl text-[14px] font-medium tracking-[-0.01em] text-[#1D1D1F]">
            {buildReadSummary(summaryConfig)}
          </p>
          {!hasReadableSource && (
            <p className="mt-1 text-[11.5px] text-[#D97706]">Add a website or include a PDF guide so we can extract written Rules.</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <button type="button" onClick={onBack} className="apple-pill-secondary px-5 py-2.5 text-[14px]">
            Back
          </button>
          <button
            type="button"
            disabled={!hasReadableSource}
            onClick={onBuild}
            className="apple-pill-primary px-6 py-2.5 text-[14.5px]"
          >
            Build my Brand
          </button>
        </div>
      </div>

      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-5 backdrop-blur-[6px]" onClick={() => setActiveConnector(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Connect ${active.name}`}
            onClick={(event) => event.stopPropagation()}
            className="animate-apple-pop w-full max-w-[440px] rounded-[28px] border border-white/60 bg-white p-6 shadow-[0_28px_90px_rgba(0,0,0,0.22)] sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-[15px] bg-[#1D1D1F] text-[14px] font-bold text-white">
                  {active.mark}
                </span>
                <div>
                  <h3 className="text-[18px] font-semibold text-[#1D1D1F]">Connect {active.name}</h3>
                  <p className="mt-0.5 text-[12px] text-[#86868B]">Read-only access during onboarding</p>
                </div>
              </div>
              <button type="button" onClick={() => setActiveConnector(null)} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F1F3] text-[#6E6E73]">
                ×
              </button>
            </div>

            <div className="mt-6 rounded-[18px] bg-[#F5F5F7] p-4">
              <p className="text-[13px] font-medium text-[#1D1D1F]">Vibe Check will be able to:</p>
              <ul className="mt-3 space-y-2 text-[12.5px] text-[#6E6E73]">
                <li>✓ Read only the workspace or channel you choose</li>
                <li>✓ Import brand guidance with its Source attached</li>
                <li>✓ Show you everything before it enters your Brand home</li>
              </ul>
            </div>

            {active.id === "figma" && (
              <input
                autoFocus
                value={config.connectors.figmaUrl}
                onChange={(event) =>
                  onConfigChange((previous) => ({
                    ...previous,
                    connectors: { ...previous.connectors, figmaUrl: event.target.value },
                  }))
                }
                placeholder="Paste a Figma file URL"
                className="mt-4 w-full rounded-[15px] border border-black/[0.08] px-4 py-3 text-[13px] focus:border-[#0071E3]/50 focus:outline-none"
              />
            )}

            {active.id === "slack" && (
              <input
                autoFocus
                value={config.connectors.slackChannel}
                onChange={(event) =>
                  onConfigChange((previous) => ({
                    ...previous,
                    connectors: { ...previous.connectors, slackChannel: event.target.value },
                  }))
                }
                placeholder="All channels the app is in (or #brand, #marketing)"
                className="mt-4 w-full rounded-[15px] border border-black/[0.08] px-4 py-3 text-[13px] focus:border-[#0071E3]/50 focus:outline-none"
              />
            )}

            {active.id === "notion" && (
              <input
                autoFocus
                value={config.connectors.notionUrls}
                onChange={(event) =>
                  onConfigChange((previous) => ({
                    ...previous,
                    connectors: { ...previous.connectors, notionUrls: event.target.value },
                  }))
                }
                placeholder="Notion page or database URLs, space-separated"
                className="mt-4 w-full rounded-[15px] border border-black/[0.08] px-4 py-3 text-[13px] focus:border-[#0071E3]/50 focus:outline-none"
              />
            )}

            {active.id === "notion" && (
              <input
                autoFocus
                value={config.connectors.notionUrls}
                onChange={(event) =>
                  onConfigChange((previous) => ({
                    ...previous,
                    connectors: { ...previous.connectors, notionUrls: event.target.value },
                  }))
                }
                placeholder="Notion page or database URLs, space-separated"
                className="mt-4 w-full rounded-[15px] border border-black/[0.08] px-4 py-3 text-[13px] focus:border-[#0071E3]/50 focus:outline-none"
              />
            )}

            {active.id === "canva" && (
              <input
                autoFocus
                value={config.connectors.canvaTarget}
                onChange={(event) =>
                  onConfigChange((previous) => ({
                    ...previous,
                    connectors: { ...previous.connectors, canvaTarget: event.target.value },
                  }))
                }
                placeholder="Optional design URLs or a search (empty: recent designs)"
                className="mt-4 w-full rounded-[15px] border border-black/[0.08] px-4 py-3 text-[13px] focus:border-[#0071E3]/50 focus:outline-none"
              />
            )}

            <button type="button" onClick={() => connect(active.id)} className="apple-pill-primary mt-5 w-full py-3 text-[14px]">
              Continue with {active.name}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
