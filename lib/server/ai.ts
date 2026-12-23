/**
 * Phase 3 AI proxy adapters (bring-your-own-key).
 *
 * Key handling: the user's key arrives per-request in a header, is used for
 * exactly one provider call, and is never stored, logged, echoed, or placed
 * in a URL. Provider base URLs are hard-coded below (allowlist) — the client
 * can only pick a provider + model, never a URL, so there is no SSRF surface.
 * Adapters are isolated here so endpoint changes are one-file fixes.
 */
import {
  AI_CAPS,
  packagingPrompt,
  parsePackaging,
  parseVisualTerms,
  rewritePrompt,
  scriptPrompt,
  visualTermsPrompt,
  type ChatMessage,
  type ChatProvider,
  type RewriteMode,
  type SttProvider,
  type TranscriptWord,
  type TtsProvider,
} from "@/lib/ai/shared";

export const AI_KEY_HEADER = "x-vidbuilder-ai-key";

/** Fixed provider endpoints. The ONLY URLs this proxy will ever call. */
export const PROVIDER_URLS = {
  openaiChat: "https://api.openai.com/v1/chat/completions",
  geminiChat: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  openaiSpeech: "https://api.openai.com/v1/audio/speech",
  openaiTranscribe: "https://api.openai.com/v1/audio/transcriptions",
  elevenTts: (voiceId: string) =>
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
  elevenStt: "https://api.elevenlabs.io/v1/speech-to-text",
} as const;

const ALLOWED_ORIGINS = new Set([
  "https://api.openai.com",
  "https://generativelanguage.googleapis.com",
  "https://api.elevenlabs.io",
]);

/** Defence in depth: refuse any URL outside the provider allowlist. */
export function assertProviderUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new AiError(500, "Internal error: invalid provider URL.");
  }
  if (parsed.protocol !== "https:" || !ALLOWED_ORIGINS.has(parsed.origin)) {
    throw new AiError(500, "Internal error: provider URL not allowlisted.");
  }
  return url;
}

export class AiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// ---------- validation ----------

export function requireApiKey(headerValue: string | null): string {
  const key = (headerValue ?? "").trim();
  if (!key) {
    throw new AiError(
      401,
      "No AI API key supplied. Add your own provider key in the editor's AI settings — VidBuilder does not provide one.",
    );
  }
  if (key.length < 10 || key.length > 512 || /\s/.test(key)) {
    throw new AiError(400, "That API key doesn't look valid (unexpected length or whitespace).");
  }
  return key;
}

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-:/]{0,99}$/;
export function requireModel(value: unknown, fallback: string): string {
  const model = typeof value === "string" && value.trim() ? value.trim() : fallback;
  if (!MODEL_RE.test(model)) throw new AiError(400, "Invalid model name.");
  return model;
}

const VOICE_RE = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,99}$/;
export function requireVoice(value: unknown, label = "voice"): string {
  const voice = typeof value === "string" ? value.trim() : "";
  if (!voice) throw new AiError(400, `Missing ${label}.`);
  if (!VOICE_RE.test(voice)) throw new AiError(400, `Invalid ${label}.`);
  return voice;
}

export function cappedString(value: unknown, cap: number, label: string, required = true): string {
  const text = typeof value === "string" ? value : "";
  if (required && !text.trim()) throw new AiError(400, `Missing ${label}.`);
  if (text.length > cap) {
    throw new AiError(400, `${label} is too long (${text.length} characters, max ${cap}).`);
  }
  return text;
}

export function cappedTargetWords(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 80;
  return Math.min(AI_CAPS.targetWordsMax, Math.max(AI_CAPS.targetWordsMin, Math.round(n)));
}

// ---------- rate limiting (best-effort, per instance) ----------

const buckets = new Map<string, number[]>();

export function rateLimit(bucket: string, ip: string, maxPerMinute: number, now = Date.now()): void {
  const key = `${bucket}:${ip || "unknown"}`;
  const windowStart = now - 60_000;
  const hits = (buckets.get(key) ?? []).filter((t) => t > windowStart);
  if (hits.length >= maxPerMinute) {
    throw new AiError(429, "Too many AI requests from this connection. Wait a minute and try again.");
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear();
}

// ---------- provider error mapping ----------

/** Strip anything that could be key material from provider error text. */
function sanitize(text: string, key: string): string {
  let out = text.slice(0, 300);
  if (key && out.includes(key)) out = out.split(key).join("[redacted]");
  out = out.replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted]");
  return out;
}

