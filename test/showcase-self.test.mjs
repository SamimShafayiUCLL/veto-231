// The extension must not flag the showcase's own interface, on any view.
// Loads every view and every playground scene in one headless Chrome/Edge session, interacts where a view only shows
// content after a click, then reads document.body with the sensor + analyze, the way the extension does.
// Allowed evidence: inside a fictional scene (.site) or an example region ([data-veto-example]); never inside
// [data-veto-ignore] and never in Veto's own chrome. Views with no scene must produce zero findings and zero truthGaps.
// No browser: skipped. Set VETO_CHROME to a browser to use.   Run: node --test test/showcase-self.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());

const VIEWS = ['home', 'playground', 'lens', 'learn', 'messages', 'agent', 'ai', 'scan', 'watch', 'audit', 'lab', 'how', 'pitch'];
const SCENES = fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => f.endsWith('.js') && f !== '_site.js')
  .map((f) => /^ {4}id: '([\w-]+)',/m.exec(fs.readFileSync(path.join(ROOT, 'scenes', f), 'utf8')))
  .map((m) => (m ? m[1] : null));
// interaction per route: selectors clicked in order (each only if present), e.g. the first sample of a view
const CLICKS = {
  lens: ['.ln-sample[data-sample]'],
  messages: ['.mc-sample[data-sample]'],
  scan: ['[data-sample]', '.vs-sample', '#vs-demo', 'button[data-demo]'],
  watch: ['#wt-modes button']
};

function pageScript(routes) {
  return `(function () {
  var ROUTES = ${JSON.stringify(routes)}, CLICKS = ${JSON.stringify(CLICKS)};
  var out = { errors: [], routes: [] };
  var REGION = '.site, [data-veto-example]';
  function norm(s) { return String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase(); }
  function resolve(id) {
    if (!id) return null;
    try { return document.querySelector('[data-veto-id="' + String(id).replace(/"/g, '\\\\"') + '"]') || document.getElementById(String(id)); } catch (e) { return null; }
  }
  function where(el) {
    var p = [];
    while (el && el !== document.body && p.length < 5) { p.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')); el = el.parentElement; }
    return p.join(' < ');
  }
  // the deepest element whose text holds the quote, for the failure report
  function locate(q) {
    var best = null;
    Array.prototype.forEach.call(document.body.querySelectorAll('*'), function (el) {
      if (el.closest('style,script')) return;
      if (!best && norm(el.textContent).indexOf(q) >= 0 && !Array.prototype.some.call(el.children, function (c) { return norm(c.textContent).indexOf(q) >= 0; })) best = el;
    });
    return best ? where(best) + (best.closest('[data-veto-ignore]') ? ' [ignored]' : '') : '(quote not found in the DOM)';
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function settle() {
    // wait until the page text stops changing (two equal reads in a row), at most ~8 s of (virtual) time
    var last = -1, same = 0, n = 0;
    return (function tick() {
      var len = document.body.textContent.length + document.querySelectorAll('*').length;
      same = len === last ? same + 1 : 0; last = len;
      if (same >= 3 || n++ > 32) return Promise.resolve();
      return sleep(250).then(tick);
    })();
  }
  function read(route) {
    var row = { route: route, findings: [], gaps: [], bad: [], nScene: 0, nExample: 0, nQuotes: 0, quiet: null };
    // On Try it > Websites the example is marked until the visitor hands it over: first read it as it stands (nothing may be found),
    // then as handed over (the mark is gone, which is what the page does itself when the extension takes over).
    var stage = document.querySelector('[data-veto-stage][data-veto-ignore]');
    if (stage) {
      var q0 = Veto.analyze(Veto.sensor.snapshot(document.body, { url: 'https://nightreel.example/', title: 'Showcase', lang: 'en' }), { useTiny: true });
      row.quiet = (q0.findings || []).map(function (f) { return f.code; }).concat((q0.truthGaps || []).map(function (g) { return 'gap:' + g.kind; }));
      stage.removeAttribute('data-veto-ignore');
    }
    var scenes = Array.prototype.filter.call(document.querySelectorAll('.site'), function (s) { return !s.closest('[data-veto-ignore]') && s.textContent.trim().length > 20; });
    row.nScene = scenes.length;
    row.nExample = document.querySelectorAll('[data-veto-example]').length;
    var snap = Veto.sensor.snapshot(document.body, { url: 'https://nightreel.example/', title: 'Showcase', lang: 'en' });
    var r = Veto.analyze(snap, { useTiny: true });
    var regionText = norm(Array.prototype.map.call(document.querySelectorAll(REGION), function (n) { return n.textContent; }).join(' '));
    function check(code, quote, ref) {
      row.nQuotes++;
      var el = resolve(ref), q = norm(quote).replace(/\\u2026$/, '');
      if (el) {
        var ign = !!el.closest('[data-veto-ignore]'), reg = !!el.closest(REGION);
        if (ign || !reg) row.bad.push({ code: code, quote: String(quote || '').slice(0, 120), why: ign ? 'inside data-veto-ignore' : 'outside any scene or example', where: where(el) });
      } else if (q.length >= 6 && regionText.indexOf(q) < 0) {
        row.bad.push({ code: code, quote: String(quote || '').slice(0, 120), why: 'quote is in no scene or example region', where: locate(q) });
      }
    }
    (r.findings || []).forEach(function (f) {
      row.findings.push(f.code);
      var ev = f.evidence || [];
      ev.forEach(function (e) { check(f.code, e.quote, e.ref); });
      (f.elementIds || []).forEach(function (id) { check(f.code, '', id); });
      if (!ev.length && !(f.elementIds || []).length) row.bad.push({ code: f.code, quote: '', why: 'finding without evidence', where: '' });
    });
    (r.truthGaps || []).forEach(function (g) {
      row.gaps.push({ kind: g.kind, claim: g.claim && g.claim.quote, fact: g.fact && g.fact.quote });
      [g.claim, g.fact].forEach(function (x) { if (x) check('gap:' + g.kind, x.quote, x.ref); });
    });
    // elements the sensor read from Veto's own controls
    (snap.elements || []).forEach(function (e) {
      var el = resolve(e.id || e.ref);
      if (el && el.closest('[data-veto-ignore]')) row.bad.push({ code: 'sensor-read-ignored', quote: String(e.text || '').slice(0, 80), why: 'sensor snapshot holds an ignored element', where: where(el) });
    });
    return row;
  }
  function step(i) {
    if (i >= ROUTES.length) return Promise.resolve();
    var route = ROUTES[i], id = route.split(':')[0];
    location.hash = '#' + route;
    return sleep(300).then(settle).then(function () {
      var sels = CLICKS[id] || [], clicked = [];
      sels.forEach(function (s) { var b = document.querySelector(s); if (b && !b.disabled) { b.click(); clicked.push(s); } });
      return clicked.length ? sleep(300).then(settle).then(function () { return clicked; }) : clicked;
    }).then(function (clicked) {
      try { var row = read(route); row.clicked = clicked; out.routes.push(row); } catch (e) { out.errors.push(route + ': ' + String(e && e.stack || e)); }
    }).then(function () { return step(i + 1); });
  }
  sleep(800).then(function () { return step(0); }).catch(function (e) { out.errors.push(String(e && e.stack || e)); }).then(function () {
    var pre = document.createElement('pre'); pre.id = 'veto-result';
    pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
    document.body.appendChild(pre);
  });
})();`;
}

