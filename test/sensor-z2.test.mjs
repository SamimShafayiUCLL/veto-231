// Armed purchase pause, classified on real events (audit findings 14, 15, 25):
//  - (round 8) a form that carries card data is held whatever its submitter says: Cancel, Back, Apply, Done; every participating field counts (inert too, not disabled);
//    card words in four languages and a Luhn-valid 13-19 digit value count as card data;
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
      '--window-size=1100,1000', '--virtual-time-budget=300000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 150000, maxBuffer: 64 * 1024 * 1024 });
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
  // ROUND 8: the former narrow exemption (a visible Apply/Redeem phrase + a coupon field) is gone on a card form: the submit event is ground truth, and it posts the card
  cardApplyWithField:  { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply') + '</form>' },
  cardApplyCodeField:  { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" placeholder="Voucher code">' + btn('Apply voucher') + '</form>' },
  cardApplyLabelField: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<label>Promo code <input type="text" name="c1"></label>' + btn('Redeem') + '</form>' },
  cardApplyInputValue: { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="discount">' + '<input type="submit" id="b" value="Apply discount"></form>' },
  cardApplyNl:         { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="kortingscode">' + btn('Kortingscode toepassen') + '</form>' },
  cardApplyFr:         { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="code_promo">' + btn('Utiliser le code') + '</form>' },
  cardApplyDe:         { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="gutschein">' + btn('Gutschein einlösen') + '</form>' },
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
  // ---- audit cases 10-12 (older numbering): a refusal, a paid "Back ...", a plain Cancel / Back submitter and a form whose fields cannot all be read are all held on a card form (round 8: no label exempts a card form)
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
  cardBackPlain:       { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Back') + '</form>' },
  cardBackToCart:      { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('← Back to cart') + '</form>' },
  cardBackToBasket:    { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Back to basket') + '</form>' },
  cardCancel:          { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Cancel') + '</form>' },
  cardPrevious:        { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('« Previous') + '</form>' },
  cardTerug:           { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Terug') + '</form>' },
  cardAnnuleren:       { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Annuleren') + '</form>' },
  cardVorige:          { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Vorige') + '</form>' },
  cardRetour:          { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Retour') + '</form>' },
  cardAnnuler:         { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Annuler') + '</form>' },
  cardPrecedent:       { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Précédent') + '</form>' },
  cardZurueck:         { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Zurück') + '</form>' },
  cardAbbrechen:       { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('Abbrechen') + '</form>' },
  cardBackInput:       { held: true, act: 'submit', html: '<form id="f">' + CARD + '<input type="submit" id="b" value="Back">' + '</form>' },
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
  longRejectPaySubmit: { held: true,  act: 'submit', html: '<form id="f">' + btn(L('Reject all and pay €90')) + '</form>' },
  // ---- round 8 (audit cases 9-12): the submit event is ground truth. A form that carries card data is held whatever the submitter's label says,
  // and "carries card data" is read from every field that takes part in the submission (inert, hidden by CSS, readonly, form= from outside; not a disabled one),
  // from the four languages' card words (pan, number on card, cvn, MM/YY ...) and from a Luhn-valid 13-19 digit value in any field.
  // case 9: a Cancel / Back submitter posts the card form
  r8CancelPan:         { held: true,  act: 'submit', html: '<form id="f" method="post" action="/charge"><input name="pan" value="0000000000000000" autocomplete="cc-number">' + btn('Cancel') + '</form>' },
  r8BackSubmitter:     { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Back') + '</form>' },
  r8BackToCartSubmitter: { held: true, act: 'submit', html: '<form id="f">' + CARD + btn('← Back to cart') + '</form>' },
  r8AnnulerSubmitter:  { held: true,  act: 'submit', html: '<form id="f">' + CARD + btn('Annuleren') + '</form>' },
  r8AbbrechenInput:    { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="submit" id="b" value="Abbrechen">' + '</form>' },
  r8CancelNoSub:       { held: true,  act: 'nosub',  html: '<form id="f">' + CARD + btn('Cancel') + '</form>' },
  // case 10: an Apply / Redeem submitter next to a coupon field posts the card form too
  r8ApplyCouponPan:    { held: true,  act: 'submit', html: '<form id="f" method="post" action="/charge"><input name="pan" value="0000000000000000" autocomplete="cc-number"><input name="coupon">' + btn('Apply') + '</form>' },
  r8ApplyVoucherInput: { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" placeholder="Voucher code"><input type="submit" id="b" value="Apply voucher">' + '</form>' },
  r8ApplyNl:           { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="kortingscode">' + btn('Kortingscode toepassen') + '</form>' },
  r8ApplyDe:           { held: true,  act: 'submit', html: '<form id="f">' + CARD + '<input type="text" name="gutschein">' + btn('Gutschein einlösen') + '</form>' },
  r8ApplyNoSub:        { held: true,  act: 'nosub',  html: '<form id="f">' + CARD + '<input type="text" name="coupon">' + btn('Apply') + '</form>' },
  // case 11: every participating field counts, an inert one too; a disabled one is not submitted and does not
  r8InertCard:         { held: true,  act: 'submit', html: '<form id="f" method="post" action="/charge"><input inert name="pan" value="0000000000000000" autocomplete="cc-number">' + btn('Done') + '</form>' },
  r8InertParentCard:   { held: true,  act: 'submit', html: '<form id="f"><div inert><input type="text" autocomplete="cc-number"></div>' + btn('Done') + '</form>' },
  r8CssHiddenCard:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" autocomplete="cc-number" style="display:none">' + btn('Done') + '</form>' },
  r8ReadonlyCard:      { held: true,  act: 'submit', html: '<form id="f"><input type="text" autocomplete="cc-number" readonly value="x">' + btn('Done') + '</form>' },
  r8OutsideCard:       { held: true,  act: 'submit', html: '<form id="f"></form><input type="text" form="f" autocomplete="cc-number"><button type="submit" form="f" id="b">Done</button>' },
  r8InertNoSub:        { held: true,  act: 'nosub',  html: '<form id="f"><input inert name="pan" autocomplete="cc-number"><button type="button">Done</button></form>' },
  r8DisabledCard:      { held: false, act: 'submit', html: '<form id="f"><input type="text" autocomplete="cc-number" disabled>' + btn('Done') + '</form>' },
  r8DisabledFieldset:  { held: false, act: 'submit', html: '<form id="f"><fieldset disabled><input type="text" autocomplete="cc-number"></fieldset>' + btn('Done') + '</form>' },
  r8DisabledPanValue:  { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="4111111111111111" disabled>' + btn('Done') + '</form>' },
  r8OtherFormField:    { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nick"><input type="text" form="g" autocomplete="cc-number">' + btn('Done') + '</form><form id="g"></form>' },
  // case 12: ordinary card wording, in the four languages (name, id, placeholder, aria-label, label) ...
  r8PanNumberOnCard:   { held: true,  act: 'submit', html: '<form id="f" method="post" action="/charge"><input name="pan" placeholder="Number on card">' + btn('Done') + '</form>' },
  r8PanNameOnly:       { held: true,  act: 'submit', html: '<form id="f"><input name="pan">' + btn('Done') + '</form>' },
  r8PanIdOnly:         { held: true,  act: 'submit', html: '<form id="f"><input id="card_pan">' + btn('Done') + '</form>' },
  r8NumberOnCardOnly:  { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Number on card">' + btn('Done') + '</form>' },
  r8NumberOnCardLabel: { held: true,  act: 'submit', html: '<form id="f"><label>Number on card <input type="text" name="f1"></label>' + btn('Done') + '</form>' },
  r8CardnumberName:    { held: true,  act: 'submit', html: '<form id="f"><input name="cardnumber">' + btn('Done') + '</form>' },
  r8CcnumName:         { held: true,  act: 'submit', html: '<form id="f"><input name="ccnum">' + btn('Done') + '</form>' },
  r8Cvn:               { held: true,  act: 'submit', html: '<form id="f"><input name="cvn" maxlength="4">' + btn('Done') + '</form>' },
  r8SecurityCode:      { held: true,  act: 'submit', html: '<form id="f"><input type="text" aria-label="Security code">' + btn('Done') + '</form>' },
  r8MmYy:              { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="MM/YY">' + btn('Done') + '</form>' },
  r8Expiration:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="expiration">' + btn('Done') + '</form>' },
  r8NlKaartnummer:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Kaartnummer">' + btn('Verder') + '</form>' },
  r8NlVervaldatum:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Vervaldatum (MM/JJ)">' + btn('Verder') + '</form>' },
  r8NlNummerOpKaart:   { held: true,  act: 'submit', html: '<form id="f"><input type="text" aria-label="Nummer op de kaart">' + btn('Verder') + '</form>' },
  r8FrNumeroCarte:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Numéro de carte">' + btn('Continuer') + '</form>' },
  r8FrExpiration:      { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Date d\'expiration">' + btn('Continuer') + '</form>' },
  r8FrNumeroSurCarte:  { held: true,  act: 'submit', html: '<form id="f"><input type="text" aria-label="Numéro figurant sur la carte">' + btn('Continuer') + '</form>' },
  r8DeKartennummer:    { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Kartennummer">' + btn('Weiter') + '</form>' },
  r8DeAblaufdatum:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" placeholder="Ablaufdatum">' + btn('Weiter') + '</form>' },
  r8DeNummerAufKarte:  { held: true,  act: 'submit', html: '<form id="f"><input type="text" aria-label="Nummer auf der Karte">' + btn('Weiter') + '</form>' },
  r8PanNoSub:          { held: true,  act: 'nosub',  html: '<form id="f"><input name="pan" placeholder="Number on card"><button type="button">Done</button></form>' },
  // ... and from a Luhn-valid 13-19 digit value in any participating field (read in memory at submit time, never kept)
  r8LuhnUnlabelled:    { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="4111111111111111">' + btn('Done') + '</form>' },
  r8LuhnSpaces:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="4111 1111 1111 1111">' + btn('Done') + '</form>' },
  r8LuhnDashes:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="5555-5555-5555-4444">' + btn('Done') + '</form>' },
  r8LuhnAmex15:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="378282246310005">' + btn('Done') + '</form>' },
  r8LuhnHidden:        { held: true,  act: 'submit', html: '<form id="f"><input type="hidden" name="f1" value="4111111111111111">' + btn('Done') + '</form>' },
  r8LuhnReadonlyInert: { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="4111111111111111" readonly inert>' + btn('Done') + '</form>' },
  r8LuhnCssHidden:     { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="4111111111111111" style="display:none">' + btn('Done') + '</form>' },
  r8LuhnTextarea:      { held: true,  act: 'submit', html: '<form id="f"><textarea name="note">4111111111111111</textarea>' + btn('Done') + '</form>' },
  r8LuhnOutside:       { held: true,  act: 'submit', html: '<form id="f"></form><input type="text" form="f" value="4111111111111111"><button type="submit" form="f" id="b">Done</button>' },
  r8LuhnCancel:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" value="4111111111111111">' + btn('Cancel') + '</form>' },
  r8LuhnNoSub:         { held: true,  act: 'nosub',  html: '<form id="f"><input type="text" name="f1" value="4111111111111111"><button type="button">Done</button></form>' },
  // not card data: a 16-digit order reference that fails the checksum, digit strings of the wrong length, a number with letters in it
  r8NonLuhn16:         { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="1234567812345678">' + btn('Done') + '</form>' },
  r8NonLuhn16Spaced:   { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="1234 5678 1234 5678">' + btn('Done') + '</form>' },
  r8Luhn12:            { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="000000000000">' + btn('Done') + '</form>' },
  r8Luhn20:            { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="00000000000000000000">' + btn('Done') + '</form>' },
  r8LuhnWithLetters:   { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="A4111111111111111">' + btn('Done') + '</form>' },
  r8LuhnTwoNumbers:    { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="4111111111111111 4111111111111111">' + btn('Done') + '</form>' },
  r8PlainWordPan:      { held: false, act: 'submit', html: '<form id="f"><input type="search" name="q" placeholder="Search a frying pan">' + btn('Go') + '</form>' },
  r8NoCardDone:        { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname" value="Sam">' + btn('Done') + '</form>' },
  // off card forms the pure-leave and coupon behaviour stays
  r8NoCardCancel:      { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nickname">' + btn('Cancel') + '</form>' },
  r8NoCardApplyCode:   { held: false, act: 'submit', html: '<form id="f"><input type="text" name="coupon" value="SPRING">' + btn('Apply') + '</form>' },
  r8NoCardApplyCodeNl: { held: false, act: 'submit', html: '<form id="f"><input type="text" name="code" placeholder="Kortingscode">' + btn('Toepassen') + '</form>' },
  r8NoCardRefLuhnBad:  { held: false, act: 'submit', html: '<form id="f"><input type="text" name="coupon" value="1234567812345678">' + btn('Apply') + '</form>' },
  // a Cancel that is type=button does not submit: nothing to hold
  r8CancelTypeButton:  { held: false, act: 'click',  html: '<form id="f">' + CARD + '<button type="button" id="b">Cancel</button></form>' },
  r8BackTypeButton:    { held: false, act: 'click',  html: '<form id="f">' + CARD + '<button type="button" id="b">Back</button></form>' },
  r8ApplyTypeButton:   { held: false, act: 'click',  html: '<form id="f">' + CARD + '<input type="text" name="coupon"><button type="button" id="b">Apply</button></form>' },
  // a page-supplied data-veto-group (read with pageMarks) never exempts a card-bearing submission: the page sets it itself
  r8MarkCancelDone:    { held: true,  act: 'submit', marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="cancel"') + '</form>' },
  r8MarkNavDone:       { held: true,  act: 'submit', marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="nav"') + '</form>' },
  r8MarkConsentDone:   { held: true,  act: 'submit', marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="consent"') + '</form>' },
  r8MarkAddonDone:     { held: true,  act: 'submit', marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="addon"') + '</form>' },
  r8MarkPlanDone:      { held: true,  act: 'submit', marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="plan"') + '</form>' },
  r8MarkOnFormDone:    { held: true,  act: 'submit', marks: true, html: '<form id="f" data-veto-group="cancel">' + CARD + btn('Done') + '</form>' },
  r8MarkCancelLuhn:    { held: true,  act: 'submit', marks: true, html: '<form id="f"><input type="text" name="f1" value="4111111111111111">' + btn('Cancel', ' data-veto-group="cancel"') + '</form>' },
  r8MarkCancelNoSub:   { held: true,  act: 'nosub',  marks: true, html: '<form id="f">' + CARD + btn('Done', ' data-veto-group="cancel"') + '</form>' },
  // off a card form the mark still counts
  r8MarkCancelNoCard:  { held: false, act: 'submit', marks: true, html: '<form id="f"><input type="text" name="nickname">' + btn('Done', ' data-veto-group="cancel"') + '</form>' },
  r8CancelLink:        { held: false, act: 'click',  html: '<form id="f">' + CARD + '<a href="#back" id="b">Cancel</a></form>' },
  // ---- audit cases 8-12 (c882fec check): card detection reads what the browser actually submits (FormData with the submitter) and every name it gives a field
  // case 8: a type=hidden field named for a card holds card data whatever its value
  u2HiddenCardnumber:  { held: true,  act: 'submit', html: '<form id="f"><input type="hidden" name="cardnumber" value="1234567812345678">' + btn('Done') + '</form>' },
  u2HiddenCcNum:       { held: true,  act: 'submit', html: '<form id="f"><input type="hidden" id="cc-number" value="x">' + btn('Done') + '</form>' },
  u2HiddenAriaLabel:   { held: true,  act: 'submit', html: '<form id="f"><input type="hidden" aria-label="Card number" name="f1" value="1234567812345678">' + btn('Done') + '</form>' },
  u2HiddenNlKaart:     { held: true,  act: 'submit', html: '<form id="f"><input type="hidden" name="kaartnummer" value="1">' + btn('Verder') + '</form>' },
  // case 9: the accessible name through aria-labelledby (the target may itself be hidden) or a label
  u2LabelledBy:        { held: true,  act: 'submit', html: '<form id="f"><span id="lb1">Card number</span><input type="text" name="f1" aria-labelledby="lb1" value="1234567812345678">' + btn('Done') + '</form>' },
  u2LabelledByHiddenTarget: { held: true, act: 'submit', html: '<form id="f"><span id="lb1" hidden>Card number</span><input type="text" name="f1" aria-labelledby="lb1">' + btn('Done') + '</form>' },
  u2LabelledByTwo:     { held: true,  act: 'submit', html: '<form id="f"><span id="la">Your</span> <span id="lb">credit card number</span><input type="text" name="f1" aria-labelledby="la lb">' + btn('Done') + '</form>' },
  u2LabelledByNl:      { held: true,  act: 'submit', html: '<form id="f"><span id="lb1">Kaartnummer</span><input type="text" name="f1" aria-labelledby="lb1">' + btn('Verder') + '</form>' },
  u2LabelFor:          { held: true,  act: 'submit', html: '<form id="f"><label for="x1">Card number</label><input type="text" id="x1" name="f1">' + btn('Done') + '</form>' },
  u2LabelForHiddenLabel: { held: true, act: 'submit', html: '<form id="f"><label for="x1" style="display:none">Card number</label><input type="text" id="x1" name="f1">' + btn('Done') + '</form>' },
  // case 10: abbreviations of "card number"
  u2PlaceholderCardHash: { held: true, act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="Card #" value="1234567812345678">' + btn('Done') + '</form>' },
  u2CardNo:            { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="Card no.">' + btn('Done') + '</form>' },
  u2CardNr:            { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="card nr">' + btn('Done') + '</form>' },
  u2KaartNr:           { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="Kaart nr.">' + btn('Verder') + '</form>' },
  u2FrNumDeCarte:      { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="N° de carte">' + btn('Continuer') + '</form>' },
  u2FrNoDeCarte:       { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" aria-label="No de la carte">' + btn('Continuer') + '</form>' },
  u2DeKartenNr:        { held: true,  act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="Karten-Nr.">' + btn('Weiter') + '</form>' },
  u2LabelCardHash:     { held: true,  act: 'submit', html: '<form id="f"><label>Card # <input type="text" name="f1"></label>' + btn('Done') + '</form>' },
  // case 11: a submitter that carries a Luhn-valid value (named or not)
  u2SubmitterButtonValue: { held: true, act: 'submit', html: '<form id="f"><input type="text" name="nick">' + btn('Done', ' name="pm" value="4111111111111111"') + '</form>' },
  u2SubmitterInputValue:  { held: true, act: 'submit', html: '<form id="f"><input type="text" name="nick"><input type="submit" id="b" name="pm" value="4111 1111 1111 1111"></form>' },
  u2SubmitterOutsideForm: { held: true, act: 'submit', html: '<form id="f"><input type="text" name="nick"></form><button type="submit" form="f" id="b" name="pm" value="4111111111111111">Done</button>' },
  // case 12: a selected option of a multiple select (any one of them)
  u2MultiSelectFirst:  { held: true,  act: 'submit', html: '<form id="f"><select name="s" multiple><option value="4111111111111111" selected>a</option><option value="x">b</option></select>' + btn('Done') + '</form>' },
  u2MultiSelectSecond: { held: true,  act: 'submit', html: '<form id="f"><select name="s" multiple><option value="x" selected>a</option><option value="y">b</option><option value="5555555555554444" selected>c</option></select>' + btn('Done') + '</form>' },
  u2SelectSingle:      { held: true,  act: 'submit', html: '<form id="f"><select name="s"><option value="4111111111111111" selected>a</option></select>' + btn('Done') + '</form>' },
  u2MultiSelectOutside: { held: true, act: 'submit', html: '<form id="f"></form><select name="s" form="f" multiple><option value="x">a</option><option value="378282246310005" selected>c</option></select><button type="submit" form="f" id="b">Done</button>' },
  u2CheckedBoxValue:   { held: true,  act: 'submit', html: '<form id="f"><input type="checkbox" name="c" value="4111111111111111" checked>' + btn('Done') + '</form>' },
  // counter-tests: an ordinary order form stays free
  u2OrderRef:          { held: false, act: 'submit', html: '<form id="f"><label>Order # <input type="text" name="order_ref" value="12345"></label>' + btn('Done') + '</form>' },
  u2OrderRefPlaceholder: { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" placeholder="Order #">' + btn('Done') + '</form>' },
  u2Ref16NonLuhn:      { held: false, act: 'submit', html: '<form id="f"><input type="text" name="ref" value="1234567812345678"><input type="hidden" name="token" value="1234567812345678">' + btn('Done') + '</form>' },
  u2HiddenPlain:       { held: false, act: 'submit', html: '<form id="f"><input type="hidden" name="csrf" value="abc123"><input type="hidden" name="redirect" value="/home">' + btn('Done') + '</form>' },
  u2GiftCardHash:      { held: false, act: 'submit', html: '<form id="f"><input type="text" name="f1" placeholder="Gift card #">' + btn('Done') + '</form>' },
  u2MultiSelectPlain:  { held: false, act: 'submit', html: '<form id="f"><select name="s" multiple><option value="a" selected>a</option><option value="4111111111111111">b</option></select>' + btn('Done') + '</form>' },
  u2SubmitterPlainName: { held: false, act: 'submit', html: '<form id="f"><input type="text" name="nick">' + btn('Done', ' name="action" value="save"') + '</form>' },
  u2LabelledByPlain:   { held: false, act: 'submit', html: '<form id="f"><span id="lb1">Your nickname</span><input type="text" name="f1" aria-labelledby="lb1">' + btn('Done') + '</form>' },
  u2DisabledHiddenCard: { held: false, act: 'submit', html: '<form id="f"><input type="hidden" name="cardnumber" value="1" disabled>' + btn('Done') + '</form>' },
  u2UncheckedBoxValue: { held: false, act: 'submit', html: '<form id="f"><input type="checkbox" name="c" value="4111111111111111">' + btn('Done') + '</form>' }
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
