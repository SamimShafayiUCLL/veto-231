// On a long page the sensor stops at 400 elements. A cookie banner is usually appended at the very end of the page, so
// its buttons used to fall past the cap and the engine never saw the choice. The sensor now also takes the last buttons
// and links of the page. This test builds a long page (invented text) with a banner at the end and reads it in headless
// Chrome or Edge, like test/sensor-hostile.test.mjs; with no browser on the machine it is skipped.
// Run: node --test test/sensor-tail.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cands = [process.env.VETO_CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(cands.find((p) => p && fs.existsSync(p)) || null);
const u = (f) => pathToFileURL(f).href;

test('a banner at the end of a long page is still read (the last buttons are kept past the element cap)', { skip: BROWSER ? false : 'no Chrome or Edge on this machine' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-tail-'));
  try {
    const links = Array.from({ length: 450 }, (_, i) => '<a href="/p' + i + '">Item ' + i + '</a>').join('');
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><main>' + links + '</main><footer>' +
      Array.from({ length: 30 }, (_, i) => '<a href="/f' + i + '">Footer ' + i + '</a>').join('') + '</footer>' +
      '<div id="popin"><p>We use cookies to measure visits and show ads. Press the accept button to allow all cookies.</p>' +
      '<button id="yes">Accept</button><button id="more">Manage my cookies</button></div><pre id="out"></pre>' +
      ['veto-i18n.js', 'veto-core.js', 'veto-sensor.js'].map((f) => '<script charset="utf-8" src="' + u(path.join(ROOT, 'core', f)) + '"></script>').join('') +
      '<script>try { var s = Veto.sensor.snapshot(document.body); var r = Veto.analyze(s, { useTiny: false, context: {} });' +
      'document.getElementById("out").textContent = "RESULT" + JSON.stringify({ n: s.elements.length, ids: s.elements.map(function (e) { return e.id; }), codes: r.findings.map(function (f) { return f.code; }) }); } catch (e) { document.getElementById("out").textContent = "ERROR " + e; }</script>' +
      '</body></html>';
    fs.writeFileSync(path.join(dir, 'page.html'), html);
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--allow-file-access-from-files', '--virtual-time-budget=20000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /RESULT(\{.*?\})<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page ran and reported (status ' + r.status + ', stdout: ' + (/<pre id="out">[^<]*/.exec(r.stdout || '') || [String(r.stdout).slice(-200)])[0] + ')');
    const res = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    assert.ok(res.ids.includes('yes') && res.ids.includes('more'), 'both banner buttons are in the snapshot');
    assert.ok(res.n <= 400 + 40 + 20 + 200, 'the extra controls are bounded: ' + res.n);
    assert.ok(res.codes.includes('buried_reject'), 'the banner with only "accept" and "manage" is judged: ' + res.codes.join());
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* the browser may still hold its profile */ }
  }
});
