import { describe, expect, it } from "vitest";
import {
  TRANSITION_SEC,
  aspectRatioPlatformNote,
  exportSize,
  isFullQualityResolution,
  previewSize,
  resolveAspectRatio,
  activeWordElapsedSec,
  activeWordIndex,
  captionPopScale,
  captionWordState,
  resolveCaptionStyle,
  countWords,
  defaultOverlay,
  distributeDurations,
  estimateDurationSec,
  normalizeProject,
  overlayCenterYFraction,
  packagingText,
  sceneAtTime,
  scenesFromScript,
  splitScript,
  totalDurationSec,
  transitionState,
  watermarkRect,
} from "./logic";
import {
  ASPECT_RATIOS,
  CAPTION_STYLES,
  CAPTION_STYLE_IDS,
  TEMPLATES,
  TEMPLATE_IDS,
  emptyProject,
  type Project,
} from "./types";

describe("script splitting", () => {
  it("splits by sentence", () => {
    expect(splitScript("One fact here. Another one! Really? Yes…")).toEqual([
      "One fact here.",
      "Another one!",
      "Really?",
      "Yes…",
    ]);
  });
  it("handles empty and punctuation-free scripts", () => {
    expect(splitScript("")).toEqual([]);
    expect(splitScript("just some words")).toEqual(["just some words"]);
  });
  it("counts words and estimates duration at 2.25 wps", () => {
    expect(countWords("  a b  c ")).toBe(3);
    expect(estimateDurationSec("one two three four five six seven eight nine")).toBeCloseTo(4);
  });
});

describe("timing", () => {
  it("distributes durations proportionally, summing exactly", () => {
    const scenes = scenesFromScript("Short. This sentence has quite a few more words in it.");
    const out = distributeDurations(scenes, 10);
    expect(totalDurationSec(out)).toBeCloseTo(10, 5);
    expect(out[1].durationSec).toBeGreaterThan(out[0].durationSec);
    expect(out[0].durationSec).toBeGreaterThanOrEqual(0.8);
  });
  it("finds the active scene and progress", () => {
    const scenes = scenesFromScript("First scene here. Second scene follows.");
    scenes[0].durationSec = 2;
    scenes[1].durationSec = 4;
    expect(sceneAtTime(scenes, 1)?.index).toBe(0);
    expect(sceneAtTime(scenes, 3)?.index).toBe(1);
    expect(sceneAtTime(scenes, 3)?.progress).toBeCloseTo(0.25);
    expect(sceneAtTime([], 0)).toBeNull();
  });
  it("preserves media/duration when re-splitting", () => {
    const scenes = scenesFromScript("Hello world. Bye now.");
    scenes[0].durationSec = 5;
    const again = scenesFromScript("Hello world! Bye now.", scenes);
    expect(again[0].durationSec).toBe(5);
    expect(again[0].id).toBe(scenes[0].id);
  });
});

describe("packaging", () => {
  it("includes title, hashtags and stock credits", () => {
    const p = emptyProject();
    p.title = "Rabbit story";
    p.packaging = { title: "The rabbit", caption: "Wild.", hashtags: "#history" };
    p.scenes = scenesFromScript("A rabbit charged.");
    p.scenes[0].media = {
      mediaId: "m1", kind: "video", name: "field.mp4", mime: "video/mp4", size: 1,
      source: "pexels", author: "Jane", sourceUrl: "https://www.pexels.com/video/1",
    };
    const text = packagingText(p);
    expect(text).toContain("Title: The rabbit");
    expect(text).toContain("#history");
    expect(text).toContain("by Jane (Pexels:");
  });
});

