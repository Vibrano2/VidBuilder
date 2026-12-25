"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarDays, Copy, Download, List, Mail, Plus, Trash2, Upload,
} from "lucide-react";

// lucide-react 1.x removed brand icons; inline equivalent of the old Youtube icon.
function YoutubeIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
      <path d="m10 15 5-3-5-3z" />
    </svg>
  );
}
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import { listProjects } from "@/lib/editor/db";
import type { Project } from "@/lib/editor/types";
import { newId } from "@/lib/editor/types";
import {
  aspectRatioNoteForPlatform, bulkSchedule, canTransition, copyTextForPost, findConflicts, formatInTz,
  isDueSoon, isOverdue, packZip, planBulk, postPackText, scheduleCsv, scheduleIcs,
  suggestedFileName, timezoneLabel, utcOffsetLabel, utcToZonedParts, validatePostInput, zonedTimeToUtc,
  PLATFORMS, PLATFORM_LABEL, POST_STATUSES,
  type ConflictMode, type Platform, type PostStatus, type ScheduledPost, type ScheduledPostInput,
} from "@/lib/schedule/logic";
import { deleteLocalPost, listLocalPosts, saveLocalPost } from "@/lib/schedule/local";
import {
  WorkspaceSwitcher, useWorkspaces,
} from "@/components/workspaces/workspace-switcher";

