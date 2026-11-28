import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { PoliceContent } from "@/intel/types";
import { assertPublic } from "@/intel/connectors/fetcher";
import { rgbToHex, rgbToLab, deltaE2000, type Rgb } from "./color";

const run = promisify(execFile);

/** One still the checks look at: an image, or a frame sampled from a video. */
export interface Frame {
  label: string; // "image 1", "frame 3 (4.2 s)"
  atSeconds?: number;
  jpeg: Buffer; // downscaled, sent to the vision and judge tasks
  rgb: { data: Buffer; width: number; height: number }; // small raw RGB, for colour analysis
}

export interface MediaOptions {
  /** How many frames to sample from a video (spec: about six). */
  videoFrames?: number;
  maxBytes?: number;
  timeoutMs?: number;
  /** Local paths must resolve inside one of these folders. Defaults to `BRAND_POLICE_FILE_ROOTS` (`:`-separated), else `data/assets`. */
  fileRoots?: string[];
  /** Checks every URL hop before it is fetched. Defaults to allowing public addresses only. */
  assertUrl?: (url: string) => Promise<void>;
  ffmpegPath?: string;
  ffprobePath?: string;
  fetch?: typeof fetch;
}

const IMAGE_EXT = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"];
const VIDEO_EXT = [".mp4", ".mov", ".m4v", ".webm"];

type Sniffed = "image" | "video" | null;

export function sniff(bytes: Uint8Array): Sniffed {
  const b = Buffer.from(bytes.subarray(0, 16));
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image";
  if (b.subarray(0, 3).toString("latin1") === "GIF") return "image";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image";
  if (b.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = b.subarray(8, 12).toString("latin1");
    return /^(avif|avis|heic|mif1)$/.test(brand) ? "image" : "video";
  }
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video";
  return null;
}

