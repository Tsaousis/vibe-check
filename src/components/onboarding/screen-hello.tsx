"use client";

import { useRef, useState } from "react";
import { normalizeWebsiteUrl } from "@/lib/onboarding-helpers";

interface ScreenHelloProps {
  initialFiles: File[];
  initialWebsiteUrl: string;
  onContinue: (input: { files: File[]; websiteUrl: string }) => void;
}

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = [
  "zip",
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "svg",
  "mp4",
  "mov",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "ttf",
  "otf",
  "woff",
  "woff2",
];

function fileExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function dedupeFiles(files: File[]): File[] {
  return [...new Map(files.map((file) => [`${file.name}:${file.size}:${file.lastModified}`, file])).values()];
}

export function ScreenHello({ initialFiles, initialWebsiteUrl, onContinue }: ScreenHelloProps) {
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [websiteUrl, setWebsiteUrl] = useState(initialWebsiteUrl.replace(/^https?:\/\//i, ""));
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addFiles = (incoming: File[]) => {
    const supported = incoming.filter((file) => ACCEPTED_EXTENSIONS.includes(fileExtension(file.name)));
    const next = dedupeFiles([...files, ...supported]);
    const total = next.reduce((sum, file) => sum + file.size, 0);
    if (total > MAX_UPLOAD_BYTES) {
      setError("Keep this first upload under 100 MB. You can connect larger libraries after onboarding.");
      return;
    }
    if (!supported.length) {
      setError("Add a ZIP, PDF, image, video, document, presentation, or font file.");
      return;
    }
    setFiles(next);
    setError(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!files.length && !websiteUrl.trim()) {
      setError("Add your brand files or paste your website to continue.");
      return;
    }
    let normalizedUrl = "";
    if (websiteUrl.trim()) {
      try {
        normalizedUrl = normalizeWebsiteUrl(websiteUrl);
      } catch (caught) {
        setError((caught as Error).message);
        return;
      }
    }
    onContinue({ files, websiteUrl: normalizedUrl });
  };

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);

  return (
    <section className="animate-apple-screen mx-auto flex min-h-[calc(100vh-112px)] max-w-5xl flex-col items-center px-6 pb-14 pt-10 text-center sm:pt-14">
      <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.06] bg-white/80 px-3.5 py-1 text-[12.5px] font-medium text-[#535862] shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#34C759]" />
        <span>About two minutes</span>
      </div>

      <h1 className="mt-6 max-w-4xl text-5xl font-semibold tracking-[-0.048em] text-[#1F232B] sm:text-[68px] sm:leading-[1.02]">
        Bring everything that feels like you.
      </h1>

      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-[#535862] sm:text-[20px] sm:leading-[1.45]">
        Drop your brand folder, ZIP, or a handful of files. Messy is fine. We&rsquo;ll sort the logos, guidelines,
        imagery, fonts, and examples into one Brand home.
      </p>

      <form onSubmit={submit} className="mt-9 w-full max-w-[760px]">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            addFiles(Array.from(event.dataTransfer.files));
          }}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`group relative overflow-hidden rounded-[32px] border-2 border-dashed px-7 py-10 transition-all sm:px-10 sm:py-12 ${
            isDragging
              ? "scale-[1.01] border-[#0099FF] bg-[#0099FF]/[0.06] shadow-[0_20px_50px_rgba(0,153,255,0.12)]"
              : files.length
                ? "border-[#34C759]/45 bg-white shadow-[0_18px_55px_rgba(0,0,0,0.06)]"
                : "border-black/[0.13] bg-white/75 shadow-[0_18px_55px_rgba(0,0,0,0.045)] hover:border-[#0099FF]/55 hover:bg-white"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS.map((extension) => `.${extension}`).join(",")}
            className="hidden"
            onChange={(event) => addFiles(Array.from(event.target.files ?? []))}
          />

          <div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
            <div className="absolute -right-12 -top-20 h-56 w-56 rounded-full bg-[#0099FF]/[0.055] blur-3xl" />
            <div className="absolute -bottom-24 -left-14 h-52 w-52 rounded-full bg-[#AF52DE]/[0.05] blur-3xl" />
          </div>

          {!files.length ? (
            <div className="relative flex flex-col items-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-[20px] bg-[#1F232B] text-white shadow-[0_10px_24px_rgba(0,0,0,0.16)]">
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 13.5v3.25A3.25 3.25 0 0 0 8.25 20h7.5A3.25 3.25 0 0 0 19 16.75V13.5" strokeLinecap="round" />
                </svg>
              </span>
              <p className="mt-5 text-[20px] font-semibold tracking-[-0.025em] text-[#1F232B]">
                Drop your brand folder here
              </p>
              <p className="mt-1.5 text-[14.5px] text-[#535862]">or click to choose files from your computer</p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {["ZIP", "PDF", "Images", "Fonts", "Video", "Docs"].map((type) => (
                  <span key={type} className="rounded-full bg-black/[0.045] px-3 py-1 text-[11.5px] font-medium text-[#535862]">
                    {type}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="relative text-left">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[16px] bg-[#34C759]/12 text-[#248A3D]">
                    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="m5 12.5 4.2 4.2L19 7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <div>
                    <p className="text-[17px] font-semibold tracking-[-0.015em] text-[#1F232B]">
                      {files.length} {files.length === 1 ? "file" : "files"} ready
                    </p>
                    <p className="text-[12.5px] text-[#535862]">{formatBytes(totalBytes)} total</p>
                  </div>
                </div>
                <span className="rounded-full border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] font-medium text-[#1F232B]">
                  Add more
                </span>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {files.slice(0, 6).map((file) => (
                  <div key={`${file.name}:${file.size}`} className="flex min-w-0 items-center gap-3 rounded-[16px] bg-[#F5F5F5] px-3.5 py-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white text-[10px] font-bold uppercase text-[#535862] shadow-sm">
                      {fileExtension(file.name).slice(0, 4) || "file"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-[#1F232B]">{file.name}</p>
                      <p className="text-[11px] text-[#535862]">{formatBytes(file.size)}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setFiles((current) => current.filter((candidate) => candidate !== file));
                      }}
                      className="pointer-events-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#535862] hover:bg-black/[0.06] hover:text-[#1F232B]"
                    >
                      ×
                    </button>
                  </div>
                ))}
                {files.length > 6 && (
                  <div className="flex items-center justify-center rounded-[16px] bg-[#F5F5F5] px-3 py-3 text-[12px] font-medium text-[#535862]">
                    +{files.length - 6} more files
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="mx-auto mt-6 flex max-w-[600px] items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A4A7AE]">
          <span className="h-px flex-1 bg-black/[0.08]" />
          <span>Or add your website</span>
          <span className="h-px flex-1 bg-black/[0.08]" />
        </div>

        <div className="mx-auto mt-4 flex max-w-[600px] items-center rounded-2xl border border-black/[0.075] bg-white/80 px-4 transition focus-within:border-[#0099FF]/50 focus-within:ring-4 focus-within:ring-[#0099FF]/10">
          <span className="text-[13px] text-[#535862]">https://</span>
          <input
            value={websiteUrl}
            onChange={(event) => {
              setWebsiteUrl(event.target.value.replace(/^https?:\/\//i, ""));
              setError(null);
            }}
            placeholder="yourcompany.com"
            autoComplete="url"
            spellCheck={false}
            aria-label="Brand website"
            className="min-w-0 flex-1 bg-transparent py-3 text-[14px] text-[#1F232B] placeholder:text-[#A4A7AE] focus:outline-none"
          />
        </div>

        {error && <p className="mt-3 text-[13.5px] font-medium text-[#D70015]">{error}</p>}

        <button
          type="submit"
          disabled={!files.length && !websiteUrl.trim()}
          className="apple-pill-primary mt-6 px-8 py-3 text-[15.5px]"
        >
          Continue
        </button>

        <p className="mt-4 text-[12px] text-[#535862]">
          Your files stay private. You choose every additional Source on the next step.
        </p>
      </form>
    </section>
  );
}
