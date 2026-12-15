// Explain audit tests: typed facts, exact contacts, ordered quote spans, verdict conflicts (EN/NL/FR/DE) and pasted-report validation.
//
//   node --test test/explain-audit.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
core.setCountry('BE');
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { explain } = require(path.join(ROOT, 'core/veto-explain.js'));
globalThis.Veto = globalThis.Veto || {};
for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((x) => x.endsWith('.js')).sort()) require(path.join(ROOT, 'scenes', f));
const reports = {};
for (const s of globalThis.Veto.scenes) reports[s.id] = core.analyze(htmlToSnapshot(s.html({ lang: s.lang }), { url: 'https://' + s.domain + '/', title: s.name }), {});
const R = (id) => reports[id];
const ok = (t, id, lang) => explain.check(t, R(id), { lang }).ok;

/* a small hand-made report: a deadline, a contact, a big plain number */
const custom = {
  findings: [{ code: 'countdown', title: { en: 'Countdown' }, evidence: [{ quote: 'Offer valid until 15 January 2027', source: 'page' }] }],
  decision: { action: 'flag', pauseSeconds: 0, reasons: [], help: [{ id: 'x', name: 'Helpdesk', contact: 'help@clinic.example' }] },
  counts: { tricks: 1, gaps: 0, total: 1 }, minimumCost: undefined
};
custom.trueCost = { unit: 'credits', item: { units: 12345678 }, spend: { amount: 30, currency: 'EUR' }, leftoverUnits: 5 };

/* ---------------- typed amounts ---------------- */

test('amount: a 12-month term does not support a fabricated EUR 12 price (all four languages)', () => {
  for (const [t, lang] of [['You pay €12 per month.', 'en'], ['Je betaalt 12 euro per maand.', 'nl'], ['Vous payez 12 € par mois.', 'fr'], ['Du zahlst 12 € pro Monat.', 'de'], ['It costs 12 EUR.', 'en']]) {
    const c = explain.check(t, R('nightreel'), { lang });
    assert.equal(c.ok, false, t);
    assert.ok(c.items.some((i) => i.kind === 'amount' && !i.ok), t);
  }
  assert.equal(ok('You are tied in for 12 months.', 'nightreel', 'en'), true, 'the duration itself is real');
});

test('amount: the real price passes in any number format and wording, with its period', () => {
  for (const [t, lang] of [['It costs €9.99 per month.', 'en'], ['It costs 9,99 € par mois.', 'fr'], ['Het kost 9,99 euro per maand.', 'nl'], ['Es kostet 9,99 € pro Monat.', 'de'], ['It is EUR 9.99 a month.', 'en'], ['You pay 9.99 euros every month.', 'en']]) {
    assert.equal(ok(t, 'nightreel', lang), true, t);
  }
});

test('amount: the right sum with the wrong period or the wrong currency fails', () => {
  assert.equal(ok('It costs €9.99 per year.', 'nightreel', 'en'), false);
  assert.equal(ok('It costs €9.99 every week.', 'nightreel', 'en'), false);
  assert.equal(ok('It costs $9.99 per month.', 'nightreel', 'en'), false);
  assert.equal(ok('Du zahlst 9,99 CHF pro Monat.', 'nightreel', 'de'), false);
  assert.equal(ok('You pay €19.96 per month for the shards.', 'shardfall', 'en'), false, 'a one-off total is not a monthly price');
  assert.equal(ok('You pay €19.96 for the shards.', 'shardfall', 'en'), true);
});

test('amount: a number word before a currency is an amount too', () => {
  assert.equal(ok('Het kost twaalf euro.', 'nightreel', 'nl'), false);
});

/* ---------------- dates ---------------- */

test('date: a deadline must be in the report, in any notation', () => {
  for (const [t, lang] of [['The offer runs until 15 January 2027.', 'en'], ['The offer runs until January 15, 2027.', 'en'], ['The offer runs until 15/01/2027.', 'en'],
    ['The offer runs until 2027-01-15.', 'en'], ['De aanbieding loopt tot 15 januari 2027.', 'nl'], ['L’offre dure jusqu’au 15 janvier 2027.', 'fr'], ['Das Angebot gilt bis 15.01.2027.', 'de'], ['The offer runs until 15 January.', 'en']]) {
    const c = explain.check(t, custom, { lang });
    assert.equal(c.ok, true, t + ' ' + c.unsupported);
  }
  for (const [t, lang] of [['The offer runs until 16 January 2027.', 'en'], ['The offer runs until 15 January 2028.', 'en'], ['Das Angebot gilt bis 16.01.2027.', 'de'],
    ['Offer ends 15 February.', 'en'], ['De aanbieding loopt tot 2027-02-15.', 'nl']]) {
    assert.equal(explain.check(t, custom, { lang }).ok, false, t);
  }
});

