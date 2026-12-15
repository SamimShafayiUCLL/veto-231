// A submit that comes WITH a submit button is judged by the form too, not only by the button's words: a form that asks for a card is the
// payment step whatever its button says ("Done", "Continue", "Weiter", "Doorgaan"). Plain non-purchase operations stay free OFF a card form: applying a
// coupon or voucher, a search, an address look-up, a newsletter sign-up, a refusal. ROUND 8: ON a card form nothing is free: a Cancel, Back or Apply submitter posts the card too, so it is held. Real headless Chrome or Edge (none: skipped; set
// VETO_CHROME). Every page is invented; no site, brand or host names.
// Run: node --test test/sensor-submitter.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', process.env.VETO_SENSOR_FILE || 'core/veto-sensor.js'];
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-subm-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>submitters</title></head><body>' +
      CORE.map((s) => '<script src="' + u(path.isAbsolute(s) ? s : path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const CARD = '<input type="text" name="n1" autocomplete="cc-number"><input type="text" name="n2" autocomplete="cc-exp">';
const btn = (label, extra) => '<button type="submit" id="b"' + (extra || '') + '>' + label + '</button>';
// Each case: the form's HTML, the submit pressed through form.requestSubmit(#b), whether Veto holds it.
const PAGE = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var CARD = ${JSON.stringify(CARD)};
var CASES = ${JSON.stringify({
  // ---- a card form with a neutral submit label: held
  doneEn:        { held: true, html: '<form id="f"><p>Total EUR 40.00</p>' + CARD + btn('Done') + '</form>' },
  continueEn:    { held: true, html: '<form id="f">' + CARD + btn('Continue') + '</form>' },
  weiterDe:      { held: true, html: '<form id="f">' + CARD + btn('Weiter') + '</form>' },
  doorgaanNl:    { held: true, html: '<form id="f">' + CARD + btn('Doorgaan') + '</form>' },
  suivantFr:     { held: true, html: '<form id="f">' + CARD + btn('Suivant') + '</form>' },
  okInput:       { held: true, html: '<form id="f">' + CARD + '<input type="submit" id="b" value="OK"></form>' },
  cardByName:    { held: true, html: '<form id="f"><input type="text" name="cardnumber"><input type="text" name="cvc">' + btn('Done') + '</form>' },
  cardByLabelNl: { held: true, html: '<form id="f"><input type="text" aria-label="Kaartnummer">' + btn('Verder') + '</form>' },
  cardShape:     { held: true, html: '<form id="f"><input type="text" name="field7" inputmode="numeric" maxlength="19">' + btn('Done') + '</form>' },
  cardPlaceholder: { held: true, html: '<form id="f"><input type="text" name="field8" placeholder="1234 5678 9012 3456">' + btn('Done') + '</form>' },
  cardOutside:   { held: true, html: '<input type="text" name="cardnumber" form="f"><form id="f">' + btn('Done') + '</form>' },
  buttonOutside: { held: true, html: '<form id="f">' + CARD + '</form><button type="submit" id="b" form="f">Done</button>' },
  cardInComponent: { held: true, shadowInner: true, html: '<form id="f"><card-field></card-field>' + btn('Continue') + '</form>' },
  inShadow:      { held: true, shadow: true, html: '<form id="f">' + CARD + btn('Done') + '</form>' },
  // ---- a card form: a submission is held unless it is a visible 'Apply'/'Redeem' phrase with a visible coupon field in the form (audit finding 14); name, id,
  // role and aria metadata never exempt, and search, look-up and newsletter buttons are held. A control that plainly leaves ('Cancel', 'Back') passes, below.
  couponApply:   { held: true, html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply') + '</form>' },
  couponApplyCode: { held: true, html: '<form id="f">' + CARD + '<input type="text" name="code" placeholder="Coupon code">' + btn('Apply coupon code') + '</form>' },
  couponApplyNoField: { held: true, html: '<form id="f">' + CARD + btn('Apply coupon code') + '</form>' },
  voucherRedeem: { held: true, html: '<form id="f">' + CARD + '<input type="text" id="v" aria-label="Voucher">' + btn('Redeem voucher') + '</form>' },
  couponNl:      { held: true, html: '<form id="f">' + CARD + '<input type="text" name="kortingscode">' + btn('Kortingscode toepassen') + '</form>' },
  couponNlBare:  { held: true, html: '<form id="f">' + CARD + '<input type="text" name="korting">' + btn('Toepassen') + '</form>' },
  couponNlInwisselen: { held: true, html: '<form id="f">' + CARD + '<input type="text" name="cadeaubon">' + btn('Inwisselen') + '</form>' },
  couponFr:      { held: true, html: '<form id="f">' + CARD + '<input type="text" name="code_promo">' + btn('Appliquer le code promo') + '</form>' },
  couponFrUtiliser: { held: true, html: '<form id="f">' + CARD + '<input type="text" placeholder="Code promo">' + btn('Utiliser le code') + '</form>' },
  couponDe:      { held: true, html: '<form id="f">' + CARD + '<input type="text" name="gutschein">' + btn('Gutschein einlösen') + '</form>' },
  couponDeAnwenden: { held: true, html: '<form id="f">' + CARD + '<input type="text" name="rabattcode">' + '<input type="submit" id="b" value="Anwenden"></form>' },
  couponByName:  { held: true, html: '<form id="f">' + CARD + btn('Go', ' name="apply_coupon"') + '</form>' },
  searchButton:  { held: true, html: '<form id="f">' + CARD + btn('Search') + '</form>' },
  addressLookup: { held: true, html: '<form id="f">' + CARD + btn('Find address') + '</form>' },
  addressNl:     { held: true, html: '<form id="f">' + CARD + btn('Zoek adres') + '</form>' },
  newsletter:    { held: true, html: '<form id="f">' + CARD + btn('Keep me posted by newsletter') + '</form>' },
  // ---- a card form, but the control only leaves: free
  cancel:        { held: true, html: '<form id="f">' + CARD + btn('Cancel') + '</form>' },
  backNl:        { held: true, html: '<form id="f">' + CARD + btn('Terug') + '</form>' },
  // ---- the buying word cancels the exemption
  buyVoucher:    { held: true, html: '<form id="f">' + CARD + btn('Buy voucher EUR 40.00') + '</form>' },
  payExplicit:  { held: true, html: '<form id="f">' + CARD + btn('Pay EUR 40.00') + '</form>' },
  // ---- forms with no card evidence: a neutral label is nothing to hold
  doneNoCard:    { held: false, html: '<form id="f"><input type="text" name="name">' + btn('Done') + '</form>' },
  continueNoCard: { held: false, html: '<form id="f"><select name="size"><option>S</option><option>M</option></select>' + btn('Continue') + '</form>' },
  searchForm:    { held: false, html: '<form id="f" role="search"><input type="search" name="q">' + btn('Go') + '</form>' },
  // the same words in a form with no card field are plain operations: free
  couponNoCardEn: { held: false, html: '<form id="f"><input type="text" name="coupon">' + btn('Apply coupon code') + '</form>' },
  couponNoCardNl: { held: false, html: '<form id="f"><input type="text" name="kortingscode">' + btn('Kortingscode toepassen') + '</form>' },
  couponNoCardDe: { held: false, html: '<form id="f"><input type="text" name="gutschein">' + btn('Gutschein einlösen') + '</form>' },
  addressNoCard:  { held: false, html: '<form id="f"><input type="text" name="zip">' + btn('Find address') + '</form>' },
  loginForm:     { held: false, html: '<form id="f"><input type="text" name="user"><input type="password" name="pw">' + btn('Done') + '</form>' }
})};
(async function () {
  var out = { errors: [], cases: {} };
  var names = Object.keys(CASES);
  for (var i = 0; i < names.length; i++) {
    var k = names[i], c = CASES[k];
    try {
      var app = document.createElement('main'); app.id = 'app'; document.body.appendChild(app);
      app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><section id="slot"></section><p>Total EUR 40.00</p>';
      var holder = app.querySelector('#slot'), form = null, sent = 0, sub = null;
      if (c.shadow) {
        holder.innerHTML = '<shop-box></shop-box>';
        var sr = holder.querySelector('shop-box').attachShadow({ mode: 'open' });
        sr.innerHTML = c.html; form = sr.getElementById('f'); sub = sr.getElementById('b');
      } else {
        holder.innerHTML = c.html; form = holder.querySelector('#f'); sub = holder.querySelector('#b');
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
      form.requestSubmit(sub);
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

test('a submit with a submit button: a form that asks for a card is held whatever the button says or what the page metadata claims; the same words in a form with no card are not (round 8: a Cancel, Back or Apply submitter on a card form is held too)', { skip: SKIP }, () => {
  const res = runPage(PAGE);
  assert.deepEqual(res.errors, []);
  const names = Object.keys(res.cases);
  assert.ok(names.length >= 30, 'every case ran: ' + names.length);
  const bad = [];
  for (const k of names) {
    const c = res.cases[k];
    assert.equal(c.armed, true, k + ': the pause was armed, so the check means something');
    if (c.expect ? !(c.open === true && c.sent === 0) : !(c.open === false && c.sent === 1)) bad.push(k + ' ' + JSON.stringify(c));
  }
  assert.deepEqual(bad, []);
});
