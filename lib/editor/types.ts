export const TEMPLATE_IDS = [
  "faceless-story",
  "facts-quotes",
  "product-promo",
  "news-flash",
  "quote-card",
  "listicle",
  "tutorial",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type CaptionPosition = "top" | "center" | "bottom";

/** Caption style presets: font weight/size, colours, backdrop and the
 *  word-animation treatment, rendered identically in preview and export. */
export const CAPTION_STYLE_IDS = [
  "classic",
  "bold-pop",
  "karaoke",
  "highlight-box",
  "minimal",
] as const;
export type CaptionStyleId = (typeof CAPTION_STYLE_IDS)[number];
export const DEFAULT_CAPTION_STYLE: CaptionStyleId = "classic";

export type CaptionAnimation = "highlight" | "pop" | "karaoke" | "box" | "none";

export interface CaptionStyle {
  name: string;
  blurb: string;
  fontWeight: number;
  /** Multiplies the project's captionSize slider. */
  sizeScale: number;
  textColor: string;
  /** Active-word colour; "accent" = the template accent. */
  highlightColor: string;
  /** Karaoke only: words not yet spoken. */
  upcomingColor: string;
  /** Backdrop pill colour; "accent" = template accent, "none" = no pill. */
  background: string;
  animation: CaptionAnimation;
}

export const CAPTION_STYLES: Record<CaptionStyleId, CaptionStyle> = {
  classic: {
    name: "Classic",
    blurb: "Bold white words on a dark pill, active word in the accent.",
    fontWeight: 800,
    sizeScale: 1,
    textColor: "#ffffff",
    highlightColor: "accent",
    upcomingColor: "#ffffff",
    background: "rgba(0,0,0,0.45)",
    animation: "highlight",
  },
  "bold-pop": {
    name: "Bold Pop",
    blurb: "Extra-bold dark words on an accent pill; the active word pops.",
    fontWeight: 900,
    sizeScale: 1.12,
    textColor: "#111111",
    highlightColor: "#ffffff",
    upcomingColor: "#111111",
    background: "accent",
    animation: "pop",
  },
  karaoke: {
    name: "Karaoke",
    blurb: "Upcoming words dimmed; spoken words light up one by one.",
    fontWeight: 800,
    sizeScale: 1,
    textColor: "#ffffff",
    highlightColor: "accent",
    upcomingColor: "rgba(255,255,255,0.4)",
    background: "rgba(0,0,0,0.65)",
    animation: "karaoke",
  },
  "highlight-box": {
    name: "Highlight Box",
    blurb: "Active word boxed in the accent, the rest on a dark pill.",
    fontWeight: 800,
    sizeScale: 1.05,
    textColor: "#ffffff",
    highlightColor: "#111111",
    upcomingColor: "#ffffff",
    background: "rgba(0,0,0,0.45)",
    animation: "box",
  },
  minimal: {
    name: "Minimal",
    blurb: "Smaller, lighter words with a soft shadow and no backdrop.",
    fontWeight: 600,
    sizeScale: 0.85,
    textColor: "#ffffff",
    highlightColor: "#ffffff",
    upcomingColor: "#ffffff",
    background: "none",
    animation: "none",
  },
};
export type MediaKind = "image" | "video" | "audio";

/**
 * Project aspect ratio. 9:16 is the original (and default) vertical short;
 * 1:1 and 16:9 reflow the same templates/captions/overlays/watermark in
 * the shared draw path. Export tiers keep the same short side at every
 * ratio, so the 1080 tier means the same quality (and plan gate) for all.
 */
export const ASPECT_RATIOS = ["9:16", "1:1", "16:9"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
export const DEFAULT_ASPECT_RATIO: AspectRatio = "9:16";

/** Export quality tier: the frame's short side in pixels. */
export type ExportTier = "720" | "1080";

export interface FrameSize {
  width: number;
  height: number;
}

export const ASPECT_RATIO_INFO: Record<
  AspectRatio,
  {
    name: string;
    blurb: string;
    /** Truthful platform-suitability note for packaging/schedule text. */
    platformNote: string;
    /** Preview canvas size (short side 540, same proportions as export). */
    preview: FrameSize;
    sizes: Record<ExportTier, FrameSize>;
  }
> = {
  "9:16": {
    name: "Vertical 9:16",
    blurb: "Full-screen vertical for TikTok, Instagram Reels and YouTube Shorts.",
    platformNote:
      "9:16 vertical — sized for TikTok, Instagram Reels and YouTube Shorts.",
    preview: { width: 540, height: 960 },
    sizes: {
      "720": { width: 720, height: 1280 },
      "1080": { width: 1080, height: 1920 },
    },
  },
  "1:1": {
    name: "Square 1:1",
    blurb: "Square feed video; vertical feeds may letterbox or crop it.",
    platformNote:
      "1:1 square — suits square feed posts (e.g. Instagram/Facebook feed); TikTok, Reels and Shorts are vertical-first and may letterbox or crop it.",
    preview: { width: 540, height: 540 },
    sizes: {
      "720": { width: 720, height: 720 },
      "1080": { width: 1080, height: 1080 },
    },
  },
  "16:9": {
    name: "Landscape 16:9",
    blurb: "Landscape for regular YouTube videos and widescreen players.",
    platformNote:
      "16:9 landscape — sized for regular YouTube videos and widescreen players; it is not a full-screen TikTok, Reels or Shorts format.",
    preview: { width: 960, height: 540 },
    sizes: {
      "720": { width: 1280, height: 720 },
      "1080": { width: 1920, height: 1080 },
    },
  },
};

/**
 * Built-in music/SFX starter library. Every sound is synthesized in the
 * browser from the deterministic recipes in lib/editor/audio-library.ts —
 * no audio files, no samples, nothing copyrighted. Licence: generated by
 * VidBuilder itself, free to use in videos you make with it (see README).
 */
export const MUSIC_TRACK_IDS = [
  "dawn-arpeggio",
  "bright-pulse",
  "deep-focus",
  "story-tension",
  "playful-bounce",
  "night-drive",
] as const;
export type MusicTrackId = (typeof MUSIC_TRACK_IDS)[number];

export const MUSIC_TRACKS: Record<
  MusicTrackId,
  { name: string; blurb: string; bpm: number }
> = {
  "dawn-arpeggio": {
    name: "Dawn Arpeggio",
    blurb: "Gentle major-key plucks for calm stories and facts.",
    bpm: 76,
  },
  "bright-pulse": {
    name: "Bright Pulse",
    blurb: "Upbeat chord pulses for promos and listicles.",
    bpm: 112,
  },
  "deep-focus": {
    name: "Deep Focus",
    blurb: "Slow minor pads for serious or reflective topics.",
    bpm: 60,
  },
  "story-tension": {
    name: "Story Tension",
    blurb: "Low minor pulse that builds under a strange-history hook.",
    bpm: 84,
  },
  "playful-bounce": {
    name: "Playful Bounce",
    blurb: "Bouncy major groove for light, funny shorts.",
    bpm: 120,
  },
  "night-drive": {
    name: "Night Drive",
    blurb: "Synth bass and arpeggio for tech and city topics.",
    bpm: 100,
  },
};

/** Per-scene sound effect, played at the scene start. Absent = none. */
export const SFX_IDS = ["whoosh", "pop", "ding", "riser", "thump"] as const;
export type SfxId = (typeof SFX_IDS)[number];

export const SFX: Record<SfxId, { name: string; blurb: string }> = {
  whoosh: { name: "Whoosh", blurb: "Filtered noise sweep into the scene." },
  pop: { name: "Pop", blurb: "Short pitch-drop blip for a reveal." },
  ding: { name: "Ding", blurb: "Bright bell for a key fact or number." },
  riser: { name: "Riser", blurb: "Rising sweep that lands on the scene." },
  thump: { name: "Thump", blurb: "Low impact hit for a dramatic beat." },
};

/**
 * Owner rule: music (and SFX) sit at half the voice level by default —
 * exactly -6.0 dB relative to the voiceover (gain 1.0). No ducking, no
 * compression: a fixed gain the user can still adjust with the slider.
 */
export const VOICE_GAIN = 1;
export const DEFAULT_MUSIC_DB = -6;
export const DEFAULT_MUSIC_VOLUME = VOICE_GAIN * 10 ** (DEFAULT_MUSIC_DB / 20);
export const DEFAULT_SFX_VOLUME = DEFAULT_MUSIC_VOLUME;

/** Per-scene transition-in, rendered at the start of the scene. */
export const TRANSITION_IDS = ["none", "fade", "slide", "zoom"] as const;
export type TransitionId = (typeof TRANSITION_IDS)[number];

export const TRANSITIONS: Record<TransitionId, { name: string }> = {
  none: { name: "None (cut)" },
  fade: { name: "Fade in" },
  slide: { name: "Slide in" },
  zoom: { name: "Zoom in" },
};

/** Per-scene title / lower-third text overlay (separate from captions). */
export const OVERLAY_POSITIONS = ["top", "center", "lower-third"] as const;
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number];

export const OVERLAY_STYLES = ["banner", "accent", "minimal"] as const;
export type OverlayStyle = (typeof OVERLAY_STYLES)[number];

export interface TextOverlay {
  text: string;
  position: OverlayPosition;
  style: OverlayStyle;
}

export const WATERMARK_CORNERS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;
export type WatermarkCorner = (typeof WATERMARK_CORNERS)[number];

export const DEFAULT_WATERMARK_CORNER: WatermarkCorner = "bottom-right";
export const DEFAULT_WATERMARK_OPACITY = 0.85;

export interface MediaRef {
  mediaId: string;
  kind: MediaKind;
  name: string;
  mime: string;
  size: number;
  source: "upload" | "pexels";
  /** For Pexels picks: licence/source metadata kept with the project. */
  sourceUrl?: string;
  author?: string;
  remoteUrl?: string;
  /** Set when the file also lives in cloud storage (media_assets id). */
  cloudAssetId?: string;
}

export interface Scene {
  id: string;
  text: string;
  durationSec: number;
  media?: MediaRef;
  kenBurns: boolean;
  fit: "fill" | "fit";
  /** Transition into this scene. Projects saved before transitions existed
   *  have no value on disk; normalizeProject fills "none" on load. */
  transition: TransitionId;
  /** Optional title/lower-third overlay. Absent (or empty text) = none. */
  overlay?: TextOverlay;
  /** Optional built-in sound effect at scene start. Absent in older
   *  projects (= none); normalizeProject drops unknown values. */
  sfx?: SfxId;
  /** Real word timings from transcription (Phase 3), relative to scene
   *  start. When present, caption highlight follows actual speech. */
  wordTimings?: { word: string; startSec: number; endSec: number }[];
}

export interface ProjectSettings {
  /** Frame aspect ratio. Absent in older projects; normalizeProject
   *  fills "9:16" (the original vertical frame) on load. */
  aspectRatio: AspectRatio;
  template: TemplateId;
  captionSize: number; // relative scale 0.7–1.6
  captionPosition: CaptionPosition;
  /** Caption style preset. Absent in older projects; normalizeProject
   *  fills "classic" (the original look) on load. */
  captionStyle: CaptionStyleId;
  wordHighlight: boolean;
  showTitle: boolean;
  /** Music gain 0–1. New projects default to half the voice level
   *  (DEFAULT_MUSIC_VOLUME, -6.0 dB); saved values are preserved. */
  musicVolume: number;
  /** Sound-effect gain 0–1, same -6.0 dB default. Absent in older
   *  projects; normalizeProject fills the default on load. */
  sfxVolume: number;
  /** Logo/watermark placement. Absent in older projects; normalizeProject
   *  fills the defaults on load. Only drawn when project.watermark is set. */
  watermarkCorner: WatermarkCorner;
  watermarkOpacity: number; // 0–1
  /** Accent colour override (#rrggbb) replacing the template accent in
   *  chrome/captions/overlays. Set from a workspace brand kit on new
   *  projects (Slice 6); absent = template accent, as before. */
  accentColor?: string;
}

export interface Packaging {
  title: string;
  caption: string;
  hashtags: string;
}

export interface Project {
  id: string;
  title: string;
  script: string;
  scenes: Scene[];
  voiceover?: MediaRef;
  voiceoverDurationSec?: number;
  /** Uploaded background music. Mutually exclusive with libraryMusicId in
   *  the editor; if hand-edited JSON has both, the upload wins. */
  music?: MediaRef;
  /** Built-in synthesized music loop (see MUSIC_TRACKS). Absent in older
   *  projects; normalizeProject drops unknown values. */
  libraryMusicId?: MusicTrackId;
  /** Logo/watermark image, stored like other project media. */
  watermark?: MediaRef;
  settings: ProjectSettings;
  packaging: Packaging;
  createdAt: number;
  updatedAt: number;
}

export const TEMPLATES: Record<
  TemplateId,
  {
    name: string;
    blurb: string;
    accent: string;
    captionPosition: CaptionPosition;
    /** Caption preset applied when the template is picked (still editable). */
    captionStyle: CaptionStyleId;
  }
> = {
  "faceless-story": {
    name: "Faceless Story",
    blurb: "Full-bleed visuals, bold bottom captions, hook title up top.",
    accent: "#f59e0b",
    captionPosition: "bottom",
    captionStyle: "classic",
  },
  "facts-quotes": {
    name: "Facts & Quotes",
    blurb: "Centered captions on a darkened frame, minimal title.",
    accent: "#38bdf8",
    captionPosition: "center",
    captionStyle: "classic",
  },
  "product-promo": {
    name: "Product Promo",
    blurb: "Title banner, lower-third captions, brand accent bar.",
    accent: "#34d399",
    captionPosition: "bottom",
    captionStyle: "classic",
  },
  "news-flash": {
    name: "News Flash",
    blurb: "Accent headline banner and a ticker band behind the captions.",
    accent: "#ef4444",
    captionPosition: "bottom",
    captionStyle: "bold-pop",
  },
  "quote-card": {
    name: "Quote Card",
    blurb: "Centered card with a big quote mark over a darkened frame.",
    accent: "#f472b6",
    captionPosition: "center",
    captionStyle: "minimal",
  },
  listicle: {
    name: "Listicle / Top 5",
    blurb: "Numbered badge per scene with an accent rail down the side.",
    accent: "#a78bfa",
    captionPosition: "bottom",
    captionStyle: "karaoke",
  },
  tutorial: {
    name: "Tutorial",
    blurb: "Step badge and per-scene progress segments up top.",
    accent: "#22d3ee",
    captionPosition: "bottom",
    captionStyle: "highlight-box",
  },
};

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function emptyProject(): Project {
  const now = Date.now();
  return {
    id: newId(),
    title: "Untitled short",
    script: "",
    scenes: [],
    settings: {
      aspectRatio: DEFAULT_ASPECT_RATIO,
      template: "faceless-story",
      captionSize: 1,
      captionPosition: "bottom",
      captionStyle: DEFAULT_CAPTION_STYLE,
      wordHighlight: true,
      showTitle: true,
      musicVolume: DEFAULT_MUSIC_VOLUME,
      sfxVolume: DEFAULT_SFX_VOLUME,
      watermarkCorner: DEFAULT_WATERMARK_CORNER,
      watermarkOpacity: DEFAULT_WATERMARK_OPACITY,
    },
    packaging: { title: "", caption: "", hashtags: "" },
    createdAt: now,
    updatedAt: now,
  };
}
