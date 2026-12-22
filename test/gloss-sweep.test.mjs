// Foreign-language sweep: with Veto's notes in English, every Dutch / French / German phrase the showcase shows must carry an
// English gloss, and every line Veto writes itself must already be English.
//
// Loads each route and section in real headless Chrome/Edge (like test/showcase-self.test.mjs), clicks through every demo it can
// reach (samples, scenes, game rounds, tabs, pitch slides), collects the visible text and flags any text that looks Dutch, French or
// German unless it is
//   - inside a [lang=nl|fr|de] element followed by a .gloss / .gloss-i element (Veto.gloss.block / Veto.gloss.inline),
//   - inside a fictional demo page (.site, the scenes, kept word for word because they imitate real foreign pages) or an iframe,
//     on their originals: the sweep above runs with "Show the original" chosen (the demo pages are English by default), and a
//     second sweep over the routes that show a scene, in that default, allows no foreign text at all, demo pages included,
//   - in the allowlist below (language names in their own language, help-line and organisation names).
// Detection: >= 2 stopwords of one language, or a phrase that is a key of data/gloss.js, or an element tagged lang=nl|fr|de without gloss.
// Text the visitor types or pastes is not text content, so it is never flagged. Set GLOSS_REPORT=<file> to write the findings.
//
// No browser: skipped. Set VETO_CHROME to a browser to use.   Run: node --test test/gloss-sweep.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(findBrowser());
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

