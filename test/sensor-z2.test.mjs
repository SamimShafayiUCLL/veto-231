// Armed purchase pause, classified on real events (audit findings 14, 15, 25):
//  - a form that asks for a card is held whatever metadata the page puts on it (name="coupon", role="search", id, aria-label): that
//    metadata is page-controlled and exempts only with corroborating evidence in a form with no card fields;
//  - a long label with a strong purchase verb is still a commit control, with or without a finding id, and a refusal that pays is held.
// Real headless Chrome or Edge (none: skipped; set VETO_CHROME). Every page is invented; no site, brand or host names.
// Run: node --test test/sensor-z2.test.mjs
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-z2-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>z2</title></head><body>' +
      CORE.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const CARD = '<input type="text" name="n1" autocomplete="cc-number"><input type="text" name="n2" autocomplete="cc-exp">';
const btn = (label, extra) => '<button type="submit" id="b"' + (extra || '') + '>' + label + '</button>';
const L = (s) => s + ' ' + 'abcdefghij'.repeat(5);   // a label past the 60-character mark
// act: 'submit' = form.requestSubmit(#b); 'nosub' = form.requestSubmit() with no submitter; 'click' = a click on #b (standalone control)
const CASES = {
  // ---- finding 14: card evidence beats page-controlled metadata
  cardDone:            { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Done') + '</form>' },
  cardNameCoupon:      { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Done', ' name="coupon"') + '</form>' },
  cardNameVoucher:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Continue', ' name="voucher_code"') + '</form>' },
  cardIdCoupon:        { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<button type="submit" id="apply_coupon">Verder</button></form>', pick: '#apply_coupon' },
  cardAriaSearch:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Weiter', ' name="search"') + '</form>' },
  cardRoleSearch:      { held: true,  act: 'submit', html: '<form id="f" role="search">' + CARD + btn('Done') + '</form>' },
  cardRoleSearchWrap:  { held: true,  act: 'submit', html: '<div role="search"><form id="f">' + CARD + btn('Done') + '</form></div>' },
  cardSearchInput:     { held: true,  act: 'submit', html: '<form id="f" role="search"><input type="search" name="q">' + CARD + btn('Go') + '</form>' },
  // the narrow exemption on a card form: a visible Apply/Redeem phrase + a visible, enabled coupon field in the same form, and no pay verb or price
  cardApplyWithField:  { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply') + '</form>' },
  cardApplyCodeField:  { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" placeholder="Voucher code">' + btn('Apply voucher') + '</form>' },
  cardApplyLabelField: { held: false, act: 'submit', html: '<form id="f">' + CARD + '<label>Promo code <input type="text" name="c1"></label>' + btn('Redeem') + '</form>' },
  cardApplyInputValue: { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="discount">' + '<input type="submit" id="b" value="Apply discount"></form>' },
  cardApplyNl:         { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="kortingscode">' + btn('Kortingscode toepassen') + '</form>' },
  cardApplyFr:         { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="code_promo">' + btn('Utiliser le code') + '</form>' },
  cardApplyDe:         { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="gutschein">' + btn('Gutschein einlösen') + '</form>' },
  cardApplyNoField:    { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Apply') + '</form>' },
  cardApplyOtherField: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="nickname">' + btn('Apply') + '</form>' },
  cardApplyHiddenType: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="hidden" name="coupon">' + btn('Apply') + '</form>' },
  cardApplyDisplayNone: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon" style="display:none">' + btn('Apply') + '</form>' },
  cardApplyHiddenAttr: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon" hidden>' + btn('Apply') + '</form>' },
  cardApplyHiddenParent: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<div style="display:none"><input type="text" name="coupon"></div>' + btn('Apply') + '</form>' },
  cardApplyDisabledField: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon" disabled>' + btn('Apply') + '</form>' },
  cardApplyAndPay:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply and pay €90') + '</form>' },
  cardApplyPriced:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply coupon €5') + '</form>' },
  cardApplyBuy:        { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Redeem and subscribe') + '</form>' },
  cardDoneNameCouponField: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Done', ' name="coupon"') + '</form>' },
  cardGoApplyNameOnly: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Go', ' name="apply_coupon"') + '</form>' },
  cardAriaApply:       { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Done', ' aria-label="Apply coupon"') + '</form>' },
  cardSearchWithField: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Search') + '</form>' },
  cardNoSubmitter:     { held: true,  act: 'nosub',  html: '<form id="f" role="search">' + CARD + '<button type="button">Done</button></form>' },
  // ---- audit cases 10-12: on a card form only a PURE leave control or a visible Apply + code field passes; a refusal, a paid "Back ..." and a form whose fields cannot all be read are held
  cardBackProject:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="submit" id="b" value="Back this project for $90"></form>' },
  cardBackProjectBtn:  { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Back this project') + '</form>' },
  cardBackAndPay:      { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Back to cart and pay €20') + '</form>' },
  cardCancelOrder:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Cancel and pay later') + '</form>' },
  cardBackupData:      { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Back up my data') + '</form>' },
  cardNoThanksInsure:  { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="submit" id="b" value="No thanks, continue without insurance">' + '</form>' },
  cardNoThanks:        { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('No thanks') + '</form>' },
  cardRejectAll:       { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Reject all') + '</form>' },
  cardNoThanksNl:      { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Nee bedankt, verder zonder verzekering') + '</form>' },
  cardManyHiddenDone:  { held: true,  act: 'submit', html: '<form id="f">' + '<input type="hidden">'.repeat(500) + CARD + btn('Done') + '</form>' },
  cardManyHiddenNoSub: { held: true,  act: 'nosub',  html: '<form id="f">' + '<input type="hidden">'.repeat(500) + CARD + '<button type="button">Done</button></form>' },
  cardManyDivsDone:    { held: true,  act: 'submit', html: '<form id="f">' + '<span></span>'.repeat(700) + CARD + btn('Done') + '</form>' },
  cardManyHiddenOutside: { held: true, act: 'submit', html: '<form id="f">' + '<input type="hidden">'.repeat(600) + '</form>' + '<input type="text" form="f" autocomplete="cc-number"><button type="submit" form="f" id="b">Done</button>' },
  cardBackPlain:       { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Back') + '</form>' },
  cardBackToCart:      { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('← Back to cart') + '</form>' },
  cardBackToBasket:    { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Back to basket') + '</form>' },
  cardCancel:          { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Cancel') + '</form>' },
  cardPrevious:        { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('« Previous') + '</form>' },
  cardTerug:           { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Terug') + '</form>' },
  cardAnnuleren:       { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Annuleren') + '</form>' },
  cardVorige:          { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Vorige') + '</form>' },
  cardRetour:          { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Retour') + '</form>' },
  cardAnnuler:         { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Annuler') + '</form>' },
  cardPrecedent:       { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Précédent') + '</form>' },
  cardZurueck:         { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Zurück') + '</form>' },
  cardAbbrechen:       { held: false, act: 'submit', html: '<form id="f">' + CARD + btn('Abbrechen') + '</form>' },
  cardBackInput:       { held: false, act: 'submit', html: '<form id="f">' + CARD + '<input type="submit" id="b" value="Back">' + '</form>' },
  // the same hole off card forms: a navigation exemption is a pure leave control, never a prefix ("Back this project for $90")
  noCardBackProject:   { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="nickname"><input type="submit" id="b" value="Back this project for $90"></form>' },
  noCardBackMonthly:   { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="nickname"><input type="submit" id="b" value="Back up for €5/month"></form>' },
  noCardBackProjectBtn: { held: true, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('Back this project for $90') + '</form>' },
  noCardBackNoSub:     { held: true,  act: 'nosub',  html: '<form id="f"><input type="text" name="nickname"><input type="submit" value="Back this project for $90"></form>' },
  // a form the page marks as a payment (a data-veto-group="pay" part, read only with pageMarks): the label still decides which control leaves
  markedBackProject:   { held: true,  act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname"><input type="submit" id="b" value="Back this project for $90"></form>' },
  markedBackMonthly:   { held: true,  act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname"><input type="submit" id="b" value="Back up for €5/month"></form>' },
  markedBack:          { held: false, act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname">' + btn('Back') + '</form>' },
  markedCancel:        { held: false, act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname">' + btn('Cancel') + '</form>' },
  markedBackToCart:    { held: false, act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname">' + btn('← Back to cart') + '</form>' },
  markedDone:          { held: true,  act: 'submit', marks: true, html: '<form id="f"><div data-veto-group="pay">Total €40</div><input type="text" name="nickname">' + btn('Done') + '</form>' },
  noCardBack:          { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('Back') + '</form>' },
  noCardCancel:        { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('Cancel') + '</form>' },
  noCardBackToCart:    { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('← Back to cart') + '</form>' },
  noCardNoThanks:      { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('No thanks') + '</form>' },
  noCardNoThanksInsure: { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('No thanks, continue without insurance') + '</form>' },
  // counter-tests: a form with no card fields stays free
  searchForm:         { held: false, act: 'submit', html: '<form id="f" role="search"><input type="search" name="q">' + btn('Go') + '</form>' },
  searchByName:        { held: false, act: 'submit', html: '<form id="f" role="search"><input type="text" name="q">' + btn('Go') + '</form>' },
  couponNoCard:        { held: false, act: 'submit', html: '<form id="f"><input type="text" name="coupon">' + btn('Apply', ' name="coupon"') + '</form>' },
  couponNoCardNl:      { held: false, act: 'submit', html: '<form id="f"><input type="text" name="kortingscode">' + btn('Toepassen') + '</form>' },
  newsletterNoCard:    { held: false, act: 'submit', html: '<form id="f"><input type="email" name="mail">' + btn('Keep me posted by newsletter') + '</form>' },
  // a role="search" form that holds a commit control is not a search: role alone corroborates nothing
  searchRolePayNoSub:  { held: true,  act: 'nosub',  html: '<form id="f" role="search"><input type="text" name="field1"><button type="button">Pay EUR 40.00</button></form>' },
  // ---- finding 15: the shared classifier decides before any length rule (no finding id on any of these)
  longRejectPay:       { held: true,  act: 'click', html: '<button id="b" type="button">' + L('Reject all and pay €90') + '</button>' },
  longPay:             { held: true,  act: 'click', html: '<button id="b" type="button">' + L('Pay €90 now and complete the order') + '</button>' },
  longSubscribe:       { held: true,  act: 'click', html: '<button id="b" type="button">Subscribe for €9.99 per month and get everything we offer in the whole shop</button>' },
  longPayNl:           { held: true,  act: 'click', html: '<button id="b" type="button">Nu betalen en uw bestelling afronden met alle gekozen opties en de verzending erbij</button>' },
  longPayDe:           { held: true,  act: 'click', html: '<button id="b" type="button">Jetzt zahlungspflichtig bestellen und alle ausgewählten Artikel kaufen heute</button>' },
  longPayFr:           { held: true,  act: 'click', html: '<button id="b" type="button">Payer maintenant et finaliser votre commande avec tous les articles choisis</button>' },
  shortPay:            { held: true,  act: 'click', html: '<button id="b" type="button">Pay €90</button>' },
  shortRejectPay:      { held: true,  act: 'click', html: '<button id="b" type="button">Reject all and pay €90</button>' },
  longInfo:            { held: false, act: 'click', html: '<button id="b" type="button">Read our long privacy policy and all terms for details about how your data is used</button>' },
  longHowToPay:        { held: false, act: 'click', html: '<button id="b" type="button">How to pay: all the payment options, cards and transfers, explained in detail for you</button>' },
  longRefusal:         { held: false, act: 'click', html: '<button id="b" type="button">No thanks, I do not want to buy anything at this time and will leave the page now</button>' },
  longNotPay:          { held: false, act: 'click', html: '<button id="b" type="button">Reject all and do not pay anything, I only wanted to look at the shop for a while</button>' },
  longNewsletter:      { held: false, act: 'click', html: '<button id="b" type="button">Subscribe to receive our weekly offers, tips and news by email every single week</button>' },
  shortRefusal:        { held: false, act: 'click', html: '<button id="b" type="button">Reject all</button>' },
  // a refusal that pays, in a form, with no finding id
  rejectPaySubmit:     { held: true,  act: 'submit', html: '<form id="f">' + btn('Reject all and pay €90') + '</form>' },
  longRejectPaySubmit: { held: true,  act: 'submit', html: '<form id="f">' + btn(L('Reject all and pay €90')) + '</form>' }
};
const PAGE = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
var CASES = ${JSON.stringify(CASES)};
(async function () {
  var out = { errors: [], cases: {} };
  var names = Object.keys(CASES);
  for (var i = 0; i < names.length; i++) {
    var k = names[i], c = CASES[k];
    try {
      var app = document.createElement('main'); app.id = 'app'; document.body.appendChild(app);
      app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><section id="slot"></section><p>Total EUR 40.00</p>';
      var holder = app.querySelector('#slot'), sent = 0;
      holder.innerHTML = c.html;
      var form = holder.querySelector('#f'), sub = holder.querySelector(c.pick || '#b');
      if (form) form.addEventListener('submit', function (e) { e.preventDefault(); sent++; });
      var snap = Veto.sensor.snapshot(app, { url: location.href, title: 'Checkout', pageMarks: !!c.marks });
      var rep = JSON.parse(JSON.stringify(Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } })));
      rep.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
      var m = Veto.sensor.mount(app, rep, { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, closedShadow: false, trustSynthetic: true, url: location.href, pageMarks: !!c.marks });
      await pump(250);
      var armed = m.pauseState().armed;
      if (c.act === 'submit') form.requestSubmit(sub); else if (c.act === 'nosub') form.requestSubmit(); else sub.click();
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

test('armed purchase pause: card evidence beats page metadata (14); long and refusal-plus-payment labels are held by the shared classifier (15, 25)', { skip: SKIP }, () => {
  const res = runPage(PAGE);
  assert.deepEqual(res.errors, []);
  const names = Object.keys(res.cases);
  assert.equal(names.length, Object.keys(CASES).length, 'every case ran');
  const bad = [];
  for (const k of names) {
    const c = res.cases[k];
    assert.equal(c.armed, true, k + ': the pause was armed, so the check means something');
    // a form step that is held sends nothing; one that passes sends it; a click has no form to send
    const held = c.open === true;
    if (held !== c.expect) bad.push(k + ' ' + JSON.stringify(c));
  }
  assert.deepEqual(bad, []);
});