describe("transitions", () => {
  it("none / missing transition is always at rest", () => {
    const rest = { alpha: 1, offsetXFraction: 0, scale: 1 };
    expect(transitionState("none", 0, 3)).toEqual(rest);
    expect(transitionState(undefined, 0, 3)).toEqual(rest);
  });

  it("fade ramps alpha 0 → 1 across the window, then rests", () => {
    expect(transitionState("fade", 0, 3).alpha).toBe(0);
    const mid = transitionState("fade", TRANSITION_SEC / 2, 3).alpha;
    expect(mid).toBeGreaterThan(0.5); // easeOutCubic is ahead of linear
    expect(mid).toBeLessThan(1);
    expect(transitionState("fade", TRANSITION_SEC, 3)).toEqual({
      alpha: 1, offsetXFraction: 0, scale: 1,
    });
    expect(transitionState("fade", 2.9, 3).alpha).toBe(1);
  });

  it("slide starts a full frame to the right and settles at 0", () => {
    expect(transitionState("slide", 0, 3).offsetXFraction).toBe(1);
    const mid = transitionState("slide", TRANSITION_SEC / 2, 3);
    expect(mid.offsetXFraction).toBeGreaterThan(0);
    expect(mid.offsetXFraction).toBeLessThan(0.5);
    expect(mid.alpha).toBe(1);
    expect(transitionState("slide", TRANSITION_SEC, 3).offsetXFraction).toBe(0);
  });

  it("zoom starts punched-in and settles to scale 1", () => {
    expect(transitionState("zoom", 0, 3).scale).toBeCloseTo(1.18);
    const mid = transitionState("zoom", TRANSITION_SEC / 2, 3).scale;
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(1.09);
    expect(transitionState("zoom", TRANSITION_SEC, 3).scale).toBe(1);
  });

  it("window is capped at half a short scene", () => {
    // 0.6s scene: window is 0.3s, so 0.3s in the fade is done.
    expect(transitionState("fade", 0.3, 0.6).alpha).toBe(1);
    expect(transitionState("fade", 0.15, 0.6).alpha).toBeGreaterThan(0);
    expect(transitionState("fade", 0.15, 0.6).alpha).toBeLessThan(1);
    // Degenerate durations never produce NaN / out-of-range values.
    expect(transitionState("fade", 0, 0)).toEqual({ alpha: 1, offsetXFraction: 0, scale: 1 });
  });
});

describe("text overlays", () => {
  it("defaults to a lower-third banner", () => {
    expect(defaultOverlay()).toEqual({ text: "", position: "lower-third", style: "banner" });
    expect(defaultOverlay("Hello").text).toBe("Hello");
  });

  it("positions order top < center < lower-third, clear of bottom captions", () => {
    expect(overlayCenterYFraction("top")).toBeLessThan(overlayCenterYFraction("center"));
    expect(overlayCenterYFraction("center")).toBeLessThan(overlayCenterYFraction("lower-third"));
    expect(overlayCenterYFraction("lower-third")).toBeLessThan(0.8);
  });
});

describe("watermark geometry", () => {
  it("caps width at 22% of frame and insets from the corner", () => {
    const r = watermarkRect("bottom-right", 1080, 1920, 400, 200)!;
    expect(r.width).toBeCloseTo(1080 * 0.22);
    expect(r.height).toBeCloseTo(1080 * 0.11); // aspect preserved
    expect(r.x + r.width).toBeCloseTo(1080 * 0.96);
    expect(r.y + r.height).toBeCloseTo(1920 - 1080 * 0.04);
  });

  it("caps height for tall logos and anchors each corner", () => {
    const tall = watermarkRect("top-left", 1080, 1920, 100, 1000)!;
    expect(tall.height).toBeCloseTo(1920 * 0.12);
    expect(tall.x).toBeCloseTo(1080 * 0.04);
    expect(tall.y).toBeCloseTo(1080 * 0.04);
    const tr = watermarkRect("top-right", 720, 1280, 200, 200)!;
    expect(tr.x + tr.width).toBeCloseTo(720 * 0.96);
    expect(tr.y).toBeCloseTo(720 * 0.04);
    const bl = watermarkRect("bottom-left", 720, 1280, 200, 200)!;
    expect(bl.x).toBeCloseTo(720 * 0.04);
    expect(bl.y + bl.height).toBeCloseTo(1280 - 720 * 0.04);
  });

  it("returns null for unusable dimensions", () => {
    expect(watermarkRect("bottom-right", 1080, 1920, 0, 100)).toBeNull();
    expect(watermarkRect("bottom-right", 0, 1920, 100, 100)).toBeNull();
    expect(watermarkRect("bottom-right", 1080, 1920, Number.NaN, 100)).toBeNull();
  });
});

