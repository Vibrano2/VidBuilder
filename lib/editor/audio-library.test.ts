import { describe, expect, it } from "vitest";
import {
  dbToGain,
  gainToDb,
  generateMusicEvents,
  generateSfxSpec,
  midiToFrequency,
  musicLoopDurationSec,
  noiseSamples,
  seededRandom,
  sfxSchedule,
  volumeLabel,
} from "./audio-library";
import { normalizeProject, packagingText, scenesFromScript } from "./logic";
import {
  DEFAULT_MUSIC_DB,
  DEFAULT_MUSIC_VOLUME,
  DEFAULT_SFX_VOLUME,
  MUSIC_TRACKS,
  MUSIC_TRACK_IDS,
  SFX,
  SFX_IDS,
  VOICE_GAIN,
  emptyProject,
} from "./types";

describe("music library catalogue", () => {
  it("has a small starter set with names, blurbs and tempos", () => {
    expect(MUSIC_TRACK_IDS.length).toBeGreaterThanOrEqual(5);
    for (const id of MUSIC_TRACK_IDS) {
      expect(MUSIC_TRACKS[id].name.length).toBeGreaterThan(0);
      expect(MUSIC_TRACKS[id].blurb.length).toBeGreaterThan(0);
      expect(MUSIC_TRACKS[id].bpm).toBeGreaterThanOrEqual(50);
      expect(MUSIC_TRACKS[id].bpm).toBeLessThanOrEqual(140);
    }
  });

  it("loop length is 4 bars at the track tempo", () => {
    for (const id of MUSIC_TRACK_IDS) {
      expect(musicLoopDurationSec(id)).toBeCloseTo((16 * 60) / MUSIC_TRACKS[id].bpm, 10);
    }
  });
});

describe("synth parameter generation", () => {
  it("is deterministic: same track, identical events every call", () => {
    for (const id of MUSIC_TRACK_IDS) {
      expect(generateMusicEvents(id)).toEqual(generateMusicEvents(id));
    }
    for (const id of SFX_IDS) {
      expect(generateSfxSpec(id)).toEqual(generateSfxSpec(id));
    }
  });

  it("every music event sits inside the loop (seamless join, no tail bleed)", () => {
    for (const id of MUSIC_TRACK_IDS) {
      const loop = musicLoopDurationSec(id);
      const events = generateMusicEvents(id);
      expect(events.length).toBeGreaterThan(10);
      for (const ev of events) {
        expect(ev.startSec).toBeGreaterThanOrEqual(0);
        expect(ev.startSec + ev.durationSec).toBeLessThanOrEqual(loop + 1e-9);
        expect(ev.frequencyHz).toBeGreaterThan(30);
        expect(ev.frequencyHz).toBeLessThan(5000);
        expect(ev.gain).toBeGreaterThan(0);
        // Modest per-note gains: no limiter/compressor is applied.
        expect(ev.gain).toBeLessThanOrEqual(0.2);
        expect(ev.attackSec).toBeLessThanOrEqual(ev.durationSec);
      }
      // Events come out in start order for the scheduler.
      const starts = events.map((e) => e.startSec);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
    }
  });

  it("tracks differ from each other (tempo, pattern or pitch content)", () => {
    const signatures = MUSIC_TRACK_IDS.map((id) =>
      generateMusicEvents(id).map((e) => `${e.startSec.toFixed(3)}:${e.frequencyHz.toFixed(1)}`).join(","));
    expect(new Set(signatures).size).toBe(MUSIC_TRACK_IDS.length);
  });

  it("midiToFrequency anchors A4 and octaves", () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBe(880);
    expect(midiToFrequency(57)).toBe(220);
  });

  it("noise is seeded and reproducible, bounded to [-1, 1]", () => {
    const a = noiseSamples(1234, 1000);
    const b = noiseSamples(1234, 1000);
    const c = noiseSamples(4321, 1000);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const v of a) {
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    }
    const rand = seededRandom(7);
    expect([rand(), rand()]).toEqual([seededRandom(7)(), (() => { const r = seededRandom(7); r(); return r(); })()]);
  });
});

