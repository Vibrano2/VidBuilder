"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clapperboard, Copy, Download, Film, ImagePlus, Music, Pause, Play,
  Plus, Search, Trash2, Upload, Volume2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  countWords, distributeDurations, estimateDurationSec, formatTime,
  packagingText, sceneAtTime, scenesFromScript, totalDurationSec,
} from "@/lib/editor/logic";
import { deleteProject, getMedia, listProjects, putMedia, saveProject } from "@/lib/editor/db";
import { drawFrame, type MediaElement } from "@/lib/editor/draw";
import { exportMp4, exportSupport } from "@/lib/editor/export";
import {
  TEMPLATES, emptyProject, newId,
  type MediaRef, type Project, type Scene, type TemplateId,
} from "@/lib/editor/types";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import { AiPanel } from "@/components/editor/ai-panel";
import { isDueSoon, isOverdue } from "@/lib/schedule/logic";
import { listLocalPosts } from "@/lib/schedule/local";
import Link from "next/link";

const LARGE_UPLOAD = 100 * 1024 * 1024;

interface StockResult { id: string; kind: "video" | "image"; thumb: string; url: string; author?: string; sourceUrl?: string }

async function loadMediaElement(ref: MediaRef): Promise<MediaElement | null> {
  let src: string | undefined;
  let blob = await getMedia(ref.mediaId).catch(() => undefined);
  if (!blob && ref.cloudAssetId) {
    // Cloud copy: presigned download, cached back into IndexedDB.
    try {
      const res = await fetch(`/api/media/${ref.cloudAssetId}/download`);
      if (res.ok) {
        const { downloadUrl } = await res.json();
        const fileRes = await fetch(downloadUrl);
        if (fileRes.ok) {
          blob = await fileRes.blob();
          await putMedia(ref.mediaId, blob).catch(() => undefined);
        }
      }
    } catch { /* fall through to remote/local */ }
  }
  if (blob) src = URL.createObjectURL(blob);
  else if (ref.remoteUrl) src = ref.remoteUrl;
  if (!src) return null;
  if (ref.kind === "image") {
    const img = new Image();
    if (!blob) img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode().catch(() => undefined);
    return img.naturalWidth ? img : null;
  }
  const video = document.createElement("video");
  if (!blob) video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = src;
  await new Promise<void>((resolve) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => resolve();
    setTimeout(resolve, 5000);
  });
  return video.videoWidth ? video : null;
}

function seekVideo(el: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { el.removeEventListener("seeked", done); resolve(); };
    el.addEventListener("seeked", done);
    el.currentTime = t;
    setTimeout(done, 800);
  });
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const labelCls = "text-xs font-medium uppercase tracking-wide text-muted-foreground";

