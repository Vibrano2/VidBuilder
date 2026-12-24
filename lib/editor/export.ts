import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { drawFrame, type MediaElement } from "./draw";
import { sceneAtTime, totalDurationSec, MAX_EXPORT_SEC } from "./logic";
import { scheduleMusicLoop, scheduleSfx, sfxSchedule } from "./audio-library";
import type { MusicTrackId, Project } from "./types";

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  includeAudio: boolean;
  /** Resolve a scene's media element (image/video) ready to draw, or null. */
  loadSceneMedia: (sceneIndex: number) => Promise<MediaElement | null>;
  /** Resolve the logo/watermark image element, or null when unset/unreadable. */
  loadWatermark?: () => Promise<MediaElement | null>;
  /** Seek a video element to a time (seconds) and resolve when ready. */
  seekVideo: (el: HTMLVideoElement, timeSec: number) => Promise<void>;
  voiceoverBlob?: Blob;
  musicBlob?: Blob;
  /** Built-in synthesized loop, used when no music file is uploaded. */
  libraryMusicId?: MusicTrackId;
  /** Music gain 0–1 (default: half the voice level, -6.0 dB). Fixed gain
   *  only — no ducking or compression is applied in the mix. */
  musicVolume: number;
  /** Sound-effect gain 0–1 (same -6.0 dB default). Per-scene SFX come
   *  from the project itself. */
  sfxVolume?: number;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

export function exportSupport(): { video: boolean; audio: boolean; reason?: string } {
  if (typeof window === "undefined" || !("VideoEncoder" in window)) {
    return { video: false, audio: false, reason: "This browser has no WebCodecs VideoEncoder. Use a recent Chrome/Edge on Android or desktop." };
  }
  return { video: true, audio: "AudioEncoder" in window };
}

async function mixAudio(opts: ExportOptions, project: Project, durationSec: number): Promise<AudioBuffer> {
  const sampleRate = 48000;
  const offline = new OfflineAudioContext(2, Math.ceil(sampleRate * durationSec), sampleRate);
  const decode = async (blob: Blob) => {
    const buf = await blob.arrayBuffer();
    return offline.decodeAudioData(buf);
  };
  if (opts.voiceoverBlob) {
    const src = offline.createBufferSource();
    src.buffer = await decode(opts.voiceoverBlob);
    src.connect(offline.destination);
    src.start(0);
  }
  if (opts.musicBlob) {
    const src = offline.createBufferSource();
    src.buffer = await decode(opts.musicBlob);
    src.loop = true;
    const gain = offline.createGain();
    gain.gain.value = opts.musicVolume;
    src.connect(gain).connect(offline.destination);
    src.start(0);
    src.stop(durationSec);
  } else if (opts.libraryMusicId) {
    // Same synth + same gain as preview, rendered offline into the mix.
    scheduleMusicLoop(offline, offline.destination, opts.libraryMusicId, {
      startAt: 0, durationSec, gain: opts.musicVolume,
    });
  }
  for (const hit of sfxSchedule(project.scenes)) {
    if (hit.startSec >= durationSec) continue;
    scheduleSfx(offline, offline.destination, hit.sfxId, {
      startAt: hit.startSec, gain: opts.sfxVolume ?? 0,
    });
  }
  return offline.startRendering();
}

/**
 * Frame-by-frame canvas → WebCodecs H.264 + AAC → MP4 (mp4-muxer).
 * Throws honest errors: unsupported codec, AAC unavailable, cancelled,
 * or over the duration cap. Audio is never silently dropped — callers must
 * explicitly retry with includeAudio=false after telling the user.
 */
