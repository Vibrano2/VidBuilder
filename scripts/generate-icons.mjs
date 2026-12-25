#!/usr/bin/env node
/**
 * Procedural PWA icon generation (Slice 8) — no image dependencies and
 * no third-party/copyrighted artwork. Draws the VidBuilder mark (a
 * vertical 9:16 phone outline with a play triangle, pale/sky blue on
 * the brand dark navy) with signed-distance functions, supersampled 4x,
 * and encodes PNGs with a hand-rolled encoder (node:zlib only).
 *
 * Usage: node scripts/generate-icons.mjs
 * Writes: public/icons/icon-192.png, icon-512.png,
 *         icon-maskable-512.png, apple-touch-icon.png (180)
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");

// ---- PNG encoder -----------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- Drawing (coordinates in unit space, origin centre, y down) ------------
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Signed distance to a rounded box centred at origin, half-extents b. */
function sdRoundBox(x, y, bx, by, r) {
  const qx = Math.abs(x) - (bx - r);
  const qy = Math.abs(y) - (by - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Signed distance to a triangle (play button, pointing right). */
function sdTriangle(x, y) {
  // Vertices: (-0.085,-0.13), (-0.085,0.13), (0.145,0)
  const pts = [
    [-0.085, -0.13],
    [-0.085, 0.13],
    [0.145, 0],
  ];
  let d = Infinity;
  let inside = true;
  for (let i = 0; i < 3; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % 3];
    const ex = x2 - x1;
    const ey = y2 - y1;
    const wx = x - x1;
    const wy = y - y1;
    const t = clamp01((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    // Vertices are ordered so the interior is right of every edge
    // (cross product <= 0 in y-down coordinates for this winding).
    if (ex * wy - ey * wx > 0) inside = false;
  }
  return (inside ? -1 : 1) * Math.sqrt(d); // negative inside, like sdRoundBox
}

const BG_TOP = [12, 36, 56]; // #0C2438 dark navy surface
const BG_BOTTOM = [7, 24, 38]; // #071826
const BLUE = [126, 211, 247]; // #7ED3F7 brand light blue
const WHITE = [230, 244, 254]; // #E6F4FE

/**
 * Colour at unit-space point. `scale` shrinks the mark into the maskable
 * safe zone; `rounded` clips corners (regular icons), otherwise the
 * background is full-bleed (maskable + Apple, which mask it themselves).
 */
function sample(x, y, { scale, rounded }, size) {
  const bg = mix(BG_TOP, BG_BOTTOM, clamp01(y + 0.5));
  let [r, g, b] = bg;
  let a = 255;
  if (rounded) {
    const d = sdRoundBox(x, y, 0.5, 0.5, 0.22);
    a = Math.round(255 * clamp01(0.5 - d * size));
    if (a === 0) return [0, 0, 0, 0];
  }
  const px = x / scale;
  const py = y / scale;
  // Phone outline: 9:16-ish rounded rect stroke.
  const phone = Math.abs(sdRoundBox(px, py, 0.21, 0.36, 0.07)) - 0.028;
  const phoneT = clamp01(0.5 - (phone / scale) * size);
  if (phoneT > 0) [r, g, b] = mix([r, g, b], BLUE, phoneT);
  // Play triangle.
  const play = sdTriangle(px, py);
  const playT = clamp01(0.5 - (play / scale) * size);
  if (playT > 0) [r, g, b] = mix([r, g, b], WHITE, playT);
  return [Math.round(r), Math.round(g), Math.round(b), a];
}

function render(size, options) {
  const SS = 4; // supersampling factor
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = (x + (sx + 0.5) / SS) / size - 0.5;
          const uy = (y + (sy + 0.5) / SS) / size - 0.5;
          const [sr, sg, sb, sa] = sample(ux, uy, options, size);
          // Premultiply so transparent corners don't bleed black.
          r += (sr * sa) / 255;
          g += (sg * sa) / 255;
          b += (sb * sa) / 255;
          a += sa;
        }
      }
      const n = SS * SS;
      const alpha = a / n;
      const i = (y * size + x) * 4;
      rgba[i] = alpha > 0 ? Math.round((r / n) * (255 / alpha)) : 0;
      rgba[i + 1] = alpha > 0 ? Math.round((g / n) * (255 / alpha)) : 0;
      rgba[i + 2] = alpha > 0 ? Math.round((b / n) * (255 / alpha)) : 0;
      rgba[i + 3] = Math.round(alpha);
    }
  }
  return encodePng(size, rgba);
}

mkdirSync(outDir, { recursive: true });
const icons = [
  ["icon-192.png", 192, { scale: 1, rounded: true }],
  ["icon-512.png", 512, { scale: 1, rounded: true }],
  // Maskable: full-bleed background, mark inside the 80% safe zone.
  ["icon-maskable-512.png", 512, { scale: 0.78, rounded: false }],
  // Apple touch icon: iOS applies its own mask; full-bleed, no alpha needed.
  ["apple-touch-icon.png", 180, { scale: 0.92, rounded: false }],
];
for (const [name, size, options] of icons) {
  const png = render(size, options);
  writeFileSync(path.join(outDir, name), png);
  console.log(`${name} ${size}x${size} ${png.length} bytes`);
}
