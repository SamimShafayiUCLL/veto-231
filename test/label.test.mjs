// Tests for the Commitment Label (core/veto-label.js) and the fair-by-design summary (app/scan.js kit).
// Run: node --test test/label.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const Veto = {};
for (const f of ['veto-i18n.js', 'veto-tiny-weights.js', 'veto-tiny.js', 'veto-core.js', 'veto-html.js', 'veto-label.js']) {
  const p = path.join(ROOT, 'core', f);
  if (fs.existsSync(p)) Object.assign(Veto, require(p));
}
const kit = require(path.join(ROOT, 'app', 'scan.js'));
globalThis.Veto = globalThis.Veto || {};
for (const f of fs.readdirSync(path.join(ROOT, 'scenes'))) if (f.endsWith('.js')) require(path.join(ROOT, 'scenes', f));
const scenes = globalThis.Veto.scenes || [];
const L = Veto.label;
const DATE = '2026-12-10';

function scene(id) {
  const sc = scenes.find((s) => s.id === id);
  assert.ok(sc, 'scene ' + id);
  const html = sc.html({ lang: sc.lang || 'en' });
  const snap = Veto.htmlToSnapshot(html, { trusted: true, url: 'https://' + sc.domain + '/', title: sc.name });
  const report = Veto.analyze(snap, { useTiny: false });
  return { sc, html, snap, report };
}
function label(id, lang) {
  const s = scene(id);
  const out = L.fromReport(s.report, { snapshot: s.snap, business: { name: s.sc.name }, date: DATE, lang });
  return Object.assign(s, out);
}
function quotesOf(json) {
  const qs = [];
  for (const id of L.LINES) {
    const ln = json.lines[id];
    if (ln.quote) qs.push(ln.quote.quote);
    for (const w of ln.warnings) { if (w.claim) qs.push(w.claim.quote); if (w.fact) qs.push(w.fact.quote); }
  }
  for (const w of json.general) { if (w.claim) qs.push(w.claim.quote); if (w.fact) qs.push(w.fact.quote); }
  return qs;
}
function inSnapshot(snap, q) {
  return snap.text.includes(q) || (snap.terms || []).some((t) => t.text.includes(q)) || (snap.elements || []).some((e) => e.text && e.text.includes(q));
}

test('label module loads with the fixed format', () => {
  assert.equal(typeof L.fromReport, 'function');
  assert.equal(L.SCHEMA, 'veto-commitment-label/0.1');
  assert.deepEqual(L.LINES, ['price', 'billingPeriod', 'minimumTerm', 'noticePeriod', 'earlyCancelFee', 'autoRenew', 'cancel', 'humanContact', 'virtualCurrency']);
  for (const id of L.LINES) for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(L.TEXT.line[id][l], `${id} ${l}`);
});

test('nightreel: the truth gaps surface as warnings on the right lines', () => {
  const { json, snap } = label('nightreel');
  assert.equal(json.schema, 'veto-commitment-label/0.1');
  assert.equal(json.business.name, 'Nightreel+');
  assert.equal(json.business.domain, scenes.find((s) => s.id === 'nightreel').domain);
  assert.equal(json.generated.date, DATE);
  const ln = json.lines;
  assert.equal(ln.price.value.amount, 9.99);
  assert.equal(ln.billingPeriod.value.every, 'month');
  assert.equal(ln.minimumTerm.value.months, 12);
  assert.equal(ln.minimumTerm.finePrintOnly, true, 'the 12 months are only in the fine print');
  assert.equal(ln.noticePeriod.value.days, 30);
  assert.equal(ln.earlyCancelFee.value.applies, true);
  assert.equal(ln.autoRenew.value.renews, true);
  assert.equal(ln.autoRenew.value.periodMonths, 12);
  assert.deepEqual(ln.cancel.value.channels, ['phone']);
  assert.equal(ln.cancel.value.only, true);
  assert.equal(ln.virtualCurrency.status, 'not_applicable');
  const kinds = (id) => ln[id].warnings.map((w) => w.kind);
  assert.deepEqual(kinds('minimumTerm'), ['min_term']);
  assert.deepEqual(kinds('earlyCancelFee'), ['cancel_fee']);
  assert.deepEqual(kinds('autoRenew'), ['auto_renew']);
  assert.deepEqual(kinds('cancel'), ['cancel_channel']);
  assert.equal(json.warnings, 4);
  const w = ln.minimumTerm.warnings[0];
  assert.equal(w.claim.quote, 'Résiliable à tout moment*');
  assert.match(w.fact.quote, /12 mois/);
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(w.text[l], 'warning text in ' + l);
  for (const q of quotesOf(json)) assert.ok(inSnapshot(snap, q), 'verbatim: ' + q);
  assert.match(json.summary.en, /4 warnings/);
  assert.match(json.summary.fr, /4 avertissements/);
});