/* ------------------------------------------------------------------ detection (pure, no browser) */
const STOP = {
  nl: 'de het een niet voor je jij u uw jouw van met bij naar wordt geen dit deze zijn ook maar wij nog aan dat te om worden moet kunt kan heeft'.split(' '),
  fr: 'le la les des vous pas pour une un du au aux est sont avec dans sur votre vos nous ce cette ces que qui ne ou et chez tout'.split(' '),
  de: 'der die das nicht und sie für ein eine ist mit von zu auf den dem des im wir ihr ihre sich oder auch wird sind bei nach aus'.split(' ')
};
const STOPSET = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v)]));
export function stopHits(text) {
  const words = String(text).toLowerCase().match(/[\p{L}]+(?:['’][\p{L}]+)?/gu) || [];
  const out = { nl: 0, fr: 0, de: 0 };
  for (let w of words) {
    const apos = w.split(/['’]/);
    if (apos.length === 2) w = apos[1];   // l'engagement, d'une
    for (const l of Object.keys(out)) if (STOPSET[l].has(w)) out[l]++;
    if (apos.length === 2 && STOPSET.fr.has(apos[0])) out.fr++;
  }
  return out;
}
export function looksForeign(text) {
  const h = stopHits(text);
  const best = Object.keys(h).sort((a, b) => h[b] - h[a])[0];
  return h[best] >= 2 ? best : '';
}
const loose = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^0-9a-z\u00c0-\u024f]+/g, ' ').trim();
function loadTable() {
  const ctx = { Veto: {} }; ctx.globalThis = ctx; ctx.window = ctx; ctx.self = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data', 'gloss.js'), 'utf8'), ctx);
  return ctx.Veto.glossData || {};
}
const TABLE = loadTable();
const KEYS = [];
for (const [lang, t] of Object.entries(TABLE)) for (const k of Object.keys(t)) if (loose(k).length >= 8) KEYS.push({ lang, key: loose(k), neutral: loose(k) === loose(t[k]) });   // neutral: reads the same in English ("CVC code")

// Justified exceptions. Keep this short. Each: a RegExp for the whole trimmed text node, and why.
const ALLOW = [
  [/^(Nederlands|Français|Deutsch|English)$/, 'a language named in its own language (settings buttons, language lists)'],
  [/^(Child Focus|Rat auf Draht|Pro Juventute|Fraud Helpdesk|Meldpunt Fraude|Safer Internet|Point de contact)\b/, 'organisation and help-line names']
];
export function classify(node, english) {
  // node: { text, lang, covered }  ->  '' when fine, else a reason
  const t = String(node.text || '').trim();
  if (!t || node.covered) return '';
  if (ALLOW.some(([re]) => re.test(t))) return '';
  const guess = looksForeign(t);
  if (guess) return 'looks ' + guess + ' (' + JSON.stringify(stopHits(t)) + ')';
  const lt = ' ' + loose(t) + ' ';
  const hit = KEYS.find((k) => !(english && k.neutral) && lt.indexOf(' ' + k.key + ' ') >= 0);
  if (hit) return 'contains the ' + hit.lang + ' gloss-table phrase "' + hit.key + '"';
  // an element the page tagged as Dutch/French/German but that holds no words (a price, an address, a code) needs no gloss
  const bare = t.replace(/\b(?:EUR|CHF|GBP)\b/g, '');
  const noWords = !/[\p{L}]{3,}/u.test(bare) || /^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(t) || /^\S+@\S+\.[a-z]{2,}$/i.test(t);
  if (/^(nl|fr|de)\b/i.test(node.lang || '') && !noWords) return 'tagged lang=' + node.lang + ' without an English gloss';
  return '';
}

/* ------------------------------------------------------------------ in-page collector and crawler */
const PAGE_LIB = `
var DEMO = 'nl fr de'.split(' ');
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function where(el) {
  var p = [];
  while (el && el !== document.body && p.length < 5) { p.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '')); el = el.parentElement; }
  return p.join(' < ');
}
function settle() {
  var last = -1, same = 0, n = 0;
  return (function tick() {
    var len = document.body.textContent.length + document.querySelectorAll('*').length;
    same = len === last ? same + 1 : 0; last = len;
    if (same >= 3 || n++ > 32) return Promise.resolve();
    return sleep(200).then(tick);
  })();
}
// every visible text node (and a few text attributes) with the facts the detector needs
function collect() {
  var out = [], seen = {};
  var english = window.__english === true;   // the default view: the demo pages are read too, and a gloss excuses nothing
  function add(text, el, kind) {
    text = String(text || '').replace(/\\s+/g, ' ').trim();
    if (text.length < 3) return;
    if (el.closest('script,style,noscript,template,pre#veto-result,iframe,textarea,[data-lang],.gloss,.gloss-i')) return;
    if (!english && el.closest('.site,[data-gloss-exempt]')) return;
    if (english && el.closest('pre[data-gloss-exempt]')) return;
    var langEl = el.closest('[lang]'), L = langEl ? String(langEl.getAttribute('lang') || '').toLowerCase().slice(0, 2) : '';
    var nx = langEl && langEl.nextElementSibling, ga = langEl && langEl.closest('[data-gloss-after]'), nx2 = ga && ga.nextElementSibling;
    var covered = !english && DEMO.indexOf(L) >= 0 && !!((nx && nx.matches('.gloss,.gloss-i')) || (nx2 && nx2.matches('.gloss')));
    var key = text + '|' + kind + '|' + covered;
    if (seen[key]) return; seen[key] = 1;
    out.push({ text: text, lang: L, covered: covered, kind: kind, path: where(el) });
  }
  var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n;
  while ((n = w.nextNode())) {
    var el = n.parentElement;
    if (!el || !el.getClientRects().length) continue;
    add(n.nodeValue, el, 'text');
  }
  Array.prototype.forEach.call(document.body.querySelectorAll('[aria-label],[title],[alt],[placeholder]'), function (el) {
    if (!el.getClientRects().length) return;
    ['aria-label', 'title', 'alt', 'placeholder'].forEach(function (a) { if (el.hasAttribute(a)) add(el.getAttribute(a), el, a); });
  });
  return out;
}
`;

const CRAWL_LIB = `
var SKIPTXT = /download|upload|choose.*file|fullscreen|full screen|share|copy|print|camera|microphone|record|install|delete|forget|clear all|reload/i;
function openAll() { Array.prototype.forEach.call(document.querySelectorAll('#view details'), function (d) { d.open = true; }); }
function sig(b) { return (b.tagName + '|' + (b.id || '') + '|' + (b.getAttribute('data-scene') || '') + '|' + (b.getAttribute('data-sample') || '') + '|' + (b.getAttribute('data-act') || '') + '|' + (b.getAttribute('aria-label') || '') + '|' + (b.textContent || '').trim().slice(0, 40)); }
function candidates(route) {
  var sel = '#view button, #view [role=tab], #view summary, #view input[type=radio], #view [role=button]';
  return Array.prototype.filter.call(document.querySelectorAll(sel), function (b) {
    if (b.disabled || b.closest('.site,[inert]') || b.matches('[data-act=page-en],[data-lang],[data-theme],[data-ctl=lang] button') || /^(English|Nederlands|Fran\u00e7ais|Deutsch|EN|NL|FR|DE)$/.test((b.textContent || '').trim()) || !b.getClientRects().length) return false;   // language and theme buttons are the visitor's settings: the sweep keeps notes in English
    var t = (b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '');
    if (SKIPTXT.test(t) || b.matches('input[type=file]')) return false;
    return true;
  });
}
async function crawl(route, rows, maxClicks) {
  var done = {}, clicks = 0, target = location.hash;
  var all = [];
  function grab() { openAll(); collect().forEach(function (x) { x.route = route; rows.push(x); }); }
  grab();
  for (var round = 0; round < maxClicks; round++) {
    var next = candidates(route).filter(function (b) { return !done[sig(b)]; })[0];
    if (!next) break;
    done[sig(next)] = 1; clicks++;
    try { next.click(); } catch (e) {}
    await sleep(150);
    if (location.hash !== target) { location.hash = target; await sleep(300); await settle(); }
    grab();
  }
  // selects: every option once
  var sels = Array.prototype.slice.call(document.querySelectorAll('#view select'));
  for (var i = 0; i < sels.length; i++) {
    for (var j = 0; j < sels[i].options.length && j < 12; j++) {
      sels[i].selectedIndex = j; sels[i].dispatchEvent(new Event('change', { bubbles: true })); await sleep(120); grab();
    }
  }
  return clicks;
}
async function openSettings(rows) {
  var b = document.querySelector('#top-tools button');
  if (b) { b.click(); await sleep(250); collect().forEach(function (x) { x.route = 'settings'; rows.push(x); }); b.click(); await sleep(100); }
}
`;

function routeScript(routes, extra) {
  return `(function () {
${PAGE_LIB}${CRAWL_LIB}
var ROUTES = ${JSON.stringify(routes)}, EXTRA = ${JSON.stringify(extra || {})};
var out = { errors: [], rows: [], clicks: {} };
window.__english = !!EXTRA.english;
// set before the app's deferred scripts run: the originals, or nothing stored (the default)
if (EXTRA.english) localStorage.removeItem('veto.pageEn'); else localStorage.setItem('veto.pageEn', '0');
async function main() {
  await sleep(800);
  for (var i = 0; i < ROUTES.length; i++) {
    var route = ROUTES[i];
    try {
      try { if (Veto.app) Veto.app.set({ lang: 'en' }); } catch (e) {}
      if (!/^page:/.test(route)) { location.hash = '#' + route; await sleep(400); await settle(); }
      if (route === 'home') await openSettings(out.rows);
      if (/^pitch/.test(route)) {
        for (var k = 0; k < 48; k++) {
          openAll(); collect().forEach(function (x) { x.route = route; out.rows.push(x); });
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(250);
        }
      } else out.clicks[route] = await crawl(route, out.rows, EXTRA.maxClicks || 70);
    } catch (e) { out.errors.push(route + ': ' + String(e && e.stack || e)); }
  }
}
main().catch(function (e) { out.errors.push(String(e && e.stack || e)); }).then(function () {
  var pre = document.createElement('pre'); pre.id = 'veto-result';
  pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
  document.body.appendChild(pre);
});
})();`;
}

async function runInChrome(htmlFile, script, hash, budget) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-gloss-'));
  try {
    const rootUrl = pathToFileURL(ROOT).href.replace(/\/?$/, '/');
    let html = fs.readFileSync(htmlFile, 'utf8');
    const base = pathToFileURL(path.dirname(htmlFile)).href.replace(/\/?$/, '/');
    html = html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
      .replace(/(\s(?:src|href))="(?!https?:|data:|#|\/\/|file:|tel:|mailto:)([^"]*)"/g, (m, a, v) => a + '="' + (htmlFile.startsWith(ROOT) ? rootUrl : base) + v + '"')
      .replace('</body>', '<script src="page.js"></script></body>');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    fs.writeFileSync(path.join(dir, 'page.js'), script);
    const r = await new Promise((done) => execFile(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1280,1000', '--virtual-time-budget=' + (budget || 600000), '--allow-file-access-from-files', '--dump-dom', pathToFileURL(path.join(dir, 'index.html')).href + (hash || '')],
      { encoding: 'utf8', timeout: 280000, maxBuffer: 256 * 1024 * 1024 }, (err, stdout, stderr) => done({ status: err ? err.code || err.signal : 0, stdout, stderr })));
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Two browsers side by side: the sweep takes about half as long, and a small laptop still has room for it. Results keep the order of the list.
async function eachInPairs(list, fn) {
  const out = new Array(list.length);
  let next = 0;
  const worker = async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]); } };
  await Promise.all([worker(), worker()]);
  return out;
}