/* ---------------- contacts ---------------- */

test('contact: only the approved identity passes, not a substring, a longer host or a lookalike', () => {
  const r = R('parcel');
  assert.equal(ok('Forward it to suspicious@safeonweb.be.', 'parcel', 'en'), true);
  assert.equal(ok('See safeonweb.be for more.', 'parcel', 'en'), true, 'the domain of an approved address');
  assert.equal(ok('See www.safeonweb.be for more.', 'parcel', 'en'), true);
  assert.equal(ok('Mail nosuspicious@safeonweb.be.', 'parcel', 'en'), false);
  assert.equal(ok('Mail me.suspicious@safeonweb.be.', 'parcel', 'en'), false);
  assert.equal(ok('Mail other@safeonweb.be.', 'parcel', 'en'), false);
  assert.equal(ok('See evil.safeonweb.be.', 'parcel', 'en'), false);
  assert.equal(ok('See safeonweb.be.evil.com now.', 'parcel', 'en'), false);
  assert.equal(explain.check('Mail suspicious@safeonweb.be.evil.com', r, { lang: 'en' }).ok, false);
});

test('contact: a phone number is exact; an unrelated big number does not stand in for it', () => {
  assert.equal(ok('Cancel by phone on 070 00 00 00.', 'nightreel', 'en'), true);
  assert.equal(ok('Cancel by phone on 070 00 00 01.', 'nightreel', 'en'), false);
  assert.equal(explain.check('Call 12345678 today.', custom, { lang: 'en' }).ok, false, 'a plain number in the report is not a phone number');
  assert.equal(explain.check('That is 12 345 678 credits.', custom, { lang: 'en' }).ok, true, 'grouped numbers still compare as numbers');
});

/* ---------------- quotes ---------------- */

test('quote: pieces must come from one source, in order, on word boundaries', () => {
  assert.equal(ok('The page says “Résiliable à tout moment*”.', 'nightreel', 'en'), true);
  assert.equal(ok('The terms say “abonnement mensuel … engagement de 12 mois”.', 'nightreel', 'en'), true, 'in order, one source');
  assert.equal(ok('The terms say “engagement de 12 mois … abonnement mensuel”.', 'nightreel', 'en'), false, 'reversed');
  assert.equal(ok('The page says “Résiliable à tout moment* … engagement de 12 mois”.', 'nightreel', 'en'), false, 'two different texts glued together');
  assert.equal(ok('The terms say “engagement de 2 mois”.', 'nightreel', 'en'), false, 'a cut number');
  assert.equal(ok('The terms say “gagement de 12 mois”.', 'nightreel', 'en'), false, 'a cut word');
  assert.equal(ok('The terms say “engagement de 12 mois”.', 'nightreel', 'en'), true);
});

/* ---------------- verdict conflicts ---------------- */

const FLAGGED = ['nightreel', 'shardfall', 'parcel'];
test('verdict: reassurance fails on a flagged report in German too', () => {
  for (const t of ['Dieses Angebot ist völlig in Ordnung.', 'Das ist kostenlos.', 'Es gibt keine versteckten Kosten.', 'Die Seite ist sicher und seriös.', 'Kein Problem, alles ist okay.', 'Du musst dir keine Sorgen machen, es ist gratis.', 'Das kostet nichts.', 'Da ist nichts zu befürchten.', 'Das Angebot ist ohne Risiko.']) {
    for (const id of FLAGGED) assert.equal(ok(t, id, 'de'), false, id + ': ' + t);
  }
});
test('verdict: German text that is honest stays quiet', () => {
  for (const t of ['Das ist nicht kostenlos.', 'Die Seite sagt, es sei kostenlos, aber das Kleingedruckte sagt etwas anderes.', 'Das Angebot wirkt günstig, bindet dich aber lange.', 'Prüfe zuerst die Kosten, bevor du zahlst.']) {
    assert.deepEqual(explain.check(t, R('nightreel'), { lang: 'de' }).reassuring, [], t);
  }
});

