// Labels on buttons and price pills (14 Dec): Veto.ocr.pills finds coloured shapes the page read left empty and
// gives their insides as dark marks on white. Drawn test images only. Run: node --test test/pills.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { ocr } = require(path.join(ROOT, 'core/veto-ocr.js'));

function canvas(w, h, bg) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([bg[0], bg[1], bg[2], 255], i * 4);
  return { width: w, height: h, data };
}
function rect(img, x, y, w, h, c, radius) {
  const r = radius || 0;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    const cx = i < x + r ? x + r : i >= x + w - r ? x + w - r - 1 : i, cy = j < y + r ? y + r : j >= y + h - r ? y + h - r - 1 : j;
    if ((i - cx) ** 2 + (j - cy) ** 2 > r * r) continue;
    img.data.set([c[0], c[1], c[2], 255], (j * img.width + i) * 4);
  }
}
// "Text": a few vertical strokes, like glyphs.
function label(img, x, y, h, n, c) { for (let k = 0; k < n; k++) rect(img, x + k * Math.round(h * 0.6), y, Math.max(2, Math.round(h * 0.15)), h, c); }

test('pills: white label on a green pill, white on dark-blue button, dark on yellow: each found, inside dark on white', () => {
  const img = canvas(780, 900, [10, 30, 40]);
  rect(img, 40, 100, 300, 56, [46, 191, 112], 14); label(img, 130, 115, 26, 5, [250, 250, 250]);
  rect(img, 420, 100, 300, 56, [30, 60, 200], 28); label(img, 520, 115, 26, 4, [255, 255, 255]);
  rect(img, 40, 400, 700, 80, [250, 210, 60], 10); label(img, 300, 420, 40, 6, [20, 20, 20]);
  const ps = ocr.pills(img, []);
  assert.equal(ps.length, 3);
  const p = ps[0];
  assert.deepEqual([p.box.x, p.box.y, p.box.w, p.box.h], [40, 100, 300, 56]);
  const at = (x, y) => p.ink.data[(y * p.ink.width + x) * 4];
  assert.equal(at(5, 5), 255, 'the rounded corner is left white');
  assert.equal(at(30, 28), 255, 'the fill becomes white');
  assert.ok(at(91, 28) < 100, 'the label becomes dark');
});

test('pills: already read, empty, a card, a full-width bar, a thin divider: none are returned', () => {
  const img = canvas(780, 1200, [245, 245, 245]);
  rect(img, 40, 100, 300, 56, [46, 191, 112], 14); label(img, 130, 115, 26, 5, [255, 255, 255]);   // read already
  rect(img, 40, 250, 300, 56, [46, 191, 112], 14);                                                   // no label
  rect(img, 40, 400, 350, 300, [20, 50, 60], 16); label(img, 100, 450, 30, 5, [255, 255, 255]);     // a tall card
  rect(img, 0, 800, 780, 60, [20, 50, 60]); label(img, 300, 815, 30, 5, [255, 255, 255]);             // edge-to-edge bar
  rect(img, 40, 950, 600, 14, [200, 0, 0]);                                                         // thin line
  const words = [{ text: '9,99', conf: 92, bbox: { x0: 130, y0: 115, x1: 190, y1: 141 } }];
  assert.deepEqual(ocr.pills(img, words), []);
});

test('pills: the same colour as the page around it is not a shape', () => {
  const img = canvas(780, 400, [46, 191, 112]);
  rect(img, 40, 100, 300, 56, [50, 195, 116], 14); label(img, 130, 115, 26, 5, [255, 255, 255]);
  assert.deepEqual(ocr.pills(img, []), []);
});

test('pills: bad input gives nothing', () => {
  assert.deepEqual(ocr.pills(null, []), []);
  assert.deepEqual(ocr.pills({ width: 10, height: 10, data: new Uint8ClampedArray(4) }, []), []);
});
