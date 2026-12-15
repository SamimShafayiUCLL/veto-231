// Terms diff tests. Run:  node --test test/diff.test.mjs
// Covers core/veto-diff.js (segmentation, clause alignment, word diff, commitment changes in EN/NL/FR, no change
// -> empty, verbatim quotes, SHA-256), data/terms-history.js (versions, fairness derived only from the audit file)
// and that app/watch.js registers without touching the DOM at load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { diffTerms, termsDiff } = require('../core/veto-diff.js');
const history = require('../data/terms-history.js');
const audit = require('../data/audit-agg.js');

const byField = (r) => Object.fromEntries(r.commitmentChanges.map((c) => [c.field, c]));
const rebuild = (words, side) => words.map((w) => (w.op === '=' ? (side === 'old' ? w.oldText : w.text) : (side === 'old' ? (w.op === '-' ? w.text : '') : (w.op === '+' ? w.text : '')))).join('');

// ---------------------------------------------------------------------------------------------------------------
test('no change gives an empty result', () => {
  for (const doc of history.docs) for (const v of doc.versions) {
    const r = diffTerms(v.text, v.text);
    assert.equal(r.identical, true);
    assert.deepEqual(r.clauses, []);
    assert.deepEqual(r.commitmentChanges, []);
    assert.equal(r.stats.same, r.stats.newClauses);
  }
  // spacing and quote style only: still the same clauses
  const a = 'You can cancel at any time.  We don’t charge a fee.';
  const b = 'You can cancel at any time.\nWe don\'t charge a fee.';
  const r = diffTerms(a, b);
  assert.equal(r.identical, true);
  assert.deepEqual(r.commitmentChanges, []);
  assert.deepEqual(diffTerms('', '').clauses, []);
});

test('segmentation keeps abbreviations and numbered headings whole', () => {
  const s = termsDiff.segment('3. Duration\nSee Art. 5 of the code, e.g. the cooling-off rules. The line is open 9 h à 17 h. Après, rien.').map((c) => c.text);
  assert.deepEqual(s, ['3. Duration', 'See Art. 5 of the code, e.g. the cooling-off rules.', 'The line is open 9 h à 17 h.', 'Après, rien.']);
  // every clause is a verbatim substring of its source
  for (const doc of history.docs) for (const v of doc.versions) for (const c of termsDiff.segment(v.text)) assert.ok(v.text.includes(c.text), c.text);
});

test('alignment: one inserted clause is added, everything else is the same', () => {
  const base = ['1. Price', 'The plan costs €10 per month.', '2. Ending', 'You can cancel online in your account.', 'Access ends at the end of the month.'];
  const withNew = base.slice(0, 4).concat(['Refunds are not given for unused days.'], base.slice(4));
  const r = diffTerms(base.join('\n'), withNew.join('\n'));
  assert.equal(r.stats.added, 1);
  assert.equal(r.stats.removed, 0);
  assert.equal(r.stats.changed, 0);
  assert.equal(r.stats.same, base.length);
  assert.equal(r.clauses[0].type, 'added');
  assert.equal(r.clauses[0].new, 'Refunds are not given for unused days.');
  // order of rows follows the documents
  assert.deepEqual(r.rows.filter((x) => x.newIndex >= 0).map((x) => x.newIndex), withNew.map((_, i) => i));
});

test('alignment: an edited clause is paired as changed, an unrelated rewrite as removed + added', () => {
  const r = diffTerms('Intro.\nThe minimum term is 6 months.\nWe answer by e-mail within two days.\nEnd.',
    'Intro.\nThe minimum term is 12 months.\nSupport is available to signed-in members.\nEnd.');
  const types = r.rows.map((x) => x.type);
  assert.deepEqual(types, ['same', 'changed', 'removed', 'added', 'same']);
  const ch = r.clauses.find((c) => c.type === 'changed');
  assert.equal(ch.old, 'The minimum term is 6 months.');
  assert.equal(ch.new, 'The minimum term is 12 months.');
  assert.ok(ch.sim > 0.6);
});

