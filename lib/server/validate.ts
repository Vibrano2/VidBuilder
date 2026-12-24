import { normalizeProject } from "@/lib/editor/logic";
import type { Project } from "@/lib/editor/types";
import {
  ASPECT_RATIOS,
  CAPTION_STYLE_IDS,
  MUSIC_TRACK_IDS,
  OVERLAY_POSITIONS,
  OVERLAY_STYLES,
  SFX_IDS,
  TEMPLATE_IDS,
  TRANSITION_IDS,
  WATERMARK_CORNERS,
} from "@/lib/editor/types";

/** Validate cloud project JSON: size cap + shape checks mirroring editor types.
 * Returns a sanitized title/template plus the data, or an error string.
 * Fields added after a project was first saved (aspect ratio, scene
 * transition/overlay/SFX, watermark, caption style, library music) are
 * optional so old projects still validate; the returned
 * data has their defaults materialized via normalizeProject. */
export const MAX_PROJECT_BYTES = 512 * 1024;
const ASPECT_RATIO_SET = new Set<string>(ASPECT_RATIOS);
const TEMPLATES = new Set<string>(TEMPLATE_IDS);
const CAPTION_STYLES = new Set<string>(CAPTION_STYLE_IDS);
const POSITIONS = new Set(["top", "center", "bottom"]);
const TRANSITIONS = new Set<string>(TRANSITION_IDS);
const OVERLAY_POSITION_SET = new Set<string>(OVERLAY_POSITIONS);
const OVERLAY_STYLE_SET = new Set<string>(OVERLAY_STYLES);
const WATERMARK_CORNER_SET = new Set<string>(WATERMARK_CORNERS);
const MUSIC_TRACK_SET = new Set<string>(MUSIC_TRACK_IDS);
const SFX_SET = new Set<string>(SFX_IDS);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const isNum = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

function validMediaRef(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObj(v)) return false;
  return (
    isStr(v.mediaId, 128) && ["image", "video", "audio"].includes(v.kind as string) &&
    isStr(v.name, 512) && isStr(v.mime, 128) && isNum(v.size, 0, 2 ** 31) &&
    ["upload", "pexels"].includes(v.source as string) &&
    (v.cloudAssetId === undefined || isStr(v.cloudAssetId, 128)) &&
    (v.remoteUrl === undefined || isStr(v.remoteUrl, 2048)) &&
    (v.sourceUrl === undefined || isStr(v.sourceUrl, 2048)) &&
    (v.author === undefined || isStr(v.author, 512))
  );
}

function validOverlay(v: unknown): boolean {
  if (v === undefined) return true;
  if (!isObj(v)) return false;
  return (
    isStr(v.text, 200) &&
    OVERLAY_POSITION_SET.has(v.position as string) &&
    OVERLAY_STYLE_SET.has(v.style as string)
  );
}

export function validateProjectData(
  data: unknown,
): { title: string; template: string; data: Project } | { error: string } {
  let bytes: number;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(data)).length;
  } catch {
    return { error: "Project data is not valid JSON." };
  }
  if (bytes > MAX_PROJECT_BYTES) return { error: "Project is too large to sync (512 KB limit for project data; media files sync separately)." };
  if (!isObj(data)) return { error: "Project data must be an object." };
  if (!isStr(data.id, 128) || !isStr(data.title, 200) || !isStr(data.script, 20000)) {
    return { error: "Project title/script are missing or too long." };
  }
  if (!Array.isArray(data.scenes) || data.scenes.length > 200) return { error: "Project scenes are invalid." };
  for (const s of data.scenes) {
    if (!isObj(s) || !isStr(s.id, 128) || !isStr(s.text, 2000) ||
        !isNum(s.durationSec, 0.1, 600) || typeof s.kenBurns !== "boolean" ||
        !["fill", "fit"].includes(s.fit as string) || !validMediaRef(s.media) ||
        (s.transition !== undefined && !TRANSITIONS.has(s.transition as string)) ||
        (s.sfx !== undefined && !SFX_SET.has(s.sfx as string)) ||
        !validOverlay(s.overlay)) {
      return { error: "A scene in this project is invalid." };
    }
  }
  if (!validMediaRef(data.voiceover) || !validMediaRef(data.music) ||
      (data.libraryMusicId !== undefined && !MUSIC_TRACK_SET.has(data.libraryMusicId as string))) {
    return { error: "Project audio references are invalid." };
  }
  if (!validMediaRef(data.watermark) ||
      (data.watermark !== undefined && (data.watermark as Record<string, unknown>).kind !== "image")) {
    return { error: "Project watermark reference is invalid." };
  }
  if (data.voiceoverDurationSec !== undefined && !isNum(data.voiceoverDurationSec, 0, 3600)) {
    return { error: "Voiceover duration is invalid." };
  }
  const st = data.settings;
  if (!isObj(st) ||
      (st.aspectRatio !== undefined && !ASPECT_RATIO_SET.has(st.aspectRatio as string)) ||
      !TEMPLATES.has(st.template as string) ||
      !isNum(st.captionSize, 0.5, 2) || !POSITIONS.has(st.captionPosition as string) ||
      (st.captionStyle !== undefined && !CAPTION_STYLES.has(st.captionStyle as string)) ||
      typeof st.wordHighlight !== "boolean" || typeof st.showTitle !== "boolean" ||
      !isNum(st.musicVolume, 0, 1) ||
      (st.sfxVolume !== undefined && !isNum(st.sfxVolume, 0, 1)) ||
      (st.watermarkCorner !== undefined && !WATERMARK_CORNER_SET.has(st.watermarkCorner as string)) ||
      (st.watermarkOpacity !== undefined && !isNum(st.watermarkOpacity, 0, 1)) ||
      (st.accentColor !== undefined &&
        !(typeof st.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(st.accentColor)))) {
    return { error: "Project settings are invalid." };
  }
  const pk = data.packaging;
  if (!isObj(pk) || !isStr(pk.title, 500) || !isStr(pk.caption, 5000) || !isStr(pk.hashtags, 1000)) {
    return { error: "Project packaging is invalid." };
  }
  return {
    title: (data.title as string).trim() || "Untitled short",
    template: st.template as string,
    data: normalizeProject(data as unknown as Project),
  };
}
