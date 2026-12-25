/** Phase 4 scheduling: shared types + pure logic (client and server).
 * A scheduled post is a PLANNER entry. VidBuilder does not post to
 * TikTok/Instagram/WoopSocial; the only automatic publish path is a real
 * YouTube upload with publishAt (see lib/server/youtube.ts). */

export type Platform = "tiktok" | "youtube" | "instagram";
export type PostStatus = "draft" | "scheduled" | "ready" | "posted" | "failed" | "cancelled";
export const PLATFORMS: Platform[] = ["tiktok", "youtube", "instagram"];
export const POST_STATUSES: PostStatus[] = ["draft", "scheduled", "ready", "posted", "failed", "cancelled"];

export interface ScheduledPost {
  id: string;
  /** Cloud project id (uuid) when known. */
  projectId: string | null;
  /** Local IndexedDB project id when known. */
  localProjectId: string | null;
  projectTitle: string;
  platform: Platform;
  /** UTC ISO instant. */
  scheduledAt: string;
  /** IANA timezone the user picked the wall-clock time in. */
  timezone: string;
  status: PostStatus;
  title: string;
  caption: string;
  hashtags: string;
  notes: string;
  postedUrl: string | null;
  /** Team workspace this cloud entry belongs to (Slice 6). Absent/null
   * = personal cloud queue or local queue, as before. Server-set from
   * the request scope — a client value never grants access. */
  workspaceId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ScheduledPostInput = Omit<ScheduledPost, "id" | "createdAt" | "updatedAt">;

export const PLATFORM_LABEL: Record<Platform, string> = {
  tiktok: "TikTok", youtube: "YouTube Shorts", instagram: "Instagram Reels",
};

/**
 * Truthful aspect-ratio suitability for a planned platform. Guidance only:
 * nothing here posts or converts anything — a mismatched ratio is the
 * user's call, the note just says what the platform will likely do.
 */
export function aspectRatioNoteForPlatform(
  platform: Platform,
  aspectRatio: string | undefined,
): { suitable: boolean; note: string } {
  const ratio = aspectRatio === "1:1" || aspectRatio === "16:9" ? aspectRatio : "9:16";
  const label = PLATFORM_LABEL[platform];
  if (ratio === "9:16") {
    return { suitable: true, note: `9:16 vertical — full-screen format for ${label}.` };
  }
  if (ratio === "1:1") {
    return {
      suitable: false,
      note: `1:1 square — ${label} is vertical-first and may letterbox or crop it; square suits feed posts better. Export a 9:16 version for full-screen, or post as-is knowingly.`,
    };
  }
  return platform === "youtube"
    ? {
        suitable: false,
        note: "16:9 landscape — that is a regular YouTube video, not a Short. Upload it as a regular video (or export 9:16 for Shorts); this planner entry does not convert it.",
      }
    : {
        suitable: false,
        note: `16:9 landscape — not a full-screen ${label} format; it will sit letterboxed in the vertical feed. Export a 9:16 version for ${label}, or use the 16:9 file for regular YouTube.`,
      };
}

/** Guidance limits (check-at-setup: platforms change these). Hard caps are
 * enforced; hashtag count is guidance only. */
export const PLATFORM_LIMITS: Record<Platform, { title: number; caption: number; hashtagsGuidance: number }> = {
  tiktok: { title: 2200, caption: 2200, hashtagsGuidance: 30 },
  youtube: { title: 100, caption: 5000, hashtagsGuidance: 15 },
  instagram: { title: 2200, caption: 2200, hashtagsGuidance: 30 },
};

export function countHashtags(text: string): number {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}

export interface ValidationResult { errors: string[]; warnings: string[] }

export function validatePostInput(
  input: Partial<ScheduledPostInput>, now = new Date(),
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!input.platform || !PLATFORMS.includes(input.platform)) errors.push("Pick a platform (TikTok, YouTube Shorts, or Instagram Reels).");
  if (!input.status || !POST_STATUSES.includes(input.status)) errors.push("Invalid status.");
  const when = input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (!when || Number.isNaN(when.getTime())) errors.push("Pick a valid date and time.");
  else if (input.status === "scheduled" && when.getTime() <= now.getTime()) {
    errors.push("A scheduled post needs a future date/time. Use draft or ready for past times.");
  }
  if (!input.timezone || !isValidTimezone(input.timezone)) errors.push("Pick a valid timezone.");
  if (input.platform && PLATFORMS.includes(input.platform)) {
    const lim = PLATFORM_LIMITS[input.platform];
    if ((input.title ?? "").length > lim.title) {
      errors.push(`${PLATFORM_LABEL[input.platform]} title is over ${lim.title} characters (${(input.title ?? "").length}).`);
    }
    if ((input.caption ?? "").length > lim.caption) {
      errors.push(`${PLATFORM_LABEL[input.platform]} caption is over ${lim.caption} characters (${(input.caption ?? "").length}).`);
    }
    const tags = countHashtags(`${input.caption ?? ""} ${input.hashtags ?? ""}`);
    if (tags > lim.hashtagsGuidance) {
      warnings.push(`${tags} hashtags — ${PLATFORM_LABEL[input.platform]} guidance is around ${lim.hashtagsGuidance} or fewer.`);
    }
  }
  if ((input.projectTitle ?? "").length > 200) errors.push("Project title is too long (200 characters max).");
  if ((input.notes ?? "").length > 2000) errors.push("Notes are too long (2000 characters max).");
  if (input.postedUrl) {
    try {
      const u = new URL(input.postedUrl);
      if (u.protocol !== "https:" && u.protocol !== "http:") errors.push("Posted URL must start with https://");
    } catch { errors.push("Posted URL is not a valid URL."); }
  }
  if (input.status === "posted" && !input.postedUrl) {
    warnings.push("Marked posted without a post URL — add it so you can find the post later.");
  }
  return { errors, warnings };
}

