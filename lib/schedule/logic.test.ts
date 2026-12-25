import { describe, expect, it } from "vitest";
import {
  aspectRatioNoteForPlatform, bulkSchedule, canTransition, crc32, findConflicts, isOverdue, packZip,
  planBulk, scheduleCsv, scheduleIcs, timezoneLabel, utcOffsetLabel, utcToZonedParts, validatePostInput,
  zonedTimeToUtc, type ScheduledPost,
} from "./logic";

const post = (over: Partial<ScheduledPost> = {}): ScheduledPost => ({
  id: "p1", projectId: null, localProjectId: "local-1", projectTitle: "Rabbit Story",
  platform: "tiktok", scheduledAt: "2026-12-24T18:00:00.000Z", timezone: "Europe/Berlin",
  status: "scheduled", title: "The rabbit", caption: "It chased him", hashtags: "#history",
  notes: "", postedUrl: null, createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z",
  ...over,
});

describe("timezone conversion", () => {
  it("converts Berlin winter (CET) and summer (CEST) correctly", () => {
    expect(zonedTimeToUtc("2026-12-24", "19:00", "Europe/Berlin").toISOString()).toBe("2026-12-24T18:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-24", "19:00", "Europe/Berlin").toISOString()).toBe("2026-07-24T17:00:00.000Z");
  });
  it("handles DST transition days", () => {
    // 2026-03-29 spring forward in Berlin; 19:00 is CEST (UTC+2).
    expect(zonedTimeToUtc("2026-03-29", "19:00", "Europe/Berlin").toISOString()).toBe("2026-03-29T17:00:00.000Z");
    // 2026-10-25 fall back; 19:00 is CET (UTC+1).
    expect(zonedTimeToUtc("2026-10-25", "19:00", "Europe/Berlin").toISOString()).toBe("2026-10-25T18:00:00.000Z");
    // Bulk queue across the spring-forward boundary keeps 19:00 Berlin.
    const entries = bulkSchedule(
      [{ projectId: null, localProjectId: "a", projectTitle: "A", title: "", caption: "", hashtags: "" },
       { projectId: null, localProjectId: "b", projectTitle: "B", title: "", caption: "", hashtags: "" }],
      "tiktok", "2026-03-28", "19:00", "Europe/Berlin");
    expect(entries.map((e) => e.scheduledAt)).toEqual([
      "2026-03-28T18:00:00.000Z", "2026-03-29T17:00:00.000Z",
    ]);
  });
  it("labels UTC offsets, DST-aware (device timezone display)", () => {
    const winter = new Date("2026-12-24T12:00:00Z");
    const summer = new Date("2026-07-24T12:00:00Z");
    expect(utcOffsetLabel("Europe/Berlin", winter)).toBe("UTC+01:00");
    expect(utcOffsetLabel("Europe/Berlin", summer)).toBe("UTC+02:00");
    expect(utcOffsetLabel("Africa/Lagos", winter)).toBe("UTC+01:00");
    expect(utcOffsetLabel("UTC", winter)).toBe("UTC+00:00");
    expect(utcOffsetLabel("Asia/Kolkata", winter)).toBe("UTC+05:30");
    expect(utcOffsetLabel("America/New_York", winter)).toBe("UTC-05:00");
    expect(timezoneLabel("Europe/Berlin", winter)).toBe("Europe/Berlin (UTC+01:00)");
  });
  it("round-trips UTC to zoned parts", () => {
    expect(utcToZonedParts("2026-12-24T18:00:00.000Z", "Europe/Berlin"))
      .toEqual({ date: "2026-12-24", time: "19:00" });
    expect(utcToZonedParts("2026-12-24T18:00:00.000Z", "Africa/Lagos"))
      .toEqual({ date: "2026-12-24", time: "19:00" });
  });
});

describe("validation + transitions", () => {
  it("rejects past scheduled times and over-limit YouTube titles", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    expect(validatePostInput({ ...post(), scheduledAt: "2026-12-23T11:00:00Z" }, now).errors.join(" "))
      .toMatch(/future/);
    expect(validatePostInput({ ...post(), platform: "youtube", title: "x".repeat(101) }, now).errors.join(" "))
      .toMatch(/100 characters/);
    expect(validatePostInput(post(), now).errors).toEqual([]);
  });
  it("warns on hashtag overload and posted-without-url", () => {
    const v = validatePostInput({ ...post(), status: "posted", hashtags: Array(40).fill("#tag").join(" ") });
    expect(v.warnings.length).toBeGreaterThanOrEqual(2);
  });
  it("enforces status transitions", () => {
    expect(canTransition("scheduled", "posted")).toBe(true);
    expect(canTransition("posted", "scheduled")).toBe(false);
    expect(canTransition("cancelled", "draft")).toBe(true);
    expect(isOverdue(post(), new Date("2026-12-25T00:00:00Z"))).toBe(true);
    expect(isOverdue(post({ status: "posted" }), new Date("2026-12-25T00:00:00Z"))).toBe(false);
  });
});