test('word diff marks only the words that changed and rebuilds both sides', () => {
  const w = termsDiff.wordDiff('La formule Mensuel coûte 8,99 € par mois.', 'La formule Mensuel coûte 9,99 € par mois.');
  assert.deepEqual(w.filter((x) => x.op !== '=').map((x) => x.op + x.text.trim()), ['-8,99', '+9,99']);
  // property: on every changed clause in the history, '='+'-' rebuilds the old text and '='+'+' the new one
  let n = 0;
  for (const doc of history.docs) {
    const vs = doc.versions;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
      for (const c of diffTerms(vs[i].text, vs[j].text).clauses) {
        if (c.type !== 'changed') continue;
        assert.equal(rebuild(c.words, 'old'), c.old);
        assert.equal(rebuild(c.words, 'new'), c.new);
        n++;
      }
    }
  }
  assert.ok(n >= 4, 'changed clauses checked: ' + n);
});

// ---------------------------------------------------------------------------------------------------------------
test('commitment changes, French (Nightreel+ 2025 -> 2026)', () => {
  const nr = history.docs.find((d) => d.id === 'nightreel');
  const r = diffTerms(nr.versions[1].text, nr.versions[2].text);
  assert.equal(r.lang, 'fr');
  const f = byField(r);
  assert.deepEqual([f.price.from.amount, f.price.to.amount], [8.99, 9.99]);
  assert.deepEqual([f.minTerm.from, f.minTerm.to], [6, 12]);
  assert.equal(f.minTerm.worse, true);
  assert.match(f.minTerm.say.en, /^Minimum term: 6 months → 12 months, worse for you$/);
  assert.match(f.minTerm.say.fr, /6 mois → 12 mois, moins favorable pour vous/);
  assert.match(f.minTerm.say.nl, /6 maanden → 12 maanden, slechter voor jou/);
  assert.equal(f.cancelChannel.from, 'online');
  assert.equal(f.cancelChannel.to, 'phone');
  assert.equal(f.cancelChannel.worse, true);
  assert.equal(f.noticePeriod.to, 30);
  assert.deepEqual(f.autoRenew.to, { on: true, months: 12 });
  assert.deepEqual(f.priceChange.to, { on: true, noticeDays: 30 });
  assert.ok(r.commitmentChanges.every((c) => c.worse));
  // the company's own price-change notice is not mistaken for the customer's notice period
  assert.match(f.noticePeriod.quotes.new, /sauf résiliation au moins 30 jours/);
});

test('commitment changes, French (Nightreel+ 2024 -> 2025): the fee appears', () => {
  const nr = history.docs.find((d) => d.id === 'nightreel');
  const f = byField(diffTerms(nr.versions[0].text, nr.versions[1].text));
  assert.deepEqual([f.minTerm.from, f.minTerm.to], [0, 6]);
  assert.deepEqual([f.earlyCancelFee.from, f.earlyCancelFee.to], [false, true]);
  assert.equal(f.earlyCancelFee.worse, true);
  // adding phone next to online is a change of fact, but no heavier burden: reported as 'changed', never as 'worse'
  assert.ok(f.cancelChannel, 'a change of channels is kept');
  assert.equal(f.cancelChannel.direction, 'changed');
  assert.equal(f.cancelChannel.worse, false);
  assert.deepEqual(f.cancelChannel.fromAll, ['online']);
  assert.deepEqual(f.cancelChannel.toAll.slice().sort(), ['online', 'phone']);
});

test('commitment changes, English (Mira 2025 -> 2026), including a fact that disappears', () => {
  const mi = history.docs.find((d) => d.id === 'mira');
  const r = diffTerms(mi.versions[0].text, mi.versions[2].text);
  assert.equal(r.lang, 'en');
  const f = byField(r);
  assert.deepEqual([f.price.from.amount, f.price.to.amount], [4.99, 7.99]);
  assert.equal(f.noticePeriod.from, null);
  assert.equal(f.noticePeriod.to, 2);                       // 48 hours
  assert.match(f.noticePeriod.toText.en, /^48 hours$/);
  assert.equal(f.noticePeriod.worse, true);
  assert.deepEqual(f.priceChange.from, { on: false, noticeDays: null });
  assert.deepEqual(f.priceChange.to, { on: true, noticeDays: 14 });
  assert.equal(f.earlyCancelFee.direction, 'unclear');      // "no cancellation fee" was dropped, nothing replaces it
  assert.equal(f.earlyCancelFee.worse, false);
  assert.equal(f.minTerm, undefined);
  // the 30 -> 14 days notice for price changes is worse, between the two later versions
  const g = byField(diffTerms(mi.versions[1].text, mi.versions[2].text));
  assert.deepEqual([g.priceChange.from.noticeDays, g.priceChange.to.noticeDays], [30, 14]);
  assert.equal(g.priceChange.worse, true);
});

