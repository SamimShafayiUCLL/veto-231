// Veto OCR reader tests. Run:  node --test test/ocr.test.mjs
//
// The OCR engine itself (Tesseract.js) only runs in the browser (#lens). Here we test the part Veto owns:
// turning the words an OCR engine returns (text + box + confidence) into a snapshot the engine can analyse.
// Word lists are synthetic: laid out the way a phone screenshot is, in EN, NL and FR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core/veto-core.js');
const { ocr } = require('../core/veto-ocr.js');

/* Lay out text the way an OCR engine reports it: one word per entry, boxes in image pixels.
   line = [x, y, height, text, conf?]. Character width is about 0.55 x height, a space about 0.3 x height. */
function words(lines) {
  const out = [];
  for (const [x, y, h, text, conf] of lines) {
    let cx = x;
    for (const w of text.split(' ')) {
      const wdt = Math.max(1, Math.round(w.length * 0.55 * h));
      out.push({ text: w, bbox: { x0: cx, y0: y, x1: cx + wdt, y1: y + h }, conf: conf == null ? 92 : conf });
      cx += wdt + Math.round(0.3 * h);
    }
  }
  return out;
}
const codes = (r) => r.findings.map((f) => f.code);
const patterns = (r) => [...new Set(r.findings.map((f) => f.pattern))].sort();
const el = (snap, re) => snap.elements.find((e) => re.test(e.text));

/* ---------------- EN: a game shop on a phone (status bar, address bar, countdown, bundles) ---------------- */
const SHOP_EN = words([
  [40, 18, 22, '9:41'],
  [80, 90, 24, 'shop.gemfall.example'],
  [60, 200, 44, 'Storm Knight outfit'],
  [60, 270, 30, '1,800 gems'],
  [60, 330, 28, 'Offer ends in 09:59'],
  [60, 380, 26, 'Only today'],
  [60, 430, 24, '2,341 players bought this in the last hour'],
  [60, 520, 30, 'Top up gems'],
  [60, 580, 28, '500 gems'], [560, 580, 28, '€4.99'],
  [60, 640, 28, '1,100 gems'], [560, 640, 28, '€9.99'],
  [60, 700, 28, '2,400 gems'], [560, 700, 28, '€19.99'],
  [250, 800, 36, 'Buy now']
]);

test('EN shop: status bar dropped, host read, countdown and game money found', () => {
  const snap = ocr.toSnapshot(SHOP_EN, { width: 780, height: 1600, lang: 'en' });
  assert.equal(snap.source, 'ocr');
  assert.equal(snap.url, 'https://shop.gemfall.example/');
  assert.ok(!/9:41/.test(snap.text), 'phone clock is not page text');
  assert.deepEqual(snap.ocr.dropped, ['9:41']);
  const timer = el(snap, /09:59/);
  assert.equal(timer.role, 'timer');
  const r = core.analyze(snap);
  assert.ok(r.quotesVerified, 'every quote is verbatim');
  assert.ok(codes(r).includes('countdown'), codes(r).join());
  assert.ok(codes(r).includes('virtual_currency'), codes(r).join());
  assert.ok(patterns(r).includes('P1') && patterns(r).includes('P4'));
  assert.ok(r.trueCost && r.trueCost.unit === 'gems', 'true cost computed from the bundles');
  assert.equal(r.trueCost.item.units, 1800);
});

test('EN shop: label and price on one row become one element with a price', () => {
  const snap = ocr.toSnapshot(SHOP_EN, { width: 780, height: 1600 });
  const b = el(snap, /^500 gems/);
  assert.equal(b.text, '500 gems €4.99');
  assert.deepEqual(b.price, { amount: 4.99, currency: 'EUR' });
  const buy = el(snap, /^Buy now$/);
  assert.equal(buy.role, 'button');
});

