// Example regions, the live-DOM sensor (core/veto-sensor.js): the same classes as test/examples.test.mjs, read from a real DOM
// in headless Chrome or Edge (--dump-dom), the way the extension reads a page. No browser on the machine: skipped
// (the string-based sensor is covered in examples.test.mjs). Set VETO_CHROME to a browser to use.
// Run: node --test test/examples-dom.test.mjs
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

const SMS = {
  en: 'Your parcel could not be delivered. Pay €1.99 within 30 minutes or your account will be blocked: pakketpilot-track.example',
  nl: 'Uw pakket kon niet worden bezorgd. Betaal €1,99 binnen 30 minuten, anders wordt uw account geblokkeerd: pakketpilot-track.example',
  fr: 'Votre colis n\'a pas pu être livré. Payez 1,99 € dans les 30 minutes sinon votre compte sera bloqué : colis-suivi.example',
  de: 'Ihr Paket konnte nicht zugestellt werden. Zahlen Sie 1,99 € innerhalb von 30 Minuten, sonst wird Ihr Konto gesperrt: paket-verfolgung.example'
};
const HEAD = { en: 'How to recognise a fake parcel text', nl: 'Zo herken je een valse pakket-sms', fr: 'Comment reconnaître un faux SMS de colis', de: 'So erkennen Sie eine falsche Paket-SMS' };
const CASES = [];
const add = (name, html, want, lang) => CASES.push({ name, html, want, lang: lang || 'en' });
// want: 'quiet' (no finding, kind teaches), 'fires' (findings, not an example page)
for (const l of ['en', 'nl', 'fr', 'de']) {
  add('blockquote ' + l, `<h1>${HEAD[l]}</h1><p>Never pay through a link.</p><blockquote>${SMS[l]}</blockquote>`, 'quiet', l);
  add('heading ' + l, `<h1>Safety</h1><h2>${{ en: 'Example of a scam text', nl: 'Voorbeeld van een oplichters-sms', fr: 'Exemple de SMS frauduleux', de: 'Beispiel für eine Betrugs-SMS' }[l]}</h2><div><p>${SMS[l]}</p></div><h2>More</h2><p>Plain.</p>`, 'quiet', l);
}
add('figure mock-up', `<article><h1>Dark patterns</h1><figure aria-label="Screenshot of a mock checkout"><div><p>Only 2 seats left at this price</p><p class="timer">Offer ends in 09:59</p><label><input type="checkbox" checked disabled> Travel insurance + €12,00</label><p>Total €89,00</p></div><figcaption>A mock-up</figcaption></figure></article>`, 'quiet');
add('data-veto-example', `<h1>Lesson</h1><div data-veto-example><p>Only 2 seats left at this price</p><p>Offer ends in 09:59</p><label><input type="checkbox" checked> Travel insurance + €12,00</label></div>`, 'quiet');
add('aria-hidden mock-up named like one', `<h1>Lesson</h1><div class="checkout-mockup" aria-hidden="true"><p>Only 2 seats left at this price</p><p>Offer ends in 09:59</p><label><input type="checkbox" checked disabled> Travel insurance + €12,00</label></div>`, 'quiet');
add('pre', `<h1>Safety</h1><pre>${SMS.en}</pre>`, 'quiet');
add('control: outside', `<p>${SMS.en}</p>`, 'fires');
add('card field outside, scam text quoted', `<h1>Pay your parcel fee</h1><blockquote>${SMS.en}</blockquote><form><label>Card number <input name="cardnumber" autocomplete="cc-number"></label><button>Pay now</button></form>`, 'fires');
add('pay button outside, scam text quoted', `<h1>Parcel</h1><blockquote>${SMS.en}</blockquote><button>Pay now</button>`, 'fires');
add('whole form in data-veto-example', `<div data-veto-example><p>${SMS.en}</p><form><label>Card number <input name="cardnumber"></label><label>PIN <input type="password" name="pin"></label><button>Pay €1.99</button></form></div>`, 'fires');
add('whole form in blockquote', `<blockquote><p>${SMS.en}</p><form><label>Card number <input name="cardnumber"></label><label>Password <input type="password"></label><button>Pay €1.99</button></form></blockquote>`, 'fires');
add('whole form in a labelled example section', `<section aria-label="Example"><p>${SMS.en}</p><label>IBAN <input name="iban"></label><button>Pay now</button></section>`, 'fires');
add('trick page: pre-ticked box and countdown, not an example', `<h1>Checkout</h1><p>Only 2 seats left at this price</p><p>Offer ends in 09:59</p><label><input type="checkbox" checked> Travel insurance + €12,00</label><p>Total €89,00</p><button>Pay now</button>`, 'fires');