describe("normalizeProject (backward compatibility)", () => {
  /** A project as saved before transitions/overlays/watermark existed. */
  function oldProject(): Project {
    const p = emptyProject();
    p.title = "Old short";
    p.scenes = scenesFromScript("First scene. Second scene.");
    const raw = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
    for (const s of raw.scenes as Record<string, unknown>[]) {
      delete s.transition;
      delete s.overlay;
    }
    const settings = raw.settings as Record<string, unknown>;
    delete settings.aspectRatio;
    delete settings.watermarkCorner;
    delete settings.watermarkOpacity;
    delete settings.captionStyle;
    delete settings.sfxVolume;
    settings.musicVolume = 0.25; // level saved before the -6 dB default
    delete raw.watermark;
    delete raw.libraryMusicId;
    return raw as unknown as Project;
  }

  it("fills sensible defaults for old projects, appearance unchanged", () => {
    const p = normalizeProject(oldProject());
    expect(p.title).toBe("Old short");
    expect(p.scenes.map((s) => s.transition)).toEqual(["none", "none"]);
    expect(p.scenes.every((s) => s.overlay === undefined)).toBe(true);
    expect(p.watermark).toBeUndefined();
    expect(p.settings.watermarkCorner).toBe("bottom-right");
    expect(p.settings.watermarkOpacity).toBeCloseTo(0.85);
    expect(p.settings.captionStyle).toBe("classic");
    expect(p.settings.aspectRatio).toBe("9:16"); // original vertical frame
    // Pre-existing settings survive.
    expect(p.settings.template).toBe("faceless-story");
    expect(p.settings.musicVolume).toBe(0.25);
  });

  it("keeps valid new fields and repairs invalid ones", () => {
    const p = oldProject();
    p.scenes[0].transition = "fade";
    p.scenes[0].overlay = { text: "Chapter 1", position: "top", style: "accent" };
    // Values that could only arrive via hand-edited/corrupt JSON.
    p.scenes[1].transition = "spin" as never;
    p.scenes[1].overlay = { text: "Hi", position: "middle", style: "neon" } as never;
    p.settings.watermarkCorner = "centre" as never;
    p.settings.watermarkOpacity = 7;
    const out = normalizeProject(p);
    expect(out.scenes[0].transition).toBe("fade");
    expect(out.scenes[0].overlay).toEqual({ text: "Chapter 1", position: "top", style: "accent" });
    expect(out.scenes[1].transition).toBe("none");
    expect(out.scenes[1].overlay).toEqual({ text: "Hi", position: "lower-third", style: "banner" });
    expect(out.settings.watermarkCorner).toBe("bottom-right");
    expect(out.settings.watermarkOpacity).toBe(1);
  });

  it("drops a malformed overlay instead of crashing", () => {
    const p = oldProject();
    p.scenes[0].overlay = "not-an-object" as never;
    expect(normalizeProject(p).scenes[0].overlay).toBeUndefined();
  });

  it("new scenes default to no transition and re-splitting preserves choices", () => {
    const scenes = scenesFromScript("Hello world. Bye now.");
    expect(scenes.map((s) => s.transition)).toEqual(["none", "none"]);
    scenes[0].transition = "zoom";
    scenes[0].overlay = { text: "Intro", position: "center", style: "minimal" };
    const again = scenesFromScript("Hello world! Bye now.", scenes);
    expect(again[0].transition).toBe("zoom");
    expect(again[0].overlay).toEqual({ text: "Intro", position: "center", style: "minimal" });
  });
});

