#!/usr/bin/env node
/* Veto extension build: makes extension/ a self-contained, loadable folder. Node built-ins only.
   1. copies the shared core from ../core into vendor/ (the extension runs the exact same files as the showcase),
   2. writes vendor/SOURCES.json (bytes + SHA-256 of each copy, so anyone can check nothing was altered),
   3. keeps manifest.json's content-script list in step with the vendor files that exist,
   4. draws the toolbar icons (16/32/48/128 px PNG) from the Veto mark with a tiny PNG encoder.
   Usage: node build.mjs            (from anywhere) */
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = join(HERE, '..', 'core');
const VENDOR = join(HERE, 'vendor');
const ICONS = join(HERE, 'icons');

// Order matters: each file may use the ones before it. Injected = runs in every page's content script.
export const CORE_FILES = [
  { name: 'veto-i18n.js', injected: true, required: true },
  { name: 'veto-tiny-weights.js', injected: true, required: true },
  { name: 'veto-tiny.js', injected: true, required: true },
  { name: 'veto-core.js', injected: true, required: true },
  { name: 'veto-html.js', injected: false, required: true },   // options page only: the content script reads the live DOM
  { name: 'veto-guard.js', injected: false, required: false },   // agent-only; vendored for completeness
  { name: 'veto-sensor.js', injected: true, required: true },
  { name: 'veto-msg.js', injected: false, required: true }      // message check; loaded by the popup only, never in pages
];
export const OWN_CONTENT = ['lib/strings.js', 'lib/settings.js', 'lib/feedback.js', 'lib/dom.js', 'lib/commit.js', 'content.js'];
// Runs before the engine files: in a frame too small to show anything it marks Veto to be skipped, and the files after it return at once.
export const PRE_CONTENT = ['lib/frame.js'];
export const contentScripts = (core) => PRE_CONTENT.concat(core, OWN_CONTENT);

const log = (...a) => console.log(...a);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// ---------- 1 + 2. vendor the core ----------
function vendor() {
  mkdirSync(VENDOR, { recursive: true });
  const sources = { from: '../core', files: {} };
  const missing = [];
  for (const f of CORE_FILES) {
    const src = join(CORE, f.name);
    if (!existsSync(src)) { missing.push(f); continue; }
    const buf = readFileSync(src);
    copyFileSync(src, join(VENDOR, f.name));
    sources.files[f.name] = { bytes: buf.length, sha256: sha256(buf), injected: f.injected };
    log(`  vendor  ${f.name.padEnd(22)} ${String(buf.length).padStart(8)} B`);
  }
  // A file that disappeared from core/ must not linger in vendor/ with stale code.
  for (const f of missing) {
    const stale = join(VENDOR, f.name);
    if (existsSync(stale)) writeFileSync(stale, `/* ${f.name}: not present in ../core at build time */\n`);
  }
  writeFileSync(join(VENDOR, 'SOURCES.json'), JSON.stringify(sources, null, 2) + '\n');
  return { sources, missing };
}

/* Checks that vendor/ is exactly what ../core produces and that the manifest lists what the build would list.
   Returns a list of problems (empty = fine). pack.mjs calls it before it packs anything, so a stale or edited vendor copy can
   never reach a store package. */
export function verifyVendor() {
  const problems = [];
  let sources = null;
  try { sources = JSON.parse(readFileSync(join(VENDOR, 'SOURCES.json'), 'utf8')); } catch (e) { return ['vendor/SOURCES.json is missing or unreadable: run node extension/build.mjs']; }
  for (const f of CORE_FILES) {
    const src = join(CORE, f.name), dst = join(VENDOR, f.name);
    if (!existsSync(src)) { if (f.required) problems.push(`core/${f.name} is missing`); continue; }
    const want = sha256(readFileSync(src));
    if (!existsSync(dst)) { problems.push(`vendor/${f.name} is missing`); continue; }
    if (sha256(readFileSync(dst)) !== want) problems.push(`vendor/${f.name} differs from core/${f.name}`);
    const rec = sources.files && sources.files[f.name];
    if (!rec || rec.sha256 !== want) problems.push(`vendor/SOURCES.json has no matching hash for ${f.name}`);
  }
  try {
    const m = JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8'));
    const expect = contentScripts(CORE_FILES.filter((f) => f.injected && existsSync(join(CORE, f.name))).map((f) => 'vendor/' + f.name));
    if (JSON.stringify(m.content_scripts[0].js) !== JSON.stringify(expect)) problems.push('manifest.json content-script list is out of step with the build');
  } catch (e) { problems.push('manifest.json unreadable: ' + e.message); }
  return problems;
}

