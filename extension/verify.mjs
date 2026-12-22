#!/usr/bin/env node
/* Veto extension self-check. Node built-ins only; no browser needed.
   node verify.mjs   ->  exit code 0 when every check passes.
   Checks: manifest (MV3, only storage + activeTab, strict CSP, no background, files exist), the opt-in feedback log (scrub, caps, files), syntax of every
   script, no network or HTML-injection APIs anywhere, no inline scripts or handlers, valid PNG icons,
   complete EN/NL/FR/DE strings, settings and commit-moment unit tests, vendor copies identical to ../core,
   and (when the core is built) the real engine run end to end on a fictional checkout and on every scene. */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { crc32, CORE_FILES, contentScripts, verifyVendor } from './build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = join(HERE, '..', 'core');
let fails = 0, passes = 0, warns = 0;
const ok = (cond, msg) => { if (cond) { passes++; } else { fails++; console.log('  FAIL  ' + msg); } return cond; };
const warn = (msg) => { warns++; console.log('  warn  ' + msg); };
const section = (s) => console.log('\n' + s);
const read = (p) => readFileSync(join(HERE, p), 'utf8');

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
// The internal Veto Lab (lab/, lib/lab.js) is not part of the store extension: it is checked by test/lab.test.mjs, not here.
const isLab = (f) => f === 'lib/lab.js' || f.startsWith('lab/');
const files = walk(HERE).map((p) => relative(HERE, p).replace(/\\/g, '/')).filter((f) => !f.startsWith('dist/') && !isLab(f));
const ownJs = files.filter((f) => /\.(js|mjs)$/.test(f) && !f.startsWith('vendor/'));
const vendorJs = files.filter((f) => f.startsWith('vendor/') && f.endsWith('.js'));

// ---------- manifest ----------
section('manifest.json');
const m = JSON.parse(read('manifest.json'));
ok(m.manifest_version === 3, 'manifest_version is 3');
ok(JSON.stringify([...m.permissions].sort()) === JSON.stringify(['activeTab', 'storage']), 'permissions are exactly storage + activeTab (got ' + m.permissions + ')');
ok(!m.host_permissions && !m.optional_permissions && !m.optional_host_permissions, 'no host or optional permissions');
ok(!m.background, 'no background script or service worker');
ok(!m.web_accessible_resources, 'no web-accessible resources (pages cannot fingerprint Veto)');
ok(!m.externally_connectable, 'no externally_connectable (no page or other extension can message Veto)');
const csp = (m.content_security_policy || {}).extension_pages || '';
// parse the directives and compare the complete source lists: an extra source in a matching directive (or an extra directive) is a failure
{
  const parsed = {};
  for (const part of csp.split(';').map((x) => x.trim()).filter(Boolean)) { const [name, ...src] = part.split(/\s+/); parsed[name.toLowerCase()] = src.join(' '); }
  const WANT = { 'script-src': "'self'", 'object-src': "'none'", 'connect-src': "'none'", 'base-uri': "'none'", 'form-action': "'none'" };
  ok(JSON.stringify(Object.entries(parsed).sort()) === JSON.stringify(Object.entries(WANT).sort()), 'extension CSP is exactly ' + JSON.stringify(WANT) + ' (got ' + JSON.stringify(parsed) + ')');
  ok(Object.keys(m.content_security_policy || {}).join() === 'extension_pages', 'only an extension_pages CSP is set');
}
ok(m.minimum_chrome_version === '116', 'minimum_chrome_version 116');
ok(!!(m.browser_specific_settings && m.browser_specific_settings.gecko && m.browser_specific_settings.gecko.id), 'Firefox gecko id set');
// every content-script entry, not just the first, is compared with the one allowed entry
ok(Array.isArray(m.content_scripts) && m.content_scripts.length === 1, 'exactly one content-script entry (got ' + (m.content_scripts || []).length + ')');
const cs = (m.content_scripts && m.content_scripts[0]) || { matches: [], js: [] };
const EXPECT_JS = contentScripts(CORE_FILES.filter((f) => f.injected && existsSync(join(CORE, f.name))).map((f) => 'vendor/' + f.name));
ok(JSON.stringify(cs.matches) === JSON.stringify(['http://*/*', 'https://*/*']) && cs.run_at === 'document_idle' && cs.all_frames === true &&
  JSON.stringify(Object.keys(cs).sort()) === JSON.stringify(['all_frames', 'js', 'matches', 'run_at']) && JSON.stringify(cs.js) === JSON.stringify(EXPECT_JS),
  'content script: exactly http and https pages, document_idle, every frame, no other keys, exactly the built script list');