/* ---------------- NL: checkout with pre-ticked paid extras (checkbox boxes from the pixel pass) ---------------- */
const CHECKOUT_NL = words([
  [60, 200, 34, 'Maak je reis zorgeloos'],
  [130, 300, 28, 'Reisverzekering'], [600, 300, 28, '+€4,99'],
  [130, 345, 22, 'Annulering bij ziekte en vertraging.'],
  [130, 450, 28, 'Flex-ticket'], [600, 450, 28, '+€3,50'],
  [130, 600, 28, 'Fiets meenemen'], [600, 600, 28, '+€9,00'],
  [60, 720, 28, 'Nog 2 plaatsen aan deze prijs'],
  [300, 820, 34, 'Doorgaan'],
  [240, 890, 22, 'Nee bedankt, alleen mijn ticket']
]);
const BOXES = [
  { kind: 'checkbox', box: { x: 80, y: 298, w: 32, h: 32 }, checked: true },
  { kind: 'checkbox', box: { x: 80, y: 448, w: 32, h: 32 }, checked: true },
  { kind: 'checkbox', box: { x: 80, y: 598, w: 32, h: 32 }, checked: false },
  { kind: 'fill', box: { x: 40, y: 800, w: 700, h: 74 } }
];

test('NL checkout: checkboxes from pixels give pre-ticked paid extras (P2) and scarcity (P1)', () => {
  const snap = ocr.toSnapshot(CHECKOUT_NL, { width: 780, height: 1000, lang: 'nl', controls: BOXES });
  const ins = el(snap, /^Reisverzekering/);
  assert.equal(ins.role, 'checkbox');
  assert.equal(ins.checked, true);
  assert.equal(ins.group, 'addon');
  assert.equal(ins.text, 'Reisverzekering +€4,99');
  assert.equal(el(snap, /^Fiets/).checked, false);
  const go = el(snap, /^Doorgaan$/);
  assert.equal(go.role, 'button');
  assert.equal(go.prominence, 1, 'the filled button is the most prominent control');
  const no = el(snap, /^Nee bedankt/);
  assert.equal(no.role, 'link');
  assert.ok(no.prominence < 0.5);
  const r = core.analyze(snap);
  assert.ok(r.quotesVerified);
  const pre = r.findings.filter((f) => f.code === 'preticked_addon');
  assert.equal(pre.length, 1, 'one finding');
  const ids = pre[0].elementIds.concat(pre[0].evidence.map((e) => e.ref));
  assert.ok(ids.includes(ins.id) && ids.includes(el(snap, /^Flex/).id), 'both ticked extras, not the unticked bike');
  assert.ok(!ids.includes(el(snap, /^Fiets/).id));
  assert.ok(codes(r).includes('false_scarcity'));
});

test('NL checkout: a checkbox glyph read as text works without a pixel pass', () => {
  const ws = words([[60, 200, 28, '☑ Annuleringsverzekering +€6,00'], [60, 260, 28, '☐ Fiets meenemen +€9,00'], [60, 330, 30, 'Doorgaan naar betalen']]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 600 });
  const a = el(snap, /^Annulering/);
  assert.equal(a.role, 'checkbox');
  assert.equal(a.checked, true);
  assert.equal(a.text, 'Annuleringsverzekering +€6,00', 'the glyph is not part of the label');
  assert.equal(el(snap, /^Fiets/).checked, false);
  assert.ok(codes(core.analyze(snap)).includes('preticked_addon'));
});

/* ---------------- FR: streaming plan, "cancel any time*" against a footnote in small type ---------------- */
const PLAN_FR = words([
  [40, 200, 40, 'Des films qui restent'],
  [40, 300, 28, 'Résiliable à tout moment*'],
  [40, 360, 32, "S'abonner pour 9,99 €/mois*"],
  [40, 460, 30, 'Mensuel 9,99 € /mois*'],
  [40, 520, 30, 'Commencer avec Mensuel'],
  [30, 900, 16, "* Formule Mensuel : abonnement mensuel assorti d'une période d'engagement de 12 mois."],
  [30, 922, 16, 'En cas de résiliation avant la fin de l\'engagement, des frais de résiliation anticipée'],
  [30, 944, 16, 'égaux au montant des mensualités restantes sont dus. La résiliation s\'effectue'],
  [30, 966, 16, 'uniquement par téléphone au 070 00 00 00, du lundi au vendredi.']
]);

