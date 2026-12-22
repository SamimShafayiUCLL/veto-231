// How Veto READS a page, and when it reads again: privacy, trust in what the page says about itself, coverage, rescans and bounded work.
// Real headless Chrome or Edge (no browser: skipped; set VETO_CHROME). Every page below is invented; no site, brand or host names.
//   A. the sensor     (privacy, invisible characters, user-generated regions, native semantics, defaults, visibility, language,
//                      prominence, shadow controls, caps and coverage, deep pages, example regions, the help message)
//   B. the content script (loopback trust, timers vs prices, attribute watching, shadow roots, validation on a press, failed scans,
//                      slow pages, selection privacy, bounded sets, frames)
//   C. commit-moment detection (routes, query noise, strongest button)
//   D. a real (trusted) click on a custom switch still counts as the person's own choice
// Run: node --test test/sensor-reading.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];
const EXT_LIBS = ['extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'extension/lib/commit.js'];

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
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

function runPage(scripts, body, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-read-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>reading</title>' + (opts.head || '') + '</head><body>' +
      scripts.map((s) => '<script src="' + u(s.startsWith('/') || /^[A-Za-z]:/.test(s) ? s : path.join(ROOT, s)) + '"></script>').join('') +
      (opts.pre || '') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=' + (opts.budget || 60000), '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const FINISH = `function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }`;

// ------------------------------------------------------------------------------------------------ A. the sensor
const SENSOR = `(function () {
${FINISH}
var out = { errors: [] };
var T = document.createElement('main'); T.id = 't'; document.body.appendChild(T);
function snap(html, o) { T.innerHTML = html; return Veto.sensor.snapshot(T, Object.assign({ pageMarks: false, url: 'https://shop.example/x' }, o || {})); }
function rowsById(s) { var m = {}; s.elements.forEach(function (e) { m[e.id] = e; }); return m; }
function step(name, fn) { try { out[name] = fn(); } catch (e) { out.errors.push(name + ': ' + String(e && e.stack || e)); } }

step('privacy', function () {
  var s = snap('<p>Public offer words here</p><textarea>my secret diary 4242</textarea><div contenteditable="true">typed secret words</div>' +
    '<div contenteditable="plaintext-only">plain secret words</div><div role="textbox">textbox secret words</div><input type="text" value="typed-value-xyz">' +
    '<input type="submit" value="Send order"><div contenteditable="false">fixed words stay</div><div contenteditable>Total EUR 50.00 typed</div>' +
    '<div id="ed" contenteditable="true"><b>deep typed secret</b></div>');
  return { text: s.text, rows: s.elements.map(function (e) { return [e.role, e.text]; }), prices: s.elements.filter(function (e) { return e.role === 'price'; }).length };
});

step('invisible', function () {
  var s = snap('<p>Pre\\u200Bticked add\\u200Don and fr\\u00ADee tri\\u202Eal \\u2066x\\u2069 \\u061Cok \\uFEFFend</p><button id="b">Pay\\u200B now</button><p>\\u0645\\u0631\\u062D\\u0628\\u0627 stays</p><span>ab\\u200Bc</span>');
  return { text: s.text, btn: rowsById(s).b.text };
});

step('ugc', function () {
  var a = snap('<p>shop words</p><div class="comments"><p>Great product loved it lol last chance</p></div>');
  var b = snap('<p>shop words</p><div class="comment-section"><form><input type="password" name="pw"><button type="submit">Pay now</button></form><p>Complete your purchase here</p></div>');
  var c = snap('<p>shop words</p><div role="log"><p>chat line one</p></div>');
  var d = snap('<p>shop words</p><div id="live-chat"><p>hello agent</p><input name="card number"><button>Send</button></div>');
  var e = snap('<p>shop words</p><div class="comments"><p>Only 3 left, hurry!</p><button>Reply</button><a href="#">Report</a></div>');
  var f = snap('<div class="comment-list"><div class="comment">first words</div></div><p>after words</p>');
  return { a: a.text, b: b.text, bRows: b.elements.length, c: c.text, d: d.text, e: e.text, f: f.text };
});

step('native', function () {
  var s = snap('<form><input id="pw" type="password" role="presentation"><input id="cc" autocomplete="cc-number" role="none"><input id="sb" type="submit" value="Pay" role="link">' +
    '<button id="bt" type="submit" role="text">Order</button><input id="ck" type="checkbox" role="switch"><button id="bl" type="button" role="link">Info</button>' +
    '<input id="tx" type="text" role="button"><select id="sl" role="button"><option>a</option></select></form>');
  var m = rowsById(s), o = {};
  Object.keys(m).forEach(function (k) { o[k] = [m[k].role, m[k].secret || '']; });
  return o;
});

step('visibility', function () {
  var s = snap('<button id="v1" style="opacity:0">Buy</button><button id="v2" style="visibility:hidden">Buy</button><div style="opacity:0"><button id="v3">Buy</button></div>' +
    '<button id="v4" style="opacity:.5">Buy</button><button id="v5">Buy</button><div style="visibility:hidden"><button id="v6" style="visibility:visible">Buy</button></div>');
  var m = rowsById(s), o = {};
  Object.keys(m).forEach(function (k) { o[k] = m[k].layer; });
  return o;
});

step('lang', function () {
  var nl = 'Dit is een aanbieding voor jou en het is niet duur. Wij hebben ook een extra optie voor je, deze wordt niet automatisch gekozen. Je kunt naar de winkel gaan of het online doen.';
  var fr = 'Voici une offre pour vous et elle est valable dans notre boutique. Nous avons aussi une option pour vous, elle est sur la page. Vous pouvez payer avec une carte pour les achats.';
  var de = 'Das ist ein Angebot für Sie und es ist nicht teuer. Wir haben auch eine Option für Sie, sie wird nicht automatisch gewählt. Sie können auf der Seite mit der Karte bezahlen.';
  var en = 'This is an offer for you and it is not expensive. We have also an option for you, it will not be chosen automatically. You can pay with a card from the page.';
  function body(html) { document.body.removeChild(T); var d = document.createElement('div'); d.id = 'lb'; d.innerHTML = html; document.body.insertBefore(d, document.body.firstChild); return d; }
  function lang(htmlLang, html, o) {
    document.documentElement.setAttribute('lang', htmlLang);
    if (htmlLang === '') document.documentElement.removeAttribute('lang');
    var d = body(html);
    var s = Veto.sensor.snapshot(document.body, Object.assign({ pageMarks: false, url: 'https://shop.example/x' }, o || {}));
    d.remove(); document.body.insertBefore(T, document.body.firstChild);
    return s.lang;
  }
  var o = {
    firstChildFr_textNl: lang('en', '<div lang="fr">Bonjour</div><p>' + nl + '</p>'),
    declaredNl_childEn: lang('nl', '<div lang="en">Welcome</div><p>' + nl + '</p>'),
    declaredFr_childNl: lang('fr', '<div lang="nl">Welkom</div><p>' + fr + '</p>'),
    declaredDe: lang('de', '<p>' + de + '</p>'),
    noLang_en: lang('', '<p>' + en + '</p>'),
    declaredEn_en: lang('en', '<p>' + en + '</p>'),
    declaredEn_short: lang('en', '<p>Hallo</p>'),
    declaredNl_someEnglishWords: lang('nl', '<p>' + nl + ' Shop now, free shipping, best price.</p>'),
    optsWins: lang('nl', '<p>' + en + '</p>', { lang: 'fr' })
  };
  document.documentElement.setAttribute('lang', 'en');
  return o;
});

step('prominence', function () {
  var html = '';
  for (var i = 0; i < 12; i++) html += '<button id="s' + i + '" style="width:80px;height:30px;padding:0;margin:2px;background:#336;color:#fff;border:0">Opt ' + i + '</button>';
  html += '<button id="big" style="width:700px;height:300px;background:#a00;color:#fff;border:0">Big banner</button>';
  var s = snap(html), m = rowsById(s);
  var two = snap('<button id="acc" style="width:300px;height:60px;background:#06c;color:#fff;border:0;font-weight:700">Accept all</button><button id="rej" style="width:70px;height:20px;background:none;border:0;padding:0">no</button>'), m2 = rowsById(two);
  return { big: m.big.prominence, small: m.s0.prominence, pairAcc: m2.acc.prominence, pairRej: m2.rej.prominence };
});

step('shadow', function () {
  T.innerHTML = '<div id="h1"></div><button id="lb">Other</button><x-card id="h2"><button id="slotted">Subscribe</button></x-card>';
  var r1 = T.querySelector('#h1').attachShadow({ mode: 'open' });
  r1.innerHTML = '<p>Shadow words here</p><input type="checkbox" id="sc" checked><label for="sc">Add insurance</label><button id="sb">Pay now</button>';
  var r2 = T.querySelector('#h2').attachShadow({ mode: 'open' });
  r2.innerHTML = '<p>card frame</p><slot></slot>';
  var s = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' });
  return { ids: s.elements.map(function (e) { return e.id + ':' + e.role + ':' + e.text; }), text: s.text };
});

step('caps', function () {
  var html = '<h2>Long list</h2>';
  for (var i = 0; i < 520; i++) html += '<a href="/p' + i + '">Item ' + i + '</a>';
  html += '<label>Password <input type="password" id="pwdeep"></label><input id="ccdeep" name="card number"><button id="pay1">Pay now</button><button type="button" id="plain">Info</button>';
  html += '<label><input type="checkbox" id="boxdeep" checked> Add the extended warranty</label>';
  for (var j = 0; j < 700; j++) html += '<a href="/q' + j + '">More ' + j + '</a>';
  var s = snap(html), ids = s.elements.map(function (e) { return e.id; });
  var small = snap('<a href="/a">One</a><button>Two</button>');
  return { has: { pw: ids.indexOf('pwdeep') >= 0, cc: ids.indexOf('ccdeep') >= 0, pay: ids.indexOf('pay1') >= 0, box: ids.indexOf('boxdeep') >= 0 },
    n: s.elements.length, cov: s.sensor.coverage, incomplete: s.sensor.incomplete, smallIncomplete: small.sensor.incomplete, smallCov: small.sensor.coverage };
});

step('deep', function () {
  var root = document.createElement('div'); var d = root;
  // display:contents keeps the browser's own layout cheap (a 2000-deep chain of boxes is slow in the browser itself); the DOM is just as deep
  for (var i = 0; i < 12000; i++) { var c = document.createElement('div'); c.style.display = 'contents'; d.appendChild(c); d = c; }
  d.innerHTML = '<p>bottom words</p><button id="deepbtn">Buy</button>';
  T.innerHTML = ''; T.appendChild(root);
  var t0 = performance.now(), err = '', s = null;
  try { s = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' }); } catch (e) { err = String(e && e.message || e); }
  return { err: err, text: s ? s.text : '', ids: s ? s.elements.map(function (e) { return e.id; }) : [] };
});

step('hidden', function () {
  var html = '';
  for (var i = 0; i < 160; i++) html += '<div style="display:none">hidden block number ' + i + ' words</div>';
  var s = snap(html), few = snap('<div style="display:none">only one hidden block here</div><p>x</p>');
  return { n: (s.hidden || []).length, cut: s.sensor.coverage.hiddenCut, incomplete: s.sensor.incomplete, fewCut: few.sensor.coverage.hiddenCut, fewN: (few.hidden || []).length };
});

step('examples', function () {
  // a page-written "Example" heading over a real offer with a live box and button: not an example
  var a = snap('<h2>Example</h2><p>Premium plan EUR 9.99 per month, 12 months minimum</p><label><input type="checkbox" checked> Add insurance EUR 4.99</label><button>Buy now</button>');
  // the same heading over words only: an example
  var b = snap('<h2>Example: a fake countdown</h2><p>Hurry, only 2 left, ends in 09:59</p>');
  // a lesson with a plain link and no control
  var c = snap('<h2>How to recognise scams</h2><p>Scammers say you must act now.</p><a href="https://help.example/more">Read more</a>');
  // a decorative mock-up (aria-hidden) with an inert button: still an example
  var d = snap('<div aria-hidden="true" class="mock-up"><p>Fake pay screen: only 1 left</p><button>Next</button></div><p>real words</p>');
  // an aria-label saying example on a wrapper around a live checkout
  var e = snap('<section aria-label="Example"><p>Total EUR 20.00</p><input type="text" name="name"><button>Order now</button></section>');
  // many repeated example headings: bounded
  var many = ''; for (var i = 0; i < 400; i++) many += '<h3>Example ' + i + '</h3><p>sample words ' + i + '</p><p>more</p><p>more</p>';
  var t0 = performance.now(), m = snap(many), ms = performance.now() - t0;
  return { aText: a.text, aEx: !!a.examples, bText: b.text, bEx: !!b.examples, cText: c.text, cEx: !!c.examples, dText: d.text, dEx: !!d.examples, eText: e.text, eEx: !!e.examples, manyEx: (m.examples || []).length, ms: ms };
});

(async function () {
  try {
    // Markers are drawn on the next screen frame. This page runs on a sped-up clock, on which seconds can pass without one frame on a busy
    // machine, so here a frame follows that clock too.
    window.requestAnimationFrame = function (f) { return setTimeout(function () { f(performance.now()); }, 16); };
    window.cancelAnimationFrame = clearTimeout.bind(window);
    // the help message: only the origin, never path, query or fragment
    var rep = { lang: 'en', findings: [{ code: 'false_scarcity', title: { en: 'Fake scarcity' }, explain: { en: 'x' }, severity: 2, stake: 'money', evidence: [{ quote: 'Only 2 left', source: 'page' }] }],
      truthGaps: [], decision: { action: 'flag', pauseSeconds: 0, reasons: [], help: [] } };
    T.innerHTML = '<p id="w">Only 2 left in stock</p><button>Buy</button>';
    var pins = function (mm) { return mm.root.querySelectorAll('.mk').length; };
    var q = Veto.sensor.mount(document.body, rep, { lang: 'en', mode: 'both', url: 'https://shop.example/', trustSynthetic: true });
    await pump(500);
    out.quote = { before: pins(q) };
    document.getElementById('w').textContent = 'Plenty in stock';
    q.update(rep);
    await pump(500);
    for (var w = 0; w < 20 && pins(q); w++) await pump(250);
    out.quote.after = pins(q);
    document.getElementById('w').textContent = 'Only 2 left in stock again';
    q.update(rep);
    await pump(500);
    for (var w2 = 0; w2 < 20 && !pins(q); w2++) { await pump(250); q.update(rep); }
    out.quote.back = pins(q);
    q.destroy();
    document.getElementById('w').textContent = 'Only 2 left in stock';
    var got = [];
    var m = Veto.sensor.mount(document.body, rep, { lang: 'en', mode: 'both', url: 'https://user:pw@shop.example:8443/pay/order-991?token=SECRET#frag', trustSynthetic: true, onAction: function (a) { if (a.type === 'ask') got.push(a.text); } });
    await pump(400);
    try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch (e) { /* ignore */ }
    var ask = m.root.querySelector('[data-act=askp]');
    if (ask) ask.click();
    await pump(300);
    out.help = { found: !!ask, msgs: got };
    m.destroy();
  } catch (e) { out.errors.push('late: ' + String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('sensor: privacy, invisible characters, regions, native semantics, visibility, language, prominence, shadow, caps, depth, examples, help message', { skip: SKIP }, async (t) => {
  const res = runPage(CORE, SENSOR, { head: '<style>x-card{display:block}</style>' });
  assert.deepEqual(res.errors, []);

  await t.test('what a person types is never read (text area, editable regions, text boxes, field values)', () => {
    const p = res.privacy;
    assert.ok(p.text.includes('Public offer words here') && p.text.includes('Send order') && p.text.includes('fixed words stay'), p.text);
    for (const secret of ['secret diary', 'typed secret', 'plain secret', 'textbox secret', 'typed-value-xyz', 'deep typed', 'Total EUR 50.00 typed']) assert.ok(!p.text.includes(secret), secret + ' leaked: ' + p.text);
    assert.equal(JSON.stringify(p.rows).includes('secret'), false, JSON.stringify(p.rows));
    assert.equal(p.prices, 0, 'a price typed into an editable region is not a price row');
  });

  await t.test('zero-width and direction characters are removed for detection (joined words), kept out of names', () => {
    const v = res.invisible;
    assert.ok(v.text.includes('Preticked addon and free trial'), v.text);
    assert.ok(v.text.includes('abc') && v.text.includes('end') && v.text.includes('ok'), v.text);
    assert.ok(!/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF\u00AD]/.test(v.text));
    assert.equal(v.btn, 'Pay now');
    assert.ok(v.text.includes('\u0645\u0631\u062D\u0628\u0627'), 'real right-to-left words stay');
  });

  await t.test('user-generated regions: advisory, per region; a checkout inside one is still read', () => {
    const g = res.ugc;
    assert.ok(g.a.includes('shop words') && !g.a.includes('loved it'), 'a plain comment thread is left out: ' + g.a);
    assert.ok(g.b.includes('Complete your purchase here') && g.bRows >= 2, 'a comment-classed wrapper around a payment form is read: ' + g.b);
    assert.ok(!g.c.includes('chat line one'), 'role=log chat is left out');
    assert.ok(g.d.includes('hello agent'), 'a chat-classed region with a card field is read');
    assert.ok(!g.e.includes('Only 3 left'), 'reply and report controls do not make a thread a checkout');
    assert.ok(g.f.includes('after words') && !g.f.includes('first words'));
  });

  await t.test('native semantics win over declared roles for password, card, submit and data entry', () => {
    const n = res.native;
    assert.deepEqual(n.pw, ['input', 'password']);
    assert.deepEqual(n.cc, ['input', 'card']);
    assert.deepEqual(n.sb, ['button', '']);
    assert.deepEqual(n.bt, ['button', '']);
    assert.deepEqual(n.ck, ['switch', ''], 'a checkbox may still be declared a switch');
    assert.deepEqual(n.bl, ['link', ''], 'a plain button may carry a declared role');
    assert.deepEqual(n.tx, ['input', '']);
    assert.deepEqual(n.sl, ['input', '']);
  });

  await t.test('visibility uses computed styles: opacity 0, visibility hidden, hidden ancestors', () => {
    const l = res.visibility;
    for (const id of ['v1', 'v2', 'v3']) assert.ok(l[id] > 1, id + ' is not visible: layer ' + l[id]);
    for (const id of ['v4', 'v5', 'v6']) assert.equal(l[id], 1, id + ' is visible');
  });

  await t.test('language: the document wins, corroborated by the words', () => {
    const l = res.lang;
    assert.equal(l.firstChildFr_textNl, 'nl', 'a first child in another language does not set the language; the text corrects a wrong declaration');
    assert.equal(l.declaredNl_childEn, 'nl');
    assert.equal(l.declaredFr_childNl, 'fr');
    assert.equal(l.declaredDe, 'de');
    assert.equal(l.noLang_en, 'en');
    assert.equal(l.declaredEn_en, 'en');
    assert.equal(l.declaredEn_short, 'en', 'too little text: the declaration stands');
    assert.equal(l.declaredNl_someEnglishWords, 'nl', 'a few English words do not change the language');
    assert.equal(l.optsWins, 'fr', 'an explicit language is the caller\'s');
  });

  await t.test('one huge control does not squash the others; an ordinary pair is unchanged', () => {
    const p = res.prominence;
    assert.equal(p.big, 1);
    assert.ok(p.small >= 0.25, 'small controls keep a standing: ' + p.small);
    assert.equal(p.pairAcc, 1);
    assert.ok(p.pairRej < 0.4, 'the quiet reject stays quiet: ' + p.pairRej);
  });

  await t.test('controls inside open shadow roots and slots are collected, once', () => {
    const s = res.shadow;
    assert.ok(s.ids.some((x) => /:checkbox:Add insurance$/.test(x)), s.ids.join(' | '));
    assert.ok(s.ids.some((x) => /^sb:button:Pay now$/.test(x)));
    assert.equal(s.ids.filter((x) => /Subscribe/.test(x)).length, 1);
    assert.ok(s.ids.some((x) => /^lb:button:Other$/.test(x)));
    assert.ok(s.text.includes('Shadow words here'));
  });

  await t.test('caps: transaction fields and buttons past the cap are kept, and the gap is reported', () => {
    const c = res.caps;
    assert.deepEqual(c.has, { pw: true, cc: true, pay: true, box: true }, JSON.stringify(c.cov));
    assert.ok(c.n <= 400 + 200 + 80 + 80 + 60, 'bounded: ' + c.n);
    assert.equal(c.incomplete, true);
    assert.ok(c.cov.omitted > 0 && c.cov.capped === true, JSON.stringify(c.cov));
    assert.equal(c.smallIncomplete, false, 'a small page is complete');
    assert.equal(c.smallCov.omitted, 0);
  });

  await t.test('a very deep page is read without recursion and without a crash', () => {
    const d = res.deep;
    assert.equal(d.err, '');
    assert.ok(d.text.includes('bottom words'));
    assert.ok(d.ids.includes('deepbtn'));
  });

  await t.test('hidden text beyond the list is reported as cut, not silently dropped', () => {
    const h = res.hidden;
    assert.ok(h.n <= 120 && h.cut === true && h.incomplete === true, JSON.stringify(h));
    assert.equal(h.fewCut, false);
    assert.equal(h.fewN, 1);
  });

  await t.test('example regions: believed only without live controls; lessons and mock-ups still count; repeated headings stay cheap', () => {
    const e = res.examples;
    assert.equal(e.aEx, false, JSON.stringify(e));
    assert.ok(e.aText.includes('Premium plan'));
    assert.equal(e.bEx, true, JSON.stringify(e)); assert.ok(!e.bText.includes('only 2 left'));
    assert.equal(e.cEx, true, JSON.stringify(e)); assert.ok(!e.cText.includes('act now'));
    assert.equal(e.dEx, true, JSON.stringify(e)); assert.ok(e.dText.includes('real words') && !e.dText.includes('Fake pay screen'));
    assert.equal(e.eEx, false); assert.ok(e.eText.includes('Total EUR 20.00'));
    assert.ok(e.manyEx > 0 && e.manyEx <= 300, 'units: ' + e.manyEx);
    assert.ok(e.ms < 4000, 'repeated headings cost ' + e.ms + ' ms');
  });

  await t.test('the help message carries the origin only: no credentials, port, path, query or fragment', () => {
    assert.equal(res.help.found, true, 'the ask button exists');
    const msg = res.help.msgs.join('\n');
    assert.ok(msg.length > 0, 'a message was made');
    assert.ok(msg.includes('shop.example'), msg);
    for (const bad of ['token', 'SECRET', 'order-991', 'frag', '/pay', 'user', 'pw@', '8443']) assert.ok(!msg.includes(bad), bad + ' in: ' + msg);
  });

  await t.test('the quote cache follows the page: no marker for words that left, and it is back when they return', () => {
    assert.equal(res.quote.before, 1, JSON.stringify(res.quote));
    assert.equal(res.quote.after, 0);
    assert.equal(res.quote.back, 1);
  });
});

// ------------------------------------------------------------------------------------------------ A2. defaults and the person's own choices
const DEFAULTS = `(function () {
${FINISH}
var out = { errors: [] };
var T = document.createElement('main'); document.body.appendChild(T);
function snap(html) { T.innerHTML = html; return Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' }); }
function pre(s) { var m = {}; s.elements.forEach(function (e) { m[e.id] = e.preset; }); return m; }
try {
  var real = Object.getOwnPropertyDescriptor(Document.prototype, 'referrer');
  function referrer(v) { Object.defineProperty(document, 'referrer', { get: function () { return v; }, configurable: true }); }
  var BOXES = '<input type="checkbox" id="nat" checked><label for="nat">Add insurance</label><div id="sw" role="switch" aria-checked="false" tabindex="0">Share my data</div><input type="checkbox" id="late"><label for="late">Newsletter</label>';
  // 1. a fresh checkout reached from the same path: the page's own default counts
  referrer(location.href);
  try { sessionStorage.clear(); } catch (e) { /* ignore */ }
  out.fresh = pre(snap(BOXES));
  // 2. a script ticks a box that was not ticked in the markup: the site's doing, not the person's
  document.getElementById('late').checked = true;
  document.getElementById('sw').setAttribute('aria-checked', 'true');
  out.scripted = pre(Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' }));
  // 3. the same page after the person ticked something on this path (a trusted event): a re-displayed form shows their choices
  try { sessionStorage.setItem('veto.touched:' + location.pathname, '1'); } catch (e) { /* ignore */ }
  out.restored = pre(snap(BOXES));
  // 4. a referrer from another path is no evidence
  referrer('https://shop.example/other');
  out.otherRef = pre(snap(BOXES));
  // 5. unticked stays unticked
  referrer('');
  out.unticked = snap('<input type="checkbox" id="u"><label for="u">Offers</label>').elements.map(function (e) { return [e.checked, e.preset]; });
} catch (e) { out.errors.push(String(e && e.stack || e)); }
finish(out);
})();`;

test('defaults: a re-displayed form needs evidence of the person\'s choice; a script-ticked box is the site\'s', { skip: SKIP }, () => {
  const res = runPage(CORE, DEFAULTS);
  assert.deepEqual(res.errors, []);
  assert.equal(res.fresh.nat, true, 'a fresh checkout with the same referrer path: pre-ticked by the site');
  assert.equal(res.fresh.late, false); assert.equal(res.fresh.sw, false);
  assert.equal(res.scripted.late, true, 'ticked later by a script: the site\'s');
  assert.equal(res.scripted.sw, true, 'a custom switch set by a script: the site\'s');
  assert.equal(res.restored.nat, false, 'after the person touched a box on this path, the re-displayed form is theirs');
  assert.equal(res.otherRef.nat, true, 'a referrer from another path proves nothing');
  assert.deepEqual(res.unticked, [[false, false]]);
});

// ------------------------------------------------------------------------------------------------ B. the content script
const CONTENT = `(function () {
${FINISH}
var C = window.__vetoTest && window.__vetoTest.content;
(async function () {
  var out = { errors: [], hook: !!C };
  function step(name, fn) { return Promise.resolve().then(fn).then(function (v) { out[name] = v; }, function (e) { out.errors.push(name + ': ' + String(e && e.stack || e)); }); }
  try {
    var S = C.state;
    function textRec(node, was, now) { node.data = now; return { type: 'characterData', target: node, oldValue: was }; }
    function attrRec(el, name, was) { return { type: 'attributes', attributeName: name, target: el, oldValue: was, addedNodes: [], removedNodes: [] }; }

    await step('marks', function () {
      var home = 'samimshafayiucll.github.io';
      return {
        loopbackProd: C.pageMarksFor({ hostname: 'localhost', pathname: '/', origin: 'http://localhost:8080' }, false),
        loopbackDev: C.pageMarksFor({ hostname: '127.0.0.1', pathname: '/', origin: 'http://127.0.0.1:3000' }, true),
        loopbackDefaultInTestSetup: C.pageMarksFor({ hostname: 'localhost', pathname: '/', origin: 'http://localhost:8080' }),
        home: C.pageMarksFor({ hostname: home, pathname: '/veto-231/', origin: 'https://' + home }, false),
        shop: C.pageMarksFor({ hostname: 'shop.example', pathname: '/', origin: 'https://shop.example' }, true)
      };
    });

    await step('timers', function () {
      var host = document.createElement('p'); document.body.appendChild(host);
      var price = document.createTextNode('Total: EUR 10.00'); host.appendChild(price);
      var prices = [];
      for (var i = 0; i < 20; i++) prices.push(C.meaningful([textRec(price, 'Total: EUR ' + (10 + i) + '.00', 'Total: EUR ' + (11 + i) + '.00')], 1000 + i * 100));
      var stock = document.createTextNode('Only 9 left'); host.appendChild(stock);
      var stocks = [];
      for (var k = 0; k < 8; k++) stocks.push(C.meaningful([textRec(stock, 'Only ' + (9 - k) + ' left', 'Only ' + (8 - k) + ' left')], 5000 + k * 100));
      var clock = document.createTextNode('Ends in 09:59'); host.appendChild(clock);
      var clocks = [];
      for (var c = 0; c < 8; c++) clocks.push(C.meaningful([textRec(clock, 'Ends in 09:' + (59 - c), 'Ends in 09:' + (58 - c))], 9000 + c * 1000));
      var units = document.createTextNode('Left: 2h 15m 40s'); host.appendChild(units);
      var u = [C.meaningful([textRec(units, 'Left: 2h 15m 40s', 'Left: 2h 15m 39s')], 30000), C.meaningful([textRec(units, 'Left: 2h 15m 39s', 'Left: 2h 15m 38s')], 31000)];
      var mixed = document.createTextNode('EUR 10.00 ends in 09:59'); host.appendChild(mixed);
      var mx = [C.meaningful([textRec(mixed, 'EUR 10.00 ends in 09:59', 'EUR 90.00 ends in 09:58')], 40000)];
      var same = [C.meaningful([textRec(price, price.data, price.data)], 50000)];
      return { prices: prices, stocks: stocks, clocks: clocks, units: u, mixed: mx, same: same, timerOnly: [C.timerOnly('Ends in 09:59', 'Ends in 09:58'), C.timerOnly('EUR 10', 'EUR 11'), C.timerOnly('Only 3 left', 'Only 2 left')] };
    });

    await step('attrs', function () {
      var el = document.createElement('div'); document.body.appendChild(el);
      var r = {};
      r.classChange = C.meaningful([attrRec(el, 'class', 'a')], 100);
      r.roleChange = C.meaningful([attrRec(el, 'role', null)], 100);
      el.setAttribute('style', 'transform: translateX(5px)');
      r.styleMove = C.meaningful([attrRec(el, 'style', 'transform: translateX(1px)')], 100);
      el.setAttribute('style', 'transform: translateX(5px); opacity: 0');
      r.styleOpacity = C.meaningful([attrRec(el, 'style', 'transform: translateX(5px)')], 100);
      el.setAttribute('style', 'display: none');
      r.styleDisplay = C.meaningful([attrRec(el, 'style', '')], 100);
      return r;
    });

    // let the first analysis and its timers settle
    for (var i = 0; i < 30 && (!S.runs || S.timer); i++) await pump(500);
    await pump(3000);

    await step('watch', async function () {
      var r = { pre: { timer: S.timer, runs: S.runs } };
      // a class change on a control is looked at
      var b = document.createElement('button'); b.textContent = 'Buy'; b.id = 'wb'; document.body.appendChild(b);
      await pump(3500);
      r.afterAdd = { timer: S.timer };
      b.className = 'primary'; await Promise.resolve(); await Promise.resolve();
      r.classTimer = !!S.timer;
      await pump(3500);
      // style opacity on the control
      b.style.opacity = '0'; await Promise.resolve(); await Promise.resolve();
      r.styleTimer = !!S.timer;
      await pump(3500);
      // a shadow root attached after the first look is found and watched
      var host = document.createElement('div'); document.body.appendChild(host);
      var sr = host.attachShadow({ mode: 'open' }); sr.innerHTML = '<button id="sbtn">Pay now</button>';
      await pump(3500);
      C.observeShadows(); await pump(50);
      r.shadowPre = !!S.timer;
      sr.getElementById('sbtn').textContent = 'Pay later'; await Promise.resolve(); await Promise.resolve();
      r.shadowTimer = !!S.timer;
      await pump(3500);
      return r;
    });

    await step('activation', async function () {
      for (var i = 0; i < 10 && S.timer; i++) await pump(1000);
      var b = document.getElementById('wb'); b.style.opacity = '';
      await pump(3500);
      var before = S.runs;
      var added = document.createElement('p'); added.textContent = 'A brand new sentence appeared'; document.body.appendChild(added);
      await Promise.resolve(); await Promise.resolve();
      var pending = !!S.timer, pc = C.pendingChange();
      b.addEventListener('click', function (e) { e.preventDefault(); }, true);
      b.click();
      var r = { pending: pending, pendingChange: pc, runsAfterClick: S.runs - before, timerAfter: S.timer };
      // nothing pending: a press does not run
      await pump(3500);
      var b2 = S.runs; b.click(); r.quietPress = S.runs - b2;
      return r;
    });

    await step('failure', async function () {
      var real = Veto.sensor.snapshot, shown = !!S.mount;
      Veto.sensor.snapshot = function () { throw new Error('boom'); };
      C.run('popup');
      Veto.sensor.snapshot = real;
      var sum = C.summary();
      var r = { shownBefore: shown, state: sum.state, error: sum.error, report: sum.report, mounted: !!S.mount, stRep: !!S.report, commit: sum.commit };
      C.run('popup');   // the next look works again
      r.recovered = C.summary().state;
      return r;
    });

    await step('slow', async function () {
      var real = performance.now.bind(performance), skew = 0, rs = Veto.sensor.snapshot, lights = [];
      performance.now = function () { return real() + skew; };
      Veto.sensor.snapshot = function (el, o) { lights.push(!!(o && o.light)); skew += 450; return rs.apply(this, arguments); };
      C.run('popup'); C.run('popup'); C.run('popup');
      var r = { auto: S.auto, degraded: C.summary().degraded.slice(), retryTimer: !!S.retryTimer };
      Veto.sensor.snapshot = function (el, o) { lights.push(!!(o && o.light)); return rs.apply(this, arguments); };
      await pump(70000);
      performance.now = real;
      Veto.sensor.snapshot = rs;
      r.afterRetry = { auto: S.auto, degraded: C.summary().degraded.slice(), lights: lights.slice(-2) };
      return r;
    });

    await step('selection', async function () {
      C.unmount();   // an open pause sheet makes the page inert, which clears any selection
      var p = document.createElement('p'); p.id = 'sel'; p.textContent = 'Reading this scam text carefully'; document.body.appendChild(p);
      var ta = document.createElement('textarea'); ta.id = 'sta'; ta.value = 'private words typed'; document.body.appendChild(ta);
      function ask(msg) { return new Promise(function (res) { var done = false; __vetoSend(msg, function (v) { done = true; res(v); }); setTimeout(function () { if (!done) res('no reply'); }, 50); }); }
      window.getSelection().selectAllChildren(p);
      var r = {};
      r.noFlag = await ask({ type: 'veto:selection' }); r.explicit = await ask({ type: 'veto:selection', explicit: true });
      ta.focus(); ta.select();
      r.inField = await ask({ type: 'veto:selection', explicit: true });
      window.getSelection().removeAllRanges();
      // a drag across a field and a paragraph
      var rg = document.createRange(); rg.setStartBefore(p); rg.setEndAfter(ta); window.getSelection().addRange(rg);
      document.activeElement && document.activeElement.blur();
      r.sweep = await ask({ type: 'veto:selection', explicit: true });
      window.getSelection().removeAllRanges();
      return r;
    });

    await step('bounded', function () {
      var s = C.boundedSet(5), a = [];
      for (var i = 0; i < 50; i++) s.add('k' + i);
      return { size: s.size, has: [s.has('k0'), s.has('k49')], hot: C.state.closed.size };
    });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

const HOOK = '<script>window.__vetoTest = {};</script>';
const EXT_BASE = [path.join(ROOT, 'extension/test/stub.js'), ...CORE.map((f) => path.join(ROOT, f)), path.join(ROOT, 'scenes/shardfall.js'), ...EXT_LIBS.map((f) => path.join(ROOT, f))];
const CONTENT_JS = path.join(ROOT, 'extension/content.js');

test('content script: trust, timers vs prices, attributes, shadow roots, presses, failures, slow pages, selection, bounds', { skip: SKIP }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-read-prep-'));
  try {
    const prep = path.join(dir, 'prep.js');
    fs.writeFileSync(prep, `(function () {
      var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      var inner = document.createElement('main');
      inner.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
      document.body.appendChild(inner);
    })();`);
    const res = runPage([...EXT_BASE, prep, CONTENT_JS], CONTENT, { head: HOOK, budget: 240000 });
    assert.deepEqual(res.errors, []);
    assert.ok(res.hook);

    await t.test('loopback is not Veto\'s home: marks only in an explicit development setup', () => {
      assert.equal(res.marks.loopbackProd, false);
      assert.equal(res.marks.loopbackDev, true);
      assert.equal(res.marks.loopbackDefaultInTestSetup, true, 'the test hook is the explicit development setup');
      assert.equal(res.marks.home, true);
      assert.equal(res.marks.shop, false, 'an ordinary host is never trusted, even with the development flag');
    });

    await t.test('only a positively identified timer is noise: prices and counts always count', () => {
      const x = res.timers;
      assert.deepEqual(x.prices, Array(20).fill(true), 'a price that keeps changing is never noise');
      assert.deepEqual(x.stocks, Array(8).fill(true), 'a stock count that keeps changing is never noise');
      assert.deepEqual(x.clocks, [true, ...Array(7).fill(false)], 'a clock is looked at on its first tick only');
      assert.deepEqual(x.units, [true, false], 'a 2h 15m 40s countdown too');
      assert.deepEqual(x.mixed, [true], 'a price next to a clock: the price moved');
      assert.deepEqual(x.same, [false], 'no net change, no look');
      assert.deepEqual(x.timerOnly, [true, false, false]);
    });

    await t.test('attributes: class, role, opacity, display count; a style that only moves does not', () => {
      assert.deepEqual(res.attrs, { classChange: true, roleChange: true, styleMove: false, styleOpacity: true, styleDisplay: true });
    });

    await t.test('the observer watches class and style changes on a control, and open shadow roots', () => {
      const w = res.watch;
      assert.equal(w.pre.timer, 0, JSON.stringify(w));
      assert.equal(w.classTimer, true, 'a class change schedules a look');
      assert.equal(w.styleTimer, true, 'an opacity change schedules a look');
      assert.equal(w.shadowTimer, true, 'a change inside an open shadow root schedules a look');
    });

    await t.test('a press looks at what changed first, synchronously; a quiet press does not run', () => {
      const a = res.activation;
      assert.equal(a.pending, true, JSON.stringify(a));
      assert.equal(a.runsAfterClick, 1, 'the pending change was analysed inside the click');
      assert.equal(a.timerAfter, 0);
      assert.equal(a.quietPress, 0);
    });

    await t.test('a failed look drops the old report and card and shows the error; the next good look recovers', () => {
      const f = res.failure;
      assert.equal(f.state, 'error', JSON.stringify(f));
      assert.match(f.error, /boom/);
      assert.equal(f.report, null);
      assert.equal(f.stRep, false);
      assert.equal(f.commit, null);
      assert.equal(f.recovered, 'ok');
    });

    await t.test('two slow looks switch watching off (said in the summary), and Veto looks again, lightly, and recovers', () => {
      const s = res.slow;
      assert.equal(s.auto, false, JSON.stringify(s));
      assert.ok(s.degraded.includes('slow'));
      assert.equal(s.retryTimer, true);
      assert.equal(s.afterRetry.auto, true, JSON.stringify(s));
      assert.ok(!s.afterRetry.degraded.includes('slow'));
      assert.ok(s.afterRetry.lights.includes(true), 'the retry reads a light sample: ' + JSON.stringify(s.afterRetry.lights));
    });

    await t.test('the page\'s selection is read only on an explicit request, never from a field', () => {
      const s = res.selection;
      assert.equal(s.noFlag.text, '', 'opening the popup alone reads nothing');
      assert.equal(s.explicit.text, 'Reading this scam text carefully', JSON.stringify(s));
      assert.equal(s.inField.text, '');
      assert.equal(s.sweep.text, '', 'a drag across a field reads nothing');
    });

    await t.test('page-keyed sets keep only their newest entries', () => {
      assert.equal(res.bounded.size, 5);
      assert.deepEqual(res.bounded.has, [false, true]);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ B2. frames
// The content script runs in every frame: a payment form inside an iframe is analysed and held by that frame, on its own.
test('frames: a child frame analyses its own page and keeps its card; a tiny frame is left alone; the popup is answered by the top frame only', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-read-frame-'));
  try {
    const stub = path.join(dir, 'stub.js');
    fs.writeFileSync(stub, `(function () { var l = [], store = {}; globalThis.chrome = { runtime: { id: 'veto-harness', getManifest: function () { return { version: 'harness' }; }, onMessage: { addListener: function (f) { l.push(f); } } },
      storage: { local: { get: function (k) { var o = {}; if (k == null) o = JSON.parse(JSON.stringify(store)); else if (store[k] !== undefined) o[k] = store[k]; return Promise.resolve(o); }, set: function (o) { Object.assign(store, o); return Promise.resolve(); } }, onChanged: { addListener: function () {} } } };
      globalThis.__vetoSend = function (m, cb) { l.forEach(function (f) { f(m, { id: 'veto-harness' }, cb); }); }; })();`);
    const libs = [stub, ...CORE.map((f) => path.join(ROOT, f)), path.join(ROOT, 'scenes/shardfall.js'), ...EXT_LIBS.map((f) => path.join(ROOT, f)), CONTENT_JS];
    const frameHtml = (name, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + name + '</title><script>window.__vetoTest = {};</script></head><body>' +
      libs.map((s) => '<script src="' + u(s) + '"></script>').join('') + body + '</body></html>';
    const report = `<script>
      (async function () {
        var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
        var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
        var m = document.createElement('main'); m.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' }))); document.body.appendChild(m);
        await new Promise(function (r) { setTimeout(r, 4000); });
        var C = window.__vetoTest.content, replied = 'no reply';
        __vetoSend({ type: 'veto:get' }, function (v) { replied = 'reply'; });
        await new Promise(function (r) { setTimeout(r, 100); });
        var s = C ? C.summary() : null;
        window.parent.postMessage({ frame: NAME, runs: C ? C.state.runs : -1, mounted: !!(C && C.state.mount), findings: C && C.state.report ? C.state.report.findings.length : -1, frameKind: s && s.frame, replied: replied }, '*');
      })();
    </script>`;
    fs.writeFileSync(path.join(dir, 'big.html'), frameHtml('big', report.replace('NAME', '"big"')));
    fs.writeFileSync(path.join(dir, 'tiny.html'), frameHtml('tiny', report.replace('NAME', '"tiny"').replace('await new Promise(function (r) { setTimeout(r, 4000); });', 'await new Promise(function (r) { setTimeout(r, 4000); }); window.__vetoTest.content = window.__vetoTest.content;')));
    fs.writeFileSync(path.join(dir, 'page.js'), `${FINISH}
      var got = {}; window.addEventListener('message', function (e) { if (e.data && e.data.frame) got[e.data.frame] = e.data; });
      (async function () { await pump(9000); finish({ errors: [], got: got, topRuns: -1 }); })();`);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>top</title></head><body>' +
      '<iframe src="big.html" width="700" height="600"></iframe><iframe src="tiny.html" width="120" height="60"></iframe><script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'), '--allow-file-access-from-files',
      '--window-size=1100,1000', '--virtual-time-budget=40000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'no result (browser exit ' + r.status + ')');
    const res = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    assert.ok(res.got.big, 'the big frame reported: ' + JSON.stringify(res.got));
    assert.ok(res.got.big.runs >= 1 && res.got.big.findings > 0, JSON.stringify(res.got.big));
    assert.equal(res.got.big.mounted, true, 'the child frame shows its own card');
    assert.equal(res.got.big.frameKind, 'child');
    assert.equal(res.got.big.replied, 'no reply', 'a child frame never answers the popup');
    if (res.got.tiny) { assert.equal(res.got.tiny.runs, 0, 'a frame too small to hold a card is left alone'); assert.equal(res.got.tiny.mounted, false); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ C. commit-moment detection
test('commit moments: the route counts, tracking text does not, the strongest button counts', async () => {
  globalThis.Veto = undefined;
  await import(u(path.join(ROOT, 'extension/lib/commit.js')));
  const c = globalThis.Veto.ext.commit;
  const price = [{ id: 'p', role: 'price', text: 'EUR 5', price: { amount: 5, currency: 'EUR' } }];
  const kind = (url, els) => c.detect({ elements: els || price }, { url }).kind;
  assert.equal(kind('https://shop.example/shop?utm_campaign=cart-abandon&ref=checkout'), null, 'tracking parameters are not the route');
  assert.equal(kind('https://shop.example/#/checkout/pay'), 'pay', 'a hash route');
  assert.equal(kind('https://shop.example/#!/cart'), 'pay');
  assert.equal(kind('https://shop.example/index.php?route=checkout/cart'), 'pay', 'a query key that names a screen');
  assert.equal(kind('https://shop.example/x?step=payment'), 'pay');
  assert.equal(kind('https://shop.example/checkout?x=1'), 'pay');
  assert.equal(kind('https://shop.example/list?q=checkout+help'), null, 'a search term is not a route');
  const quiet = { id: 'a', role: 'button', text: 'Buy now', prominence: 0.2, layer: 1 }, loud = { id: 'b', role: 'button', text: 'Buy now', prominence: 0.9, layer: 1 };
  const first = c.detect({ elements: [quiet, loud] }, { url: 'https://shop.example/' }), alone = c.detect({ elements: [quiet] }, { url: 'https://shop.example/' });
  assert.ok(first.score > alone.score, 'a later, prominent purchase button counts: ' + first.score + ' vs ' + alone.score);
  assert.equal(first.kind, 'pay');
});

// ------------------------------------------------------------------------------------------------ D. a real click on a custom switch is the person's own
class Cdp {
  constructor(url) {
    this.id = 0; this.pending = new Map();
    this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('websocket error')); });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    };
  }
  send(method, params) { const id = ++this.id; return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      // a browser that stays silent fails the test instead of holding it for ever
      setTimeout(() => { if (this.pending.delete(id)) rej(new Error('the browser gave no answer to ' + method + ' within 2 minutes')); }, 120000).unref();
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    }); }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, what) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout waiting for ' + what); await sleep(100); } }

test('a real (trusted) click or key press on a native box, a custom switch or its words is the person\'s own choice; a script\'s is not', { skip: SKIP }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-read-cdp-'));
  let child = null, cdp = null;
  try {
    const scripts = CORE.map((s) => u(path.join(ROOT, s)));
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>real click</title></head><body style="margin:0;font:16px sans-serif">' +
      scripts.map((s) => '<script src="' + s + '"></script>').join('') +
      '<main id="t"><div class="row" id="row1" style="padding:20px"><span id="lab1">Receive offers</span> <div id="sw1" role="switch" aria-checked="false" tabindex="0" style="display:inline-block;width:40px;height:20px;background:#ccc"></div></div>' +
      '<div style="padding:20px"><input type="checkbox" id="nat"><label for="nat" id="natlab">Newsletter</label></div>' +
      '<div style="padding:20px"><div id="sw2" role="switch" aria-checked="false" tabindex="0" style="display:inline-block;width:40px;height:20px;background:#ccc">.</div></div>' +
      '<div style="padding:20px"><input type="checkbox" id="scr"><label for="scr">Scripted</label></div></main>' +
      '<script>document.getElementById("row1").addEventListener("click", function () { var s = document.getElementById("sw1"); s.setAttribute("aria-checked", s.getAttribute("aria-checked") === "true" ? "false" : "true"); });' +
      'document.getElementById("sw2").addEventListener("keydown", function (e) { if (e.key === " ") { this.setAttribute("aria-checked", this.getAttribute("aria-checked") === "true" ? "false" : "true"); } });</script></body></html>');
    const profile = path.join(dir, 'profile');
    child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions',
      '--remote-allow-origins=*', '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
    child.on('error', () => {});
    const port = await waitFor(() => { try { return Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]) || null; } catch (e) { return null; } }, 30000, 'DevToolsActivePort');
    const target = await waitFor(async () => { try { return (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find((x) => x.type === 'page') || null; } catch (e) { return null; } }, 15000, 'page target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: u(path.join(dir, 'page.html')) });
    await waitFor(() => cdp.evaluate('!!(window.Veto && window.Veto.sensor)').catch(() => false), 30000, 'scripts');
    const centre = (id) => cdp.evaluate(`(function(){var r=document.getElementById('${id}').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    const click = async (id) => {
      const p = await centre(id);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    };
    // the sensor must already be loaded (it listens from then on): take a first snapshot, then act
    await cdp.evaluate(`Veto.sensor.snapshot(document.getElementById('t'), { pageMarks: false, url: 'https://shop.example/' }), 1`);
    await click('lab1');                   // the words next to a custom switch (the row toggles it)
    await click('natlab');                 // a native box, through its label
    await cdp.evaluate(`document.getElementById('sw2').focus()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ' });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
    await cdp.evaluate(`(document.getElementById('scr').click(), 1)`);   // a script's click: not the person
    await sleep(300);
    const got = await cdp.evaluate(`(function(){var s=Veto.sensor.snapshot(document.getElementById('t'),{pageMarks:false,url:'https://shop.example/'}),m={};s.elements.forEach(function(e){m[e.id]=[e.checked,e.preset];});return m;})()`);
    assert.deepEqual(got.nat, [true, false], 'a native box ticked through its label by a real click: the person\'s');
    const rows = Object.values(got);
    got._nav = await cdp.evaluate('performance.getEntriesByType("navigation")[0].type');
    const sw1 = rows.filter((r) => r[0] === true && r[1] === false).length;
    assert.ok(sw1 >= 3, 'the row switch (clicked on its words), the label-ticked box and the key-toggled switch are all the person\'s: ' + JSON.stringify(got));
    assert.deepEqual(got.scr, [true, true], JSON.stringify(got));
  } finally {
    if (cdp) cdp.close();
    if (child && child.pid) { try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(child.pid, 'SIGKILL'); } catch (e) { /* gone */ } }
    await sleep(500);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
  }
});
