/**
 * Phase 3 AI (bring-your-own-key) — shared, pure logic used by both the
 * editor UI (estimates, prompts preview, alignment) and the server proxy
 * routes (prompt construction, validation caps). No keys, no fetch here.
 */

export type ChatProvider = "openai" | "gemini";
export type TtsProvider = "elevenlabs" | "openai";
export type SttProvider = "openai" | "elevenlabs";

export const AI_CAPS = {
  topic: 500,
  tone: 120,
  notes: 4000,
  script: 12000,
  sceneText: 500,
  maxScenes: 60,
  title: 200,
  ttsText: 5000,
  /** OpenAI speech input limit. */
  openAiTtsText: 4096,
  /** Proxy transcription upload cap (OpenAI's file limit is 25 MB). */
  transcribeBytes: 25 * 1024 * 1024,
  targetWordsMin: 20,
  targetWordsMax: 400,
} as const;

export const DEFAULT_MODELS = {
  openaiChat: "gpt-4o-mini",
  geminiChat: "gemini-2.5-flash",
  elevenTts: "eleven_multilingual_v2",
  openAiTts: "gpt-4o-mini-tts",
  openAiTtsVoice: "alloy",
  openAiStt: "whisper-1",
  elevenStt: "scribe_v2",
} as const;

/** Rough token estimate (~4 chars/token for English). Estimate only. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export interface UsageEstimate {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export function estimateChatUsage(promptText: string, expectedOutputWords: number): UsageEstimate {
  const inputTokens = estimateTokens(promptText);
  const outputTokens = Math.max(16, Math.ceil(expectedOutputWords * 1.4));
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}

// ---------- prompt construction ----------

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

const SCRIPT_SYSTEM =
  "You write scripts for vertical short-form videos (YouTube Shorts / TikTok / Reels). " +
  "Rules: hook in the first sentence; short spoken sentences, one idea per sentence " +
  "(each sentence becomes one scene with its own visual); plain conversational language; " +
  "no stage directions, no timestamps, no hashtags, no markdown. " +
  "Use ONLY facts the user supplied in their notes — never invent statistics, dates, " +
  "names, or quotes. If the notes are thin, keep claims general rather than inventing detail. " +
  "Output only the script text.";

export function scriptPrompt(input: {
  topic: string;
  tone: string;
  targetWords: number;
  notes: string;
}): ChatMessage[] {
  return [
    { role: "system", content: SCRIPT_SYSTEM },
    {
      role: "user",
      content:
        `Topic: ${input.topic}\n` +
        `Tone/style: ${input.tone || "engaging, clear, curious"}\n` +
        `Target length: about ${input.targetWords} words (roughly ${Math.round(input.targetWords / 2.25)} seconds spoken).\n` +
        (input.notes.trim()
          ? `Facts/notes supplied by the creator (use only these facts):\n${input.notes.trim()}\n`
          : "No notes supplied — keep every claim general and verifiable.\n") +
        "Write the script now.",
    },
  ];
}

export type RewriteMode = "improve" | "shorten" | "expand";

export function rewritePrompt(input: {
  mode: RewriteMode;
  script: string;
  targetWords: number;
}): ChatMessage[] {
  const instruction =
    input.mode === "improve"
      ? "Improve this script: stronger hook, tighter sentences, same facts and roughly the same length."
      : input.mode === "shorten"
        ? `Shorten this script to about ${input.targetWords} words, keeping the hook and the key facts.`
        : `Expand this script to about ${input.targetWords} words with more spoken detail, without inventing new facts.`;
  return [
    { role: "system", content: SCRIPT_SYSTEM },
    { role: "user", content: `${instruction}\n\nScript:\n${input.script}` },
  ];
}

export function visualTermsPrompt(sceneTexts: string[]): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You suggest stock-footage search terms for vertical short videos. For each numbered " +
        "scene, give ONE short, concrete, visual search phrase (2–5 words) likely to match " +
        "real stock libraries (Pexels). Prefer filmable subjects over abstract ideas. " +
        'Reply with ONLY a JSON array of strings, same length and order as the scenes, e.g. ["ocean waves aerial","old library"].',
    },
    {
      role: "user",
      content: sceneTexts.map((t, i) => `${i + 1}. ${t}`).join("\n"),
    },
  ];
}

export function packagingPrompt(input: { title: string; script: string; template: string }): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You write posting packaging for a vertical short video. Reply with ONLY a JSON object: " +
        '{"title": "...", "caption": "...", "hashtags": "#a #b #c"}. ' +
        "Title: under 70 characters, curiosity-driven, no clickbait the video doesn't deliver. " +
        "Caption: 1–3 short sentences plus a question to invite comments. " +
        "Hashtags: 5–10 relevant tags. Never invent facts not in the script.",
    },
    {
      role: "user",
      content: `Working title: ${input.title}\nTemplate: ${input.template}\nScript:\n${input.script}`,
    },
  ];
}

// ---------- structured output parsing ----------

/** Extract the first JSON value from model text (tolerates code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error("Model did not return JSON.");
  const end = Math.max(candidate.lastIndexOf("]"), candidate.lastIndexOf("}"));
  if (end <= start) throw new Error("Model did not return complete JSON.");
  return JSON.parse(candidate.slice(start, end + 1));
}

export function parseVisualTerms(text: string, expected: number): string[] {
  const parsed = extractJson(text);
  if (!Array.isArray(parsed)) throw new Error("Model did not return a list of search terms.");
  const terms = parsed.map((t) => String(t ?? "").trim().slice(0, 80));
  if (terms.length !== expected || terms.some((t) => !t)) {
    throw new Error("Model returned the wrong number of search terms. Try again.");
  }
  return terms;
}

export function parsePackaging(text: string): { title: string; caption: string; hashtags: string } {
  const parsed = extractJson(text) as Record<string, unknown>;
  const title = String(parsed.title ?? "").trim().slice(0, 200);
  const caption = String(parsed.caption ?? "").trim().slice(0, 2000);
  const hashtags = String(parsed.hashtags ?? "").trim().slice(0, 500);
  if (!title || !caption) throw new Error("Model returned incomplete packaging. Try again.");
  return { title, caption, hashtags };
}

// ---------- transcript alignment ----------

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

export interface AlignedSceneTiming {
  durationSec: number;
  /** Word timings relative to this scene's start, for accurate highlight. */
  wordTimings: { word: string; startSec: number; endSec: number }[];
}

