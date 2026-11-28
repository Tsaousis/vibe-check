import type { Llm, LlmRequest } from "./types";

/** Thin Gemini REST client (generateContent). */
export class GeminiLlm implements Llm {
  constructor(
    private readonly apiKey = process.env.GEMINI_API_KEY ?? "",
    private readonly models = {
      pro: process.env.GEMINI_MODEL_PRO || "gemini-3.1-pro-preview",
      flash: process.env.GEMINI_MODEL_FLASH || "gemini-3.8-flash",
    },
  ) {}

  async generate(req: LlmRequest): Promise<string> {
    if (!this.apiKey) throw new Error("GEMINI_API_KEY is not set");
    const parts = typeof req.prompt === "string" ? [{ text: req.prompt }] : req.prompt;
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: req.temperature ?? 0.4,
        ...(req.json ? { responseMimeType: "application/json" } : {}),
        ...(req.responseSchema ? { responseSchema: req.responseSchema } : {}),
      },
    };
    if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${this.models[req.tier]}:generateContent`,
      { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey }, body: JSON.stringify(body) },
    );
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
    const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  }
}