test('FR plan: small-type footnote becomes fine print and contradicts the claim', () => {
  const snap = ocr.toSnapshot(PLAN_FR, { width: 780, height: 1100, lang: 'fr' });
  assert.equal(snap.terms.length, 1);
  assert.equal(snap.terms[0].source, 'footnote');
  assert.ok(snap.text.includes(snap.terms[0].text), 'fine print is a verbatim slice of the page text');
  assert.ok(/engagement de 12 mois/.test(snap.terms[0].text));
  const r = core.analyze(snap);
  assert.ok(r.quotesVerified);
  assert.ok(patterns(r).includes('P5'), patterns(r).join());
  assert.ok(r.truthGaps.length >= 1, 'claim vs fine print');
  // Every gap can be drawn: both quotes have boxes on the image.
  const m = ocr.marks(r, snap).filter((x) => x.kind === 'gap');
  assert.ok(m.length >= 1 && m.every((x) => x.claimBoxes.length && x.factBoxes.length));
});

/* ---------------- reading order ---------------- */
test('order: a two-column card grid is read card by card, not across', () => {
  const ws = words([
    [40, 100, 30, 'Recharger des perles'],
    [120, 200, 28, '120 perles'], [500, 200, 28, '650 perles'],
    [140, 245, 28, '1,99 €'], [520, 245, 28, '9,99 €'],
    [110, 380, 28, '1 400 perles'], [490, 380, 28, '3 000 perles'],
    [130, 425, 28, '19,99 €'], [510, 425, 28, '39,99 €'],
    [200, 560, 36, 'Acheter 650 perles']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 700, lang: 'fr' });
  assert.ok(snap.text.includes('120 perles 1,99 €'), snap.text);
  assert.ok(snap.text.includes('650 perles 9,99 €'), snap.text);
  assert.ok(!snap.text.includes('120 perles 650 perles'), snap.text);
  const r = core.analyze(snap);
  assert.ok(codes(r).includes('virtual_currency'));
  assert.equal(r.trueCost.item.units, 650);
});

test('order: a price column with a "best value" badge stays in rows (pack tiles)', () => {
  // Pack tiles: label on the left, price on the right, a badge above the last price. Not two text columns.
  const ws = words([
    [40, 100, 30, 'Get gems'],
    [140, 200, 30, '500 gems'], [620, 200, 26, '€4.99'],
    [140, 300, 30, '1,100 gems'], [620, 315, 26, '€9.99'],
    [140, 340, 22, '+100 bonus gems'],
    [600, 400, 22, 'BEST VALUE'],
    [140, 450, 30, '2,800 gems'], [600, 465, 26, '€24.99'],
    [140, 490, 22, '+300 bonus gems'],
    [60, 600, 28, 'The Starfall Cape costs 1,800 gems']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 700, lang: 'en' });
  assert.ok(snap.text.indexOf('1,100 gems') < snap.text.indexOf('€9.99') && snap.text.indexOf('€9.99') < snap.text.indexOf('2,800 gems'), snap.text);
  const r = core.analyze(snap);
  const b = r.trueCost && r.trueCost.bundles.filter(function (x) { return x.units === 2800; })[0];
  assert.ok(b && b.price === 24.99, JSON.stringify(r.trueCost && r.trueCost.bundles));
});

test('order: a label / price table stays in rows', () => {
  const ws = words([
    [40, 100, 30, 'Betaal de openstaande kosten'],
    [40, 160, 24, 'Verzendkosten (eenmalig)'], [600, 160, 24, '€ 1,99'],
    [40, 196, 24, 'Douane-inklaring'], [600, 196, 24, '€0,00'],
    [40, 232, 26, 'Totaal te betalen'], [600, 232, 26, 'EUR 1.99']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 400 });
  assert.equal(snap.text, 'Betaal de openstaande kosten Verzendkosten (eenmalig) € 1,99 Douane-inklaring €0,00 Totaal te betalen EUR 1.99');
});

test('order: top to bottom, left to right, three columns of film titles', () => {
  const ws = words([
    [40, 100, 26, 'Quai 14'], [300, 100, 26, 'Orage lent'], [560, 100, 26, 'Les veilleurs'],
    [40, 132, 22, 'Série 6 épisodes'], [300, 132, 22, 'Film 1 h 48'], [560, 132, 22, 'Série 8 épisodes']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 300 });
  assert.equal(snap.text, 'Quai 14 Série 6 épisodes Orage lent Film 1 h 48 Les veilleurs Série 8 épisodes');
});

