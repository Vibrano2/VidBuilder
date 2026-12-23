import type { Packaging, Project, Scene } from "./types";
import { newId } from "./types";

export const WORDS_PER_SECOND = 2.25;
export const MAX_EXPORT_SEC = 90;

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function estimateDurationSec(text: string): number {
  return countWords(text) / WORDS_PER_SECOND;
}

/** Split a script into scenes, one per sentence. */
export function splitScript(script: string): string[] {
  const clean = script.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) ?? [clean];
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function scenesFromScript(script: string, existing: Scene[] = []): Scene[] {
  return splitScript(script).map((text, i) => {
    const prev = existing[i];
    return {
      id: prev?.id ?? newId(),
      text,
      durationSec: prev?.durationSec ?? Math.max(1.2, estimateDurationSec(text)),
      media: prev?.media,
      kenBurns: prev?.kenBurns ?? true,
      fit: prev?.fit ?? "fill",
    };
  });
}

export function totalDurationSec(scenes: Scene[]): number {
  return scenes.reduce((sum, s) => sum + Math.max(0, s.durationSec), 0);
}

/**
 * Distribute a total duration across scenes proportionally to word count
 * (minimum 0.8s each), summing exactly to totalSec.
 */
export function distributeDurations(scenes: Scene[], totalSec: number): Scene[] {
  if (scenes.length === 0 || totalSec <= 0) return scenes;
  const weights = scenes.map((s) => Math.max(1, countWords(s.text)));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const min = Math.min(0.8, totalSec / scenes.length);
  const remaining = totalSec - min * scenes.length;
  const durations = weights.map((w) => min + (remaining * w) / weightSum);
  // Fix rounding drift on the last scene so the sum is exact.
  const drift = totalSec - durations.reduce((a, b) => a + b, 0);
  durations[durations.length - 1] += drift;
  return scenes.map((s, i) => ({ ...s, durationSec: Math.round(durations[i] * 100) / 100 }));
}

/** Which scene is active at time t, and progress within it (0–1). */
export function sceneAtTime(
  scenes: Scene[],
  t: number,
): { index: number; progress: number; start: number } | null {
  let start = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(0.01, scenes[i].durationSec);
    if (t < start + dur || i === scenes.length - 1) {
      return { index: i, progress: Math.min(1, Math.max(0, (t - start) / dur)), start };
    }
    start += dur;
  }
  return null;
}

export function packagingText(project: Project): string {
  const p: Packaging = project.packaging;
  const lines = [
    `Title: ${p.title || project.title}`,
    "",
    "Caption:",
    p.caption || "",
    "",
    `Hashtags: ${p.hashtags || ""}`,
    "",
    `Duration: ${totalDurationSec(project.scenes).toFixed(1)}s · ${project.scenes.length} scenes · Template: ${project.settings.template}`,
  ];
  const credits = project.scenes
    .map((s) => s.media)
    .filter((m) => m?.source === "pexels")
    .map((m) => `- ${m!.name}${m!.author ? ` by ${m!.author}` : ""} (Pexels${m!.sourceUrl ? `: ${m!.sourceUrl}` : ""})`);
  if (credits.length) lines.push("", "Stock credits:", ...credits);
  return lines.join("\n") + "\n";
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
