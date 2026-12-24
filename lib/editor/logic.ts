import type {
  AspectRatio,
  CaptionAnimation,
  CaptionStyle,
  CaptionStyleId,
  ExportTier,
  FrameSize,
  OverlayPosition,
  Packaging,
  Project,
  Scene,
  TextOverlay,
  TransitionId,
  WatermarkCorner,
} from "./types";
import {
  ASPECT_RATIO_INFO,
  ASPECT_RATIOS,
  CAPTION_STYLES,
  CAPTION_STYLE_IDS,
  DEFAULT_ASPECT_RATIO,
  DEFAULT_CAPTION_STYLE,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_SFX_VOLUME,
  MUSIC_TRACKS,
  MUSIC_TRACK_IDS,
  SFX,
  SFX_IDS,
  DEFAULT_WATERMARK_CORNER,
  DEFAULT_WATERMARK_OPACITY,
  OVERLAY_POSITIONS,
  OVERLAY_STYLES,
  TEMPLATE_IDS,
  TRANSITION_IDS,
  WATERMARK_CORNERS,
  emptyProject,
  newId,
} from "./types";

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
      transition: prev?.transition ?? "none",
      overlay: prev?.overlay,
      sfx: prev?.sfx,
    };
  });
}

export function totalDurationSec(scenes: Scene[]): number {
  return scenes.reduce((sum, s) => sum + Math.max(0, s.durationSec), 0);
}

/** Resolve an aspect ratio (possibly absent/invalid in old JSON); unknown
 *  values fall back to 9:16, the original vertical frame. */
export function resolveAspectRatio(value: AspectRatio | undefined): AspectRatio {
  return isOneOf(ASPECT_RATIOS, value) ? value : DEFAULT_ASPECT_RATIO;
}

export interface ExportSize extends FrameSize {
  /** Display label, e.g. "1920×1080". */
  label: string;
  /** Wire/recording form, e.g. "1920x1080" (export quota + records). */
  resolution: string;
}

/** Export frame size for a ratio + quality tier (720/1080 = short side):
 *  9:16 720×1280/1080×1920, 1:1 720×720/1080×1080, 16:9 1280×720/1920×1080. */
export function exportSize(
  aspectRatio: AspectRatio | undefined,
  tier: ExportTier,
): ExportSize {
  const { width, height } = ASPECT_RATIO_INFO[resolveAspectRatio(aspectRatio)].sizes[tier];
  return { width, height, label: `${width}×${height}`, resolution: `${width}x${height}` };
}

/** Preview canvas size for a ratio (short side 540, export proportions). */
export function previewSize(aspectRatio: AspectRatio | undefined): FrameSize {
  return ASPECT_RATIO_INFO[resolveAspectRatio(aspectRatio)].preview;
}

/** Truthful platform-suitability note for a ratio (packaging/schedule). */
export function aspectRatioPlatformNote(aspectRatio: AspectRatio | undefined): string {
  return ASPECT_RATIO_INFO[resolveAspectRatio(aspectRatio)].platformNote;
}

/**
 * True when a recorded resolution string ("1920x1080") is the 1080
 * full-quality tier — i.e. its short side is at least 1080 — at any
 * aspect ratio. 1280×720 is the 720 tier despite its long side, so plan
 * gating keys off the short side, not a "1080" substring. Unparseable
 * values are not the 1080 tier.
 */
export function isFullQualityResolution(resolution: string): boolean {
  const m = /^(\d+)x(\d+)$/.exec(resolution.trim());
  if (!m) return false;
  return Math.min(Number(m[1]), Number(m[2])) >= 1080;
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
    `Aspect ratio: ${resolveAspectRatio(project.settings.aspectRatio)} (exports ${exportSize(project.settings.aspectRatio, "720").label} or ${exportSize(project.settings.aspectRatio, "1080").label})`,
    aspectRatioPlatformNote(project.settings.aspectRatio),
    "VidBuilder does not post this for you — upload the exported MP4 in the platform app (or your scheduler) and paste the caption above.",
  ];
  const credits = project.scenes
    .map((s) => s.media)
    .filter((m) => m?.source === "pexels")
    .map((m) => `- ${m!.name}${m!.author ? ` by ${m!.author}` : ""} (Pexels${m!.sourceUrl ? `: ${m!.sourceUrl}` : ""})`);
  if (credits.length) lines.push("", "Stock credits:", ...credits);
  if (project.libraryMusicId && project.libraryMusicId in MUSIC_TRACKS) {
    lines.push("", `Music: ${MUSIC_TRACKS[project.libraryMusicId].name} (VidBuilder built-in, generated in-browser — free to use in your videos, no credit required)`);
  }
  const sfxUsed = [...new Set(project.scenes.map((sc) => sc.sfx).filter((id) => id && id in SFX))];
  if (sfxUsed.length) {
    lines.push(`Sound effects: ${sfxUsed.map((id) => SFX[id!].name).join(", ")} (VidBuilder built-in, generated in-browser — free to use, no credit required)`);
  }
  return lines.join("\n") + "\n";
}