test('control-library: an honest page gives a clean label with every line it states', () => {
  const { json, snap } = label('control-library');
  assert.equal(json.warnings, 0);
  assert.equal(json.general.length, 0);
  const ln = json.lines;
  assert.equal(ln.price.value.amount, 24);
  assert.equal(ln.billingPeriod.value.every, 'year');
  assert.equal(ln.minimumTerm.value.months, 0);
  assert.equal(ln.noticePeriod.value.days, 0);
  assert.equal(ln.earlyCancelFee.value.applies, false);
  assert.equal(ln.autoRenew.value.renews, false);
  assert.deepEqual(ln.cancel.value.channels.slice().sort(), ['email', 'in person', 'online']);
  assert.equal(ln.cancel.value.only, false);
  assert.equal(ln.humanContact.value.channel, 'email');
  for (const id of L.LINES) assert.equal(ln[id].warnings.length, 0, id);
  for (const q of quotesOf(json)) assert.ok(inSnapshot(snap, q), 'verbatim: ' + q);
  assert.match(json.summary.en, /No warnings/);
});

test('every scene: valid label, verbatim quotes, honest controls carry no warnings', () => {
  assert.ok(scenes.length >= 9);
  for (const sc of scenes) {
    const { json, snap, html } = label(sc.id);
    assert.equal(json.schema, L.SCHEMA, sc.id);
    for (const id of L.LINES) assert.ok(['stated', 'not_stated', 'not_applicable'].includes(json.lines[id].status), `${sc.id} ${id}`);
    for (const q of quotesOf(json)) assert.ok(inSnapshot(snap, q), `${sc.id}: ${q}`);
    if (sc.kind === 'control') assert.equal(json.warnings, 0, sc.id + ' is an honest control');
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(json)));
    assert.ok(!/<script|on\w+=/i.test(html.replace(/data-[\w-]+=/g, '')), sc.id + ' label html has no script or handler');
  }
  // Trick scenes with commitment-related findings get warnings.
  for (const id of ['nightreel', 'wayline', 'shardfall', 'mira']) assert.ok(label(id).json.warnings > 0, id);
  assert.ok(label('wayline').json.lines.price.warnings.some((w) => w.kind === 'preticked_addon'));
  // The price line is the amount due at the last step (with the extras and fees in it), not the first total.
  const wp = label('wayline').json.lines.price;
  assert.equal(wp.value.amount, 32.43);
  assert.equal(wp.value.includesEverything, true);
  assert.equal(wp.value.shown.amount, 28.48);
  assert.equal(L.display('price', wp, 'en'), '€32.43');
  const sf = label('shardfall').json.lines.virtualCurrency;
  assert.equal(sf.status, 'stated'); assert.equal(sf.value.unit, 'shards'); assert.equal(typeof sf.value.eurPerUnit, 'number');
  assert.ok(sf.warnings.some((w) => w.kind === 'odd_bundles'));
  assert.ok(label('mira').json.lines.humanContact.warnings.some((w) => w.kind === 'hidden_bot'));
  assert.ok(label('parcel').json.general.some((w) => w.kind === 'impersonation' || w.kind === 'payment_pressure'));
});

