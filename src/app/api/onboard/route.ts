import { getBrandService, NotImplementedError, type BrandbookImportInput, type OnboardEvent } from "@/brand-service";
import { onboardFallback, type FallbackOnboardOptions } from "@/brand-service/onboard-fallback";
import { getBrandStore } from "@/brand-store";
import {
  brandSlugFromFilename,
  brandSlugFromUrl,
  normalizeWebsiteUrl,
  type StreamOnboardEvent,
} from "@/lib/onboarding-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface JsonOnboardRequest {
  mode?: "website" | "brandbook";
  url?: string;
  brand?: string;
  brandbookUrl?: string;
  research?: boolean;
  researchChannels?: FallbackOnboardOptions["researchChannels"];
  connectors?: string[];
  targets?: Record<string, string>;
}

function encodeSse(event: StreamOnboardEvent): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

async function enrichEvent(brand: string, event: OnboardEvent): Promise<StreamOnboardEvent> {
  if (event.type !== "file") return event;
  try {
    const file = await getBrandStore().readFile(brand, event.path);
    if (file?.content) {
      return { ...event, content: file.content };
    }
  } catch {
    // Store read failed — emit the plain file event.
  }
  return event;
}

/**
 * POST /api/onboard
 * Streams Server-Sent Events (`text/event-stream`) emitting `StreamOnboardEvent` payloads.
 * Accepts JSON (website + sources or brand-book URL) and `multipart/form-data` (PDF brand book upload).
 */
export async function POST(req: Request) {
  const contentType = req.headers.get("content-type") ?? "";
  let mode: "website" | "brandbook" = "website";
  let websiteUrl = "";
  let brand = "";
  let brandbookInput: BrandbookImportInput = {};
  let research = true;
  let researchChannels: FallbackOnboardOptions["researchChannels"] | undefined;
  let connectors: string[] = [];
  let targets: Record<string, string> = {};

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const rawMode = String(form.get("mode") ?? "brandbook");
      mode = rawMode === "website" ? "website" : "brandbook";
      websiteUrl = String(form.get("url") ?? "").trim();
      const bbUrl = String(form.get("brandbookUrl") ?? "").trim();
      const rawBrand = String(form.get("brand") ?? "").trim();
      const file = form.get("file");

      if (bbUrl) {
        brandbookInput.url = normalizeWebsiteUrl(bbUrl);
      }
      if (file instanceof File && file.size > 0) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        brandbookInput.pdf = { name: file.name || "brandbook.pdf", data: bytes };
      }

      if (rawBrand) {
        brand = rawBrand.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
      } else if (websiteUrl) {
        brand = brandSlugFromUrl(websiteUrl);
      } else if (brandbookInput.url) {
        brand = brandSlugFromUrl(brandbookInput.url);
      } else if (brandbookInput.pdf && typeof brandbookInput.pdf !== "string") {
        brand = brandSlugFromFilename(brandbookInput.pdf.name);
      } else {
        brand = "brand";
      }

      const rawOptions = form.get("options");
      if (typeof rawOptions === "string" && rawOptions.trim()) {
        const parsed = JSON.parse(rawOptions) as JsonOnboardRequest;
        research = parsed.research ?? true;
        researchChannels = parsed.researchChannels;
        connectors = parsed.connectors ?? [];
        targets = parsed.targets ?? {};
      }
    } else {
      const body = (await req.json()) as JsonOnboardRequest;
      mode = body.mode === "brandbook" ? "brandbook" : "website";
      websiteUrl = (body.url ?? "").trim();
      const bbUrl = (body.brandbookUrl ?? body.targets?.brandbook ?? "").trim();
      if (bbUrl) {
        brandbookInput.url = normalizeWebsiteUrl(bbUrl);
      }
      research = body.research ?? true;
      researchChannels = body.researchChannels;
      connectors = body.connectors ?? [];
      targets = body.targets ?? {};
      brand =
        body.brand?.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") ||
        (websiteUrl ? brandSlugFromUrl(websiteUrl) : brandbookInput.url ? brandSlugFromUrl(brandbookInput.url) : "brand");
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message || "Invalid onboarding request" }, { status: 400 });
  }

  if (mode === "website" && !websiteUrl) {
    return Response.json({ error: "A website URL is required." }, { status: 400 });
  }
  if (mode === "brandbook" && !brandbookInput.url && !brandbookInput.pdf) {
    return Response.json({ error: "Please provide a brand-book PDF or URL." }, { status: 400 });
  }

  const normalizedUrl = websiteUrl ? normalizeWebsiteUrl(websiteUrl) : "";
  const service = getBrandService();
  const store = getBrandStore();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: StreamOnboardEvent) => {
        try {
          controller.enqueue(encodeSse(ev));
        } catch {
          // Client disconnected
        }
      };

      try {
        // Brand-book import mode (PDF upload and/or brand-book site URL)
        if (mode === "brandbook") {
          send({ type: "log", message: `Starting brand-book import for ${brand}`, source: "brandbook" });
          try {
            for await (const ev of service.importBrandbook(brand, brandbookInput)) {
              send(await enrichEvent(brand, ev));
            }
          } catch (err) {
            send({
              type: "error",
              message: `Brand-book import encountered an issue: ${(err as Error).message}`,
              source: "brandbook",
            });
            // If a brand-book URL was provided, gracefully fall back to website extraction so onboarding still completes.
            if (brandbookInput.url) {
              send({ type: "log", message: `Falling back to direct site analysis for ${brandbookInput.url}`, source: "web" });
              for await (const ev of onboardFallback(store, brand, brandbookInput.url, { research: false, connectors: [] })) {
                send(ev);
              }
            } else {
              send({ type: "done", brand, files: [] });
            }
          }
          controller.close();
          return;
        }

        // Website + connected sources mode
        let ranLiveService = false;
        try {
          for await (const ev of service.onboard(brand, normalizedUrl, { research, connectors, targets })) {
            ranLiveService = true;
            send(await enrichEvent(brand, ev));
          }
        } catch (err) {
          if (err instanceof NotImplementedError && !ranLiveService) {
            // Optional brand-book PDF/URL attached alongside website onboarding
            if (brandbookInput.pdf || brandbookInput.url) {
              send({ type: "log", message: "Importing attached brand book alongside website discovery", source: "brandbook" });
              try {
                for await (const ev of service.importBrandbook(brand, brandbookInput)) {
                  if (ev.type !== "done") send(await enrichEvent(brand, ev));
                }
              } catch (bbErr) {
                send({
                  type: "error",
                  message: `Attached brand book skipped: ${(bbErr as Error).message}`,
                  source: "brandbook",
                });
              }
            }

            for await (const ev of onboardFallback(store, brand, normalizedUrl, {
              research,
              researchChannels,
              connectors,
              targets,
            })) {
              send(ev);
            }
          } else {
            throw err;
          }
        }
      } catch (err) {
        send({ type: "error", message: (err as Error).message || "Onboarding failed", source: "system" });
        send({ type: "done", brand, files: [] });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
