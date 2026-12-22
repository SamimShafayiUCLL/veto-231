// The first screen is written in index.html, so it shows before any script runs; the scripts then draw the same thing. This keeps
// the two the same, and checks the preview a shared link gets. Run: node --test test/static-shell.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const joined = (js) => js.replace(/'\s*\+\s*\n\s*'/g, '');   // 'a' + newline 'b' -> 'ab'

test('heading, text and first button are the ones the overview draws', () => {
  const home = joined(read('app/home.js')), at = html.slice(html.indexOf('id="opening"'));
  for (const re of [/<h1>.*?<\/h1>/, /<p class="lede">.*?<\/p>/, /<a class="btn on-band".*?<\/a>/]) {
    const part = re.exec(at);
    assert.ok(part, String(re));
    assert.ok(home.includes(part[0]), 'app/home.js no longer draws: ' + part[0]);
  }
});

test('the menu is the one the app draws', () => {
  const shown = [...html.matchAll(/<a href="#([\w-]+)" data-section="([\w-]+)">([^<]+)<\/a>/g)].map((m) => m.slice(1, 4).join('|'));
  const drawn = [...read('app/app.js').matchAll(/\{ key: '([\w-]+)', label: '([^']+)', views: \[\['([\w-]+)'/g)].map((m) => [m[3], m[1], m[2]].join('|'));
  assert.ok(shown.length >= 5);
  assert.deepEqual(shown, drawn.slice(0, shown.length));
});

test('a shared link has a title, a sentence and a picture that exists in the size it says', () => {
  const og = Object.fromEntries([...html.matchAll(/<meta property="og:([\w:]+)" content="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  for (const k of ['title', 'description', 'url', 'image', 'image:alt']) assert.ok(og[k], 'og:' + k);
  assert.ok(og.image.startsWith(og.url), 'the picture is on this site, with its full address');
  const png = fs.readFileSync(path.join(ROOT, og.image.slice(og.url.length)));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(og['image:width']), Number(og['image:height'])]);
  assert.ok(png.length < 300 * 1024);
});
