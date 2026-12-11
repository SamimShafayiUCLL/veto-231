#!/usr/bin/env node
/* Veto PWA icons. Node built-ins only, no npm.
   Draws the Veto mark (the same geometry as the showcase favicon: a dark tile, a highlighter stroke, a V)
   with a supersampled signed-distance rasteriser and writes PNGs with a minimal encoder.
   The drawing and encoder code follow extension/build.mjs; they are copied here so the two folders stay independent.
     icons/veto-192.png            purpose "any"       rounded tile, transparent corners
     icons/veto-512.png            purpose "any"
     icons/veto-maskable-512.png   purpose "maskable"  full bleed; the V sits inside the 80% safe circle
     icons/apple-touch-icon.png    180 px, full bleed (iOS rounds the corners itself)
   Usage: node icons/make-icons.mjs */
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

// Colours from assets/veto.css: --ink (light) #111317, --mark #ffe14d, paper #ffffff.
const INK = [17, 19, 23], PAPER = [255, 255, 255], MARK = [255, 225, 77];

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r), qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  return Math.hypot(wx - vx * t, wy - vy * t);
}
// Inside the band through A-B of half-width `half`. `bleed` = ignore the segment's length (runs off the canvas).
function bandInside(px, py, ax, ay, bx, by, half, bleed) {
  const vx = bx - ax, vy = by - ay, len = Math.hypot(vx, vy);
  const t = ((px - ax) * vx + (py - ay) * vy) / len;
  const d = Math.abs((px - ax) * vy - (py - ay) * vx) / len;
  return (bleed || (t >= 0 && t <= len)) && d <= half;
}

/* One 28-unit grid for every variant (same as the favicon in index.html):
   highlighter stroke from (2,18.4) to (26,10.6), 7 units wide; V from (8.6,8.4) via (14,20) to (19.4,8.4).
   The V is paper white on the ink tile and turns ink where the highlighter crosses it,
   the way printed text stays dark under a highlighter. */
const BAND = [2, 18.4, 26, 10.6], BAND_HALF = 3.5;
const V = [[8.6, 8.4], [14, 20], [19.4, 8.4]];

function colourAt(x, y, variant, size) {
  const full = variant !== 'any';
  if (!full && sdRoundRect(x, y, 14, 14, 13.3, 13.3, 6.2) > 0) return null;      // transparent corners
  const vHalf = size <= 64 ? 1.75 : 1.5;
  const inBand = bandInside(x, y, BAND[0], BAND[1], BAND[2], BAND[3], BAND_HALF, full);
  const dv = Math.min(segDist(x, y, V[0][0], V[0][1], V[1][0], V[1][1]), segDist(x, y, V[1][0], V[1][1], V[2][0], V[2][1]));
  if (dv <= vHalf) return inBand ? INK : PAPER;
  return inBand ? MARK : INK;
}

// The maskable safe zone is the centred circle of radius 0.4 x size (11.2 grid units). Check the V fits.
function vFitsSafeZone() {
  let worst = 0;
  for (const [x, y] of V) worst = Math.max(worst, Math.hypot(x - 14, y - 14) + 1.5);
  return { worst: +worst.toFixed(2), limit: 11.2, ok: worst <= 11.2 };
}

function draw(size, variant) {
  const SS = 6;                                  // 6x6 samples per pixel
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((i + (sx + 0.5) / SS) / size) * 28;
          const y = ((j + (sy + 0.5) / SS) / size) * 28;
          const c = colourAt(x, y, variant, size);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
        }
      }
      const o = (j * size + i) * 4;
      if (a) { px[o] = Math.round(r / a); px[o + 1] = Math.round(g / a); px[o + 2] = Math.round(b / a); }
      px[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return px;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;                      // 8-bit RGBA, no interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;                   // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const OUT = [
  { file: 'veto-192.png', size: 192, variant: 'any' },
  { file: 'veto-512.png', size: 512, variant: 'any' },
  { file: 'veto-maskable-512.png', size: 512, variant: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, variant: 'maskable' }
];

mkdirSync(HERE, { recursive: true });
const fit = vFitsSafeZone();
if (!fit.ok) throw new Error('V leaves the maskable safe zone: ' + JSON.stringify(fit));
for (const o of OUT) {
  const png = encodePNG(o.size, o.size, draw(o.size, o.variant));
  writeFileSync(join(HERE, o.file), png);
  console.log(`  ${o.file.padEnd(24)} ${String(o.size).padStart(3)} px  ${String(png.length).padStart(7)} B  ${o.variant}`);
}
console.log(`  maskable safe zone: V reaches ${fit.worst} of ${fit.limit} grid units from the centre`);
