import { beforeAll, describe, expect, it } from "vitest";
import { drawFrame, type MediaElement } from "./draw";
import { exportSize, scenesFromScript } from "./logic";
import {
  ASPECT_RATIOS,
  CAPTION_STYLE_IDS,
  TEMPLATES,
  TEMPLATE_IDS,
  emptyProject,
  type CaptionStyleId,
  type Project,
  type TemplateId,
} from "./types";

/** Minimal recording canvas context: enough for drawFrame, no DOM needed.
 *  Preview and export both call drawFrame, so this covers both paths. */
function fakeCtx() {
  const calls: { name: string; args: unknown[]; fillStyle: unknown; font: string; textAlign: string }[] = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push({ name, args, fillStyle: ctx.fillStyle, font: ctx.font, textAlign: ctx.textAlign });
  };
  const ctx = {
    calls,
    fillStyle: "" as unknown,
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    globalAlpha: 1,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    save: record("save"),
    restore: record("restore"),
    translate: record("translate"),
    scale: record("scale"),
    fillRect: record("fillRect"),
    beginPath: record("beginPath"),
    arc: record("arc"),
    stroke: record("stroke"),
    roundRect: record("roundRect"),
    fill: record("fill"),
    fillText: record("fillText"),
    drawImage: record("drawImage"),
    // Font-aware enough for layout assertions: ~0.5em average glyph width.
    measureText: (text: string) => {
      const size = Number(ctx.font.match(/([\d.]+)px/)?.[1] ?? 16);
      return { width: text.length * size * 0.5 };
    },
  };
  return ctx;
}

type FakeCtx = ReturnType<typeof fakeCtx>;

function draw(
  project: Project,
  progress: number,
  watermark: MediaElement | null = null,
  sceneIndex = 0,
): FakeCtx {
  const ctx = fakeCtx();
  drawFrame(
    ctx as unknown as CanvasRenderingContext2D,
    1080,
    1920,
    project,
    project.scenes[sceneIndex],
    progress,
    null,
    progress,
    watermark,
  );
  return ctx;
}

function projectWith(transition: Project["scenes"][number]["transition"]): Project {
  const p = emptyProject();
  p.scenes = scenesFromScript("A scene with captions.");
  p.scenes[0].durationSec = 3;
  p.scenes[0].transition = transition;
  return p;
}

beforeAll(() => {
  // mediaDims uses `instanceof HTMLVideoElement`; node has no DOM classes.
  (globalThis as Record<string, unknown>).HTMLVideoElement = class {};
});

describe("drawFrame transitions (shared preview/export path)", () => {
  it("fade draws the scene layer below full alpha mid-transition", () => {
    // The fake ctx records save/restore without applying them, so the
    // alpha drawFrame set for the scene layer is still readable after.
    const ctx = fakeCtx();
    const p = projectWith("fade");
    // 0.1s into a 3s scene: inside the 0.45s fade window.
    drawFrame(
      ctx as unknown as CanvasRenderingContext2D,
      1080, 1920, p, p.scenes[0], 0.1 / 3, null, 0,
    );
    expect(ctx.globalAlpha).toBeGreaterThan(0);
    expect(ctx.globalAlpha).toBeLessThan(1);
  });

  it("slide translates the scene layer, zoom scales it, none does neither", () => {
    const slide = draw(projectWith("slide"), 0.1 / 3);
    const translates = slide.calls.filter((c) => c.name === "translate");
    expect(translates.length).toBeGreaterThan(0);
    expect(translates[0].args[0] as number).toBeGreaterThan(0);

    const zoom = draw(projectWith("zoom"), 0.1 / 3);
    const scales = zoom.calls.filter((c) => c.name === "scale");
    expect(scales.length).toBe(1);
    expect(scales[0].args[0] as number).toBeGreaterThan(1);

    const none = draw(projectWith("none"), 0.1 / 3);
    expect(none.calls.some((c) => c.name === "translate")).toBe(false);
    expect(none.calls.some((c) => c.name === "scale")).toBe(false);
    expect(none.globalAlpha).toBe(1);
  });

  it("transition is finished later in the scene", () => {
    const late = draw(projectWith("slide"), 0.9);
    expect(late.calls.some((c) => c.name === "translate")).toBe(false);
    expect(late.globalAlpha).toBe(1);
  });
});