/* ------------------------------------------------------------------ the routes */
const SCENES = fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => f.endsWith('.js') && f !== '_site.js')
  .map((f) => /^ {4}id: '([\w-]+)',/m.exec(fs.readFileSync(path.join(ROOT, 'scenes', f), 'utf8'))).filter(Boolean).map((m) => m[1]);
const half = Math.ceil(SCENES.length / 2), scenes = (view) => [SCENES.slice(0, half), SCENES.slice(half)].map((l) => l.map((id) => view + ':' + id));
const VIEWS = ['home', 'playground', 'lens', 'learn', 'messages', 'agent', 'ai', 'scan', 'watch', 'audit', 'lab', 'how'];
const BATCHES = [
  ['home', 'messages', 'lens'],
  ['learn', 'learn:class'],
  ['playground'].concat(scenes('playground')[0]), scenes('playground')[1],
  ['agent', 'ai'].concat(scenes('ai')[0]), scenes('ai')[1],
  ['scan', 'scan:label', 'scan:verify', 'watch', 'watch:paste', 'watch:nightreel', 'watch:mira'],
  ['audit', 'lab', 'how'],
  ['pitch']
];
const PAGES = ['ai.html', 'privacy.html'];
// GLOSS_ONLY=learn,playground:parcel reads just those routes while a text is being fixed; the full sweep is the one that counts
const ONLY = process.env.GLOSS_ONLY ? process.env.GLOSS_ONLY.split(',') : null;
if (ONLY) { BATCHES.splice(0, BATCHES.length, ...ONLY.map((r) => [r])); PAGES.length = 0; }

