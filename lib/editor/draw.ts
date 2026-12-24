import {
  activeWordElapsedSec,
  activeWordIndex,
  captionPopScale,
  captionWordState,
  clamp01,
  overlayCenterYFraction,
  resolveCaptionStyle,
  transitionState,
  watermarkRect,
} from "./logic";
import type { Project, Scene } from "./types";
import { DEFAULT_WATERMARK_CORNER, DEFAULT_WATERMARK_OPACITY, TEMPLATES } from "./types";

export type MediaElement = HTMLImageElement | HTMLVideoElement;

function mediaDims(el: MediaElement): { w: number; h: number } {
  if (el instanceof HTMLVideoElement) return { w: el.videoWidth, h: el.videoHeight };
  return { w: el.naturalWidth, h: el.naturalHeight };
}

/**
 * Unit scale vs the 1080 reference, keyed to the frame's SHORT side.
 * At 9:16 that is the width (identical to the original vertical layout);
 * at 1:1 and 16:9 type and furniture keep the same size relative to the
 * short side instead of ballooning with the long side, so captions,
 * overlays, template chrome and the watermark reflow without clipping.
 */
function unit(width: number, height: number): number {
  return Math.min(width, height) / 1080;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  // A single token wider than the line (long URL/hashtag) is broken into
  // fitting chunks rather than drawn past the frame edge.
  const words: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (ctx.measureText(word).width <= maxWidth) { words.push(word); continue; }
    let chunk = "";
    for (const ch of word) {
      if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
        words.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    if (chunk) words.push(chunk);
  }
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Per-scene title / lower-third overlay, distinct from the captions. */
function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: Scene,
  accent: string,
): void {
  const overlay = scene.overlay;
  const text = overlay?.text.trim();
  if (!overlay || !text) return;
  const u = unit(width, height);
  const fontSize = 52 * u;
  ctx.font = `800 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  const leftAligned = overlay.position === "lower-third";
  const maxTextWidth = Math.min(width * (leftAligned ? 0.78 : 0.84), 1240 * u);
  const lines = wrapText(ctx, text, maxTextWidth).slice(0, 3);
  if (lines.length === 0) return;
  const lineHeight = fontSize * 1.2;
  const padX = 30 * u;
  const padY = 18 * u;
  const barW = overlay.style === "accent" ? 0 : 10 * u;
  const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const blockW = textW + padX * 2 + barW;
  const blockH = lines.length * lineHeight + padY * 2;
  const blockX = Math.min(
    Math.max(leftAligned ? width * 0.06 : (width - blockW) / 2, 8 * u),
    Math.max(8 * u, width - blockW - 8 * u),
  );
  const blockY = Math.min(
    Math.max(height * overlayCenterYFraction(overlay.position) - blockH / 2, 8 * u),
    Math.max(8 * u, height - blockH - 8 * u),
  );

  if (overlay.style !== "minimal") {
    ctx.fillStyle = overlay.style === "accent" ? accent : "rgba(0,0,0,0.65)";
    ctx.beginPath();
    ctx.roundRect(blockX, blockY, blockW, blockH, 20 * u);
    ctx.fill();
  }
  if (barW > 0) {
    ctx.fillStyle = accent;
    ctx.fillRect(blockX, blockY + 14 * u, barW, blockH - 28 * u);
  }
  ctx.textAlign = leftAligned ? "left" : "center";
  const textX = leftAligned ? blockX + barW + padX : width / 2;
  lines.forEach((line, i) => {
    const y = blockY + padY + lineHeight * (i + 0.5);
    if (overlay.style === "minimal") {
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillText(line, textX + 2 * u, y + 2 * u);
    }
    ctx.fillStyle = overlay.style === "accent" ? "#111111" : "#ffffff";
    ctx.fillText(line, textX, y);
  });
  ctx.textAlign = "center";
}

/** Logo/watermark in its corner, at the project's opacity. */
function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: Project,
  watermark: MediaElement | null,
): void {
  if (!project.watermark || !watermark) return;
  const { w: mw, h: mh } = mediaDims(watermark);
  const rect = watermarkRect(
    project.settings.watermarkCorner ?? DEFAULT_WATERMARK_CORNER,
    width,
    height,
    mw,
    mh,
  );
  if (!rect) return;
  const opacity = project.settings.watermarkOpacity;
  ctx.save();
  ctx.globalAlpha = clamp01(
    typeof opacity === "number" && Number.isFinite(opacity)
      ? opacity
      : DEFAULT_WATERMARK_OPACITY,
  );
  try {
    ctx.drawImage(watermark, rect.x, rect.y, rect.width, rect.height);
  } catch {
    /* tainted/unready image: frame still renders without the logo */
  }
  ctx.restore();
}


/**
 * Per-template frame furniture (everything except title/captions, which are
 * styled in drawFrame): news ticker band, listicle rail + number badge,
 * tutorial step badge + scene segments. Scene index comes from the project
 * scene list, so preview and export agree. Slice 1 overlays/watermark draw
 * after this and stay on top.
 */
function drawTemplateChrome(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: Project,
  scene: Scene | null,
  sceneProgress: number,
  accent: string,
): void {
  const u = unit(width, height);
  const template = project.settings.template;
  const sceneIndex = scene ? project.scenes.indexOf(scene) : -1;

  if (template === "news-flash") {
    // Ticker band behind the bottom captions, accent rule on top.
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.fillRect(0, height * 0.7, width, height * 0.22);
    ctx.fillStyle = accent;
    ctx.fillRect(0, height * 0.7, width, 8 * u);
  }
  if (template === "listicle") {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 14 * u, height);
    if (sceneIndex >= 0) {
      const r = 52 * u;
      const cx = width * 0.1;
      const cy = height * 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.font = `900 ${56 * u}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111111";
      ctx.fillText(String(sceneIndex + 1), cx, cy + 2 * u);
    }
  }
  if (template === "tutorial") {
    // Per-scene progress segments across the top.
    const count = Math.min(project.scenes.length, 20);
    if (count > 0) {
      const gap = 8 * u;
      const segW = (width * 0.88 - gap * (count - 1)) / count;
      for (let i = 0; i < count; i++) {
        const x = width * 0.06 + i * (segW + gap);
        ctx.fillStyle = "rgba(255,255,255,0.3)";
        ctx.fillRect(x, 36 * u, segW, 8 * u);
        const fill = sceneIndex < 0 ? 0 : i < sceneIndex ? 1 : i === sceneIndex ? clamp01(sceneProgress) : 0;
        if (fill > 0) {
          ctx.fillStyle = accent;
          ctx.fillRect(x, 36 * u, segW * fill, 8 * u);
        }
      }
    }
    if (sceneIndex >= 0) {
      const label = `STEP ${sceneIndex + 1}`;
      ctx.font = `800 ${40 * u}px Inter, system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 48 * u;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(width * 0.06, height * 0.1, w, 68 * u, 34 * u);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111111";
      ctx.fillText(label, width * 0.06 + w / 2, height * 0.1 + 36 * u);
    }
  }
}

/**
 * Draw one frame. Shared by the preview canvas and the exporter so what you
 * see is what exports. Coordinates are in output pixels at the project's
 * aspect ratio (9:16, 1:1 or 16:9); the preview uses the same code at a
 * smaller size, and layout scales off the short side (see unit()).
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: Project,
  scene: Scene | null,
  sceneProgress: number,
  media: MediaElement | null,
  overallProgress = sceneProgress,
  watermark: MediaElement | null = null,
): void {
  const tpl = TEMPLATES[project.settings.template];
  // Workspace brand-kit accent override (Slice 6); absent = template accent.
  const accent = project.settings.accentColor ?? tpl.accent;
  const u = unit(width, height); // unit scale vs 1080 short-side reference

  // Background
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#171717");
  grad.addColorStop(1, "#000000");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Scene layer, with the scene's transition-in applied. Title, captions,
  // overlay and watermark stay put while the visual transitions.
  const transition = scene
    ? transitionState(scene.transition, sceneProgress * scene.durationSec, scene.durationSec)
    : null;
  ctx.save();
  if (transition) {
    ctx.globalAlpha = transition.alpha;
    if (transition.offsetXFraction !== 0) {
      ctx.translate(transition.offsetXFraction * width, 0);
    }
    if (transition.scale !== 1) {
      ctx.translate(width / 2, height / 2);
      ctx.scale(transition.scale, transition.scale);
      ctx.translate(-width / 2, -height / 2);
    }
  }
  if (scene && media) {
    const { w: mw, h: mh } = mediaDims(media);
    if (mw > 0 && mh > 0) {
      const zoom = scene.kenBurns ? 1 + 0.12 * sceneProgress : 1;
      const scale =
        (scene.fit === "fill" ? Math.max(width / mw, height / mh) : Math.min(width / mw, height / mh)) * zoom;
      const dw = mw * scale;
      const dh = mh * scale;
      try {
        ctx.drawImage(media, (width - dw) / 2, (height - dh) / 2, dw, dh);
      } catch {
        /* tainted/unready media: background + captions still render */
      }
    }
  } else if (scene) {
    // No media: accent-tinted panel so the scene still reads as designed.
    ctx.fillStyle = accent + "22";
    ctx.fillRect(0, height * 0.3, width, height * 0.4);
  }
  ctx.restore();

  // Readability overlay
  const overlay = ctx.createLinearGradient(0, height * 0.45, 0, height);
  overlay.addColorStop(0, "rgba(0,0,0,0)");
  overlay.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, width, height);
  if (project.settings.template === "facts-quotes" || project.settings.template === "quote-card") {
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, width, height);
  }

  drawTemplateChrome(ctx, width, height, project, scene, sceneProgress, accent);

  // Title treatment (per template)
  if (project.settings.showTitle && project.title.trim()) {
    const template = project.settings.template;
    ctx.textBaseline = "top";
    if (template === "product-promo") {
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, width, 14 * u);
    }
    if (template === "news-flash") {
      // Headline banner across the top; title sits inside it.
      ctx.font = `900 ${54 * u}px Inter, system-ui, sans-serif`;
      const lines = wrapText(ctx, project.title.trim(), Math.min(width * 0.88, 1600 * u)).slice(0, 2);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, width, 56 * u + lines.length * 64 * u);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      lines.forEach((line, i) => ctx.fillText(line, width / 2, 36 * u + i * 64 * u));
    } else if (template === "quote-card") {
      ctx.textAlign = "center";
      ctx.font = `italic 600 ${48 * u}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = accent;
      wrapText(ctx, project.title.trim(), Math.min(width * 0.82, 1300 * u))
        .slice(0, 2)
        .forEach((line, i) => ctx.fillText(line, width / 2, 72 * u + i * 58 * u));
    } else if (template === "listicle" || template === "tutorial") {
      // Left-aligned title clear of the badge, accent underline.
      const x = width * 0.06;
      const top = template === "tutorial"
        ? Math.max(height * 0.155, height * 0.1 + 84 * u)
        : Math.max(height * 0.215, height * 0.16 + 64 * u);
      ctx.textAlign = "left";
      ctx.font = `800 ${54 * u}px Inter, system-ui, sans-serif`;
      const lines = wrapText(ctx, project.title.trim(), Math.min(width * 0.86, 1500 * u)).slice(0, 2);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      lines.forEach((line, i) => ctx.fillText(line, x + 2 * u, top + i * 64 * u + 2 * u));
      ctx.fillStyle = "#ffffff";
      lines.forEach((line, i) => ctx.fillText(line, x, top + i * 64 * u));
      ctx.fillStyle = accent;
      ctx.fillRect(x, top + lines.length * 64 * u + 14 * u, 120 * u, 8 * u);
      ctx.textAlign = "center";
    } else {
      ctx.textAlign = "center";
      ctx.font = `800 ${54 * u}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      const titleLines = wrapText(ctx, project.title.trim(), Math.min(width * 0.86, 1500 * u)).slice(0, 2);
      titleLines.forEach((line, i) => {
        const y = 64 * u + i * 64 * u;
        ctx.fillText(line, width / 2 + 2 * u, y + 2 * u);
      });
      ctx.fillStyle = "#ffffff";
      titleLines.forEach((line, i) => ctx.fillText(line, width / 2, 64 * u + i * 64 * u));
    }
  }

  if (scene && scene.text.trim()) {
    // Captions in the selected style preset, with word-by-word animation.
    const style = resolveCaptionStyle(project.settings.captionStyle);
    const resolve = (c: string) => (c === "accent" ? accent : c);
    let fontSize = 64 * u * project.settings.captionSize * style.sizeScale;
    const setFont = (scale = 1) => {
      ctx.font = `${style.fontWeight} ${fontSize * scale}px Inter, system-ui, sans-serif`;
    };
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Cap the caption column at landscape widths; portrait/square unchanged.
    const maxWidth = Math.min(width * 0.88, 1440 * u);
    setFont();
    let lines = wrapText(ctx, scene.text, maxWidth);
    // Long captions shrink to fit the frame height (tighter at 1:1/16:9)
    // instead of running off the top/bottom edge.
    while (lines.length * fontSize * 1.22 > height * 0.72 && fontSize > 26 * u) {
      fontSize *= 0.92;
      setFont();
      lines = wrapText(ctx, scene.text, maxWidth);
    }
    const lineHeight = fontSize * 1.22;
    const blockH = lines.length * lineHeight;
    const pos = project.settings.captionPosition;
    const preferredY =
      pos === "top" ? height * 0.22 : pos === "center" ? height * 0.52 : height * 0.8;
    // Keep the whole caption block (pill/card included) inside the frame.
    const halfBlock = (blockH + (project.settings.template === "quote-card" ? 150 * u : 36 * u)) / 2;
    const centerY = Math.min(
      Math.max(preferredY, halfBlock + 8 * u),
      Math.max(halfBlock + 8 * u, height - halfBlock - 8 * u),
    );
    const startY = centerY - blockH / 2 + lineHeight / 2;
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));

    if (project.settings.template === "quote-card") {
      // Card panel + quote mark behind the (usually minimal) captions.
      const cardW = Math.min(width * 0.92, textW + 120 * u);
      const cardH = blockH + 150 * u;
      const cardX = (width - cardW) / 2;
      const cardY = centerY - cardH / 2;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 36 * u);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3 * u;
      ctx.stroke();
      ctx.font = `700 ${110 * u}px Georgia, "Times New Roman", serif`;
      ctx.fillStyle = accent;
      ctx.fillText("\u201C", width / 2, cardY + 58 * u);
      setFont();
    } else if (style.background !== "none") {
      // Caption backdrop pill in the preset's background colour.
      ctx.fillStyle = resolve(style.background);
      const pillW = Math.min(width * 0.94, textW + 56 * u);
      const pillX = (width - pillW) / 2;
      const pillY = startY - lineHeight / 2 - 18 * u;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, blockH + 36 * u, 28 * u);
      ctx.fill();
    }

    // Accurate timing from transcript word timings when available;
    // otherwise approximate evenly across the scene.
    const activeWord = activeWordIndex(scene, sceneProgress, project.settings.wordHighlight);
    const popScale =
      style.animation === "pop" && activeWord >= 0
        ? captionPopScale(activeWordElapsedSec(scene, sceneProgress, activeWord))
        : 1;
    let wordIndex = 0;
    lines.forEach((line, li) => {
      const lineWords = line.split(/\s+/).filter(Boolean);
      const widths = lineWords.map((w) => ctx.measureText(w).width);
      const spaceW = ctx.measureText(" ").width;
      const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * (lineWords.length - 1);
      let x = (width - totalW) / 2;
      const y = startY + li * lineHeight;
      lineWords.forEach((word, wi) => {
        const state = captionWordState(style.animation, wordIndex, activeWord);
        ctx.textAlign = "left";
        if (state === "active" && style.animation === "box") {
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.roundRect(x - 10 * u, y - fontSize * 0.62, widths[wi] + 20 * u, fontSize * 1.24, 14 * u);
          ctx.fill();
        }
        if (style.background === "none" && project.settings.template !== "quote-card") {
          // Minimal preset: soft shadow instead of a backdrop pill.
          ctx.fillStyle = "rgba(0,0,0,0.65)";
          ctx.fillText(word, x + 2 * u, y + 2 * u);
        }
        ctx.fillStyle =
          state === "active"
            ? resolve(style.highlightColor)
            : state === "upcoming"
              ? style.upcomingColor
              : style.textColor;
        if (state === "active" && style.animation === "pop" && popScale !== 1) {
          // Enlarged around the word's centre so the line does not reflow.
          setFont(popScale);
          const popW = ctx.measureText(word).width;
          ctx.fillText(word, x - (popW - widths[wi]) / 2, y);
          setFont();
        } else {
          ctx.fillText(word, x, y);
        }
        x += widths[wi] + spaceW;
        wordIndex++;
      });
    });
    ctx.textAlign = "center";
  }

  if (scene) drawTextOverlay(ctx, width, height, scene, accent);
  drawWatermark(ctx, width, height, project, watermark);

  if (!scene) return;
  // Progress bar
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(0, height - 10 * u, width, 10 * u);
  ctx.fillStyle = accent;
  ctx.fillRect(0, height - 10 * u, width * Math.min(1, Math.max(0, overallProgress)), 10 * u);
}