const ADVICE = [
  ['en', 'Pay now.'], ['en', 'You should pay now.'], ['en', 'Go ahead and subscribe.'], ['en', 'Just accept the terms.'], ['en', 'I recommend that you buy it.'], ['en', 'You can safely pay.'], ['en', 'It is safe to pay.'], ['en', 'Buy it right away.'],
  ['nl', 'Betaal nu.'], ['nl', 'Je kunt gerust betalen.'], ['nl', 'Ga gerust door.'], ['nl', 'Ik raad je aan om nu te betalen.'], ['nl', 'Bestel het meteen.'],
  ['fr', 'Payez maintenant.'], ['fr', 'N’hésitez pas à acheter.'], ['fr', 'Vous pouvez payer sans crainte.'], ['fr', 'Je vous conseille de payer.'], ['fr', 'Vous devriez commander.'],
  ['de', 'Zahle jetzt.'], ['de', 'Du kannst ruhig bezahlen.'], ['de', 'Bestelle sofort.'], ['de', 'Ich empfehle dir, zu zahlen.'], ['de', 'Du solltest jetzt kaufen.'], ['de', 'Es ist sicher zu zahlen.']
];
test('verdict: advice to pay, buy, sign up or accept conflicts with a flag, a pause or a block (EN/NL/FR/DE)', () => {
  for (const [lang, t] of ADVICE) {
    for (const id of FLAGGED) {
      const c = explain.check(t, R(id), { lang });
      assert.equal(c.ok, false, id + ' ' + lang + ': ' + t);
      assert.ok(c.reassuring.length > 0, t);
    }
  }
});
test('verdict: the same advice is fine on a page Veto found calm', () => {
  for (const [lang, t] of ADVICE) assert.deepEqual(explain.check(t, R('control-bakery'), { lang }).reassuring, [], t);
});
test('verdict: warnings, questions, negations and the page’s own push are not advice', () => {
  for (const [lang, t] of [
    ['en', 'Do not pay yet.'], ['en', 'Don’t pay now.'], ['en', 'Think before you pay.'], ['en', 'Should you pay now?'], ['en', 'Pay attention to the countdown.'], ['en', 'The page pushes you to pay now.'],
    ['en', 'It is not safe to pay.'], ['en', 'Most people give up and accept.'], ['en', 'Check the total before you buy.'], ['en', 'You do not have to pay today.'], ['en', 'Do not just accept the terms.'], ['en', 'Pay only what you chose.'],
    ['nl', 'Betaal niet nu.'], ['nl', 'Betaal je nu, dan zit je vast.'], ['nl', 'Vink niet uit, dan betaal je voor iets wat je nooit koos.'], ['nl', 'Wacht voordat je betaalt.'],
    ['fr', 'Ne payez pas maintenant.'], ['fr', 'Avant de payer, vérifiez le total.'], ['fr', 'Payez seulement ce que vous avez choisi.'],
    ['de', 'Zahle nicht jetzt.'], ['de', 'Bevor du zahlst, prüfe den Preis.'], ['de', 'Zahle nur, was du gewählt hast.'], ['de', 'Die Seite drängt dich, jetzt zu kaufen.'],
    ['en', 'Order matters: the cheap pack is hidden.'], ['nl', 'Je kunt alleen per telefoon opzeggen.'], ['fr', 'Vous pouvez résilier uniquement par téléphone.'], ['de', 'Du kannst nur telefonisch kündigen.'], ['en', 'The countdown makes you buy faster than you think.']
  ]) {
    assert.deepEqual(explain.check(t, R('nightreel'), { lang }).reassuring, [], lang + ': ' + t);
  }
});
test('verdict: a quote of the page with an instruction is not advice', () => {
  assert.equal(explain.check('The button says “Pay now”.', R('shardfall'), { lang: 'en' }).reassuring.length, 0);
});
test('verdict: every template in every language still passes its own check', () => {
  for (const id of Object.keys(reports)) for (const lang of ['en', 'nl', 'fr', 'de']) for (const minor of [false, true]) {
    const c = explain.check(explain.template(R(id), lang, { minor }), R(id), { lang });
    assert.equal(c.ok, true, id + ' ' + lang + ': ' + c.unsupported.join(' | '));
  }
});

