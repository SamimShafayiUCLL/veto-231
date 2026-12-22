// Smoke test for the whole showcase, in Node, without a browser.
//
//   node test/smoke.mjs
//
// 1. Loads every <script src> from index.html, in page order, into one vm context with a minimal fake
//    window/document. The document stays in readyState "loading", so app.js only queues its boot: this
//    checks that every file registers itself without touching the DOM at load time.
// 2. Asserts that the contract APIs (wave 1 and wave 2), 9 scenes, 13 views and every icon are there.
// 3. Static checks on the shipped files: CSP meta, PWA links, no vendor library loaded by index.html, no inline
//    scripts, no inline event handlers, no network APIs, no CDN URLs (ai.html's model host is the one exception),
//    no emoji, no banned marketing words, every scene on a .example domain, sw.js precache list up to date.
//
// Exit code 0 = all good, 1 = at least one check failed. Prints one line per check.
//
// The separate slow browser check is test/lens-e2e.mjs (headless Chrome/Edge runs the 8 Screenshot-check samples).

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
let failed = 0, passed = 0;
const ok = (cond, label, detail) => {
  if (cond) { passed++; console.log('  ok    ' + label); }
  else { failed++; console.log('  FAIL  ' + label + (detail ? '\n        ' + detail : '')); }
};

// ---- 1. load the page's scripts -----------------------------------------------------------------------------
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scriptSrcs = [...indexHtml.matchAll(/<script\b([^>]*)>/gi)].map((m) => {
  const src = /\bsrc="([^"]+)"/i.exec(m[1]);
  return { src: src ? src[1] : null, defer: /\bdefer\b/i.test(m[1]), late: /\btype="text\/veto-late"/.test(m[1]) };
});

