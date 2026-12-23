import type { Project } from "@/lib/editor/types";

/** Validate cloud project JSON: size cap + shape checks mirroring editor types.
 * Returns a sanitized title/template plus the data, or an error string. */
export const MAX_PROJECT_BYTES = 512 * 1024;
const TEMPLATES = new Set(["faceless-story", "facts-quotes", "product-promo"]);
const POSITIONS = new Set(["top", "center", "bottom"]);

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
        !["fill", "fit"].includes(s.fit as string) || !validMediaRef(s.media)) {
      return { error: "A scene in this project is invalid." };
    }
  }
  if (!validMediaRef(data.voiceover) || !validMediaRef(data.music)) return { error: "Project audio references are invalid." };
  if (data.voiceoverDurationSec !== undefined && !isNum(data.voiceoverDurationSec, 0, 3600)) {
    return { error: "Voiceover duration is invalid." };
  }
  const st = data.settings;
  if (!isObj(st) || !TEMPLATES.has(st.template as string) ||
      !isNum(st.captionSize, 0.5, 2) || !POSITIONS.has(st.captionPosition as string) ||
      typeof st.wordHighlight !== "boolean" || typeof st.showTitle !== "boolean" ||
      !isNum(st.musicVolume, 0, 1)) {
    return { error: "Project settings are invalid." };
  }
  const pk = data.packaging;
  if (!isObj(pk) || !isStr(pk.title, 500) || !isStr(pk.caption, 5000) || !isStr(pk.hashtags, 1000)) {
    return { error: "Project packaging is invalid." };
  }
  return {
    title: (data.title as string).trim() || "Untitled short",
    template: st.template as string,
    data: data as unknown as Project,
  };
}