export async function providerError(
  res: Response,
  providerLabel: string,
  key: string,
): Promise<AiError> {
  let detail = "";
  try {
    const body = (await res.clone().json()) as Record<string, unknown>;
    const err = (body.error ?? body.detail ?? body) as Record<string, unknown> | string;
    if (typeof err === "string") detail = err;
    else {
      const nested = err.detail as Record<string, unknown> | undefined;
      detail = String(
        err.message ?? nested?.message ?? err.status ?? err.code ?? nested?.status ?? "",
      );
      const code = String(err.code ?? nested?.status ?? "");
      if (code && !detail.includes(code)) detail = `${detail} (${code})`.trim();
    }
  } catch {
    detail = (await res.text().catch(() => "")).slice(0, 200);
  }
  detail = sanitize(detail, key);
  const lower = detail.toLowerCase();

  if (res.status === 401 || res.status === 403) {
    return new AiError(401, `${providerLabel} rejected your API key (invalid, revoked, or lacking access). Check the key in AI settings.${detail ? ` Provider said: ${detail}` : ""}`);
  }
  if (
    res.status === 402 ||
    /past_due|insufficient_quota|billing|subscription|payment|credits|quota exceeded|exceeded your current quota/.test(lower)
  ) {
    return new AiError(
      402,
      `${providerLabel} billing/quota problem on your account — e.g. a past-due subscription, no credits, or quota exhausted. Fix billing with ${providerLabel}, then retry.${detail ? ` Provider said: ${detail}` : ""}`,
    );
  }
  if (res.status === 429) {
    return new AiError(429, `${providerLabel} rate limit hit on your key. Wait a bit and retry.${detail ? ` Provider said: ${detail}` : ""}`);
  }
  if (res.status === 404 || /model.*(not found|does not exist|not available)/.test(lower)) {
    return new AiError(400, `${providerLabel} could not find that model/voice for your account. Check the model name in AI settings.${detail ? ` Provider said: ${detail}` : ""}`);
  }
  if (res.status === 400 || res.status === 422) {
    return new AiError(400, `${providerLabel} rejected the request.${detail ? ` Provider said: ${detail}` : ""}`);
  }
  return new AiError(502, `${providerLabel} request failed (${res.status}). Try again shortly.${detail ? ` Provider said: ${detail}` : ""}`);
}

async function providerFetch(
  url: string,
  init: RequestInit,
  providerLabel: string,
  key: string,
  timeoutMs = 60_000,
): Promise<Response> {
  assertProviderUrl(url);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new AiError(502, `Could not reach ${providerLabel}. Check your connection and try again.`);
  }
  if (!res.ok) throw await providerError(res, providerLabel, key);
  return res;
}

// ---------- chat (script / rewrite / visual terms / packaging) ----------

export interface ChatResult {
  text: string;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

export async function chatCompletion(
  provider: ChatProvider,
  key: string,
  model: string,
  messages: ChatMessage[],
  maxOutputTokens: number,
): Promise<ChatResult> {
  const url = provider === "gemini" ? PROVIDER_URLS.geminiChat : PROVIDER_URLS.openaiChat;
  const label = provider === "gemini" ? "Google Gemini" : "OpenAI";
  const body: Record<string, unknown> = { model, messages };
  // OpenAI's current field is max_completion_tokens; Gemini's OpenAI-compat
  // layer documents max_tokens. Each adapter sends its own shape.
  if (provider === "gemini") body.max_tokens = maxOutputTokens;
  else body.max_completion_tokens = maxOutputTokens;

  const res = await providerFetch(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    },
    label,
    key,
  );
  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  } | null;
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError(502, `${label} returned an empty response. Try again.`);
  return {
    text,
    usage: data?.usage
      ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens,
        }
      : undefined,
  };
}

export type ChatTask =
  | { task: "script"; topic: string; tone: string; targetWords: number; notes: string }
  | { task: "rewrite"; mode: RewriteMode; script: string; targetWords: number }
  | { task: "visual-terms"; sceneTexts: string[] }
  | { task: "packaging"; title: string; script: string; template: string };

/** Validate + build the prompt for a chat task. Server-side only prompts:
 *  the client picks a task, never arbitrary messages (proxy-abuse guard). */