const TRANSITIONS: Record<PostStatus, PostStatus[]> = {
  draft: ["scheduled", "ready", "cancelled"],
  scheduled: ["draft", "ready", "posted", "failed", "cancelled"],
  ready: ["scheduled", "posted", "failed", "cancelled"],
  posted: ["draft"],
  failed: ["draft", "scheduled", "ready", "cancelled"],
  cancelled: ["draft", "scheduled"],
};

export function canTransition(from: PostStatus, to: PostStatus): boolean {
  return from === to || TRANSITIONS[from].includes(to);
}

export function isOverdue(post: Pick<ScheduledPost, "status" | "scheduledAt">, now = new Date()): boolean {
  return (post.status === "scheduled" || post.status === "ready")
    && new Date(post.scheduledAt).getTime() < now.getTime();
}
export function isDueSoon(post: Pick<ScheduledPost, "status" | "scheduledAt">, now = new Date(), withinMs = 24 * 3600e3): boolean {
  const t = new Date(post.scheduledAt).getTime();
  return (post.status === "scheduled" || post.status === "ready") && t >= now.getTime() && t - now.getTime() <= withinMs;
}

// ---- timezone helpers (Intl-based, DST-correct) ----

export function isValidTimezone(tz: string): boolean {
  try { Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

function tzParts(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}

/** Offset (tz wall clock minus UTC) in ms at a given instant. */
function tzOffsetMs(date: Date, tz: string): number {
  const p = tzParts(date, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Convert a wall-clock date/time in an IANA timezone to a UTC Date.
 * `dateStr` = YYYY-MM-DD, `timeStr` = HH:MM (24h). Handles DST: nonexistent
 * spring-forward times resolve to the post-transition instant; ambiguous
 * fall-back times resolve to the first occurrence.
 */
export function zonedTimeToUtc(dateStr: string, timeStr: string, tz: string): Date {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const [h, mi] = timeStr.split(":").map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi, 0);
  let utc = wallAsUtc - tzOffsetMs(new Date(wallAsUtc), tz);
  // Re-check offset at the resolved instant (DST boundaries shift it).
  const offset2 = tzOffsetMs(new Date(utc), tz);
  if (wallAsUtc - offset2 !== utc) utc = wallAsUtc - offset2;
  return new Date(utc);
}

/** Wall-clock parts of a UTC instant in a timezone (for form fields). */
export function utcToZonedParts(iso: string, tz: string): { date: string; time: string } {
  const p = tzParts(new Date(iso), tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` };
}

/** UTC offset label for a timezone at an instant, e.g. "UTC+01:00" for
 * Berlin in winter, "UTC+02:00" in summer, "UTC+05:30" for Kolkata. */
export function utcOffsetLabel(tz: string, at: Date = new Date()): string {
  if (!isValidTimezone(tz)) return "UTC+00:00";
  const totalMinutes = Math.round(tzOffsetMs(at, tz) / 60000);
  const sign = totalMinutes < 0 ? "-" : "+";
  const abs = Math.abs(totalMinutes);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** "Europe/Berlin (UTC+01:00)" — timezone name with its current offset. */
export function timezoneLabel(tz: string, at: Date = new Date()): string {
  return `${tz} (${utcOffsetLabel(tz, at)})`;
}

export function formatInTz(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(iso));
}

export function addDays(dateStr: string, days: number): string {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

// ---- conflicts + bulk queue ----

export function findConflicts(
  existing: ScheduledPost[],
  candidate: Pick<ScheduledPost, "id" | "projectId" | "localProjectId" | "projectTitle" | "platform" | "scheduledAt">,
): ScheduledPost[] {
  const t = new Date(candidate.scheduledAt).getTime();
  return existing.filter((p) =>
    p.id !== candidate.id
    && p.platform === candidate.platform
    && p.status !== "cancelled"
    && new Date(p.scheduledAt).getTime() === t
    && ((candidate.projectId && p.projectId === candidate.projectId)
      || (candidate.localProjectId && p.localProjectId === candidate.localProjectId)
      || (!candidate.projectId && !candidate.localProjectId
        && p.projectTitle.trim().toLowerCase() === candidate.projectTitle.trim().toLowerCase())));
}

export interface BulkItem {
  projectId: string | null;
  localProjectId: string | null;
  projectTitle: string;
  title: string;
  caption: string;
  hashtags: string;
  /** Seeded notes (e.g. the project's aspect-ratio/platform note). */
  notes?: string;
}

/** One post per day at a fixed wall-clock time, starting on startDate. */
export function bulkSchedule(
  items: BulkItem[], platform: Platform, startDate: string, time: string, timezone: string,
): ScheduledPostInput[] {
  return items.map((item, i) => ({
    projectId: item.projectId,
    localProjectId: item.localProjectId,
    projectTitle: item.projectTitle,
    platform,
    scheduledAt: zonedTimeToUtc(addDays(startDate, i), time, timezone).toISOString(),
    timezone,
    status: "scheduled" as PostStatus,
    title: item.title, caption: item.caption, hashtags: item.hashtags,
    notes: item.notes ?? "", postedUrl: null,
  }));
}

export type ConflictMode = "skip" | "replace" | "keep";

/** Apply a conflict mode to planned entries against the existing queue. */
export function planBulk(
  existing: ScheduledPost[], planned: ScheduledPostInput[], mode: ConflictMode,
): { create: ScheduledPostInput[]; replaceIds: string[]; skipped: ScheduledPostInput[] } {
  const create: ScheduledPostInput[] = [];
  const replaceIds: string[] = [];
  const skipped: ScheduledPostInput[] = [];
  const pool = [...existing];
  for (const entry of planned) {
    const conflicts = findConflicts(pool, { id: "", ...entry });
    if (conflicts.length && mode === "skip") { skipped.push(entry); continue; }
    if (conflicts.length && mode === "replace") {
      for (const c of conflicts) {
        replaceIds.push(c.id);
        const idx = pool.findIndex((p) => p.id === c.id);
        if (idx >= 0) pool.splice(idx, 1);
      }
    }
    create.push(entry);
    pool.push({ ...entry, id: `planned-${create.length}`, createdAt: "", updatedAt: "" });
  }
  return { create, replaceIds, skipped };
}

// ---- export packs: txt / CSV / ICS / ZIP (store-only, no deps) ----

export function copyTextForPost(post: ScheduledPost): string {
  return [post.caption.trim(), post.hashtags.trim()].filter(Boolean).join("\n\n");
}

export function postPackText(post: ScheduledPost): string {
  return [
    `Platform: ${PLATFORM_LABEL[post.platform]}`,
    `Project: ${post.projectTitle}`,
    `Planned: ${formatInTz(post.scheduledAt, post.timezone)} (${post.timezone})`,
    `Status: ${post.status}`,
    "",
    `Title: ${post.title}`,
    "",
    "Caption (copy this):",
    copyTextForPost(post),
    "",
    `Video file: attach your exported MP4 — suggested name ${suggestedFileName(post)}`,
    post.notes ? `\nNotes: ${post.notes}` : "",
    post.postedUrl ? `\nPosted: ${post.postedUrl}` : "",
    "",
    "VidBuilder does not post this for you (except a YouTube upload you start",
    "yourself). Upload the MP4 in the platform app or WoopSocial, paste the",
    "caption, and set the date/time above.",
  ].filter((l) => l !== "").join("\n") + "\n";
}

export function suggestedFileName(post: Pick<ScheduledPost, "projectTitle" | "platform" | "scheduledAt" | "timezone">): string {
  const slug = post.projectTitle.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "vidbuilder";
  const { date } = utcToZonedParts(post.scheduledAt, post.timezone);
  return `${date}-${post.platform}-${slug}.mp4`;
}

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

export function scheduleCsv(posts: ScheduledPost[]): string {
  const header = ["date", "time", "timezone", "platform", "project", "title", "caption", "hashtags", "status", "posted_url", "video_file"];
  const rows = [...posts]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((p) => {
      const { date, time } = utcToZonedParts(p.scheduledAt, p.timezone);
      return [date, time, p.timezone, p.platform, p.projectTitle, p.title, p.caption, p.hashtags, p.status, p.postedUrl ?? "", suggestedFileName(p)]
        .map(csvCell).join(",");
    });
  return [header.join(","), ...rows].join("\r\n") + "\r\n";
}

const icsEscape = (v: string) =>
  v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

const icsUtc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function scheduleIcs(posts: ScheduledPost[], now = new Date()): string {
  const events = [...posts]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((p) => [
      "BEGIN:VEVENT",
      `UID:${p.id}@vidbuilder`,
      `DTSTAMP:${icsUtc(now.toISOString())}`,
      `DTSTART:${icsUtc(p.scheduledAt)}`,
      `DTEND:${icsUtc(new Date(new Date(p.scheduledAt).getTime() + 15 * 60e3).toISOString())}`,
      `SUMMARY:${icsEscape(`Post on ${PLATFORM_LABEL[p.platform]}: ${p.title || p.projectTitle}`)}`,
      `DESCRIPTION:${icsEscape(`Upload ${suggestedFileName(p)} and paste the caption.\\n\\n${copyTextForPost(p)}`)}`,
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsEscape(`Posting time soon: ${p.projectTitle} on ${PLATFORM_LABEL[p.platform]}`)}`,
      "END:VALARM",
      "END:VEVENT",
    ].join("\r\n"));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//VidBuilder//Schedule//EN", ...events, "END:VCALENDAR"].join("\r\n") + "\r\n";
}

// Store-only ZIP (no compression): enough for text packs, zero dependencies.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(files: { name: string; content: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.content);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true); // store
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let pos = 0;
  for (const c of all) { out.set(c, pos); pos += c.length; }
  return out;
}

export function packZip(posts: ScheduledPost[]): Uint8Array {
  const files = [
    {
      name: "README.txt",
      content:
        "VidBuilder posting pack\n\nThis pack contains captions and schedule files only — it does NOT\ncontain your videos. Export each MP4 from the editor and attach it\nwhen you upload (suggested file names are in schedule.csv).\nVidBuilder does not post to TikTok, Instagram, or WoopSocial for you:\nupload in the platform app or WoopSocial, paste the caption from the\nper-post .txt file, and set the planned date/time.\n",
    },
    { name: "schedule.csv", content: scheduleCsv(posts) },
    { name: "schedule.ics", content: scheduleIcs(posts) },
    ...[...posts]
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .map((p) => ({
        name: `posts/${suggestedFileName(p).replace(/\.mp4$/, ".txt")}`,
        content: postPackText(p),
      })),
  ];
  return zipStore(files);
}