// the routes that show a demo page: the only ones the English default changes
const ENGLISH_BATCHES = [
  ['home', 'learn', 'learn:class', 'agent'],
  ['playground'].concat(scenes('playground')[0]), scenes('playground')[1],
  ['ai'].concat(scenes('ai')[0]), scenes('ai')[1],
  ['pitch']
];

const report = [];
function sweepRows(rows, english) {
  const seen = new Set(), bad = [];
  for (const r of rows) {
    const why = classify(r, english);
    if (!why) continue;
    const k = r.route + '|' + r.text;
    if (seen.has(k)) continue;
    seen.add(k);
    bad.push({ route: r.route, text: r.text.slice(0, 700), why, path: r.path, kind: r.kind });
  }
  return bad;
}

test('every foreign phrase on every route has an English gloss, and Veto\'s own text is English (headless browser)', { skip: SKIP }, async (t) => {
  const all = [];
  const clicks = {};
  const read = await eachInPairs(BATCHES, (batch) => runInChrome(path.join(ROOT, 'index.html'), routeScript(batch), '#home'));
  read.forEach((res, i) => {
    assert.deepEqual(res.errors, [], 'page errors in ' + BATCHES[i].join());
    all.push(...res.rows); Object.assign(clicks, res.clicks);
  });
  for (const p of PAGES) {
    const res = await runInChrome(path.join(ROOT, p), routeScript(['page:' + p]), '');
    assert.deepEqual(res.errors, []);
    all.push(...res.rows.map((r) => ({ ...r, route: p })));
  }
  const bad = sweepRows(all);
  const counts = {};
  for (const b of bad) counts[b.route] = (counts[b.route] || 0) + 1;
  t.diagnostic('text nodes read: ' + all.length + '; clicks per route: ' + JSON.stringify(clicks));
  t.diagnostic('findings per route: ' + JSON.stringify(counts));
  if (process.env.GLOSS_REPORT) {
    fs.writeFileSync(process.env.GLOSS_REPORT, 'findings: ' + bad.length + '\nper route: ' + JSON.stringify(counts) + '\n\n' +
      bad.map((b) => b.route + '\t' + b.kind + '\t' + b.why + '\n  text: ' + b.text + '\n  at:   ' + b.path).join('\n') + '\n');
  }
  // the crawl really went through the demos: no route may read nothing
  if (!ONLY) for (const v of VIEWS) assert.ok(all.some((r) => r.route === v), 'route read: ' + v);
  assert.deepEqual(bad.slice(0, 40), [], bad.length + ' foreign phrase(s) without an English gloss (first 40 shown; GLOSS_REPORT=<file> writes all)');
});

