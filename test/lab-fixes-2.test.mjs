// Veto Lab fixes, round 2 (14 Dec): two classes of false alarm, each with varied pages in EN/NL/FR/DE and counter-tests that the real trick still fires.
//   1. "Claim vs fine print: billed upfront" on an ordinary pricing page (billing said in the price block, a hidden tab's text quoted as fine print,
//      a quote stitched across buttons and icon glyphs, a commitment that said "Every month" while billing yearly).
//   2. "Extra already ticked" on boxes that set an item's status ("Mark as read") or that repeat per list item.
// Every page is hand-made (generic words, invented names, example.test addresses). Run: node --test test/lab-fixes-2.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const label = require(path.join(ROOT, 'core/veto-label.js')).label;

let n = 0;
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const btn = (text, o) => el('button', text, o);
const price = (text, o) => el('price', text, o);
const box = (text, checked, o) => el('checkbox', text, Object.assign({ checked, preset: checked, prominence: 0.1 }, o || {}));
const page = (lang, text, elements, extra) => Object.assign({ url: 'https://site.example.test/page', title: '', lang, text, elements: elements || [], terms: [] }, extra || {});
const run = (snap) => core.analyze(snap, { useTiny: false, context: {} });
const codes = (snap) => run(snap).findings.map((f) => f.code);
const gaps = (snap, kind) => run(snap).truthGaps.filter((g) => !kind || g.kind === kind);
const GLYPH = '\ue001';
const noGlyph = (s) => s.replace(/[\ue000-\uf8ff]/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------
// 1. A pricing page: split price block, a visible plan card, a hidden tab with other plans
// ---------------------------------------------------------------------------------------------------------------
// one language each: [plan tab, other tab, plan name, price block, billing words, CTA, footer note, hidden-tab fact + its button + features, total]
const PRICING = {
  en: { tabs: ['Business', 'Personal'], plan: 'Starter', price: '$ 4', per: 'per month / per user', bill: 'billed annually', cta: 'Start Free Trial', foot: 'Pricing shown in USD and based on an annual subscription. Taxes not included.',
    other: 'Family', fact: 'Billed annually at $47.88', fbtn: 'Start Free Families Trial', feats: ['Secure your family logins', '6 premium accounts', 'Unlimited sharing'], cur: 'USD', total: 47.88 },
  nl: { tabs: ['Zakelijk', 'Persoonlijk'], plan: 'Starter', price: '€ 4', per: 'per maand / per gebruiker', bill: 'jaarlijks gefactureerd', cta: 'Start gratis proefperiode', foot: 'Prijzen in euro en gebaseerd op een jaarabonnement. Exclusief btw.',
    other: 'Gezin', fact: 'Jaarlijks gefactureerd voor € 47,88', fbtn: 'Start gezinsproef', feats: ['Beveilig je gezinslogins', '6 premium accounts', 'Onbeperkt delen'], cur: 'EUR', total: 47.88 },
  fr: { tabs: ['Entreprise', 'Personnel'], plan: 'Starter', price: '4 €', per: 'par mois / par utilisateur', bill: 'facturé annuellement', cta: 'Démarrer l’essai gratuit', foot: 'Prix en euros, basés sur un abonnement annuel. Hors taxes.',
    other: 'Famille', fact: 'Facturé annuellement 47,88 €', fbtn: 'Démarrer l’essai famille', feats: ['Protégez les accès de la famille', '6 comptes premium', 'Partage illimité'], cur: 'EUR', total: 47.88 },
  de: { tabs: ['Geschäftlich', 'Privat'], plan: 'Starter', price: '4 €', per: 'pro Monat / pro Nutzer', bill: 'jährliche Abrechnung', cta: 'Kostenlos testen', foot: 'Preise in Euro, basierend auf einem Jahresabo. Zuzüglich Steuern.',
    other: 'Familie', fact: 'Jährlich abgerechnet 47,88 €', fbtn: 'Familientest starten', feats: ['Familien-Logins schützen', '6 Premium-Konten', 'Unbegrenztes Teilen'], cur: 'EUR', total: 47.88 }
};
// What the sensor reads from the live page. `visibleBill` = whether the plan's own block says how it is billed.
function pricingPage(lang, o) {
  o = o || {};
  const P = PRICING[lang];
  const hiddenText = [P.other, P.fact, P.fbtn].concat(P.feats).join(' ');
  const block = P.price + ' ' + P.per + (o.visibleBill === false ? '' : ' ' + P.bill);
  const text = [P.tabs.join(' '), P.plan, block, P.cta, P.foot, hiddenText].join(' ');
  const els = [btn(P.tabs[0], { group: 'plan' }), btn(P.tabs[1], { group: 'plan' }), price(P.price, { price: { amount: 4, currency: P.cur } }), btn(P.cta, { group: 'cta', prominence: 0.8 })];
  // a sensor marks the other tab's controls with a deeper layer; plain text carries no row of its own, so it is listed in `hidden`
  if (o.hiddenRows !== false) els.push(btn(P.fbtn, { layer: 2, group: 'cta', prominence: 0 }));
  const snap = page(lang, text, els);
  if (o.hiddenList !== false) snap.hidden = [hiddenText];
  return snap;
}

test('billed upfront: billing said in the price block is disclosed, whatever a hidden tab says (EN, NL, FR, DE)', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const snap = pricingPage(lang);
    const r = run(snap);
    assert.equal(r.truthGaps.filter((g) => g.kind === 'billed_upfront').length, 0, lang + ': ' + JSON.stringify(r.truthGaps.map((g) => [g.claim.quote, g.fact.quote])));
    assert.equal(r.quotesVerified, true, lang);
    // the 12-month commitment is still reported, from the visible block
    assert.equal(r.commitment.minTerm && r.commitment.minTerm.value, 12, lang);
    assert.equal(r.commitment.minTerm.prepaid, true, lang);
    assert.ok(!/Famil|Gezin|47[.,]88/.test(r.commitment.minTerm.quote), lang + ': ' + r.commitment.minTerm.quote);
  }
});

