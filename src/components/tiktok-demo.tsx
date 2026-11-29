"use client";

import { useEffect, useRef, useState } from "react";

const labels: Record<string, string> = {
  aikido: "Aikido",
  almedia: "Almedia",
  arbio: "Arbio",
  clickhouse: "ClickHouse",
  "code-berlin": "CODE Berlin",
  cortea: "Cortea",
  deel: "Deel",
  "distil-labs": "Distil Labs",
  f13: "F13",
  gradium: "Gradium",
  make: "Make",
  qontext: "Qontext",
  reonic: "Reonic",
  tavily: "Tavily",
  telli: "Telli",
};

const steps = [
  { tool: "get_brand_context", detail: "Read the approved Brand graph" },
  { tool: "get_skill", detail: "Load social / create-tiktok" },
  { tool: "brand_police", detail: "Run the output preflight" },
];

export function TikTokDemo({ brands }: { brands: string[] }) {
  const [brand, setBrand] = useState(brands[0] ?? "arbio");
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (run === 0) return;
    setReady(false);
    setVisibleSteps(0);
    const timers = steps.map((_, index) => window.setTimeout(() => setVisibleSteps(index + 1), 420 + index * 520));
    timers.push(
      window.setTimeout(() => {
        setReady(true);
        const video = videoRef.current;
        if (video) {
          video.currentTime = 0;
          void video.play().catch(() => undefined);
        }
      }, 2_050),
    );
    return () => timers.forEach(window.clearTimeout);
  }, [run]);

  function selectBrand(nextBrand: string) {
    setBrand(nextBrand);
    setRun(0);
    setReady(false);
    setVisibleSteps(0);
  }

  return (
    <section className="border-t border-[#E9EAEB] bg-[#FAFAFA]">
      <div className="mx-auto max-w-[1280px] px-6 py-20 lg:px-10 lg:py-28">
        <div className="max-w-2xl">
          <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">See the Brand brain at work</p>
          <h2 className="mt-4 text-3xl font-medium tracking-[-0.04em] text-black sm:text-4xl">
            Create something undeniably theirs.
          </h2>
          <p className="mt-4 max-w-xl text-base font-light leading-7 text-[#535862]">
            Choose a Brand. Vibe Check gives the agent its approved context and workflow Skill, then checks the work
            before it ships.
          </p>
        </div>

        <div className="mt-10 grid overflow-hidden rounded-[20px] border border-[#D5D7DA] bg-white shadow-[0_24px_80px_rgba(31,35,43,0.08)] lg:grid-cols-[0.9fr_1.1fr]">
          <div className="border-b border-[#E9EAEB] p-6 sm:p-8 lg:border-b-0 lg:border-r">
            <label htmlFor="demo-brand" className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">
              Brand home
            </label>
            <select
              id="demo-brand"
              value={brand}
              onChange={(event) => selectBrand(event.target.value)}
              className="mt-3 w-full rounded-lg border border-[#D5D7DA] bg-white px-4 py-3 text-sm font-medium outline-none transition focus:border-[#1F232B]"
            >
              {brands.map((item) => (
                <option key={item} value={item}>
                  {labels[item] ?? item}
                </option>
              ))}
            </select>

            <div className="mt-8 border-t border-[#E9EAEB] pt-7">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Agent activity</p>
                <span className="font-mono text-[10px] uppercase text-[#717680]">MCP</span>
              </div>
              <ol className="mt-5 space-y-3">
                {steps.map((step, index) => {
                  const active = index < visibleSteps;
                  return (
                    <li
                      key={step.tool}
                      className={`flex gap-3 rounded-lg border px-4 py-3 transition-all duration-300 ${
                        active ? "border-[#D5D7DA] bg-[#FAFAFA] opacity-100" : "border-[#E9EAEB] opacity-35"
                      }`}
                    >
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          active ? "bg-[#1F232B]" : "bg-[#D5D7DA]"
                        }`}
                      />
                      <div>
                        <p className="font-mono text-[11px] font-medium text-[#1F232B]">{step.tool}</p>
                        <p className="mt-1 text-xs text-[#717680]">{step.detail}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <button
              type="button"
              onClick={() => setRun((value) => value + 1)}
              className="mt-8 inline-flex w-full items-center justify-center gap-3 rounded-lg bg-[#1F232B] px-5 py-3.5 text-sm font-medium text-white transition hover:bg-[#30353F]"
            >
              {run > 0 && !ready ? "Creating with Brand context…" : "Create a TikTok"}
              <span aria-hidden="true">→</span>
            </button>
          </div>

          <div className="relative min-h-[620px] overflow-hidden bg-[#F5F5F5] p-6 sm:p-8">
            <div className="absolute inset-x-0 top-0 h-px bg-[#D5D7DA]" />
            <div className="flex items-center justify-between">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">Agent output</p>
                <p className="mt-2 text-sm font-medium">{labels[brand] ?? brand} / social</p>
              </div>
              <span className="rounded-md border border-[#D5D7DA] bg-white px-2.5 py-1 font-mono text-[10px] uppercase text-[#535862]">
                {ready ? "ready" : run > 0 ? "working" : "waiting"}
              </span>
            </div>

            <div className="mx-auto mt-7 w-full max-w-[286px] overflow-hidden rounded-[18px] border border-black/10 bg-[#1F232B] shadow-[0_28px_70px_rgba(31,35,43,0.18)]">
              <div className="aspect-[9/16]">
                <video
                  key={brand}
                  ref={videoRef}
                  src={`/tiktoks/${brand}-tiktok.mp4`}
                  className={`h-full w-full object-cover transition duration-700 ${ready ? "opacity-100" : "opacity-25"}`}
                  controls={ready}
                  playsInline
                  aria-label={`${labels[brand] ?? brand} TikTok`}
                  preload="metadata"
                />
              </div>
            </div>
            {!ready ? (
              <div className="mt-5 text-center">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#535862]">
                  {run > 0 ? "Grounding the output in approved context" : "Choose a Brand and create"}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
