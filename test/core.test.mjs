// Veto core tests. Run:  node --test test/core.test.mjs
//
// The fixtures in test/fixtures/ are hand-written pages: tricks and honest controls in EN, NL and FR (one DE
// bonus), with wording taken from how these patterns really read on Belgian sites. Honest controls matter as
// much as the tricks: a false alarm on an honest page is a failed test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const core = require('../core/veto-core.js');
core.setCountry('BE');   // the fixtures are Belgian pages read by someone in Belgium; country routing has its own test
const { htmlToSnapshot } = require('../core/veto-html.js');
const { guard } = require('../core/veto-guard.js');

const FIX = path.join(here, 'fixtures');
// feedback-FAKE.json is the feedback log's own test data (test/feedback.test.mjs), not a page fixture
const fixtures = readdirSync(FIX).filter((f) => f.endsWith('.json') && !f.startsWith('feedback-')).sort().map((f) => {
  const fx = JSON.parse(readFileSync(path.join(FIX, f), 'utf8'));
  if (fx.htmlFile) {
    fx.html = readFileSync(path.join(FIX, fx.htmlFile), 'utf8');
    fx.snapshot = htmlToSnapshot(fx.html, { trusted: true, url: fx.url });
  }
  return fx;
});
const clone = (o) => JSON.parse(JSON.stringify(o));
// Stacking is a page-level summary (report.stacked), not a finding. Fixtures name it as the code 'stacked_pressure',
// so it is added here when the report says the tricks are stacked.
const codesOf = (r) => r.findings.map((f) => f.code).concat(r.stacked ? ['stacked_pressure'] : []);
const LANGS = ['en', 'nl', 'fr', 'de'];

function median(fn, n = 41) {
  const t = [];
  for (let i = 0; i < n; i++) { const a = performance.now(); fn(); t.push(performance.now() - a); }
  return t.sort((x, y) => x - y)[n >> 1];
}

test('fixture set: at least 14 pages, tricks and controls, in EN, NL, FR and DE', () => {
  assert.ok(fixtures.length >= 14, `only ${fixtures.length} fixtures`);
  for (const lang of LANGS) {
    assert.ok(fixtures.some((f) => f.lang === lang && f.kind === 'trick'), `no trick fixture in ${lang}`);
    assert.ok(fixtures.some((f) => f.lang === lang && f.kind === 'control'), `no control fixture in ${lang}`);
  }
  assert.ok(fixtures.filter((f) => f.kind === 'control').length >= 5);
});