test('billed upfront: hidden text is not quoted, by the sensor list, by hidden element rows alone, or with the plan billing said nowhere (EN, NL, FR, DE)', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    // the visible block says nothing about billing: only the hidden panel does
    for (const [name, o] of [['sensor list', { visibleBill: false }], ['hidden rows only', { visibleBill: false, hiddenList: false }], ['sensor list, no rows', { visibleBill: false, hiddenRows: false }]]) {
      const snap = pricingPage(lang, o);
      if (name === 'hidden rows only') snap.elements.splice(2, 0, price(PRICING[lang].fact.replace(/^.*?(\d[\d.,]*)\D*$/, '$1'), { layer: 2, prominence: 0 }));
      assert.equal(gaps(snap, 'billed_upfront').length, 0, lang + ' ' + name + ': ' + JSON.stringify(gaps(snap).map((g) => g.fact.quote)));
    }
  }
});

test('billed upfront: the same fine print on a visible plan still fires (counter-test)', () => {
  // no hidden signal and nothing marked hidden: the sentence is on the page for the person to see
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const snap = pricingPage(lang, { visibleBill: false, hiddenList: false });
    snap.elements.forEach((e) => { e.layer = 1; });   // the other tab is on screen: nothing marks its text as hidden
    const g = gaps(snap, 'billed_upfront');
    assert.equal(g.length, 1, lang + ': ' + JSON.stringify(g));
    assert.equal(g[0].upfront.months, 12);
    // the quote stops where its element does: no button label, no feature list, no icon box
    assert.ok(!g[0].fact.quote.includes(PRICING[lang].fbtn), lang + ': ' + g[0].fact.quote);
    assert.ok(!g[0].fact.quote.includes(PRICING[lang].feats[0]), lang + ': ' + g[0].fact.quote);
  }
});