function runAll(routes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-selfall-'));
  try {
    const rootUrl = pathToFileURL(ROOT).href.replace(/\/?$/, '/');
    let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    html = html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
      .replace(/(\s(?:src|href))="(?!https?:|data:|#|\/\/|file:)([^"]*)"/g, (m, a, v) => a + '="' + rootUrl + v + '"')
      .replace('</body>', '<script src="page.js"></script></body>');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    fs.writeFileSync(path.join(dir, 'page.js'), pageScript(routes));
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1280,1000', '--virtual-time-budget=400000', '--allow-file-access-from-files', '--dump-dom', pathToFileURL(path.join(dir, 'index.html')).href + '#home'],
      { encoding: 'utf8', timeout: 150000, maxBuffer: 128 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the extension never flags the showcase\'s own interface, on every view and every scene (headless browser)', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, async (t) => {
  const sceneIds = SCENES.filter(Boolean);
  assert.ok(sceneIds.length >= 9, 'scene ids found: ' + sceneIds.join());
  const routes = VIEWS.concat(sceneIds.map((s) => 'playground:' + s));
  const res = runAll(routes);
  assert.deepEqual(res.errors, []);
  assert.equal(res.routes.length, routes.length, 'every route was read');
  for (const row of res.routes) {
    await t.test(row.route, () => {
      t.diagnostic(row.route + ': scenes ' + row.nScene + ', examples ' + row.nExample + ', findings ' + row.findings.length + ', gaps ' + row.gaps.length + ', clicked ' + (row.clicked || []).join('|'));
      const info =JSON.stringify({ findings: row.findings, gaps: row.gaps, bad: row.bad, clicked: row.clicked });
      assert.deepEqual(row.bad, [], 'evidence outside a scene or example region: ' + info);
      const isScene = row.route.startsWith('playground:');
      if (isScene) assert.ok(row.nScene > 0, 'the scene rendered');
      if (isScene) assert.deepEqual(row.quiet, [], 'the example is left alone until it is handed over');
      if (row.nScene === 0) assert.equal(row.findings.length + row.gaps.length, 0, 'no scene on this view, so nothing to flag: ' + info);
    });
  }
});
