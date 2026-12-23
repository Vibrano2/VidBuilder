import { afterEach, describe, expect, it, vi } from "vitest";
import {
  alignWordsToScenes,
  estimateChatUsage,
  estimateTokens,
  parsePackaging,
  parseVisualTerms,
  scriptPrompt,
} from "@/lib/ai/shared";
import {
  AiError,
  assertProviderUrl,
  buildChatTask,
  chatCompletion,
  providerError,
  rateLimit,
  requireApiKey,
  shapeChatResult,
  textToSpeech,
  transcribe,
} from "./ai";

const FAKE_KEY = "sk-test-FAKE-KEY-not-real-1234567890";

afterEach(() => vi.unstubAllGlobals());

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }));
  return calls;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("key validation + allowlist", () => {
  it("rejects missing/short/whitespace keys, accepts a plausible key", () => {
    expect(() => requireApiKey(null)).toThrow(/No AI API key/);
    expect(() => requireApiKey("short")).toThrow(/doesn't look valid/);
    expect(() => requireApiKey("has space in it ok")).toThrow(/doesn't look valid/);
    expect(requireApiKey(`  ${FAKE_KEY}  `)).toBe(FAKE_KEY);
  });

  it("allowlist rejects SSRF targets and non-https", () => {
    expect(assertProviderUrl("https://api.openai.com/v1/chat/completions")).toContain("api.openai.com");
    expect(assertProviderUrl("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")).toBeTruthy();
    expect(assertProviderUrl("https://api.elevenlabs.io/v1/speech-to-text")).toBeTruthy();
    for (const bad of [
      "https://evil.example.com/v1/chat/completions",
      "http://api.openai.com/v1/chat/completions",
      "https://api.openai.com.evil.example.com/",
      "https://169.254.169.254/latest/meta-data/",
      "not a url",
    ]) {
      expect(() => assertProviderUrl(bad), bad).toThrow(AiError);
    }
  });

  it("rate limits per bucket+IP", () => {
    const ip = `test-${Math.random()}`;
    rateLimit("t", ip, 2);
    rateLimit("t", ip, 2);
    expect(() => rateLimit("t", ip, 2)).toThrow(/Too many AI requests/);
    expect(() => rateLimit("t", `${ip}-other`, 2)).not.toThrow();
  });
});

describe("chat adapters (mocked fetch)", () => {
  it("OpenAI: key in Authorization header only, never in URL/body; usage mapped", async () => {
    const calls = mockFetch(() =>
      json({
        choices: [{ message: { content: "A hook. Then the story." } }],
        usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
      }),
    );
    const result = await chatCompletion("openai", FAKE_KEY, "gpt-4o-mini",
      [{ role: "user", content: "hi" }], 300);
    expect(result.text).toContain("hook");
    expect(result.usage?.totalTokens).toBe(70);
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].url).not.toContain(FAKE_KEY);
    expect(String(calls[0].init.body)).not.toContain(FAKE_KEY);
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(JSON.parse(String(calls[0].init.body)).max_completion_tokens).toBe(300);
  });

  it("Gemini: OpenAI-compat endpoint + max_tokens shape", async () => {
    const calls = mockFetch(() => json({ choices: [{ message: { content: "Script." } }] }));
    await chatCompletion("gemini", FAKE_KEY, "gemini-2.5-flash",
      [{ role: "user", content: "hi" }], 300);
    expect(calls[0].url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    expect(calls[0].url).not.toContain(FAKE_KEY);
    expect(JSON.parse(String(calls[0].init.body)).max_tokens).toBe(300);
  });
});

describe("provider error mapping", () => {
  const cases: [number, unknown, number, RegExp][] = [
    [401, { error: { message: "Incorrect API key provided" } }, 401, /rejected your API key/],
    [402, { detail: { status: "past_due", message: "Subscription past due" } }, 402, /past-due subscription/],
    [429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } }, 402, /billing\/quota/],
    [429, { error: { message: "Rate limit reached" } }, 429, /rate limit/],
    [404, { error: { message: "The model `nope` does not exist" } }, 400, /could not find that model/],
    [500, { error: { message: "boom" } }, 502, /request failed \(500\)/],
  ];
  it.each(cases)("maps %s → %s", async (status, body, expected, pattern) => {
    const err = await providerError(json(body, status), "OpenAI", FAKE_KEY);
    expect(err.status).toBe(expected);
    expect(err.message).toMatch(pattern);
    expect(err.message).not.toContain(FAKE_KEY);
  });

  it("redacts key material echoed by a provider", async () => {
    const err = await providerError(
      json({ error: { message: `bad key ${FAKE_KEY} and sk-abcdefgh12345678` } }, 401),
      "OpenAI",
      FAKE_KEY,
    );
    expect(err.message).not.toContain(FAKE_KEY);
    expect(err.message).not.toContain("sk-abcdefgh");
    expect(err.message).toContain("[redacted]");
  });
});

