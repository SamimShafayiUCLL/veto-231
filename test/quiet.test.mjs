// Quiet pages (14 Dec, Lab): ordinary signed-in and everyday pages where Veto must report nothing.
// Every fixture in test/quiet/*.html (fictional pages, *.example.test only) is loaded into headless Chrome or Edge,
// read by the live sensor and analysed; any finding or truth gap fails the build. Skipped without a browser (set VETO_CHROME).
// Fixture header: line 1 "page type", line 2 "url: ... | title: ..."; the language is the file name prefix (en-, nl-, fr-, de-).
// Run: node --test test/quiet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'test', 'quiet');

function findBrowser() {
  const cands = [process.env.VETO_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());

function loadFixtures() {
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.html')).sort().map((file) => {
    const html = fs.readFileSync(path.join(DIR, file), 'utf8');
    const type = (/<!--\s*page type:\s*(.*?)\s*-->/.exec(html) || [])[1] || '';
    const meta = /<!--\s*url:\s*(.*?)\s*\|\s*title:\s*(.*?)\s*-->/.exec(html) || [];
    return { file, type, url: meta[1] || '', title: meta[2] || '', lang: file.slice(0, 2), html };
  });
}

function analyseAll(fixtures) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-quiet-'));
  try {
    const u = (p) => pathToFileURL(p).href;
    const scripts = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'].map((f) => u(path.join(ROOT, f)));
    const js = `(function () {
  var CASES = ${JSON.stringify(fixtures.map((f) => ({ file: f.file, url: f.url, title: f.title, lang: f.lang, html: f.html })))}, out = { rows: {}, errors: [] };
  CASES.forEach(function (c) {
    try {
      var host = document.createElement('main'); host.innerHTML = c.html; document.body.appendChild(host);
      var snap = Veto.sensor.snapshot(host, { url: c.url, title: c.title, lang: c.lang });
      var r = Veto.analyze(snap, { useTiny: false });
      out.rows[c.file] = {
        findings: (r.findings || []).map(function (f) { return { code: f.code, evidence: (f.evidence || []).map(function (e) { return typeof e === 'string' ? e : (e && (e.quote || e.text)) || JSON.stringify(e); }) }; }),
        truthGaps: (r.truthGaps || []).map(function (g) { return typeof g === 'string' ? g : JSON.stringify(g); })
      };
      host.remove();
    } catch (e) { out.errors.push(c.file + ': ' + String(e && e.stack || e)); }
  });
  var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;
    fs.writeFileSync(path.join(dir, 'page.js'), js);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>quiet</title></head><body>' + scripts.map((s) => '<script src="' + s + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'), '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('quiet pages: every fixture has a type, url, title and a known language', () => {
  const fx = loadFixtures();
  assert.ok(fx.length >= 40, 'expected about 40 fixtures, found ' + fx.length);
  for (const f of fx) {
    assert.ok(f.type && f.url && f.title, f.file + ': missing page type / url / title header');
    assert.match(f.url, /^https:\/\/[a-z0-9.-]*example\.test\//, f.file + ': url must be on *.example.test');
    assert.ok(['en', 'nl', 'fr', 'de'].includes(f.lang), f.file + ': file name must start with en-, nl-, fr- or de-');
  }
});

test('quiet pages: ordinary pages produce no findings and no truth gaps', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const fx = loadFixtures();
  const res = analyseAll(fx);
  assert.deepEqual(res.errors, []);
  const bad = [];
  for (const f of fx) {
    const r = res.rows[f.file];
    assert.ok(r, f.file + ': no result');
    for (const x of r.findings) bad.push(f.file + ' [' + f.type + '] finding ' + x.code + ': ' + x.evidence.map((q) => '"' + q + '"').join(' | '));
    for (const g of r.truthGaps) bad.push(f.file + ' [' + f.type + '] truthGap: ' + g);
  }
  assert.equal(bad.length, 0, bad.length + ' false alarm(s) on quiet pages:\n' + bad.join('\n'));
});
