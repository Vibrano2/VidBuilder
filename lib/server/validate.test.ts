import { describe, expect, it } from "vitest";
import { scenesFromScript } from "@/lib/editor/logic";
import { emptyProject, type Project } from "@/lib/editor/types";
import { validateProjectData } from "./validate";

function projectWithScenes(): Project {
  const p = emptyProject();
  p.scenes = scenesFromScript("First scene. Second scene.");
  return p;
}

/** Strip fields added by transitions/overlays/watermark, as an old
 *  cloud project saved before they existed would look. */
function asOldProject(p: Project): unknown {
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
  delete raw.watermark;
  delete raw.libraryMusicId;
  for (const sc of raw.scenes as Record<string, unknown>[]) delete sc.sfx;
  return raw;
}

describe("validateProjectData transitions/overlays/watermark", () => {
  it("accepts old projects and materializes defaults", () => {
    const result = validateProjectData(asOldProject(projectWithScenes()));
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.data.scenes.map((s) => s.transition)).toEqual(["none", "none"]);
    expect(result.data.settings.watermarkCorner).toBe("bottom-right");
    expect(result.data.settings.watermarkOpacity).toBeCloseTo(0.85);
    expect(result.data.settings.captionStyle).toBe("classic");
    expect(result.data.settings.aspectRatio).toBe("9:16");
    expect(result.data.watermark).toBeUndefined();
  });

  it("accepts valid transition, overlay and watermark", () => {
    const p = projectWithScenes();
    p.scenes[0].transition = "slide";
    p.scenes[0].overlay = { text: "Chapter 1", position: "lower-third", style: "accent" };
    p.watermark = {
      mediaId: "logo1", kind: "image", name: "logo.png", mime: "image/png",
      size: 1234, source: "upload",
    };
    p.settings.watermarkCorner = "top-left";
    p.settings.watermarkOpacity = 0.5;
    const result = validateProjectData(p);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.data.scenes[0].transition).toBe("slide");
    expect(result.data.scenes[0].overlay?.text).toBe("Chapter 1");
    expect(result.data.watermark?.mediaId).toBe("logo1");
    expect(result.data.settings.watermarkCorner).toBe("top-left");
    expect(result.data.settings.watermarkOpacity).toBe(0.5);
  });

  it("rejects an unknown transition", () => {
    const p = projectWithScenes();
    p.scenes[0].transition = "spin" as never;
    expect("error" in validateProjectData(p)).toBe(true);
  });

  it("rejects malformed overlays", () => {
    const badPosition = projectWithScenes();
    badPosition.scenes[0].overlay = { text: "Hi", position: "middle", style: "banner" } as never;
    expect("error" in validateProjectData(badPosition)).toBe(true);

    const badStyle = projectWithScenes();
    badStyle.scenes[0].overlay = { text: "Hi", position: "top", style: "neon" } as never;
    expect("error" in validateProjectData(badStyle)).toBe(true);

    const tooLong = projectWithScenes();
    tooLong.scenes[0].overlay = { text: "x".repeat(201), position: "top", style: "banner" };
    expect("error" in validateProjectData(tooLong)).toBe(true);
  });

  it("rejects a non-image watermark and bad watermark settings", () => {
    const videoLogo = projectWithScenes();
    videoLogo.watermark = {
      mediaId: "v1", kind: "video", name: "logo.mp4", mime: "video/mp4",
      size: 10, source: "upload",
    };
    expect("error" in validateProjectData(videoLogo)).toBe(true);

    const badCorner = projectWithScenes();
    badCorner.settings.watermarkCorner = "centre" as never;
    expect("error" in validateProjectData(badCorner)).toBe(true);

    const badOpacity = projectWithScenes();
    badOpacity.settings.watermarkOpacity = 1.5;
    expect("error" in validateProjectData(badOpacity)).toBe(true);
  });
});

describe("validateProjectData templates + caption styles", () => {
  it("accepts every template and caption style", async () => {
    const { TEMPLATE_IDS, CAPTION_STYLE_IDS } = await import("@/lib/editor/types");
    for (const template of TEMPLATE_IDS) {
      for (const captionStyle of CAPTION_STYLE_IDS) {
        const p = projectWithScenes();
        p.settings.template = template;
        p.settings.captionStyle = captionStyle;
        const result = validateProjectData(p);
        expect("error" in result).toBe(false);
        if (!("error" in result)) {
          expect(result.template).toBe(template);
          expect(result.data.settings.captionStyle).toBe(captionStyle);
        }
      }
    }
  });

  it("rejects unknown template and caption style values", () => {
    const badTemplate = projectWithScenes();
    badTemplate.settings.template = "hologram" as never;
    expect("error" in validateProjectData(badTemplate)).toBe(true);

    const badStyle = projectWithScenes();
    badStyle.settings.captionStyle = "neon" as never;
    expect("error" in validateProjectData(badStyle)).toBe(true);
  });
});

describe("validateProjectData library music + SFX", () => {
  it("old projects validate with no library music/SFX and -6 dB SFX default", () => {
    const result = validateProjectData(asOldProject(projectWithScenes()));
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.data.libraryMusicId).toBeUndefined();
    expect(result.data.scenes.every((sc) => sc.sfx === undefined)).toBe(true);
    expect(result.data.settings.sfxVolume).toBeCloseTo(10 ** (-6 / 20), 12);
  });

  it("accepts every library track and SFX id", async () => {
    const { MUSIC_TRACK_IDS, SFX_IDS } = await import("@/lib/editor/types");
    for (const track of MUSIC_TRACK_IDS) {
      const p = projectWithScenes();
      p.libraryMusicId = track;
      const result = validateProjectData(p);
      expect("error" in result).toBe(false);
      if (!("error" in result)) expect(result.data.libraryMusicId).toBe(track);
    }
    for (const sfx of SFX_IDS) {
      const p = projectWithScenes();
      p.scenes[0].sfx = sfx;
      p.settings.sfxVolume = 0.5;
      const result = validateProjectData(p);
      expect("error" in result).toBe(false);
      if (!("error" in result)) expect(result.data.scenes[0].sfx).toBe(sfx);
    }
  });

  it("rejects unknown library track, SFX id and bad SFX volume", () => {
    const badTrack = projectWithScenes();
    badTrack.libraryMusicId = "top-40-hit" as never;
    expect("error" in validateProjectData(badTrack)).toBe(true);

    const badSfx = projectWithScenes();
    badSfx.scenes[0].sfx = "airhorn" as never;
    expect("error" in validateProjectData(badSfx)).toBe(true);

    const badVolume = projectWithScenes();
    badVolume.settings.sfxVolume = 1.5;
    expect("error" in validateProjectData(badVolume)).toBe(true);
  });
});

describe("validateProjectData aspect ratios", () => {
  it("accepts every aspect ratio and preserves it", async () => {
    const { ASPECT_RATIOS } = await import("@/lib/editor/types");
    for (const aspectRatio of ASPECT_RATIOS) {
      const p = projectWithScenes();
      p.settings.aspectRatio = aspectRatio;
      const result = validateProjectData(p);
      expect("error" in result).toBe(false);
      if (!("error" in result)) expect(result.data.settings.aspectRatio).toBe(aspectRatio);
    }
  });

  it("rejects an unknown aspect ratio", () => {
    const p = projectWithScenes();
    p.settings.aspectRatio = "4:3" as never;
    expect("error" in validateProjectData(p)).toBe(true);
  });
});