async function toFrame(bytes: Buffer, label: string, atSeconds?: number): Promise<Frame> {
  const img = sharp(bytes, { animated: false }).rotate();
  const jpeg = await img.clone().resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  const { data, info } = await img.clone().resize(48, 48, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { label, atSeconds, jpeg, rgb: { data, width: info.width, height: info.height } };
}

async function videoFrames(bytes: Buffer, o: MediaOptions): Promise<Frame[]> {
  const dir = await mkdtemp(join(tmpdir(), "brand-police-"));
  const file = join(dir, "input");
  try {
    await writeFile(file, bytes);
    const ffprobe = o.ffprobePath ?? process.env.FFPROBE_PATH ?? "ffprobe";
    const ffmpeg = o.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg";
    const { stdout } = await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
    const duration = Number(stdout.trim());
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("brand-police: could not read the video's duration");
    const n = o.videoFrames ?? 6;
    const frames: Frame[] = [];
    for (let i = 0; i < n; i++) {
      // Sample at the start (hook), then evenly through the video.
      const t = i === 0 ? Math.min(0.5, duration / (2 * n)) : ((i + 0.5) / n) * duration;
      const { stdout: png } = await run(
        ffmpeg,
        ["-v", "error", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
        { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
      );
      if (png.length) frames.push(await toFrame(png, `frame ${frames.length + 1} (${t.toFixed(1)} s)`, t));
    }
    if (!frames.length) throw new Error("brand-police: no frames could be extracted from the video");
    return frames;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function bytesToFrames(bytes: Buffer, label: string, o: MediaOptions): Promise<{ frames: Frame[]; media: "image" | "video" }> {
  const type = sniff(bytes);
  if (type === "image") return { frames: [await toFrame(bytes, label)], media: "image" };
  if (type === "video") return { frames: await videoFrames(bytes, o), media: "video" };
  throw new Error("brand-police: unsupported media; send PNG, JPEG, WebP, GIF, MP4, MOV or WebM");
}

async function readLocal(path: string, o: MediaOptions, maxBytes: number): Promise<Buffer> {
  const ext = extname(path).toLowerCase();
  if (![...IMAGE_EXT, ...VIDEO_EXT].includes(ext)) throw new Error(`brand-police: unsupported file type "${ext}"`);
  const configured = o.fileRoots ?? process.env.BRAND_POLICE_FILE_ROOTS?.split(":").filter(Boolean);
  const roots = configured?.length ? configured : [resolve("data/assets")];
  const abs = await realpath(resolve(path)).catch(() => {
    throw new Error("brand-police: file not found");
  });
  const real = await Promise.all(roots.map((r) => realpath(resolve(r)).catch(() => null)));
  if (!real.some((r) => r && (abs === r || abs.startsWith(r + sep)))) throw new Error("brand-police: file is outside the allowed folders");
  const s = await stat(abs);
  if (!s.isFile()) throw new Error("brand-police: not a file");
  if (s.size > maxBytes) throw new Error(`brand-police: file is larger than ${maxBytes} bytes`);
  return readFile(abs);
}

async function download(url: string, o: MediaOptions, maxBytes: number): Promise<Buffer> {
  const signal = AbortSignal.timeout(o.timeoutMs ?? 20_000);
  const check = o.assertUrl ?? assertPublic;
  let current = url;
  let res: Response;
  for (let hop = 0; ; hop++) {
    if (new URL(current).protocol !== "https:")
      throw new Error(hop ? "brand-police: redirected away from https" : "brand-police: only https URLs are accepted");
    await check(current).catch((e: Error) => {
      throw new Error(`brand-police: URL not allowed (${e.message})`);
    });
    res = await (o.fetch ?? fetch)(current, { signal, redirect: "manual" });
    const next = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !next) break;
    if (hop >= 5) throw new Error("brand-police: too many redirects");
    await res.body?.cancel();
    current = new URL(next, current).toString();
  }
  if (!res.ok || !res.body) throw new Error(`brand-police: download failed (${res.status})`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new Error(`brand-police: download is larger than ${maxBytes} bytes`);
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(`brand-police: download is larger than ${maxBytes} bytes`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** Turns image/file/URL content into Frames. Text and scene specs have no frames. */
export async function loadFrames(
  content: Extract<PoliceContent, { type: "images" | "file" | "url" }>,
  o: MediaOptions = {},
): Promise<{ frames: Frame[]; media: "image" | "video" }> {
  const maxBytes = o.maxBytes ?? 100 * 1024 * 1024;
  if (content.type === "images") {
    if (!content.images.length) throw new Error("brand-police: no images given");
    const frames: Frame[] = [];
    for (const [i, img] of content.images.entries()) {
      const bytes = Buffer.from(img.base64.replace(/^data:[^;]+;base64,/, ""), "base64");
      const loaded = await bytesToFrames(bytes, `image ${i + 1}`, o);
      frames.push(...loaded.frames);
    }
    return { frames, media: "image" };
  }
  const bytes = content.type === "file" ? await readLocal(content.path, o, maxBytes) : await download(content.url, o, maxBytes);
  return bytesToFrames(bytes, "image", o);
}

/**
 * Large flat areas of colour in a Frame (backgrounds, cards, type), as opposed to the
 * scattered colours of a photo. Only these are held to the palette.
 */
export function dominantColors(frame: Frame, minShare = 0.12): { rgb: Rgb; share: number }[] {
  const { data } = frame.rgb;
  const total = data.length / 3;
  const buckets = new Map<number, { sum: [number, number, number]; n: number }>();
  for (let i = 0; i < data.length; i += 3) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = buckets.get(key) ?? { sum: [0, 0, 0], n: 0 };
    b.sum[0] += data[i];
    b.sum[1] += data[i + 1];
    b.sum[2] += data[i + 2];
    b.n++;
    buckets.set(key, b);
  }
  // Merge perceptually identical buckets so one flat colour split across a bucket edge still counts once.
  const clusters: { rgb: Rgb; n: number }[] = [];
  for (const b of [...buckets.values()].sort((x, y) => y.n - x.n)) {
    const rgb = b.sum.map((s) => s / b.n) as Rgb;
    const lab = rgbToLab(rgb);
    const hit = clusters.find((c) => deltaE2000(rgbToLab(c.rgb), lab) < 4);
    if (hit) hit.n += b.n;
    else clusters.push({ rgb, n: b.n });
  }
  return clusters.filter((c) => c.n / total >= minShare).map((c) => ({ rgb: c.rgb, share: c.n / total }));
}

export { rgbToHex };