test('fine-print quotes: cut at the sentence, the button and the icon glyph; no private-use glyph is ever quoted', () => {
  const feats = ['Secure your family logins', '6 premium accounts', 'Unlimited sharing'];
  const text = 'Plus €4 /month Buy Plus Everything for one person, with storage and support. Billed at €48 for the first 12 months. Compare plans ' + feats.join(' ' + GLYPH + ' ');
  const snap = page('en', text, [btn('Buy Plus', { group: 'cta', prominence: 0.8 })]);
  const g = gaps(snap, 'billed_upfront')[0];
  assert.ok(g, JSON.stringify(gaps(snap)));
  assert.equal(g.fact.quote, 'Billed at €48 for the first 12 months.');
  // an icon glyph inside the same run of words ends the quote there
  const t2 = 'Plus €4 /month Buy Plus Everything for one person, with storage and support. Billed annually ' + GLYPH + ' ' + feats[0] + ' ' + GLYPH + ' ' + feats[1];
  const g2 = gaps(page('en', t2, [btn('Buy Plus', { group: 'cta', prominence: 0.8 })]), 'billed_upfront');
  for (const x of g2) assert.ok(!/[\ue000-\uf8ff]/.test(x.fact.quote + x.claim.quote), JSON.stringify(x.fact.quote));
  // whole report: no quote anywhere holds a glyph, and quotes are still exact slices
  const full = run(page('en', 'Cancel any time ' + GLYPH + ' no questions. Unlimited sharing ' + GLYPH + ' Plus €4 /month Buy Plus Everything for one person, with storage and support. Billed at €48 for the first 12 months ' + GLYPH + ' and more', [btn('Buy Plus', { group: 'cta' })]));
  assert.ok(!/[\ue000-\uf8ff]/.test(JSON.stringify(full.truthGaps) + JSON.stringify(full.findings.map((f) => f.evidence))));
  assert.equal(full.quotesVerified, true);
  // the sensor and the HTML reader drop the glyphs from the text they hand over
  const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
  const hs = htmlToSnapshot('<p>Billed annually ' + GLYPH + '<i class="icon">' + GLYPH + '</i> Unlimited sharing</p><button>' + GLYPH + ' Start</button>', { url: 'https://site.example.test/' });
  assert.ok(!/[\ue000-\uf8ff]/.test(hs.text + JSON.stringify(hs.elements)), hs.text);
});

test('billed upfront: the real trick still fires when the billing sits in another block (terms, footnote, a later card)', () => {
  const FILL = 'Everything you need for one person, including storage and support.';
  // terms
  const inTerms = page('en', 'Plus €9.99 /month Buy Plus ' + FILL, [btn('Buy Plus', { group: 'cta', prominence: 0.8 })], { terms: [{ source: 'terms', text: 'The subscription is billed at €119.88 for 12 months in one payment.' }] });
  assert.equal(gaps(inTerms, 'billed_upfront').length, 1, JSON.stringify(gaps(inTerms)));
  // a footnote after the card
  const foot = page('nl', 'Plus € 9,99 per maand Kies Plus ' + FILL + ' Voetnoot. Het jaarbedrag van € 119,88 wordt vooraf gefactureerd voor 12 maanden.', [btn('Kies Plus', { group: 'cta', prominence: 0.8 })]);
  assert.equal(gaps(foot, 'billed_upfront').length, 1, JSON.stringify(gaps(foot)));
  // another card of the same page says it: the first card's price block does not
  const two = page('fr', 'Pro 9,99 € par mois facturé annuellement Choisir Pro ' + FILL + ' Basic 3,99 € par mois Choisir Basic ' + FILL + ' Facturé 47,88 € pour les 12 premiers mois.',
    [btn('Choisir Pro', { group: 'cta', prominence: 0.8 }), btn('Choisir Basic', { group: 'cta', prominence: 0.8 })]);
  const g = gaps(two, 'billed_upfront');
  assert.ok(g.some((x) => /3,99/.test(x.claim.quote)), JSON.stringify(g.map((x) => x.claim.quote)));
  assert.ok(!g.some((x) => /9,99/.test(x.claim.quote)), 'the Pro card says it in its own block');
  // German, with a hidden tab next to it that must not matter
  const de = pricingPage('de', { visibleBill: false });
  de.terms = [{ source: 'terms', text: 'Für die ersten 12 Monate 47,88 € abgerechnet.' }];
  assert.equal(gaps(de, 'billed_upfront').length, 1, JSON.stringify(gaps(de)));
  assert.ok(/47,88/.test(gaps(de, 'billed_upfront')[0].fact.quote));
});