console.log('index.html');
ok(scriptSrcs.length > 0, scriptSrcs.length + ' script tags found');
ok(scriptSrcs.every((s) => s.src), 'every <script> has a src (no inline script blocks)');
ok(scriptSrcs.every((s) => s.defer || s.late || s.src === 'app/route.js'), 'every <script> is defer or waits for app/load.js; only the tiny app/route.js runs before the page is drawn');
const missing = scriptSrcs.filter((s) => s.src && !fs.existsSync(path.join(ROOT, s.src)));
ok(missing.length === 0, 'every script file exists', missing.map((s) => s.src).join(', '));
ok(!/<script\b[^>]*>[^<\s]/i.test(indexHtml), 'no inline <script> content');
{
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(indexHtml);
  const csp = m ? m[1].split(';').map((d) => d.trim()) : [];
  const need = ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "frame-src 'none'",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'"];
  ok(!!m && need.every((d) => csp.includes(d)) && !/unsafe-eval|https?:/.test(m[1]),
    'CSP meta present with the contract policy (default-src \'self\', connect-src \'self\', no remote hosts)',
    need.filter((d) => !csp.includes(d)).join(', '));
}
ok(!/vendor\//.test(indexHtml), 'index.html loads nothing from vendor/ (OCR and LLM libraries load on first use only)');
ok(/<link rel="manifest" href="manifest.webmanifest">/.test(indexHtml) && /<meta name="theme-color"/.test(indexHtml), 'manifest link and theme-color meta present');
let manifest = null;
try { manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8')); } catch (e) { manifest = null; }
const iconFiles = manifest && Array.isArray(manifest.icons) ? manifest.icons.map((i) => i.src) : [];
ok(manifest && manifest.start_url && iconFiles.length >= 2 && iconFiles.every((f) => fs.existsSync(path.join(ROOT, f))), 'manifest parses and every icon file exists');
const order = scriptSrcs.map((s) => s.src).filter((s) => s !== 'app/route.js');
const expectedHead = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js',
  'core/veto-html.js', 'core/veto-guard.js', 'core/veto-sensor.js',
  'core/veto-msg.js', 'core/veto-ocr.js', 'core/veto-explain.js', 'core/veto-diff.js', 'core/veto-voice.js', 'core/veto-label.js'];
ok(expectedHead.every((f, i) => order[i] === f), 'core files load first, in contract order (wave 1, then wave 2)');
const coreFiles = fs.readdirSync(path.join(ROOT, 'core')).filter((f) => f.endsWith('.js'));
ok(coreFiles.every((f) => order.includes('core/' + f)), 'every core/*.js file is loaded by index.html', coreFiles.filter((f) => !order.includes('core/' + f)).join(', '));
ok(order[order.length - 1] === 'app/app.js', 'app/app.js loads last');
ok(order.indexOf('app/pwa.js') === order.length - 2, 'app/pwa.js loads just before app/app.js');
{
  const g = spawnSync(process.execPath, [path.join(ROOT, 'tools-showcase/gen-load.mjs'), '--check'], { encoding: 'utf8' });
  ok(g.status === 0, 'which script waits for which page is up to date (tools-showcase/gen-load.mjs)', (g.stderr || '').trim());
}
const sceneIdx = order.map((s, i) => (s.startsWith('scenes/') ? i : -1)).filter((i) => i >= 0);
const appIdx = order.map((s, i) => (s.startsWith('app/') ? i : -1)).filter((i) => i >= 0);
const dataIdx = order.map((s, i) => (s.startsWith('data/') ? i : -1)).filter((i) => i >= 0);
ok(Math.max(...sceneIdx) < Math.min(...dataIdx) && Math.max(...dataIdx) < Math.min(...appIdx),
  'scenes, then data, then app files');
const sceneFiles = fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => f.endsWith('.js'));
// app/ai-page.js belongs to ai.html (the opt-in model download page) and must never load in index.html.
const PAGE_ONLY = ['ai-page.js'];
const appFiles = fs.readdirSync(path.join(ROOT, 'app')).filter((f) => f.endsWith('.js') && !PAGE_ONLY.includes(f));
ok(sceneFiles.every((f) => order.includes('scenes/' + f)), 'every scenes/*.js file is loaded by index.html');
const loaded = new Set(scriptSrcs.map((s) => s.src));
ok(appFiles.every((f) => loaded.has('app/' + f)), 'every app/*.js view file is loaded by index.html', appFiles.filter((f) => !loaded.has('app/' + f)).join(', '));
ok(PAGE_ONLY.every((f) => !order.includes('app/' + f)), 'app/ai-page.js is not loaded by index.html');
const dataFiles = fs.readdirSync(path.join(ROOT, 'data')).filter((f) => f.endsWith('.js'));
ok(dataFiles.every((f) => order.includes('data/' + f)), 'every data/*.js file is loaded by index.html', dataFiles.filter((f) => !order.includes('data/' + f)).join(', '));

// A fake DOM that is just enough for "register at load". Anything a script tries beyond this is recorded.
const touched = [];
function fakeNode(name) {
  const node = {
    nodeName: name, style: {}, dataset: {}, children: [], childNodes: [], classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, hasAttribute() { return false; },
    appendChild(c) { this.children.push(c); return c; }, removeChild(c) { return c; }, insertBefore(c) { return c; },
    addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    getElementsByTagName() { return []; }, attachShadow() { return fakeNode('#shadow'); },
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    set textContent(v) { this._t = v; }, get textContent() { return this._t || ''; },
    set innerHTML(v) { touched.push('innerHTML at load on <' + name + '>'); }, get innerHTML() { return ''; },
  };
  return node;
}
const listeners = {};
const documentFake = {
  readyState: 'loading',
  documentElement: fakeNode('html'), head: fakeNode('head'), body: fakeNode('body'),
  addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }, removeEventListener() {},
  createElement: (n) => fakeNode(n), createElementNS: (_ns, n) => fakeNode(n), createTextNode: (t) => ({ nodeValue: t }),
  createDocumentFragment: () => fakeNode('#fragment'),
  getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
};
const storage = new Map();
const windowFake = {
  document: documentFake,
  location: { hash: '', href: 'file:///showcase/index.html', protocol: 'file:' },
  navigator: { userAgent: 'node-smoke', language: 'en', languages: ['en'] },
  localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: (id) => clearTimeout(id),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  performance: { now: () => performance.now(), getEntriesByType: () => [] },
  console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, Math, Date, JSON, Promise,
  MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  HTMLElement: class {}, Element: class {}, Node: class {}, Event: class {}, CustomEvent: class {},
  WeakMap, WeakSet, Map, Set, Symbol, Reflect, Proxy, TextEncoder, TextDecoder, Uint8Array, Int8Array, Float32Array, Float64Array, ArrayBuffer,
  Uint32Array, Int32Array, Uint16Array, DataView, URL, URLSearchParams,
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  // network APIs exist in a browser; recording any call proves nothing is fetched at load
  fetch: () => { touched.push('fetch() at load'); return Promise.reject(new Error('no network')); },
  XMLHttpRequest: class { constructor() { touched.push('XMLHttpRequest at load'); } },
  WebSocket: class { constructor() { touched.push('WebSocket at load'); } },
};
windowFake.window = windowFake; windowFake.self = windowFake; windowFake.globalThis = windowFake;
const ctx = vm.createContext(windowFake);

