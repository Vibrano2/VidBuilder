export type TemplateId = "faceless-story" | "facts-quotes" | "product-promo";
export type CaptionPosition = "top" | "center" | "bottom";
export type MediaKind = "image" | "video" | "audio";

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
  /** Real word timings from transcription (Phase 3), relative to scene
   *  start. When present, caption highlight follows actual speech. */
  wordTimings?: { word: string; startSec: number; endSec: number }[];
}

export interface ProjectSettings {
  template: TemplateId;
  captionSize: number; // relative scale 0.7–1.6
  captionPosition: CaptionPosition;
  wordHighlight: boolean;
  showTitle: boolean;
  musicVolume: number; // 0–1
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
  music?: MediaRef;
  settings: ProjectSettings;
  packaging: Packaging;
  createdAt: number;
  updatedAt: number;
}

export const TEMPLATES: Record<
  TemplateId,
  { name: string; blurb: string; accent: string; captionPosition: CaptionPosition }
> = {
  "faceless-story": {
    name: "Faceless Story",
    blurb: "Full-bleed visuals, bold bottom captions, hook title up top.",
    accent: "#f59e0b",
    captionPosition: "bottom",
  },
  "facts-quotes": {
    name: "Facts & Quotes",
    blurb: "Centered captions on a darkened frame, minimal title.",
    accent: "#38bdf8",
    captionPosition: "center",
  },
  "product-promo": {
    name: "Product Promo",
    blurb: "Title banner, lower-third captions, brand accent bar.",
    accent: "#34d399",
    captionPosition: "bottom",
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
      template: "faceless-story",
      captionSize: 1,
      captionPosition: "bottom",
      wordHighlight: true,
      showTitle: true,
      musicVolume: 0.25,
    },
    packaging: { title: "", caption: "", hashtags: "" },
    createdAt: now,
    updatedAt: now,
  };
}