describe("drawFrame overlay + watermark", () => {
  it("draws overlay text in addition to captions", () => {
    const p = projectWith("none");
    p.scenes[0].overlay = { text: "Chapter One", position: "lower-third", style: "banner" };
    const ctx = draw(p, 0.5);
    const texts = ctx.calls.filter((c) => c.name === "fillText").map((c) => c.args[0]);
    expect(texts).toContain("Chapter One");
    expect(texts).toContain("scene"); // caption words still drawn
  });

  it("empty overlay text draws nothing extra", () => {
    const p = projectWith("none");
    p.scenes[0].overlay = { text: "  ", position: "top", style: "accent" };
    const withEmpty = draw(p, 0.5).calls.filter((c) => c.name === "fillText").length;
    const without = draw(projectWith("none"), 0.5).calls.filter(
      (c) => c.name === "fillText",
    ).length;
    expect(withEmpty).toBe(without);
  });

  it("draws the watermark image at the project opacity", () => {
    const p = projectWith("none");
    p.watermark = {
      mediaId: "logo1", kind: "image", name: "logo.png", mime: "image/png",
      size: 10, source: "upload",
    };
    p.settings.watermarkOpacity = 0.5;
    const logo = { naturalWidth: 400, naturalHeight: 200 } as unknown as MediaElement;
    const ctx = draw(p, 0.5, logo);
    const images = ctx.calls.filter((c) => c.name === "drawImage");
    expect(images.length).toBe(1);
    expect(images[0].args[0]).toBe(logo);
    // Bottom-right corner: x + width inside the frame's right margin.
    const [, x, , w] = images[0].args as [unknown, number, number, number, number];
    expect(x + w).toBeCloseTo(1080 * 0.96);
  });

  it("no watermark ref means no logo drawn, even if an element is passed", () => {
    const logo = { naturalWidth: 400, naturalHeight: 200 } as unknown as MediaElement;
    const ctx = draw(projectWith("none"), 0.5, logo);
    expect(ctx.calls.some((c) => c.name === "drawImage")).toBe(false);
  });
});

function styledProject(template: TemplateId, captionStyle?: CaptionStyleId): Project {
  const p = emptyProject();
  p.title = "Big headline here";
  p.scenes = scenesFromScript("First scene words here. Second scene follows on.");
  p.scenes.forEach((sc) => { sc.durationSec = 3; });
  p.settings.template = template;
  p.settings.captionPosition = TEMPLATES[template].captionPosition;
  p.settings.captionStyle = captionStyle ?? TEMPLATES[template].captionStyle;
  return p;
}
const textsOf = (ctx: FakeCtx) =>
  ctx.calls.filter((c) => c.name === "fillText").map((c) => c.args[0]);

describe("drawFrame new templates (shared preview/export path)", () => {
  it("every template draws title and captions", () => {
    for (const id of TEMPLATE_IDS) {
      const ctx = draw(styledProject(id), 0.5);
      expect(textsOf(ctx)).toContain("scene");
      expect(textsOf(ctx).join(" ")).toContain("headline");
    }
  });

  it("news-flash draws an accent headline banner and ticker band", () => {
    const ctx = draw(styledProject("news-flash"), 0.5);
    const rects = ctx.calls.filter((c) => c.name === "fillRect");
    // Full-width accent banner at the very top.
    expect(rects.some((c) => c.args[0] === 0 && c.args[1] === 0 && c.args[2] === 1080
      && c.fillStyle === TEMPLATES["news-flash"].accent)).toBe(true);
    // Ticker band behind the bottom captions.
    expect(rects.some((c) => c.args[1] === 1920 * 0.7 && c.args[2] === 1080)).toBe(true);
  });

  it("quote-card draws a stroked card and quote mark around centered captions", () => {
    const ctx = draw(styledProject("quote-card"), 0.5);
    expect(ctx.calls.some((c) => c.name === "stroke")).toBe(true);
    expect(textsOf(ctx)).toContain("\u201C");
    expect(textsOf(ctx)).toContain("scene");
  });

  it("listicle numbers scenes and draws the accent rail", () => {
    const p = styledProject("listicle");
    expect(textsOf(draw(p, 0.5, null, 0))).toContain("1");
    expect(textsOf(draw(p, 0.5, null, 1))).toContain("2");
    const ctx = draw(p, 0.5);
    expect(ctx.calls.some((c) => c.name === "arc")).toBe(true);
    expect(ctx.calls.some((c) => c.name === "fillRect" && c.args[0] === 0
      && c.args[3] === 1920 && c.fillStyle === TEMPLATES.listicle.accent)).toBe(true);
  });

  it("tutorial labels the step and draws per-scene segments", () => {
    const p = styledProject("tutorial");
    expect(textsOf(draw(p, 0.5, null, 0))).toContain("STEP 1");
    expect(textsOf(draw(p, 0.5, null, 1))).toContain("STEP 2");
    const segments = draw(p, 0.5).calls.filter(
      (c) => c.name === "fillRect" && c.args[1] === 36 && c.args[3] === 8,
    );
    expect(segments.length).toBeGreaterThanOrEqual(2); // track + fill
  });

  it("Slice 1 transitions/overlays still apply on a new template", () => {
    const p = styledProject("listicle");
    p.scenes[0].transition = "slide";
    p.scenes[0].overlay = { text: "Chapter One", position: "lower-third", style: "banner" };
    const ctx = draw(p, 0.1 / 3);
    expect(ctx.calls.some((c) => c.name === "translate")).toBe(true);
    expect(textsOf(ctx)).toContain("Chapter One");
    expect(textsOf(ctx)).toContain("1");
  });
});

