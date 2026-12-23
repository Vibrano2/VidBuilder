"use client";

/**
 * Phase 3 AI panel (bring-your-own-key).
 *
 * Keys live ONLY in this browser (localStorage, or sessionStorage in
 * session-only mode), are sent per-request to VidBuilder's proxy routes,
 * used for one provider call, and never stored server-side. Every paid
 * call shows an estimate and needs an explicit confirm first. Usage is
 * billed by the provider to the user's own key/account.
 */
import { useEffect, useRef, useState } from "react";
import { Copy, KeyRound, Search, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_MODELS,
  alignWordsToScenes,
  estimateChatUsage,
  packagingPrompt,
  rewritePrompt,
  scriptPrompt,
  visualTermsPrompt,
  type ChatProvider,
  type RewriteMode,
  type SttProvider,
  type TranscriptWord,
  type TtsProvider,
} from "@/lib/ai/shared";
import { countWords, scenesFromScript } from "@/lib/editor/logic";
import { getMedia } from "@/lib/editor/db";
import type { Project } from "@/lib/editor/types";

const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const labelCls = "text-xs font-medium uppercase tracking-wide text-muted-foreground";
const STORAGE_KEY = "vidbuilder-ai-settings-v1";

interface AiSettings {
  chatProvider: ChatProvider;
  openaiKey: string;
  openaiModel: string;
  geminiKey: string;
  geminiModel: string;
  elevenKey: string;
  elevenVoiceId: string;
  elevenTtsModel: string;
  openaiTtsModel: string;
  openaiTtsVoice: string;
  sttProvider: SttProvider;
  openaiSttModel: string;
  elevenSttModel: string;
  remember: boolean;
}

const DEFAULT_SETTINGS: AiSettings = {
  chatProvider: "openai",
  openaiKey: "",
  openaiModel: DEFAULT_MODELS.openaiChat,
  geminiKey: "",
  geminiModel: DEFAULT_MODELS.geminiChat,
  elevenKey: "",
  elevenVoiceId: "",
  elevenTtsModel: DEFAULT_MODELS.elevenTts,
  openaiTtsModel: DEFAULT_MODELS.openAiTts,
  openaiTtsVoice: DEFAULT_MODELS.openAiTtsVoice,
  sttProvider: "openai",
  openaiSttModel: DEFAULT_MODELS.openAiStt,
  elevenSttModel: DEFAULT_MODELS.elevenStt,
  remember: true,
};

interface PendingCall {
  label: string;
  estimate: string;
  run: (signal: AbortSignal) => Promise<void>;
}

