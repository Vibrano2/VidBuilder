import { NextRequest, NextResponse } from "next/server";
import { AI_CAPS, DEFAULT_MODELS } from "@/lib/ai/shared";
import {
  AI_KEY_HEADER,
  AiError,
  cappedString,
  rateLimit,
  requireApiKey,
  requireModel,
  requireVoice,
  textToSpeech,
} from "@/lib/server/ai";
import { clientIp, jsonError, readJson } from "@/lib/server/http";

/** BYOK text-to-speech proxy (ElevenLabs or OpenAI). Returns MP3 audio.
 *  The user's key is used for this one call and never stored/logged/echoed. */
export async function POST(req: NextRequest) {
  try {
    rateLimit("ai-tts", clientIp(req), 10);
    const key = requireApiKey(req.headers.get(AI_KEY_HEADER));
    const raw = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const provider = raw.provider;
    if (provider !== "elevenlabs" && provider !== "openai") {
      throw new AiError(400, "Choose a voice provider: ElevenLabs or OpenAI.");
    }
    const cap = provider === "openai" ? AI_CAPS.openAiTtsText : AI_CAPS.ttsText;
    const text = cappedString(raw.text, cap, "Voiceover text");
    const model = requireModel(
      raw.model,
      provider === "elevenlabs" ? DEFAULT_MODELS.elevenTts : DEFAULT_MODELS.openAiTts,
    );
    const voice = requireVoice(
      raw.voice,
      provider === "elevenlabs" ? "ElevenLabs voice ID" : "OpenAI voice",
    );
    const { audio, contentType } = await textToSpeech(provider, key, model, voice, text);
    if (audio.byteLength === 0) throw new AiError(502, "The voice provider returned empty audio.");
    return new NextResponse(audio, {
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(audio.byteLength),
        "X-VidBuilder-Characters": String(text.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AiError) return jsonError(e.status, e.message);
    if (e instanceof Error && /too large|JSON/.test(e.message)) return jsonError(400, "Invalid request body.");
    return jsonError(500, "Voice generation failed unexpectedly. Try again.");
  }
}