describe("drawFrame caption styles", () => {
  it("every preset draws the caption words", () => {
    for (const id of CAPTION_STYLE_IDS) {
      const ctx = draw(styledProject("faceless-story", id), 0.5);
      expect(textsOf(ctx)).toContain("scene");
    }
  });

  it("classic: 800 weight, active word in accent on a dark pill", () => {
    const ctx = draw(styledProject("faceless-story", "classic"), 0.1);
    const words = ctx.calls.filter((c) => c.name === "fillText" && c.args[0] === "First");
    expect(words[0].font).toContain("800");
    expect(words[0].fillStyle).toBe(TEMPLATES["faceless-story"].accent);
  });

  it("bold-pop: 900 weight, dark words, active word enlarged at pop start", () => {
    const p = styledProject("faceless-story", "bold-pop");
    const early = draw(p, 0.001);
    const active = early.calls.find((c) => c.name === "fillText" && c.args[0] === "First")!;
    expect(active.font).toContain("900");
    const size = Number(active.font.match(/([\d.]+)px/)![1]);
    // Base is 64 * 1.12; popped active word is larger still.
    expect(size).toBeGreaterThan(64 * 1.12);
    const later = draw(p, 0.5); // active word has moved on
    const plain = later.calls.find((c) => c.name === "fillText" && c.args[0] === "First")!;
    expect(plain.fillStyle).toBe("#111111");
  });

  it("karaoke dims upcoming words and lights the active one", () => {
    const ctx = draw(styledProject("faceless-story", "karaoke"), 0.1);
    const byWord = new Map(
      ctx.calls.filter((c) => c.name === "fillText").map((c) => [c.args[0], c.fillStyle]),
    );
    expect(byWord.get("First")).toBe(TEMPLATES["faceless-story"].accent);
    expect(byWord.get("words")).toBe("rgba(255,255,255,0.4)");
  });

  it("highlight-box boxes the active word in accent with dark text", () => {
    const ctx = draw(styledProject("faceless-story", "highlight-box"), 0.1);
    const active = ctx.calls.find((c) => c.name === "fillText" && c.args[0] === "First")!;
    expect(active.fillStyle).toBe("#111111");
    expect(ctx.calls.some((c) => c.name === "roundRect"
      && c.fillStyle === TEMPLATES["faceless-story"].accent)).toBe(true);
  });

  it("minimal: lighter smaller font, shadow instead of a backdrop pill", () => {
    const minimal = draw(styledProject("faceless-story", "minimal"), 0.5);
    const classic = draw(styledProject("faceless-story", "classic"), 0.5);
    const word = minimal.calls.find((c) => c.name === "fillText" && c.args[0] === "scene")!;
    expect(word.font).toContain("600");
    const pills = (ctx: FakeCtx) => ctx.calls.filter((c) => c.name === "roundRect").length;
    expect(pills(minimal)).toBeLessThan(pills(classic));
    // Shadow pass draws each caption word twice.
    expect(textsOf(minimal).filter((t) => t === "scene").length).toBe(2);
  });

  it("word highlight off leaves every word in the preset text colour", () => {
    const p = styledProject("faceless-story", "karaoke");
    p.settings.wordHighlight = false;
    const ctx = draw(p, 0.5);
    const word = ctx.calls.find((c) => c.name === "fillText" && c.args[0] === "words")!;
    expect(word.fillStyle).toBe("#ffffff");
  });
});

