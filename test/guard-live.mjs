// Shared by the tests that need the guard on a live page: real headless Chrome or Edge, the same way the sensor suites run it (no dependencies).
// runGuard(body, script) writes the page to a temporary folder, loads core, guard and sensor, runs `script` and returns what it passed to finish().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// the files the documented live example names, no more
const FILES = ['core/veto-i18n.js', 'core/veto-core.js', 'core/veto-guard.js', 'core/veto-sensor.js'];
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
export const BROWSER = requireBrowser(findBrowser());
export const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

export function runGuard(body, script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-guard-'));
  try {
    const finish = 'function finish(out) { var pre = document.createElement("pre"); pre.id = "veto-result"; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }\n';
    fs.writeFileSync(path.join(dir, 'page.js'), finish + script);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>guard</title></head><body><div id="app">' + body + '</div>' +
      FILES.map((s) => '<script src="' + pathToFileURL(path.join(ROOT, s)).href + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=20000', '--dump-dom', pathToFileURL(path.join(dir, 'page.html')).href], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