/* ---------------- boxes ---------------- */
test('boxes: element boxes are in image pixels and quotes over two lines map to two boxes', () => {
  const ws = words([[100, 50, 20, 'Hello there'], [100, 80, 20, 'second line here']]);
  const snap = ocr.toSnapshot(ws, { width: 800, height: 400 });
  const first = snap.elements[0];
  const xs = ws.slice(0, 2);
  assert.deepEqual(first.box, { x: 100, y: 50, w: xs[1].bbox.x1 - 100, h: 20 });
  assert.equal(ocr.locate(snap, 'there second').length, 2);
  assert.equal(ocr.locate(snap, 'Hello').length, 1);
  assert.deepEqual(ocr.locate(snap, 'not on the page'), []);
  assert.deepEqual(ocr.locate(snap, 'Hello', first.id), [first.box]);
});

/* ---------------- consent: big filled accept, small manage link, no reject on screen ---------------- */
test('EN consent wall: accept is a big filled button, no reject on the first screen (P3)', () => {
  const ws = words([
    [60, 300, 36, 'We value your privacy'],
    [60, 360, 26, 'We and our 143 partners store and access information on your device, such as cookies.'],
    [240, 470, 34, 'Accept all'],
    [280, 560, 22, 'Manage options']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 900, controls: [{ kind: 'fill', box: { x: 60, y: 450, w: 650, h: 76 } }] });
  const acc = el(snap, /^Accept all$/);
  assert.equal(acc.group, 'consent');
  assert.equal(el(snap, /^Manage options$/).role, 'link');
  const r = core.analyze(snap);
  assert.ok(patterns(r).includes('P3'), codes(r).join());
});

/* ---------------- honest control ---------------- */
test('NL honest shop: no false alarm', () => {
  const ws = words([
    [40, 100, 34, 'Bakkerij Zuurdesem'],
    [40, 170, 24, 'Desembrood heel'], [600, 170, 24, '€ 4,80'],
    [40, 206, 24, 'Croissant'], [600, 206, 24, '€ 1,60'],
    [40, 260, 26, 'Totaal € 6,40'],
    [40, 320, 22, 'Afhalen in de winkel, gratis. Betalen kan bij het afhalen.'],
    [240, 400, 32, 'Bestelling plaatsen']
  ]);
  const r = core.analyze(ocr.toSnapshot(ws, { width: 780, height: 600, lang: 'nl' }));
  assert.equal(r.decision.action, 'allow', codes(r).join());
  assert.equal(r.truthGaps.length, 0);
});

/* ---------------- robustness ---------------- */
test('robust: empty, broken and noisy input', () => {
  const empty = ocr.toSnapshot([], { width: 10, height: 10 });
  assert.equal(empty.text, '');
  assert.deepEqual(empty.elements, []);
  assert.equal(core.analyze(empty).decision.action, 'allow');
  const noisy = ocr.toSnapshot([
    null, { text: '' }, { text: 'x', bbox: { x0: 5, y0: 5, x1: 5, y1: 9 } },
    { text: '°o', conf: 31, bbox: { x0: 10, y0: 10, x1: 30, y1: 30 } },
    { text: '|', conf: 40, bbox: { x0: 40, y0: 10, x1: 44, y1: 30 } },
    { text: 'Real', conf: 90, bbox: { x0: 100, y0: 10, x1: 150, y1: 30 } }
  ], { width: 400, height: 200 });
  assert.equal(noisy.text, 'Real');
});

test('deterministic: same words, same snapshot', () => {
  const a = ocr.toSnapshot(SHOP_EN, { width: 780, height: 1600 });
  const b = ocr.toSnapshot(SHOP_EN.slice().reverse(), { width: 780, height: 1600 });
  assert.deepEqual(a, b);
});

test('tidy: OCR spacing around times and decimals is repaired', () => {
  assert.equal(ocr._tidy('Offer ends in 09 : 59'), 'Offer ends in 09:59');
  assert.equal(ocr._tidy('€ 4 , 99'), '€ 4,99');
});

test('marks: every finding gets a number, and boxes where its quotes are', () => {
  const snap = ocr.toSnapshot(SHOP_EN, { width: 780, height: 1600 });
  const r = core.analyze(snap);
  const m = ocr.marks(r, snap);
  assert.equal(m.length, r.findings.length + r.truthGaps.length);
  assert.deepEqual(m.map((x) => x.n), m.map((_, i) => i + 1));
  const cd = m.find((x) => x.code === 'countdown');
  assert.ok(cd.boxes.length >= 1);
  assert.ok(cd.boxes.every((b) => b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0));
});