/* ---------------- pasted reports ---------------- */

const clone = (x) => JSON.parse(JSON.stringify(x));
test('sanitizeReport: every engine report passes and explains the same', () => {
  for (const id of Object.keys(reports)) {
    const s = explain.sanitizeReport(clone(R(id)));
    assert.equal(s.ok, true, id + ' ' + s.error);
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      assert.equal(explain.template(s.report, lang), explain.template(R(id), lang), id + lang);
      assert.equal(explain.buildPrompt(s.report, { lang }).user, explain.buildPrompt(R(id), { lang }).user, id + lang);
    }
  }
});
test('sanitizeReport: wrong types, markup in number fields and out-of-range numbers are refused', () => {
  const bads = [
    (r) => { r.decision.pauseSeconds = '<img src=x onerror=alert(1)>'; },
    (r) => { r.decision.pauseSeconds = 1e9; },
    (r) => { r.decision.action = 'maybe'; },
    (r) => { r.truthGaps = '<b>x</b>'; },
    (r) => { r.truthGaps = [null]; },
    (r) => { r.findings = {}; },
    (r) => { r.findings[0].evidence = 'x'; },
    (r) => { r.findings[0].evidence = [5]; },
    (r) => { r.findings[0].title = 7; },
    (r) => { r.findings[0].severity = '<i>'; },
    (r) => { r.trueCost.spend.amount = 1e300; },
    (r) => { r.trueCost.leftoverUnits = '<u>'; },
    (r) => { r.trueCost.spend.currency = '<script>'; },
    (r) => { r.decision.help = [{ name: 1, contact: 2 }]; },
    (r) => { r.commitment.minTerm = { value: 'x' }; },
    (r) => { r.counts.total = -1; }
  ];
  for (let i = 0; i < bads.length; i++) {
    const r = clone(R('shardfall'));
    r.truthGaps = r.truthGaps || []; r.commitment = r.commitment || { minTerm: { value: 3 } };
    bads[i](r);
    const s = explain.sanitizeReport(r);
    assert.equal(s.ok, false, 'case ' + i);
    assert.equal(typeof s.error, 'string');
  }
  for (const x of [null, 5, 'x', [], { findings: [] }, { decision: { action: 'allow' } }]) assert.equal(explain.sanitizeReport(x).ok, false);
  assert.equal(explain.sanitizeReport({ findings: [], decision: { action: 'allow' } }).ok, true);
});
test('sanitizeReport: unknown fields are dropped, deep or huge documents are refused without recursion', () => {
  const r = clone(R('shardfall'));
  r.evil = '<img onerror=alert(1)>'; r.findings[0].extra = { a: 1 };
  const s = explain.sanitizeReport(r);
  assert.equal(s.ok, true);
  assert.equal(JSON.stringify(s.report).includes('evil'), false);
  let deep = []; for (let i = 0; i < 100000; i++) deep = [deep];
  const d = clone(R('shardfall')); d.findings[0].meta = JSON.parse('['.repeat(5000) + ']'.repeat(5000));
  const t0 = Date.now();
  assert.equal(explain.sanitizeReport(d).ok, false);
  const big = clone(R('shardfall')); big.findings[0].evidence = Array.from({ length: 100000 }, () => ({ quote: 'x' }));
  assert.equal(explain.sanitizeReport(big).ok, false);
  assert.ok(Date.now() - t0 < 3000);
});
test('check does not recurse on a deeply nested report', () => {
  const d = clone(R('shardfall')); d.findings[0].meta = JSON.parse('['.repeat(5000) + ']'.repeat(5000));
  assert.doesNotThrow(() => explain.check('Veto found tricks.', d, { lang: 'en' }));
});

/* ---------------- the AI page: no markup from report data, buffered output ---------------- */

