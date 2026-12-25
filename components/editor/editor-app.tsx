"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clapperboard, Copy, Download, Film, GraduationCap, ImagePlus, Music, Pause, Play,
  Plus, Search, Trash2, Upload, Volume2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import {
  aspectRatioPlatformNote, countWords, defaultOverlay, distributeDurations,
  estimateDurationSec, exportSize, formatTime, normalizeProject, packagingText,
  previewSize, resolveAspectRatio, sceneAtTime, scenesFromScript, totalDurationSec,
} from "@/lib/editor/logic";
import { deleteProject, getMedia, listProjects, putMedia, saveProject } from "@/lib/editor/db";
import { drawFrame, type MediaElement } from "@/lib/editor/draw";
import {
  generateSfxSpec, musicLoopDurationSec, scheduleMusicLoop, scheduleSfx,
  sfxSchedule, volumeLabel,
} from "@/lib/editor/audio-library";
import { exportMp4, exportSupport } from "@/lib/editor/export";
import {
  ASPECT_RATIO_INFO, ASPECT_RATIOS, CAPTION_STYLES, CAPTION_STYLE_IDS,
  DEFAULT_MUSIC_VOLUME, MUSIC_TRACKS, MUSIC_TRACK_IDS, SFX, SFX_IDS, TEMPLATES,
  TRANSITIONS, emptyProject, newId,
  type AspectRatio, type CaptionStyleId, type ExportTier, type MediaRef,
  type MusicTrackId, type OverlayPosition,
  type OverlayStyle, type Project, type Scene, type SfxId, type TemplateId,
  type TransitionId, type WatermarkCorner,
} from "@/lib/editor/types";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import {
  WorkspaceSwitcher, useWorkspaces,
} from "@/components/workspaces/workspace-switcher";
import { applyBrandKit, type WorkspaceRole } from "@/lib/workspaces/brand";
import { AiPanel } from "@/components/editor/ai-panel";
import { OnboardingPanel } from "@/components/onboarding/onboarding-panel";
import { sampleProject } from "@/lib/onboarding/logic";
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
  const [exportRes, setExportRes] = useState<ExportTier>("720");
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState("");
  const [offerSilent, setOfferSilent] = useState(false);
  const [me, setMe] = useState<MeState | null>(null);
  const [cloudProjects, setCloudProjects] = useState<{ id: string; title: string; updatedAt: string }[]>([]);
  const [cloudId, setCloudId] = useState<string | null>(null);
  /** Role in the workspace the open cloud project belongs to (null =
   * personal). Viewers edit locally only — nothing syncs back. */
  const [cloudRole, setCloudRole] = useState<WorkspaceRole | null>(null);
  const cloudRoleRef = useRef<WorkspaceRole | null>(null);
  useEffect(() => { cloudRoleRef.current = cloudRole; }, [cloudRole]);
  const [syncStatus, setSyncStatus] = useState("");
  const [exported, setExported] = useState(false);
  const [dueCount, setDueCount] = useState(0);
  /** Increments when a help/empty-state entry asks to (re)open the guide. */
  const [onboardingSignal, setOnboardingSignal] = useState(0);
  /** Library audition currently playing: "music:<id>" or "sfx:<id>". */
  const [audition, setAudition] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ exportsToday: number; maxExportsPerDay: number; projects: number; maxProjects: number; storageBytes: number; maxStorageBytes: number; planName?: string; export1080?: boolean; templates?: string[] } | null>(null);
  const ws = useWorkspaces(Boolean(me?.user));
  const activeWorkspace = ws.active;
  const activeWorkspaceRef = useRef(activeWorkspace);
  useEffect(() => { activeWorkspaceRef.current = activeWorkspace; }, [activeWorkspace]);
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
  const audioCtxRef = useRef<AudioContext | null>(null);
  const auditionRef = useRef<{ node: GainNode; timer: ReturnType<typeof setTimeout> } | null>(null);
  const previewSynthRef = useRef<GainNode[] | null>(null);
  const previewMusicGainRef = useRef<GainNode | null>(null);
  const previewSfxGainRef = useRef<GainNode | null>(null);
  useEffect(() => { timeRef.current = time; }, [time]);

  const duration = useMemo(() => (project ? totalDurationSec(project.scenes) : 0), [project]);
  const support = useMemo(() => exportSupport(), []);
  const aspectRatio = resolveAspectRatio(project?.settings.aspectRatio);
  const preview = previewSize(aspectRatio);
  const exportDims = exportSize(aspectRatio, exportRes);

  const refreshList = useCallback(async () => {
    // normalizeProject fills defaults for fields older saved projects lack
    // (transitions, overlays, watermark) without changing their appearance.
    const list = (await listProjects().catch(() => [])).map(normalizeProject);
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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("onboarding") === "1") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOnboardingSignal(1);
      params.delete("onboarding");
      const query = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : ""));
    }
  }, []);

  const refreshCloud = useCallback(async () => {
    const scope = activeWorkspaceRef.current
      ? `?workspaceId=${encodeURIComponent(activeWorkspaceRef.current.id)}` : "";
    const res = await fetch(`/api/projects${scope}`).catch(() => null);
    if (res?.ok) setCloudProjects((await res.json()).projects ?? []);
    const u = await fetch("/api/usage").catch(() => null);
    if (u?.ok) setUsage((await u.json()).usage ?? null);
  }, []);

  // Fetch cloud state once auth resolves and whenever the active
  // workspace changes; refreshCloud only sets state after awaits.
  useEffect(() => { if (me?.user) void refreshCloud(); }, [me?.user, ws.activeId, refreshCloud]);

  const patch = useCallback((fn: (p: Project) => Project) => {
    setProject((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveProject(next).then(refreshList).catch(() => setNotice("Autosave failed — browser storage may be full."));
      }, 500);
      if (cloudIdRef.current && cloudRoleRef.current === "viewer") {
        setSyncStatus("Viewer access — edits stay in this browser and do not sync to the workspace.");
      } else if (cloudIdRef.current) {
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

  // ---- built-in music/SFX synth (preview + audition) ----
  const ensureAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === "undefined" || !("AudioContext" in window)) return null;
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
    void audioCtxRef.current.resume().catch(() => undefined);
    return audioCtxRef.current;
  }, []);

  const stopAudition = useCallback(() => {
    if (auditionRef.current) {
      clearTimeout(auditionRef.current.timer);
      try { auditionRef.current.node.disconnect(); } catch { /* already gone */ }
      auditionRef.current = null;
    }
    setAudition(null);
  }, []);

  const stopPreviewSynth = useCallback(() => {
    previewSynthRef.current?.forEach((node) => {
      try { node.disconnect(); } catch { /* already gone */ }
    });
    previewSynthRef.current = null;
    previewMusicGainRef.current = null;
    previewSfxGainRef.current = null;
  }, []);

  /** Schedule library music + scene SFX for preview from startAt, at the
   *  same gains the export mix uses. Uploaded music keeps the <audio> path. */
  const startPreviewSynth = useCallback((startAt: number, proj: Project | null = project) => {
    stopPreviewSynth();
    if (!proj) return;
    const total = totalDurationSec(proj.scenes);
    const trackId = proj.music ? undefined : proj.libraryMusicId;
    const hits = sfxSchedule(proj.scenes).filter((h) => h.startSec >= startAt - 0.001);
    if (!trackId && hits.length === 0) return;
    const ctx = ensureAudioCtx();
    if (!ctx) {
      setNotice("This browser has no WebAudio, so built-in music/SFX cannot preview here. They still render into the export on a browser with WebAudio + AAC.");
      return;
    }
    const t0 = ctx.currentTime + 0.05;
    const nodes: GainNode[] = [];
    if (trackId) {
      const gain = scheduleMusicLoop(ctx, ctx.destination, trackId, {
        startAt: t0, durationSec: Math.max(0, total - startAt),
        gain: proj.settings.musicVolume, offsetSec: startAt,
      });
      previewMusicGainRef.current = gain;
      nodes.push(gain);
    }
    if (hits.length) {
      const sfxMaster = ctx.createGain();
      sfxMaster.gain.value = proj.settings.sfxVolume;
      sfxMaster.connect(ctx.destination);
      previewSfxGainRef.current = sfxMaster;
      nodes.push(sfxMaster);
      for (const hit of hits) {
        scheduleSfx(ctx, sfxMaster, hit.sfxId, {
          startAt: t0 + Math.max(0, hit.startSec - startAt), gain: 1,
        });
      }
    }
    previewSynthRef.current = nodes;
  }, [project, ensureAudioCtx, stopPreviewSynth]);

  const pausePlayback = () => {
    setPlaying(false);
    voiceRef.current?.pause();
    musicRef.current?.pause();
    stopPreviewSynth();
  };

  const auditionMusic = (id: MusicTrackId) => {
    const key = `music:${id}`;
    if (audition === key) { stopAudition(); return; }
    stopAudition();
    if (playing) pausePlayback();
    const ctx = ensureAudioCtx();
    if (!ctx) { setNotice("This browser has no WebAudio, so the built-in music cannot preview here."); return; }
    const loopSec = musicLoopDurationSec(id);
    const node = scheduleMusicLoop(ctx, ctx.destination, id, {
      startAt: ctx.currentTime + 0.05, durationSec: loopSec * 2,
      gain: project?.settings.musicVolume ?? DEFAULT_MUSIC_VOLUME,
    });
    auditionRef.current = { node, timer: setTimeout(stopAudition, loopSec * 2 * 1000) };
    setAudition(key);
  };

  const auditionSfx = (id: SfxId) => {
    const key = `sfx:${id}`;
    if (audition === key) { stopAudition(); return; }
    stopAudition();
    if (playing) pausePlayback();
    const ctx = ensureAudioCtx();
    if (!ctx) { setNotice("This browser has no WebAudio, so sound effects cannot preview here."); return; }
    const node = scheduleSfx(ctx, ctx.destination, id, {
      startAt: ctx.currentTime + 0.05,
      gain: project?.settings.sfxVolume ?? DEFAULT_MUSIC_VOLUME,
    });
    auditionRef.current = {
      node,
      timer: setTimeout(stopAudition, generateSfxSpec(id).durationSec * 1000 + 100),
    };
    setAudition(key);
  };

  // Live volume: sliders move preview gains immediately, like the export mix.
  useEffect(() => {
    if (musicRef.current) musicRef.current.volume = project?.settings.musicVolume ?? DEFAULT_MUSIC_VOLUME;
    if (previewMusicGainRef.current && project) previewMusicGainRef.current.gain.value = project.settings.musicVolume;
  }, [project?.settings.musicVolume, project]);
  useEffect(() => {
    if (previewSfxGainRef.current && project) previewSfxGainRef.current.gain.value = project.settings.sfxVolume;
  }, [project?.settings.sfxVolume, project]);
  useEffect(() => () => { stopAudition(); stopPreviewSynth(); }, [stopAudition, stopPreviewSynth]);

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
    let watermark: MediaElement | null = null;
    if (project.watermark) {
      const ref = project.watermark;
      if (!mediaCache.current.has(ref.mediaId)) {
        mediaCache.current.set(ref.mediaId, await loadMediaElement(ref));
      }
      watermark = mediaCache.current.get(ref.mediaId) ?? null;
    }
    drawFrame(ctx, canvas.width, canvas.height, project,
      at ? project.scenes[at.index] : null, at?.progress ?? 0, media,
      duration ? t / duration : 0, watermark);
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
        stopPreviewSynth();
        return;
      }
      setTime(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration, stopPreviewSynth]);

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
      pausePlayback();
    } else {
      stopAudition();
      const startAt = time >= duration ? 0 : time;
      setTime(startAt);
      if (voiceRef.current?.src) { voiceRef.current.currentTime = startAt; voiceRef.current.play().catch(() => undefined); }
      if (musicRef.current?.src) {
        musicRef.current.currentTime = startAt;
        musicRef.current.volume = project.settings.musicVolume;
        musicRef.current.play().catch(() => undefined);
      }
      startPreviewSynth(startAt);
      setPlaying(true);
    }
  };

  // ---- project actions ----
  const createProject = async () => {
    stopAudition();
    pausePlayback();
    // New projects in a workspace start from its brand kit (logo →
    // watermark, colours → accent, default template/caption style).
    const p = activeWorkspace
      ? applyBrandKit(emptyProject(), activeWorkspace.brandKit)
      : emptyProject();
    await saveProject(p);
    await refreshList();
    setProject(p);
    setCloudId(null);
    setCloudRole(null);
    setSyncStatus(activeWorkspace
      ? `New project with the ${activeWorkspace.name} brand kit applied. Save it to the workspace cloud to share it.`
      : "");
    setTime(0);
  };

  /** Onboarding sample: reopen the existing sample if it is still in
   * this browser, otherwise create a fresh editable copy. Local only —
   * saving it to cloud/workspace stays the user's explicit choice. */
  const openSampleProject = async (sampleProjectId: string | null): Promise<string> => {
    stopAudition();
    pausePlayback();
    const existing = sampleProjectId
      ? projects.find((p) => p.id === sampleProjectId)
      : undefined;
    const sample = existing ?? sampleProject();
    if (!existing) {
      await saveProject(sample);
      await refreshList();
    }
    setProject(sample);
    setCloudId(null);
    setCloudRole(null);
    setSyncStatus("");
    setTime(0);
    setSelectedScene(0);
    setNotice("Sample project open — edit the script to make it yours, add a voice or visuals, then export. Delete it any time.");
    return sample.id;
  };

  const duplicateProject = async (p: Project) => {
    const copy: Project = normalizeProject({ ...structuredClone(p), id: newId(), title: `${p.title} (copy)`, createdAt: Date.now() });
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
      body: JSON.stringify({ data: project, workspaceId: activeWorkspace?.id }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok) {
      setCloudId(data.project.id);
      setCloudRole(activeWorkspace?.role ?? null);
      setSyncStatus(activeWorkspace
        ? `Saved to the ${activeWorkspace.name} workspace — editors can now open and edit it. Your local copy stays untouched.`
        : "Saved to cloud — edits now sync automatically. Your local copy stays untouched.");
      refreshCloud();
    } else {
      setSyncStatus(`Cloud save failed: ${data.error ?? "network error"} (local copy is safe)`);
    }
  };

  const openCloudProject = async (id: string) => {
    const res = await fetch(`/api/projects/${id}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) { setNotice(data.error ?? "Could not open that cloud project."); return; }
    stopAudition();
    pausePlayback();
    const p = normalizeProject(data.project.data as Project);
    await saveProject(p); // local copy too — never deletes local data
    await refreshList();
    mediaCache.current.clear();
    setProject(p);
    setCloudId(id);
    const role = data.project.workspaceId && activeWorkspace
      && activeWorkspace.id === data.project.workspaceId
      ? activeWorkspace.role : null;
    setCloudRole(role);
    setTime(0);
    setSelectedScene(0);
    setSyncStatus(role === "viewer"
      ? "Opened from the workspace with viewer access — read-only. Edits stay in this browser and do not sync back."
      : "Opened from cloud — edits sync automatically.");
  };

  const removeCloudProject = async (id: string, title: string) => {
    if (!window.confirm(`Delete cloud project "${title}"? Local copies in this browser are not deleted.`)) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" }).catch(() => null);
    if (cloudId === id) { setCloudId(null); setCloudRole(null); setSyncStatus("Cloud copy deleted — this project is local-only now."); }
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
    if (me?.user && me.storageConfigured && activeWorkspace?.role === "viewer") {
      setNotice("Viewer access — the file is saved in this browser only and is not uploaded to the workspace.");
    } else if (me?.user && me.storageConfigured) {
      try {
        const presign = await fetch("/api/media/presign", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mime: file.type, sizeBytes: file.size, projectId: cloudIdRef.current ?? undefined, workspaceId: activeWorkspace?.id, licence: { name: file.name } }),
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
    if (!ref || !project) return;
    stopAudition();
    // First music on the project starts at half the voice level (-6.0 dB);
    // replacing music keeps the level the user already chose.
    const firstMusic = !project.music && !project.libraryMusicId;
    const next: Project = {
      ...project, music: ref, libraryMusicId: undefined,
      settings: firstMusic
        ? { ...project.settings, musicVolume: DEFAULT_MUSIC_VOLUME }
        : project.settings,
    };
    patch(() => next);
    if (playing) startPreviewSynth(timeRef.current, next);
  };

  const selectLibraryMusic = (id: MusicTrackId) => {
    if (!project) return;
    stopAudition();
    const firstMusic = !project.music && !project.libraryMusicId;
    const next: Project = {
      ...project, music: undefined, libraryMusicId: id,
      settings: firstMusic
        ? { ...project.settings, musicVolume: DEFAULT_MUSIC_VOLUME }
        : project.settings,
    };
    patch(() => next);
    if (playing) startPreviewSynth(timeRef.current, next);
    setNotice(`"${MUSIC_TRACKS[id].name}" is now the project music${firstMusic ? ", at half the voice level (-6.0 dB) — adjust with the volume slider" : ""}. It is generated in your browser and free to use in your videos.`);
  };

  const removeMusic = () => {
    if (!project) return;
    const next: Project = { ...project, music: undefined, libraryMusicId: undefined };
    patch(() => next);
    if (playing) startPreviewSynth(timeRef.current, next);
  };

  const onWatermark = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setNotice("Logo/watermark must be an image file (PNG with transparency works best).");
      return;
    }
    const ref = await storeUpload(file, "image");
    if (!ref) return;
    mediaCache.current.delete(ref.mediaId);
    patch((p) => ({ ...p, watermark: ref }));
    // Honest check: some images (e.g. dimension-less SVG) can't be drawn.
    const el = await loadMediaElement(ref);
    mediaCache.current.set(ref.mediaId, el);
    if (!el) {
      setNotice("That logo image could not be read for drawing — try a PNG or JPG. It is saved with the project but will not appear in preview or export.");
    } else if (!me?.user || !me.storageConfigured || ref.cloudAssetId) {
      // Otherwise storeUpload already reported the cloud result; keep it.
      setNotice("Logo added — it appears in the preview and the exported MP4.");
    }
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
      const check = await fetch(`/api/exports/check?resolution=${exportDims.resolution}`).catch(() => null);
      if (check?.ok) {
        const quota = await check.json();
        if (!quota.allowed) {
          setExportError(quota.reason === "1080-requires-paid-plan"
            ? `${exportSize(aspectRatio, "1080").label} (1080-tier) export is a Creator/Pro feature for signed-in users. Export at ${exportSize(aspectRatio, "720").label}, upgrade (see Pricing), or sign out to export in local mode.`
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
        width: exportDims.width,
        height: exportDims.height,
        fps: 30,
        includeAudio,
        loadSceneMedia: async (i) => {
          const ref = project.scenes[i].media;
          return ref ? loadMediaElement(ref) : null;
        },
        loadWatermark: async () =>
          project.watermark ? loadMediaElement(project.watermark) : null,
        seekVideo,
        voiceoverBlob,
        musicBlob,
        libraryMusicId: project.music ? undefined : project.libraryMusicId,
        musicVolume: project.settings.musicVolume,
        sfxVolume: project.settings.sfxVolume,
        onProgress: setExportProgress,
        signal: controller.signal,
      });
      downloadBlob(blob, `${project.title.replace(/[^\w-]+/g, "-") || "vidbuilder"}.mp4`);
      if (me?.user) {
        fetch("/api/exports", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: cloudIdRef.current ?? undefined, resolution: exportDims.resolution }),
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

  if (loading) return <LoadingSkeleton label="Loading your projects…" className="mx-auto w-full max-w-6xl px-4 py-6" />;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <audio ref={voiceRef} className="hidden" />
      <audio ref={musicRef} className="hidden" />
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:gap-3">
        <Clapperboard className="h-5 w-5 shrink-0 text-[#38BDF8] sm:h-6 sm:w-6" />
        <h1 className="min-w-0 text-lg font-bold sm:text-xl">VidBuilder Editor{" "}
          <span className="block break-all text-xs font-medium text-muted-foreground sm:inline sm:text-sm">
            {me?.user ? `signed in as ${me.user.email}` : "free local beta"}
          </span>
        </h1>
        <span className="ml-auto flex flex-wrap justify-end gap-1.5 sm:gap-2">
          <Button size="sm" variant="outline" className="px-2 text-[13px] sm:px-3 sm:text-sm"
            onClick={() => setOnboardingSignal((n) => n + 1)}>
            <GraduationCap className="mr-1 h-4 w-4" /> Guide
          </Button>
          <Button asChild size="sm" variant="outline" className="px-2 text-[13px] sm:px-3 sm:text-sm">
            <Link href="/schedule">Schedule{dueCount ? ` (${dueCount} due)` : ""}</Link>
          </Button>
          <Button size="sm" className="px-2 text-[13px] sm:px-3 sm:text-sm" onClick={createProject}>
            <Plus className="mr-1 h-4 w-4" /> New project
          </Button>
        </span>
      </div>

      {/* Persistent local-storage + backup notice (never dismissible). */}
      <p role="note" className="mb-4 rounded-md border border-border bg-card px-3 py-2 text-sm leading-6 text-muted-foreground">
        <strong className="text-foreground">Saved on this device:</strong>{" "}
        local projects and media live in this browser unless you save them
        to the cloud. Clearing site data, switching browsers or losing the
        device can delete them — export finished MP4s and keep a backup copy
        somewhere safe.
      </p>

      {notice && (
        <div className="vb-toast mb-4 flex items-start justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          <span>{notice}</span>
          <button aria-label="Dismiss" onClick={() => setNotice("")}><X className="h-4 w-4" /></button>
        </div>
      )}

      <OnboardingPanel
        project={project}
        exported={exported}
        hasProjects={projects.length > 0}
        loading={loading}
        userId={me?.user?.id ?? null}
        openSignal={onboardingSignal}
        onOpenSample={openSampleProject}
      />

      {/* Account / cloud */}
      <div className="mb-4 rounded-lg border border-border p-3 text-sm">
        {!me?.cloudConfigured ? (
          <span className="text-muted-foreground">Local mode: projects and media save in this browser only. Cloud sign-in is not available right now.</span>
        ) : !me.user ? (
          <span className="text-muted-foreground">
            Local mode: projects save in this browser.{" "}
            <Link href="/login?next=/editor" className="vb-link underline underline-offset-4">Sign in</Link> to sync projects to the cloud
            {me.inviteOnly ? " (invite-only beta)" : ""}.
          </span>
        ) : (
          <div className="space-y-2">
            <WorkspaceSwitcher
              workspaces={ws.workspaces}
              activeId={ws.activeId}
              onChange={(id) => {
                ws.select(id);
                setCloudId(null);
                setCloudRole(null);
                setSyncStatus(id
                  ? "Workspace active — cloud projects below are shared with the team. New projects start from its brand kit."
                  : "Personal workspace — cloud projects below are private to you.");
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{activeWorkspace ? `${activeWorkspace.name} projects` : "Cloud projects"}</span>
              {activeWorkspace && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                  {activeWorkspace.role}{activeWorkspace.role === "viewer" ? " (read-only)" : ""}
                </span>
              )}
              {usage?.planName && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                  {usage.planName} plan
                </span>
              )}
              <Link href="/billing" className="vb-link text-xs underline underline-offset-4">Billing</Link>
              {usage?.planName === "Free" && me.billingConfigured && (
                <Link href="/pricing" className="vb-link text-xs underline underline-offset-4">Upgrade</Link>
              )}
              {activeWorkspace ? (
                <span className="text-muted-foreground">
                  {activeWorkspace.projectCount}{activeWorkspace.maxProjects ? `/${activeWorkspace.maxProjects}` : ""} workspace projects · {activeWorkspace.memberCount}/{activeWorkspace.seatLimit} seats · quotas follow the owner&apos;s{activeWorkspace.ownerPlanName ? ` ${activeWorkspace.ownerPlanName}` : ""} plan
                </span>
              ) : usage && (
                <span className="text-muted-foreground">
                  {usage.projects}/{usage.maxProjects} projects · {usage.exportsToday}/{usage.maxExportsPerDay} exports today · {(usage.storageBytes / 1048576).toFixed(1)}/{(usage.maxStorageBytes / 1048576).toFixed(0)} MB storage
                </span>
              )}
              {project && !cloudId && activeWorkspace?.role !== "viewer" && (
                <Button size="sm" variant="outline" className="ml-auto" onClick={uploadCurrentToCloud}>
                  <Upload className="mr-1 h-4 w-4" /> {activeWorkspace ? "Save current project to workspace" : "Save current project to cloud"}
                </Button>
              )}
              {project && !cloudId && activeWorkspace?.role === "viewer" && (
                <span className="ml-auto text-muted-foreground">Viewer access — you cannot add projects to this workspace.</span>
              )}
              {cloudId && <span className="ml-auto text-muted-foreground">Current project is cloud-synced</span>}
            </div>
            {syncStatus && <p className="text-muted-foreground">{syncStatus}</p>}
            <div className="flex flex-wrap gap-2">
              {cloudProjects.length === 0 && <span className="text-muted-foreground">{activeWorkspace ? "No shared projects in this workspace yet." : "No cloud projects yet — save the current one to start syncing."} Local projects are never deleted automatically.</span>}
              {cloudProjects.map((p) => (
                <span key={p.id} className={`flex items-center gap-1 rounded-md border px-2 py-1 ${cloudId === p.id ? "border-primary" : "border-border"}`}>
                  <button className="max-w-40 truncate font-medium" onClick={() => openCloudProject(p.id)}>{p.title}</button>
                  {activeWorkspace?.role !== "viewer" && (
                    <button aria-label="Delete cloud project" onClick={() => removeCloudProject(p.id, p.title)}><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </span>
              ))}
            </div>
            {!me.storageConfigured && (
              <p className="text-muted-foreground">Cloud media storage is not available yet — project data syncs, but media files stay in this browser.</p>
            )}
          </div>
        )}
      </div>

      {/* Project list */}
      <div className="mb-6 flex gap-2 overflow-x-auto pb-1">
        {projects.length === 0 && (
          <p className="text-sm text-muted-foreground">No projects yet.</p>
        )}
        {projects.map((p) => (
          <div key={p.id} className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 ${project?.id === p.id ? "border-primary" : "border-border"}`}>
            <button className="max-w-40 truncate text-sm font-medium" onClick={() => { stopAudition(); stopPreviewSynth(); setPlaying(false); setProject(p); setCloudId(null); setCloudRole(null); setSyncStatus(""); setTime(0); setSelectedScene(0); }}>
              {p.title}
            </button>
            <button aria-label="Duplicate" onClick={() => duplicateProject(p)}><Copy className="h-3.5 w-3.5" /></button>
            <button aria-label="Delete" onClick={() => removeProject(p)}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>

      {!project ? (
        <div className="vb-panel space-y-4 rounded-lg border border-dashed border-border p-6 text-left text-muted-foreground sm:p-10">
          <div className="max-w-xl space-y-2">
            <h2 className="text-lg font-semibold text-foreground">Start your first short</h2>
            <p className="leading-6">
              Everything stays on this device — no account needed. Pick one
              of these two ways to begin:
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setOnboardingSignal((n) => n + 1)}>
              <GraduationCap className="mr-1 h-4 w-4" /> Guided sample project
            </Button>
            <Button variant="outline" onClick={createProject}>
              <Plus className="mr-1 h-4 w-4" /> New blank project
            </Button>
          </div>
          <p className="text-sm leading-6">
            The guided sample is fully editable and takes you to a first
            export in 3 steps. A blank project starts empty, for your own script.
          </p>
        </div>
      ) : (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-6">
            {/* Script */}
            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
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
            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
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
                {(project.music || project.libraryMusicId) && (
                  <>
                    <span className="text-muted-foreground">
                      {project.music ? project.music.name : `${MUSIC_TRACKS[project.libraryMusicId!].name} (built-in)`}
                    </span>
                    <button className="vb-link underline underline-offset-4" onClick={removeMusic}>remove</button>
                  </>
                )}
              </div>
              {(project.music || project.libraryMusicId) && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Volume2 className="h-4 w-4" />
                  <span className="text-muted-foreground">Music volume</span>
                  <input type="range" min={0} max={1} step={0.01} value={project.settings.musicVolume}
                    aria-label="Music volume"
                    onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, musicVolume: Number(e.target.value) } }))} />
                  <span className="text-xs text-muted-foreground">{volumeLabel(project.settings.musicVolume)}</span>
                  {Math.abs(project.settings.musicVolume - DEFAULT_MUSIC_VOLUME) > 0.005 && (
                    <button className="text-xs underline"
                      onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, musicVolume: DEFAULT_MUSIC_VOLUME } }))}>
                      reset to half voice (-6.0 dB)
                    </button>
                  )}
                </div>
              )}
              <div className="space-y-2">
                <p className="text-sm font-medium">Built-in music <span className="font-normal text-muted-foreground">(generated in your browser — free to use in your videos, no credit required)</span></p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {MUSIC_TRACK_IDS.map((id) => {
                    const selected = !project.music && project.libraryMusicId === id;
                    const previewing = audition === `music:${id}`;
                    return (
                      <div key={id} className={`vb-card rounded-md border p-3 ${selected ? "border-primary" : "border-border"}`}>
                        <p className="text-sm font-medium">{MUSIC_TRACKS[id].name}
                          <span className="ml-2 text-xs font-normal text-muted-foreground">{MUSIC_TRACKS[id].bpm} BPM loop</span>
                          {selected && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">Project music</span>}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{MUSIC_TRACKS[id].blurb}</p>
                        <div className="mt-2 flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => auditionMusic(id)}>
                            {previewing ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
                            {previewing ? "Stop" : "Preview"}
                          </Button>
                          <Button size="sm" variant={selected ? "outline" : "default"} disabled={selected}
                            onClick={() => selectLibraryMusic(id)}>
                            {selected ? "Selected" : "Use this track"}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">
                  Preview plays the loop twice at the music volume above. Music defaults to half the
                  voice level (-6.0 dB) with a fixed gain — no ducking or compression — in preview and export.
                  Uploaded music replaces a built-in track and vice versa; for uploads, make sure you have
                  the rights to use the file on the platform you post to.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Volume2 className="h-4 w-4" />
                <span className="text-muted-foreground">Sound-effect volume</span>
                <input type="range" min={0} max={1} step={0.01} value={project.settings.sfxVolume}
                  aria-label="Sound effect volume"
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, sfxVolume: Number(e.target.value) } }))} />
                <span className="text-xs text-muted-foreground">{volumeLabel(project.settings.sfxVolume)}</span>
                {Math.abs(project.settings.sfxVolume - DEFAULT_MUSIC_VOLUME) > 0.005 && (
                  <button className="text-xs underline"
                    onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, sfxVolume: DEFAULT_MUSIC_VOLUME } }))}>
                    reset to half voice (-6.0 dB)
                  </button>
                )}
                <span className="w-full text-xs text-muted-foreground">
                  Per-scene effects ({SFX_IDS.map((id) => SFX[id].name).join(", ")}) are picked on each scene below
                  and play at the scene start in preview and export. Same built-in licence as the music.
                </span>
              </div>
            </section>

            {/* Scenes */}
            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Scenes ({project.scenes.length})</h2>
                <Button size="sm" variant="outline" onClick={() => patch((p) => ({
                  ...p,
                  scenes: [...p.scenes, { id: newId(), text: "New scene.", durationSec: 3, kenBurns: true, fit: "fill" as const, transition: "none" as const }],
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
                  onChange={(next) => {
                    const nextProject = { ...project, scenes: project.scenes.map((s, j) => (j === i ? next : s)) };
                    patch(() => nextProject);
                    if (playing && next.sfx !== scene.sfx) startPreviewSynth(timeRef.current, nextProject);
                  }}
                  onDelete={() => patch((p) => ({ ...p, scenes: p.scenes.filter((_, j) => j !== i) }))}
                  onMove={(dir) => patch((p) => {
                    const scenes = [...p.scenes];
                    const j = i + dir;
                    if (j < 0 || j >= scenes.length) return p;
                    [scenes[i], scenes[j]] = [scenes[j], scenes[i]];
                    return { ...p, scenes };
                  })}
                  onUpload={(f) => onSceneMedia(i, f)}
                  onPreviewSfx={auditionSfx}
                  auditionSfxId={audition?.startsWith("sfx:") ? audition.slice(4) : null}
                  onPreviewTransition={() => {
                    // Jump the preview into this scene's transition window
                    // so the change is visible without scrubbing.
                    const start = project.scenes
                      .slice(0, i)
                      .reduce((sum, s) => sum + Math.max(0, s.durationSec), 0);
                    setTime(start + Math.min(0.2, scene.durationSec / 2));
                  }}
                />
              ))}

              {/* Stock search for selected scene */}
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-sm font-medium">Stock for scene {Math.min(selectedScene + 1, Math.max(1, project.scenes.length))} <span className="font-normal text-muted-foreground">(Pexels, free to use)</span></p>
                <div className="flex flex-wrap gap-2">
                  <input className={`${inputCls} min-w-0 flex-1 basis-40`} placeholder="Search stock, e.g. ocean waves" value={stockQuery}
                    onChange={(e) => setStockQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && searchStock()} />
                  <select className="rounded-md border border-border bg-background px-2 text-sm" value={stockKind}
                    onChange={(e) => setStockKind(e.target.value as "video" | "photo")}>
                    <option value="video">Video</option>
                    <option value="photo">Photo</option>
                  </select>
                  <Button size="sm" onClick={() => searchStock()} disabled={stockBusy || project.scenes.length === 0} title={project.scenes.length === 0 ? "Add a scene first, then search stock for it." : undefined}>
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
                        <img src={r.thumb} alt={r.author ? `Stock by ${r.author}` : "Stock result"} className="w-full object-cover" style={{ aspectRatio: `${preview.width} / ${preview.height}` }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Packaging */}
            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Packaging</h2>
              <p className="text-xs text-muted-foreground">
                {aspectRatioPlatformNote(aspectRatio)} The packaging download includes this note;
                VidBuilder does not post it for you.
              </p>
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
          <div className="min-w-0 space-y-4">
            <div className="overflow-hidden rounded-lg border border-border bg-[#111111]">
              <canvas ref={canvasRef} width={preview.width} height={preview.height}
                className="w-full" style={{ aspectRatio: `${preview.width} / ${preview.height}` }} />
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={togglePlay} disabled={duration === 0}
                aria-label={playing ? "Pause preview" : "Play preview"}
                title={duration === 0 ? "Add a scene to preview your video." : undefined}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <input type="range" min={0} max={Math.max(duration, 0.01)} step={0.05} value={Math.min(time, duration)}
                className="min-w-0 flex-1"
                aria-label="Preview position"
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setTime(t);
                  if (voiceRef.current?.src) voiceRef.current.currentTime = t;
                  if (musicRef.current?.src) musicRef.current.currentTime = t;
                }}
                onPointerUp={() => { if (playing) startPreviewSynth(timeRef.current); }}
                onKeyUp={() => { if (playing) startPreviewSynth(timeRef.current); }} />
              <span className="shrink-0 text-xs text-muted-foreground">{formatTime(time)} / {formatTime(duration)}</span>
              {duration === 0 && <span className="text-xs text-muted-foreground">Add a scene to preview.</span>}
            </div>

            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Aspect ratio</h2>
              <div className="grid gap-2 sm:grid-cols-3">
                {ASPECT_RATIOS.map((id) => (
                  <button key={id}
                    className={`rounded-md border p-3 text-left ${aspectRatio === id ? "border-primary" : "border-border"}`}
                    onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, aspectRatio: id as AspectRatio } }))}>
                    <span className="font-medium">{ASPECT_RATIO_INFO[id].name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {exportSize(id, "720").label} / {exportSize(id, "1080").label}
                    </span>
                    <span className="block text-xs text-muted-foreground">{ASPECT_RATIO_INFO[id].blurb}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {aspectRatioPlatformNote(aspectRatio)} Preview, captions, templates, overlays and
                watermark reflow to the frame; scene media fills or fits as set per scene.
              </p>
            </section>

            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Template & captions</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(TEMPLATES) as TemplateId[]).map((id) => {
                  const locked = Boolean(me?.user && usage?.templates && !usage.templates.includes(id));
                  return (
                  <button key={id} disabled={locked} title={locked ? "This template is on Creator/Pro for signed-in users." : undefined}
                    className={`rounded-md border p-3 text-left ${project.settings.template === id ? "border-primary" : "border-border"} ${locked ? "opacity-60" : ""}`}
                    onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, template: id, captionPosition: TEMPLATES[id].captionPosition, captionStyle: TEMPLATES[id].captionStyle } }))}>
                    <span className="font-medium" style={{ color: TEMPLATES[id].accent }}>{TEMPLATES[id].name}</span>
                    {locked && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">Creator/Pro</span>}
                    <span className="block text-xs text-muted-foreground">{TEMPLATES[id].blurb}</span>
                  </button>
                  );
                })}
                {me?.user && usage?.templates && usage.templates.length < Object.keys(TEMPLATES).length && (
                  <p className="text-xs text-muted-foreground">
                    More templates are on Creator/Pro for signed-in users —{" "}
                    <Link href="/pricing" className="vb-link underline underline-offset-4">see Pricing</Link>.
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
                <label className={labelCls}>Caption style</label>
                <select className={inputCls} value={project.settings.captionStyle}
                  onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, captionStyle: e.target.value as CaptionStyleId } }))}>
                  {CAPTION_STYLE_IDS.map((id) => (
                    <option key={id} value={id}>{CAPTION_STYLES[id].name}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {CAPTION_STYLES[project.settings.captionStyle].blurb}
                  {project.settings.captionStyle === "minimal" && " Word highlight does not apply to Minimal."}
                </p>
              </div>
              <div>
                <label className={labelCls}>Accent colour</label>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="color" aria-label="Accent colour"
                    value={project.settings.accentColor ?? TEMPLATES[project.settings.template].accent}
                    onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, accentColor: e.target.value } }))} />
                  <span className="text-muted-foreground">
                    {project.settings.accentColor
                      ? `${project.settings.accentColor} (brand/custom override)`
                      : "Template accent"}
                  </span>
                  {project.settings.accentColor && (
                    <button className="vb-link underline underline-offset-4"
                      onClick={() => patch((p) => ({ ...p, settings: { ...p.settings, accentColor: undefined } }))}>
                      use template accent
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Drives template chrome, caption highlight and overlays in preview and export.
                  Workspace brand kits set this on new projects.
                </p>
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

            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <h2 className="font-semibold">Logo / watermark</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-3 py-2">
                  <ImagePlus className="h-4 w-4" /> {project.watermark ? "Replace logo" : "Upload logo"}
                  <input type="file" accept="image/*" className="hidden"
                    onChange={(e) => e.target.files?.[0] && onWatermark(e.target.files[0])} />
                </label>
                {project.watermark && (
                  <>
                    <span className="max-w-40 truncate text-muted-foreground">{project.watermark.name}</span>
                    <button className="vb-link underline underline-offset-4" onClick={() => patch((p) => ({ ...p, watermark: undefined }))}>remove</button>
                  </>
                )}
              </div>
              {project.watermark ? (
                <>
                  <div>
                    <label className={labelCls}>Corner</label>
                    <select className={inputCls} value={project.settings.watermarkCorner}
                      onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, watermarkCorner: e.target.value as WatermarkCorner } }))}>
                      <option value="top-left">Top left</option>
                      <option value="top-right">Top right</option>
                      <option value="bottom-left">Bottom left</option>
                      <option value="bottom-right">Bottom right</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Opacity ({Math.round(project.settings.watermarkOpacity * 100)}%)</label>
                    <input type="range" min={0} max={1} step={0.05} className="w-full" value={project.settings.watermarkOpacity}
                      onChange={(e) => patch((p) => ({ ...p, settings: { ...p.settings, watermarkOpacity: Number(e.target.value) } }))} />
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Optional. A PNG with transparency works best. Stored like other project media and drawn into the exported MP4.</p>
              )}
            </section>

            <section className="vb-panel space-y-3 rounded-lg border border-border p-4">
              <h2 className="flex items-center gap-2 font-semibold"><Film className="h-4 w-4" /> Export MP4</h2>
              {!support.video && <p className="text-sm text-muted-foreground">{support.reason}</p>}
              <div>
                <label className={labelCls}>Resolution</label>
                <select className={inputCls} value={exportRes} onChange={(e) => setExportRes(e.target.value as ExportTier)}>
                  <option value="720">{exportSize(aspectRatio, "720").label} (720 tier, faster)</option>
                  <option value="1080" disabled={Boolean(me?.user && usage && usage.export1080 === false)}>
                    {exportSize(aspectRatio, "1080").label} (1080 tier, full quality{me?.user && usage?.export1080 === false ? " — Creator/Pro" : ""})
                  </option>
                </select>
              </div>
              {me?.user && usage?.export1080 === false && (
                <p className="text-xs text-muted-foreground">
                  The 1080 tier ({exportSize(aspectRatio, "1080").label}) is a Creator/Pro feature signed in —{" "}
                  <Link href="/pricing" className="vb-link underline underline-offset-4">see Pricing</Link>.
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
                  title={!support.video ? support.reason : project.scenes.length === 0 ? "Add at least one scene to export." : duration > 90 ? "Exports are capped at 90 seconds — shorten scenes to export." : undefined}
                  onClick={() => runExport(true)}>
                  <Download className="mr-1 h-4 w-4" /> Export MP4{project.voiceover || project.music || project.libraryMusicId || project.scenes.some((sc) => sc.sfx) ? " with audio" : ""}
                </Button>
              )}
              {exportError && (
                <p className="text-sm text-destructive">
                  {exportError}{" "}
                  {/limit|Creator\/Pro/.test(exportError) && (
                    <Link href="/pricing" className="vb-link underline underline-offset-4">See Pricing</Link>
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
              {project.scenes.length === 0 && (
                <p className="text-xs text-muted-foreground">Export is turned off until you add at least one scene.</p>
              )}
              <p className="text-xs leading-5 text-muted-foreground">Rendering happens on your device — nothing is uploaded. Longer/full-quality exports take a while on phones. Keep the exported MP4 as your backup.</p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function SceneRow({ scene, index, selected, onSelect, onChange, onDelete, onMove, onUpload, onPreviewTransition, onPreviewSfx, auditionSfxId }: {
  scene: Scene;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onChange: (s: Scene) => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onUpload: (f: File) => void;
  onPreviewTransition: () => void;
  onPreviewSfx: (id: SfxId) => void;
  auditionSfxId: string | null;
}) {
  const overlay = scene.overlay ?? defaultOverlay();
  const patchOverlay = (next: Partial<typeof overlay>) =>
    onChange({ ...scene, overlay: { ...overlay, ...next } });
  return (
    <div className={`vb-panel space-y-2 rounded-md border p-3 ${selected ? "border-primary" : "border-border"}`} style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }} onClick={onSelect}>
      <div className="flex items-center gap-2 text-sm">
        <span className="font-semibold">#{index + 1}</span>
        <span className="min-w-0 break-all text-muted-foreground">{scene.media ? `${scene.media.kind}: ${scene.media.name}` : "no visual yet"}</span>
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
          <button className="vb-link underline underline-offset-4" onClick={() => onChange({ ...scene, media: undefined })}>remove visual</button>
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
        <label className="flex items-center gap-1">
          Sound effect
          <select className="rounded-md border border-border bg-background px-2 py-1" value={scene.sfx ?? ""}
            aria-label="Scene sound effect"
            onChange={(e) => {
              const id = e.target.value as SfxId | "";
              onChange({ ...scene, sfx: id || undefined });
              if (id) onPreviewSfx(id);
            }}>
            <option value="">None</option>
            {SFX_IDS.map((id) => (
              <option key={id} value={id}>{SFX[id].name}</option>
            ))}
          </select>
          {scene.sfx && (
            <button type="button" className="vb-link underline underline-offset-4" onClick={() => onPreviewSfx(scene.sfx!)}>
              {auditionSfxId === scene.sfx ? "stop" : "preview"}
            </button>
          )}
        </label>
        <label className="flex items-center gap-1">
          Transition in
          <select className="rounded-md border border-border bg-background px-2 py-1" value={scene.transition ?? "none"}
            onChange={(e) => {
              onChange({ ...scene, transition: e.target.value as TransitionId });
              onPreviewTransition();
            }}>
            {(Object.keys(TRANSITIONS) as TransitionId[]).map((id) => (
              <option key={id} value={id}>{TRANSITIONS[id].name}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          className="min-w-0 flex-1 basis-full rounded-md border border-border bg-background px-2 py-1 sm:basis-48"
          placeholder="Title / lower-third text (optional)"
          maxLength={120}
          value={overlay.text}
          onChange={(e) => patchOverlay({ text: e.target.value })}
        />
        <select aria-label="Overlay position" className="rounded-md border border-border bg-background px-2 py-1"
          value={overlay.position}
          onChange={(e) => patchOverlay({ position: e.target.value as OverlayPosition })}>
          <option value="lower-third">Lower third</option>
          <option value="top">Top</option>
          <option value="center">Center</option>
        </select>
        <select aria-label="Overlay style" className="rounded-md border border-border bg-background px-2 py-1"
          value={overlay.style}
          onChange={(e) => patchOverlay({ style: e.target.value as OverlayStyle })}>
          <option value="banner">Banner</option>
          <option value="accent">Accent</option>
          <option value="minimal">Minimal</option>
        </select>
        {scene.overlay?.text && (
          <button className="vb-link underline underline-offset-4" onClick={() => onChange({ ...scene, overlay: undefined })}>clear overlay</button>
        )}
      </div>
    </div>
  );
}