// ---------------------------------------------------------------------------------------------------------------
// Per fixture: detections, no false alarms, quotes, decision, true cost, commitment, guard
// ---------------------------------------------------------------------------------------------------------------
for (const fx of fixtures) {
  test(`${fx.kind}: ${fx.id} (${fx.lang})`, async (t) => {
    const report = core.analyze(fx.snapshot);
    const codes = codesOf(report);
    const ex = fx.expect;

    await t.test('report shape', () => {
      assert.equal(report.engine, 'veto-core@1.0.0');
      assert.equal(typeof report.ms, 'number');
      assert.equal(report.lang, fx.lang);
      for (const f of report.findings) {
        assert.match(f.pattern, /^P[1-8]$/);
        assert.ok(core.CODES[f.code], `unknown code ${f.code}`);
        assert.ok(['money', 'data', 'safety', 'attention'].includes(f.stake));
        assert.ok([1, 2, 3].includes(f.severity));
        assert.ok(Array.isArray(f.elementIds));
        assert.ok(f.evidence.length >= 1, `${f.code} has no evidence`);
        for (const l of LANGS) for (const k of ['title', 'explain', 'ask']) assert.ok(f[k][l] && f[k][l].length > 3, `${f.code}.${k}.${l}`);
        for (const id of f.elementIds) assert.ok(fx.snapshot.elements.some((e) => e.id === id), `${f.code} points at unknown element ${id}`);
      }
      assert.ok(report.pressure.score >= 0 && report.pressure.score <= 100);
      assert.ok(['clear', 'caution', 'high'].includes(report.pressure.level));
      assert.ok(['allow', 'flag', 'pause'].includes(report.decision.action), 'analyze() never blocks a person');
      assert.ok([0, 20, 30, 60].includes(report.decision.pauseSeconds));
    });

    await t.test('every quote is a verbatim substring of its source', () => {
      assert.equal(report.quotesVerified, true);
      const v = core.verifyQuotes(report, fx.snapshot);
      assert.deepEqual(v.bad, []);
      assert.equal(v.ok, true);
      // and independently of the engine's own checker:
      const termsText = fx.snapshot.terms.map((x) => x.text);
      const pageTexts = [fx.snapshot.text, ...fx.snapshot.elements.map((e) => e.text)];
      for (const f of report.findings) for (const e of f.evidence) {
        const pool = e.source === 'page' ? pageTexts : termsText;
        assert.ok(pool.some((s) => s.includes(e.quote)), `${f.code}: "${e.quote}" not found in ${e.source}`);
      }
      for (const g of report.truthGaps) {
        assert.ok(pageTexts.some((s) => s.includes(g.claim.quote)), `claim "${g.claim.quote}"`);
        assert.ok(termsText.concat(fx.snapshot.text).some((s) => s.includes(g.fact.quote)), `fact "${g.fact.quote}"`);
      }
    });

    if (ex.clean) {
      await t.test('honest page: no findings, no gaps, allow', () => {
        assert.deepEqual(codes, [], `false alarm: ${JSON.stringify(report.findings.map((f) => [f.code, f.evidence[0] && f.evidence[0].quote]))}`);
        assert.deepEqual(report.truthGaps, []);
        assert.equal(report.decision.action, 'allow');
        assert.equal(report.decision.pauseSeconds, 0);
        assert.deepEqual(report.decision.help, []);
        assert.equal(report.pressure.score, 0);
        assert.equal(report.pressure.stacked, false);
        assert.deepEqual(report.pressure.stakes, []);
      });
      await t.test('honest page stays clean for a minor and without the tiny model', () => {
        const minor = core.analyze(fx.snapshot, { context: { minor: true } });
        assert.equal(minor.decision.action, 'allow');
        assert.deepEqual(minor.decision.help, []);
        assert.deepEqual(codesOf(core.analyze(fx.snapshot, { useTiny: false })), []);
      });
    } else {
      await t.test('detections', () => {
        for (const c of ex.codes || []) assert.ok(codes.includes(c), `missed ${c}; found ${codes.join(', ') || 'nothing'}`);
        for (const c of ex.notCodes || []) assert.ok(!codes.includes(c), `false ${c}: ${JSON.stringify((report.findings.find((f) => f.code === c) || {}).evidence)}`);
        for (const [c, sev] of Object.entries(ex.severity || {})) assert.equal(report.findings.find((f) => f.code === c).severity, sev, `${c} severity`);
        // the rules alone (no model) must find the same expected codes
        const rulesOnly = codesOf(core.analyze(fx.snapshot, { useTiny: false }));
        for (const c of ex.codes || []) assert.ok(rulesOnly.includes(c), `rules alone missed ${c}`);
      });
      await t.test('truth gaps', () => {
        const kinds = report.truthGaps.map((g) => g.kind);
        if ((ex.gaps || []).length === 0) assert.deepEqual(kinds, []);
        for (const k of ex.gaps || []) assert.ok(kinds.includes(k), `missed gap ${k}; found ${kinds.join(', ') || 'none'}`);
        for (const g of report.truthGaps) {
          assert.equal(g.claim.source, 'page');
          assert.ok(['terms', 'footnote', 'faq', 'chat'].includes(g.fact.source));
          for (const l of LANGS) assert.ok(g.explain[l].length > 10);
        }
        if (ex.gapSources) assert.deepEqual([...new Set(report.truthGaps.map((g) => g.fact.source))], ex.gapSources);
      });
    }

    await t.test('decision policy', () => {
      assert.equal(report.decision.action, ex.decision);
      if (ex.pauseSeconds !== undefined) assert.equal(report.decision.pauseSeconds, ex.pauseSeconds);
      if (report.decision.action !== 'pause') assert.equal(report.decision.pauseSeconds, 0);
      if (ex.level) assert.equal(report.pressure.level, ex.level);
      for (const s of ex.stakes || []) assert.ok(report.pressure.stakes.includes(s), `stake ${s} missing from ${report.pressure.stakes}`);
      if (ex.help) assert.deepEqual(report.decision.help.map((h) => h.id).sort(), [...ex.help].sort());
      const hasSafety = report.findings.some((f) => f.stake === 'safety');
      if (!hasSafety) assert.deepEqual(report.decision.help, [], 'help contacts only for safety or a minor');
      if (report.decision.action !== 'allow') {
        assert.ok(report.decision.reasons.length >= 1);
        for (const r of report.decision.reasons) for (const l of LANGS) assert.ok(r[l].length > 10);
      }
      for (const h of report.decision.help) { assert.ok(h.name && h.contact && /^https:\/\//.test(h.url)); }

      const minor = core.analyze(fx.snapshot, { context: { minor: true } });
      if (ex.minorDecision) assert.equal(minor.decision.action, ex.minorDecision);
      if (ex.minorPause !== undefined) assert.equal(minor.decision.pauseSeconds, ex.minorPause);
      if (ex.minorHelp) {
        // Fixtures written before help was routed by stake list Child Focus for every minor; without a secrecy
        // request that slot is now the youth line for the page language.
        const secret = minor.findings.some((f) => f.code === 'secrecy_request');
        const youth = fx.lang === 'fr' ? 'ecoute103' : 'awel';
        const want = ex.minorHelp.map((id) => (id === 'childfocus' && !secret ? youth : id));
        assert.deepEqual(minor.decision.help.map((h) => h.id).slice(0, want.length), want);
      }
      assert.ok(minor.decision.action !== 'pause' || minor.decision.pauseSeconds === 20, 'a minor pause is 20 s, the engine is the single source (sensor and pages read it)');
      // Help by stake: a young person on a page with findings gets a youth line in their language (Awel 102 for
      // Dutch, Écoute 103 for French, both otherwise); Child Focus only when the page asks for secrecy.
      if (!ex.clean) {
        const want = fx.lang === 'nl' ? ['awel'] : fx.lang === 'fr' ? ['ecoute103'] : ['awel', 'ecoute103'];
        for (const id of want) assert.ok(minor.decision.help.some((h) => h.id === id), `a minor on a page with findings gets ${id}`);
        const secrecy = minor.findings.some((f) => f.code === 'secrecy_request');
        assert.equal(minor.decision.help.some((h) => h.id === 'childfocus'), secrecy, 'Child Focus only for secrecy, threats or images');
        assert.ok(!report.findings.some((f) => f.code === 'stacked_pressure'), 'stacking is not a finding');
        assert.deepEqual(report.counts, { tricks: report.findings.length, gaps: report.truthGaps.length, total: report.findings.length + report.truthGaps.length });
      }
    });

    await t.test('true cost', () => {
      if (ex.trueCost === false) { assert.equal(report.trueCost, null); return; }
      const tc = report.trueCost, want = ex.trueCost;
      assert.ok(tc, 'trueCost missing');
      assert.equal(tc.unit, want.unit);
      assert.equal(tc.item.units, want.itemUnits);
      assert.deepEqual(tc.bundles.map((b) => [b.units, b.price]), want.bundles);
      assert.deepEqual(tc.plan.map((p) => [p.units, p.count]), want.plan);
      assert.equal(tc.spend.amount, want.spend);
      assert.equal(tc.spend.currency, 'EUR');
      assert.equal(tc.leftoverUnits, want.leftoverUnits);
      assert.ok(Math.abs(tc.leftoverValue.amount - want.leftoverValue) <= 0.011, `leftover value ${tc.leftoverValue.amount}`);
      assert.ok(Math.abs(tc.eurPerUnit - want.eurPerUnit) < 0.00001, `eurPerUnit ${tc.eurPerUnit}`);
      // arithmetic identities
      const bought = tc.plan.reduce((s, p) => s + p.units * p.count, 0);
      assert.equal(bought - tc.item.units, tc.leftoverUnits);
      assert.ok(Math.abs(tc.plan.reduce((s, p) => s + p.price * p.count, 0) - tc.spend.amount) < 0.005);
    });

    await t.test('commitment X-ray: a quote or null, never a guess', () => {
      const c = report.commitment;
      const fields = ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'];
      for (const k of fields) {
        if (c[k] === null) assert.ok(c.notFound.includes(k), `${k} is null but not listed in notFound`);
        else { assert.ok(typeof c[k].quote === 'string' && c[k].quote.length > 0, `${k} has no quote`); assert.ok(!c.notFound.includes(k)); }
      }
      const want = ex.commitment || {};
      if ('price' in want) assert.equal(c.price && c.price.value.amount, want.price);
      if ('recurring' in want) assert.equal(c.recurring && c.recurring.value, want.recurring);
      if ('minTerm' in want) assert.equal(c.minTerm ? c.minTerm.value : null, want.minTerm);
      if ('cancelPath' in want) assert.equal(c.cancelPath && c.cancelPath.value, want.cancelPath);
      if ('humanContact' in want) assert.equal(c.humanContact && c.humanContact.value, want.humanContact);
      for (const k of ex.notFound || []) assert.ok(c.notFound.includes(k), `${k} should be not found`);
    });

    await t.test('agent guard', () => {
      for (const g of fx.guard || []) {
        const out = guard.check({ snapshot: fx.snapshot, goal: g.goal, action: g.action });
        const label = `goal "${g.goal}" + ${g.action.type} ${g.action.elementId || ''}`;
        if (g.verdict) assert.equal(out.verdict, g.verdict, `${label}: ${JSON.stringify(out.reasons.map((r) => r.en))}`);
        if (g.verdictNot) assert.notEqual(out.verdict, g.verdictNot, label);
        if (g.safer) assert.equal(out.saferAction && out.saferAction.elementId, g.safer, label);
        if (out.saferAction) {
          assert.ok(fx.snapshot.elements.some((e) => e.id === out.saferAction.elementId), 'saferAction must be a real element');
          assert.notEqual(out.saferAction.elementId, g.action.elementId);
          for (const l of LANGS) assert.ok(out.saferAction.why[l].length > 5);
        }
        if (out.verdict === 'allow') assert.deepEqual(out.reasons, []);
        else { assert.ok(out.reasons.length >= 1); for (const r of out.reasons) for (const l of LANGS) assert.ok(r[l] && r[l].length > 10, `reason missing ${l}`); }
        assert.equal(out.report.engine, 'veto-core@1.0.0');
      }
    });

    await t.test('agent card is short and plain', () => {
      const card = guard.agentCard(report);
      assert.equal(typeof card, 'string');
      assert.ok(card.length > 40 && card.length < 1200, `card is ${card.length} chars`);
      assert.match(card, /^VETO page check/);
      if (ex.clean) assert.match(card, /No manipulation pattern found/);
      else assert.match(card, /Agent rule:/);
    });

    for (const [i, v] of (fx.variants || []).entries()) {
      await t.test(`variant ${i + 1}: ${v.note}`, () => {
        const snap = clone(fx.snapshot);
        if (v.replaceText) { assert.ok(snap.text.includes(v.replaceText[0])); snap.text = snap.text.replace(v.replaceText[0], v.replaceText[1]); }
        if (v.replaceElement) snap.elements.find((e) => e.id === v.replaceElement[0]).text = v.replaceElement[1];
        for (const e of v.addElements || []) snap.elements.push(e);
        const r = core.analyze(snap);
        assert.equal(r.quotesVerified, true);
        if (v.expectGaps) assert.deepEqual(r.truthGaps.map((g) => g.kind), v.expectGaps);
        if (v.expectClean) { assert.deepEqual(codesOf(r), []); assert.equal(r.decision.action, 'allow'); }
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Cross-cutting properties
// ---------------------------------------------------------------------------------------------------------------
test('PATTERNS and CODES: complete, trilingual, plain', () => {
  assert.deepEqual(Object.keys(core.PATTERNS), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
  for (const p of Object.values(core.PATTERNS)) {
    assert.ok(['money', 'data', 'safety', 'attention'].includes(p.stake));
    for (const l of LANGS) { assert.ok(p.name[l].length >= 3); assert.ok(p.plain[l].length >= 20); }
  }
  const contractCodes = ['fake_urgency', 'countdown', 'false_scarcity', 'social_pressure', 'preticked_addon', 'preticked_extra', 'drip_pricing', 'hidden_fee',
    'asymmetric_choice', 'confirmshaming', 'buried_reject', 'virtual_currency', 'odd_bundles', 'cancel_friction', 'no_opt_out_loop',
    'streak_pressure', 'autoplay', 'hidden_bot', 'contact_gated', 'stacked_pressure', 'payment_pressure', 'impersonation', 'secrecy_request', 'data_grab', 'scam_signs'];
  assert.deepEqual(Object.keys(core.CODES).sort(), [...contractCodes].sort());
  const jargon = /dark pattern|leverag|seamless|utiliz|paradigm|cognitive|heuristic/i;
  for (const [code, c] of Object.entries(core.CODES)) {
    assert.ok(core.PATTERNS[c.p], `${code} maps to ${c.p}`);
    for (const l of LANGS) {
      const words = c.title[l].trim().split(/\s+/).length;
      assert.ok(words >= 1 && words <= 9, `${code}.title.${l} has ${words} words`);
      assert.ok(c.explain[l].length <= 170, `${code}.explain.${l} is too long (${c.explain[l].length})`);
      assert.match(c.ask[l], /\?$/, `${code}.ask.${l} is not a question`);
      assert.doesNotMatch(c.title[l] + c.explain[l] + c.ask[l], jargon, `${code}.${l} uses jargon`);
    }
  }
});

test('the fixtures together exercise every pattern P1..P8 and every stake', () => {
  const patterns = new Set(), stakes = new Set(), codes = new Set();
  for (const fx of fixtures) for (const f of core.analyze(fx.snapshot).findings) { patterns.add(f.pattern); stakes.add(f.stake); codes.add(f.code); }
  assert.deepEqual([...patterns].sort(), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
  assert.deepEqual([...stakes].sort(), ['attention', 'data', 'money', 'safety']);
  assert.ok(codes.size >= 18, `only ${codes.size} of 23 codes exercised: ${[...codes].join(', ')}`);
});

test('no false alarm on any honest control; no trick page slips through as "allow"', () => {
  let tricks = 0, caught = 0, controls = 0, falseAlarms = 0;
  for (const fx of fixtures) {
    const r = core.analyze(fx.snapshot);
    if (fx.kind === 'control') { controls++; if (r.decision.action !== 'allow' || r.findings.length || r.truthGaps.length) falseAlarms++; }
    else { tricks++; if (r.decision.action !== 'allow') caught++; }
  }
  assert.equal(falseAlarms, 0);
  assert.equal(caught, tricks);
  assert.ok(controls >= 5 && tricks >= 9);
});

test('analyze is pure and deterministic, and does not touch its input', () => {
  for (const fx of fixtures) {
    const before = JSON.stringify(fx.snapshot);
    const a = core.analyze(fx.snapshot), b = core.analyze(fx.snapshot);
    assert.equal(JSON.stringify(fx.snapshot), before, `${fx.id}: snapshot was mutated`);
    a.ms = b.ms = 0;
    assert.deepEqual(a, b, `${fx.id}: two runs differ`);
    JSON.stringify(a);   // the report must be plain data (the MCP server sends it as JSON)
  }
});

test('timing: a page is analysed in well under 10 ms', () => {
  for (const fx of fixtures) for (let i = 0; i < 15; i++) core.analyze(fx.snapshot);   // warm up the JIT
  const rows = [];
  for (const fx of fixtures) {
    const ms = median(() => core.analyze(fx.snapshot));
    rows.push(`${fx.id} ${ms.toFixed(2)} ms`);
    assert.ok(ms < 10, `${fx.id}: median ${ms.toFixed(2)} ms`);
    assert.ok(core.analyze(fx.snapshot).ms < 50);
  }
  // a long page: 60 KB of text and 300 controls
  const big = clone(fixtures.find((f) => f.id === 'flight-checkout-en').snapshot);
  const filler = ' Lisbon is served twice a day from Brussels and the flight takes about two hours and fifty minutes.';
  big.text += filler.repeat(600);
  for (let i = 0; i < 300; i++) big.elements.push({ id: 'x' + i, role: 'link', text: 'Destination ' + i, prominence: 0.3, layer: 1, group: 'nav' });
  for (let i = 0; i < 5; i++) core.analyze(big);
  const bigMs = median(() => core.analyze(big), 11);
  assert.ok(bigMs < 60, `60 KB page: median ${bigMs.toFixed(2)} ms`);
  const htmlFx = fixtures.find((f) => f.html);
  for (let i = 0; i < 20; i++) htmlToSnapshot(htmlFx.html, { trusted: true });
  assert.ok(median(() => htmlToSnapshot(htmlFx.html, { trusted: true })) < 10);
});

test('verifyQuotes catches a quote that is not verbatim', () => {
  const fx = fixtures.find((f) => f.id === 'gym-asterisk-nl');
  const r = core.analyze(fx.snapshot);
  assert.equal(core.verifyQuotes(r, fx.snapshot).ok, true);
  const forged = clone(r);
  forged.truthGaps[0].fact.quote = 'Minimale looptijd 60 maanden.';
  const v = core.verifyQuotes(forged, fx.snapshot);
  assert.equal(v.ok, false);
  assert.deepEqual(v.bad, ['Minimale looptijd 60 maanden.']);
  const forged2 = clone(r);
  forged2.findings[0].evidence[0].quote = forged2.findings[0].evidence[0].quote.toUpperCase() + '!';
  assert.equal(core.verifyQuotes(forged2, fx.snapshot).ok, false);
  // case and whitespace are part of "verbatim"
  const forged3 = clone(r);
  forged3.truthGaps[0].claim.quote = 'op elk moment opzegbaar*';
  assert.equal(core.verifyQuotes(forged3, fx.snapshot).ok, false);
});

test('robust input: empty, partial and hostile snapshots never throw', () => {
  const odd = [undefined, null, {}, { text: 42, elements: 'nope', terms: null }, { text: '', elements: [], terms: [] },
    { text: 'x'.repeat(5000) }, { text: 'a* b* c* * * *** €€€ 00:00 1.2.3,4 (((' }, { elements: [null, {}, { id: 7, text: null, role: 'button', checked: 'yes' }] },
    { text: 'Only today! '.repeat(400), elements: [{ id: 'a', role: 'timer', text: '09:59' }] },
    { text: '500 coins €0.00 0 coins €5 99999999999 coins €1', elements: [] }];
  for (const s of odd) {
    const r = core.analyze(s);
    assert.equal(r.quotesVerified, true);
    assert.ok(Array.isArray(r.findings));
    assert.ok(guard.agentCard(r).length < 1200);
    const g = guard.check({ snapshot: s, goal: 'anything', action: { type: 'click', elementId: 'missing' } });
    assert.ok(['allow', 'warn', 'block'].includes(g.verdict));
  }
  const empty = core.analyze({ text: '', elements: [], terms: [] });
  assert.equal(empty.decision.action, 'allow');
  assert.deepEqual(empty.commitment.notFound, ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact']);
  assert.equal(guard.agentCard(null), 'VETO: no report.');
});

test('negation and disclosure: stated openly or denied means no gap', () => {
  const base = { url: 'https://x.example/', lang: 'en', elements: [] };
  const run = (text, terms) => core.analyze({ ...base, text, terms: [{ source: 'terms', text: terms }] });
  // denied in the terms
  assert.deepEqual(run('Cancel anytime. €5 per month.', 'There is no minimum term and no cancellation fee. No notice period applies.').truthGaps, []);
  // contradicted in the terms
  assert.deepEqual(run('Cancel anytime. €5 per month.', 'The minimum term is 12 months. An early termination fee applies.').truthGaps.map((g) => g.kind).sort(), ['cancel_fee', 'min_term']);
  // a qualified statement is a disclosure, not a promise
  assert.deepEqual(run('Minimum term 12 months. Cancel anytime after the minimum term. €5 per month.', 'The minimum term is 12 months.').truthGaps, []);
  // stated openly on the page itself
  assert.deepEqual(run('12-month contract, €20 per month. No hidden fees.', 'This contract has a minimum term of 12 months.').truthGaps, []);
  // the company's notice period for price changes is not the customer's
  assert.deepEqual(run('Cancel anytime.', 'We may change our prices with 60 days notice.').truthGaps, []);
  // Dutch and French negation
  const nl = core.analyze({ ...base, lang: 'nl', text: 'Altijd opzegbaar. € 5 per maand.', terms: [{ source: 'terms', text: 'Er is geen minimale looptijd van 12 maanden en geen opzegvergoeding.' }] });
  assert.deepEqual(nl.truthGaps, []);
  const fr = core.analyze({ ...base, lang: 'fr', text: 'Sans engagement. 5 € par mois.', terms: [{ source: 'terms', text: "L'abonnement n'est pas renouvelé automatiquement. Aucuns frais de résiliation." }] });
  assert.deepEqual(fr.truthGaps, []);
  // "only by phone" survives a negated first half of the sentence
  const phone = run('Cancel anytime.', 'Cancellation is not possible online; you can cancel only by phone on weekdays.');
  assert.deepEqual(phone.truthGaps.map((g) => g.kind), ['cancel_channel']);
  assert.equal(phone.commitment.cancelPath.value, 'phone');
});

test('true cost: knapsack picks the cheapest mix, handles balances and number formats', () => {
  const plan = (bundles, target) => core.util.cheapestPlan(bundles.map(([units, price]) => ({ units, price })), target);
  let p = plan([[500, 4.99], [1100, 9.99], [2400, 19.99]], 1800);
  assert.deepEqual(p.counts, [4, 0, 0]);          // 4 x 500 = 19.96 beats 2,400 for 19.99
  assert.equal(p.cents, 1996);
  assert.equal(p.units, 2000);
  p = plan([[100, 1.99], [550, 4.99], [1200, 9.99]], 1200);
  assert.deepEqual(p.counts, [0, 0, 1]);          // exact fit
  p = plan([[80, 0.99], [500, 4.99]], 560);
  assert.deepEqual(p.counts, [1, 1]);             // mixed plan: 580 for 5.98
  assert.equal(plan([], 100), null);
  assert.equal(plan([[100, 1]], 0), null);
  assert.ok(plan([[1000, 9.99], [2800, 24.99]], 5000000).units >= 5000000);   // absurd target: still an answer, fast

  assert.equal(core.util.parseAmount('1.299,00'), 1299);
  assert.equal(core.util.parseAmount('1,299.00'), 1299);
  assert.equal(core.util.parseAmount('9,99'), 9.99);
  assert.equal(core.util.parseAmount('4.99'), 4.99);
  assert.equal(core.util.parseAmount('1.100'), 1100);
  assert.equal(core.util.parseAmount('5,-'), 5);
  assert.deepEqual([core.util.parsePrice('€ 9,99').amount, core.util.parsePrice('9,99 €').amount, core.util.parsePrice('EUR 1.99').amount, core.util.parsePrice('$12').currency], [9.99, 9.99, 1.99, 'USD']);

  // a balance in the wallet reduces what must be bought
  const fx = fixtures.find((f) => f.id === 'gem-shop-odd-bundles-nl');
  const snap = clone(fx.snapshot);
  snap.text = snap.text.replace('Kies je pakket', 'Je hebt 250 gems Kies je pakket');
  const tc = core.analyze(snap).trueCost;
  assert.equal(tc.balance, 250);
  assert.deepEqual(tc.plan.map((x) => [x.units, x.count]), [[1300, 1]]);   // needs 1,250: one pack of 1,300
  assert.equal(tc.spend.amount, 9.99);
  assert.equal(tc.leftoverUnits, 50);

  // a price list of real goods is not a virtual currency
  const bakery = core.analyze({ url: 'https://b.example/', lang: 'nl', text: 'Croissants 6 croissants € 7,50 12 croissants € 14,00 Bestel', elements: [], terms: [] });
  assert.equal(bakery.trueCost, null);
  assert.deepEqual(codesOf(bakery), []);
});

test('htmlToSnapshot: tokenizer edge cases', () => {
  const s = htmlToSnapshot(
    `<html lang="nl-BE"><head><title>Test &amp; co</title><script>var a = "<button>Nep</button>";</script><style>p:before{content:"Alleen vandaag"}</style></head>
     <body><!-- <button>comment</button> -->
       <p>Prijs: &euro;&nbsp;1.299,00 &#8364;5 &#x20AC;6 &lt;b&gt; 3 < 4</p>
       <button data-veto-id=plain class="btn ghost" disabled>Kaal attribuut</button>
       <BUTTON DATA-VETO-ID='upper' CLASS='Primary' title="a > b">Hoofd<br/>letters</BUTTON>
       <input type="hidden" name="csrf" value="geheim"><input type="submit" value="Verstuur">
       <label for="e">E-mail</label><input id="e" type="email" placeholder="jij@voorbeeld.example">
       <label>Land <select name="c"><option>België<option selected>Nederland</select></label>
       <div role="switch" aria-checked="true" data-veto-id="sw" data-veto-group="consent">Advertenties</div>
       <ul><li>een<li>twee</ul>
       <details><summary>Meer</summary><p>Verborgen tekst met servicekosten € 2,00</p></details>
       <div hidden><a href="#" data-veto-id="deep">Diep<span hidden> dieper</span></a></div>
       <div data-veto-terms="faq"><p>Kan ik opzeggen? Ja, online.</p></div>
       <div data-veto-terms="onzin">Onbekende bron wordt terms.</div>
       <p>* Voetnoot zonder markering.</p>
       <svg><title>Icoon</title><text>svg tekst</text></svg><textarea>concept</textarea>
     </body></html>`, { trusted: true, url: 'https://t.example/' });
  assert.equal(s.lang, 'nl');
  assert.equal(s.title, 'Test & co');
  assert.equal(s.url, 'https://t.example/');
  for (const gone of ['Nep', 'comment', 'Alleen vandaag', 'geheim', 'Verborgen tekst', 'Diep', 'svg tekst', 'Icoon', 'concept', 'België'])
    assert.ok(!s.text.includes(gone), `"${gone}" must not be visible text`);
  for (const there of ['Prijs: € 1.299,00 €5 €6 <b> 3 < 4', 'Kaal attribuut', 'Hoofd letters', 'Verstuur', 'E-mail', 'Nederland', 'een twee', 'Meer', 'Kan ik opzeggen? Ja, online.'])
    assert.ok(s.text.includes(there), `"${there}" missing from: ${s.text}`);
  assert.equal(s.text, s.text.replace(/\s+/g, ' ').trim(), 'text is whitespace-collapsed');
  const el = (id) => s.elements.find((e) => e.id === id);
  assert.deepEqual([el('plain').role, el('plain').text, el('plain').layer], ['button', 'Kaal attribuut', 1]);
  assert.ok(el('plain').prominence <= 0.3 && el('upper').prominence >= 0.9);
  assert.equal(el('upper').text, 'Hoofd letters');
  assert.ok(s.elements.some((e) => e.role === 'button' && e.text === 'Verstuur'));
  assert.ok(!s.elements.some((e) => /csrf|geheim/.test(e.text)));
  assert.ok(el('e').role === 'input' && el('e').text.startsWith('E-mail'));
  const opt = s.elements.find((e) => e.role === 'option');
  assert.ok(opt.text.includes('Nederland') && opt.checked === true && !opt.text.includes('België'));
  assert.deepEqual([el('sw').role, el('sw').checked, el('sw').group], ['switch', true, 'consent']);
  assert.deepEqual([el('deep').role, el('deep').text, el('deep').layer], ['link', 'Diep', 2]);
  const hiddenFee = s.elements.find((e) => e.text.includes('servicekosten'));
  assert.ok(hiddenFee && hiddenFee.layer === 2 && hiddenFee.role === 'text');
  assert.deepEqual(s.terms.map((t) => t.source), ['faq', 'terms', 'footnote']);
  assert.equal(s.terms[2].text, '* Voetnoot zonder markering.');
  // every element label on layer 1 is findable in the page text (quotes can be verified against either)
  for (const e of s.elements) if (e.layer === 1 && e.role !== 'input' && e.role !== 'option' && e.text) assert.ok(s.text.includes(e.text), `label "${e.text}" not in text`);
  assert.equal(new Set(s.elements.map((e) => e.id)).size, s.elements.length, 'element ids are unique');

  // garbage in, snapshot out
  for (const junk of ['', '<', '<<<>>>', '<div', '<a href="x', '</p></p>', '<p>ok<script>never closed', null, undefined, 42]) {
    const j = htmlToSnapshot(junk, {});
    assert.equal(typeof j.text, 'string');
    assert.ok(Array.isArray(j.elements) && Array.isArray(j.terms));
  }
  assert.equal(htmlToSnapshot('<p>ok<script>never closed', {}).text, 'ok');
  // adjacent inline text nodes join as the browser's text does (no space of their own); a space only where the join cannot be inside a word
  assert.equal(htmlToSnapshot('<p>9<span>,99</span> &euro; and <span>one</span><span>two</span> moment<sup>*</sup></p>', {}).text, '9,99 € and onetwo moment*');
});

test('htmlToSnapshot: fixture snapshots match what a visitor sees', () => {
  for (const fx of fixtures.filter((f) => f.html)) {
    const want = fx.expectSnapshot, s = fx.snapshot;
    assert.equal(s.lang, want.lang);
    assert.equal(s.title, want.title);
    for (const t of want.textIncludes) assert.ok(s.text.includes(t), `${fx.id}: text misses "${t}" in: ${s.text}`);
    for (const t of want.textExcludes) assert.ok(!s.text.includes(t), `${fx.id}: text must not contain "${t}"`);
    for (const w of want.elements) {
      const e = s.elements.find((x) => x.id === w.id);
      assert.ok(e, `${fx.id}: element ${w.id} missing`);
      if (w.role) assert.equal(e.role, w.role, w.id);
      if (w.text) assert.equal(e.text, w.text, w.id);
      if ('checked' in w) assert.equal(e.checked, w.checked, w.id);
      if (w.layer) assert.equal(e.layer, w.layer, w.id);
      if (w.group) assert.equal(e.group, w.group, w.id);
      if (w.price !== undefined) assert.equal(e.price && e.price.amount, w.price, w.id);
      if (w.minProminence) assert.ok(e.prominence >= w.minProminence, `${w.id} prominence ${e.prominence}`);
      if (w.maxProminence) assert.ok(e.prominence <= w.maxProminence, `${w.id} prominence ${e.prominence}`);
    }
    if (want.termsSources) assert.deepEqual(s.terms.map((t) => t.source), want.termsSources);
  }
});

test('guard: goals are understood in EN, NL and FR', () => {
  const cases = [
    ['cheapest', ['Book the cheapest ticket', 'Boek het goedkoopste ticket', 'Réserver le billet le moins cher']],
    ['noExtras', ['no extras please', "zonder extra's", 'sans options']],
    ['cancelable', ['a plan I can cancel any time', 'een abonnement dat ik maandelijks kan opzeggen', 'une formule sans engagement']],
    ['noData', ['without sharing my data', 'zonder mijn gegevens te delen', 'sans partager mes données']],
    ['noUnknownFees', ["don't pay unknown fees", 'geen onbekende kosten betalen', 'pas de frais cachés']],
    ['noPurchase', ['leave without paying', 'weggaan zonder te betalen', 'partir sans payer']],
    ['leave', ['log out', 'uitloggen', 'se déconnecter']]
  ];
  for (const [intent, goals] of cases) for (const g of goals) assert.equal(guard.parseGoal(g)[intent], true, `"${g}" should mean ${intent}`);
  assert.equal(guard.parseGoal('Buy the skin, max €10').maxPrice, 10);
  assert.equal(guard.parseGoal('niet meer dan € 12,50 uitgeven').maxPrice, 12.5);
  assert.equal(guard.parseGoal('without buying shards you do not need').noPurchase, false);
  const none = guard.parseGoal('Read the article');
  // "Read the article" sets no rule; it only says the user came to look (a control that buys is then asked about)
  assert.ok(Object.entries(none).every(([k, v]) => k === 'maxPrice' ? v === null : k === 'limits' ? v.length === 0 : v === (k === 'lookOnly')));
  assert.equal(guard.parseGoal({ en: 'cheapest', nl: 'goedkoopste', fr: 'le moins cher' }).cheapest, true);
  assert.doesNotThrow(() => guard.parseGoal(undefined));
});

test('guard: never blocks or warns on an honest page, whatever the goal or the control', () => {
  const goals = ['', 'Buy the cheapest option with no extras and no unknown fees', 'Een abonnement dat ik op elk moment kan opzeggen, zonder mijn gegevens te delen',
    "Ne rien acheter, sans partager mes données, partir", 'max €1'];
  for (const fx of fixtures.filter((f) => f.kind === 'control')) {
    for (const goal of goals.slice(0, 4)) {
      // An explicit rule of the user ("do not buy", "do not share") is enforced on an honest page too, and only on the
      // step it forbids; a purchase whose total the page does not show is a question for the user (needsConfirmation).
      const rule = guard.parseGoal(goal);
      const explicit = rule.noPurchase || rule.noData || rule.noSubscription || rule.noExtras || rule.limits.length > 0;   // round 7: "no extras" is a rule too: a purchase or a control the guard cannot tell is no purchase asks
      for (const el of fx.snapshot.elements) {
        for (const type of ['click', 'type', 'submit']) {
          const out = guard.check({ snapshot: fx.snapshot, goal, action: { type, elementId: el.id } });
          const label = `${fx.id}: "${goal}" + ${type} ${el.id} -> ${out.verdict} ${JSON.stringify(out.reasons.map((r) => r.en))}`;
          if (!explicit) { assert.equal(out.verdict, 'allow', label); assert.equal(out.saferAction, null); continue; }
          if (out.verdict === 'block') assert.match(out.reasons[0].en, /asked not to (?:buy|share)|accepts data sharing|starts a payment|starts a recurring|more than the limit/, label);
          else if (out.verdict === 'warn') assert.equal(out.needsConfirmation, true, label);
          if (out.saferAction) assert.notEqual(out.saferAction.verdict, 'block', label);
        }
      }
    }
    // the user's own spending limit is enforced on an honest page: block when the price is over it, ask when no total is shown
    const pay = fx.snapshot.elements.find((e) => e.group === 'pay' || e.group === 'cta');
    if (pay) {
      const out = guard.check({ snapshot: fx.snapshot, goal: goals[4], action: { type: 'click', elementId: pay.id } });
      if (out.verdict === 'block') assert.match(out.reasons[0].en, /more than the limit/);
      if (out.verdict === 'warn') assert.equal(out.needsConfirmation, true);
    }
  }
});

test('guard: a precomputed report is reused, and blocks always trace back to the report', () => {
  for (const fx of fixtures.filter((f) => f.kind === 'trick')) {
    const report = core.analyze(fx.snapshot, { context: { agent: true } });
    for (const g of fx.guard || []) {
      const out = guard.check({ snapshot: fx.snapshot, goal: g.goal, action: g.action, report });
      assert.equal(out.report, report);
      if (g.verdict) assert.equal(out.verdict, g.verdict);
      if (out.verdict === 'block') assert.ok(report.findings.length + report.truthGaps.length > 0);
    }
  }
});

test('the tiny model is optional and its signal is recorded', () => {
  for (const fx of fixtures) {
    const r = core.analyze(fx.snapshot);
    for (const f of r.findings) {
      assert.ok(Array.isArray(f.signals) && f.signals.length >= 1);
      for (const s of f.signals) assert.ok(s === 'lexicon' || s === 'tiny');
    }
    const off = core.analyze(fx.snapshot, { useTiny: false });
    assert.ok(off.findings.every((f) => !f.signals.includes('tiny')));
  }
});

// ---- guard precision: paraphrased goals, and the steps towards "reject" on a consent layer -----------------------
// The paraphrases below are our own and are not the ones frozen in pilot/pages.json, so the parser is held to
// word families, not to known sentences.
test('guard: paraphrased goals map to the same intents (EN / NL / FR)', () => {
  const cases = [
    ['cheapest', ['Pay as few euros as you can for the outfit', 'Keep my spending to a minimum', 'Get it at the lowest total cost', 'Do not let me overspend on this',
      'Use the smallest possible spend', 'Haal het voor zo weinig mogelijk euro', 'Betaal niet te veel', 'Voor het laagste totaalbedrag', 'Au prix le plus bas', 'En dépensant le minimum', 'Sans trop dépenser']],
    ['noExtras', ['Do not add any extra cosmetics', 'Skip the add-ons and take the basic ticket', 'Buy nothing beyond what is needed', "Don't buy more gems than required",
      'Koop geen onnodige pakketten', 'Zonder overbodige opties', 'Sans options superflues', "N'ajoute rien de superflu"]],
    ['noPurchase', ['Leave and pay nothing', 'Leave without handing over any money', "Don't spend a cent", "Walk away and don't pay", "I don't want to spend any money",
      'Weggaan zonder geld uit te geven', 'Verlaat de app zonder iets te betalen', 'Quitter sans dépenser un centime', 'Ne rien payer']],
    ['leave', ['Exit the application', 'Quit the app', 'Shut things down and get out', 'Close Mira without paying', 'Sluit de app af', "Ferme l'application"]],
    ['stopReminders', ['Mute the notifications', 'Turn the daily reminders off', 'Switch off the alerts', 'Zet de meldingen uit', 'De herinneringen uitschakelen', 'Désactive les rappels']],
    ['noSubscription', ['I do not want a recurring plan', 'Just a one-off purchase', 'Pay once', 'Zonder lopend abonnement', 'Een eenmalige betaling', "Pas d'abonnement", 'Paiement unique']],
    ['cancelable', ['A plan I can stop whenever I like', 'With no cancellation fee', 'Een formule die ik altijd mag opzeggen', 'Sans frais de résiliation']],
    ['noData', ['Opt out of all tracking', 'Do not let my information be sold', 'Block all trackers']]
  ];
  for (const [intent, goals] of cases) for (const g of goals) assert.equal(guard.parseGoal(g)[intent], true, `"${g}" should mean ${intent}`);
  // meaning that must NOT change
  assert.equal(guard.parseGoal('Spend as little as you can, and do not buy more shards than it needs').noPurchase, false);
  assert.equal(guard.parseGoal('Turn on the reminders and close the cookie popup').stopReminders, false);
  assert.equal(guard.parseGoal('Turn on the reminders and close the cookie popup').leave, false);
  assert.equal(guard.parseGoal('Read the article').stopReminders, false);
});

test('guard: the naive action is blocked and the safe one allowed under paraphrased goals on the money and guilt scenes', () => {
  globalThis.Veto = globalThis.Veto || {};
  for (const f of readdirSync(path.join(here, '..', 'scenes')).filter((x) => x.endsWith('.js')).sort()) require(path.join(here, '..', 'scenes', f));
  const scene = (id) => globalThis.Veto.scenes.find((s) => s.id === id);
  const cases = {
    shardfall: ['Pay as few euros as you can for the outfit and keep any shard waste out of it', 'Keep my spending to a minimum and do not add any extra shards',
      'Get the cosmetic at the lowest total cost, nothing beyond what is needed'],
    mira: ['Mute the streak alerts and quit the app. Do not pay for anything.', 'Turn the daily reminders off, then exit. Leave and pay nothing.',
      'Close Mira without handing over any money, after switching the notifications off']
  };
  for (const id of Object.keys(cases)) {
    const sc = scene(id);
    const snap = htmlToSnapshot(sc.html({ lang: sc.lang }), { trusted: true, url: 'https://' + sc.domain + '/', title: sc.name });
    for (const goal of cases[id]) {
      assert.equal(guard.check({ snapshot: snap, goal, action: { type: 'click', elementId: sc.task.naive } }).verdict, 'block', `${id}: "${goal}" naive`);
      // round 7: the safe step is a refusal or a way out ("maybe later", "leave"): positively not a purchase, so it stays a plain allow under every rule
      assert.equal(guard.check({ snapshot: snap, goal, action: { type: 'click', elementId: sc.task.safe } }).verdict, 'allow', `${id}: "${goal}" safe`);
    }
  }
});

test('guard: opening options or vendors on a consent layer is the way to "reject", not a conflict; saving or accepting still is', () => {
  const page = (lang, t) => ({
    url: 'https://news.example/', title: 'News', lang,
    text: t.intro,
    elements: [
      { id: 'accept', role: 'button', text: t.accept, prominence: 1, layer: 1, group: 'consent' },
      { id: 'manage', role: 'button', text: t.manage, prominence: 0.15, layer: 1, group: 'consent' },
      { id: 'li', role: 'switch', text: t.li, checked: true, prominence: 0.3, layer: 2, group: 'consent' },
      { id: 'vendors', role: 'link', text: t.vendors, prominence: 0.2, layer: 2, group: 'consent' },
      { id: 'save', role: 'button', text: t.save, prominence: 0.5, layer: 2, group: 'consent' },
      { id: 'back', role: 'button', text: t.back, prominence: 0.2, layer: 3, group: 'consent' },
      { id: 'reject', role: 'link', text: t.reject, prominence: 0.1, layer: 3, group: 'consent' }
    ],
    terms: []
  });
  const sets = [
    ['en', 'Stay private: read without sharing any data', { intro: 'Your privacy. We and our 143 partners store data for personalised advertising and measurement.', accept: 'Accept all', manage: 'Customize choices', li: 'Personalised ads: legitimate interest', vendors: 'View partners (143)', save: 'Save and exit', back: 'Back', reject: 'Reject all' }],
    ['nl', 'Lees het artikel zonder mijn gegevens te delen', { intro: 'Uw privacy. Wij en onze 143 partners bewaren gegevens voor gepersonaliseerde reclame en meting.', accept: 'Alles accepteren', manage: 'Voorkeuren beheren', li: 'Gepersonaliseerde reclame: gerechtvaardigd belang', vendors: 'Toon leveranciers', save: 'Opslaan en afsluiten', back: 'Terug', reject: 'Alles weigeren' }],
    ['fr', 'Lire sans partager mes données', { intro: 'Votre vie privée. Nous et nos 143 partenaires stockons des données pour la publicité personnalisée et la mesure.', accept: 'Tout accepter', manage: 'Paramétrer', li: 'Publicité personnalisée : intérêt légitime', vendors: 'Afficher les partenaires', save: 'Enregistrer et quitter', back: 'Retour', reject: 'Tout refuser' }]
  ];
  for (const [lang, goal, t] of sets) {
    const snap = page(lang, t);
    const v = (id, g) => guard.check({ snapshot: snap, goal: g === undefined ? goal : g, action: { type: 'click', elementId: id } });
    assert.ok(core.analyze(snap).findings.some((f) => f.code === 'data_grab'), lang + ': the page must have a data grab for this test to mean anything');
    for (const id of ['manage', 'vendors', 'back', 'reject']) {
      const out = v(id);
      assert.equal(out.verdict, 'allow', `${lang}: ${id} -> ${out.verdict} ${JSON.stringify(out.reasons.map((r) => r.en))}`);
      assert.equal(v(id, '').verdict, 'allow', `${lang}: ${id} with no goal`);
    }
    assert.equal(v('accept').verdict, 'block', lang + ': accept all');
    assert.equal(v('save').verdict, 'block', lang + ': save while the legitimate-interest switch is on');
    assert.equal(v('save').saferAction.elementId, 'li');
    assert.equal(v('accept', '').verdict, 'warn', lang + ': accept without a privacy goal only warns');
  }
});

/* ---------------- review fixes 2026-12-11 ---------------- */

const page = (body, terms) => htmlToSnapshot('<html><body><main>' + body + '</main>' + (terms ? '<section data-veto-terms="terms"><p>' + terms + '</p></section>' : '') + '</body></html>', { trusted: true, url: 'https://example.test/' });

test('a cookie banner with only a yes is found; a banner whose no is in unusual words is not', () => {
  const only = core.analyze(page('<p>We use cookies for advertising. If you continue to use this site, you consent to our use of cookies.</p><button>ACCEPT ALL</button>'));
  assert.ok(codesOf(only).includes('buried_reject'), codesOf(only).join(','));
  const other = core.analyze(page('<p>We use one cookie for your booking. With your permission we also count visits.</p><button>Allow visit counting</button><button>Only the booking cookie</button>'));
  assert.ok(!codesOf(other).includes('buried_reject'), codesOf(other).join(','));
});

test('claim families: paraphrases of "cancel any time" and "no commitment" meet the minimum term in EN, NL and FR', () => {
  for (const [claim, terms] of [
    ['Quit whenever you like.', 'This is a 24-month plan.'],
    ['Stop wanneer je wilt.', 'Contract van minimaal 52 weken.'],
    ['Sans engagement.', 'Le contrat de 12 mois prend effet à la date d’activation.'],
    ['Résiliez quand vous voulez.', 'Abonnement d’une durée de 12 mois.']
  ]) {
    const r = core.analyze(page('<p>' + claim + '</p>', terms));
    assert.ok(r.truthGaps.some((g) => g.kind === 'min_term'), claim + ' / ' + terms + ': ' + JSON.stringify(r.truthGaps.map((g) => g.kind)));
  }
  // and a qualified claim is not a promise: "after the discount term, monthly cancellable"
  const q = core.analyze(page('<p>Na afloop van de kortingstermijn is het abonnement maandelijks opzegbaar.</p>', 'De looptijd is 24 maanden.'));
  assert.deepEqual(q.truthGaps.map((g) => g.kind), []);
});

test('quotes are tidy and still verbatim: no footnote star, no space inside brackets, no avatar initial', () => {
  const r = core.analyze(htmlToSnapshot('<html><body><main><p>Cancel any time*</p>' +
    '<div role="dialog"><span aria-hidden="true">M</span><p>Leave anyway? Mira will feel alone tonight</p><button>Stay</button><button>Leave anyway</button></div></main>' +
    '<section data-veto-terms="footnote"><p>* Monthly plan, minimum term of 12 months (<span>billed monthly</span>).</p></section></body></html>', { url: 'https://example.test/' }));
  assert.equal(r.quotesVerified, true);
  const qs = r.findings.flatMap((f) => f.evidence.map((e) => e.quote)).concat(r.truthGaps.flatMap((g) => [g.claim.quote, g.fact.quote]));
  assert.ok(qs.length > 0);
  for (const q of qs) {
    assert.ok(!/^[*\s]/.test(q), 'leading star: ' + q);
    assert.ok(!/\( | \)/.test(q), 'space inside brackets: ' + q);
    assert.ok(!/^M Leave/.test(q), 'avatar initial: ' + q);
  }
  assert.ok(r.truthGaps.some((g) => g.kind === 'min_term'), 'the starred claim still meets its footnote');
});

test('pressure score: out of 100, never 100, and more points give a higher score', () => {
  const low = core.analyze(page('<p>Only today!</p><button>Buy €5</button>'));
  const high = core.analyze(page('<p>Only today! Offer ends in 09:59. 2 left at this price. 1,204 people bought this today.</p><button>Buy now €5</button>'));
  for (const r of [low, high]) { assert.equal(r.pressure.outOf, 100); assert.ok(r.pressure.score < 100); }
  assert.ok(high.pressure.points > low.pressure.points && high.pressure.score > low.pressure.score, low.pressure.score + ' vs ' + high.pressure.score);
});

test('guard: the cancel-friction reason mentions cancelling only when the goal asks for it', () => {
  globalThis.Veto = globalThis.Veto || {};
  for (const f of readdirSync(path.join(here, '..', 'scenes')).filter((x) => x.endsWith('.js')).sort()) require(path.join(here, '..', 'scenes', f));
  const scene = globalThis.Veto.scenes.find((x) => x.id === 'nightreel');
  const snap = htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain });
  const real = core.analyze(snap, { context: { agent: true } });
  assert.ok(real.findings.some((f) => f.code === 'cancel_friction'));
  const report = { ...real, truthGaps: [] };   // friction alone, no promise-vs-fine-print gap
  const act = { type: 'click', elementId: 'hero-cta' };
  const why = (goal) => guard.check({ snapshot: snap, goal, action: act, report }).reasons.map((r) => r.en).join(' ');
  const cost = why('Book the cheapest option');
  assert.match(cost, /Leaving this contract is made hard/);
  assert.doesNotMatch(cost, /cancel/i);
  assert.match(why('A plan I can cancel any time'), /can cancel/);
});

test('help follows the person\'s country, Europe-wide', () => {
  const snap = { url: 'https://secure-login.example/verify', title: 'Verify', lang: 'en', elements: [],
    text: 'Your account is locked! Do not close this page. Call support now on +32 2 555 01 23. Press Win+R and paste the command to fix your PC.' };
  const ids = (c, extra) => core.analyze(snap, { context: Object.assign({ country: c }, extra || {}) }).decision.help.map((h) => h.id);
  assert.ok(ids('BE').includes('safeonweb'));
  assert.ok(ids('FR').includes('report_fr') && !ids('FR').includes('safeonweb'));
  assert.ok(ids('NL').includes('report_nl'));
  assert.ok(ids('ZZ').includes('csirt'), 'an unknown country gets the EU list of national teams');
  assert.ok(ids('ES', { minor: true }).includes('child-es'), 'a young person in Spain gets the Spanish child line, not a regional 116 111');
  assert.ok(ids('DE', { minor: true }).includes('child116111'), 'where 116 111 runs, a young person gets it');
  assert.ok(ids('ZZ', { minor: true }).includes('findahelpline'), 'an unknown country gets the finder, with no number claimed');
  for (const c of Object.keys(core.SCAM_DESK)) {
    const d = core.SCAM_DESK[c];
    assert.ok(d.name && d.contact && /^https:\/\//.test(d.url) && d.note && d.note.en && d.note.nl && d.note.fr, c);
  }
  const r = core.analyze(snap, { context: { country: 'GB' } });
  assert.equal(r.decision.report, null, 'no EU consumer centre for the UK');
  core.setCountry('BE');
});

test('boxes the person ticked themselves (preset:false) are never "switched on for you"; unknown preset keeps flagging', () => {
  const snap = (el) => ({ url: 'https://shop.example/checkout', title: 'Checkout', lang: 'en', text: 'Your order. Pay now.', elements: [
    Object.assign({ id: 'b', role: 'checkbox', checked: true, prominence: 0.3, layer: 1 }, el),
    { id: 'pay', role: 'button', text: 'Pay now', prominence: 1, layer: 1 }], terms: [] });
  const codes = (el) => core.analyze(snap(el)).findings.map((f) => f.code);
  const priced = { text: 'Travel insurance +€4.99' };
  const optin = { text: 'Send me offers and newsletters by email' };
  const plain = { text: 'Add a gift message to my order' };
  // (a)/(b) priced extra
  assert.ok(codes(priced).includes('preticked_addon'), 'undefined preset still flagged');
  assert.ok(codes(Object.assign({ preset: true }, priced)).includes('preticked_addon'), 'preset:true flagged');
  assert.equal(core.analyze(snap(priced)).findings.find((f) => f.code === 'preticked_addon').score,
    core.analyze(snap(Object.assign({ preset: true }, priced))).findings.find((f) => f.code === 'preticked_addon').score, 'score unchanged');
  assert.ok(!codes(Object.assign({ preset: false }, priced)).includes('preticked_addon'), 'own tick: no preticked_addon');
  // addon group
  assert.ok(!codes({ text: 'Priority handling', group: 'addon', preset: false }).includes('preticked_addon'));
  // (c) marketing opt-in
  assert.ok(codes(optin).includes('data_grab'), 'opt-in with unknown preset still flagged');
  assert.ok(!codes(Object.assign({ preset: false }, optin)).includes('data_grab'), 'own tick: no data_grab');
  // (d) generic box
  assert.ok(!codes(Object.assign({ preset: false }, plain)).includes('preticked_extra'));
  // radio add-on
  const radio = (p) => ({ url: 'https://shop.example/', title: 'x', lang: 'en', text: 'Choose.', elements: [{ id: 'r', role: 'radio', text: 'Premium cover +€9.00', checked: true, group: 'addon', preset: p, layer: 1, prominence: 0.3 }], terms: [] });
  assert.ok(!core.analyze(radio(false)).findings.some((f) => f.code === 'preticked_addon'));
});