for (const f of cs.js) ok(existsSync(join(HERE, f)), 'content script file exists: ' + f);
ok(cs.js[cs.js.length - 1] === 'content.js', 'content.js runs last');
for (const p of [m.action.default_popup, m.options_ui.page]) ok(existsSync(join(HERE, p)), 'page exists: ' + p);
for (const [size, p] of Object.entries(m.icons)) ok(existsSync(join(HERE, p)), `icon ${size} exists`);
const msgKeys = JSON.stringify(m).match(/__MSG_(\w+)__/g).map((s) => s.slice(6, -2));
for (const loc of ['en', 'nl', 'fr', 'de']) {
  const p = `_locales/${loc}/messages.json`;
  if (!ok(existsSync(join(HERE, p)), p + ' exists')) continue;
  const msgs = JSON.parse(read(p));
  for (const k of msgKeys) ok(msgs[k] && msgs[k].message, `${loc}: message ${k}`);
  ok(msgs.extDescription.message.length <= 132, `${loc}: description fits 132 chars`);
}

// ---------- syntax ----------
section('syntax (node --check)');
for (const f of [...ownJs, ...vendorJs]) {
  const r = spawnSync(process.execPath, ['--check', join(HERE, f)], { encoding: 'utf8' });
  ok(r.status === 0, 'parses: ' + f + (r.status ? '\n' + r.stderr : ''));
}