console.log('\nscripts load in a fake window');
const loadErrors = [];
for (const s of scriptSrcs) {
  if (!s.src) continue;
  const file = path.join(ROOT, s.src);
  if (!fs.existsSync(file)) continue;
  try { vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: s.src }); }
  catch (e) { loadErrors.push(s.src + ': ' + (e && e.stack ? e.stack.split('\n').slice(0, 2).join(' / ') : e)); }
}
ok(loadErrors.length === 0, 'no exception at load (' + scriptSrcs.length + ' files)', loadErrors.join('\n        '));
ok(touched.length === 0, 'no DOM writes or network calls at load', touched.join(', '));
ok((listeners.DOMContentLoaded || []).length >= 1, 'app.js waits for DOMContentLoaded to boot');

const V = ctx.Veto || {};
console.log('\ncontract APIs');
ok(typeof V.analyze === 'function', 'Veto.analyze');
ok(typeof V.verifyQuotes === 'function', 'Veto.verifyQuotes');
ok(V.PATTERNS && ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].every((p) => V.PATTERNS[p]), 'Veto.PATTERNS has P1..P8');
ok(typeof V.htmlToSnapshot === 'function', 'Veto.htmlToSnapshot');
ok(V.guard && typeof V.guard.check === 'function' && typeof V.guard.agentCard === 'function', 'Veto.guard.check and agentCard');
ok(V.tiny && typeof V.tiny.score === 'function' && V.tiny.info && V.tiny.info.params > 0, 'Veto.tiny.score and info (' + (V.tiny && V.tiny.info ? V.tiny.info.params + ' params' : 'missing') + ')');
ok(V.i18n && typeof V.i18n.t === 'function' && typeof V.i18n.pick === 'function', 'Veto.i18n.t and pick');
ok(V.sensor && ['snapshot', 'mount', 'watch'].every((k) => typeof V.sensor[k] === 'function'), 'Veto.sensor.snapshot, mount, watch');
ok(typeof V.icon === 'function', 'Veto.icon');
const ICONS = 'shield eye alert pause clock euro lock user bot check x arrow copy scan book chart layers phone desktop play reset info money data safety attention terms cart gift'.split(' ');
const badIcons = typeof V.icon === 'function' ? ICONS.filter((n) => !/^<svg[\s\S]*<\/svg>$/.test(String(V.icon(n)).trim())) : ICONS;
ok(badIcons.length === 0, 'all ' + ICONS.length + ' contract icons render as <svg>', badIcons.join(', '));
const labelled = typeof V.icon === 'function' ? String(V.icon('shield', 'Protected')) : '';
ok(/aria-label="Protected"|<title>Protected<\/title>/.test(labelled) && !/aria-hidden="true"/.test(labelled), 'icon with a label is not aria-hidden');
ok(V.auditAgg || V.audit || ctx.VetoAuditAgg || Object.keys(V).some((k) => /audit/i.test(k)), 'audit aggregate data registered');

