# brand-police

Checks a Client agent's output against the Brand and returns a Verdict whose every issue cites the Rule, File path and Source it comes from.

```ts
import { police } from "@/intel/brand-police";
const verdict = await police(store, llm, "arbio", { kind: "tiktok", content: { type: "file", path: "/tmp/out.mp4" }, client: "claude-desktop" });
// { score: 42, verdict: "fail", issues: [{ rule, path, source, severity: "hard" | "soft", fix }] }
```

- **Input**: `kind` (tiktok, linkedin, instagram, text, image, video) and content as text, base64 images, a local file path, an https URL (image or MP4/MOV/WebM) or a scene spec (e.g. Remotion props). A bare string is text.
- **Hard checks** (deterministic, compiled from the Brand's current Rules, nothing hard-coded):
  - quoted terms in a prohibitive Rule (`Banned words: "cheap"`, `Never use "!!"`) are banned
  - "more than one exclamation mark", "sentence case" / "lowercase" captions, "at most N words/characters/hashtags", "no emoji"
  - palette: hex codes in Rules; flat colours covering at least 12% of a frame, and every colour in a scene spec, must be within ΔE2000 10 of a Brand colour
  - fonts: families named in typography Rules; scene spec `fontFamily` must be one of them
  - hook timing: "hook within the first N s"; the scene spec's hook scene must start by then
  - banned elements (faces, alcohol, ...): every other prohibitive Rule goes to the vision task (`brand-police.vision`), whose violations are hard
  - A Rule naming a channel (LinkedIn, TikTok, Instagram) only applies to that channel.
- **Judge** (`brand-police.judge`, Gemini Pro): 0–100 against Rules and Exemplary work; its issues are soft and must cite a Rule id or are dropped.
- **Verdict**: any hard issue gives fail (score capped at 59); otherwise ≥ 80 pass, 60–79 needs_human, < 60 fail.
- **Video**: about six frames are sampled with `ffmpeg`/`ffprobe` (must be on `PATH`, or set `FFMPEG_PATH` / `FFPROBE_PATH`). Images are decoded with `sharp`.
- **Retrieval log**: every call is logged through `store.logEvent` with tool `brand_police`, its score and a summary.
- **Safety**: URLs must be https (max 100 MB, 20 s); local files must be image/video by extension. Set `BRAND_POLICE_FILE_ROOTS` (`:`-separated) to restrict which folders can be read.

`brandPoliceTool` / `toPoliceInput` are the MCP tool definition and argument mapping for VIB-9 to register.