export function AiPanel({
  project,
  patch,
  setNotice,
  onVoiceoverFile,
  onUseStockTerm,
}: {
  project: Project;
  patch: (fn: (p: Project) => Project) => void;
  setNotice: (msg: string) => void;
  onVoiceoverFile: (file: File) => Promise<void>;
  onUseStockTerm: (sceneIndex: number, term: string) => void;
}) {
  const [settings, setSettings] = useState<AiSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [topic, setTopic] = useState("");
  const [tone, setTone] = useState("engaging, clear, curious");
  const [targetSec, setTargetSec] = useState(40);
  const [notes, setNotes] = useState("");
  const [ttsProvider, setTtsProvider] = useState<TtsProvider>("elevenlabs");
  const [pending, setPending] = useState<PendingCall | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [lastUsage, setLastUsage] = useState("");
  const [scriptDraft, setScriptDraft] = useState<string | null>(null);
  const [terms, setTerms] = useState<string[] | null>(null);
  const [packagingDraft, setPackagingDraft] = useState<Project["packaging"] | null>(null);
  const [transcript, setTranscript] = useState<{ text: string; words: TranscriptWord[] } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Load settings from this browser only.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY);
      // One-time hydration from browser storage; no external system to sync.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
    } catch { /* corrupted storage: start fresh */ }
    setLoaded(true);
  }, []);

  const updateSettings = (next: AiSettings) => {
    setSettings(next);
    try {
      const store = next.remember ? localStorage : sessionStorage;
      const other = next.remember ? sessionStorage : localStorage;
      store.setItem(STORAGE_KEY, JSON.stringify(next));
      other.removeItem(STORAGE_KEY);
    } catch { /* storage full/blocked: settings still work for this session */ }
  };
  const set = (partial: Partial<AiSettings>) => updateSettings({ ...settings, ...partial });

  const forgetKeys = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* ignore */ }
    setSettings({ ...DEFAULT_SETTINGS, remember: settings.remember });
    setNotice("AI keys forgotten — removed from this browser.");
  };

  const chatKey = settings.chatProvider === "gemini" ? settings.geminiKey : settings.openaiKey;
  const chatModel = settings.chatProvider === "gemini" ? settings.geminiModel : settings.openaiModel;
  const targetWords = Math.round(targetSec * 2.25);

  async function aiFetch(path: string, key: string, init: RequestInit, signal: AbortSignal) {
    const res = await fetch(path, {
      ...init,
      signal,
      headers: { ...(init.headers ?? {}), "x-vidbuilder-ai-key": key },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `AI request failed (${res.status}).`);
    }
    return res;
  }

  async function chat(task: Record<string, unknown>, signal: AbortSignal) {
    const res = await aiFetch("/api/ai/chat", chatKey, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: settings.chatProvider, model: chatModel, ...task }),
    }, signal);
    const data = await res.json();
    if (data.usage?.totalTokens) {
      setLastUsage(`Provider reported ${data.usage.totalTokens} tokens (${data.usage.promptTokens ?? "?"} in / ${data.usage.completionTokens ?? "?"} out) on your ${settings.chatProvider === "gemini" ? "Gemini" : "OpenAI"} key.`);
    }
    return data;
  }

  const confirmCall = (call: PendingCall) => {
    setError("");
    setPending(call);
  };

  const runPending = async () => {
    if (!pending) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(pending.label);
    setError("");
    try {
      await pending.run(controller.signal);
      setPending(null);
    } catch (e) {
      if ((e as Error).name === "AbortError") setError("Cancelled. If the provider already processed it, that usage is on your key.");
      else setError(e instanceof Error ? e.message : "AI request failed.");
    } finally {
      setBusy("");
      abortRef.current = null;
    }
  };

  const requireChatKey = (): boolean => {
    if (chatKey.trim()) return true;
    setError(`Add your ${settings.chatProvider === "gemini" ? "Google Gemini" : "OpenAI"} API key in AI settings first — VidBuilder doesn't provide one, and usage is billed to your key.`);
    return false;
  };

  // ---- actions ----
  const generateScript = () => {
    if (!requireChatKey()) return;
    if (!topic.trim()) { setError("Enter a topic first."); return; }
    const prompt = scriptPrompt({ topic, tone, targetWords, notes });
    const est = estimateChatUsage(prompt.map((m) => m.content).join("\n"), targetWords);
    confirmCall({
      label: "Generating script",
      estimate: `≈${est.totalTokens} tokens (${est.inputTokens} in / ~${est.outputTokens} out) on your ${settings.chatProvider} key (${chatModel}).`,
      run: async (signal) => {
        const data = await chat({ task: "script", topic, tone, targetWords, notes }, signal);
        setScriptDraft(data.text);
      },
    });
  };

  const rewriteScript = (mode: RewriteMode) => {
    if (!requireChatKey()) return;
    if (!project.script.trim()) { setError("Write or generate a script first."); return; }
    const words = mode === "shorten" ? Math.max(20, Math.round(countWords(project.script) * 0.7))
      : mode === "expand" ? Math.round(countWords(project.script) * 1.4)
      : countWords(project.script);
    const prompt = rewritePrompt({ mode, script: project.script, targetWords: words });
    const est = estimateChatUsage(prompt.map((m) => m.content).join("\n"), words);
    confirmCall({
      label: `${mode === "improve" ? "Improving" : mode === "shorten" ? "Shortening" : "Expanding"} script`,
      estimate: `≈${est.totalTokens} tokens on your ${settings.chatProvider} key (${chatModel}).`,
      run: async (signal) => {
        const data = await chat({ task: "rewrite", mode, script: project.script, targetWords: words }, signal);
        setScriptDraft(data.text);
      },
    });
  };

  const applyScriptDraft = () => {
    if (!scriptDraft) return;
    patch((p) => ({ ...p, script: scriptDraft, scenes: scenesFromScript(scriptDraft, p.scenes) }));
    setScriptDraft(null);
    setNotice("AI script applied and split into scenes. Verify every claim against your sources before posting.");
  };

  const generateVoiceover = () => {
    const text = project.scenes.length
      ? project.scenes.map((s) => s.text).join(" ")
      : project.script;
    if (!text.trim()) { setError("Write a script or scenes first — that's what gets voiced."); return; }
    const key = ttsProvider === "elevenlabs" ? settings.elevenKey : settings.openaiKey;
    if (!key.trim()) {
      setError(`Add your ${ttsProvider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} API key in AI settings first.`);
      return;
    }
    if (ttsProvider === "elevenlabs" && !settings.elevenVoiceId.trim()) {
      setError("Enter your ElevenLabs voice ID in AI settings (from your ElevenLabs voice library).");
      return;
    }
    confirmCall({
      label: "Generating voiceover",
      estimate: `${text.length} characters billed to your ${ttsProvider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} account (${ttsProvider === "elevenlabs" ? settings.elevenTtsModel : settings.openaiTtsModel}).`,
      run: async (signal) => {
        const res = await aiFetch("/api/ai/tts", key, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: ttsProvider,
            model: ttsProvider === "elevenlabs" ? settings.elevenTtsModel : settings.openaiTtsModel,
            voice: ttsProvider === "elevenlabs" ? settings.elevenVoiceId : settings.openaiTtsVoice,
            text,
          }),
        }, signal);
        const blob = await res.blob();
        const file = new File([blob], `ai-voiceover-${ttsProvider}.mp3`, { type: "audio/mpeg" });
        await onVoiceoverFile(file);
        setNotice("AI voiceover set as project voiceover. Use “Snap scenes to voiceover” (or transcribe for exact timing).");
      },
    });
  };

  const transcribeVoiceover = () => {
    if (!project.voiceover) { setError("Add a voiceover first (upload or generate one)."); return; }
    if (project.scenes.length === 0) { setError("Split your script into scenes first so timings can align to them."); return; }
    const provider = settings.sttProvider;
    const key = provider === "elevenlabs" ? settings.elevenKey : settings.openaiKey;
    if (!key.trim()) {
      setError(`Add your ${provider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} API key in AI settings first.`);
      return;
    }
    const sizeMb = ((project.voiceover.size || 0) / 1048576).toFixed(1);
    confirmCall({
      label: "Transcribing voiceover",
      estimate: `${project.voiceoverDurationSec ? `${project.voiceoverDurationSec.toFixed(0)}s of audio` : "Your voiceover"} (${sizeMb} MB) billed to your ${provider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} account.`,
      run: async (signal) => {
        const blob = await getMedia(project.voiceover!.mediaId);
        if (!blob) throw new Error("Voiceover file isn't in this browser (cloud-only media can't be transcribed here yet). Re-upload it, then retry.");
        const form = new FormData();
        form.append("provider", provider);
        form.append("model", provider === "elevenlabs" ? settings.elevenSttModel : settings.openaiSttModel);
        form.append("file", new File([blob], project.voiceover!.name || "voiceover.mp3", { type: blob.type || "audio/mpeg" }));
        const res = await aiFetch("/api/ai/transcribe", key, { method: "POST", body: form }, signal);
        const data = await res.json();
        setTranscript({ text: data.text, words: data.words ?? [] });
        if (!data.words?.length) setError("Transcript returned without word timestamps — scene timing can't be aligned from it. Proportional “Snap scenes” still works.");
      },
    });
  };

  const applyTranscriptTiming = () => {
    if (!transcript) return;
    const aligned = alignWordsToScenes(project.scenes.map((s) => s.text), transcript.words);
    if (!aligned) { setError("Couldn't align that transcript to your scenes."); return; }
    patch((p) => ({
      ...p,
      settings: { ...p.settings, wordHighlight: true },
      scenes: p.scenes.map((s, i) => ({
        ...s,
        durationSec: aligned[i].durationSec,
        wordTimings: aligned[i].wordTimings,
      })),
    }));
    setTranscript(null);
    setNotice("Scene timings set from real speech — caption highlight now follows the voice. Script text was not changed.");
  };

  const suggestVisuals = () => {
    if (!requireChatKey()) return;
    if (project.scenes.length === 0) { setError("Split your script into scenes first."); return; }
    const sceneTexts = project.scenes.map((s) => s.text);
    const prompt = visualTermsPrompt(sceneTexts);
    const est = estimateChatUsage(prompt.map((m) => m.content).join("\n"), sceneTexts.length * 4);
    confirmCall({
      label: "Suggesting visuals",
      estimate: `One call for all ${sceneTexts.length} scenes, ≈${est.totalTokens} tokens on your ${settings.chatProvider} key (${chatModel}).`,
      run: async (signal) => {
        const data = await chat({ task: "visual-terms", sceneTexts }, signal);
        setTerms(data.terms);
      },
    });
  };

  const suggestPackaging = () => {
    if (!requireChatKey()) return;
    if (!project.script.trim() && project.scenes.length === 0) { setError("Write a script first."); return; }
    const script = project.script || project.scenes.map((s) => s.text).join(" ");
    const prompt = packagingPrompt({ title: project.title, script, template: project.settings.template });
    const est = estimateChatUsage(prompt.map((m) => m.content).join("\n"), 120);
    confirmCall({
      label: "Suggesting packaging",
      estimate: `≈${est.totalTokens} tokens on your ${settings.chatProvider} key (${chatModel}).`,
      run: async (signal) => {
        const data = await chat({ task: "packaging", title: project.title, script, template: project.settings.template }, signal);
        setPackagingDraft(data.packaging);
      },
    });
  };

  if (!loaded) return null;

  return (
    <section className="space-y-4 rounded-lg border border-border p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <Sparkles className="h-4 w-4" /> AI assist <span className="text-xs font-medium text-muted-foreground">bring your own key — usage billed to your provider account</span>
      </h2>

      {/* Settings */}
      <div className="space-y-3 rounded-md border border-border p-3">
        <p className="flex items-center gap-1 text-sm font-medium"><KeyRound className="h-4 w-4" /> Your API keys</p>
        <p className="text-xs text-muted-foreground">
          Keys are stored <strong>only in this browser</strong> and sent per-request through VidBuilder&apos;s
          server to the provider you chose — never stored or logged server-side. Content you send
          (script, audio) goes to that provider under their terms. Anyone with access to this
          browser profile could read saved keys, so use session-only mode on shared devices.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>OpenAI key (script, voice, transcription)</label>
            <input type="password" autoComplete="off" className={inputCls} placeholder="sk-…"
              value={settings.openaiKey} onChange={(e) => set({ openaiKey: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Google Gemini key (script)</label>
            <input type="password" autoComplete="off" className={inputCls} placeholder="AIza…"
              value={settings.geminiKey} onChange={(e) => set({ geminiKey: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>ElevenLabs key (voice, transcription)</label>
            <input type="password" autoComplete="off" className={inputCls} placeholder="sk_…"
              value={settings.elevenKey} onChange={(e) => set({ elevenKey: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>ElevenLabs voice ID</label>
            <input className={inputCls} placeholder="from your ElevenLabs voice library"
              value={settings.elevenVoiceId} onChange={(e) => set({ elevenVoiceId: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>Script provider</label>
            <select className={inputCls} value={settings.chatProvider}
              onChange={(e) => set({ chatProvider: e.target.value as ChatProvider })}>
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Script model</label>
            <input className={inputCls}
              value={chatModel}
              onChange={(e) => set(settings.chatProvider === "gemini" ? { geminiModel: e.target.value } : { openaiModel: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>ElevenLabs TTS model</label>
            <input className={inputCls} value={settings.elevenTtsModel}
              onChange={(e) => set({ elevenTtsModel: e.target.value })} />
          </div>
          <div>
            <label className={labelCls}>OpenAI TTS model / voice</label>
            <div className="flex gap-2">
              <input className={inputCls} value={settings.openaiTtsModel}
                onChange={(e) => set({ openaiTtsModel: e.target.value })} />
              <input className={inputCls} value={settings.openaiTtsVoice}
                onChange={(e) => set({ openaiTtsVoice: e.target.value })} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Transcription provider</label>
            <select className={inputCls} value={settings.sttProvider}
              onChange={(e) => set({ sttProvider: e.target.value as SttProvider })}>
              <option value="openai">OpenAI Whisper</option>
              <option value="elevenlabs">ElevenLabs Scribe</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Transcription model</label>
            <input className={inputCls}
              value={settings.sttProvider === "elevenlabs" ? settings.elevenSttModel : settings.openaiSttModel}
              onChange={(e) => set(settings.sttProvider === "elevenlabs" ? { elevenSttModel: e.target.value } : { openaiSttModel: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.remember}
              onChange={(e) => set({ remember: e.target.checked })} />
            Remember keys on this device (off = this browser session only)
          </label>
          <Button size="sm" variant="outline" onClick={forgetKeys}>
            <Trash2 className="mr-1 h-4 w-4" /> Forget keys
          </Button>
        </div>
      </div>

      {/* Script */}
      <div className="space-y-2">
        <p className="text-sm font-medium">AI script</p>
        <input className={inputCls} placeholder="Topic, e.g. The rabbit that charged Napoleon" value={topic}
          onChange={(e) => setTopic(e.target.value)} />
        <div className="flex gap-2">
          <input className={inputCls} placeholder="Tone/style" value={tone} onChange={(e) => setTone(e.target.value)} />
          <label className="flex shrink-0 items-center gap-1 text-sm">
            <input type="number" min={15} max={90} className="w-20 rounded-md border border-border bg-background px-2 py-2"
              value={targetSec} onChange={(e) => setTargetSec(Math.min(90, Math.max(15, Number(e.target.value) || 40)))} />
            sec (~{targetWords} words)
          </label>
        </div>
        <textarea className={`${inputCls} min-h-20`} placeholder="Facts/notes the AI may use (optional). It is told to use only these — still verify every claim yourself."
          value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={generateScript} disabled={!!busy}>Generate script</Button>
          <Button size="sm" variant="outline" onClick={() => rewriteScript("improve")} disabled={!!busy}>Improve script</Button>
          <Button size="sm" variant="outline" onClick={() => rewriteScript("shorten")} disabled={!!busy}>Shorten</Button>
          <Button size="sm" variant="outline" onClick={() => rewriteScript("expand")} disabled={!!busy}>Expand</Button>
        </div>
        <p className="text-xs text-muted-foreground">AI output is not fact-checked. Verify claims against the documented record before posting.</p>
        {scriptDraft !== null && (
          <div className="space-y-2 rounded-md border border-primary p-3">
            <p className="text-sm font-medium">AI draft ({countWords(scriptDraft)} words) — review before applying</p>
            <p className="whitespace-pre-wrap text-sm">{scriptDraft}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={applyScriptDraft}>Apply + split into scenes</Button>
              <Button size="sm" variant="outline" onClick={() => setScriptDraft(null)}>Discard</Button>
            </div>
          </div>
        )}
      </div>

      {/* Voice + transcription */}
      <div className="space-y-2 border-t border-border pt-3">
        <p className="text-sm font-medium">AI voiceover & timing</p>
        <div className="flex flex-wrap gap-2">
          <select className="rounded-md border border-border bg-background px-2 py-2 text-sm" value={ttsProvider}
            onChange={(e) => setTtsProvider(e.target.value as TtsProvider)}>
            <option value="elevenlabs">ElevenLabs voice</option>
            <option value="openai">OpenAI voice</option>
          </select>
          <Button size="sm" onClick={generateVoiceover} disabled={!!busy}>Generate voiceover from script</Button>
          <Button size="sm" variant="outline" onClick={transcribeVoiceover} disabled={!!busy}>
            Transcribe voiceover for exact timing
          </Button>
        </div>
        {transcript && (
          <div className="space-y-2 rounded-md border border-primary p-3">
            <p className="text-sm font-medium">Transcript ({transcript.words.length} timed words)</p>
            <p className="max-h-32 overflow-y-auto whitespace-pre-wrap text-sm">{transcript.text}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={applyTranscriptTiming} disabled={transcript.words.length === 0}>
                Apply scene timings from speech
              </Button>
              <Button size="sm" variant="outline" onClick={() => setTranscript(null)}>Discard</Button>
            </div>
            <p className="text-xs text-muted-foreground">Applying only changes scene durations + caption highlight timing. Your script text is never overwritten.</p>
          </div>
        )}
      </div>

      {/* Visuals + packaging */}
      <div className="space-y-2 border-t border-border pt-3">
        <p className="text-sm font-medium">Visuals & packaging</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={suggestVisuals} disabled={!!busy}>
            Suggest stock search terms for all scenes
          </Button>
          <Button size="sm" variant="outline" onClick={suggestPackaging} disabled={!!busy}>
            Suggest title / caption / hashtags
          </Button>
        </div>
        {terms && (
          <ul className="space-y-1 text-sm">
            {terms.map((term, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Scene {i + 1}:</span>
                <span className="font-medium">{term}</span>
                <Button size="sm" variant="outline" onClick={() => onUseStockTerm(i, term)}>
                  <Search className="mr-1 h-3.5 w-3.5" /> Search stock
                </Button>
                <button className="inline-flex items-center gap-1 underline"
                  onClick={() => { navigator.clipboard?.writeText(term).catch(() => undefined); setNotice(`Copied “${term}”.`); }}>
                  <Copy className="h-3.5 w-3.5" /> copy
                </button>
              </li>
            ))}
          </ul>
        )}
        {packagingDraft && (
          <div className="space-y-2 rounded-md border border-primary p-3 text-sm">
            <p className="font-medium">Suggested packaging — editable after applying, never auto-posted</p>
            <p><strong>Title:</strong> {packagingDraft.title}</p>
            <p className="whitespace-pre-wrap"><strong>Caption:</strong> {packagingDraft.caption}</p>
            <p><strong>Hashtags:</strong> {packagingDraft.hashtags}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => {
                patch((p) => ({ ...p, packaging: packagingDraft }));
                setPackagingDraft(null);
                setNotice("Packaging suggestions applied — edit them in the Packaging section.");
              }}>Apply to packaging fields</Button>
              <Button size="sm" variant="outline" onClick={() => setPackagingDraft(null)}>Discard</Button>
            </div>
          </div>
        )}
      </div>

      {/* Confirm / status */}
      {pending && (
        <div className="space-y-2 rounded-md border border-primary bg-muted/40 p-3 text-sm">
          <p className="font-medium">Confirm paid AI call — {pending.label}</p>
          <p className="text-muted-foreground">{pending.estimate} Estimates only; your provider bills actual usage to your key.</p>
          {busy ? (
            <div className="flex items-center gap-2">
              <span>{busy}…</span>
              <Button size="sm" variant="outline" onClick={() => abortRef.current?.abort()}>
                <X className="mr-1 h-4 w-4" /> Cancel
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" onClick={runPending}>Confirm — use my key</Button>
              <Button size="sm" variant="outline" onClick={() => setPending(null)}>Cancel</Button>
            </div>
          )}
        </div>
      )}
      {lastUsage && <p className="text-xs text-muted-foreground">{lastUsage}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
