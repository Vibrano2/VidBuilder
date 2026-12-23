import type { Project, Scene } from "./types";
import { TEMPLATES } from "./types";

export type MediaElement = HTMLImageElement | HTMLVideoElement;

function mediaDims(el: MediaElement): { w: number; h: number } {
  if (el instanceof HTMLVideoElement) return { w: el.videoWidth, h: el.videoHeight };
  return { w: el.naturalWidth, h: el.naturalHeight };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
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

/**
 * Draw one frame. Shared by the preview canvas and the exporter so what you
 * see is what exports. Coordinates are in output pixels (e.g. 1080×1920);
 * the preview uses the same code at a smaller size.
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
): void {
  const tpl = TEMPLATES[project.settings.template];
  const u = width / 1080; // unit scale vs 1080-wide reference

  // Background
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, "#171717");
  grad.addColorStop(1, "#000000");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Scene media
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
    ctx.fillStyle = tpl.accent + "22";
    ctx.fillRect(0, height * 0.3, width, height * 0.4);
  }

  // Readability overlay
  const overlay = ctx.createLinearGradient(0, height * 0.45, 0, height);
  overlay.addColorStop(0, "rgba(0,0,0,0)");
  overlay.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, width, height);
  if (project.settings.template === "facts-quotes") {
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, width, height);
  }

  // Title treatment
  if (project.settings.showTitle && project.title.trim()) {
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (project.settings.template === "product-promo") {
      ctx.fillStyle = tpl.accent;
      ctx.fillRect(0, 0, width, 14 * u);
    }
    ctx.font = `800 ${54 * u}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    const titleLines = wrapText(ctx, project.title.trim(), width * 0.86).slice(0, 2);
    titleLines.forEach((line, i) => {
      const y = 64 * u + i * 64 * u;
      ctx.fillText(line, width / 2 + 2 * u, y + 2 * u);
    });
    ctx.fillStyle = "#ffffff";
    titleLines.forEach((line, i) => ctx.fillText(line, width / 2, 64 * u + i * 64 * u));
  }

  if (!scene) return;

  // Captions with optional word-by-word highlight
  const fontSize = 64 * u * project.settings.captionSize;
  ctx.font = `800 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const maxWidth = width * 0.88;
  const words = scene.text.split(/\s+/).filter(Boolean);
  const lines = wrapText(ctx, scene.text, maxWidth);
  const lineHeight = fontSize * 1.22;
  const blockH = lines.length * lineHeight;
  const pos = project.settings.captionPosition;
  const centerY =
    pos === "top" ? height * 0.22 : pos === "center" ? height * 0.52 : height * 0.8;
  const startY = centerY - blockH / 2 + lineHeight / 2;

  // Caption backdrop pill
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  const pillW = Math.min(width * 0.94, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 56 * u);
  const pillX = (width - pillW) / 2;
  const pillY = startY - lineHeight / 2 - 18 * u;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, blockH + 36 * u, 28 * u);
  ctx.fill();

  // Accurate highlight from transcript word timings when available;
  // otherwise approximate evenly across the scene.
  let activeWord = -1;
  if (project.settings.wordHighlight && words.length > 0) {
    const timings = scene.wordTimings;
    if (timings && timings.length > 0) {
      const t = sceneProgress * scene.durationSec;
      let idx = timings.findIndex((w) => t < w.endSec);
      if (idx < 0) idx = timings.length - 1;
      activeWord = Math.min(words.length - 1, Math.round((idx / timings.length) * words.length));
    } else {
      activeWord = Math.min(words.length - 1, Math.floor(sceneProgress * words.length));
    }
  }
  let wordIndex = 0;
  lines.forEach((line, li) => {
    const lineWords = line.split(/\s+/).filter(Boolean);
    const widths = lineWords.map((w) => ctx.measureText(w).width);
    const spaceW = ctx.measureText(" ").width;
    const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * (lineWords.length - 1);
    let x = (width - totalW) / 2;
    const y = startY + li * lineHeight;
    lineWords.forEach((word, wi) => {
      ctx.textAlign = "left";
      ctx.fillStyle = wordIndex === activeWord ? tpl.accent : "#ffffff";
      ctx.fillText(word, x, y);
      x += widths[wi] + spaceW;
      wordIndex++;
    });
  });
  ctx.textAlign = "center";

  // Progress bar
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(0, height - 10 * u, width, 10 * u);
  ctx.fillStyle = tpl.accent;
  ctx.fillRect(0, height - 10 * u, width * Math.min(1, Math.max(0, overallProgress)), 10 * u);
}