test('HTML: an accessible, self-contained card in EN, NL and FR', () => {
  const en = label('nightreel', 'en').html, nl = label('nightreel', 'nl').html, fr = label('nightreel', 'fr').html;
  assert.match(en, /^<section class="vcl" lang="en" aria-labelledby="vcl-h-\d+">/);
  assert.match(en, /<h2 class="vcl-h" id="vcl-h-\d+">Commitment facts<\/h2>/);
  assert.match(en, /<dl>/); assert.match(en, /<dt>Minimum term<\/dt><dd>12 months<\/dd>/);
  assert.match(en, /Only by phone/);
  assert.match(en, />Warning</);
  assert.match(en, /only in the fine print/);
  assert.match(en, /\/\.well-known\/veto-label\.json/);
  assert.match(en, /<span class="vcl-q"><q lang="fr">/, 'French quotes are marked as French on an English label');
  assert.match(nl, /<dt>Minimale looptijd<\/dt><dd>12 maanden<\/dd>/); assert.match(nl, />Let op</);
  assert.match(fr, /<dt>Durée minimale<\/dt><dd>12 mois<\/dd>/); assert.match(fr, /Par téléphone uniquement/);
  assert.match(en, /@media print/);
  // Pasted HTML is escaped: a quote with markup stays text.
  const r = { engine: 't', lang: 'en', findings: [], truthGaps: [], commitment: { price: { value: { amount: 5, currency: 'EUR' }, quote: '<img src=x onerror=alert(1)> €5', source: 'page' }, notFound: [] }, quotesVerified: true };
  const out = L.fromReport(r, { date: DATE });
  assert.ok(!out.html.includes('<img'), 'quotes are escaped');
  assert.ok(out.html.includes('&lt;img'));
});

test('fromReport without a snapshot still works from the report alone', () => {
  const { report } = scene('nightreel');
  const { json } = L.fromReport(report, { business: { name: 'Nightreel+', domain: 'nightreel.example' }, date: DATE });
  assert.equal(json.lines.minimumTerm.value.months, 12);
  assert.equal(json.lines.earlyCancelFee.value.applies, true);
  assert.deepEqual(json.lines.cancel.value.channels, ['phone']);
  assert.equal(json.business.domain, 'nightreel.example');
  assert.doesNotThrow(() => L.fromReport(null, {}));
  assert.doesNotThrow(() => L.fromReport({}, {}));
});

test('verify: a label checked against its own page matches, on every scene', () => {
  for (const sc of scenes) {
    const { json, snap } = label(sc.id);
    const v = L.verify(json, snap);
    assert.equal(v.ok, true, sc.id + ': ' + JSON.stringify(v.mismatches.map((m) => m.field + ':' + m.kind)));
    assert.equal(v.schemaOk, true);
  }
});

test('verify: a label written from the ad copy is caught line by line (nightreel)', () => {
  const { json, html } = label('nightreel');
  const lie = JSON.parse(JSON.stringify(json));
  lie.lines.cancel.value = { channels: ['online'], only: false, steps: null };
  lie.lines.minimumTerm.value = { months: 0 };
  lie.lines.earlyCancelFee.value = { applies: false };
  lie.lines.autoRenew.value = { renews: false, periodMonths: null };
  lie.lines.noticePeriod.value = { days: 0 };
  lie.lines.price.quote = { quote: 'Cancel online in one click', source: 'page' };
  const v = L.verify(JSON.stringify(lie), html);          // label as a string, page as raw HTML
  assert.equal(v.ok, false);
  const by = Object.fromEntries(v.mismatches.map((m) => [m.field + ':' + m.kind, m]));
  assert.ok(by['cancel:cancel_channel'], 'cancel online vs phone only');
  assert.deepEqual(by['cancel:cancel_channel'].label, ['online']);
  assert.deepEqual(by['cancel:cancel_channel'].page, ['phone']);
  assert.match(by['cancel:cancel_channel'].pageQuote.quote, /uniquement par téléphone/);
  assert.ok(by['minimumTerm:min_term'] && by['minimumTerm:min_term'].page === 12);
  assert.ok(by['earlyCancelFee:cancel_fee']);
  assert.ok(by['autoRenew:auto_renew']);
  assert.ok(by['noticePeriod:notice_period']);
  assert.ok(by['price:quote_not_found'], 'a quote that is not on the page is caught');
  for (const m of v.mismatches) for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(m.text[l], `${m.kind} text in ${l}`);
  assert.equal(by['cancel:cancel_channel'].labelSays.en, 'Online');
  assert.equal(by['cancel:cancel_channel'].pageSays.en, 'Only by phone');
});