export async function exportMp4(project: Project, opts: ExportOptions): Promise<Blob> {
  const duration = totalDurationSec(project.scenes);
  if (project.scenes.length === 0) throw new Error("Add at least one scene before exporting.");
  if (duration > MAX_EXPORT_SEC) {
    throw new Error(`Video is ${duration.toFixed(0)}s — the editor caps exports at ${MAX_EXPORT_SEC}s for now. Shorten scenes and retry.`);
  }
  const support = exportSupport();
  if (!support.video) throw new Error(support.reason);

  const hasAudio = opts.includeAudio && Boolean(
    opts.voiceoverBlob || opts.musicBlob || opts.libraryMusicId ||
    sfxSchedule(project.scenes).length > 0,
  );
  if (hasAudio && !support.audio) {
    throw new Error("This browser cannot encode AAC audio, so exporting would drop your voiceover/music/sound effects. Export without audio explicitly, or use a recent Chrome/Edge.");
  }

  const videoConfig: VideoEncoderConfig = {
    codec: "avc1.640028",
    width: opts.width,
    height: opts.height,
    // Tier is the short side at every aspect ratio (1280×720 is the 720 tier).
    bitrate: Math.min(opts.width, opts.height) >= 1080 ? 8_000_000 : 4_000_000,
    framerate: opts.fps,
  };
  const vSupport = await VideoEncoder.isConfigSupported(videoConfig);
  if (!vSupport.supported) throw new Error("H.264 encoding at this resolution is not supported in this browser.");

  let audioConfig: AudioEncoderConfig | null = null;
  if (hasAudio) {
    audioConfig = { codec: "mp4a.40.2", sampleRate: 48000, numberOfChannels: 2, bitrate: 128_000 };
    const aSupport = await AudioEncoder.isConfigSupported(audioConfig);
    if (!aSupport.supported) {
      throw new Error("AAC audio encoding is not supported in this browser, so exporting would drop your audio. Export without audio explicitly, or use a recent Chrome/Edge.");
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: opts.width, height: opts.height },
    ...(hasAudio ? { audio: { codec: "aac" as const, sampleRate: 48000, numberOfChannels: 2 } } : {}),
    fastStart: "in-memory",
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encodeError = e instanceof Error ? e : new Error(String(e)); },
  });
  videoEncoder.configure(videoConfig);

  const canvas = document.createElement("canvas");
  canvas.width = opts.width;
  canvas.height = opts.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");

  const totalFrames = Math.ceil(duration * opts.fps);
  let currentScene = -1;
  let media: MediaElement | null = null;
  const watermark = opts.loadWatermark ? await opts.loadWatermark() : null;

  for (let frame = 0; frame < totalFrames; frame++) {
    if (opts.signal.aborted) {
      videoEncoder.close();
      throw new Error("Export cancelled.");
    }
    if (encodeError) throw encodeError;
    const t = frame / opts.fps;
    const at = sceneAtTime(project.scenes, t);
    if (!at) break;
    if (at.index !== currentScene) {
      currentScene = at.index;
      media = await opts.loadSceneMedia(at.index);
    }
    if (media instanceof HTMLVideoElement) {
      const scene = project.scenes[at.index];
      const local = t - at.start;
      const target2 = scene.media && media.duration ? local % media.duration : local;
      if (Math.abs(media.currentTime - target2) > 0.2) await opts.seekVideo(media, target2);
    }
    drawFrame(ctx, opts.width, opts.height, project, project.scenes[at.index], at.progress, media, t / duration, watermark);
    const vf = new VideoFrame(canvas, {
      timestamp: Math.round((frame * 1_000_000) / opts.fps),
      duration: Math.round(1_000_000 / opts.fps),
    });
    videoEncoder.encode(vf, { keyFrame: frame % (opts.fps * 2) === 0 });
    vf.close();
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 10));
      if (opts.signal.aborted) { videoEncoder.close(); throw new Error("Export cancelled."); }
    }
    if (frame % 10 === 0) opts.onProgress((frame / totalFrames) * (hasAudio ? 0.85 : 1));
  }
  await videoEncoder.flush();
  videoEncoder.close();
  if (encodeError) throw encodeError;

  if (hasAudio && audioConfig) {
    const mixed = await mixAudio(opts, project, duration);
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => { encodeError = e instanceof Error ? e : new Error(String(e)); },
    });
    audioEncoder.configure(audioConfig);
    const chunkFrames = 4800; // 0.1s
    const ch0 = mixed.getChannelData(0);
    const ch1 = mixed.numberOfChannels > 1 ? mixed.getChannelData(1) : ch0;
    for (let start = 0; start < mixed.length; start += chunkFrames) {
      if (opts.signal.aborted) { audioEncoder.close(); throw new Error("Export cancelled."); }
      const n = Math.min(chunkFrames, mixed.length - start);
      const data = new Float32Array(n * 2);
      data.set(ch0.subarray(start, start + n), 0);
      data.set(ch1.subarray(start, start + n), n);
      const ad = new AudioData({
        format: "f32-planar",
        sampleRate: 48000,
        numberOfFrames: n,
        numberOfChannels: 2,
        timestamp: Math.round((start / 48000) * 1_000_000),
        data,
      });
      audioEncoder.encode(ad);
      ad.close();
      while (audioEncoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 10));
    }
    await audioEncoder.flush();
    audioEncoder.close();
    if (encodeError) throw encodeError;
  }

  muxer.finalize();
  opts.onProgress(1);
  return new Blob([target.buffer], { type: "video/mp4" });
}
