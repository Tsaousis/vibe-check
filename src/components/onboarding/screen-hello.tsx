"use client";

import { useRef, useState } from "react";
import { normalizeWebsiteUrl } from "@/lib/onboarding-helpers";

interface ScreenHelloProps {
  initialUrl: string;
  initialMode: "website" | "brandbook";
  initialBrandbookUrl: string;
  initialBrandbookFile: File | null;
  onContinueWebsite: (normalizedUrl: string) => void;
  onStartBrandbook: (input: { url: string; file: File | null; brandOverride?: string }) => void;
}

/** Screen 1a: Hello — single-idea Apple hero for website URL or brand-book upload/URL. */
export function ScreenHello({
  initialUrl,
  initialMode,
  initialBrandbookUrl,
  initialBrandbookFile,
  onContinueWebsite,
  onStartBrandbook,
}: ScreenHelloProps) {
  const [mode, setMode] = useState<"website" | "brandbook">(initialMode);
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [brandbookUrl, setBrandbookUrl] = useState(initialBrandbookUrl);
  const [pdfFile, setPdfFile] = useState<File | null>(initialBrandbookFile);
  const [brandOverride, setBrandOverride] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleWebsiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const normalized = normalizeWebsiteUrl(urlInput);
      onContinueWebsite(normalized);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleBrandbookSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let normalizedBb = "";
    if (brandbookUrl.trim()) {
      try {
        normalizedBb = normalizeWebsiteUrl(brandbookUrl);
      } catch (err) {
        setError((err as Error).message);
        return;
      }
    }
    if (!pdfFile && !normalizedBb) {
      setError("Drop a PDF brand book or enter a brand-book URL (for example, brand.telli.com).");
      return;
    }
    onStartBrandbook({
      url: normalizedBb,
      file: pdfFile,
      brandOverride: brandOverride.trim() || undefined,
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    if (!dropped.name.toLowerCase().endsWith(".pdf") && dropped.type !== "application/pdf") {
      setError("Please drop a .pdf file.");
      return;
    }
    setError(null);
    setPdfFile(dropped);
  };

  return (
    <section className="animate-apple-screen mx-auto flex min-h-[calc(100vh-112px)] max-w-4xl flex-col items-center justify-center px-6 py-12 text-center">
      <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/80 px-3.5 py-1 text-[12.5px] font-medium text-[#6E6E73] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#0071E3]" />
        <span>Brand home onboarding</span>
      </div>

      <h1 className="mt-6 text-5xl font-semibold tracking-[-0.042em] text-[#1D1D1F] sm:text-[68px] sm:leading-[1.03]">
        Let’s meet your brand.
      </h1>

      <p className="mt-5 max-w-xl text-lg leading-relaxed text-[#6E6E73] sm:text-[21px] sm:leading-[1.42]">
        {mode === "website"
          ? "Give us your website. In about a minute we’ll build a sourced Brand home every AI agent reads before making anything public."
          : "Upload your brand book PDF or point us at your guidelines site. Every documented decision carries over with high Confidence."}
      </p>

      {mode === "website" ? (
        <div className="mt-10 w-full max-w-[600px]">
          <form
            onSubmit={handleWebsiteSubmit}
            className="apple-glass flex items-center gap-2 rounded-full p-2 pl-5 transition-shadow focus-within:border-[#0071E3]/45 focus-within:ring-4 focus-within:ring-[#0071E3]/12"
          >
            <svg
              aria-hidden="true"
              className="h-5 w-5 shrink-0 text-[#86868B]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
            </svg>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="qontext.ai"
              autoFocus
              autoComplete="url"
              spellCheck={false}
              aria-label="Website URL"
              className="min-w-0 flex-1 bg-transparent py-2.5 text-[17px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:outline-none"
            />
            <button type="submit" className="apple-pill-primary shrink-0 px-7 py-3 text-[15.5px]">
              Continue
            </button>
          </form>

          {error && <p className="mt-3 text-[13.5px] font-medium text-[#D70015]">{error}</p>}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[13.5px] text-[#86868B]">
            <button
              type="button"
              onClick={() => {
                setUrlInput("qontext.ai");
                setError(null);
              }}
              className="rounded-full border border-black/[0.06] bg-white/75 px-3 py-1 text-[12.5px] text-[#6E6E73] transition-colors hover:border-black/[0.15] hover:text-[#1D1D1F]"
            >
              Try <span className="font-medium text-[#1D1D1F]">qontext.ai</span>
            </button>
            <span aria-hidden="true" className="text-black/15">
              ·
            </span>
            <button
              type="button"
              onClick={() => {
                setMode("brandbook");
                setError(null);
              }}
              className="font-medium text-[#0071E3] transition-colors hover:text-[#0077ED] hover:underline"
            >
              No website? Upload a brand book instead
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleBrandbookSubmit} className="animate-apple-pop apple-glass mt-9 w-full max-w-[560px] rounded-[28px] p-6 text-left sm:p-7">
          {/* PDF Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-[20px] border border-dashed px-6 py-7 text-center transition-all ${
              isDragging
                ? "border-[#0071E3] bg-[#0071E3]/[0.06]"
                : pdfFile
                  ? "border-[#34C759]/50 bg-[#34C759]/[0.05]"
                  : "border-black/[0.14] bg-[#FBFBFD] hover:border-[#0071E3]/60 hover:bg-white"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const chosen = e.target.files?.[0] ?? null;
                setPdfFile(chosen);
                setError(null);
              }}
            />

            {pdfFile ? (
              <div className="flex flex-col items-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#34C759]/15 text-[#248A3D]">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <p className="mt-2.5 text-[15px] font-semibold text-[#1D1D1F]">{pdfFile.name}</p>
                <p className="mt-0.5 text-[12.5px] text-[#6E6E73]">
                  {(pdfFile.size / 1024 / 1024).toFixed(2)} MB · PDF ready
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPdfFile(null);
                  }}
                  className="mt-2 text-[12.5px] font-medium text-[#6E6E73] hover:text-[#D70015]"
                >
                  Remove file
                </button>
              </div>
            ) : (
              <>
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-black/[0.04] text-[#1D1D1F]">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v1a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-1" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <p className="mt-3 text-[15px] font-medium text-[#1D1D1F]">Drop your brand book PDF here</p>
                <p className="mt-1 text-[13px] text-[#86868B]">or click to choose a .pdf file from your Mac or PC</p>
              </>
            )}
          </div>

          <div className="my-5 flex items-center gap-3 text-[12px] font-medium uppercase tracking-wider text-[#A1A1A6]">
            <span className="h-px flex-1 bg-black/[0.06]" />
            <span>or paste a brand-book URL</span>
            <span className="h-px flex-1 bg-black/[0.06]" />
          </div>

          <div className="space-y-3">
            <input
              type="text"
              value={brandbookUrl}
              onChange={(e) => {
                setBrandbookUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="brand.telli.com"
              spellCheck={false}
              aria-label="Brand book URL"
              className="w-full rounded-2xl border border-black/[0.09] bg-white px-4 py-3 text-[15px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none focus:ring-4 focus:ring-[#0071E3]/12"
            />
            <input
              type="text"
              value={brandOverride}
              onChange={(e) => setBrandOverride(e.target.value)}
              placeholder="Brand name (optional — inferred automatically)"
              aria-label="Brand name"
              className="w-full rounded-2xl border border-black/[0.08] bg-white/80 px-4 py-2.5 text-[14px] text-[#1D1D1F] placeholder:text-[#A1A1A6] focus:border-[#0071E3] focus:outline-none focus:ring-4 focus:ring-[#0071E3]/12"
            />
          </div>

          {error && <p className="mt-3 text-[13px] font-medium text-[#D70015]">{error}</p>}

          <div className="mt-6 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => {
                setMode("website");
                setError(null);
              }}
              className="text-[14px] font-medium text-[#6E6E73] transition-colors hover:text-[#1D1D1F]"
            >
              ← Use a website URL instead
            </button>
            <button type="submit" className="apple-pill-primary px-6 py-2.5 text-[15px]">
              Import brand book
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