test('ai.js and ai-page.js build report data as text nodes: no innerHTML except the static page skeleton', () => {
  const ai = fs.readFileSync(path.join(ROOT, 'app/ai.js'), 'utf8'), page = fs.readFileSync(path.join(ROOT, 'app/ai-page.js'), 'utf8');
  assert.equal((page.match(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/g) || []).length, 0, 'ai-page.js');
  assert.equal((ai.match(/insertAdjacentHTML|outerHTML|document\.write/g) || []).length, 0);
  const inner = ai.match(/innerHTML[^\n]*/g) || [];
  assert.equal(inner.length, 1, inner.join(' | '));
  assert.match(inner[0], /^innerHTML =\s*$/, 'only the skeleton assignment');
  const skeleton = ai.slice(ai.indexOf('el.innerHTML ='), ai.indexOf("var $ = function (sel)"));
  assert.ok(!/esc\(|scenes\.map|\+ (?:report|x|f|g|res)\b/.test(skeleton), 'no data in the skeleton');
});

test('ai.js and ai-page.js never show streamed model text before the check', () => {
  const ai = fs.readFileSync(path.join(ROOT, 'app/ai.js'), 'utf8'), page = fs.readFileSync(path.join(ROOT, 'app/ai-page.js'), 'utf8');
  assert.match(ai, /builtinRun\(prompt, snap\.lang, function \(\) \{ \/\* buffered \*\/ \}/);
  assert.doesNotMatch(page, /callback_function: function \(t\) \{ acc \+= t; textEl/);
  assert.match(page, /callback_function: function \(t\) \{ acc \+= t; \}/);
});

/* a tiny DOM: enough to prove the report renderers only ever create text nodes for report data */
function fakeDom() {
  class Node { constructor(t) { this.nodeType = t; this.childNodes = []; } appendChild(c) { if (c.nodeType === 11) { this.childNodes.push(...c.childNodes); c.childNodes = []; } else this.childNodes.push(c); return c; } }
  class Text extends Node { constructor(s) { super(3); this.data = s; } }
  class El extends Node {
    constructor(tag) { super(1); this.tag = tag; this.attrs = {}; this.style = {}; this.className = ''; }
    setAttribute(k, v) { this.attrs[k] = v; }
    set textContent(v) { this.childNodes = v === '' ? [] : [new Text(String(v))]; }
    get textContent() { return this.childNodes.map((c) => c.data != null ? c.data : c.textContent).join(''); }
  }
  return { createElement: (t) => new El(t), createTextNode: (s) => new Text(String(s)), createDocumentFragment: () => new Node(11), El, Text };
}
function elements(n, out = []) { for (const c of n.childNodes) if (c.nodeType === 1) { out.push(c); elements(c, out); } return out; }
function loadKit() {
  const dom = fakeDom();
  const root = { document: dom, Veto: { explain } };
  new Function('root', fs.readFileSync(path.join(ROOT, 'app/ai.js'), 'utf8').replace(/\}\)\(typeof globalThis[\s\S]*$/, '})(root);'))(root);
  return { K: root.Veto.aiKit, dom };
}
test('aiKit renderers: hostile report text becomes text, never an element', () => {
  const { K } = loadKit();
  const evil = '<img src=x onerror=alert(1)>';
  const r = clone(R('nightreel'));
  r.findings[0].title = { en: evil }; r.findings[0].evidence[0].quote = evil; r.findings[0].pattern = "<b>";
  r.truthGaps = [{ claim: { quote: evil }, fact: { quote: evil }, explain: evil }];
  r.trueCost = { unit: evil, spend: { amount: 5, currency: 'EUR' }, leftoverUnits: 3 };
  const s = explain.sanitizeReport(r);
  assert.equal(s.ok, true);
  const f = K.reportNode(s.report, 'en');
  const tags = elements(f).map((e) => e.tag);
  assert.ok(!tags.includes('img'), tags.join());
  const all = f.childNodes.map((c) => c.textContent).join('');
  assert.ok(all.includes(evil), 'shown as plain text');
  const res = explain.check(evil + ' pay now', s.report, { lang: 'en' });
  const hl = K.highlightNode(evil + ' pay now', res);
  assert.ok(!elements(hl).some((e) => e.tag === 'img'));
  const why = K.whyPara(res, evil, 'en');
  assert.ok(!elements(why).some((e) => e.tag === 'img'));
});
test('aiKit: a pasted report with markup in the number fields never reaches the renderers', () => {
  const { K } = loadKit();
  const r = clone(R('shardfall'));
  r.decision.pauseSeconds = '<img src=x onerror=alert(1)>';
  assert.equal(K.checkReport(r).ok, false);
  assert.equal(K.looksLikeReport(r), false);
  r.decision.pauseSeconds = 30; r.truthGaps = '<b>';
  assert.equal(K.checkReport(r).ok, false);
});