describe("templates catalogue", () => {
  it("has the original three plus at least four new templates", () => {
    expect(TEMPLATE_IDS.length).toBeGreaterThanOrEqual(7);
    for (const id of ["faceless-story", "facts-quotes", "product-promo",
      "news-flash", "quote-card", "listicle", "tutorial"] as const) {
      expect(TEMPLATE_IDS).toContain(id);
      expect(TEMPLATES[id].name.length).toBeGreaterThan(0);
      expect(TEMPLATES[id].accent).toMatch(/^#[0-9a-f]{6}$/i);
      // Template defaults must reference real caption presets/positions.
      expect(CAPTION_STYLE_IDS).toContain(TEMPLATES[id].captionStyle);
      expect(["top", "center", "bottom"]).toContain(TEMPLATES[id].captionPosition);
    }
    // Original templates keep the Classic caption look they shipped with.
    expect(TEMPLATES["faceless-story"].captionStyle).toBe("classic");
    expect(TEMPLATES["facts-quotes"].captionStyle).toBe("classic");
    expect(TEMPLATES["product-promo"].captionStyle).toBe("classic");
  });
});

describe("caption style presets", () => {
  it("classic reproduces the original caption look", () => {
    const classic = CAPTION_STYLES.classic;
    expect(classic.fontWeight).toBe(800);
    expect(classic.sizeScale).toBe(1);
    expect(classic.textColor).toBe("#ffffff");
    expect(classic.highlightColor).toBe("accent");
    expect(classic.background).toBe("rgba(0,0,0,0.45)");
    expect(classic.animation).toBe("highlight");
  });

  it("every preset defines weight/size/colours/background/animation", () => {
    const animations = new Set<string>();
    for (const id of CAPTION_STYLE_IDS) {
      const st = CAPTION_STYLES[id];
      expect(st.fontWeight).toBeGreaterThanOrEqual(400);
      expect(st.sizeScale).toBeGreaterThan(0);
      expect(st.textColor.length).toBeGreaterThan(0);
      expect(st.highlightColor.length).toBeGreaterThan(0);
      expect(st.background.length).toBeGreaterThan(0);
      animations.add(st.animation);
    }
    // Pop plus word-by-word variants are all represented.
    expect(animations).toEqual(new Set(["highlight", "pop", "karaoke", "box", "none"]));
  });

  it("resolveCaptionStyle falls back to classic for absent/invalid ids", () => {
    expect(resolveCaptionStyle(undefined)).toBe(CAPTION_STYLES.classic);
    expect(resolveCaptionStyle("neon" as never)).toBe(CAPTION_STYLES.classic);
    expect(resolveCaptionStyle("karaoke")).toBe(CAPTION_STYLES.karaoke);
  });

  it("normalize keeps a valid caption style/template and repairs invalid ones", () => {
    const p = emptyProject();
    p.settings.template = "listicle";
    p.settings.captionStyle = "bold-pop";
    const kept = normalizeProject(p);
    expect(kept.settings.template).toBe("listicle");
    expect(kept.settings.captionStyle).toBe("bold-pop");

    const bad = emptyProject();
    bad.settings.template = "hologram" as never;
    bad.settings.captionStyle = "neon" as never;
    const repaired = normalizeProject(bad);
    expect(repaired.settings.template).toBe("faceless-story");
    expect(repaired.settings.captionStyle).toBe("classic");
  });
});

describe("caption word animation", () => {
  const scene = () => {
    const [sc] = scenesFromScript("one two three four");
    sc.durationSec = 4;
    return sc;
  };

  it("activeWordIndex spreads words evenly and respects the toggle", () => {
    expect(activeWordIndex(scene(), 0, true)).toBe(0);
    expect(activeWordIndex(scene(), 0.3, true)).toBe(1);
    expect(activeWordIndex(scene(), 0.99, true)).toBe(3);
    expect(activeWordIndex(scene(), 0.3, false)).toBe(-1);
  });

  it("activeWordIndex follows transcript word timings when present", () => {
    const sc = scene();
    sc.wordTimings = [
      { word: "one", startSec: 0, endSec: 2 },
      { word: "two", startSec: 2, endSec: 2.5 },
      { word: "three", startSec: 2.5, endSec: 3 },
      { word: "four", startSec: 3, endSec: 4 },
    ];
    // 1s in: still on the long first word, unlike the even spread.
    expect(activeWordIndex(sc, 0.25, true)).toBe(0);
    expect(activeWordElapsedSec(sc, 0.25, 0)).toBeCloseTo(1);
  });

  it("captionWordState: karaoke dims upcoming, others only mark active", () => {
    expect(captionWordState("karaoke", 0, 2)).toBe("spoken");
    expect(captionWordState("karaoke", 2, 2)).toBe("active");
    expect(captionWordState("karaoke", 3, 2)).toBe("upcoming");
    expect(captionWordState("highlight", 0, 2)).toBe("plain");
    expect(captionWordState("pop", 2, 2)).toBe("active");
    expect(captionWordState("box", 1, 2)).toBe("plain");
    expect(captionWordState("none", 2, 2)).toBe("plain");
    expect(captionWordState("karaoke", 0, -1)).toBe("plain");
  });

  it("captionPopScale starts enlarged and eases back to rest", () => {
    expect(captionPopScale(0)).toBeCloseTo(1.22);
    expect(captionPopScale(0.09)).toBeGreaterThan(1);
    expect(captionPopScale(0.09)).toBeLessThan(1.22);
    expect(captionPopScale(0.18)).toBe(1);
    expect(captionPopScale(2)).toBe(1);
    expect(activeWordElapsedSec(scene(), 0.3, 1)).toBeCloseTo(0.2);
  });
});

describe("aspect ratios", () => {
  it("maps every ratio + tier to its export size", () => {
    expect(exportSize("9:16", "720")).toMatchObject({ width: 720, height: 1280, label: "720×1280", resolution: "720x1280" });
    expect(exportSize("9:16", "1080")).toMatchObject({ width: 1080, height: 1920, resolution: "1080x1920" });
    expect(exportSize("1:1", "720")).toMatchObject({ width: 720, height: 720, resolution: "720x720" });
    expect(exportSize("1:1", "1080")).toMatchObject({ width: 1080, height: 1080, resolution: "1080x1080" });
    expect(exportSize("16:9", "720")).toMatchObject({ width: 1280, height: 720, resolution: "1280x720" });
    expect(exportSize("16:9", "1080")).toMatchObject({ width: 1920, height: 1080, resolution: "1920x1080" });
    // Tier is the short side at every ratio.
    for (const ratio of ASPECT_RATIOS) {
      expect(Math.min(exportSize(ratio, "720").width, exportSize(ratio, "720").height)).toBe(720);
      expect(Math.min(exportSize(ratio, "1080").width, exportSize(ratio, "1080").height)).toBe(1080);
    }
  });

  it("preview sizes keep export proportions with a 540 short side", () => {
    expect(previewSize("9:16")).toEqual({ width: 540, height: 960 });
    expect(previewSize("1:1")).toEqual({ width: 540, height: 540 });
    expect(previewSize("16:9")).toEqual({ width: 960, height: 540 });
  });

  it("resolveAspectRatio defaults absent/invalid values to 9:16", () => {
    expect(resolveAspectRatio(undefined)).toBe("9:16");
    expect(resolveAspectRatio("4:3" as never)).toBe("9:16");
    expect(resolveAspectRatio("1:1")).toBe("1:1");
    expect(exportSize(undefined, "720").resolution).toBe("720x1280");
    expect(emptyProject().settings.aspectRatio).toBe("9:16");
  });

  it("1080-tier detection keys off the short side, not a substring", () => {
    for (const r of ["1080x1920", "1080x1080", "1920x1080"]) {
      expect(isFullQualityResolution(r)).toBe(true);
    }
    for (const r of ["720x1280", "720x720", "1280x720", "1080x720", "", "garbage"]) {
      expect(isFullQualityResolution(r)).toBe(false);
    }
  });

  it("normalize keeps a valid ratio and repairs an invalid one", () => {
    const kept = emptyProject();
    kept.settings.aspectRatio = "16:9";
    expect(normalizeProject(kept).settings.aspectRatio).toBe("16:9");
    const bad = emptyProject();
    bad.settings.aspectRatio = "21:9" as never;
    expect(normalizeProject(bad).settings.aspectRatio).toBe("9:16");
  });

  it("packaging states the ratio, export sizes and platform suitability", () => {
    const vertical = emptyProject();
    vertical.scenes = scenesFromScript("A scene.");
    const vText = packagingText(vertical);
    expect(vText).toContain("Aspect ratio: 9:16 (exports 720×1280 or 1080×1920)");
    expect(vText).toContain("TikTok, Instagram Reels and YouTube Shorts");
    expect(vText).toContain("does not post this for you");

    const landscape = emptyProject();
    landscape.settings.aspectRatio = "16:9";
    landscape.scenes = scenesFromScript("A scene.");
    const lText = packagingText(landscape);
    expect(lText).toContain("Aspect ratio: 16:9 (exports 1280×720 or 1920×1080)");
    expect(lText).toContain("regular YouTube videos");
    expect(lText).toContain("not a full-screen TikTok, Reels or Shorts format");

    const square = emptyProject();
    square.settings.aspectRatio = "1:1";
    square.scenes = scenesFromScript("A scene.");
    expect(packagingText(square)).toContain("Aspect ratio: 1:1 (exports 720×720 or 1080×1080)");
    expect(aspectRatioPlatformNote("1:1")).toContain("letterbox or crop");
  });

  it("watermark inset uses the short side at landscape/square", () => {
    const land = watermarkRect("bottom-right", 1920, 1080, 400, 200)!;
    expect(land.x + land.width).toBeCloseTo(1920 - 1080 * 0.04);
    expect(land.y + land.height).toBeCloseTo(1080 - 1080 * 0.04);
    expect(land.height).toBeLessThanOrEqual(1080 * 0.12);
    const square = watermarkRect("top-left", 1080, 1080, 400, 200)!;
    expect(square.x).toBeCloseTo(1080 * 0.04);
    expect(square.y).toBeCloseTo(1080 * 0.04);
  });
});