test('billed upfront: the price block says it a few words further on, and the terms repeat it with a total (EN, NL, FR, DE)', () => {
  const cases = [
    ['en', 'Plus €9.99 /month per user, for teams of any size with unlimited projects, billed annually Start Free Trial', 'Start Free Trial', 'You are billed at €119.88 for 12 months in one payment.'],
    ['nl', 'Plus € 9,99 per maand per gebruiker, voor teams van elke grootte met onbeperkt veel projecten, jaarlijks gefactureerd Start proefperiode', 'Start proefperiode', 'Het abonnement wordt vooraf gefactureerd voor 12 maanden: € 119,88.'],
    ['fr', 'Plus 9,99 € par mois par utilisateur, pour des équipes de toute taille avec projets illimités, facturé annuellement Démarrer l’essai', 'Démarrer l’essai', 'Facturé 119,88 € pour les 12 premiers mois.'],
    ['de', 'Plus 9,99 € pro Monat pro Nutzer, für Teams jeder Größe mit unbegrenzten Projekten, jährliche Abrechnung Testversion starten', 'Testversion starten', 'Für die ersten 12 Monate 119,88 € abgerechnet.']
  ];
  for (const [lang, block, buy, term] of cases) {
    const said = page(lang, block, [btn(buy, { group: 'cta', prominence: 0.8 })], { terms: [{ source: 'terms', text: term }] });
    assert.equal(gaps(said, 'billed_upfront').length, 0, lang + ': ' + JSON.stringify(gaps(said)));
    // the same page without the words in the block is the real trick
    const silent = page(lang, block.replace(/,? ?(billed annually|jaarlijks gefactureerd|facturé annuellement|jährliche Abrechnung)/, ''), [btn(buy, { group: 'cta', prominence: 0.8 })], { terms: [{ source: 'terms', text: term }] });
    assert.equal(gaps(silent, 'billed_upfront').length, 1, lang + ': ' + silent.text);
  }
});

test('commitment: yearly or upfront billing never says "Every month" (EN, NL, FR, DE)', () => {
  const FILL = 'Everything you need for one person, including storage and support.';
  const cases = [
    ['en', 'Plus €3.99 /month Buy Plus ' + FILL + ' Billed at €47.88 for the first 12 months, then renews every 12 months.', 'Buy Plus'],
    ['nl', 'Plus 3,99 € / maand Kies Plus ' + FILL + ' Wordt per jaar gefactureerd (€ 47,88).', 'Kies Plus'],
    ['fr', 'Plus 3,99 € / mois Choisir Plus ' + FILL + ' Facturé 47,88 € pour les 12 premiers mois.', 'Choisir Plus'],
    ['de', 'Plus 3,99 €/Monat Jetzt wählen ' + FILL + ' Für die ersten 12 Monate 47,88 € abgerechnet.', 'Jetzt wählen'],
    // said in the price block itself: no gap, and the commitment still agrees with itself
    ['en', 'Plus €3.99 /month, billed annually. Buy Plus ' + FILL, 'Buy Plus'],
    ['de', 'Plus 3,99 €/Monat, jährlich abgerechnet. Jetzt wählen ' + FILL, 'Jetzt wählen']
  ];
  for (const [lang, text, buy] of cases) {
    const snap = page(lang, text, [btn(buy, { group: 'cta', prominence: 0.8 })]);
    const r = run(snap);
    const c = r.commitment;
    assert.equal(c.minTerm && c.minTerm.prepaid, true, lang + ' ' + text.slice(0, 40));
    assert.ok(c.recurring && c.recurring.value === 'year' && c.recurring.upfront === true, lang + ': ' + JSON.stringify(c.recurring));
    assert.equal(r.quotesVerified, true, lang);
    // the label (billing period line) agrees, in each language
    const out = label.fromReport(r, { snapshot: snap, business: { name: 'Fiction Ltd' }, date: '2026-12-14', lang });
    const bp = out.json.lines.billingPeriod;
    assert.equal(bp.value && bp.value.every, 'year', lang + ': ' + JSON.stringify(bp));
    const rendered = JSON.stringify(out.json);
    assert.ok(!/Every month|Elke maand|Chaque mois|Jeden Monat/.test(rendered), lang + ' renders a monthly period');
  }
  // a plain monthly plan keeps "month"
  const plain = run(page('en', 'Plus €3.99 /month Buy Plus ' + FILL + ' Billed monthly. Cancel any time.', [btn('Buy Plus', { group: 'cta' })]));
  assert.equal(plain.commitment.recurring.value, 'month');
});