// ---------- 3. manifest content scripts ----------
function syncManifest(sources) {
  const path = join(HERE, 'manifest.json');
  const m = JSON.parse(readFileSync(path, 'utf8'));
  const js = contentScripts(CORE_FILES.filter((f) => f.injected && sources.files[f.name]).map((f) => 'vendor/' + f.name));
  const before = JSON.stringify(m.content_scripts[0].js);
  m.content_scripts[0].js = js;
  if (JSON.stringify(js) !== before) {
    writeFileSync(path, JSON.stringify(m, null, 2) + '\n');
    log('  manifest: content-script list updated');
  }
  for (const f of js) if (!existsSync(join(HERE, f))) throw new Error('manifest lists a missing file: ' + f);
  return js;
}

// ---------- 4. icons: a signed-distance rasteriser + a minimal PNG encoder ----------
// Brand ultramarine from assets/veto.css (--act, light) and paper white: the same mark as the showcase favicon.
const BRAND = [34, 51, 196], PAPER = [255, 255, 255];

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r), qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  return Math.hypot(wx - vx * t, wy - vy * t);
}
// Perpendicular distance to the infinite band through A-B, limited to the segment's length (butt caps).
function bandInside(px, py, ax, ay, bx, by, half) {
  const vx = bx - ax, vy = by - ay, len = Math.hypot(vx, vy);
  const t = ((px - ax) * vx + (py - ay) * vy) / len;
  const d = Math.abs((px - ax) * vy - (py - ay) * vx) / len;
  return t >= 0 && t <= len && d <= half;
}

/* The Veto mark on a 28-unit grid (same geometry as the showcase favicon): a white V on an ultramarine tile.
   Small sizes get slightly heavier strokes so the V survives at 16 px. */
function colourAt(x, y, size) {
  const vStroke = size <= 16 ? 4 : size <= 32 ? 3.6 : 3.2;
  if (sdRoundRect(x, y, 14, 14, 14, 14, 6) > 0) return null;
  const dv = Math.min(segDist(x, y, 8.4, 8.2, 14, 20.2), segDist(x, y, 14, 20.2, 19.6, 8.2));
  return dv <= vStroke / 2 ? PAPER : BRAND;
}

export function drawIcon(size) {
  const SS = 6;                       // 6x6 samples per pixel
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((i + (sx + 0.5) / SS) / size) * 28;
          const y = ((j + (sy + 0.5) / SS) / size) * 28;
          const c = colourAt(x, y, size);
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
export function crc32(buf) {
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
export function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;   // 8-bit RGBA, no interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;                                         // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function icons() {
  mkdirSync(ICONS, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const png = encodePNG(size, size, drawIcon(size));
    writeFileSync(join(ICONS, `icon-${size}.png`), png);
    log(`  icon    icon-${size}.png ${String(png.length).padStart(16)} B`);
  }
  // The same mark as an SVG, for docs and store listings.
  writeFileSync(join(ICONS, 'veto-mark.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="128" height="128">' +
    '<rect width="28" height="28" rx="6" fill="#2233c4"/>' +
    '<path d="M8.4 8.2 14 20.2l5.6-12" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>\n');
}

// ---------- run ----------
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const isMain = !!process.argv[1] && norm(fileURLToPath(import.meta.url)) === norm(resolve(process.argv[1]));
if (isMain) {
  log('Veto extension build');
  const { sources, missing } = vendor();
  // A required engine file that is not there must stop the build: an extension without it loads but never does anything.
  const reqMissing = missing.filter((f) => f.required);
  if (reqMissing.length) {
    console.error(`BUILD FAILED: required engine file(s) missing in ${relative(process.cwd(), CORE) || CORE}: ${reqMissing.map((f) => f.name).join(', ')}. Build the core, then run this again.`);
    process.exit(1);
  }
  const js = syncManifest(sources);
  icons();
  // The internal Veto Lab variant (dist/lab-*): only when its builder is present (it is not part of the store or source packages).
  if (existsSync(join(HERE, 'lab', 'build-lab.mjs'))) {
    const { buildLab } = await import('./lab/build-lab.mjs');
    buildLab({ HERE, encodePNG, drawIcon, log });
  }
  let total = 0;
  for (const f of js) total += statSync(join(HERE, f)).size;
  log(`  content script: ${js.length} files, ${(total / 1024).toFixed(1)} KB per page (unminified)`);
  if (missing.length) log(`  not in ${relative(process.cwd(), CORE) || CORE} (optional): ${missing.map((f) => f.name).join(', ')}`);
  log('Done. Load the folder unpacked: ' + HERE);
}