describe("drawFrame aspect ratios (shared preview/export path)", () => {
  function drawAt(
    project: Project,
    width: number,
    height: number,
    progress = 0.5,
    watermark: MediaElement | null = null,
  ): FakeCtx {
    const ctx = fakeCtx();
    drawFrame(
      ctx as unknown as CanvasRenderingContext2D,
      width, height, project, project.scenes[0], progress, null, progress, watermark,
    );
    return ctx;
  }

  /** Every fillText lands inside the frame (approx. glyph width 0.5em,
   *  matching the fake measureText), whatever the alignment. */
  function expectTextInsideFrame(ctx: FakeCtx, width: number, height: number) {
    for (const c of ctx.calls.filter((x) => x.name === "fillText")) {
      const [text, x, y] = c.args as [string, number, number];
      const size = Number(c.font.match(/([\d.]+)px/)![1]);
      const w = text.length * size * 0.5;
      const left = c.textAlign === "center" ? x - w / 2 : x;
      const right = c.textAlign === "center" ? x + w / 2 : x + w;
      expect(left, `"${text}" left edge`).toBeGreaterThanOrEqual(-1);
      expect(right, `"${text}" right edge`).toBeLessThanOrEqual(width + 1);
      expect(y, `"${text}" y`).toBeGreaterThanOrEqual(-1);
      expect(y, `"${text}" y`).toBeLessThanOrEqual(height + 1);
    }
  }

  it("every template draws title + captions inside the frame at each ratio/tier", () => {
    for (const ratio of ASPECT_RATIOS) {
      for (const tier of ["720", "1080"] as const) {
        const { width, height } = exportSize(ratio, tier);
        for (const id of TEMPLATE_IDS) {
          const p = styledProject(id);
          p.settings.aspectRatio = ratio;
          const ctx = drawAt(p, width, height);
          expect(textsOf(ctx)).toContain("scene");
          expect(textsOf(ctx).join(" ")).toContain("headline");
          expectTextInsideFrame(ctx, width, height);
        }
      }
    }
  });

  it("caption type scales off the short side, not the long side", () => {
    const p = styledProject("faceless-story", "classic");
    const captionSize = (ctx: FakeCtx) =>
      Number(ctx.calls.find((c) => c.name === "fillText" && c.args[0] === "scene")!
        .font.match(/([\d.]+)px/)![1]);
    // Same 1080 short side at all three ratios → same caption size.
    expect(captionSize(drawAt(p, 1080, 1920))).toBeCloseTo(64);
    expect(captionSize(drawAt(p, 1080, 1080))).toBeCloseTo(64);
    expect(captionSize(drawAt(p, 1920, 1080))).toBeCloseTo(64);
    // 720 tier scales down proportionally at every ratio.
    expect(captionSize(drawAt(p, 1280, 720))).toBeCloseTo(64 * (720 / 1080));
  });

  it("long captions shrink and stay inside 1:1 and 16:9 frames", () => {
    const longText = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    for (const [width, height] of [[1080, 1080], [1920, 1080], [720, 720], [1280, 720]] as const) {
      const p = styledProject("faceless-story", "classic");
      p.settings.captionPosition = "bottom";
      p.scenes[0].text = longText;
      const ctx = drawAt(p, width, height);
      // All words still drawn (shrunk, not truncated or clipped away).
      expect(textsOf(ctx)).toContain("word0");
      expect(textsOf(ctx)).toContain("word59");
      expectTextInsideFrame(ctx, width, height);
    }
  });

  it("a single over-long token wraps instead of running off the frame", () => {
    const p = styledProject("faceless-story", "classic");
    p.scenes[0].text = `see ${"x".repeat(120)} end`;
    for (const [width, height] of [[1080, 1080], [1920, 1080]] as const) {
      expectTextInsideFrame(drawAt(p, width, height), width, height);
    }
  });

  it("overlay and watermark stay inside the frame at each ratio", () => {
    for (const ratio of ASPECT_RATIOS) {
      const { width, height } = exportSize(ratio, "1080");
      const p = styledProject("listicle");
      p.settings.aspectRatio = ratio;
      p.scenes[0].overlay = {
        text: "A fairly long lower-third title that wraps",
        position: "lower-third", style: "banner",
      };
      p.scenes[0].transition = "slide";
      p.watermark = {
        mediaId: "logo1", kind: "image", name: "logo.png", mime: "image/png",
        size: 10, source: "upload",
      };
      const logo = { naturalWidth: 400, naturalHeight: 200 } as unknown as MediaElement;
      const ctx = drawAt(p, width, height, 0.1 / 3, logo);
      expect(ctx.calls.some((c) => c.name === "translate")).toBe(true); // transition still runs
      expect(textsOf(ctx).join(" ")).toContain("lower-third");
      expectTextInsideFrame(ctx, width, height);
      const [, x, y, w, h] = ctx.calls.find((c) => c.name === "drawImage")!
        .args as [unknown, number, number, number, number];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(width);
      expect(y + h).toBeLessThanOrEqual(height);
    }
  });

  it("every caption style draws inside 16:9 and 1:1 frames", () => {
    for (const id of CAPTION_STYLE_IDS) {
      for (const [width, height] of [[1920, 1080], [1080, 1080]] as const) {
        const ctx = drawAt(styledProject("tutorial", id), width, height, 0.1);
        expect(textsOf(ctx)).toContain("scene");
        expectTextInsideFrame(ctx, width, height);
      }
    }
  });
});
