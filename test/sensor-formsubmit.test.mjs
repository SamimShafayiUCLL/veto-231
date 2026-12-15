// A form submitted without a submit button (a script's form.requestSubmit() with no argument, an Enter handled by the page, a form that has
// no submit button at all) is judged from what the form is: a payment form (it asks for a card, or holds a commit control) is held while the
// pause is armed; a search or navigation form is not. Real headless Chrome or Edge (none: skipped; set VETO_CHROME). Every page is invented.
// Run: node --test test/sensor-formsubmit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];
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

function runPage(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-fsub-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>forms</title></head><body>' +
      CORE.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Each case: the form's HTML (in the light DOM, or inside an open shadow root), a pay page around it with the pause armed, then
// form.requestSubmit() with no submitter. `held` = the pause opened and the page's own submit handler did not run.
const PAGE = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var CASES = {
  // ---- a payment form without a submit button: held
  cardAutocomplete:   { held: true, html: '<form id="f"><p>Total EUR 40.00</p><input type="text" name="n1" autocomplete="cc-number"><input type="text" name="n2" autocomplete="cc-exp"></form>' },
  cardAutocompleteSectioned: { held: true, html: '<form id="f"><input type="text" name="x" autocomplete="section-pay billing cc-csc"></form>' },
  cardByName:         { held: true, html: '<form id="f"><input type="text" name="cardnumber"><input type="text" name="cvc"></form>' },
  cardByLabelNl:      { held: true, html: '<form id="f"><input type="text" aria-label="Kaartnummer"></form>' },
  cardByLabelFr:      { held: true, html: '<form id="f"><input type="text" placeholder="Numéro de carte"></form>' },
  cardByLabelDe:      { held: true, html: '<form id="f"><input type="text" name="kreditkarte"></form>' },
  cardByShape:        { held: true, html: '<form id="f"><input type="text" name="field7" inputmode="numeric" maxlength="19"></form>' },
  cardByPlaceholder:  { held: true, html: '<form id="f"><input type="text" name="field8" placeholder="1234 5678 9012 3456"></form>' },
  cardFieldOutsideForm: { held: true, html: '<input type="text" id="o" name="cardnumber" form="f"><form id="f"><p>Total EUR 40.00</p></form>' },
  cardWithCouponButton: { held: true, html: '<form id="f"><input type="text" autocomplete="cc-number"><button type="submit">Apply coupon</button></form>' },
  cardInsideComponent: { held: true, shadowInner: true, html: '<form id="f"><p>Total EUR 40.00</p><card-field></card-field></form>' },
  payButtonNotSubmit: { held: true, html: '<form id="f"><p>Total EUR 40.00</p><input type="email" name="email"><button type="button">Pay EUR 40.00</button></form>' },
  payLinkRole:        { held: true, html: '<form id="f"><div role="button" tabindex="0">Pay now</div><input type="text" name="note"></form>' },
  inShadowCard:       { held: true, shadow: true, html: '<form id="f"><p>Total EUR 40.00</p><input type="text" autocomplete="cc-number"></form>' },
  inShadowPayButton:  { held: true, shadow: true, html: '<form id="f"><button type="button">Pay EUR 40.00</button></form>' },
  // ---- ordinary forms: never paused
  searchType:         { held: false, html: '<form id="f" action="#s"><input type="search" name="q" aria-label="Search the shop"></form>' },
  searchRole:         { held: false, html: '<form id="f" role="search" action="#s"><input type="text" name="q"></form>' },
  searchRoleWrapper:  { held: false, html: '<div role="search"><form id="f"><input type="text" name="term"></form></div>' },
  searchWithButton:   { held: false, html: '<form id="f" action="#s"><input type="text" name="q"><button type="submit">Search</button></form>' },
  navigation:         { held: false, html: '<form id="f" action="#go"><select name="page"><option>Home</option><option>Contact</option></select></form>' },
  newsletter:         { held: false, html: '<form id="f"><input type="email" name="email" placeholder="you@example.org"><button type="button">Keep me posted</button></form>' },
  filterOnCheckoutPage: { held: false, html: '<form id="f"><p>Total EUR 40.00</p><input type="text" name="filter" aria-label="Filter countries"></form>' },
  loginHint:          { held: false, html: '<form id="f"><label>Name <input type="text" name="name"></label></form>' },
  inShadowSearch:     { held: false, shadow: true, html: '<form id="f"><input type="search" name="q"></form>' },
  inShadowPlain:      { held: false, shadow: true, html: '<form id="f"><input type="text" name="zip" aria-label="Postcode"></form>' }
};
(async function () {
  var out = { errors: [], cases: {} };
  var names = Object.keys(CASES);
  for (var i = 0; i < names.length; i++) {
    var k = names[i], c = CASES[k];
    try {
      var app = document.createElement('main'); app.id = 'app'; document.body.appendChild(app);
      app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><section id="slot"></section><p>Total EUR 40.00</p>';
      var holder = app.querySelector('#slot'), form = null, sent = 0;
      if (c.shadow) {
        holder.innerHTML = '<shop-box></shop-box>';
        var sr = holder.querySelector('shop-box').attachShadow({ mode: 'open' });
        sr.innerHTML = c.html; form = sr.getElementById('f');
      } else {
        holder.innerHTML = c.html; form = holder.querySelector('#f');
        if (c.shadowInner) {
          var cf = holder.querySelector('card-field'), s2 = cf.attachShadow({ mode: 'open' });
          s2.innerHTML = '<input type="text" name="num" autocomplete="cc-number">';
        }
      }
      form.addEventListener('submit', function (e) { e.preventDefault(); sent++; });
      var snap = Veto.sensor.snapshot(app, { url: location.href, title: 'Checkout', pageMarks: false });
      var rep = JSON.parse(JSON.stringify(Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } })));
      rep.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
      var m = Veto.sensor.mount(app, rep, { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false, url: location.href });
      await pump(250);
      var armed = m.pauseState().armed;
      form.requestSubmit();
      await pump(150);
      var s = m.pauseState();
      out.cases[k] = { armed: armed, open: s.open, sent: sent, expect: c.held };
      m.destroy();
      app.remove();
    } catch (e) { out.errors.push(k + ': ' + String(e && e.stack || e)); }
  }
  finish(out);
})();
})();`;

test('a form submitted without a submit button: a payment form is held, a search or navigation form is not', { skip: SKIP }, () => {
  const res = runPage(PAGE);
  assert.deepEqual(res.errors, []);
  const names = Object.keys(res.cases);
  assert.ok(names.length >= 25, 'every case ran: ' + names.length);
  for (const k of names) {
    const c = res.cases[k];
    assert.equal(c.armed, true, k + ': the pause was armed, so the check below means something');
    if (c.expect) {
      assert.equal(c.open, true, k + ' should be held (the pause sheet open): ' + JSON.stringify(c));
      assert.equal(c.sent, 0, k + ': the page must not receive the submit while it is held: ' + JSON.stringify(c));
    } else {
      assert.equal(c.open, false, k + ' is an ordinary form and must not be paused: ' + JSON.stringify(c));
      assert.equal(c.sent, 1, k + ': the page receives the submit: ' + JSON.stringify(c));
    }
  }
});