console.log('\nwave 2 APIs');
ok(typeof V.checkMessage === 'function' && V.msg && typeof V.msg.check === 'function', 'Veto.checkMessage and Veto.msg');
ok(V.ocr && ['toSnapshot', 'lines', 'locate', 'marks'].every((k) => typeof V.ocr[k] === 'function'), 'Veto.ocr.toSnapshot, lines, locate, marks');
ok(V.explain && ['buildPrompt', 'check', 'template'].every((k) => typeof V.explain[k] === 'function'), 'Veto.explain.buildPrompt, check, template');
ok(typeof V.diffTerms === 'function', 'Veto.diffTerms');
ok(V.voice && ['speak', 'stop', 'available'].every((k) => typeof V.voice[k] === 'function'), 'Veto.voice.speak, stop, available');
ok(V.label && ['fromReport', 'verify', 'render'].every((k) => typeof V.label[k] === 'function'), 'Veto.label.fromReport, verify, render');
ok('pilot' in V && (V.pilot === null || (typeof V.pilot === 'object' && Array.isArray(V.pilot.summary))), 'Veto.pilot is null or real results (' + (V.pilot === null ? 'null: no run yet' : V.pilot && V.pilot.runs + ' runs') + ')');
ok(V.termsHistory && typeof V.termsHistory === 'object', 'Veto.termsHistory registered');
ok(Array.isArray(V.msgCases) && V.msgCases.length >= 45, 'Veto.msgCases registered (' + (V.msgCases ? V.msgCases.length : 0) + ' messages for #lab)');
ok(V.pwa && typeof V.pwa === 'object', 'Veto.pwa registered');
// a working call through each new API, in the fake window
try {
  const m = V.checkMessage('Parcelo: pay the €1.99 customs fee within 2 hours or your parcel is returned: parcelo-fee.example/pay');
  ok(m && ['suspicious', 'scam', 'danger'].includes(m.verdict) && m.quotesVerified === true, 'checkMessage flags a parcel-fee text with verbatim quotes (' + (m && m.verdict) + ')');
  const safe = V.checkMessage('See you at 7 for dinner, I will bring dessert.');
  ok(safe && safe.verdict === 'safe', 'checkMessage leaves an ordinary message safe');
} catch (e) { ok(false, 'checkMessage runs', e.message); }
try {
  const words = [];
  let x = 40;
  for (const w of 'Offer ends in 09:59'.split(' ')) { words.push({ text: w, bbox: { x0: x, y0: 300, x1: x + w.length * 15, y1: 328 }, conf: 92 }); x += w.length * 15 + 9; }
  const snap = V.ocr.toSnapshot(words, { width: 780, height: 1600, lang: 'en' });
  ok(snap && Array.isArray(snap.elements) && /09:59/.test(snap.text), 'ocr.toSnapshot turns words into a snapshot');
} catch (e) { ok(false, 'ocr.toSnapshot runs', e.message); }
try {
  const d = V.diffTerms('You can cancel at any time.', 'You can cancel after a minimum term of 12 months.', { lang: 'en' });
  ok(d && Array.isArray(d.clauses) && d.clauses.length > 0 && Array.isArray(d.commitmentChanges), 'diffTerms returns clauses and commitment changes');
} catch (e) { ok(false, 'diffTerms runs', e.message); }

