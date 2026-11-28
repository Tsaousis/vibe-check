import type { BrandId, PoliceContent, PoliceKind, PoliceResult } from "@/domain";
import { police as judge } from "@/intel/brand-police";
import type { PoliceContent as AgentContent } from "@/intel/types";
import type { BrandServiceDeps } from "./index";
import { intelDeps } from "./intel";

function toAgentContent(c: PoliceContent): AgentContent {
  switch (c.type) {
    case "text":
      return c;
    case "image_base64":
      return { type: "images", images: [{ base64: c.data, mime: c.mimeType }] };
    case "file":
      return c;
    case "url":
      return c;
    case "scene_spec":
      return { type: "scene", spec: c.spec };
  }
}

/** brand-police: checks text, images, MP4s and scene specs against the Brand's Rules. Logged to the Retrieval log. */
export async function police(deps: BrandServiceDeps, brand: BrandId, kind: PoliceKind, content: PoliceContent, opts: { client?: string; log?: boolean } = {}): Promise<PoliceResult> {
  const { store, llm } = intelDeps(deps);
  const v = await judge(store, llm, brand, { kind, content: toAgentContent(content), client: opts.client }, { log: opts.log });
  return { score: v.score, verdict: v.verdict, issues: v.issues.map(({ rule, path, source, severity, fix }) => ({ rule, path, source, severity, fix })) };
}
