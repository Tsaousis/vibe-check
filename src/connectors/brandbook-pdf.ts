import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import type { RawSource } from "@/domain";
import { getHttp, type HttpGet } from "./http";
import type { Connector } from "./types";

export interface BrandbookPdfOptions {
  /** Uploaded PDF bytes; when set, `target` is only used as the file name. */
  data?: Uint8Array;
  /** Display name used in Source tags, defaults to the target's file name. */
  name?: string;
}

/** Page id used in `[src: brandbook:<page>]` tags, e.g. "make-brand-guidelines.pdf#p5". */
export function pdfPageId(name: string, page: number): string {
  return `${name}#p${page}`;
}

async function loadPdf(target: string, http: HttpGet): Promise<Uint8Array> {
  if (!/^https?:\/\//i.test(target)) throw new Error(`PDF must be an http(s) URL or uploaded bytes (options.data), got "${target}"`);
  const res = await http(target);
  if (res.status >= 400) throw new Error(`PDF download failed (${res.status}): ${target}`);
  return new Uint8Array(res.body);
}

/**
 * Brand-book PDF import: one RawSource per page (text), plus the PDF itself as a RawAsset on
 * the first page. Accepts an http(s) URL or uploaded bytes (`options.data`); never reads local paths.
 */
export function createBrandbookPdfConnector(http: () => HttpGet = getHttp): Connector {
  return {
    id: "brandbook-pdf",
    kind: "pdf",
    label: "Brand book (PDF)",
    available: true,
    async fetch({ brand, target, options }, log) {
      const opts = (options ?? {}) as BrandbookPdfOptions;
      const name = opts.name ?? path.basename(new URL(target, "file:///").pathname);
      const data = opts.data ?? (await loadPdf(target, http()));
      const bytes = new Uint8Array(data);
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      log?.(`read ${name}: ${totalPages} pages`);
      const fetched_at = new Date().toISOString();
      return text.map((pageText, i) => ({
        brand,
        kind: "pdf" as const,
        url: pdfPageId(name, i + 1),
        fetched_at,
        text: pageText.trim(),
        assets: i === 0 ? [{ url: /^https?:/.test(target) ? target : `upload:${name}`, contentType: "application/pdf", alt: name }] : [],
      })) satisfies RawSource[];
    },
  };
}

export const brandbookPdfConnector = createBrandbookPdfConnector();