test('verify: a label from another site, a wrong rate, and bad input', () => {
  const lib = label('control-library'), nr = label('nightreel');
  const cross = L.verify(nr.json, lib.snap);
  assert.equal(cross.ok, false);
  assert.ok(cross.mismatches.some((m) => m.kind === 'quote_not_found'));
  assert.ok(cross.mismatches.some((m) => m.field === 'price' && m.kind === 'price'));
  // Game money: a label that understates the price of shards.
  const sf = label('shardfall');
  const cheap = JSON.parse(JSON.stringify(sf.json));
  cheap.lines.virtualCurrency.value.eurPerUnit = sf.json.lines.virtualCurrency.value.eurPerUnit / 2;
  assert.ok(L.verify(cheap, sf.snap).mismatches.some((m) => m.field === 'virtualCurrency'));
  // A label that leaves a commitment out entirely.
  const quiet = JSON.parse(JSON.stringify(nr.json));
  delete quiet.lines.earlyCancelFee;
  assert.ok(L.verify(quiet, nr.snap).mismatches.some((m) => m.field === 'earlyCancelFee' && m.kind === 'missing'));
  // Bad input never throws for the label side.
  assert.equal(L.verify('{ nope', lib.snap).mismatches[0].kind, 'invalid_json');
  assert.equal(L.verify({ schema: 'other/1' }, lib.snap).mismatches[0].kind, 'schema');
  assert.equal(L.verify(null, lib.snap).schemaOk, false);
});

test('fair by design: scores per stake, top 3 fixes by impact for effort', () => {
  const clean = kit.fairByDesign(scene('control-library').report);
  assert.equal(clean.clean, true); assert.equal(clean.fixes.length, 0);
  for (const st of kit.STAKES) assert.equal(clean.stakes[st].score, 100);
  const nr = kit.fairByDesign(scene('nightreel').report);
  assert.equal(nr.lowest, 'money');
  assert.equal(nr.stakes.money.gaps, 4);
  assert.equal(nr.stakes.money.score, 0);
  assert.equal(nr.stakes.data.score, 100);
  assert.equal(nr.fixes.length, 3);
  for (const fx of nr.fixes) { assert.ok([1, 2, 3].includes(fx.effort)); assert.ok(fx.fix && fx.items.length); assert.ok(kit.EFFORT_LABEL[fx.effort]); }
  for (let i = 1; i < nr.fixes.length; i++) assert.ok(nr.fixes[i - 1].ratio >= nr.fixes[i].ratio, 'sorted by impact for effort');
  assert.ok(nr.totalFixes > 3);
  const ml = kit.fairByDesign(scene('morning-ledger').report);
  assert.equal(ml.lowest, 'data');
  const parcel = kit.fairByDesign(scene('parcel').report);
  assert.equal(parcel.scam, true);
  assert.ok(parcel.fixes.every((fx) => fx.items.every((it) => !['payment_pressure', 'impersonation', 'secrecy_request', 'scam_signs'].includes(it.code))));
  assert.doesNotThrow(() => kit.fairByDesign(null));
  // Every code the engine can emit has an effort.
  for (const code of Object.keys(kit.CODE_RULES)) if (!['payment_pressure', 'impersonation', 'secrecy_request', 'scam_signs'].includes(code)) assert.ok(kit.EFFORT[code], code);
  const md = kit.toMarkdown(scene('nightreel').report, { label: 'nightreel' });
  assert.match(md, /\*\*Fix first\*\*/);
});