console.log('\nscenes');
const scenes = V.scenes || [];
ok(scenes.length === 10, scenes.length + ' scenes registered');
const ids = scenes.map((s) => s.id);
ok(new Set(ids).size === ids.length, 'scene ids are unique');
for (const s of scenes) {
  const probs = [];
  if (!/\.example$/.test(s.domain || '')) probs.push('domain not .example');
  if (!['trick', 'control'].includes(s.kind)) probs.push('kind');
  if (typeof s.html !== 'function') probs.push('html()');
  if (!s.task || !s.task.naive || !s.task.safe || !s.task.goal || !s.task.goal.en || !s.task.goal.nl || !s.task.goal.fr) probs.push('task');
  if (!s.gold || !Array.isArray(s.gold.patterns)) probs.push('gold');
  let h = '';
  try { h = s.html({ lang: s.lang }); } catch (e) { probs.push('html() threw: ' + e.message); }
  if (h && h !== s.html({ lang: s.lang })) probs.push('html() is not pure');
  if (h && s.task && !h.includes('data-veto-id="' + s.task.naive + '"')) probs.push('task.naive id not in html');
  if (h && s.task && !h.includes('data-veto-id="' + s.task.safe + '"')) probs.push('task.safe id not in html');
  const css = (s.css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (css && css.split('}').some((rule) => { const sel = rule.split('{')[0].trim(); return sel && !sel.startsWith('@') && !/^(from|to|\d+%)/.test(sel) && sel.split(',').some((x) => x.trim() && !x.trim().startsWith('.s-')); })) probs.push('css selector outside .s-*');
  ok(probs.length === 0, s.id + ' (' + s.kind + ', ' + s.lang + ', ' + s.domain + ')', probs.join('; '));
}

console.log('\nviews');
const views = V.views || [];
const want = { home: 1, playground: 2, messages: 3, lens: 4, agent: 5, scan: 6, watch: 7, lab: 8, learn: 9, audit: 10, ai: 11, how: 12, pitch: 13 };
ok(views.length === 13, views.length + ' views registered');
for (const [id, ord] of Object.entries(want)) {
  const v = views.find((x) => x.id === id);
  ok(v && v.order === ord && typeof v.mount === 'function' && typeof v.title === 'string', '#' + id + ' order ' + ord + (v ? ' "' + v.title + '"' : ' missing'));
}

// ---- 3. static checks on shipped files ---------------------------------------------------------------------------
console.log('\nstatic checks');
const SHIPPED_DIRS = ['app', 'core', 'scenes', 'data', 'extension', 'agent', 'cli'];
const files = ['index.html', 'ai.html', 'sw.js'].filter((f) => fs.existsSync(path.join(ROOT, f)));
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'vendor' && !e.name.startsWith('.')) walk(p); }
    else if (/\.(js|mjs|html)$/.test(e.name)) files.push(rel(p));
  }
};
SHIPPED_DIRS.forEach((d) => fs.existsSync(path.join(ROOT, d)) && walk(path.join(ROOT, d)));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// inline handlers: an on*="..." attribute inside markup, in .html files and in template strings
const handlerHits = [];
for (const f of files) {
  const src = read(f);
  const re = /<[a-zA-Z][^<>`]*?\son(?:click|load|error|change|input|submit|focus|blur|key\w+|mouse\w+|pointer\w+|touch\w+|toggle|scroll)\s*=/g;
  let m; while ((m = re.exec(src))) handlerHits.push(f + ':' + src.slice(0, m.index).split('\n').length);
}
ok(handlerHits.length === 0, 'no inline on*= event handler attributes in ' + files.length + ' files', handlerHits.join(', '));

const inlineScript = files.filter((f) => f.endsWith('.html') && /<script\b(?![^>]*\bsrc=)[^>]*>/i.test(read(f)));
ok(inlineScript.length === 0, 'no inline <script> blocks in any .html', inlineScript.join(', '));
const jsUrl = files.filter((f) => /href\s*=\s*["']javascript:/i.test(read(f)));
ok(jsUrl.length === 0, 'no javascript: URLs', jsUrl.join(', '));

// network: the browser code never calls fetch/XHR/WebSocket/sendBeacon/EventSource (Node tools may use fs only)
const browserFiles = files.filter((f) => /^(app|core|scenes|data)\//.test(f) || (f.startsWith('extension/') && !f.startsWith('extension/test/') && f.endsWith('.js')));
const netHits = browserFiles.filter((f) => /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|new\s+EventSource|importScripts\s*\(/.test(read(f)));
ok(netHits.length === 0, 'no network APIs in ' + browserFiles.length + ' browser files', netHits.join(', '));
const remote = browserFiles.concat(['index.html']).filter((f) => /(?:src|href)\s*=\s*["']https?:\/\/[^"']+\.(?:js|css|png|jpe?g|gif|svg|webp|woff2?)/i.test(read(f)) || /@import\s+url\(\s*["']?https?:/i.test(read(f)));
ok(remote.length === 0, 'no remote scripts, styles, images or fonts', remote.join(', '));

// CDN and model hosts: only ai.html and its own script (app/ai-page.js) may name the model host, and nothing may name a CDN.
const CDN = /https?:\/\/(?:[a-z0-9-]+\.)*(?:unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com|googleapis\.com|gstatic\.com|cloudflare\.com|esm\.sh|skypack\.dev|cdn\.[a-z0-9.-]+|huggingface\.co|hf\.co)\b/i;
const MODEL_PAGE = ['ai.html', 'app/ai-page.js'];
const cdnHits = files.concat(['manifest.webmanifest']).filter((f) => !MODEL_PAGE.includes(f) && CDN.test(read(f)));
ok(cdnHits.length === 0, 'no CDN or model-host URLs outside ai.html (' + files.length + ' files)', cdnHits.join(', '));
const aiHtml = fs.existsSync(path.join(ROOT, 'ai.html')) ? read('ai.html') : '';
ok(!aiHtml || /connect-src 'self' https:\/\/huggingface\.co/.test(aiHtml), 'ai.html limits connect-src to itself and the model host');
// The one place that may read the clipboard is the "Paste" button of the message check: once, and only inside its own click.
const PASTE = 'app/messages.js';
const pasteReads = (read(PASTE).match(/clipboard\.read\w*\(/g) || []).length;
ok(pasteReads === 1 && /pasteBtn\.addEventListener\('click', function \(\) \{[^}]{0,200}clipboard\.readText\(\)/.test(read(PASTE)), 'the clipboard is read once, and only after pressing "Paste"');
const forbiddenUi = browserFiles.filter((f) => f !== PASTE && /(?<![|(\w.'"])(?:alert|confirm|prompt)\(|window\.(?:alert|confirm|prompt|open)\s*\(|clipboard\.read/.test(read(f).replace(/\/\/.*$/gm, '')));
ok(forbiddenUi.length === 0, 'no alert/confirm/prompt, window.open or other clipboard reads', forbiddenUi.join(', '));

// emoji used as icons or decoration (pictographs, sparkles, the emoji variation selector). Plain typographic
// symbols, such as the arrow and check mark in the HTML entity table, are fine.
const emojiRe = /[\u{1F000}-\u{1FAFF}\u{2728}\u{2B50}\u{2B55}\u{FE0F}]/u;
const emojiHits = files.filter((f) => emojiRe.test(read(f)));
ok(emojiHits.length === 0, 'no emoji in shipped files', emojiHits.join(', '));

// house words, in the showcase's own copy and Veto's own UI. Not in core/ (detection lexicons must match how
// real pages talk, e.g. "unlock") and not in scenes/ (the fictional shops may sound like real shops).
const banned = /\b(?:seamless(?:ly)?|cutting[- ]edge|unlock(?:s|ing)?|empower(?:s|ing|ment)?|harness(?:es|ing)?|revolutioni[sz]e|AI[- ]powered|game[- ]chang\w*|next[- ]gen(?:eration)?|supercharg\w*)\b/i;
const bannedHits = [];
for (const f of files.filter((x) => /^(?:app\/|index\.html|extension\/(?!test\/))/.test(x))) {
  const src = read(f);
  const m = banned.exec(src);
  if (m) bannedHits.push(f + ' "' + m[0] + '"');
}
ok(bannedHits.length === 0, 'no banned marketing words in user-facing files', bannedHits.join(', '));

// every hostname mentioned inside a scene is .example (or an allowed public help contact)
const HELP_HOSTS = /^(?:childfocus\.be|safeonweb\.be|consumerconnect\.be)$/;
const hostHits = [];
for (const f of sceneFiles) {
  const src = read('scenes/' + f);
  for (const m of src.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!/\.example$/i.test(m[1]) && !HELP_HOSTS.test(m[1]) && m[1] !== 'www.w3.org') hostHits.push(f + ' ' + m[1]);
  }
}
ok(hostHits.length === 0, 'scenes link only to .example hosts or Belgian help services', hostHits.join(', '));

// the offline list in sw.js must match the files on disk (icons/gen-precache.mjs writes it)
if (fs.existsSync(path.join(ROOT, 'icons/gen-precache.mjs'))) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'icons/gen-precache.mjs'), '--check'], { encoding: 'utf8' });
  ok(r.status === 0, 'sw.js precache list is up to date (node icons/gen-precache.mjs --check)', (r.stdout + r.stderr).trim().split('\n').slice(-3).join(' / '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