test('commitment changes, English (pasted text, registered letter and written notice)', () => {
  const r = diffTerms(
    'Premium costs €12 per month. You can cancel online at any time in your account. No cancellation fees apply.',
    'Premium costs €12 per month. The minimum term is 6 months. Cancellation requires 30 days\' written notice and must be sent by registered letter. An early termination fee of €50 applies.');
  const f = byField(r);
  assert.equal(f.price, undefined);
  assert.equal(f.minTerm.to, 6);
  assert.equal(f.noticePeriod.to, 30);
  assert.equal(f.cancelChannel.from, 'online');
  assert.equal(f.cancelChannel.to, 'post');
  assert.match(f.cancelChannel.toText.en, /by letter only/);
  assert.deepEqual([f.earlyCancelFee.from, f.earlyCancelFee.to], [false, true]);
  assert.ok(r.commitmentChanges.every((c) => c.worse));
});

test('commitment changes, Dutch', () => {
  const r = diffTerms(
    'Het abonnement kost € 9,99 per maand. Er is geen minimale looptijd. Je kan op elk moment online opzeggen via je account. Er zijn geen opzegkosten.',
    'Het abonnement kost € 11,99 per maand. De minimale looptijd bedraagt 12 maanden. Opzeggen kan enkel per aangetekende brief, met een opzegtermijn van 2 maanden. ' +
    'Bij vroegtijdige opzegging is een verbrekingsvergoeding verschuldigd. Het abonnement wordt stilzwijgend verlengd voor een periode van 12 maanden. Wij kunnen de prijzen jaarlijks indexeren.');
  assert.equal(r.lang, 'nl');
  const f = byField(r);
  assert.deepEqual([f.price.from.amount, f.price.to.amount], [9.99, 11.99]);
  assert.deepEqual([f.minTerm.from, f.minTerm.to], [0, 12]);
  assert.equal(f.noticePeriod.to, 60);
  assert.match(f.noticePeriod.toText.nl, /^2 maanden$/);
  assert.equal(f.cancelChannel.to, 'post');
  assert.match(f.cancelChannel.toText.nl, /per brief/);
  assert.deepEqual([f.earlyCancelFee.from, f.earlyCancelFee.to], [false, true]);
  assert.deepEqual(f.autoRenew.to, { on: true, months: 12 });
  assert.equal(f.priceChange.to.on, true);
  assert.equal(r.commitmentChanges.length, 7);
  assert.ok(r.commitmentChanges.every((c) => c.worse));
  assert.match(f.minTerm.say.nl, /^Minimale looptijd: geen → 12 maanden, slechter voor jou$/);
});

test('a better change is called better', () => {
  const f = byField(diffTerms('The minimum term is 12 months. Cancel only by phone.', 'The minimum term is 1 month. Cancel online in your account.'));
  assert.equal(f.minTerm.direction, 'better');
  assert.equal(f.cancelChannel.direction, 'better');
  assert.equal(f.minTerm.worse, false);
});

test('every commitment quote is a verbatim sentence of its own version', () => {
  for (const doc of history.docs) {
    const vs = doc.versions;
    for (let i = 0; i < vs.length; i++) for (let j = 0; j < vs.length; j++) {
      if (i === j) continue;
      const r = diffTerms(vs[i].text, vs[j].text);
      for (const c of r.commitmentChanges) {
        if (c.quotes.old) assert.ok(vs[i].text.includes(c.quotes.old), doc.id + ' old ' + c.field);
        if (c.quotes.new) assert.ok(vs[j].text.includes(c.quotes.new), doc.id + ' new ' + c.field);
        for (const l of ['en', 'nl', 'fr', 'de']) { assert.ok(c.say[l] && c.label[l] && c.fromText[l] && c.toText[l]); }
      }
    }
  }
});