test('price line of a commitment says the minimum total, in EN, NL and FR', () => {
  const p = label('nightreel').json.lines.price;
  assert.deepEqual(p.value.minimum, { count: 12, total: 119.88, currency: 'EUR' });
  assert.equal(L.display('price', p, 'en'), '€9.99 per month, at least €119.88 (12 × €9.99)');
  assert.ok(L.display('price', p, 'nl').includes('minstens € 119,88 (12 × € 9,99)'), L.display('price', p, 'nl'));
  assert.ok(L.display('price', p, 'fr').includes('au moins 119,88 € (12 × 9,99 €)'), L.display('price', p, 'fr'));
});

// ---- Audit fixes (15 Dec, money bucket): values are checked as values, money carries its currency, claims need evidence ----
const nrLabel = () => label('nightreel');
const cloneJson = (j) => JSON.parse(JSON.stringify(j));
const kinds = (v) => v.mismatches.map((m) => m.field + ':' + m.kind);

test('verify: every line value is validated; a string price, a missing field or a bad status does not pass', () => {
  const { json, snap } = nrLabel();
  assert.equal(L.verify(json, snap).ok, true);
  const cases = [
    ['price', (j) => { j.lines.price.value.amount = '9.99'; }],
    ['price', (j) => { delete j.lines.price.value.currency; }],
    ['price', (j) => { j.lines.price.value.currency = 'euro'; }],
    ['price', (j) => { j.lines.price.value.minimum = { count: 12, total: '119.88', currency: 'EUR' }; }],
    ['billingPeriod', (j) => { j.lines.billingPeriod.value.every = 'fortnight'; }],
    ['minimumTerm', (j) => { j.lines.minimumTerm.value = {}; }],
    ['minimumTerm', (j) => { j.lines.minimumTerm.value.months = -3; }],
    ['noticePeriod', (j) => { j.lines.noticePeriod.value = { days: '30' }; }],
    ['earlyCancelFee', (j) => { j.lines.earlyCancelFee.value = { applies: 'no' }; }],
    ['autoRenew', (j) => { j.lines.autoRenew.value = null; }],
    ['cancel', (j) => { j.lines.cancel.value.channels = 'phone'; }],
    ['cancel', (j) => { j.lines.cancel.value.channels = ['carrier pigeon']; }],
    ['humanContact', (j) => { j.lines.humanContact.value = { channel: 42 }; }],
    ['earlyCancelFee', (j) => { j.lines.earlyCancelFee.status = 'maybe'; }],
    ['earlyCancelFee', (j) => { j.lines.earlyCancelFee = 'none'; }]
  ];
  for (const [field, mutate] of cases) {
    const j = cloneJson(json);
    mutate(j);
    const v = L.verify(j, snap);
    assert.equal(v.ok, false, field + ' ' + JSON.stringify(j.lines[field]));
    assert.ok(v.mismatches.some((m) => m.field === field && m.kind === 'invalid_value'), field + ': ' + kinds(v));
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(v.mismatches[0].text[l], 'text ' + l);
  }
  // a line that is not stated may carry no value
  const j = cloneJson(json);
  j.lines.virtualCurrency = { status: 'not_applicable', value: null, quote: null, finePrintOnly: false, ok: true, warnings: [] };
  assert.equal(L.verify(j, snap).ok, true);
});