/** Resolve a caption style id (possibly absent/invalid in old JSON) to its
 *  preset; unknown values fall back to Classic, the original look. */
export function resolveCaptionStyle(id: CaptionStyleId | undefined): CaptionStyle {
  return CAPTION_STYLES[isOneOf(CAPTION_STYLE_IDS, id) ? id : DEFAULT_CAPTION_STYLE];
}

/**
 * Index of the word being spoken at sceneProgress (0–1), or -1 when word
 * highlighting is off / there are no words. Uses transcript word timings
 * when present, otherwise spreads words evenly across the scene.
 */
export function activeWordIndex(
  scene: Scene,
  sceneProgress: number,
  wordHighlight: boolean,
): number {
  const words = scene.text.split(/\s+/).filter(Boolean);
  if (!wordHighlight || words.length === 0) return -1;
  const progress = clamp01(sceneProgress);
  const timings = scene.wordTimings;
  if (timings && timings.length > 0) {
    const t = progress * scene.durationSec;
    let idx = timings.findIndex((w) => t < w.endSec);
    if (idx < 0) idx = timings.length - 1;
    return Math.min(words.length - 1, Math.round((idx / timings.length) * words.length));
  }
  return Math.min(words.length - 1, Math.floor(progress * words.length));
}

export type CaptionWordState = "active" | "spoken" | "upcoming" | "plain";

/** How one caption word renders under a preset's animation. "none" (and
 *  highlight-off, activeWord < 0) renders every word plain. */
export function captionWordState(
  animation: CaptionAnimation,
  wordIndex: number,
  activeWord: number,
): CaptionWordState {
  if (animation === "none" || activeWord < 0) return "plain";
  if (wordIndex === activeWord) return "active";
  if (animation === "karaoke") return wordIndex < activeWord ? "spoken" : "upcoming";
  return "plain";
}

/** Bold Pop scale for the active word: starts enlarged when the word
 *  becomes active and eases back to rest over ~0.18s. */
export function captionPopScale(elapsedInWordSec: number): number {
  if (!Number.isFinite(elapsedInWordSec) || elapsedInWordSec <= 0) return 1.22;
  const p = clamp01(elapsedInWordSec / 0.18);
  return 1 + 0.22 * (1 - p) ** 2;
}

/** Seconds since the active word became active (even-spread estimate, or
 *  the transcript timing when available). Feeds captionPopScale. */
export function activeWordElapsedSec(scene: Scene, sceneProgress: number, activeWord: number): number {
  if (activeWord < 0) return Number.POSITIVE_INFINITY;
  const words = scene.text.split(/\s+/).filter(Boolean);
  const elapsed = clamp01(sceneProgress) * scene.durationSec;
  const timings = scene.wordTimings;
  if (timings && timings.length > 0 && words.length > 0) {
    const idx = Math.min(timings.length - 1, Math.floor((activeWord / words.length) * timings.length));
    return Math.max(0, elapsed - timings[idx].startSec);
  }
  if (words.length === 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, elapsed - (activeWord / words.length) * scene.durationSec);
}

export function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** How long a scene transition-in runs, capped at half the scene so a
 *  short scene still gets time at rest. */
export const TRANSITION_SEC = 0.45;

export interface TransitionState {
  /** Opacity of the incoming scene layer, 0–1. */
  alpha: number;
  /** Horizontal offset of the incoming scene layer, as a fraction of
   *  frame width (positive = still off to the right). */
  offsetXFraction: number;
  /** Scale of the incoming scene layer about the frame centre. */
  scale: number;
}

const TRANSITION_REST: TransitionState = { alpha: 1, offsetXFraction: 0, scale: 1 };

/**
 * Pure transition math shared by preview and export (via drawFrame).
 * At/after the transition window — and for "none" — the scene is at rest.
 */
export function transitionState(
  transition: TransitionId | undefined,
  sceneElapsedSec: number,
  sceneDurationSec: number,
): TransitionState {
  if (!transition || transition === "none") return TRANSITION_REST;
  const window = Math.min(TRANSITION_SEC, Math.max(0, sceneDurationSec) / 2);
  if (window <= 0 || sceneElapsedSec >= window) return TRANSITION_REST;
  const p = clamp01(sceneElapsedSec / window);
  const eased = 1 - (1 - p) ** 3; // easeOutCubic
  switch (transition) {
    case "fade":
      return { alpha: eased, offsetXFraction: 0, scale: 1 };
    case "slide":
      return { alpha: 1, offsetXFraction: 1 - eased, scale: 1 };
    case "zoom":
      // Starts punched-in and settles to rest, so no frame edge is exposed.
      return { alpha: 1, offsetXFraction: 0, scale: 1 + 0.18 * (1 - eased) };
  }
}