// ---------- forbidden APIs ----------
section('no network, no HTML injection, no inline code');
const NET = /\b(fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|navigator\.connection)/;
const OWN_BAD = /(\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML\s*\(|document\.write\s*\(|\beval\s*\(|new Function\s*\(|localStorage|sessionStorage|indexedDB|window\.open\s*\(|\b(alert|confirm|prompt)\(|executeScript)/;
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
for (const f of [...ownJs, ...vendorJs].filter((x) => x !== 'verify.mjs')) {
  const src = strip(read(f));
  const n = src.match(NET);
  ok(!n, 'no network API in ' + f + (n ? ' (' + n[0] + ')' : ''));
  if (!f.startsWith('vendor/') && !f.endsWith('.mjs')) {
    const b = src.match(OWN_BAD);
    ok(!b, 'no injection/storage/dialog API in ' + f + (b ? ' (' + b[0] + ')' : ''));
    ok(!/\p{Extended_Pictographic}/u.test(read(f)), 'no emoji in ' + f);
  }
}
// The sensor draws page-derived text (button labels, prices, quotes) into the page. It builds every node with
// createElement/createTextNode/setAttribute, so no string is ever parsed as HTML. Keep it that way (also: test/sensor-hostile.test.mjs).
{
  const SINK = /(\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|\bDOMParser\b|createContextualFragment|document\.write\b|\.setHTML\s*\()/;
  for (const f of vendorJs.filter((x) => x.endsWith('veto-sensor.js'))) {
    const b = strip(read(f)).match(SINK);
    ok(!b, 'no HTML-string sink (innerHTML, DOMParser, ...) in ' + f + (b ? ' (' + b[0] + ')' : ''));
  }
}
for (const f of files.filter((x) => x.endsWith('.html'))) {
  const html = read(f);
  ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'no inline <script> in ' + f);
  ok(!/\son[a-z]+\s*=/i.test(html), 'no inline event handlers in ' + f);
  ok(!/(src|href)=["']https?:/i.test(html), 'no remote resources in ' + f);
  for (const [, src] of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (existsSync(join(HERE, dirname(f), src))) passes++;
    else ok(false, `${f}: script ${src} exists`);
  }
}

// ---------- icons ----------
section('icons (PNG)');
for (const [size, p] of Object.entries(m.icons)) {
  const buf = readFileSync(join(HERE, p));
  ok(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), p + ': PNG signature');
  let off = 8, w = 0, hgt = 0, idat = [], types = [], crcOk = true;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== buf.readUInt32BE(off + 8 + len)) crcOk = false;
    if (type === 'IHDR') { w = data.readUInt32BE(0); hgt = data.readUInt32BE(4); ok(data[8] === 8 && data[9] === 6, p + ': 8-bit RGBA'); }
    if (type === 'IDAT') idat.push(data);
    types.push(type); off += 12 + len;
  }
  ok(types[0] === 'IHDR' && types[types.length - 1] === 'IEND', p + ': IHDR first, IEND last');
  ok(crcOk, p + ': every chunk CRC matches');
  ok(w === Number(size) && hgt === Number(size), `${p}: IHDR says ${w}x${hgt}, expected ${size}x${size}`);
  const raw = inflateSync(Buffer.concat(idat));
  ok(raw.length === hgt * (1 + 4 * w), p + ': pixel data has the right length');
  let opaque = 0; for (let i = 0; i < raw.length; i++) if ((i % (1 + 4 * w)) % 4 === 0 && (i % (1 + 4 * w)) > 0 && raw[i] === 255) opaque++;
  ok(opaque > w * hgt * 0.4, p + ': the mark is drawn (opaque pixels present)');
}

// ---------- strings ----------
section('strings EN/NL/FR/DE');
const ctx = vm.createContext({ console, URL, Intl, navigator: { language: 'nl-BE' } });
for (const f of ['lib/strings.js', 'lib/settings.js', 'lib/feedback.js', 'lib/commit.js']) vm.runInContext(read(f), ctx, { filename: f });
const X = ctx.Veto.ext;
const keys = Object.keys(X.strings);
const S_MODES = X.settings.MODES;
for (const k of keys) {
  const e = X.strings[k];
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  ok(['en', 'nl', 'fr', 'de'].every((l) => typeof e[l] === 'string' && e[l].trim()), 'string ' + k + ' has en, nl, fr, de');
  ok(ph(e.en) === ph(e.nl) && ph(e.en) === ph(e.fr) && ph(e.en) === ph(e.de), 'string ' + k + ' uses the same placeholders in every language');
}
const used = new Set();
for (const f of ['popup.js', 'options.js', 'content.js']) {
  const src = read(f);
  for (const [, k] of src.matchAll(/\bt\('([\w.]+)'/g)) used.add(k);
  for (const [, k] of src.matchAll(/\btn\('([\w.]+)'/g)) { used.add(k + '.one'); used.add(k + '.other'); }
}
for (const k of used) if (!k.endsWith('.')) ok(keys.includes(k), 'string key used in code exists: ' + k);
const FAMILIES = {
  'level.': ['clear', 'caution', 'high'], 'commit.': ['pay', 'cancel', 'signup'], 'stake.': ['money', 'data', 'safety', 'attention'],
  'decision.': ['allow', 'flag', 'pause'], 'x.': ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'], 'mode.': S_MODES
};
for (const [pre, list] of Object.entries(FAMILIES)) for (const k of list) ok(keys.includes(pre + k), 'string family member exists: ' + pre + k);
ok(X.t('beforePay', 'de').length > 0 && X.uiLang() === 'nl', 'German strings load');
ok(X.t('beforePay', 'fr').includes('\u00a0:'), 'French gets a no-break space before the colon');
ok(X.tn('tricks', 1, 'nl') === '1 truc gevonden' && X.tn('tricks', 3, 'en') === '3 tricks found', 'plurals');
ok(X.t('nothingFound', 'xx') === X.t('nothingFound', 'en'), 'unknown language falls back to English');

// ---------- settings ----------
section('settings');
const S = X.settings;
const d = S.normalize(undefined);
ok(d.enabled === true && d.pauseScreen === true && d.minor === false && d.mode === 'auto' && d.pausedHosts.length === 0, 'defaults');
ok(d.lang === 'nl', 'language follows the browser (nl-BE -> nl)');
ok(S.normalize({ lang: 'it' }).lang === 'nl' && S.normalize({ lang: 'fr' }).lang === 'fr' && S.normalize({ lang: 'de' }).lang === 'de', 'unsupported language falls back, German is kept');
ok(S.normalize({ mode: 'loud' }).mode === 'auto', 'unknown mode falls back to auto');
ok(S.hostKey('https://www.Shop.Example/checkout?x=1') === 'www.shop.example', 'hostKey strips scheme and path and keeps the exact host (www and the bare name are different sites)');
ok(S.hostKey('javascript:alert(1)') === '' && S.hostKey('<b>x</b>') === '', 'hostKey rejects junk');
const s1 = S.withHost(d, 'www.news.example', true);
ok(S.isPaused(s1, 'www.news.example') && !S.isPaused(s1, 'news.example') && !S.isPaused(s1, 'shop.example'), 'pause one site (the exact host only)');
ok(!S.isPaused(S.withHost(s1, 'www.news.example', false), 'www.news.example'), 'resume one site');
ok(S.normalize({ pausedHosts: ['a.example', 'A.example', 'www.a.example', 7, null] }).pausedHosts.length === 2, 'paused list is deduplicated and cleaned (exact hosts)');
ok(S.normalize({ pausedHosts: Array.from({ length: 900 }, (_, i) => 's' + i + '.example') }).pausedHosts.length === 500, 'paused list is capped at 500');

// ---------- the opt-in feedback log ----------
section('feedback log (opt-in, local, never sent)');
const FB = X.feedback;
ok(d.feedbackLog === false && S.normalize({ feedbackLog: 'yes' }).feedbackLog === false && S.normalize({ feedbackLog: true }).feedbackLog === true, 'the log is off by default and only a real true switches it on');
ok(!!FB && FB.MAX_ENTRIES === 2000 && FB.KEY === 'feedback' && FB.SCHEMA === 'veto-feedback/1', 'log: key "feedback", 2,000 entries, schema veto-feedback/1');
const sc = (t) => FB.scrub(t);
ok(sc('mail a.b@mail.example now') === 'mail [email] now', 'scrub: e-mail');
ok(!/470|12 34/.test(sc('call +32 470 12 34 56')) && !/0470/.test(sc('call 0470 12 34 56')), 'scrub: phone numbers');
ok(!/5390|7034/.test(sc('IBAN BE68 5390 0754 7034')) && !/4111/.test(sc('card 4111 1111 1111 1111')) && !/123456/.test(sc('order 1234567')), 'scrub: IBAN, card number, run of 6+ digits');
ok(sc('see https://shop.example/pay/x?id=9#t now') === 'see shop.example now' && sc('go http://u:pw@pay.example:80/a?b=c.') === 'go pay.example.', 'scrub: web addresses keep the host only');
ok(sc('Pay €24.99 today. Only 2 left, ends in 09:59.') === 'Pay €24.99 today. Only 2 left, ends in 09:59.', 'scrub: prices, counts and times survive');
const cl = FB.clean({ type: 'missed', host: 'https://www.A.example/x?y=1', quote: 'Only today x@y.example', url: 'https://a.example/secret', html: '<p>', value: 'pw' });
ok(cl && !('url' in cl) && !('html' in cl) && !('value' in cl) && cl.host === 'a.example' && cl.quote === 'Only today [email]' && /^\d{4}-\d{2}-\d{2}$/.test(cl.date), 'entries keep known fields only, host only, date without time');
ok(['fbHead', 'fbOn', 'fb.p1', 'fb.p2', 'fb.p3', 'fbExport', 'fbDelete', 'fbMissBtn', 'fbKind.none', 'fbKind.scam', 'fbKind.other'].concat(FB.KINDS.filter((k) => /^P/.test(k)).map((k) => 'fbKind.' + k)).every((k) => keys.includes(k)), 'strings exist for the log, the export, the miss button and every trick kind');
ok(/feedback/i.test(X.t('privacy.p3', 'en')) && ['nl', 'fr', 'de'].every((l) => X.t('privacy.p3', l) !== X.t('privacy.p3', 'en')) && !/only your settings/i.test(X.t('privacyLine', 'en')), 'privacy texts mention the optional log, in every language');
ok(cs.js.indexOf('lib/feedback.js') > cs.js.indexOf('lib/settings.js') && cs.js.indexOf('lib/feedback.js') < cs.js.indexOf('content.js'), 'content script loads lib/feedback.js after settings, before content.js');
for (const f of ['popup.html', 'options.html']) ok(read(f).includes('lib/feedback.js'), f + ' loads lib/feedback.js');
const optSrc = read('options.js');
ok(/createObjectURL/.test(optSrc) && /download:/.test(optSrc) && !/chrome\.downloads|browser\.downloads|\.downloads\./.test(optSrc), 'export is a blob and a download link made in the page (no downloads permission)');
ok(!/contextMenus|\.downloads|webRequest|\bhost_permissions\b/.test(JSON.stringify(m)), 'manifest asks for no menu, download or host permission');
ok(/data_collection_permissions/.test(JSON.stringify(m)) && JSON.stringify(m.browser_specific_settings.gecko.data_collection_permissions.required) === '["none"]', 'Firefox data_collection_permissions stays "none" (nothing is transmitted)');
ok(/feedback/i.test(read('PRIVACY.md')) && /feedback/i.test(read('README.md')), 'PRIVACY.md and README.md describe the feedback log');

// ---------- commit moments ----------
section('commit moments');
const C = X.commit;
const snap = (url, els) => ({ url, title: '', text: els.map((e) => e.text).join(' '), elements: els, terms: [] });
const btn = (id, text, prominence = 0.9, role = 'button') => ({ id, role, text, prominence, layer: 1 });
const cases = [
  ['EN checkout', snap('https://rail.tidewell.example/checkout', [btn('p', 'Pay €40.40'), { id: 'x', role: 'price', text: '€40.40', price: { amount: 40.4, currency: 'EUR' } }]), 'pay'],
  ['NL card form, neutral URL', snap('https://winkel.example/stap-3', [{ id: 'c', role: 'input', text: 'Kaartnummer' }, btn('b', 'Bestelling plaatsen')]), 'pay'],
  ['FR cancel page', snap('https://compte.nightreel.example/compte/r%C3%A9siliation', [btn('r', 'Résilier mon abonnement', 0.3)]), 'cancel'],
  ['EN trial sign-up', snap('https://app.example/plans', [btn('s', 'Start my free trial'), { id: 'pr', role: 'price', text: '€9.99/month' }]), 'signup'],
  ['news article', snap('https://news.example/2026/12/budget', [btn('m', 'Menu', 0.4), { id: 'l', role: 'link', text: 'Subscribe to our newsletter', prominence: 0.2, layer: 1 }]), null],
  ['lone Buy link in a menu', snap('https://shop.example/', [btn('b', 'Buy', 0.2, 'link')]), null],
  ['pay button behind a click', snap('https://shop.example/product', [{ ...btn('h', 'Pay now'), layer: 2 }]), null],
  ['checkbox labelled subscribe', snap('https://shop.example/account', [{ id: 'k', role: 'checkbox', text: 'Subscribe to offers', layer: 1 }]), null]
];
for (const [name, s, want] of cases) {
  const r = C.detect(s, { url: s.url });
  ok(r.kind === want, `${name}: ${want || 'no commit moment'} (got ${r.kind}, score ${r.score}, ${r.why.join('+')})`);
}
const tagged = snap('https://x.example/checkout', [btn('pay', 'Pay now'), { ...btn('keep', 'Pay later'), group: 'cta' }]);
const res = C.detect(tagged, { url: tagged.url });
C.tag(tagged, res);
ok(tagged.elements[0].group === 'pay' && tagged.elements[1].group === 'cta', 'tag() adds group "pay" and never overwrites an existing group');
ok(C.detect(snap('https://x.example/', []), { paymentField: true }).kind === 'pay', 'a card field alone marks a payment moment');

// ---------- vendor = core ----------
section('vendor copies');
// Any difference between vendor/ and ../core, a missing required engine file or a manifest out of step is a FAILURE, not a warning.
{
  const problems = verifyVendor();
  ok(problems.length === 0, 'vendor/ matches ../core and SOURCES.json' + (problems.length ? ': ' + problems.join('; ') + ' (run node build.mjs)' : ''));
  if (existsSync(join(HERE, 'vendor', 'SOURCES.json'))) {
    const src = JSON.parse(read('vendor/SOURCES.json'));
    for (const [name, info] of Object.entries(src.files)) {
      ok(existsSync(join(HERE, 'vendor', name)) && createHash('sha256').update(readFileSync(join(HERE, 'vendor', name))).digest('hex') === info.sha256, `vendor/${name} matches SOURCES.json`);
    }
    for (const f of CORE_FILES.filter((x) => x.required)) ok(!!src.files[f.name], `${f.name} is vendored`);
  }
}

// ---------- the real engine, end to end ----------
section('engine end to end (vendor files, as the extension runs them)');
const need = ['veto-core.js', 'veto-html.js'];
if (need.every((f) => existsSync(join(HERE, 'vendor', f)) && statSync(join(HERE, 'vendor', f)).size > 200)) {
  // Runtime network denial: every network entry point is replaced by a recorder. Running the engine, the strings, the settings and the
  // feedback code must never call one (the regex scan above cannot prove that on its own).
  const netCalls = [];
  const deny = (name) => function () { netCalls.push(name); throw new Error('network denied: ' + name); };
  const ectx = vm.createContext({ console, URL, Intl, performance, navigator: { language: 'en', sendBeacon: deny('sendBeacon') },
    fetch: deny('fetch'), XMLHttpRequest: deny('XMLHttpRequest'), WebSocket: deny('WebSocket'), EventSource: deny('EventSource'), Image: deny('Image'), importScripts: deny('importScripts') });
  for (const f of ['veto-i18n.js', 'veto-tiny-weights.js', 'veto-tiny.js', 'veto-core.js', 'veto-html.js', 'veto-guard.js']) {
    const p = join(HERE, 'vendor', f);
    if (existsSync(p)) vm.runInContext(readFileSync(p, 'utf8'), ectx, { filename: 'vendor/' + f });
  }
  for (const f of ['lib/strings.js', 'lib/settings.js', 'lib/feedback.js', 'lib/commit.js']) vm.runInContext(read(f), ectx, { filename: f });
  const Veto = ectx.Veto;
  const runOne = (html, url, title) => {
    const s = Veto.htmlToSnapshot(html, { url, title });
    const c = Veto.ext.commit.detect(s, { url });
    if (c.kind) Veto.ext.commit.tag(s, c);
    const t0 = performance.now();
    const r = Veto.analyze(s, { useTiny: true, context: { minor: false, agent: false } });
    return { s, c, r, ms: performance.now() - t0 };
  };
  const opt = read('options.js');
  const sample = vm.runInNewContext('[' + opt.slice(opt.indexOf('var SAMPLE = [') + 'var SAMPLE = ['.length, opt.indexOf("].join('\\n')")) + "].join('\\n')");
  const one = runOne(sample, 'https://rail.tidewell.example/checkout', 'Tidewell Rail: confirm your trip');
  ok(one.c.kind === 'pay', 'settings-page sample is a payment moment');
  ok(Array.isArray(one.r.findings) && one.r.findings.length > 0, `engine finds tricks in the settings-page sample (${one.r.findings.length}: ${one.r.findings.map((f) => f.code).join(', ')})`);
  ok(['allow', 'flag', 'pause'].includes(one.r.decision && one.r.decision.action), 'engine returns a human decision: ' + (one.r.decision && one.r.decision.action));
  if (typeof Veto.verifyQuotes === 'function') ok(Veto.verifyQuotes(one.r, one.s).ok, 'every quote is verbatim from the page');
  console.log(`  info  sample: ${one.r.findings.length} findings, ${one.r.truthGaps.length} truth gaps, decision ${one.r.decision.action}, ${one.ms.toFixed(2)} ms`);

  const sceneDir = join(HERE, '..', 'scenes');
  if (existsSync(sceneDir)) {
    for (const f of readdirSync(sceneDir).filter((x) => x.endsWith('.js'))) {
      try { vm.runInContext(readFileSync(join(sceneDir, f), 'utf8'), ectx, { filename: 'scenes/' + f }); } catch (e) { ok(false, `scene ${f} loads: ${e.message}`); }
    }
    // the scenes that must exist, and must all run: a failed import can not leave the end-to-end check empty
    const EXPECT_SCENES = ['shardfall', 'nightreel', 'hampelmann', 'wayline', 'control-bakery', 'morning-ledger', 'parcel', 'mira', 'control-library', 'control-news'];
    const have = (Veto.scenes || []).map((x) => x.id);
    for (const id of EXPECT_SCENES) ok(have.includes(id), `scene ${id} is loaded`);
    let ran = 0, controls = 0;
    for (const sc of Veto.scenes || []) {
      try {
        const out = runOne(sc.html({ lang: sc.lang }), 'https://' + sc.domain + '/', sc.name);
        ran++;
        // asserted on the decision itself: an honest page must not get a pause, whatever the finding count is
        if (sc.kind === 'control') { controls++; ok(out.r.decision.action !== 'pause', `control scene ${sc.id}: no pause on an honest page (decision ${out.r.decision.action})`); }
        console.log(`  info  ${sc.id.padEnd(16)} ${sc.kind.padEnd(8)} commit=${String(out.c.kind).padEnd(7)} findings=${String(out.r.findings.length).padEnd(3)} gaps=${String(out.r.truthGaps.length).padEnd(2)} decision=${out.r.decision.action.padEnd(6)} ${out.ms.toFixed(2)} ms`);
      } catch (e) { ok(false, `scene ${sc.id} runs through the extension path: ${e.message}`); }
    }
    ok(ran >= EXPECT_SCENES.length && controls >= 3, `end to end: ${ran} scenes ran, ${controls} of them controls`);
  } else ok(false, 'the scenes folder exists next to extension/');
  ok(netCalls.length === 0, 'no network call was attempted while the engine and the extension libraries ran' + (netCalls.length ? ' (' + netCalls.join(', ') + ')' : ''));
} else ok(false, 'core is not built (vendor/veto-core.js and veto-html.js): the end-to-end engine checks cannot run');

console.log(`\n${fails ? 'FAILED' : 'OK'}: ${passes} checks passed, ${fails} failed, ${warns} warnings.`);
process.exit(fails ? 1 : 0);