test('in the default view the demo pages are English: no foreign text on any route that shows one (headless browser)', { skip: SKIP }, async (t) => {
  const all = [];
  // a few clicks per scene route are enough here: every control of every scene is used in test/scene-en.test.mjs
  const read = await eachInPairs(ENGLISH_BATCHES, (batch) => runInChrome(path.join(ROOT, 'index.html'), routeScript(batch, { english: true, maxClicks: 25 }), '#home'));
  read.forEach((res, i) => {
    assert.deepEqual(res.errors, [], 'page errors in ' + ENGLISH_BATCHES[i].join());
    all.push(...res.rows);
  });
  t.diagnostic('text nodes read: ' + all.length);
  assert.ok(all.some((r) => /Only 2 seats left/.test(r.text)), 'the demo pages were read, in English');
  const bad = sweepRows(all, true);
  assert.deepEqual(bad.slice(0, 40), [], bad.length + ' foreign phrase(s) in the default English view (first 40 shown)');
});

/* ------------------------------------------------------------------ counter-tests: the detector itself */
test('detector: Dutch, French and German sentences are found, English with a stray "die" or "pas" is not', () => {
  assert.equal(looksForeign('Betaal binnen 30 minuten of het wordt teruggestuurd'), 'nl');
  assert.equal(looksForeign('Résiliable à tout moment, vous ne payez pas pour les frais'), 'fr');
  assert.equal(looksForeign('Sie können nicht kündigen und der Preis steigt'), 'de');
  assert.equal(looksForeign('I would rather die than pay for that'), '');
  assert.equal(looksForeign('Do not pass go. Pas'), '');
  assert.equal(looksForeign('The film made her die laughing'), '');
  assert.equal(looksForeign('The cancel button is hidden behind two screens.'), '');
  assert.equal(classify({ text: 'You may die if you do not eat', lang: '', covered: false }), '');
  assert.equal(classify({ text: 'Pas', lang: '', covered: false }), '');
  assert.equal(classify({ text: 'Nederlands', lang: 'nl', covered: false }), '');
});

const FIXTURE = (body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><main id="view">' + body + '</main></body></html>';
async function runFixture(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-gloss-fx-'));
  try {
    const f = path.join(dir, 'fx.html'); fs.writeFileSync(f, FIXTURE(body));
    const res = await runInChrome(f, `(function(){ ${PAGE_LIB}
      var out = { rows: collect() };
      var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); })();`, '', 20000);
    return sweepRows(res.rows.map((r) => ({ ...r, route: 'fixture' })));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('fixture: a Dutch quote with a gloss passes, without one fails (real DOM)', { skip: SKIP }, async () => {
  const nl = 'Per boeking rekent het bedrijf kosten voor de betaling';
  assert.deepEqual(await runFixture('<blockquote><span lang="nl">' + nl + '</span><span class="gloss" lang="en">In English: “A fee is charged per booking”</span></blockquote>'), []);
  assert.deepEqual(await runFixture('<p>Button <span lang="nl">“Betaal nu”</span> <span class="gloss-i" lang="en">(“Pay now”)</span></p>'), []);
  const bad = await runFixture('<blockquote><span lang="nl">' + nl + '</span></blockquote>');
  assert.equal(bad.length, 1, JSON.stringify(bad));
  assert.match(bad[0].why, /looks nl/);
  // the gloss must follow the quote directly: one elsewhere on the page does not cover it
  assert.equal((await runFixture('<p><span lang="nl">' + nl + '</span></p><p>Other</p><span class="gloss">In English: “x”</span>')).length, 1);
  // a fictional demo page keeps its wording, English text with "die" and "pas" alone is fine
  assert.deepEqual((await runFixture('<div class="site"><p>' + nl + '</p></div><p>Players die. Pas</p><p>Het is een goede dag voor een wandeling</p>')).map((b) => b.text), ['Het is een goede dag voor een wandeling']);
  // an element tagged as French with a short label and no gloss is flagged too
  assert.equal((await runFixture('<p><span lang="fr">Résiliable</span></p>')).length, 1);
});
