import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_MODELS } from "@/lib/ai/shared";
import {
  AI_KEY_HEADER,
  AiError,
  buildChatTask,
  chatCompletion,
  rateLimit,
  requireApiKey,
  requireModel,
  shapeChatResult,
} from "@/lib/server/ai";
import { clientIp, jsonError, readJson } from "@/lib/server/http";

/**
 * BYOK chat proxy (script / rewrite / visual terms / packaging).
 * The user's key arrives in a header, is used for one provider call, and is
 * never stored, logged, echoed, or put in a URL. Works signed-out or in.
 */
export async function POST(req: NextRequest) {
  try {
    rateLimit("ai-chat", clientIp(req), 20);
    const key = requireApiKey(req.headers.get(AI_KEY_HEADER));
    const raw = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const provider = raw.provider;
    if (provider !== "openai" && provider !== "gemini") {
      throw new AiError(400, "Choose a chat provider: OpenAI or Google Gemini.");
    }
    const model = requireModel(
      raw.model,
      provider === "gemini" ? DEFAULT_MODELS.geminiChat : DEFAULT_MODELS.openaiChat,
    );
    const { task, messages, maxOutputTokens } = buildChatTask(raw);
    const result = await chatCompletion(provider, key, model, messages, maxOutputTokens);
    return NextResponse.json({ provider, model, ...shapeChatResult(task, result) });
  } catch (e) {
    if (e instanceof AiError) return jsonError(e.status, e.message);
    if (e instanceof Error && /too large|JSON/.test(e.message)) return jsonError(400, "Invalid request body.");
    return jsonError(500, "AI request failed unexpectedly. Try again.");
  }
}
