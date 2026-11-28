import { GoogleGenAI } from "@google/genai";
import type { Llm, LlmRequest } from "./types";

const MODELS = {
  pro: process.env.GEMINI_MODEL_PRO ?? "gemini-2.5-pro",
  flash: process.env.GEMINI_MODEL_FLASH ?? "gemini-2.5-flash",
};

export class GeminiLlm implements Llm {
  private ai: GoogleGenAI;

  constructor(apiKey = process.env.GEMINI_API_KEY) {
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    this.ai = new GoogleGenAI({ apiKey });
  }

  private async call(req: LlmRequest, json: boolean) {
    const res = await this.ai.models.generateContent({
      model: MODELS[req.tier ?? "flash"],
      contents: [{ role: "user", parts: req.parts }],
      config: {
        systemInstruction: req.system,
        ...(json ? { responseMimeType: "application/json", ...(req.schema ? { responseSchema: req.schema } : {}) } : {}),
      },
    });
    return res.text ?? "";
  }

  text(req: LlmRequest) {
    return this.call(req, false);
  }

  async json<T>(req: LlmRequest) {
    return JSON.parse(await this.call(req, true)) as T;
  }
}