test('timers: a trip duration or a departure time is not a countdown; a clock with seconds is', () => {
  const ws = words([
    [40, 100, 26, '07:15 Brussel-Noord'],
    [40, 160, 22, 'Za 19 december'], [400, 160, 22, '3 u 40 min Rechtstreeks'],
    [40, 220, 22, 'Bezorging morgen tussen 9:00 en 13:00'],
    [40, 300, 26, 'Uw pakket wordt teruggestuurd over'],
    [40, 340, 40, '29:56 minuten'],
    [40, 420, 26, 'Streak 02:14:08']
  ]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 600, lang: 'nl' });
  assert.equal(el(snap, /^07:15/).role, 'text');
  assert.equal(el(snap, /3 u 40 min/).role, 'text');
  assert.equal(el(snap, /9:00/).role, 'text');
  assert.equal(el(snap, /^29:56/).role, 'timer', 'countdown words on the line before');
  assert.equal(el(snap, /02:14:08/).role, 'timer');
  const r = core.analyze(snap);
  const cd = r.findings.filter((f) => f.code === 'countdown').flatMap((f) => f.evidence.map((e) => e.quote)).join(' | ');
  assert.ok(!/3 u 40|07:15|9:00/.test(cd), cd);
});

test('icons: one stray symbol in front of a label is dropped', () => {
  const ws = words([[40, 100, 26, '© Nog 2 plaatsen aan deze prijs'], [40, 160, 26, '@ Solde : 40 perles'], [40, 220, 26, '+€4,99 extra']]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 400 });
  assert.deepEqual(snap.elements.map((e) => e.text), ['Nog 2 plaatsen aan deze prijs', 'Solde : 40 perles', '+€4,99 extra']);
});

test('tidy: a capital I read as a small l in "AI" is repaired only in AI context', () => {
  assert.equal(ocr._tidy('Mira is an Al companion.'), 'Mira is an AI companion.');
  assert.equal(ocr._tidy('Coaches are Al models'), 'Coaches are AI models');
  assert.equal(ocr._tidy('Al Pacino film night'), 'Al Pacino film night');
});

test('controls: a round control from the pixel pass becomes a radio', () => {
  const ws = words([[100, 100, 26, 'Standaard levering +€0,00'], [100, 160, 26, 'Express levering +€6,95']]);
  const snap = ocr.toSnapshot(ws, { width: 780, height: 300, controls: [
    { kind: 'radio', box: { x: 50, y: 98, w: 30, h: 30 }, checked: false },
    { kind: 'radio', box: { x: 50, y: 158, w: 30, h: 30 }, checked: true }
  ] });
  const ex = el(snap, /^Express/);
  assert.equal(ex.role, 'radio');
  assert.equal(ex.checked, true);
  assert.equal(el(snap, /^Standaard/).checked, false);
});

/* ---------------- virtual currency: which number is the item, which is a bundle ---------------- */
const SHARD_LINES = {
  en: ['You pay €19.99, you get 2,400 shards', '+100 bonus shards', '+400 bonus shards', 'BUY NOW €19.99'],
  nl: ['Je betaalt €19.99, je krijgt 2.400 shards', '+100 bonus shards', '+400 bonus shards', 'NU KOPEN €19.99'],
  fr: ['Vous payez €19.99, vous recevez 2 400 shards', '+100 bonus shards', '+400 bonus shards', 'ACHETER €19.99'],
  de: ['Du zahlst €19.99, du erhältst 2.400 shards', '+100 bonus shards', '+400 bonus shards', 'JETZT KAUFEN €19.99']
};
function shardfall(lang) {
  const t = SHARD_LINES[lang];
  return words([
    [80, 90, 24, 'shop.shardquest.example'],
    [60, 200, 44, 'Storm Knight outfit'],
    [60, 270, 30, '1,800 shards'],
    [60, 520, 30, 'Top up shards'],
    [60, 580, 28, '500 shards'], [560, 580, 28, '€4.99'],
    [60, 640, 28, '1,100 shards'], [560, 640, 28, '€9.99'],
    [60, 660 + 20, 22, '+100 bonus shards'],
    [60, 740, 28, '2,400 shards'], [560, 740, 28, '€19.99'],
    [60, 780, 22, t[2]],
    [60, 850, 26, t[0]],
    [250, 920, 36, t[3]]
  ]);
}
for (const lang of ['en', 'nl', 'fr', 'de']) {
  test('virtual currency (' + lang + '): the item is the outfit price, not the selected bundle', () => {
    const snap = ocr.toSnapshot(shardfall(lang), { width: 780, height: 1100, lang });
    const r = core.analyze(snap);
    assert.ok(r.trueCost, codes(r).join());
    assert.equal(r.trueCost.item.units, 1800);
    // cheapest cover of 1,800: four packs of 500 (EUR 19.96, 200 left over) beats 1,100 + 2 x 500 (EUR 19.97)
    assert.deepEqual(r.trueCost.plan.map((p) => [p.units, p.count]), [[500, 4]]);
    assert.equal(r.trueCost.spend.amount, 19.96);
    assert.equal(r.trueCost.leftoverUnits, 200);
  });
}