describe("-6.0 dB half-voice default", () => {
  it("default music/SFX gain is exactly half the voice level in dB terms", () => {
    expect(DEFAULT_MUSIC_DB).toBe(-6);
    expect(DEFAULT_MUSIC_VOLUME).toBeCloseTo(VOICE_GAIN * 10 ** (-6 / 20), 12);
    // "Half the level" as amplitude: -6.02 dB would be exactly 0.5; the
    // owner rule is -6.0 dB, i.e. a gain of ~0.501.
    expect(DEFAULT_MUSIC_VOLUME).toBeCloseTo(0.501, 3);
    expect(gainToDb(DEFAULT_MUSIC_VOLUME)).toBeCloseTo(-6, 10);
    expect(DEFAULT_SFX_VOLUME).toBe(DEFAULT_MUSIC_VOLUME);
    expect(emptyProject().settings.musicVolume).toBe(DEFAULT_MUSIC_VOLUME);
    expect(emptyProject().settings.sfxVolume).toBe(DEFAULT_SFX_VOLUME);
  });

  it("db/gain conversions round-trip and label honestly", () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(DEFAULT_MUSIC_VOLUME, 12);
    expect(gainToDb(1)).toBe(0);
    expect(gainToDb(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(volumeLabel(DEFAULT_MUSIC_VOLUME)).toBe("-6.0 dB vs voice");
    expect(volumeLabel(1)).toBe("0.0 dB vs voice");
    expect(volumeLabel(0)).toBe("muted");
  });
});

describe("SFX specs and scheduling", () => {
  it("every effect has a name/blurb and components inside its duration", () => {
    expect(SFX_IDS).toEqual(expect.arrayContaining(["whoosh", "pop", "ding"]));
    for (const id of SFX_IDS) {
      expect(SFX[id].name.length).toBeGreaterThan(0);
      const spec = generateSfxSpec(id);
      expect(spec.durationSec).toBeGreaterThan(0);
      expect(spec.components.length).toBeGreaterThan(0);
      for (const comp of spec.components) {
        expect(comp.startSec).toBeGreaterThanOrEqual(0);
        expect(comp.startSec + comp.durationSec).toBeLessThanOrEqual(spec.durationSec + 1e-9);
        expect(comp.gain).toBeGreaterThan(0);
        expect(comp.gain).toBeLessThanOrEqual(0.7);
      }
    }
    // Distinct seeds so noise effects don't share a noise fingerprint.
    const seeds = SFX_IDS.map((id) => generateSfxSpec(id).noiseSeed);
    expect(new Set(seeds).size).toBe(SFX_IDS.length);
  });

  it("sfxSchedule lands each effect on its scene start, skipping none", () => {
    const scenes = scenesFromScript("One. Two. Three.");
    scenes[0].durationSec = 2;
    scenes[1].durationSec = 3;
    scenes[2].durationSec = 4;
    expect(sfxSchedule(scenes)).toEqual([]);
    scenes[0].sfx = "whoosh";
    scenes[2].sfx = "ding";
    expect(sfxSchedule(scenes)).toEqual([
      { sceneIndex: 0, sfxId: "whoosh", startSec: 0 },
      { sceneIndex: 2, sfxId: "ding", startSec: 5 },
    ]);
  });

  it("re-splitting a script preserves per-scene SFX choices", () => {
    const scenes = scenesFromScript("Hello world. Bye now.");
    scenes[1].sfx = "pop";
    const again = scenesFromScript("Hello world! Bye now.", scenes);
    expect(again[0].sfx).toBeUndefined();
    expect(again[1].sfx).toBe("pop");
  });
});

describe("normalizeProject music/SFX backward compatibility", () => {
  it("old projects load unchanged: no library music, no SFX, volume kept", () => {
    const p = emptyProject();
    p.scenes = scenesFromScript("First scene. Second scene.");
    const raw = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
    delete raw.libraryMusicId;
    const settings = raw.settings as Record<string, unknown>;
    delete settings.sfxVolume;
    settings.musicVolume = 0.25; // a level saved before this slice
    const out = normalizeProject(raw as never);
    expect(out.libraryMusicId).toBeUndefined();
    expect(out.scenes.every((sc) => sc.sfx === undefined)).toBe(true);
    expect(out.settings.musicVolume).toBe(0.25);
    expect(out.settings.sfxVolume).toBe(DEFAULT_SFX_VOLUME);
  });

  it("keeps valid library music/SFX and repairs invalid values", () => {
    const p = emptyProject();
    p.scenes = scenesFromScript("First scene. Second scene.");
    p.libraryMusicId = "night-drive";
    p.scenes[0].sfx = "riser";
    p.settings.sfxVolume = 0.8;
    const kept = normalizeProject(p);
    expect(kept.libraryMusicId).toBe("night-drive");
    expect(kept.scenes[0].sfx).toBe("riser");
    expect(kept.settings.sfxVolume).toBe(0.8);

    const bad = emptyProject();
    bad.scenes = scenesFromScript("First scene.");
    bad.libraryMusicId = "copyrighted-hit" as never;
    bad.scenes[0].sfx = "airhorn" as never;
    bad.settings.musicVolume = Number.NaN;
    bad.settings.sfxVolume = 7;
    const repaired = normalizeProject(bad);
    expect(repaired.libraryMusicId).toBeUndefined();
    expect(repaired.scenes[0].sfx).toBeUndefined();
    expect(repaired.settings.musicVolume).toBe(DEFAULT_MUSIC_VOLUME);
    expect(repaired.settings.sfxVolume).toBe(1);
  });

  it("uploaded music wins if hand-edited JSON has both music sources", () => {
    const p = emptyProject();
    p.music = {
      mediaId: "m1", kind: "audio", name: "mine.mp3", mime: "audio/mpeg",
      size: 10, source: "upload",
    };
    p.libraryMusicId = "dawn-arpeggio";
    const out = normalizeProject(p);
    expect(out.music?.mediaId).toBe("m1");
    expect(out.libraryMusicId).toBeUndefined();
  });

  it("packaging text credits built-in music/SFX with the licence", () => {
    const p = emptyProject();
    p.scenes = scenesFromScript("First scene. Second scene.");
    p.libraryMusicId = "dawn-arpeggio";
    p.scenes[0].sfx = "whoosh";
    p.scenes[1].sfx = "whoosh";
    const text = packagingText(p);
    expect(text).toContain("Music: Dawn Arpeggio (VidBuilder built-in");
    expect(text).toContain("free to use in your videos, no credit required");
    expect(text).toContain("Sound effects: Whoosh (VidBuilder built-in");
  });
});
