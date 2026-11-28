import type { PoliceContent, PoliceKind } from "@/intel/types";
import type { PoliceInput } from "./police";

const KINDS: PoliceKind[] = ["tiktok", "linkedin", "instagram", "text", "image", "video"];

/**
 * MCP tool definition for `brand_police` (VIB-9 registers it and calls `police`).
 * Flat arguments: exactly one of text / images / path / url / scene.
 */
export const brandPoliceTool = {
  name: "brand_police",
  description:
    "Check content against this Brand before returning anything public. Returns {score 0-100, verdict: pass | needs_human | fail, " +
    "issues: [{rule, path, source, severity, fix}]}. Apply every fix and call again until the verdict is pass. " +
    "Send exactly one of: text (posts, captions, copy), images (base64), path (local PNG/JPEG/MP4 file), url (https image or MP4) or scene (a scene spec, e.g. Remotion props).",
  inputSchema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: KINDS },
      text: { type: "string" },
      images: {
        type: "array",
        items: {
          type: "object",
          properties: { base64: { type: "string" }, mime: { type: "string" } },
          required: ["base64", "mime"],
        },
      },
      path: { type: "string", description: "Absolute path to a local image or video file" },
      url: { type: "string", description: "https URL of an image or video" },
      scene: { type: "object", description: "Scene spec: scenes with start (s) or from (frames), text/caption, fontFamily, colours" },
    },
    required: ["kind"],
  },
} as const;

export interface BrandPoliceArgs {
  kind: PoliceKind;
  text?: string;
  images?: { base64: string; mime: string }[];
  path?: string;
  url?: string;
  scene?: unknown;
}

export function toPoliceInput(args: BrandPoliceArgs, client?: string): PoliceInput {
  if (!KINDS.includes(args.kind)) throw new Error(`brand_police: kind must be one of ${KINDS.join(", ")}`);
  const given: PoliceContent[] = [
    ...(args.text !== undefined ? [{ type: "text" as const, text: args.text }] : []),
    ...(args.images ? [{ type: "images" as const, images: args.images }] : []),
    ...(args.path ? [{ type: "file" as const, path: args.path }] : []),
    ...(args.url ? [{ type: "url" as const, url: args.url }] : []),
    ...(args.scene !== undefined ? [{ type: "scene" as const, spec: args.scene }] : []),
  ];
  if (given.length !== 1) throw new Error("brand_police: send exactly one of text, images, path, url or scene");
  return { kind: args.kind, content: given[0], client };
}
