import { NextRequest, NextResponse } from "next/server";
import { AI_CAPS, DEFAULT_MODELS } from "@/lib/ai/shared";
import {
  AI_KEY_HEADER,
  AiError,
  rateLimit,
  requireApiKey,
  requireModel,
  transcribe,
} from "@/lib/server/ai";
import { clientIp, jsonError } from "@/lib/server/http";

const ALLOWED_MIME = /^(audio\/|video\/mp4|video\/webm|application\/octet-stream)/;

/** BYOK transcription proxy (OpenAI Whisper or ElevenLabs Scribe).
 *  Multipart upload in, transcript + word timestamps out. The user's key is
 *  used for this one call and never stored/logged/echoed. */
export async function POST(req: NextRequest) {
  try {
    rateLimit("ai-transcribe", clientIp(req), 10);
    const key = requireApiKey(req.headers.get(AI_KEY_HEADER));
    const form = await req.formData().catch(() => null);
    if (!form) throw new AiError(400, "Expected a multipart audio upload.");
    const provider = form.get("provider");
    if (provider !== "openai" && provider !== "elevenlabs") {
      throw new AiError(400, "Choose a transcription provider: OpenAI or ElevenLabs.");
    }
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new AiError(400, "No audio file supplied. Add a voiceover first.");
    }
    if (file.size > AI_CAPS.transcribeBytes) {
      throw new AiError(
        400,
        `Audio is ${(file.size / 1048576).toFixed(1)} MB — transcription here is capped at 25 MB. Use a shorter/compressed voiceover.`,
      );
    }
    if (file.type && !ALLOWED_MIME.test(file.type)) {
      throw new AiError(400, `Unsupported file type (${file.type}). Upload MP3, WAV, or M4A audio.`);
    }
    const model = requireModel(
      form.get("model"),
      provider === "elevenlabs" ? DEFAULT_MODELS.elevenStt : DEFAULT_MODELS.openAiStt,
    );
    const result = await transcribe(provider, key, model, file);
    return NextResponse.json({ provider, model, ...result });
  } catch (e) {
    if (e instanceof AiError) return jsonError(e.status, e.message);
    return jsonError(500, "Transcription failed unexpectedly. Try again.");
  }
}