test('fast enough for a phone: a full comparison takes a few ms after warm-up', () => {
  const nr = history.docs[0].versions;
  diffTerms(nr[0].text, nr[2].text);
  const t0 = performance.now();
  for (let k = 0; k < 10; k++) diffTerms(nr[0].text + ' ' + k, nr[2].text);
  assert.ok((performance.now() - t0) / 10 < 50);
  // a long pasted text stays bounded
  const big = Array.from({ length: 1500 }, (_, i) => 'Clause ' + i + ' says the customer may cancel online.').join('\n');
  const t1 = performance.now();
  const r = diffTerms(big, big.replace('Clause 700 says', 'Clause 700 now says'));
  assert.equal(r.stats.changed, 1);
  assert.ok(performance.now() - t1 < 3000);
});

test('sha256 matches Node crypto', () => {
  for (const s of ['', 'abc', history.docs[0].versions[2].text, 'été 9,99 € — ’quotes’']) {
    assert.equal(termsDiff.sha256(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

// ---------------------------------------------------------------------------------------------------------------
test('terms history: dated, ordered, fictional domains, newest matches the scene fine print', () => {
  assert.equal(history.docs.length, 2);
  for (const d of history.docs) {
    assert.match(d.domain, /\.example$/);
    assert.ok(d.versions.length >= 3);
    const dates = d.versions.map((v) => v.date);
    assert.deepEqual(dates.slice().sort(), dates);
    assert.ok(dates.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && x <= '2026-12-10'));
  }
  const nightreelScene = readFileSync(path.join(here, '../scenes/nightreel.js'), 'utf8');
  assert.ok(nightreelScene.includes('période d\\\'engagement de 12 mois') || nightreelScene.includes("période d'engagement de 12 mois"));
  const miraScene = readFileSync(path.join(here, '../scenes/mira.js'), 'utf8');
  assert.ok(miraScene.includes('Memories+ costs €7.99 per month'));
  assert.ok(history.docs[1].versions[2].text.includes('Memories+ costs €7.99 per month'));
});

test('fairness table is derived from the audit file only', () => {
  const f = history.fairness(audit);
  assert.equal(f.rows.length, audit.sectors.length);
  assert.equal(f.total.scored, audit.scored);
  assert.equal(f.total.withPattern, audit.atLeast1);
  assert.equal(f.total.gated, audit.gated);
  for (const r of f.rows) {
    const s = audit.sectors.find((x) => x.name === r.sector);
    assert.ok(s);
    assert.equal(r.scored, s.scored);
    assert.equal(r.withPattern, s.atLeast1);
    assert.equal(r.gated, s.gated);
    if (s.scored) assert.equal(r.withPatternShare, s.atLeast1 / s.scored); else assert.equal(r.withPatternShare, null);
  }
  // sorted by share, unscored sectors last
  const shares = f.rows.filter((r) => r.withPatternShare != null).map((r) => r.withPatternShare);
  assert.deepEqual(shares, shares.slice().sort((a, b) => b - a));
  assert.equal(history.fairness(null), null);
  assert.equal(f.from, audit.dateRange.from);
});

test('watch view registers as id watch, order 7, without touching the DOM at load', () => {
  const touched = [];
  const ctx = { console, document: new Proxy({}, { get(_, k) { touched.push('document.' + String(k)); return () => null; } }) };
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['core/veto-diff.js', 'data/terms-history.js', 'app/watch.js']) {
    vm.runInContext(readFileSync(path.join(here, '..', f), 'utf8'), ctx, { filename: f });
  }
  const v = ctx.Veto.views.find((x) => x.id === 'watch');
  assert.ok(v);
  assert.equal(v.order, 7);
  assert.equal(v.title, 'Terms watch');
  assert.equal(typeof ctx.Veto.diffTerms, 'function');
  assert.equal(typeof ctx.Veto.termsHistory.fairness, 'function');
  assert.deepEqual(touched, []);
});

test('shipped files: no network APIs, no inline handlers, no emoji, no banned words', () => {
  const banned = /\b(?:seamless(?:ly)?|cutting[- ]edge|unlock(?:s|ing)?|empower(?:s|ing|ment)?|harness(?:es|ing)?|revolutioni[sz]e|AI[- ]powered|game[- ]chang\w*|next[- ]gen(?:eration)?|supercharg\w*)\b/i;
  for (const f of ['core/veto-diff.js', 'data/terms-history.js', 'app/watch.js']) {
    const src = readFileSync(path.join(here, '..', f), 'utf8');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|sendBeacon|new\s+EventSource/.test(src), f + ' network');
    assert.ok(!/\son[a-z]+\s*=\s*["']/.test(src), f + ' inline handler');
    assert.ok(!/[\u{1F000}-\u{1FAFF}\u{2728}\u{2B50}\u{2B55}\u{FE0F}]/u.test(src), f + ' emoji');
    assert.ok(!banned.test(src), f + ' banned word ' + (banned.exec(src) || [''])[0]);
    assert.ok(!/\balert\(|\bconfirm\(|\bprompt\(|window\.open/.test(src), f + ' dialogs');
  }
});

// ---- Audit fixes (15 Dec, money bucket): amounts read with the engine's parser, a currency is part of a price ----
const priceOf = (text) => {
  const c = diffTerms('Nothing here.', text).commitmentChanges.find((x) => x.field === 'price');
  return c && c.to;
};

test('diff money: every format and currency is read, with its own currency', () => {
  for (const [text, amount, currency] of [
    ['The price is 1 299,99 EUR per month.', 1299.99, 'EUR'], ['The price is 12345 EUR per month.', 12345, 'EUR'], ['Pay USD 12.50 per month.', 12.5, 'USD'],
    ['Pay £12 a month.', 12, 'GBP'], ["Pay CHF 1'234.50 per month.", 1234.5, 'CHF'], ['Płacisz 199 zł miesięcznie, 199 zł per month.', 199, 'PLN'], ['Pay 4,50 € per month.', 4.5, 'EUR']
  ]) {
    const p = priceOf(text);
    assert.ok(p, text);
    assert.equal(p.amount, amount, text);
    assert.equal(p.currency, currency, text);
  }
});

test('diff money: €10 and $10 (or CHF 10) are not ranked; the same currency still is', () => {
  const d = (a, b) => diffTerms(a, b).commitmentChanges.find((x) => x.field === 'price');
  const x = d('Price: €10 per month.', 'Price: $10 per month.');
  assert.equal(x.direction, 'unclear');
  assert.equal(x.worse, false);
  assert.equal(x.incomparable, true);
  const y = d('Price: €10 per month.', 'Price: CHF 8 per month.');
  assert.equal(y.direction, 'unclear', 'a smaller number in another currency is not "better"');
  assert.equal(d('Price: €10 per month.', 'Price: €12 per month.').direction, 'worse');
  assert.equal(d('Price: $10 per month.', 'Price: $8 per month.').direction, 'better');
  assert.equal(d('Price: £10 per month.', 'Price: £10 per month.'), undefined, 'no change, no entry');
});

test('diff money: a channel swap of equal weight is a change, not silence', () => {
  const d = (a, b) => diffTerms(a, b).commitmentChanges.find((x) => x.field === 'cancelChannel');
  const swap = d('You can cancel by phone.', 'You can cancel by post.');
  assert.ok(swap);
  assert.deepEqual([swap.fromAll, swap.toAll], [['phone'], ['post']]);
  const more = d('You can cancel online.', 'You can cancel online or by phone.');
  assert.ok(more && more.worse === false && more.direction === 'changed');
  assert.equal(d('You can cancel online.', 'You can cancel online.'), undefined);
});

test('diff money: without the core loaded the stand-in reads the same numerals and currencies', () => {
  const sb = { console };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(readFileSync(path.join(here, '..', 'core', 'veto-diff.js'), 'utf8'), sb);
  const alone = sb.Veto.diffTerms;
  const to = (text) => { const c = alone('Nothing.', text).commitmentChanges.find((x) => x.field === 'price'); return c && c.to; };
  for (const [text, amount, currency] of [['Price 1 299,99 EUR per month.', 1299.99, 'EUR'], ['Price 12345 EUR per month.', 12345, 'EUR'], ["Price CHF 1'234.50 per month.", 1234.5, 'CHF'], ['Price USD 12.50 per month.', 12.5, 'USD'], ['Price £12 a month.', 12, 'GBP']]) {
    const p = to(text);
    assert.ok(p, text);
    assert.deepEqual([p.amount, p.currency], [amount, currency], text);
  }
  assert.equal(alone('Price: €10 per month.', 'Price: $10 per month.').commitmentChanges[0].direction, 'unclear');
});