describe("conflicts + bulk", () => {
  it("detects same project+platform+time duplicates only", () => {
    const existing = [post()];
    expect(findConflicts(existing, { ...post(), id: "new" })).toHaveLength(1);
    expect(findConflicts(existing, { ...post(), id: "new", platform: "youtube" })).toHaveLength(0);
    expect(findConflicts(existing, { ...post(), id: "p1" })).toHaveLength(0);
    expect(findConflicts([post({ status: "cancelled" })], { ...post(), id: "new" })).toHaveLength(0);
  });
  it("bulk one-per-day with skip/replace/keep modes", () => {
    const items = ["A", "B"].map((t) => ({
      projectId: null, localProjectId: t, projectTitle: t, title: t, caption: "", hashtags: "",
    }));
    const planned = bulkSchedule(items, "tiktok", "2026-12-24", "19:00", "Europe/Berlin");
    expect(planned.map((p) => p.scheduledAt)).toEqual([
      "2026-12-24T18:00:00.000Z", "2026-12-25T18:00:00.000Z",
    ]);
    const existing = [post({ localProjectId: "A", projectTitle: "A" })];
    expect(planBulk(existing, planned, "skip").create).toHaveLength(1);
    const replaced = planBulk(existing, planned, "replace");
    expect(replaced.create).toHaveLength(2);
    expect(replaced.replaceIds).toEqual(["p1"]);
    expect(planBulk(existing, planned, "keep").create).toHaveLength(2);
  });
});

describe("packs", () => {
  it("CSV escapes quotes/commas/newlines", () => {
    const csv = scheduleCsv([post({ caption: 'He said "run",\nthen ran' })]);
    expect(csv).toContain('"He said ""run"",\nthen ran"');
    expect(csv.split("\r\n")[0]).toContain("date,time,timezone,platform");
    expect(csv).toContain("2026-12-24-tiktok-rabbit-story.mp4");
  });
  it("ICS escapes and includes a reminder alarm", () => {
    const ics = scheduleIcs([post({ title: "A; B, C" })], new Date("2026-12-23T00:00:00Z"));
    expect(ics).toContain("DTSTART:20261224T180000Z");
    expect(ics).toContain("SUMMARY:Post on TikTok: A\\; B\\, C");
    expect(ics).toContain("TRIGGER:-PT15M");
  });
  it("ZIP is store-only with readable entries and correct CRC", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const zip = packZip([post()]);
    const text = new TextDecoder().decode(zip);
    expect(text).toContain("README.txt");
    expect(text).toContain("schedule.csv");
    expect(text).toContain("posts/2026-12-24-tiktok-rabbit-story.txt");
    expect(text).toContain("does NOT");
    expect(zip[0]).toBe(0x50); // PK
  });
});

describe("aspect ratio platform notes", () => {
  it("9:16 suits every vertical platform", () => {
    for (const platform of ["tiktok", "youtube", "instagram"] as const) {
      const r = aspectRatioNoteForPlatform(platform, "9:16");
      expect(r.suitable).toBe(true);
      expect(r.note).toContain("9:16");
    }
    // Absent ratio (old project) reads as the original 9:16.
    expect(aspectRatioNoteForPlatform("tiktok", undefined).suitable).toBe(true);
  });

  it("16:9 is flagged as regular YouTube, not a Short or full-screen vertical", () => {
    const yt = aspectRatioNoteForPlatform("youtube", "16:9");
    expect(yt.suitable).toBe(false);
    expect(yt.note).toContain("regular YouTube video, not a Short");
    for (const platform of ["tiktok", "instagram"] as const) {
      const r = aspectRatioNoteForPlatform(platform, "16:9");
      expect(r.suitable).toBe(false);
      expect(r.note).toContain("letterboxed");
    }
  });

  it("1:1 warns vertical platforms may letterbox or crop it", () => {
    const r = aspectRatioNoteForPlatform("instagram", "1:1");
    expect(r.suitable).toBe(false);
    expect(r.note).toContain("letterbox or crop");
  });

  it("bulk queue carries seeded ratio notes into entries", () => {
    const entries = bulkSchedule(
      [{ projectId: null, localProjectId: "a", projectTitle: "A", title: "", caption: "", hashtags: "",
         notes: aspectRatioNoteForPlatform("youtube", "16:9").note }],
      "youtube", "2026-12-24", "19:00", "Europe/Berlin");
    expect(entries[0].notes).toContain("16:9");
  });
});
