// The privacy page the stores link to is the text that ships in the extension, and that text names everything the extension stores.
// Run: node --test test/privacy-page.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build, mainHtml } from '../tools-showcase/gen-privacy.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const md = read('extension/PRIVACY.md').replace(/\r\n/g, '\n');

test('privacy.html is generated from extension/PRIVACY.md and up to date', () => {
  const page = read('privacy.html').replace(/\r\n/g, '\n');
  assert.equal(page, build(page, md), 'run: node tools-showcase/gen-privacy.mjs');
});
test('no word of the policy is lost on the way to the page', () => {
  const words = (s) => s.replace(/[`*|#“”"’'\-]/g, ' ').replace(/&(?:amp|lt|gt);/g, ' ').replace(/[<>&]/g, ' ').replace(/https:\/\//g, ' ').split(/\s+/).filter(Boolean);
  const from = words(md.replace(/^# .*\n/, '').replace(/^Short version: [\s\S]*?\n\n/m, '').replace(/^\|?[-|]+\|$/gm, '').replace(/^```$/gm, ''));
  assert.deepEqual(words(mainHtml(md).replace(/<[^>]+>/g, ' ')), from);
});
test('every setting the extension stores is in the table, and nothing else', () => {
  const ctx = { Veto: { ext: {} }, URL, console }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(read('extension/lib/settings.js'), ctx);
  const src = read('extension/lib/settings.js').match(/var DEFAULTS = \{([\s\S]*?)\n  \};/)[1];
  assert.match(read('extension/lib/settings.js'), /\bv = SCHEMA|\bv: SCHEMA/);   // the version number is written beside the settings
  const stored = [...src.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1]).concat('v').sort();
  const table = md.slice(md.indexOf('## What is stored'), md.indexOf('### The feedback log'));
  assert.deepEqual([...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]).sort(), stored);
});
test('the permissions named are the permissions asked for', () => {
  const m = JSON.parse(read('extension/manifest.json')), t = md.slice(md.indexOf('## Permissions and why'), md.indexOf('## Children'));
  assert.deepEqual([...t.matchAll(/^\| `(\w+)` \|/gm)].map((x) => x[1]).sort(), [...m.permissions].sort());
});