function wordCount(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

/**
 * Align transcript words to scenes sequentially by each scene's word count.
 * Scene boundaries come from real speech timing: a scene starts where its
 * first spoken word starts (first scene at 0) and ends where the next
 * scene's first word starts (last scene at the final word's end).
 * Returns null when there is nothing usable to align.
 */
export function alignWordsToScenes(
  sceneTexts: string[],
  words: TranscriptWord[],
): AlignedSceneTiming[] | null {
  const clean = words
    .filter((w) => w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
    .sort((a, b) => a.start - b.start);
  if (sceneTexts.length === 0 || clean.length === 0) return null;

  const counts = sceneTexts.map((t) => Math.max(1, wordCount(t)));
  const totalSceneWords = counts.reduce((a, b) => a + b, 0);

  // Map each scene to a slice of transcript words, scaled if counts differ.
  const slices: TranscriptWord[][] = [];
  let consumedSceneWords = 0;
  for (let i = 0; i < sceneTexts.length; i++) {
    const from = Math.round((consumedSceneWords / totalSceneWords) * clean.length);
    consumedSceneWords += counts[i];
    const to =
      i === sceneTexts.length - 1
        ? clean.length
        : Math.max(from, Math.round((consumedSceneWords / totalSceneWords) * clean.length));
    slices.push(clean.slice(from, to));
  }

  const starts = slices.map((slice, i) => (i === 0 ? 0 : (slice[0]?.start ?? clean[clean.length - 1].end)));
  // Keep starts monotonic even if a slice was empty.
  for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i], starts[i - 1] + 0.3);
  const finalEnd = Math.max(clean[clean.length - 1].end, starts[starts.length - 1] + 0.3);

  return slices.map((slice, i) => {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] : finalEnd;
    return {
      durationSec: Math.round(Math.max(0.3, end - start) * 100) / 100,
      wordTimings: slice.map((w) => ({
        word: w.word.trim(),
        startSec: Math.round(Math.max(0, w.start - start) * 1000) / 1000,
        endSec: Math.round(Math.max(0, w.end - start) * 1000) / 1000,
      })),
    };
  });
}