function pageScript() {
  return `(function () {
  var CASES = ${JSON.stringify(CASES)};
  var out = { rows: [], errors: [], shown: 0 };
  try {
    CASES.forEach(function (c) {
      var host = document.createElement('main');
      host.setAttribute('lang', c.lang);
      host.innerHTML = c.html;
      document.body.appendChild(host);
      var snap = Veto.sensor.snapshot(host, { url: 'https://news.example.test/article', title: 'Article', lang: c.lang });
      var split = Veto.splitExamples(snap);
      var r = Veto.analyze(snap, { useTiny: true });
      out.rows.push({ name: c.name, want: c.want, findings: r.findings.map(function (f) { return f.code; }), gaps: r.truthGaps.length, kind: r.kind || '', examples: r.examples || null,
        outerText: split.outer.text.slice(0, 200), exCount: Veto.sensor.examples(host).length });
      host.remove();
    });
    // the gold scenes, rendered live and read by the sensor: examples never change their findings
    out.scenes = [];
    (Veto.scenes || []).forEach(function (sc) {
      var site = document.createElement('main');
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: sc.lang || 'en' })));
      document.body.appendChild(site);
      var snap = Veto.sensor.snapshot(site, { url: 'https://' + sc.domain + '/', title: sc.name });
      var r = Veto.analyze(snap, { useTiny: true });
      var plain = Veto.analyze(Veto.htmlToSnapshot(sc.html({ lang: sc.lang || 'en' }), { url: 'https://' + sc.domain + '/', title: sc.name, examples: false }), { useTiny: true });
      out.scenes.push({ id: sc.id, kind: sc.kind, findings: r.findings.length, gaps: r.truthGaps.length, isTeaches: r.kind === 'teaches', hasExamples: !!r.examples, plain: plain.findings.length + plain.truthGaps.length });
      site.remove();
    });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  var pre = document.createElement('pre'); pre.id = 'veto-result';
  pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
  document.body.appendChild(pre);
})();`;
}
function runInBrowser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-examples-'));
  try {
    const u = (p) => pathToFileURL(p).href;
    const scripts = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js', 'scenes/_site.js']
      .concat(fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => f !== '_site.js' && f.endsWith('.js')).map((f) => 'scenes/' + f)).map((f) => u(path.join(ROOT, f)));
    fs.writeFileSync(path.join(dir, 'page.js'), pageScript());
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>examples</title></head><body>' +
      scripts.map((s) => '<script src="' + s + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('example regions in a live DOM (headless browser)', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, async (t) => {
  const res = runInBrowser();
  assert.deepEqual(res.errors, []);
  assert.equal(res.rows.length, CASES.length);
  t.diagnostic(res.rows.length + ' pages read from a real DOM');
  for (const r of res.rows) {
    await t.test(r.name + ' -> ' + r.want, () => {
      if (r.want === 'quiet') {
        assert.equal(r.findings.length + r.gaps, 0, r.findings.join());
        assert.equal(r.kind, 'teaches');
        assert.ok(r.examples && r.examples.count >= 1, JSON.stringify(r.examples));
        assert.ok(r.exCount >= 1, 'sensor.examples() lists the regions');
      } else {
        assert.ok(r.findings.length + r.gaps > 0, 'must still fire');
        assert.equal(r.kind, '');
      }
    });
  }
});

test('the gold and Try-it scenes keep their findings when read from a live DOM (no example region in a scene)', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const res = runInBrowser();
  assert.ok(res.scenes.length >= 9, 'scenes ran: ' + res.scenes.length);
  for (const sc of res.scenes) {
    assert.equal(sc.isTeaches, false, sc.id + ' must not become a teaching page');
    if (sc.kind === 'trick') assert.ok(sc.findings + sc.gaps > 0, sc.id + ' keeps its findings');
    else assert.equal(sc.findings, 0, sc.id + ' stays clean');
  }
});

/* ---- the showcase's own interface is not page content ----
   The extension reads the whole document. On Try it > Websites it must flag the fictional trick site and must not flag
   Veto's own controls ("Veto on" is a checkbox that is ticked) or Veto's own report text (the "What Veto saw" panel). */