export function EditorApp() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string>("");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [selectedScene, setSelectedScene] = useState(0);
  const [stockQuery, setStockQuery] = useState("");
  const [stockKind, setStockKind] = useState<"video" | "photo">("video");
  const [stockResults, setStockResults] = useState<StockResult[]>([]);
  const [stockError, setStockError] = useState("");
  const [stockBusy, setStockBusy] = useState(false);
  const [exportRes, setExportRes] = useState<"1080" | "720">("720");
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState("");
  const [offerSilent, setOfferSilent] = useState(false);
  const [me, setMe] = useState<MeState | null>(null);
  const [cloudProjects, setCloudProjects] = useState<{ id: string; title: string; updatedAt: string }[]>([]);
  const [cloudId, setCloudId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState("");
  const [exported, setExported] = useState(false);
  const [dueCount, setDueCount] = useState(0);
  const [usage, setUsage] = useState<{ exportsToday: number; maxExportsPerDay: number; projects: number; maxProjects: number; storageBytes: number; maxStorageBytes: number; planName?: string; export1080?: boolean; templates?: string[] } | null>(null);
  const cloudIdRef = useRef<string | null>(null);
  useEffect(() => { cloudIdRef.current = cloudId; }, [cloudId]);
  const cloudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const voiceRef = useRef<HTMLAudioElement>(null);
  const musicRef = useRef<HTMLAudioElement>(null);
  const mediaCache = useRef(new Map<string, MediaElement | null>());
  const abortRef = useRef<AbortController | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeRef = useRef(0);
  useEffect(() => { timeRef.current = time; }, [time]);

  const duration = useMemo(() => (project ? totalDurationSec(project.scenes) : 0), [project]);
  const support = useMemo(() => exportSupport(), []);

  const refreshList = useCallback(async () => {
    const list = await listProjects().catch(() => []);
    setProjects(list);
    return list;
  }, []);

  useEffect(() => {
    // One-time load of local projects on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshList().then((list) => {
      if (list.length) setProject(list[0]);
      setLoading(false);
    });
    fetchMe().then(setMe);
    listLocalPosts()
      .then((posts) => setDueCount(posts.filter((p) => isOverdue(p) || isDueSoon(p)).length))
      .catch(() => undefined);
  }, [refreshList]);

  const refreshCloud = useCallback(async () => {
    const res = await fetch("/api/projects").catch(() => null);
    if (res?.ok) setCloudProjects((await res.json()).projects ?? []);
    const u = await fetch("/api/usage").catch(() => null);
    if (u?.ok) setUsage((await u.json()).usage ?? null);
  }, []);

  // Fetch cloud state once auth resolves; refreshCloud only sets state after awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (me?.user) void refreshCloud(); }, [me?.user, refreshCloud]);

  const patch = useCallback((fn: (p: Project) => Project) => {
    setProject((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveProject(next).then(refreshList).catch(() => setNotice("Autosave failed — browser storage may be full."));
      }, 500);
      if (cloudIdRef.current) {
        if (cloudTimer.current) clearTimeout(cloudTimer.current);
        setSyncStatus("Syncing to cloud…");
        cloudTimer.current = setTimeout(() => {
          fetch(`/api/projects/${cloudIdRef.current}`, {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: next }),
          }).then(async (res) => {
            if (res.ok) { setSyncStatus(`Synced to cloud ${new Date().toLocaleTimeString()}`); refreshCloud(); }
            else setSyncStatus(`Cloud sync failed: ${(await res.json().catch(() => ({}))).error ?? res.status} (local copy is safe)`);
          }).catch(() => setSyncStatus("Cloud sync failed — offline? Local copy is safe."));
        }, 1200);
      }
      return next;
    });
  }, [refreshList, refreshCloud]);

  // ---- preview rendering ----
  const renderPreview = useCallback(async (t: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !project) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const at = sceneAtTime(project.scenes, t);
    let media: MediaElement | null = null;
    if (at) {
      const ref = project.scenes[at.index].media;
      if (ref) {
        if (!mediaCache.current.has(ref.mediaId)) {
          mediaCache.current.set(ref.mediaId, await loadMediaElement(ref));
        }
        media = mediaCache.current.get(ref.mediaId) ?? null;
        if (media instanceof HTMLVideoElement && media.duration) {
          const local = (t - at.start) % media.duration;
          if (Math.abs(media.currentTime - local) > 0.25) media.currentTime = local;
        }
      }
    }
    drawFrame(ctx, canvas.width, canvas.height, project,
      at ? project.scenes[at.index] : null, at?.progress ?? 0, media,
      duration ? t / duration : 0);
  }, [project, duration]);

  useEffect(() => { renderPreview(time); }, [renderPreview, time]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const next = timeRef.current + dt;
      if (next >= duration) {
        setTime(duration);
        setPlaying(false);
        voiceRef.current?.pause();
        musicRef.current?.pause();
        return;
      }
      setTime(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration]);

  const audioUrl = useCallback(async (ref?: MediaRef) => {
    if (!ref) return undefined;
    const blob = await getMedia(ref.mediaId).catch(() => undefined);
    return blob ? URL.createObjectURL(blob) : ref.remoteUrl;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const v = await audioUrl(project?.voiceover);
      const m = await audioUrl(project?.music);
      if (cancelled) return;
      if (voiceRef.current) voiceRef.current.src = v ?? "";
      if (musicRef.current) { musicRef.current.src = m ?? ""; musicRef.current.loop = true; }
    })();
    return () => { cancelled = true; };
  }, [project?.voiceover, project?.music, audioUrl]);

  const togglePlay = () => {
    if (!project || duration === 0) return;
    if (playing) {
      setPlaying(false);
      voiceRef.current?.pause();
      musicRef.current?.pause();
    } else {
      const startAt = time >= duration ? 0 : time;
      setTime(startAt);
      if (voiceRef.current?.src) { voiceRef.current.currentTime = startAt; voiceRef.current.play().catch(() => undefined); }
      if (musicRef.current?.src) {
        musicRef.current.currentTime = startAt;
        musicRef.current.volume = project.settings.musicVolume;
        musicRef.current.play().catch(() => undefined);
      }
      setPlaying(true);
    }
  };

  // ---- project actions ----
  const createProject = async () => {
    const p = emptyProject();
    await saveProject(p);
    await refreshList();
    setProject(p);
    setCloudId(null);
    setSyncStatus("");
    setTime(0);
  };

  const duplicateProject = async (p: Project) => {
    // Event handler, not render: timestamping the new copy is intended.
    // eslint-disable-next-line react-hooks/purity
    const copy: Project = { ...structuredClone(p), id: newId(), title: `${p.title} (copy)`, createdAt: Date.now() };
    await saveProject(copy);
    await refreshList();
    setNotice("Project duplicated. Media files are shared with the original.");
  };

  const removeProject = async (p: Project) => {
    if (!window.confirm(`Delete "${p.title}"? This only removes it from this browser.`)) return;
    await deleteProject(p.id);
    const list = await refreshList();
    if (project?.id === p.id) setProject(list[0] ?? null);
  };

  // ---- cloud actions ----
  const uploadCurrentToCloud = async () => {
    if (!project) return;
    setSyncStatus("Uploading to cloud…");
    const res = await fetch("/api/projects", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: project }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) {
      setCloudId(data.project.id);
      setSyncStatus("Saved to cloud — edits now sync automatically. Your local copy stays untouched.");
      refreshCloud();
    } else {
      setSyncStatus(`Cloud save failed: ${data.error ?? "network error"} (local copy is safe)`);
    }
  };

  const openCloudProject = async (id: string) => {
    const res = await fetch(`/api/projects/${id}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setNotice(data.error ?? "Could not open that cloud project."); return; }
    const p = data.project.data as Project;
    await saveProject(p); // local copy too — never deletes local data
    await refreshList();
    mediaCache.current.clear();
    setProject(p);
    setCloudId(id);
    setTime(0);
    setSelectedScene(0);
    setSyncStatus("Opened from cloud — edits sync automatically.");
  };

  const removeCloudProject = async (id: string, title: string) => {
    if (!window.confirm(`Delete cloud project "${title}"? Local copies in this browser are not deleted.`)) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" }).catch(() => null);
    if (cloudId === id) { setCloudId(null); setSyncStatus("Cloud copy deleted — this project is local-only now."); }
    refreshCloud();
  };

  // ---- uploads ----
  const storeUpload = async (file: File, kind: MediaRef["kind"]): Promise<MediaRef | null> => {
    if (file.size > LARGE_UPLOAD && !window.confirm(`"${file.name}" is ${(file.size / 1048576).toFixed(0)} MB. Large files can fill browser storage and slow export. Continue?`)) return null;
    const mediaId = newId();
    try {
      await putMedia(mediaId, file);
    } catch {
      setNotice("Could not store that file — browser storage may be full.");
      return null;
    }
    const ref: MediaRef = { mediaId, kind, name: file.name, mime: file.type, size: file.size, source: "upload" };
    if (me?.user && me.storageConfigured) {
      try {
        const presign = await fetch("/api/media/presign", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mime: file.type, sizeBytes: file.size, projectId: cloudIdRef.current ?? undefined }),
        });
        const data = await presign.json().catch(() => ({}));
        if (presign.ok && data.uploadUrl) {
          const put = await fetch(data.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
          if (put.ok) { ref.cloudAssetId = data.assetId; setNotice("File saved locally and to cloud storage."); }
          else setNotice("Cloud upload failed — file is saved in this browser only.");
        } else {
          setNotice(`Cloud upload unavailable: ${data.error ?? presign.status} File is saved in this browser only.`);
        }
      } catch {
        setNotice("Cloud upload failed — file is saved in this browser only.");
      }
    }
    return ref;
  };

  const audioDuration = (file: File): Promise<number> =>
    new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const el = new Audio();
      el.preload = "metadata";
      el.onloadedmetadata = () => { resolve(el.duration || 0); URL.revokeObjectURL(url); };
      el.onerror = () => { resolve(0); URL.revokeObjectURL(url); };
      el.src = url;
    });

  const onVoiceover = async (file: File) => {
    const ref = await storeUpload(file, "audio");
    if (!ref) return;
    const dur = await audioDuration(file);
    patch((p) => ({ ...p, voiceover: ref, voiceoverDurationSec: dur || undefined }));
    setNotice(dur ? `Voiceover added (${formatTime(dur)}). Use "Snap scenes to voiceover" to match timings.` : "Voiceover added.");
  };

  const onMusic = async (file: File) => {
    const ref = await storeUpload(file, "audio");
    if (ref) patch((p) => ({ ...p, music: ref }));
  };

  const onSceneMedia = async (index: number, file: File) => {
    const kind = file.type.startsWith("video") ? "video" : "image";
    const ref = await storeUpload(file, kind);
    if (!ref) return;
    mediaCache.current.delete(ref.mediaId);
    patch((p) => ({ ...p, scenes: p.scenes.map((s, i) => (i === index ? { ...s, media: ref } : s)) }));
  };

  // ---- stock ----
  const searchStock = async (queryOverride?: string) => {
    const query = (queryOverride ?? stockQuery).trim();
    if (!query) return;
    setStockBusy(true);
    setStockError("");
    setStockResults([]);
    try {
      const res = await fetch(`/api/pexels/search?q=${encodeURIComponent(query)}&kind=${stockKind}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setStockError(data.error ?? `Stock search failed (${res.status}).`);
      else if (!data.results?.length) setStockError("No stock results for that search.");
      else setStockResults(data.results);
    } catch {
      setStockError("Stock search request failed. Check your connection, or upload your own media.");
    } finally {
      setStockBusy(false);
    }
  };

  const pickStock = async (r: StockResult) => {
    const mediaId = newId();
    let stored = false;
    try {
      const res = await fetch(r.url);
      if (res.ok) {
        const blob = await res.blob();
        await putMedia(mediaId, blob);
        stored = true;
      }
    } catch { /* fall back to remote URL */ }
    const ref: MediaRef = {
      mediaId, kind: r.kind, name: `pexels-${r.id}`, mime: r.kind === "video" ? "video/mp4" : "image/jpeg",
      size: 0, source: "pexels", author: r.author, sourceUrl: r.sourceUrl,
      remoteUrl: stored ? undefined : r.url,
    };
    mediaCache.current.delete(mediaId);
    patch((p) => ({ ...p, scenes: p.scenes.map((s, i) => (i === selectedScene ? { ...s, media: ref } : s)) }));
    setNotice(stored ? "Stock clip saved to this browser." : "Stock clip linked remotely — export needs it to allow cross-origin access.");
  };

  // ---- export ----
  const runExport = async (includeAudio: boolean) => {
    if (!project) return;
    if (me?.user) {
      const check = await fetch(`/api/exports/check?resolution=${exportRes === "1080" ? "1080x1920" : "720x1280"}`).catch(() => null);
      if (check?.ok) {
        const quota = await check.json();
        if (!quota.allowed) {
          setExportError(quota.reason === "1080-requires-paid-plan"
            ? "1080×1920 export is a Creator/Pro feature for signed-in users. Export at 720×1280, upgrade (see Pricing), or sign out to export in local mode."
            : `Daily export limit reached (${quota.maxExportsPerDay}/day on your plan). Upgrade (see Pricing), try again tomorrow, or sign out to export in local mode.`);
          return;
        }
      }
    }
    setExporting(true);
    setExportError("");
    setOfferSilent(false);
    setExportProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const voiceoverBlob = project.voiceover ? await getMedia(project.voiceover.mediaId) : undefined;
      const musicBlob = project.music ? await getMedia(project.music.mediaId) : undefined;
      const blob = await exportMp4(project, {
        width: exportRes === "1080" ? 1080 : 720,
        height: exportRes === "1080" ? 1920 : 1280,
        fps: 30,
        includeAudio,
        loadSceneMedia: async (i) => {
          const ref = project.scenes[i].media;
          return ref ? loadMediaElement(ref) : null;
        },
        seekVideo,
        voiceoverBlob,
        musicBlob,
        musicVolume: project.settings.musicVolume,
        onProgress: setExportProgress,
        signal: controller.signal,
      });
      downloadBlob(blob, `${project.title.replace(/[^\w-]+/g, "-") || "vidbuilder"}.mp4`);
      if (me?.user) {
        fetch("/api/exports", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: cloudIdRef.current ?? undefined, resolution: exportRes === "1080" ? "1080x1920" : "720x1280" }),
        }).then(() => refreshCloud()).catch(() => undefined);
      }
      setExported(true);
      setNotice("MP4 exported. Download the packaging text below, or schedule this post.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Export failed.";
      setExportError(msg);
      if (/audio|AAC/i.test(msg) && includeAudio) setOfferSilent(true);
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  if (loading) return <p className="p-8 text-muted-foreground">Loading your projects…</p>;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <audio ref={voiceRef} className="hidden" />
      <audio ref={musicRef} className="hidden" />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Clapperboard className="h-6 w-6" />
        <h1 className="text-xl font-bold">VidBuilder Editor <span className="text-sm font-medium text-muted-foreground">{me?.user ? `signed in as ${me.user.email}` : "local beta — projects save in this browser only"}</span></h1>
        <span className="ml-auto flex gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/schedule">Schedule{dueCount ? ` (${dueCount} due)` : ""}</Link>
          </Button>
          <Button size="sm" onClick={createProject}><Plus className="mr-1 h-4 w-4" /> New project</Button>
        </span>
      </div>

      {notice && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          <span>{notice}</span>
          <button aria-label="Dismiss" onClick={() => setNotice("")}><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Account / cloud */}
      <div className="mb-4 rounded-lg border border-border p-3 text-sm">
        {!me?.cloudConfigured ? (
          <span className="text-muted-foreground">Local mode: projects and media save in this browser only. Cloud accounts are not configured on this deployment yet.</span>
        ) : !me.user ? (
          <span className="text-muted-foreground">
            Local mode: projects save in this browser.{" "}
            <Link href="/login?next=/editor" className="underline">Sign in</Link> to sync projects to the cloud
            {me.inviteOnly ? " (invite-only beta)" : ""}.
          </span>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Cloud projects</span>
              {usage?.planName && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                  {usage.planName} plan
                </span>
              )}
              <Link href="/billing" className="text-xs underline">Billing</Link>
              {usage?.planName === "Free" && me.billingConfigured && (
                <Link href="/pricing" className="text-xs underline">Upgrade</Link>
              )}
              {usage && (
                <span className="text-muted-foreground">
                  {usage.projects}/{usage.maxProjects} projects · {usage.exportsToday}/{usage.maxExportsPerDay} exports today · {(usage.storageBytes / 1048576).toFixed(1)}/{(usage.maxStorageBytes / 1048576).toFixed(0)} MB storage
                </span>
              )}
              {project && !cloudId && (
                <Button size="sm" variant="outline" className="ml-auto" onClick={uploadCurrentToCloud}>
                  <Upload className="mr-1 h-4 w-4" /> Save current project to cloud
                </Button>
              )}
              {cloudId && <span className="ml-auto text-muted-foreground">Current project is cloud-synced</span>}
            </div>
            {syncStatus && <p className="text-muted-foreground">{syncStatus}</p>}
            <div className="flex flex-wrap gap-2">
              {cloudProjects.length === 0 && <span className="text-muted-foreground">No cloud projects yet — save the current one to start syncing. Local projects are never deleted automatically.</span>}
              {cloudProjects.map((p) => (
                <span key={p.id} className={`flex items-center gap-1 rounded-md border px-2 py-1 ${cloudId === p.id ? "border-primary" : "border-border"}`}>
                  <button className="max-w-40 truncate font-medium" onClick={() => openCloudProject(p.id)}>{p.title}</button>
                  <button aria-label="Delete cloud project" onClick={() => removeCloudProject(p.id, p.title)}><Trash2 className="h-3.5 w-3.5" /></button>
                </span>
              ))}
            </div>
            {!me.storageConfigured && (
              <p className="text-muted-foreground">Cloud media storage is not configured — project data syncs, but media files stay in this browser.</p>
            )}
          </div>
        )}
      </div>

      {/* Project list */}
      <div className="mb-6 flex gap-2 overflow-x-auto pb-1">
        {projects.length === 0 && <p className="text-sm text-muted-foreground">No projects yet — create your first short.</p>}
        {projects.map((p) => (
          <div key={p.id} className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 ${project?.id === p.id ? "border-primary" : "border-border"}`}>
            <button className="max-w-40 truncate text-sm font-medium" onClick={() => { setProject(p); setCloudId(null); setSyncStatus(""); setTime(0); setSelectedScene(0); }}>
              {p.title}
            </button>
            <button aria-label="Duplicate" onClick={() => duplicateProject(p)}><Copy className="h-3.5 w-3.5" /></button>
            <button aria-label="Delete" onClick={() => removeProject(p)}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>

      {!project ? (
        <div className="rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">
          Create a project to start building a short. Everything stays on this device — no account needed.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-6">
            {/* Script */}
            <section className="space-y-3 rounded-lg border border-border p-4">
              <div>
                <label className={labelCls}>Title</label>
                <input className={inputCls} value={project.title} onChange={(e) => patch((p) => ({ ...p, title: e.target.value }))} />
              </div>
              <div>
                <label className={labelCls}>Script</label>
                <textarea
                  className={`${inputCls} min-h-28`}
                  placeholder="Write your script here. Each sentence becomes a scene. Around 70–90 words makes a 30–40 second short."
                  value={project.script}
                  onChange={(e) => patch((p) => ({ ...p, script: e.target.value }))}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {countWords(project.script)} words · ≈{estimateDurationSec(project.script).toFixed(0)}s spoken · scenes total {duration.toFixed(1)}s
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => patch((p) => ({ ...p, scenes: scenesFromScript(p.script, p.scenes) }))}>
                  Split into scenes
                </Button>
                <Button size="sm" variant="outline" disabled={!project.voiceoverDurationSec || project.scenes.length === 0}
                  onClick={() => patch((p) => ({ ...p, scenes: distributeDurations(p.scenes, p.voiceoverDurationSec!) }))}>
                  Snap scenes to voiceover
                </Button>
              </div>
            </section>

            {/* AI assist (bring your own key) */}
            <AiPanel
              project={project}
              patch={patch}
              setNotice={setNotice}
              onVoiceoverFile={onVoiceover}
              onUseStockTerm={(sceneIndex, term) => {
                setSelectedScene(sceneIndex);
                setStockQuery(term);
                searchStock(term);
              }}
            />

            {/* Audio */}
            <section className="space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Audio</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2">
                  <Upload className="h-4 w-4" /> {project.voiceover ? "Replace voiceover" : "Upload voiceover"}
                  <input type="file" accept="audio/*,.mp3,.wav,.m4a" className="hidden"
                    onChange={(e) => e.target.files?.[0] && onVoiceover(e.target.files[0])} />
                </label>
                {project.voiceover && (
                  <span className="text-muted-foreground">
                    {project.voiceover.name}{project.voiceoverDurationSec ? ` · ${formatTime(project.voiceoverDurationSec)}` : ""}
                    <button className="ml-2 underline" onClick={() => patch((p) => ({ ...p, voiceover: undefined, voiceoverDurationSec: undefined }))}>remove</button>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2">
                  <Music className="h-4 w-4" /> {project.music ? "Replace music" : "Upload background music"}
                  <input type="file" accept="audio/*,.mp3,.wav,.m4a" className="hidden"
                    onChange={(e) => e.target.files?.[0] && onMusic(e.target.files[0])} />
                </label>
                {project.music && (
                  <>
                    <span className="text-muted-foreground">{project.music.name}</span>
                    <Volume2 className="h-4 w-4" />
                    <input type="range" min={0} max={1} step={0.05} value={project.settings.musicVolume}
                      onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, musicVolume: Number(e.target.value) } }))} />
                    <button className="underline" onClick={() => patch((p) => ({ ...p, music: undefined }))}>remove</button>
                  </>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Music is upload-your-own only — make sure you have the rights to use it on the platform you post to.</p>
            </section>

            {/* Scenes */}
            <section className="space-y-3 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Scenes ({project.scenes.length})</h2>
                <Button size="sm" variant="outline" onClick={() => patch((p) => ({
                  ...p,
                  scenes: [...p.scenes, { id: newId(), text: "New scene.", durationSec: 3, kenBurns: true, fit: "fill" as const }],
                }))}><Plus className="mr-1 h-4 w-4" /> Add scene</Button>
              </div>
              {project.scenes.length === 0 && <p className="text-sm text-muted-foreground">No scenes yet — write a script and tap “Split into scenes”.</p>}
              {project.scenes.map((scene, i) => (
                <SceneRow
                  key={scene.id}
                  scene={scene}
                  index={i}
                  selected={selectedScene === i}
                  onSelect={() => setSelectedScene(i)}
                  onChange={(next) => patch((p) => ({ ...p, scenes: p.scenes.map((s, j) => (j === i ? next : s)) }))}
                  onDelete={() => patch((p) => ({ ...p, scenes: p.scenes.filter((_, j) => j !== i) }))}
                  onMove={(dir) => patch((p) => {
                    const scenes = [...p.scenes];
                    const j = i + dir;
                    if (j < 0 || j >= scenes.length) return p;
                    [scenes[i], scenes[j]] = [scenes[j], scenes[i]];
                    return { ...p, scenes };
                  })}
                  onUpload={(f) => onSceneMedia(i, f)}
                />
              ))}

              {/* Stock search for selected scene */}
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-sm font-medium">Stock for scene {Math.min(selectedScene + 1, Math.max(1, project.scenes.length))} <span className="font-normal text-muted-foreground">(Pexels, free to use)</span></p>
                <div className="flex gap-2">
                  <input className={inputCls} placeholder="Search stock, e.g. ocean waves" value={stockQuery}
                    onChange={(e) => setStockQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && searchStock()} />
                  <select className="rounded-md border border-border bg-background px-2 text-sm" value={stockKind}
                    onChange={(e) => setStockKind(e.target.value as "video" | "photo")}>
                    <option value="video">Video</option>
                    <option value="photo">Photo</option>
                  </select>
                  <Button size="sm" onClick={() => searchStock()} disabled={stockBusy || project.scenes.length === 0}>
                    <Search className="mr-1 h-4 w-4" /> {stockBusy ? "Searching…" : "Search"}
                  </Button>
                </div>
                {stockError && <p className="text-sm text-muted-foreground">{stockError}</p>}
                {stockResults.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {stockResults.map((r) => (
                      <button key={r.id} className="overflow-hidden rounded-md border border-border" onClick={() => pickStock(r)}
                        title={r.author ? `by ${r.author}` : undefined}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={r.thumb} alt={r.author ? `Stock by ${r.author}` : "Stock result"} className="aspect-[9/16] w-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Packaging */}
            <section className="space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Packaging</h2>
              <div><label className={labelCls}>Post title</label>
                <input className={inputCls} value={project.packaging.title}
                  onChange={(e) => patch((p) => ({ ...p, packaging: { ...p.packaging, title: e.target.value } }))} /></div>
              <div><label className={labelCls}>Caption</label>
                <textarea className={`${inputCls} min-h-20`} value={project.packaging.caption}
                  onChange={(e) => patch((p) => ({ ...p, packaging: { ...p.packaging, caption: e.target.value } }))} /></div>
              <div><label className={labelCls}>Hashtags</label>
                <input className={inputCls} placeholder="#history #shorts" value={project.packaging.hashtags}
                  onChange={(e) => patch((p) => ({ ...p, packaging: { ...p.packaging, hashtags: e.target.value } }))} /></div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline"
                  onClick={() => downloadBlob(new Blob([packagingText(project)], { type: "text/plain" }), `${project.title.replace(/[^\w-]+/g, "-") || "vidbuilder"}-packaging.txt`)}>
                  <Download className="mr-1 h-4 w-4" /> Download packaging (.txt)
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/schedule?project=${project.id}`}>Schedule this post</Link>
                </Button>
              </div>
            </section>
          </div>

          {/* Preview + settings + export */}
          <div className="space-y-4">
            <div className="overflow-hidden rounded-lg border border-border bg-black">
              <canvas ref={canvasRef} width={540} height={960} className="aspect-[9/16] w-full" />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={togglePlay} disabled={duration === 0}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <input type="range" min={0} max={Math.max(duration, 0.01)} step={0.05} value={Math.min(time, duration)}
                className="flex-1"
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setTime(t);
                  if (voiceRef.current?.src) voiceRef.current.currentTime = t;
                  if (musicRef.current?.src) musicRef.current.currentTime = t;
                }} />
              <span className="text-xs text-muted-foreground">{formatTime(time)} / {formatTime(duration)}</span>
            </div>

            <section className="space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Template & captions</h2>
              <div className="grid gap-2">
                {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => {
                  const locked = Boolean(me?.user && usage?.templates && !usage.templates.includes(id));
                  return (
                  <button key={id} disabled={locked}
                    className={`rounded-md border p-3 text-left ${project.settings.template === id ? "border-primary" : "border-border"} ${locked ? "opacity-60" : ""}`}
                    onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, template: id, captionPosition: TEMPLATES[id].captionPosition } }))}>
                    <span className="font-medium" style={{ color: TEMPLATES[id].accent }}>{TEMPLATES[id].name}</span>
                    {locked && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">Creator/Pro</span>}
                    <span className="block text-xs text-muted-foreground">{TEMPLATES[id].blurb}</span>
                  </button>
                  );
                })}
                {me?.user && usage?.templates && usage.templates.length < Object.keys(TEMPLATES).length && (
                  <p className="text-xs text-muted-foreground">
                    More templates are on Creator/Pro for signed-in users —{" "}
                    <Link href="/pricing" className="underline">see Pricing</Link>.
                    Local mode (signed out) keeps all templates.
                  </p>
                )}
              </div>
              <div>
                <label className={labelCls}>Caption position</label>
                <select className={inputCls} value={project.settings.captionPosition}
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, captionPosition: e.target.value as Project["settings"]["captionPosition"] } }))}>
                  <option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Caption size</label>
                <input type="range" min={0.7} max={1.6} step={0.05} className="w-full" value={project.settings.captionSize}
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, captionSize: Number(e.target.value) } }))} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={project.settings.wordHighlight}
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, wordHighlight: e.target.checked } }))} />
                Word-by-word highlight
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={project.settings.showTitle}
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, showTitle: e.target.checked } }))} />
                Show title on video
              </label>
            </section>

            <section className="space-y-3 rounded-lg border border-border p-4">
              <h2 className="flex items-center gap-2 font-semibold"><Film className="h-4 w-4" /> Export MP4</h2>
              {!support.video && <p className="text-sm text-muted-foreground">{support.reason}</p>}
              <div>
                <label className={labelCls}>Resolution</label>
                <select className={inputCls} value={exportRes} onChange={(e) => setExportRes(e.target.value as "1080" | "720")}>
                  <option value="720">720×1280 (faster)</option>
                  <option value="1080" disabled={Boolean(me?.user && usage && usage.export1080 === false)}>
                    1080×1920 (full quality{me?.user && usage?.export1080 === false ? " — Creator/Pro" : ""})
                  </option>
                </select>
              </div>
              {me?.user && usage?.export1080 === false && (
                <p className="text-xs text-muted-foreground">
                  1080×1920 is a Creator/Pro feature signed in —{" "}
                  <Link href="/pricing" className="underline">see Pricing</Link>.
                  Local mode (signed out) is unaffected.
                </p>
              )}
              {duration > 90 && <p className="text-sm text-muted-foreground">This video is {duration.toFixed(0)}s — exports are capped at 90s for now. Shorten scenes to export.</p>}
              {exporting ? (
                <>
                  <div className="h-2 overflow-hidden rounded bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${Math.round(exportProgress * 100)}%` }} />
                  </div>
                  <p className="text-sm text-muted-foreground">Rendering in your browser… {Math.round(exportProgress * 100)}% — keep this tab open.</p>
                  <Button size="sm" variant="outline" onClick={() => abortRef.current?.abort()}>Cancel export</Button>
                </>
              ) : (
                <Button className="w-full" disabled={!support.video || project.scenes.length === 0 || duration > 90}
                  onClick={() => runExport(true)}>
                  <Download className="mr-1 h-4 w-4" /> Export MP4{project.voiceover || project.music ? " with audio" : ""}
                </Button>
              )}
              {exportError && (
                <p className="text-sm text-destructive">
                  {exportError}{" "}
                  {/limit|Creator\/Pro/.test(exportError) && (
                    <Link href="/pricing" className="underline">See Pricing</Link>
                  )}
                </p>
              )}
              {offerSilent && !exporting && (
                <Button size="sm" variant="outline" className="w-full" onClick={() => runExport(false)}>
                  Export without audio instead
                </Button>
              )}
              {exported && !exporting && (
                <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                  Exported.{" "}
                  <Link href={`/schedule?project=${project.id}`} className="font-medium underline">
                    Schedule this post
                  </Link>{" "}
                  or upload it now — VidBuilder does not post it for you.
                </div>
              )}
              <p className="text-xs text-muted-foreground">Rendering happens on your device — nothing is uploaded. Longer/full-quality exports take a while on phones.</p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function SceneRow({ scene, index, selected, onSelect, onChange, onDelete, onMove, onUpload }: {
  scene: Scene;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onChange: (s: Scene) => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onUpload: (f: File) => void;
}) {
  return (
    <div className={`space-y-2 rounded-md border p-3 ${selected ? "border-primary" : "border-border"}`} onClick={onSelect}>
      <div className="flex items-center gap-2 text-sm">
        <span className="font-semibold">#{index + 1}</span>
        <span className="text-muted-foreground">{scene.media ? `${scene.media.kind}: ${scene.media.name}` : "no visual yet"}</span>
        <span className="ml-auto flex gap-1">
          <button aria-label="Move up" onClick={(e) => { e.stopPropagation(); onMove(-1); }}>↑</button>
          <button aria-label="Move down" onClick={(e) => { e.stopPropagation(); onMove(1); }}>↓</button>
          <button aria-label="Delete scene" onClick={(e) => { e.stopPropagation(); onDelete(); }}><Trash2 className="h-4 w-4" /></button>
        </span>
      </div>
      <textarea className={`${inputCls} min-h-16`} value={scene.text}
        onChange={(e) => onChange({ ...scene, text: e.target.value })} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1">
          <input type="number" min={0.5} max={30} step={0.1} className="w-20 rounded-md border border-border bg-background px-2 py-1"
            value={scene.durationSec}
            onChange={(e) => onChange({ ...scene, durationSec: Math.max(0.5, Number(e.target.value) || 0.5) })} />
          sec
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1">
          <ImagePlus className="h-4 w-4" /> {scene.media ? "Replace visual" : "Upload image/video"}
          <input type="file" accept="image/*,video/*" className="hidden"
            onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
        </label>
        {scene.media && (
          <button className="underline" onClick={() => onChange({ ...scene, media: undefined })}>remove visual</button>
        )}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={scene.kenBurns} onChange={(e) => onChange({ ...scene, kenBurns: e.target.checked })} />
          Slow zoom
        </label>
        <select className="rounded-md border border-border bg-background px-2 py-1" value={scene.fit}
          onChange={(e) => onChange({ ...scene, fit: e.target.value as Scene["fit"] })}>
          <option value="fill">Fill frame</option>
          <option value="fit">Fit whole image</option>
        </select>
      </div>
    </div>
  );
}