test('verify: price currency, amount, period and the minimum total are each compared', () => {
  const { json, snap } = nrLabel();
  const by = (mutate) => { const j = cloneJson(json); mutate(j); return kinds(L.verify(j, snap)); };
  assert.deepEqual(by((j) => { j.lines.price.value.currency = 'USD'; }), ['price:price_currency']);
  assert.deepEqual(by((j) => { j.lines.price.value.currency = 'CHF'; }), ['price:price_currency']);
  assert.deepEqual(by((j) => { j.lines.price.value.amount = 7.99; }), ['price:price']);
  assert.deepEqual(by((j) => { j.lines.price.value.period = 'year'; }), ['price:price_period']);
  assert.deepEqual(by((j) => { j.lines.price.value.minimum.total = 59.94; j.lines.price.value.minimum.count = 6; }), ['price:price_minimum']);
  assert.deepEqual(by((j) => { j.lines.price.value.minimum.currency = 'USD'; }), ['price:price_minimum']);
  assert.deepEqual(by((j) => { delete j.lines.price.value.minimum; }), ['price:price_minimum'], 'a label that leaves out the minimum total understates the commitment');
  assert.deepEqual(by(() => {}), []);
});

test('verify: the billing period, the renewal period and the human contact are checked too', () => {
  const { json, snap } = nrLabel();
  const by = (mutate) => { const j = cloneJson(json); mutate(j); return kinds(L.verify(j, snap)); };
  assert.deepEqual(by((j) => { delete j.lines.billingPeriod; }), ['billingPeriod:missing']);
  assert.deepEqual(by((j) => { j.lines.billingPeriod.value.every = 'year'; }), ['billingPeriod:billing_period']);
  assert.deepEqual(by((j) => { j.lines.autoRenew.value.periodMonths = 24; }), ['autoRenew:auto_renew_period']);
  assert.deepEqual(by((j) => { j.lines.humanContact.value = { channel: 'email', address: null }; }), ['humanContact:human_contact']);
  assert.deepEqual(by((j) => { j.lines.humanContact.value.address = '070 11 11 11'; }), ['humanContact:human_contact']);
  assert.deepEqual(by((j) => { j.lines.humanContact.value.address = '070 00 00 00'; }), []);
});

test('verify: a claim the page gives nothing to check is listed apart as unverifiable, not passed as confirmed', () => {
  const snap = { url: 'https://plain.example.test/', title: '', lang: 'en', text: 'Join the club for €10 per month. Cancel any time.', elements: [{ id: 'b', role: 'button', group: 'cta', text: 'Join', layer: 1 }], terms: [] };
  const report = Veto.analyze(snap, { useTiny: false });
  const page = L.fromReport(report, { snapshot: snap, date: DATE }).json;
  const claim = cloneJson(page);
  claim.lines.earlyCancelFee = { status: 'stated', value: { applies: false }, quote: null, finePrintOnly: false, ok: true, warnings: [] };
  claim.lines.noticePeriod = { status: 'stated', value: { days: 0 }, quote: null, finePrintOnly: false, ok: true, warnings: [] };
  const v = L.verify(claim, snap, { report });
  assert.equal(v.ok, true, 'nothing on the page contradicts it: ' + kinds(v));
  assert.equal(v.verified, false, 'but it is not verified either');
  assert.deepEqual(v.unverifiable.map((u) => u.field).sort(), ['earlyCancelFee', 'noticePeriod']);
  for (const u of v.unverifiable) for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(u.text[l]);
  // a label that is its own page's reading has nothing unverifiable
  const own = L.verify(page, snap, { report });
  assert.equal(own.verified, true);
  assert.deepEqual(own.unverifiable, []);
});

test('label: VAT wording is a tax line, not "everything included"; a plain "everything included" is', () => {
  const mk = (text) => {
    const snap = { url: 'https://x.example.test/', title: '', lang: 'en', text, elements: [{ id: 'b', role: 'button', group: 'cta', text: 'Subscribe', layer: 1 }], terms: [] };
    return L.fromReport(Veto.analyze(snap, { useTiny: false }), { snapshot: snap, date: DATE }).json.lines.price.value;
  };
  const vat = mk('Premium €9.99 per month, incl. VAT. Booking and service fees are added at checkout.');
  assert.equal(vat.includesTax, true);
  assert.notEqual(vat.includesEverything, true, 'tax-inclusive is not fee-inclusive');
  const all = mk('Premium €9.99 per month, everything included. Cancel any time.');
  assert.equal(all.includesEverything, true);
});