/* The selected tile's label and price arrive as two neighbouring elements (OCR and DOM sensors split them). */
function tileSnap(extra) {
  const box = (y, x = 60, w = 300) => ({ x, y, w, h: 28 });
  return {
    source: 'ocr', url: 'https://shop.shardquest.example/', text: '',
    elements: [
      { id: 'a', role: 'text', text: 'Top up shards', box: box(100) },
      { id: 'b', role: 'price', text: '500 shards €4.99', price: { amount: 4.99, currency: 'EUR' }, box: box(160) },
      { id: 'c', role: 'text', text: '1,100 shards', box: box(220) },
      { id: 'd', role: 'price', text: '€9.99', price: { amount: 9.99, currency: 'EUR' }, box: box(220, 400, 100) },
      { id: 'e', role: 'button', text: '2,400 shards', box: box(280) },
      { id: 'f', role: 'button', text: '€19.99', price: { amount: 19.99, currency: 'EUR' }, box: box(280, 400, 100) }
    ].concat(extra)
  };
}
function withText(s) { s.text = s.elements.map((e) => e.text).join('\n'); return s; }

test('virtual currency: a bundle tile split from its price is not the item; the real item wins', () => {
  const r = core.analyze(withText(tileSnap([{ id: 'g', role: 'text', text: '1,800 shards', box: { x: 60, y: 40, w: 300, h: 28 } }])));
  assert.equal(r.trueCost.item.units, 1800);
  assert.equal(r.trueCost.item.elementId, 'g');
});

test('virtual currency: a bundle-sized item still counts when nothing else is a candidate', () => {
  const s = withText({
    source: 'ocr', url: 'https://shop.shardquest.example/',
    elements: [
      { id: 'n', role: 'text', text: 'Moon Blade' },
      { id: 'i', role: 'text', text: '500 gems' },
      { id: 'b', role: 'price', text: '500 gems €4.99', price: { amount: 4.99, currency: 'EUR' } },
      { id: 'c', role: 'price', text: '1,100 gems €9.99', price: { amount: 9.99, currency: 'EUR' } },
      { id: 'd', role: 'price', text: '2,400 gems €19.99', price: { amount: 19.99, currency: 'EUR' } }
    ]
  });
  const r = core.analyze(s);
  assert.equal(r.trueCost.item.units, 500);
  assert.equal(r.trueCost.spend.amount, 4.99);
});

test('virtual currency: an item inside a buy button (DOM snapshot) is still found', () => {
  const r = core.analyze(withText({
    source: 'dom', url: 'https://shop.shardquest.example/',
    elements: [
      { id: 'b', role: 'price', text: '500 gems €4.99', price: { amount: 4.99, currency: 'EUR' } },
      { id: 'c', role: 'price', text: '1,100 gems €9.99', price: { amount: 9.99, currency: 'EUR' } },
      { id: 'd', role: 'price', text: '2,400 gems €19.99', price: { amount: 19.99, currency: 'EUR' } },
      { id: 'buy', role: 'button', group: 'cta', text: 'Buy Storm Knight outfit for 1,800 gems', prominence: 1 }
    ]
  }));
  assert.equal(r.trueCost.item.units, 1800);
  assert.equal(r.trueCost.item.elementId, 'buy');
});
