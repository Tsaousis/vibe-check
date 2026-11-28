import { z } from "zod";
import type { PoliceContent } from "@/domain";
import { defineTool, errorText, text } from "../types";

const KINDS = ["tiktok", "linkedin", "instagram", "text", "image", "video"] as const;

export const brandPoliceTool = defineTool({
  name: "brand_police",
  title: "Check content against this Brand",
  description:
    "Check content against this Brand before returning anything public. Returns {score 0-100, verdict: pass | needs_human | fail, issues: [{rule, path, source, severity, fix}]}. " +
    "Apply every fix and call again until the verdict is pass. Send exactly one of: text (posts, captions, copy), image_base64 + mime_type, path (local PNG/JPEG/MP4 file), url (https image or MP4) or scene (scene spec, e.g. Remotion props).",
  inputSchema: {
    kind: z.enum(KINDS).describe("tiktok | linkedin | instagram | text | image | video"),
    text: z.string().optional().describe("Post, caption or script text"),
    image_base64: z.string().optional().describe("Base64 image (PNG/JPEG/WebP)"),
    mime_type: z.string().optional().describe("MIME type of image_base64, e.g. image/png"),
    path: z.string().optional().describe("Local PNG/JPEG/MP4 file path"),
    url: z.string().url().optional().describe("https URL of an image or MP4"),
    scene: z.record(z.string(), z.unknown()).optional().describe("Scene spec, e.g. Remotion props"),
  },
  async handler(args, { brand, service, client }) {
    const given: PoliceContent[] = [
      ...(args.text !== undefined ? [{ type: "text" as const, text: args.text }] : []),
      ...(args.image_base64 ? [{ type: "image_base64" as const, data: args.image_base64, mimeType: args.mime_type ?? "image/png" }] : []),
      ...(args.path ? [{ type: "file" as const, path: args.path }] : []),
      ...(args.url ? [{ type: "url" as const, url: args.url }] : []),
      ...(args.scene ? [{ type: "scene_spec" as const, spec: args.scene }] : []),
    ];
    if (given.length !== 1) {
      return { result: errorText("brand_police: send exactly one of text, image_base64, path, url or scene."), summary: "bad input" };
    }
    const v = await service.police(brand, args.kind, given[0], { client, log: false });
    const nHard = v.issues.filter((i) => i.severity === "hard").length;
    return {
      result: text(JSON.stringify(v, null, 2)),
      summary: `${v.verdict} ${v.score}: ${nHard} hard, ${v.issues.length - nHard} soft`,
      score: v.score,
    };
  },
});
