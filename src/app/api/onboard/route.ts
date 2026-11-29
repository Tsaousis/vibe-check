import { getBrandService, NotImplementedError, type BrandbookImportInput, type OnboardEvent } from "@/brand-service";
import { onboardFallback, type FallbackOnboardOptions } from "@/brand-service/onboard-fallback";
import { readOnboardedFileContent } from "@/brand-service/onboard-summary";
import { isLocalRequest } from "@/lib/local-request";
import {
  brandSlugFromFilename,
  brandSlugFromUrl,
  isValidBrandSlug,
  normalizeWebsiteUrl,
  sanitizeBrandSlug,
  type StreamOnboardEvent,
} from "@/lib/onboarding-helpers";
import { assertPublicHttpUrl } from "@/lib/safe-fetch";
import { requirePermission } from "@/lib/access-control";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Uploaded brand-book PDFs larger than this are refused before being buffered. */
const MAX_PDF_BYTES = 25 * 1024 * 1024;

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

class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function encodeSse(event: StreamOnboardEvent): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string"));
}

function readOptions(raw: unknown) {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as JsonOnboardRequest) : {};
  return {
    research: typeof o.research === "boolean" ? o.research : true,
    researchChannels:
      o.researchChannels && typeof o.researchChannels === "object" ? o.researchChannels : undefined,
    connectors: stringList(o.connectors),
    targets: stringRecord(o.targets),
  };
}

function publicUrl(raw: string): string {
  const url = normalizeWebsiteUrl(raw);
  assertPublicHttpUrl(url);
  return url;
}

async function enrichEvent(brand: string, event: OnboardEvent): Promise<StreamOnboardEvent> {
  if (event.type !== "file") return event;
  const content = await readOnboardedFileContent(brand, event.path);
  return content ? { ...event, content } : event;
}

/**
 * POST /api/onboard
 * Streams Server-Sent Events (`text/event-stream`) emitting `StreamOnboardEvent` payloads.
 * Accepts JSON (website + sources or brand-book URL) and `multipart/form-data` (PDF brand book upload).
 * A run that succeeds ends with a `done` event; a stream that closes without one failed.
 */