describe("chat task validation + prompts", () => {
  it("script prompt carries topic/notes and the no-invented-facts rule", () => {
    const messages = scriptPrompt({
      topic: "The rabbit that charged Napoleon",
      tone: "dry",
      targetWords: 80,
      notes: "1807, a rabbit hunt.",
    });
    const all = messages.map((m) => m.content).join("\n");
    expect(all).toContain("rabbit");
    expect(all).toContain("1807");
    expect(all).toMatch(/never invent/);
    expect(all).toMatch(/hook in the first sentence/);
  });

  it("enforces input caps and task enum", () => {
    expect(() => buildChatTask({ task: "script", topic: "x".repeat(501) })).toThrow(/too long/);
    expect(() => buildChatTask({ task: "rewrite", mode: "nope", script: "hi" })).toThrow(/Invalid rewrite/);
    expect(() => buildChatTask({ task: "visual-terms", sceneTexts: [] })).toThrow(/No scenes/);
    expect(() =>
      buildChatTask({ task: "visual-terms", sceneTexts: Array(61).fill("scene") }),
    ).toThrow(/Too many scenes/);
    expect(() => buildChatTask({ task: "anything-else" })).toThrow(/Unknown AI task/);
    const built = buildChatTask({ task: "script", topic: "T", targetWords: 99999 });
    expect(built.maxOutputTokens).toBeLessThanOrEqual(400 * 2 + 200);
  });

  it("parses structured outputs and rejects malformed ones", () => {
    expect(parseVisualTerms('```json\n["ocean waves","old map"]\n```', 2)).toEqual(["ocean waves", "old map"]);
    expect(() => parseVisualTerms('["only one"]', 2)).toThrow(/wrong number/);
    expect(parsePackaging('{"title":"T","caption":"C","hashtags":"#a"}').title).toBe("T");
    expect(() => parsePackaging('{"title":""}')).toThrow(/incomplete/);
    const shaped = shapeChatResult(
      { task: "visual-terms", sceneTexts: ["a", "b"] },
      { text: '["x y","z w"]' },
    );
    expect(shaped.terms).toEqual(["x y", "z w"]);
  });

  it("usage estimate math", () => {
    expect(estimateTokens("12345678")).toBe(2);
    const est = estimateChatUsage("x".repeat(400), 80);
    expect(est.inputTokens).toBe(100);
    expect(est.outputTokens).toBe(112);
    expect(est.totalTokens).toBe(212);
  });
});

describe("TTS adapters (mocked fetch)", () => {
  it("ElevenLabs: xi-api-key header, voice in path, model_id body, key not in URL", async () => {
    const calls = mockFetch(() => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const { audio, contentType } = await textToSpeech(
      "elevenlabs", FAKE_KEY, "eleven_multilingual_v2", "voiceABC123", "Hello world.",
    );
    expect(contentType).toBe("audio/mpeg");
    expect(audio.byteLength).toBe(3);
    expect(calls[0].url).toBe("https://api.elevenlabs.io/v1/text-to-speech/voiceABC123");
    expect(calls[0].url).not.toContain(FAKE_KEY);
    expect((calls[0].init.headers as Record<string, string>)["xi-api-key"]).toBe(FAKE_KEY);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      text: "Hello world.",
      model_id: "eleven_multilingual_v2",
    });
  });

  it("OpenAI speech: model/voice/input shape", async () => {
    const calls = mockFetch(() => new Response(new Uint8Array([9]), { status: 200 }));
    await textToSpeech("openai", FAKE_KEY, "gpt-4o-mini-tts", "alloy", "Hello.");
    expect(calls[0].url).toBe("https://api.openai.com/v1/audio/speech");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      model: "gpt-4o-mini-tts", voice: "alloy", input: "Hello.", response_format: "mp3",
    });
  });
});