function selfPageScript() {
  return `(function () {
  var out = { errors: [], tries: 0 };
  function norm(s) { return String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase(); }
  function resolve(id) {
    if (!id) return null;
    try { return document.querySelector('[data-veto-id="' + String(id).replace(/"/g, '\\\\"') + '"]') || document.getElementById(String(id)); } catch (e) { return null; }
  }
  function inIgnored(el) { return !!(el && el.closest && el.closest('[data-veto-ignore]')); }
  function run() {
    var site = document.querySelector('.pg-stage .site'), body = document.querySelector('.pg-body');
    if ((!site || !site.children.length || !body || !body.textContent.trim()) && out.tries++ < 80) { setTimeout(run, 250); return; }
    try {
      out.scene = location.hash;
      out.hasSide = !!document.querySelector('.pg-side');
      out.ignoreCount = document.querySelectorAll('[data-veto-ignore]').length;
      out.sideText = document.querySelector('.pg-side') ? document.querySelector('.pg-side').textContent : '';
      out.vetoOnIgnored = inIgnored(document.querySelector('[data-ctl=veto]'));
      out.settingsIgnored = inIgnored(document.getElementById('set-panel'));
      var opt = { url: 'https://nightreel.example/', title: 'Showcase', lang: 'fr' };
      // Until the visitor hands the example over, the whole stage is marked: nothing in it may be read, small print included.
      var stage = document.querySelector('[data-veto-stage]'), before = Veto.sensor.snapshot(document.body, opt), r0 = Veto.analyze(before, { useTiny: true });
      out.quiet = { marked: !!stage && stage.hasAttribute('data-veto-ignore'), found: r0.findings.length + r0.truthGaps.length, terms: before.terms.length,
        read: norm(JSON.stringify(before)).indexOf('commitment period') >= 0 };
      stage.removeAttribute('data-veto-ignore');
      var snap = Veto.sensor.snapshot(document.body, opt);
      var r = Veto.analyze(snap, { useTiny: true });
      out.elementTexts = (snap.elements || []).map(function (e) { return String(e.text || ''); });
      var quotes = [], refs = [];
      (r.findings || []).forEach(function (f) {
        (f.elementIds || []).forEach(function (id) { refs.push(id); });
        (f.evidence || []).forEach(function (e) { quotes.push(String(e.quote || '')); if (e.ref) refs.push(e.ref); });
      });
      (r.truthGaps || []).forEach(function (g) {
        [g.claim, g.fact].forEach(function (x) { if (x) { quotes.push(String(x.quote || '')); if (x.ref) refs.push(x.ref); } });
      });
      out.findings = (r.findings || []).map(function (f) { return f.code; });
      out.gaps = (r.truthGaps || []).map(function (g) { return { kind: g.kind, claim: g.claim && g.claim.quote, fact: g.fact && g.fact.quote }; });
      out.refsInIgnored = refs.filter(function (id) { return inIgnored(resolve(id)); });
      // The side panel quotes the scene, so a quote may appear there; what matters is that it also appears in the scene itself,
      // and that nothing is read from text that only Veto's own panel and controls contain.
      var siteText = norm(site.textContent), side = norm(out.sideText);
      out.quotesOutsideScene = quotes.filter(function (q) { q = norm(q).replace(/\u2026$/, ''); return q.length >= 8 && siteText.indexOf(q) < 0; });
      out.quotesOnlyInSide = quotes.filter(function (q) { q = norm(q); return q.length >= 8 && side.indexOf(q) >= 0 && siteText.indexOf(q) < 0; });
      out.nQuotes = quotes.length;
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    var pre = document.createElement('pre'); pre.id = 'veto-result';
    pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
    document.body.appendChild(pre);
  }
  setTimeout(run, 500);
})();`;
}
function runShowcaseInBrowser(hash) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-self-'));
  try {
    const rootUrl = pathToFileURL(ROOT).href.replace(/\/?$/, '/');
    let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    html = html.replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
      .replace(/(\s(?:src|href))="(?!https?:|data:|#|\/\/|file:)([^"]*)"/g, (m, a, v) => a + '="' + rootUrl + v + '"')
      .replace('</body>', '<script src="page.js"></script></body>');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    fs.writeFileSync(path.join(dir, 'page.js'), selfPageScript());
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1280,1000', '--virtual-time-budget=60000', '--allow-file-access-from-files', '--dump-dom', pathToFileURL(path.join(dir, 'index.html')).href + hash],
      { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('the extension does not flag the showcase\'s own interface on Try it > Websites, only the fictional scene', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const res = runShowcaseInBrowser('#playground:nightreel');
  assert.deepEqual(res.errors, []);
  assert.ok(res.hasSide && res.sideText.includes('What Veto saw'), 'the playground rendered its side panel');
  assert.ok(res.ignoreCount >= 3, 'ignore regions present: ' + res.ignoreCount);
  assert.deepEqual(res.quiet, { marked: true, found: 0, terms: 0, read: false }, 'the example is left alone until it is handed over');
  assert.ok(res.vetoOnIgnored, 'the "Veto on" switch sits inside a data-veto-ignore region');
  assert.ok(res.settingsIgnored, 'the settings panel is a data-veto-ignore region');
  // (a) nothing the sensor read points into an ignored region
  assert.deepEqual(res.refsInIgnored, [], 'evidence refs inside data-veto-ignore');
  assert.ok(res.nQuotes > 0, 'the scene produced quotes');
  assert.deepEqual(res.quotesOutsideScene, [], 'finding quotes that are not in the fictional scene');
  assert.ok(!res.elementTexts.some((t) => /^\s*Veto on\s*$/.test(t) || /Veto speaks|I am under 16/.test(t)), 'the sensor read a showcase control');
  // (b) nothing quotes the "What Veto saw" panel
  assert.deepEqual(res.quotesOnlyInSide, [], 'quotes that only the pg-side panel contains');
  // (c) the scene's own tricks are still found
  assert.ok(res.findings.length + res.gaps.length > 0, 'the trick scene still fires');
  assert.ok(res.gaps.some((g) => /cancel any time|r[ée]siliable/i.test(String(g.claim)) && /12/.test(String(g.fact))), 'Nightreel truth gap kept: ' + JSON.stringify(res.gaps));
});