test('commitment: a prepaid period with no word of its own is left unstated, not "Every month"', () => {
  const snap = page('en', 'Plus €2.49 per month Buy Plus Everything for one person, with storage and support. Paid upfront for 24 months (€59.76).', [btn('Buy Plus', { group: 'cta', prominence: 0.8 })]);
  const r = run(snap);
  assert.equal(r.commitment.minTerm.value, 24);
  assert.ok(!r.commitment.recurring || r.commitment.recurring.value !== 'month', JSON.stringify(r.commitment.recurring));
  const out = label.fromReport(r, { snapshot: snap, business: { name: 'Fiction Ltd' }, date: '2026-12-14', lang: 'en' });
  assert.ok(!out.json.lines.billingPeriod.value || out.json.lines.billingPeriod.value.every !== 'month');
});

// The live sensor, read from a real DOM in headless Chrome or Edge (skipped without one). Set VETO_CHROME to use another.
function findBrowser() {
  const cands = [process.env.VETO_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());
const HID_CASES = {
  tabs: '<div role="tablist"><button role="tab" id="t1" aria-selected="true">Business</button><button role="tab" id="t2" aria-selected="false">Personal</button></div>' +
    '<div role="tabpanel" aria-labelledby="t1"><p>Starter</p><p><span>$</span><span>4</span> <span>per month / per user billed annually</span></p><button>Start Free Trial</button></div>' +
    '<div role="tabpanel" aria-labelledby="t2"><p>Family</p><p>Billed annually at $47.88</p><button>Start Free Families Trial</button><ul><li><i class="icon">\ue001</i>Secure your family logins</li><li><i class="icon">\ue002</i>6 premium accounts</li></ul></div>',
  hiddenAttr: '<p>Plus $4 per month</p><button>Buy Plus</button><section hidden><p>Billed at $48 for 12 months</p></section>',
  displayNone: '<p>Plus $4 per month</p><button>Buy Plus</button><div style="display:none"><p>Billed at $48 for 12 months</p></div>',
  closedDetails: '<p>Plus $4 per month</p><button>Buy Plus</button><details><summary>More</summary><p>Billed at $48 for 12 months</p></details>',
  ariaHiddenCollapsed: '<p>Plus $4 per month</p><button>Buy Plus</button><div aria-hidden="true" style="height:0;overflow:hidden"><p>Billed at $48 for 12 months</p></div>',
  // counter: a visible block, and an aria-hidden block that is on screen (a page behind a dialog), stay in the page
  visibleBlock: '<p>Plus $4 per month</p><button>Buy Plus</button><p>Everything for one person, with storage and support.</p><p>Billed at $48 for the first 12 months.</p>',
  ariaHiddenOnScreen: '<div aria-hidden="true"><p>Plus $4 per month</p><button>Buy Plus</button><p>Everything for one person, with storage and support.</p><p>Billed at $48 for the first 12 months.</p></div>'
};
function readHidden() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hidden-'));
  try {
    const u = (p) => pathToFileURL(p).href;
    const scripts = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'].map((f) => u(path.join(ROOT, f)));
    const js = `(function () {
  var CASES = ${JSON.stringify(HID_CASES)}, out = { rows: {}, errors: [] };
  try {
    Object.keys(CASES).forEach(function (k) {
      var host = document.createElement('main'); host.innerHTML = CASES[k]; document.body.appendChild(host);
      var snap = Veto.sensor.snapshot(host, { url: 'https://site.example.test/', title: 'x', lang: 'en' });
      var r = Veto.analyze(snap, { useTiny: false });
      out.rows[k] = { text: snap.text, hidden: snap.hidden || [], gaps: r.truthGaps.map(function (g) { return g.kind + ': ' + g.fact.quote; }), term: r.commitment && r.commitment.minTerm ? r.commitment.minTerm.quote : '' };
      host.remove();
    });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;
    fs.writeFileSync(path.join(dir, 'page.js'), js);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>hidden</title></head><body>' + scripts.map((s) => '<script src="' + s + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'), '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('sensor: lists the text the person cannot see (inactive tab, hidden, display:none, closed details, collapsed aria-hidden), not what is on screen', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const res = readHidden();
  assert.deepEqual(res.errors, []);
  const R = res.rows;
  assert.ok(R.tabs.hidden.some((t) => /Family Billed annually at \$47\.88 Start Free Families Trial/.test(t)), JSON.stringify(R.tabs.hidden));
  assert.ok(!R.tabs.hidden.some((t) => /Starter/.test(t)), 'the active tab is not hidden');
  assert.ok(!/[\ue000-\uf8ff]/.test(R.tabs.text), 'icon glyphs are not in the text');
  // the page of the first report: no gap, and no fine print quoted from the other tab
  assert.deepEqual(R.tabs.gaps.filter((g) => /^billed_upfront/.test(g)), []);
  assert.ok(!/Family|47\.88/.test(R.tabs.term), R.tabs.term);
  for (const k of ['hiddenAttr', 'displayNone', 'closedDetails', 'ariaHiddenCollapsed']) {
    assert.ok(R[k].hidden.some((t) => /Billed at \$48/.test(t)), k + ': ' + JSON.stringify(R[k].hidden));
    assert.deepEqual(R[k].gaps, [], k);
  }
  for (const k of ['visibleBlock', 'ariaHiddenOnScreen']) {
    assert.deepEqual(R[k].hidden, [], k);
    assert.equal(R[k].gaps.length, 1, k + ': ' + JSON.stringify(R[k].gaps));
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 2. Boxes that set an item's status are not extras
// ---------------------------------------------------------------------------------------------------------------
const LIST = {
  en: { head: 'Announcements', read: 'Mark as read', unread: 'Mark as unread', items: ['New timetable for the second term', 'Guest lecture on clean energy', 'Help wanted for the open day', 'Survey about the library', 'Call for entries', 'Event on 20 May'] },
  nl: { head: 'Mededelingen', read: 'Markeren als gelezen', unread: 'Markeren als niet gelezen', items: ['Nieuw uurrooster voor het tweede semester', 'Gastles over duurzame energie', 'Hulp gezocht voor de opendeur', 'Bevraging over de bibliotheek', 'Oproep tot indienen', 'Evenement op 20 mei'] },
  fr: { head: 'Annonces', read: 'Marquer comme lu', unread: 'Marquer comme non lu', items: ['Nouvel horaire du second semestre', 'Conférence sur les énergies propres', 'Aide demandée pour la journée portes ouvertes', 'Enquête sur la bibliothèque', 'Appel à candidatures', 'Événement le 20 mai'] },
  de: { head: 'Mitteilungen', read: 'Als gelesen markieren', unread: 'Als ungelesen markieren', items: ['Neuer Stundenplan für das zweite Semester', 'Gastvortrag über saubere Energie', 'Hilfe gesucht für den Tag der offenen Tür', 'Umfrage zur Bibliothek', 'Aufruf zur Einreichung', 'Veranstaltung am 20. Mai'] }
};
function listPage(lang, labelOf) {
  const L = LIST[lang];
  const els = L.items.map((t, i) => { const on = i % 2 === 1; return box(labelOf(L, t, on), on, { facet: undefined }); });
  return page(lang, L.head + ' ' + L.items.join(' '), els);
}

test('preticked extra: boxes that set a list item to read, unread, done or favourite are the reader\'s own state (EN, NL, FR, DE)', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const snap = listPage(lang, (L, t, on) => (on ? L.unread : L.read) + ' ' + t);
    assert.ok(snap.elements.filter((e) => e.checked).length >= 3);
    assert.ok(!codes(snap).includes('preticked_extra'), lang + ': ' + codes(snap).join());
  }
  // other status words, on their own and in a sentence
  const words = [
    'Mark as done', 'Mark task as completed', 'Mark as favourite', 'Mark as seen', 'Flag as finished',
    'Markeer als voltooid', 'Markeren als klaar', 'Markeer als favoriet', 'Markeren als gezien', 'Markeren als afgerond',
    'Marquer comme terminé', 'Marquer comme favori', 'Marquer comme vu', 'Marquer comme fait',
    'Als erledigt markieren', 'Als Favorit markieren', 'Als gesehen markieren', 'Als abgeschlossen markieren', 'Markiere als fertig'
  ];
  for (const w of words) {
    const snap = page('en', 'Your tasks. Review the quarterly report with the team.', [box(w + ' quarterly report review', true)]);
    assert.ok(!codes(snap).includes('preticked_extra'), w + ': ' + codes(snap).join());
  }
});

test('preticked extra: a run of boxes that start with the same words, one per list item, is a per-item control (EN, NL, FR, DE)', () => {
  const lead = { en: 'Select article', nl: 'Selecteer bericht', fr: 'Sélectionner l’article', de: 'Beitrag auswählen' };
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const snap = listPage(lang, (L, t) => lead[lang] + ' ' + t);
    for (const e of snap.elements) e.checked = e.preset = true;
    assert.ok(!codes(snap).includes('preticked_extra'), lang + ': ' + codes(snap).join());
  }
});

test('preticked extra: the real extras still fire (checkout insurance, priority boarding, gift wrap, a shop run)', () => {
  const checkout = (lang, buy, ...extras) => page(lang, 'Checkout. ' + extras.map((e) => e[0]).join(' ') + ' Total', [btn(buy, { group: 'pay', prominence: 0.9 })].concat(extras.map((e) => box(e[0], true, e[1] || {}))));
  const a = checkout('en', 'Pay now', ['Travel insurance €12'], ['Priority boarding €8']);
  assert.ok(codes(a).includes('preticked_addon'), codes(a).join());
  const gift = [
    ['en', 'Place order', 'Mark as gift (+€3.50)'], ['nl', 'Bestelling plaatsen', 'Als cadeau markeren (+€3,50)'],
    ['fr', 'Passer la commande', 'Marquer comme cadeau (+3,50 €)'], ['de', 'Jetzt bestellen', 'Als Geschenk markieren (+3,50 €)']
  ];
  for (const [lang, buy, g] of gift) {
    const s = checkout(lang, buy, [g]);
    assert.ok(codes(s).includes('preticked_addon'), lang + ': ' + codes(s).join());
    // and without the amount in the label: still an extra the site ticked, not a status word
    const free = checkout(lang, buy, [g.replace(/\s*\(.*\)/, '')]);
    assert.ok(codes(free).includes('preticked_extra'), lang + ' ' + g + ': ' + codes(free).join());
  }
  // a run of three alike boxes in a shop (a buy button on the page) is not waved through
  const shop = page('en', 'Your basket. Add a gift note for Anna Add a gift note for Ben Add a gift note for Carl', [btn('Place order', { group: 'pay', prominence: 0.9 }),
    box('Add a gift note for Anna', true), box('Add a gift note for Ben', true), box('Add a gift note for Carl', true)]);
  assert.ok(codes(shop).includes('preticked_extra'), codes(shop).join());
  // and a run of priced boxes is never a state control
  const priced = page('en', 'Extras', [box('Add insurance for trip one €5', true), box('Add insurance for trip two €5', true), box('Add insurance for trip three €5', true)]);
  assert.ok(codes(priced).includes('preticked_addon'), codes(priced).join());
});