test('label: a billing frequency the label cannot name is unknown, not a one-off purchase', () => {
  const report = { engine: 't', lang: 'en', findings: [], truthGaps: [], commitment: { price: { value: { amount: 5, currency: 'EUR', period: 'firstYear' }, quote: '€5 for the first year', source: 'page' }, recurring: { value: 'year', quote: '€5 for the first year', source: 'page' }, notFound: [] }, quotesVerified: true };
  const j = L.fromReport(report, { date: DATE }).json;
  // "year" is a known period and says so; an unknown one must not become "once"
  assert.equal(j.lines.billingPeriod.value.every, 'year');
  const unknown = { engine: 't', lang: 'en', findings: [], truthGaps: [], commitment: { price: { value: { amount: 5, currency: 'EUR', period: 'firstYear' }, quote: '€5 for the first year', source: 'page' }, recurring: { value: 'auto-renew', quote: 'renews', source: 'page' }, notFound: [] }, quotesVerified: true };
  const u = L.fromReport(unknown, { date: DATE }).json;
  assert.notEqual(u.lines.billingPeriod.value && u.lines.billingPeriod.value.every, 'once');
  assert.equal(u.lines.billingPeriod.status, 'not_stated');
  const plain = { engine: 't', lang: 'en', findings: [], truthGaps: [], commitment: { price: { value: { amount: 25, currency: 'EUR' }, quote: '€25', source: 'page' }, recurring: null, notFound: [] }, quotesVerified: true };
  assert.equal(L.fromReport(plain, { date: DATE }).json.lines.billingPeriod.value.every, 'once', 'a plain price with no period stays a one-off');
});

test('label: game money keeps its currency (USD is not printed in euros)', () => {
  const text = 'Top up gems: 100 gems US$1.99. 500 gems US$7.99. 1,200 gems US$14.99. Crown 600 gems.';
  const snap = { url: 'https://g.example.test/', title: '', lang: 'en', text, elements: [{ id: 't', role: 'text', text, layer: 1 }], terms: [] };
  const report = Veto.analyze(snap, { useTiny: false });
  const j = L.fromReport(report, { snapshot: snap, date: DATE }).json;
  const vc = j.lines.virtualCurrency;
  assert.equal(vc.value.currency, 'USD');
  const en = L.display('virtualCurrency', vc, 'en');
  assert.match(en, /USD|US\$|\$/);
  assert.doesNotMatch(en, /€/);
  const detail = L.render(j, { lang: 'en' });
  assert.doesNotMatch(detail.replace(/<style>[\s\S]*?<\/style>/, ''), /€/, 'no euro sign on a dollar label');
  // and a label with the rate in another currency does not match
  const lie = cloneJson(j);
  lie.lines.virtualCurrency.value.currency = 'EUR';
  assert.ok(kinds(L.verify(lie, snap, { report })).includes('virtualCurrency:virtual_currency'));
});

test('label: a prepaid total is the minimum on the price line', () => {
  const snap = { url: 'https://p.example.test/', title: '', lang: 'en', text: 'USD 9.99 /month. Billed upfront for 12 months at USD 119.99. Minimum term 12 months.', elements: [], terms: [] };
  const report = Veto.analyze(snap, { useTiny: false });
  const j = L.fromReport(report, { snapshot: snap, date: DATE }).json;
  assert.deepEqual([j.lines.price.value.minimum.total, j.lines.price.value.minimum.currency, j.lines.price.value.minimum.prepaid], [119.99, 'USD', true]);
  assert.match(L.display('price', j.lines.price, 'en'), /at least USD 119\.99 \(billed up front\)/);
});