export function buildChatTask(raw: Record<string, unknown>): {
  task: ChatTask;
  messages: ChatMessage[];
  maxOutputTokens: number;
} {
  switch (raw.task) {
    case "script": {
      const task: ChatTask = {
        task: "script",
        topic: cappedString(raw.topic, AI_CAPS.topic, "Topic"),
        tone: cappedString(raw.tone, AI_CAPS.tone, "Tone", false),
        targetWords: cappedTargetWords(raw.targetWords),
        notes: cappedString(raw.notes, AI_CAPS.notes, "Notes", false),
      };
      return { task, messages: scriptPrompt(task), maxOutputTokens: Math.ceil(task.targetWords * 2) + 200 };
    }
    case "rewrite": {
      const mode = raw.mode;
      if (mode !== "improve" && mode !== "shorten" && mode !== "expand") {
        throw new AiError(400, "Invalid rewrite mode.");
      }
      const task: ChatTask = {
        task: "rewrite",
        mode,
        script: cappedString(raw.script, AI_CAPS.script, "Script"),
        targetWords: cappedTargetWords(raw.targetWords),
      };
      return { task, messages: rewritePrompt(task), maxOutputTokens: Math.ceil(task.targetWords * 2) + 200 };
    }
    case "visual-terms": {
      const scenes = raw.sceneTexts;
      if (!Array.isArray(scenes) || scenes.length === 0) {
        throw new AiError(400, "No scenes supplied for visual suggestions.");
      }
      if (scenes.length > AI_CAPS.maxScenes) {
        throw new AiError(400, `Too many scenes (max ${AI_CAPS.maxScenes}).`);
      }
      const sceneTexts = scenes.map((s, i) =>
        cappedString(s, AI_CAPS.sceneText, `Scene ${i + 1} text`),
      );
      const task: ChatTask = { task: "visual-terms", sceneTexts };
      return { task, messages: visualTermsPrompt(sceneTexts), maxOutputTokens: sceneTexts.length * 24 + 100 };
    }
    case "packaging": {
      const task: ChatTask = {
        task: "packaging",
        title: cappedString(raw.title, AI_CAPS.title, "Title", false),
        script: cappedString(raw.script, AI_CAPS.script, "Script"),
        template: cappedString(raw.template, 60, "Template", false),
      };
      return { task, messages: packagingPrompt(task), maxOutputTokens: 600 };
    }
    default:
      throw new AiError(400, "Unknown AI task.");
  }
}

/** Shape a chat result per task (structured tasks are parsed + validated). */
export function shapeChatResult(task: ChatTask, result: ChatResult): Record<string, unknown> {
  if (task.task === "visual-terms") {
    try {
      return { terms: parseVisualTerms(result.text, task.sceneTexts.length), usage: result.usage };
    } catch (e) {
      throw new AiError(502, e instanceof Error ? e.message : "Could not parse visual suggestions.");
    }
  }
  if (task.task === "packaging") {
    try {
      return { packaging: parsePackaging(result.text), usage: result.usage };
    } catch (e) {
      throw new AiError(502, e instanceof Error ? e.message : "Could not parse packaging suggestions.");
    }
  }
  return { text: result.text, usage: result.usage };
}

// ---------- text-to-speech ----------

export async function textToSpeech(
  provider: TtsProvider,
  key: string,
  model: string,
  voice: string,
  text: string,
): Promise<{ audio: ArrayBuffer; contentType: string }> {
  if (provider === "elevenlabs") {
    const res = await providerFetch(
      PROVIDER_URLS.elevenTts(voice),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
          "xi-api-key": key,
        },
        body: JSON.stringify({ text, model_id: model }),
      },
      "ElevenLabs",
      key,
      120_000,
    );
    return { audio: await res.arrayBuffer(), contentType: "audio/mpeg" };
  }
  const res = await providerFetch(
    PROVIDER_URLS.openaiSpeech,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, voice, input: text, response_format: "mp3" }),
    },
    "OpenAI",
    key,
    120_000,
  );
  return { audio: await res.arrayBuffer(), contentType: "audio/mpeg" };
}

// ---------- speech-to-text ----------

export interface TranscriptResult {
  text: string;
  words: TranscriptWord[];
  durationSec?: number;
}

export async function transcribe(
  provider: SttProvider,
  key: string,
  model: string,
  file: File,
): Promise<TranscriptResult> {
  const form = new FormData();
  form.append("file", file, file.name || "voiceover.mp3");
  form.append("model_id", model); // ElevenLabs field; removed below for OpenAI
  if (provider === "elevenlabs") {
    form.append("timestamps_granularity", "word");
    const res = await providerFetch(
      PROVIDER_URLS.elevenStt,
      { method: "POST", headers: { "xi-api-key": key }, body: form },
      "ElevenLabs",
      key,
      180_000,
    );
    const data = (await res.json().catch(() => null)) as {
      text?: string;
      words?: { text: string; start: number; end: number; type?: string }[];
    } | null;
    if (!data?.text) throw new AiError(502, "ElevenLabs returned an empty transcript.");
    const words = (data.words ?? [])
      .filter((w) => (w.type ?? "word") === "word" && w.text.trim())
      .map((w) => ({ word: w.text.trim(), start: w.start, end: w.end }));
    return { text: data.text, words, durationSec: words.at(-1)?.end };
  }

  form.delete("model_id");
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  const res = await providerFetch(
    PROVIDER_URLS.openaiTranscribe,
    { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form },
    "OpenAI",
    key,
    180_000,
  );
  const data = (await res.json().catch(() => null)) as {
    text?: string;
    duration?: number;
    words?: { word: string; start: number; end: number }[];
  } | null;
  if (!data?.text) throw new AiError(502, "OpenAI returned an empty transcript.");
  return {
    text: data.text,
    words: (data.words ?? []).map((w) => ({ word: w.word.trim(), start: w.start, end: w.end })),
    durationSec: data.duration,
  };
}