const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const labelCls = "text-xs font-medium uppercase tracking-wide text-muted-foreground";
const TIMEZONES = ["Europe/Berlin", "Africa/Lagos", "UTC", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Dubai", "Asia/Kolkata"];

function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

interface FormState {
  id: string | null;
  localProjectId: string;
  projectTitle: string;
  platform: Platform;
  date: string;
  time: string;
  timezone: string;
  status: PostStatus;
  title: string;
  caption: string;
  hashtags: string;
  notes: string;
  postedUrl: string;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

export function ScheduleApp() {
  const browserTz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", []);
  const [me, setMe] = useState<MeState | null>(null);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"list" | "month">("list");
  const [displayTz, setDisplayTz] = useState(browserTz);
  const [monthCursor, setMonthCursor] = useState(todayStr().slice(0, 7));
  const [filterPlatform, setFilterPlatform] = useState<"all" | Platform>("all");
  const [filterStatus, setFilterStatus] = useState<"all" | PostStatus>("all");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [formWarnings, setFormWarnings] = useState<string[]>([]);
  const [handoffId, setHandoffId] = useState<string | null>(null);
  // bulk
  const [bulkSelected, setBulkSelected] = useState<string[]>([]);
  const [bulkPlatform, setBulkPlatform] = useState<Platform>("tiktok");
  const [bulkStart, setBulkStart] = useState(todayStr());
  const [bulkTime, setBulkTime] = useState("19:00");
  const [bulkTz, setBulkTz] = useState(browserTz);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<ConflictMode>("skip");
  const [bulkPreview, setBulkPreview] = useState<ScheduledPostInput[] | null>(null);
  // youtube
  const [yt, setYt] = useState<{ configured: boolean; connected: boolean; channelTitle?: string | null; reason?: string } | null>(null);
  const [ytPostId, setYtPostId] = useState("");
  const [ytPrivacy, setYtPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [ytSchedule, setYtSchedule] = useState(true);
  const [ytBusy, setYtBusy] = useState(false);
  const [ytResult, setYtResult] = useState("");
  const [planInfo, setPlanInfo] = useState<{ planName: string; bulkQueue: boolean; scheduledPosts: number; maxScheduledPosts: number } | null>(null);

  const cloudMode = Boolean(me?.user);
  const ws = useWorkspaces(cloudMode);
  const activeWorkspace = ws.active;
  const readOnly = activeWorkspace?.role === "viewer";
  const activeWorkspaceIdRef = useRef<string | null>(null);
  useEffect(() => { activeWorkspaceIdRef.current = ws.activeId; }, [ws.activeId]);

  const refresh = useCallback(async (signedIn: boolean) => {
    if (signedIn) {
      const scope = activeWorkspaceIdRef.current
        ? `?workspaceId=${encodeURIComponent(activeWorkspaceIdRef.current)}` : "";
      const res = await fetch(`/api/schedule${scope}`).catch(() => null);
      if (res?.ok) setPosts((await res.json()).posts ?? []);
      else setNotice("Could not load cloud schedule — check your connection.");
    } else {
      setPosts(await listLocalPosts().catch(() => []));
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [meState, localProjects] = await Promise.all([
        fetchMe(), listProjects().catch(() => [] as Project[]),
      ]);
      setMe(meState);
      setProjects(localProjects);
      await refresh(Boolean(meState.user));
      setLoading(false);
      if (meState.user) {
        const usageRes = await fetch("/api/usage").catch(() => null);
        if (usageRes?.ok) {
          const u = (await usageRes.json()).usage;
          if (u) setPlanInfo({ planName: u.planName, bulkQueue: u.bulkQueue, scheduledPosts: u.scheduledPosts, maxScheduledPosts: u.maxScheduledPosts });
        }
      }
      const ytRes = await fetch("/api/youtube/status").catch(() => null);
      if (ytRes?.ok) setYt(await ytRes.json());
      // Editor "Schedule" action deep-link: /schedule?project=<localId>
      const params = new URLSearchParams(window.location.search);
      const projectId = params.get("project");
      const ytParam = params.get("youtube");
      if (ytParam === "connected") setNotice("YouTube channel connected.");
      if (ytParam === "error") setNotice(`YouTube connect failed: ${params.get("message") ?? "try again"}`);
      if (projectId) {
        const p = localProjects.find((x) => x.id === projectId);
        if (p) openFormForProject(p, browserTz);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Workspace selection loads async after sign-in; reload the queue in
  // the selected scope (personal until a workspace is chosen).
  const wsLoaded = ws.loaded;
  const wsActiveId = ws.activeId;
  useEffect(() => {
    if (cloudMode && wsLoaded) void refresh(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudMode, wsLoaded, wsActiveId]);

  function openFormForProject(p: Project, tz: string) {
    // Default platform follows the project's aspect ratio (16:9 → YouTube,
    // otherwise TikTok); the ratio/platform note is seeded into Notes so
    // posting packs carry it. Both stay editable — nothing auto-posts.
    const platform: Platform = p.settings?.aspectRatio === "16:9" ? "youtube" : "tiktok";
    setForm({
      id: null, localProjectId: p.id, projectTitle: p.title,
      platform, date: todayStr(), time: "19:00", timezone: tz,
      status: "scheduled",
      title: p.packaging.title || p.title,
      caption: p.packaging.caption, hashtags: p.packaging.hashtags,
      notes: aspectRatioNoteForPlatform(platform, p.settings?.aspectRatio).note,
      postedUrl: "",
    });
    setFormWarnings([]);
  }

  const filtered = useMemo(() => posts.filter((p) =>
    (filterPlatform === "all" || p.platform === filterPlatform)
    && (filterStatus === "all" || p.status === filterStatus)
    && (!rangeFrom || utcToZonedParts(p.scheduledAt, displayTz).date >= rangeFrom)
    && (!rangeTo || utcToZonedParts(p.scheduledAt, displayTz).date <= rangeTo),
  ), [posts, filterPlatform, filterStatus, rangeFrom, rangeTo, displayTz]);

  const overdue = posts.filter((p) => isOverdue(p));
  const dueSoon = posts.filter((p) => isDueSoon(p));
  const handoff = posts.find((p) => p.id === handoffId) ?? null;
  const formProject = form ? projects.find((p) => p.id === form.localProjectId) : undefined;
  const formRatioNote = form && formProject
    ? aspectRatioNoteForPlatform(form.platform, formProject.settings?.aspectRatio)
    : null;

  async function persist(input: ScheduledPostInput, id: string | null, force = false): Promise<boolean> {
    if (cloudMode) {
      const res = await fetch(id ? `/api/schedule/${id}` : "/api/schedule", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ post: input, force, workspaceId: ws.activeId ?? undefined }),
      }).catch(() => null);
      const data = await res?.json().catch(() => ({}));
      if (res?.status === 409 && !force) {
        if (window.confirm(`${data.error}`)) return persist(input, id, true);
        return false;
      }
      if (!res?.ok) { setNotice(data?.error ?? "Could not save. Your entry was not saved."); return false; }
      setFormWarnings(data.warnings ?? []);
    } else {
      const conflicts = findConflicts(posts, { id: id ?? "", ...input });
      if (conflicts.length && !force) {
        if (window.confirm(`Already scheduled: "${conflicts[0].projectTitle}" on ${PLATFORM_LABEL[input.platform]} at the same time. Add it anyway?`)) {
          return persist(input, id, true);
        }
        return false;
      }
      const nowIso = new Date().toISOString();
      const existing = id ? posts.find((p) => p.id === id) : undefined;
      await saveLocalPost({
        ...input, id: id ?? newId(),
        createdAt: existing?.createdAt ?? nowIso, updatedAt: nowIso,
      });
    }
    await refresh(cloudMode);
    return true;
  }

  async function submitForm() {
    if (!form) return;
    const input: ScheduledPostInput = {
      projectId: null,
      localProjectId: form.localProjectId || null,
      projectTitle: form.projectTitle || "Untitled short",
      platform: form.platform,
      scheduledAt: zonedTimeToUtc(form.date, form.time, form.timezone).toISOString(),
      timezone: form.timezone, status: form.status,
      title: form.title, caption: form.caption, hashtags: form.hashtags,
      notes: form.notes, postedUrl: form.postedUrl || null,
    };
    const v = validatePostInput(input);
    setFormWarnings([...v.errors, ...v.warnings]);
    if (v.errors.length) return;
    if (await persist(input, form.id)) {
      setNotice(form.id ? "Scheduled post updated." : "Added to your posting queue. VidBuilder will not post it automatically — use the pack / WoopSocial handoff at posting time.");
      setForm(null);
    }
  }

  function editPost(p: ScheduledPost) {
    const parts = utcToZonedParts(p.scheduledAt, p.timezone);
    setForm({
      id: p.id, localProjectId: p.localProjectId ?? "", projectTitle: p.projectTitle,
      platform: p.platform, date: parts.date, time: parts.time, timezone: p.timezone,
      status: p.status, title: p.title, caption: p.caption, hashtags: p.hashtags,
      notes: p.notes, postedUrl: p.postedUrl ?? "",
    });
    setFormWarnings([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function setStatus(p: ScheduledPost, status: PostStatus) {
    if (!canTransition(p.status, status)) {
      setNotice(`Cannot move a ${p.status} post to ${status}.`);
      return;
    }
    let postedUrl = p.postedUrl;
    if (status === "posted") {
      const url = window.prompt("Paste the post URL (optional, helps you find it later):", postedUrl ?? "");
      if (url === null) return;
      postedUrl = url.trim() || null;
    }
    const { id, createdAt: _c, updatedAt: _u, ...rest } = p;
    void _c; void _u;
    if (await persist({ ...rest, status, postedUrl }, id, true)) {
      setNotice(`Marked ${status}.`);
    }
  }

  async function duplicate(p: ScheduledPost) {
    if (cloudMode) {
      const res = await fetch(`/api/schedule/${p.id}/duplicate`, { method: "POST" }).catch(() => null);
      if (!res?.ok) { setNotice("Could not duplicate that entry."); return; }
    } else {
      const nowIso = new Date().toISOString();
      await saveLocalPost({ ...p, id: newId(), status: "draft", postedUrl: null, createdAt: nowIso, updatedAt: nowIso });
    }
    await refresh(cloudMode);
    setNotice("Duplicated as a draft.");
  }

  async function remove(p: ScheduledPost) {
    if (!window.confirm(`Delete the ${PLATFORM_LABEL[p.platform]} entry for "${p.projectTitle}"?`)) return;
    if (cloudMode) {
      const res = await fetch(`/api/schedule/${p.id}`, { method: "DELETE" }).catch(() => null);
      if (!res?.ok) { setNotice("Could not delete that entry."); return; }
    } else {
      await deleteLocalPost(p.id);
    }
    await refresh(cloudMode);
  }

  async function remind(p: ScheduledPost) {
    const res = await fetch(`/api/schedule/${p.id}/remind`, { method: "POST" }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setNotice(res?.ok ? `Reminder emailed to ${data.sentTo}.` : (data.error ?? "Reminder could not be sent."));
  }

  function buildBulkPreview() {
    const items = projects.filter((p) => bulkSelected.includes(p.id)).map((p) => ({
      projectId: null, localProjectId: p.id, projectTitle: p.title,
      title: p.packaging.title || p.title, caption: p.packaging.caption, hashtags: p.packaging.hashtags,
      notes: aspectRatioNoteForPlatform(bulkPlatform, p.settings?.aspectRatio).note,
    }));
    if (!items.length) { setNotice("Select at least one project for the bulk queue."); return; }
    setBulkPreview(bulkSchedule(items, bulkPlatform, bulkStart, bulkTime, bulkTz));
  }

  async function confirmBulk() {
    if (!bulkPreview) return;
    if (cloudMode) {
      const res = await fetch("/api/schedule/bulk", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posts: bulkPreview, mode: bulkMode, workspaceId: ws.activeId ?? undefined }),
      }).catch(() => null);
      const data = await res?.json().catch(() => ({}));
      if (!res?.ok) { setNotice(data.error ?? "Bulk queue failed — nothing was added."); return; }
      setNotice(`Bulk queue: ${data.created.length} added, ${data.skipped} skipped (conflicts), ${data.replaced} replaced.`);
    } else {
      const plan = planBulk(posts, bulkPreview, bulkMode);
      for (const id of plan.replaceIds) await deleteLocalPost(id);
      const nowIso = new Date().toISOString();
      for (const input of plan.create) {
        await saveLocalPost({ ...input, id: newId(), createdAt: nowIso, updatedAt: nowIso });
      }
      setNotice(`Bulk queue: ${plan.create.length} added, ${plan.skipped.length} skipped (conflicts), ${plan.replaceIds.length} replaced.`);
    }
    setBulkPreview(null);
    await refresh(cloudMode);
  }

  async function youtubeUpload(file: File) {
    const post = posts.find((p) => p.id === ytPostId);
    if (!post) { setYtResult("Pick a YouTube entry from your queue first."); return; }
    setYtBusy(true); setYtResult("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("title", post.title || post.projectTitle);
      formData.set("description", copyTextForPost(post));
      formData.set("tags", post.hashtags);
      formData.set("privacy", ytPrivacy);
      if (ytSchedule) formData.set("publishAt", post.scheduledAt);
      const res = await fetch("/api/youtube/upload", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setYtResult(data.error ?? `Upload failed (${res.status}).`); return; }
      setYtResult(data.scheduled
        ? `Uploaded and scheduled on YouTube: ${data.url} (private until ${formatInTz(post.scheduledAt, post.timezone)} ${post.timezone})`
        : `Uploaded to YouTube (${data.privacy}): ${data.url}`);
      const { id, createdAt: _c, updatedAt: _u, ...rest } = post;
      void _c; void _u;
      await persist({ ...rest, status: data.scheduled ? "ready" : "posted", postedUrl: data.url }, id, true);
    } catch {
      setYtResult("Upload request failed — check your connection. Nothing was published.");
    } finally { setYtBusy(false); }
  }

  if (loading) return <LoadingSkeleton label="Loading your schedule…" className="mx-auto w-full max-w-6xl px-4 py-6" />;

  const monthDays = (() => {
    const [y, m] = monthCursor.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7; // Monday start
    return { y, m, daysInMonth, lead };
  })();

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <CalendarDays className="h-6 w-6 shrink-0 text-[#38BDF8]" />
        <h1 className="min-w-0 text-xl font-bold">Posting schedule
          <span className="block text-sm font-medium text-muted-foreground sm:ml-2 sm:inline">
            {cloudMode
              ? (activeWorkspace ? `${activeWorkspace.name} queue (shared)` : "cloud queue (synced)")
              : "local queue — saves in this browser"}
            {" "}· times in {timezoneLabel(displayTz)}
          </span>
        </h1>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <span role="tablist" aria-label="Schedule view" className="inline-flex rounded-md border border-border bg-muted p-1">
            <button type="button" role="tab" aria-selected={view === "list"} onClick={() => setView("list")}
              className={`inline-flex items-center rounded px-2.5 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[#38BDF8] ${view === "list" ? "bg-[#12344D] text-[#E6F4FE]" : "text-muted-foreground hover:text-foreground"}`}>
              <List className="mr-1 h-4 w-4" /> Agenda
            </button>
            <button type="button" role="tab" aria-selected={view === "month"} onClick={() => setView("month")}
              className={`inline-flex items-center rounded px-2.5 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[#38BDF8] ${view === "month" ? "bg-[#12344D] text-[#E6F4FE]" : "text-muted-foreground hover:text-foreground"}`}>
              <CalendarDays className="mr-1 h-4 w-4" /> Month
            </button>
          </span>
          <Button size="sm" disabled={readOnly}
            title={readOnly ? "Viewer access is read-only, so you cannot add posts." : undefined}
            onClick={() => setForm({
            id: null, localProjectId: "", projectTitle: "", platform: "tiktok",
            date: todayStr(), time: "19:00", timezone: browserTz, status: "scheduled",
            title: "", caption: "", hashtags: "", notes: "", postedUrl: "",
          })}><Plus className="mr-1 h-4 w-4" /> Add post</Button>
        </span>
      </div>

      {cloudMode && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <WorkspaceSwitcher
            workspaces={ws.workspaces}
            activeId={ws.activeId}
            onChange={(id) => { ws.select(id); setForm(null); }}
          />
          {activeWorkspace && (
            <span className="text-sm text-muted-foreground">
              {activeWorkspace.scheduledCount}
              {activeWorkspace.maxScheduledPosts ? `/${activeWorkspace.maxScheduledPosts}` : ""} active
              {" "}· quotas follow the owner&apos;s{activeWorkspace.ownerPlanName ? ` ${activeWorkspace.ownerPlanName}` : ""} plan
              {readOnly ? " · viewer access is read-only" : ""}
            </span>
          )}
        </div>
      )}

      <p className="mb-4 max-w-3xl text-sm leading-6 text-muted-foreground">
        Plan your posts here — VidBuilder does <strong className="text-foreground">not</strong> post
        to TikTok, Instagram or WoopSocial for you. Export the MP4 in the{" "}
        <Link href="/editor" className="vb-link underline underline-offset-4">editor</Link>,
        then upload it yourself using the pack or handoff below.
        {!cloudMode && me?.cloudConfigured && <> <Link href="/login?next=/schedule" className="vb-link underline underline-offset-4">Sign in</Link> to sync this queue to the cloud.</>}
        {readOnly && <> Viewer access is read-only, so adding and editing are turned off.</>}
      </p>

      {(overdue.length > 0 || dueSoon.length > 0) && (
        <div className="vb-toast mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          {overdue.length > 0 && <span className="mr-3 font-medium text-destructive">{overdue.length} overdue</span>}
          {dueSoon.length > 0 && <span>{dueSoon.length} due in the next 24h</span>}
        </div>
      )}
      {notice && (
        <div className="vb-toast mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">{notice}</div>
      )}

      {/* Filters + pack (collapsible on mobile) */}
      <button type="button" aria-expanded={filtersOpen} aria-controls="schedule-filters"
        onClick={() => setFiltersOpen((v) => !v)}
        className="mb-3 inline-flex items-center gap-1 rounded-md border border-border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-[#38BDF8] md:hidden">
        {filtersOpen ? "Hide filters & export" : "Filters & export"}
      </button>
      <div id="schedule-filters" className={`mb-4 flex-wrap items-end gap-2 text-sm ${filtersOpen ? "flex" : "hidden"} md:flex`}>
        <label className="min-w-0 flex-1 basis-44 space-y-1"><span className={labelCls}>Show times in</span>
          <select className={inputCls} value={displayTz} onChange={(e) => setDisplayTz(e.target.value)}>
            {[browserTz, ...TIMEZONES.filter((t) => t !== browserTz)].map((tz) => (
              <option key={tz} value={tz}>{timezoneLabel(tz)}{tz === browserTz ? " — this device" : ""}</option>
            ))}
          </select></label>
        <label className="space-y-1"><span className={labelCls}>Platform</span>
          <select className={inputCls} value={filterPlatform} onChange={(e) => setFilterPlatform(e.target.value as typeof filterPlatform)}>
            <option value="all">All platforms</option>
            {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
          </select></label>
        <label className="space-y-1"><span className={labelCls}>Status</span>
          <select className={inputCls} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}>
            <option value="all">All statuses</option>
            {POST_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select></label>
        <label className="space-y-1"><span className={labelCls}>From</span>
          <input type="date" className={inputCls} value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} /></label>
        <label className="space-y-1"><span className={labelCls}>To</span>
          <input type="date" className={inputCls} value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} /></label>
        <span className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!filtered.length}
            onClick={() => download(packZip(filtered) as BlobPart, "vidbuilder-posting-pack.zip", "application/zip")}>
            <Download className="mr-1 h-4 w-4" /> Pack (.zip)
          </Button>
          <Button size="sm" variant="outline" disabled={!filtered.length}
            onClick={() => download(scheduleCsv(filtered), "schedule.csv", "text/csv")}>CSV</Button>
          <Button size="sm" variant="outline" disabled={!filtered.length}
            onClick={() => download(scheduleIcs(filtered), "schedule.ics", "text/calendar")}>Calendar (.ics)</Button>
        </span>
      </div>
      <p className="mb-4 text-xs leading-5 text-muted-foreground">
        {filtered.length === 0
          ? "Export is turned off because there are no posts to export yet — add a post first, then download its pack, CSV or calendar file. "
          : ""}
        Packs contain captions + schedule files only, not videos — attach each exported MP4 yourself
        (suggested file names are in the pack).
      </p>

      {/* Create/edit form */}
      {form && (
        <section className="vb-panel mb-6 space-y-3 rounded-lg border border-primary/50 p-4">
          <h2 className="font-semibold">{form.id ? "Edit scheduled post" : "Schedule a post"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1"><span className={labelCls}>Project</span>
              <select className={inputCls} value={form.localProjectId}
                onChange={(e) => {
                  const p = projects.find((x) => x.id === e.target.value);
                  if (p) openFormForProject(p, form.timezone);
                  else setForm({ ...form, localProjectId: "" });
                }}>
                <option value="">Manual entry (no project)</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select></label>
            <label className="space-y-1"><span className={labelCls}>Project title</span>
              <input className={inputCls} value={form.projectTitle}
                onChange={(e) => setForm({ ...form, projectTitle: e.target.value })} /></label>
            <label className="space-y-1"><span className={labelCls}>Platform</span>
              <select className={inputCls} value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value as Platform })}>
                {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
              </select></label>
            <label className="space-y-1"><span className={labelCls}>Status</span>
              <select className={inputCls} value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as PostStatus })}>
                {POST_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select></label>
            <label className="space-y-1"><span className={labelCls}>Date</span>
              <input type="date" className={inputCls} value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              <label className="space-y-1"><span className={labelCls}>Time</span>
                <input type="time" className={inputCls} value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })} /></label>
              <label className="space-y-1"><span className={labelCls}>Timezone</span>
                <select className={inputCls} value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                  {[browserTz, ...TIMEZONES.filter((t) => t !== browserTz)].map((tz) => (
                    <option key={tz} value={tz}>{timezoneLabel(tz)}{tz === browserTz ? " — this device" : ""}</option>
                  ))}
                </select></label>
            </div>
          </div>
          {formRatioNote && (
            <p className="text-xs text-muted-foreground">
              Aspect ratio: {formRatioNote.note} VidBuilder does not post or convert it for you.
            </p>
          )}
          <label className="block space-y-1"><span className={labelCls}>Post title</span>
            <input className={inputCls} value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="block space-y-1"><span className={labelCls}>Caption</span>
            <textarea className={`${inputCls} min-h-20`} value={form.caption}
              onChange={(e) => setForm({ ...form, caption: e.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1"><span className={labelCls}>Hashtags</span>
              <input className={inputCls} value={form.hashtags}
                onChange={(e) => setForm({ ...form, hashtags: e.target.value })} /></label>
            <label className="space-y-1"><span className={labelCls}>Posted URL (after posting)</span>
              <input className={inputCls} value={form.postedUrl} placeholder="https://…"
                onChange={(e) => setForm({ ...form, postedUrl: e.target.value })} /></label>
          </div>
          <label className="block space-y-1"><span className={labelCls}>Notes</span>
            <textarea className={`${inputCls} min-h-14`} value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          {formWarnings.map((w) => <p key={w} className="text-sm text-destructive">{w}</p>)}
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={submitForm}>{form.id ? "Save changes" : "Add to queue"}</Button>
            <Button size="sm" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </section>
      )}

      {/* Views */}
      {view === "month" ? (
        <section className="vb-panel mb-6 rounded-lg border border-border p-4">
          <div className="mb-3 flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => {
              const [y, m] = monthCursor.split("-").map(Number);
              setMonthCursor(new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7));
            }}>←</Button>
            <h2 className="font-semibold">
              {new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
                .format(new Date(Date.UTC(monthDays.y, monthDays.m - 1, 1)))}
              <span className="ml-2 text-sm font-normal text-muted-foreground">({timezoneLabel(displayTz)})</span>
            </h2>
            <Button size="sm" variant="outline" onClick={() => {
              const [y, m] = monthCursor.split("-").map(Number);
              setMonthCursor(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7));
            }}>→</Button>
          </div>
          <div key={monthCursor} className="vb-panel grid grid-cols-7 gap-1 text-xs [&>*]:min-w-0">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="p-1 font-medium text-muted-foreground">{d}</div>
            ))}
            {Array.from({ length: monthDays.lead }).map((_, i) => <div key={`x${i}`} />)}
            {Array.from({ length: monthDays.daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateStr = `${monthCursor}-${String(day).padStart(2, "0")}`;
              const dayPosts = filtered.filter((p) => utcToZonedParts(p.scheduledAt, displayTz).date === dateStr);
              return (
                <div key={day} className={`min-h-16 rounded-md border p-1 ${dateStr === todayStr() ? "border-primary" : "border-border"}`}>
                  <div className="font-medium">{day}</div>
                  {dayPosts.map((p) => (
                    <button key={p.id} onClick={() => editPost(p)}
                      className={`mt-1 block w-full truncate rounded px-1 py-0.5 text-left ${isOverdue(p) ? "bg-destructive/20" : "bg-muted"}`}
                      title={`${PLATFORM_LABEL[p.platform]} · ${p.status}`}>
                      {utcToZonedParts(p.scheduledAt, displayTz).time} {p.projectTitle}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="mb-6 space-y-2">
          {filtered.length === 0 && (
            <div className="rounded-lg border border-dashed border-border p-6 text-left text-muted-foreground sm:p-8">
              <p className="font-medium text-foreground">Nothing in this queue yet.</p>
              <p className="mt-1 text-sm leading-6">
                Add a post, bulk-queue your stockpile below, or tap
                “Schedule” on a project in the editor.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={readOnly}
                  title={readOnly ? "Viewer access is read-only, so you cannot add posts." : undefined}
                  onClick={() => setForm({
                    id: null, localProjectId: "", projectTitle: "", platform: "tiktok",
                    date: todayStr(), time: "19:00", timezone: browserTz, status: "scheduled",
                    title: "", caption: "", hashtags: "", notes: "", postedUrl: "",
                  })}>
                  <Plus className="mr-1 h-4 w-4" /> Add your first post
                </Button>
                <Button asChild size="sm" variant="ghost" className="h-auto max-w-full shrink whitespace-normal text-left">
                  <Link href="/editor?onboarding=1">Make a short with the guided sample</Link>
                </Button>
              </div>
            </div>
          )}
          {filtered.map((p, i) => (
            <article key={p.id} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }} className={`vb-panel vb-card rounded-lg border p-3 ${isOverdue(p) ? "border-destructive/60" : "border-border"}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-words font-semibold">{p.projectTitle}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{PLATFORM_LABEL[p.platform]}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{p.status}</span>
                {isOverdue(p) && <span className="rounded-full bg-destructive/20 px-2 py-0.5 text-xs font-medium">overdue</span>}
                {isDueSoon(p) && <span className="rounded-full bg-primary/20 px-2 py-0.5 text-xs font-medium">due soon</span>}
                <span className="text-muted-foreground">
                  {formatInTz(p.scheduledAt, displayTz)} ({utcOffsetLabel(displayTz, new Date(p.scheduledAt))})
                  {p.timezone !== displayTz && <> · planned {formatInTz(p.scheduledAt, p.timezone)} {timezoneLabel(p.timezone, new Date(p.scheduledAt))}</>}
                </span>
              </div>
              {(p.title || p.caption) && (
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.title}{p.caption ? ` — ${p.caption}` : ""}</p>
              )}
              {p.postedUrl && (
                <a href={p.postedUrl} target="_blank" rel="noreferrer" className="vb-link break-all text-sm underline underline-offset-4">{p.postedUrl}</a>
              )}
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                <Button size="sm" variant="outline" disabled={readOnly} onClick={() => editPost(p)}>Edit</Button>
                <Button size="sm" variant="outline" disabled={readOnly} onClick={() => duplicate(p)}>Duplicate</Button>
                {(p.status === "scheduled" || p.status === "draft") && (
                  <Button size="sm" variant="outline" disabled={readOnly} onClick={() => setStatus(p, "ready")}>Mark ready</Button>
                )}
                {p.status !== "posted" && p.status !== "cancelled" && (
                  <Button size="sm" variant="outline" disabled={readOnly} onClick={() => setStatus(p, "posted")}>Mark posted</Button>
                )}
                {p.status !== "cancelled" && p.status !== "posted" && (
                  <Button size="sm" variant="outline" disabled={readOnly} onClick={() => setStatus(p, "cancelled")}>Cancel</Button>
                )}
                <Button size="sm" variant="outline"
                  onClick={() => navigator.clipboard.writeText(copyTextForPost(p)).then(() => setNotice("Caption copied."))}>
                  <Copy className="mr-1 h-3.5 w-3.5" /> Copy caption
                </Button>
                <Button size="sm" variant="outline"
                  onClick={() => download(postPackText(p), suggestedFileName(p).replace(/\.mp4$/, ".txt"), "text/plain")}>
                  <Download className="mr-1 h-3.5 w-3.5" /> Pack (.txt)
                </Button>
                <Button size="sm" variant="outline" onClick={() => setHandoffId(handoffId === p.id ? null : p.id)}>
                  WoopSocial handoff
                </Button>
                {cloudMode && (
                  <Button size="sm" variant="outline" disabled={readOnly} onClick={() => remind(p)}>
                    <Mail className="mr-1 h-3.5 w-3.5" /> Email me a reminder
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => remove(p)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* WoopSocial handoff */}
      {handoff && (
        <section className="mb-6 space-y-3 rounded-lg border border-border p-4">
          <h2 className="font-semibold">WoopSocial handoff — {handoff.projectTitle} ({PLATFORM_LABEL[handoff.platform]})</h2>
          <p className="text-sm text-muted-foreground">
            VidBuilder does not connect to WoopSocial, TikTok, or Instagram — you do this part.
            Planned: <strong>{formatInTz(handoff.scheduledAt, handoff.timezone)} ({timezoneLabel(handoff.timezone, new Date(handoff.scheduledAt))})</strong>.
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>Export the MP4 in the <Link href="/editor" className="vb-link underline underline-offset-4">editor</Link> (suggested file name: <code className="break-all">{suggestedFileName(handoff)}</code>).</li>
            <li>Open WoopSocial and create a post for your {PLATFORM_LABEL[handoff.platform]} account
              (account must be linked in WoopSocial first — that setup is yours, in WoopSocial).</li>
            <li>Upload the exported MP4 file.</li>
            <li>Paste the caption:
              <span className="ml-2 inline-flex gap-2">
                <Button size="sm" variant="outline"
                  onClick={() => navigator.clipboard.writeText(copyTextForPost(handoff)).then(() => setNotice("Caption copied."))}>
                  <Copy className="mr-1 h-3.5 w-3.5" /> Copy caption
                </Button>
                <Button size="sm" variant="outline"
                  onClick={() => navigator.clipboard.writeText(handoff.title).then(() => setNotice("Title copied."))}>
                  Copy title
                </Button>
              </span>
            </li>
            <li>Set the date/time in WoopSocial to {formatInTz(handoff.scheduledAt, handoff.timezone)} ({timezoneLabel(handoff.timezone, new Date(handoff.scheduledAt))}), then schedule it there.</li>
            <li>Come back here and “Mark posted” with the post URL once it is live.</li>
          </ol>
          <Button size="sm" variant="outline"
            onClick={() => download(packZip([handoff]) as BlobPart, "vidbuilder-posting-pack.zip", "application/zip")}>
            <Download className="mr-1 h-4 w-4" /> Download this post&apos;s pack (.zip)
          </Button>
        </section>
      )}

      {/* Bulk queue */}
      <section className="mb-6 space-y-3 rounded-lg border border-border p-4">
        <h2 className="font-semibold">Bulk queue — one per day</h2>
        {cloudMode && !activeWorkspace && planInfo && (
          <p className="text-sm text-muted-foreground">
            {planInfo.planName} plan · {planInfo.scheduledPosts}/{planInfo.maxScheduledPosts} active scheduled posts.{" "}
            {!planInfo.bulkQueue && (
              <>Bulk queueing is a Creator/Pro feature for cloud accounts —{" "}
              <Link href="/pricing" className="vb-link underline underline-offset-4">see Pricing</Link>, add posts
              one by one, or sign out to use the local queue.</>
            )}
          </p>
        )}
        {activeWorkspace && (
          <p className="text-sm text-muted-foreground">
            Bulk queueing into the {activeWorkspace.name} workspace
            {readOnly ? " is unavailable with viewer access." : " — entries are shared with the team."}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Pick projects in posting order; each gets the next day at the same time
          (for example 19:00 each day in {timezoneLabel(bulkTz)}). Captions come from each
          project&apos;s packaging and stay editable per entry afterwards.
        </p>
        {projects.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No local projects yet — create some in the{" "}
            <Link href="/editor?onboarding=1" className="vb-link underline underline-offset-4">editor</Link>{" "}
            first (the guided sample takes you to a first export).
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {projects.map((p) => {
            const idx = bulkSelected.indexOf(p.id);
            return (
              <button key={p.id}
                className={`max-w-full break-words rounded-md border px-2 py-1 text-left text-sm ${idx >= 0 ? "border-primary" : "border-border"}`}
                onClick={() => setBulkSelected(idx >= 0
                  ? bulkSelected.filter((x) => x !== p.id)
                  : [...bulkSelected, p.id])}>
                {idx >= 0 ? `${idx + 1}. ` : ""}{p.title}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="space-y-1"><span className={labelCls}>Platform</span>
            <select className={inputCls} value={bulkPlatform} onChange={(e) => setBulkPlatform(e.target.value as Platform)}>
              {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
            </select></label>
          <label className="space-y-1"><span className={labelCls}>Start date</span>
            <input type="date" className={inputCls} value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} /></label>
          <label className="space-y-1"><span className={labelCls}>Time</span>
            <input type="time" className={inputCls} value={bulkTime} onChange={(e) => setBulkTime(e.target.value)} /></label>
          <label className="space-y-1"><span className={labelCls}>Timezone</span>
            <select className={inputCls} value={bulkTz} onChange={(e) => setBulkTz(e.target.value)}>
              {[browserTz, ...TIMEZONES.filter((t) => t !== browserTz)].map((tz) => <option key={tz} value={tz}>{timezoneLabel(tz)}{tz === browserTz ? " — this device" : ""}</option>)}
            </select></label>
          <label className="space-y-1"><span className={labelCls}>If a slot conflicts</span>
            <select className={inputCls} value={bulkMode} onChange={(e) => setBulkMode(e.target.value as ConflictMode)}>
              <option value="skip">Skip conflicting</option>
              <option value="replace">Replace existing</option>
              <option value="keep">Keep both</option>
            </select></label>
          <Button size="sm" variant="outline" onClick={buildBulkPreview}>Preview dates</Button>
        </div>
        {bulkPreview && (
          <div className="space-y-2 text-sm">
            <ul className="space-y-1">
              {bulkPreview.map((entry, i) => {
                const conflicts = findConflicts(posts, { id: "", ...entry });
                return (
                  <li key={i} className="flex flex-wrap gap-2">
                    <span>{formatInTz(entry.scheduledAt, entry.timezone)} ({timezoneLabel(entry.timezone, new Date(entry.scheduledAt))})</span>
                    <span className="font-medium">{entry.projectTitle}</span>
                    <span className="text-muted-foreground">{PLATFORM_LABEL[entry.platform]}</span>
                    {conflicts.length > 0 && (
                      <span className="text-destructive">
                        conflicts with existing entry — will {bulkMode === "skip" ? "be skipped" : bulkMode === "replace" ? "replace it" : "be kept alongside"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={readOnly} title={readOnly ? "Viewer access is read-only." : undefined} onClick={confirmBulk}>Confirm queue ({bulkPreview.length})</Button>
              <Button size="sm" variant="outline" onClick={() => setBulkPreview(null)}>Cancel</Button>
            </div>
          </div>
        )}
      </section>

      {/* YouTube direct upload (optional beta) */}
      <section className="mb-6 space-y-3 rounded-lg border border-border p-4">
        <h2 className="flex items-center gap-2 font-semibold"><YoutubeIcon className="h-5 w-5" /> YouTube direct upload (beta)</h2>
        {!yt ? (
          <p className="text-sm text-muted-foreground">Checking YouTube upload…</p>
        ) : !yt.configured ? (
          <p className="text-sm text-muted-foreground">{yt.reason}</p>
        ) : !me?.user ? (
          <p className="text-sm text-muted-foreground">
            <Link href="/login?next=/schedule" className="vb-link underline underline-offset-4">Sign in</Link> to connect a YouTube channel.
          </p>
        ) : !yt.connected ? (
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Connect your channel to upload an exported MP4 from here,
              optionally with a scheduled publish time. YouTube may keep a
              scheduled upload private until its publish time — check
              visibility in YouTube Studio after uploading.
            </p>
            <Button asChild size="sm" variant="outline"><a href="/api/youtube/connect">Connect YouTube channel</a></Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Connected{yt.channelTitle ? ` as ${yt.channelTitle}` : ""}. Uploads go to your channel;
              scheduled publish keeps the video private until the planned time.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1"><span className={labelCls}>Queue entry</span>
                <select className={inputCls} value={ytPostId} onChange={(e) => setYtPostId(e.target.value)}>
                  <option value="">Pick a YouTube entry…</option>
                  {posts.filter((p) => p.platform === "youtube").map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatInTz(p.scheduledAt, p.timezone)} — {p.projectTitle} ({p.status})
                    </option>
                  ))}
                </select></label>
              <label className="space-y-1"><span className={labelCls}>Privacy</span>
                <select className={inputCls} value={ytPrivacy}
                  onChange={(e) => setYtPrivacy(e.target.value as typeof ytPrivacy)}>
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </select></label>
              <label className="flex items-center gap-2 pb-2">
                <input type="checkbox" checked={ytSchedule} onChange={(e) => setYtSchedule(e.target.checked)} />
                Publish at planned time
              </label>
              <label className={`inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2 ${ytBusy ? "opacity-50" : ""}`}>
                <Upload className="h-4 w-4" /> {ytBusy ? "Uploading…" : "Upload exported MP4"}
                <input type="file" accept="video/mp4,video/*" className="hidden" disabled={ytBusy}
                  onChange={(e) => e.target.files?.[0] && youtubeUpload(e.target.files[0])} />
              </label>
              <Button size="sm" variant="ghost" onClick={async () => {
                await fetch("/api/youtube/disconnect", { method: "POST" }).catch(() => undefined);
                setYt({ configured: true, connected: false });
                setNotice("YouTube channel disconnected. Stored tokens were deleted.");
              }}>Disconnect</Button>
            </div>
            {ytResult && <p>{ytResult}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