describe("transcription adapters (mocked fetch)", () => {
  const file = () => new File([new Uint8Array([1, 2])], "voice.mp3", { type: "audio/mpeg" });

  it("OpenAI Whisper: verbose_json + word granularity, words mapped", async () => {
    const calls = mockFetch(() =>
      json({
        text: "Hello brave world",
        duration: 2.5,
        words: [
          { word: "Hello", start: 0, end: 0.5 },
          { word: "brave", start: 0.6, end: 1.1 },
          { word: "world", start: 1.2, end: 2.0 },
        ],
      }),
    );
    const result = await transcribe("openai", FAKE_KEY, "whisper-1", file());
    expect(result.words).toHaveLength(3);
    expect(result.durationSec).toBe(2.5);
    const form = calls[0].init.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.get("timestamp_granularities[]")).toBe("word");
    expect(calls[0].url).not.toContain(FAKE_KEY);
  });

  it("ElevenLabs Scribe: model_id + word granularity, spacing entries filtered", async () => {
    const calls = mockFetch(() =>
      json({
        text: "Hello world",
        words: [
          { text: "Hello", start: 0, end: 0.5, type: "word" },
          { text: " ", start: 0.5, end: 0.6, type: "spacing" },
          { text: "world", start: 0.6, end: 1.2, type: "word" },
        ],
      }),
    );
    const result = await transcribe("elevenlabs", FAKE_KEY, "scribe_v2", file());
    expect(result.words.map((w) => w.word)).toEqual(["Hello", "world"]);
    const form = calls[0].init.body as FormData;
    expect(form.get("model_id")).toBe("scribe_v2");
    expect(form.get("timestamps_granularity")).toBe("word");
    expect((calls[0].init.headers as Record<string, string>)["xi-api-key"]).toBe(FAKE_KEY);
  });
});

describe("transcript → scene alignment", () => {
  it("scene durations come from real speech boundaries", () => {
    const aligned = alignWordsToScenes(
      ["Hello brave world.", "Then it charged."],
      [
        { word: "Hello", start: 0.2, end: 0.6 },
        { word: "brave", start: 0.7, end: 1.1 },
        { word: "world", start: 1.2, end: 1.8 },
        { word: "Then", start: 2.4, end: 2.7 },
        { word: "it", start: 2.8, end: 3.0 },
        { word: "charged", start: 3.1, end: 3.9 },
      ],
    );
    expect(aligned).not.toBeNull();
    expect(aligned![0].durationSec).toBe(2.4); // 0 → next scene first word
    expect(aligned![1].durationSec).toBe(1.5); // 2.4 → last word end
    expect(aligned![1].wordTimings[0]).toEqual({ word: "Then", startSec: 0, endSec: 0.3 });
    expect(aligned![0].wordTimings).toHaveLength(3);
  });

  it("handles transcript/scene word-count mismatch and empty input", () => {
    expect(alignWordsToScenes([], [{ word: "a", start: 0, end: 1 }])).toBeNull();
    expect(alignWordsToScenes(["Hello."], [])).toBeNull();
    const aligned = alignWordsToScenes(
      ["One two three four five.", "Six."],
      [
        { word: "One", start: 0, end: 0.4 },
        { word: "two", start: 0.5, end: 0.9 },
        { word: "Six", start: 1.5, end: 2.0 },
      ],
    );
    expect(aligned).toHaveLength(2);
    expect(aligned![0].durationSec).toBeGreaterThan(0);
    expect(aligned![1].durationSec).toBeGreaterThan(0);
  });
});