export function defaultOverlay(text = ""): TextOverlay {
  return { text, position: "lower-third", style: "banner" };
}

/** Vertical centre of a text overlay, as a fraction of frame height.
 *  Lower-third sits above the default bottom captions. */
export function overlayCenterYFraction(position: OverlayPosition): number {
  switch (position) {
    case "top":
      return 0.16;
    case "center":
      return 0.5;
    case "lower-third":
      return 0.68;
  }
}

/**
 * Where a logo/watermark image sits in the frame: aspect preserved, width
 * capped at 22% of frame width and height at 12% of frame height, inset
 * by a margin of 4% of the frame's short side from its corner (so the
 * inset is the same visual distance at 9:16, 1:1 and 16:9). Null for
 * unusable dimensions.
 */
export function watermarkRect(
  corner: WatermarkCorner,
  frameWidth: number,
  frameHeight: number,
  imageWidth: number,
  imageHeight: number,
): { x: number; y: number; width: number; height: number } | null {
  if (!(frameWidth > 0 && frameHeight > 0 && imageWidth > 0 && imageHeight > 0)) return null;
  const scale = Math.min(
    (frameWidth * 0.22) / imageWidth,
    (frameHeight * 0.12) / imageHeight,
  );
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const margin = Math.min(frameWidth, frameHeight) * 0.04;
  const x = corner.endsWith("left") ? margin : frameWidth - margin - width;
  const y = corner.startsWith("top") ? margin : frameHeight - margin - height;
  return { x, y, width, height };
}

const isOneOf = <T extends string>(values: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (values as readonly string[]).includes(v);

function normalizeOverlay(overlay: TextOverlay | undefined): TextOverlay | undefined {
  if (!overlay || typeof overlay !== "object" || typeof overlay.text !== "string") {
    return undefined;
  }
  return {
    text: overlay.text,
    position: isOneOf(OVERLAY_POSITIONS, overlay.position) ? overlay.position : "lower-third",
    style: isOneOf(OVERLAY_STYLES, overlay.style) ? overlay.style : "banner",
  };
}

/**
 * Fill defaults for fields added after a project was saved (aspect ratio,
 * transitions, overlays, watermark, caption style, library music/SFX) and
 * repair invalid values, so old local (IndexedDB) and cloud projects load
 * unchanged in appearance and sound: 9:16 vertical frame, no transition,
 * no overlay, no watermark, Classic captions, no library music, no scene
 * SFX, and the saved music volume kept exactly (only a missing/invalid
 * volume falls back to the -6.0 dB half-voice default). Everything else
 * is preserved as-is.
 */
export function normalizeProject(project: Project): Project {
  const defaults = emptyProject().settings;
  const settings = { ...defaults, ...(project.settings ?? {}) };
  return {
    ...project,
    // Uploaded music wins over a library pick if hand-edited JSON has both.
    libraryMusicId:
      !project.music && isOneOf(MUSIC_TRACK_IDS, project.libraryMusicId)
        ? project.libraryMusicId
        : undefined,
    scenes: (project.scenes ?? []).map((scene) => ({
      ...scene,
      transition: isOneOf(TRANSITION_IDS, scene.transition) ? scene.transition : "none",
      overlay: normalizeOverlay(scene.overlay),
      sfx: isOneOf(SFX_IDS, scene.sfx) ? scene.sfx : undefined,
    })),
    settings: {
      ...settings,
      aspectRatio: resolveAspectRatio(settings.aspectRatio),
      template: isOneOf(TEMPLATE_IDS, settings.template)
        ? settings.template
        : "faceless-story",
      captionStyle: isOneOf(CAPTION_STYLE_IDS, settings.captionStyle)
        ? settings.captionStyle
        : DEFAULT_CAPTION_STYLE,
      watermarkCorner: isOneOf(WATERMARK_CORNERS, settings.watermarkCorner)
        ? settings.watermarkCorner
        : DEFAULT_WATERMARK_CORNER,
      watermarkOpacity:
        typeof settings.watermarkOpacity === "number" &&
        Number.isFinite(settings.watermarkOpacity)
          ? clamp01(settings.watermarkOpacity)
          : DEFAULT_WATERMARK_OPACITY,
      musicVolume:
        typeof settings.musicVolume === "number" && Number.isFinite(settings.musicVolume)
          ? clamp01(settings.musicVolume)
          : DEFAULT_MUSIC_VOLUME,
      sfxVolume:
        typeof settings.sfxVolume === "number" && Number.isFinite(settings.sfxVolume)
          ? clamp01(settings.sfxVolume)
          : DEFAULT_SFX_VOLUME,
      // Brand-kit accent override: only a #rrggbb hex survives; anything
      // else falls back to the template accent (pre-Slice-6 appearance).
      accentColor:
        typeof settings.accentColor === "string"
        && /^#[0-9a-fA-F]{6}$/.test(settings.accentColor)
          ? settings.accentColor.toLowerCase()
          : undefined,
    },
  };
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