export async function POST(req: Request) {
  const access = requirePermission(req, "brand:write");
  if (access.response) return access.response;
  const contentType = req.headers.get("content-type") ?? "";
  let mode: "website" | "brandbook" = "website";
  let websiteUrl = "";
  let rawBrand = "";
  const brandbookInput: BrandbookImportInput = {};
  let options: ReturnType<typeof readOptions>;

  try {
    if (contentType.includes("multipart/form-data")) {
      const declared = Number(req.headers.get("content-length") ?? 0);
      if (declared > MAX_PDF_BYTES + 1024 * 1024) {
        throw new RequestError(`Brand-book uploads are limited to ${MAX_PDF_BYTES / 1024 / 1024} MB.`, 413);
      }
      const form = await req.formData();
      mode = str(form.get("mode") ?? "brandbook") === "website" ? "website" : "brandbook";
      websiteUrl = str(form.get("url"));
      rawBrand = str(form.get("brand"));
      const bbUrl = str(form.get("brandbookUrl"));
      if (bbUrl) brandbookInput.url = publicUrl(bbUrl);
      const file = form.get("file");
      if (file instanceof File && file.size > 0) {
        if (file.size > MAX_PDF_BYTES) {
          throw new RequestError(`Brand-book uploads are limited to ${MAX_PDF_BYTES / 1024 / 1024} MB.`, 413);
        }
        brandbookInput.pdf = { name: file.name || "brandbook.pdf", data: new Uint8Array(await file.arrayBuffer()) };
      }
      const rawOptions = form.get("options");
      options = readOptions(typeof rawOptions === "string" && rawOptions.trim() ? JSON.parse(rawOptions) : {});
    } else {
      const parsed: unknown = await req.json();
      const body = (parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
      mode = body.mode === "brandbook" ? "brandbook" : "website";
      websiteUrl = str(body.url);
      rawBrand = str(body.brand);
      options = readOptions(body);
      const bbUrl = str(body.brandbookUrl) || str(options.targets.brandbook);
      if (bbUrl) brandbookInput.url = publicUrl(bbUrl);
    }
  } catch (e) {
    const status = e instanceof RequestError ? e.status : 400;
    return Response.json({ error: (e as Error).message || "Invalid onboarding request" }, { status });
  }

  const connectorOnly = options.connectors.length === 1 && ["figma", "notion", "canva"].includes(options.connectors[0]);
  if (mode === "website" && !websiteUrl && !connectorOnly) {
    return Response.json({ error: "A website URL is required." }, { status: 400 });
  }
  if (mode === "brandbook" && !brandbookInput.url && !brandbookInput.pdf) {
    return Response.json({ error: "Please provide a brand-book PDF or URL." }, { status: 400 });
  }

  let normalizedUrl = "";
  try {
    if (websiteUrl) normalizedUrl = publicUrl(websiteUrl);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }

  const brand =
    sanitizeBrandSlug(rawBrand) ||
    (normalizedUrl
      ? brandSlugFromUrl(normalizedUrl)
      : brandbookInput.url
        ? brandSlugFromUrl(brandbookInput.url)
        : brandbookInput.pdf && typeof brandbookInput.pdf !== "string"
          ? brandSlugFromFilename(brandbookInput.pdf.name)
          : "brand");
  if (!isValidBrandSlug(brand)) {
    return Response.json({ error: `Invalid brand id: ${brand}` }, { status: 400 });
  }

  const { research, researchChannels, connectors, targets } = options;
  // The Figma connector reads with the server's FIGMA_TOKEN: only the local app may use it, not tunnel visitors.
  if (connectors.includes("figma") && !isLocalRequest(req)) {
    return Response.json({ error: "Figma import is only available from the local app (http://localhost)." }, { status: 403 });
  }
  // Same for Notion: it reads with the server's NOTION_TOKEN.
  if (connectors.includes("notion") && !isLocalRequest(req)) {
    return Response.json({ error: "Notion import is only available from the local app (http://localhost)." }, { status: 403 });
  }
  if (connectors.includes("canva") && !isLocalRequest(req)) {
    return Response.json({ error: "Canva import is only available from the local app (http://localhost)." }, { status: 403 });
  }

  const service = getBrandService();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });
  const signal = abort.signal;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: StreamOnboardEvent) => {
        if (signal.aborted) return;
        try {
          controller.enqueue(encodeSse(ev));
        } catch {
          abort.abort();
        }
      };
      /** Paths written in this run by the brand book or Figma; the website fallback never overwrites them. */
      const importedPaths = new Set<string>();

      /** Streams a brand-book import; returns false if it failed. */
      const importBrandbook = async (forwardDone: boolean): Promise<boolean> => {
        try {
          for await (const ev of service.importBrandbook(brand, brandbookInput)) {
            if (signal.aborted) return true;
            if (ev.type === "file") importedPaths.add(ev.path);
            if (ev.type !== "done" || forwardDone) send(await enrichEvent(brand, ev));
          }
          return true;
        } catch (err) {
          send({ type: "error", message: `Brand-book import failed: ${(err as Error).message}`, source: "brandbook" });
          return false;
        }
      };

      try {
        if (mode === "brandbook") {
          send({ type: "log", message: `Starting brand-book import for ${brand}`, source: "brandbook" });
          const ok = await importBrandbook(true);
          // If a brand-book URL was provided, fall back to direct site analysis so onboarding still completes.
          if (!ok && brandbookInput.url && !signal.aborted) {
            send({ type: "log", message: `Falling back to direct site analysis for ${brandbookInput.url}`, source: "web" });
            for await (const ev of onboardFallback(brand, brandbookInput.url, {
              research: true,
              researchChannels: { website: true },
              connectors: [],
              signal,
            })) {
              send(ev);
            }
          }
          return;
        }

        // Website + connected sources: an attached brand book is imported first, whichever onboarding path runs.
        if (brandbookInput.pdf || brandbookInput.url) {
          send({ type: "log", message: "Importing attached brand book alongside website discovery", source: "brandbook" });
          await importBrandbook(false);
        }
        if (signal.aborted) return;

        let ranLiveService = false;
        try {
          for await (const ev of service.onboard(brand, normalizedUrl, { research, researchChannels, connectors, targets })) {
            if (signal.aborted) return;
            ranLiveService = true;
            send(await enrichEvent(brand, ev));
          }
        } catch (err) {
          if (!(err instanceof NotImplementedError) || ranLiveService) throw err;
          for await (const ev of onboardFallback(brand, normalizedUrl, {
            research,
            researchChannels,
            connectors,
            targets,
            protectedPaths: importedPaths,
            signal,
          })) {
            send(ev);
          }
        }
      } catch (err) {
        send({ type: "error", message: (err as Error).message || "Onboarding failed", source: "system" });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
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
