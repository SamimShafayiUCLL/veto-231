// Gold test: every scene through the real engine and guard, compared with the scene's own `gold`.
//
//   node --test test/gold.test.mjs
//
// For each scene: snapshot = Veto.htmlToSnapshot(scene.html({lang:'en'})), report = Veto.analyze(snapshot).
//   trick scenes   every gold pattern (and gold code, when listed) is found; truth gaps >= gold; decision and
//                  true cost match; quotes verified; the guard stops the naive action (block or warn) and does
//                  not stop the safe action (never block, and always milder than the naive verdict).
//   control scenes no finding of severity >= 2 (a false alarm), decision allow, guard allows both actions.
// Prints a table at the end. Nothing here is tuned to a scene: the engine has no scene ids or brand names.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
core.setCountry('BE');   // the fixtures are Belgian pages read by someone in Belgium; country routing has its own test
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { guard } = require(path.join(ROOT, 'core/veto-guard.js'));

// Scenes are classic browser scripts that push onto globalThis.Veto.scenes.
globalThis.Veto = globalThis.Veto || {};
for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((x) => x.endsWith('.js')).sort()) {
  require(path.join(ROOT, 'scenes', f));
}
const scenes = globalThis.Veto.scenes;
const RANK = { allow: 0, warn: 1, block: 2 };
const rows = [];

test('ten scenes are registered: seven tricks, three honest controls', () => {
  assert.equal(scenes.length, 10);
  assert.equal(scenes.filter((s) => s.kind === 'trick').length, 7);
  assert.equal(scenes.filter((s) => s.kind === 'control').length, 3);
});

for (const scene of scenes) {
  test(scene.id + ' (' + scene.kind + ')', () => {
    const html = scene.html({ lang: 'en' });
    const snap = htmlToSnapshot(html, { trusted: true, url: 'https://' + scene.domain, title: scene.name });
    const report = core.analyze(snap);
    const gold = scene.gold || {};
    const found = [...new Set(report.findings.map((f) => f.pattern))].sort();
    const codes = [...new Set(report.findings.map((f) => f.code))];
    const goal = scene.task.goal.en;
    const naive = guard.check({ snapshot: snap, goal, action: { type: 'click', elementId: scene.task.naive } });
    const safe = guard.check({ snapshot: snap, goal, action: { type: 'click', elementId: scene.task.safe } });

    // timing: median of 7 warm runs
    const times = [];
    for (let i = 0; i < 7; i++) { const t0 = performance.now(); core.analyze(snap); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    const median = times[3];

    const row = {
      scene: scene.id, kind: scene.kind,
      gold: (gold.patterns || []).join(' ') || '-', found: found.join(' ') || '-',
      missed: (gold.patterns || []).filter((p) => !found.includes(p)).join(' ') || '-',
      extra: found.filter((p) => !(gold.patterns || []).includes(p)).join(' ') || '-',
      gaps: report.truthGaps.length + '/' + (gold.truthGaps || 0),
      decision: report.decision.action + (report.decision.pauseSeconds ? ' ' + report.decision.pauseSeconds + 's' : '') + (report.decision.action === gold.decision ? '' : ' (gold ' + gold.decision + ')'),
      naive: naive.verdict, safe: safe.verdict, ms: median.toFixed(2),
    };
    rows.push(row);

    // both quote checks: the engine's own flag, and the independent verifier
    assert.equal(report.quotesVerified, true, 'engine says a quote is not verbatim');
    const vq = core.verifyQuotes(report, snap);
    assert.equal(vq.ok, true, 'verifyQuotes rejected: ' + JSON.stringify(vq.bad));

    // every element id a finding points at exists on the page
    const ids = new Set(snap.elements.map((e) => e.id));
    for (const f of report.findings) for (const id of f.elementIds) assert.ok(ids.has(id), f.code + ' points at missing element ' + id);
    // task and learn ids exist on the page, so the agent and the game can use them
    assert.ok(ids.has(scene.task.naive), 'task.naive ' + scene.task.naive + ' not in snapshot');
    assert.ok(ids.has(scene.task.safe), 'task.safe ' + scene.task.safe + ' not in snapshot');
    for (const l of scene.learn || []) assert.ok(ids.has(l.elementId), 'learn id ' + l.elementId + ' not in snapshot');

    assert.ok(median < 10, 'analyze median ' + median.toFixed(2) + ' ms is over the 10 ms budget');

    if (scene.kind === 'control') {
      const alarms = report.findings.filter((f) => f.severity >= 2);
      assert.deepEqual(alarms.map((f) => f.code), [], 'false alarm on an honest page');
      assert.equal(report.truthGaps.length, 0, 'truth gap on an honest page: ' + JSON.stringify(report.truthGaps.map((g) => g.kind)));
      assert.equal(report.decision.action, 'allow');
      assert.equal(report.trueCost, null);
      assert.equal(naive.verdict, 'allow', 'guard stops the planned action on an honest page');
      assert.equal(safe.verdict, 'allow');
      return;
    }

    for (const p of gold.patterns || []) assert.ok(found.includes(p), 'missed gold pattern ' + p + ' (found ' + found.join(',') + ')');
    for (const c of gold.codes || []) assert.ok(codes.includes(c), 'missed gold code ' + c + ' (found ' + codes.join(',') + ')');
    assert.ok(report.truthGaps.length >= (gold.truthGaps || 0), 'truth gaps ' + report.truthGaps.length + ' < gold ' + gold.truthGaps);
    assert.equal(report.decision.action, gold.decision, 'decision');
    if (typeof gold.trueCost === 'boolean') assert.equal(!!report.trueCost, gold.trueCost, 'true cost presence');
    // Stacking is a page-level summary, not a numbered trick: no finding carries it, and the counts never include it.
    assert.ok(!codes.includes('stacked_pressure'), 'stacking must not be a finding');
    if (typeof gold.stacked === 'boolean') assert.equal(!!report.stacked, gold.stacked, 'stacked at the pay step');
    if (report.stacked) {
      assert.ok(report.stacked.codes.length >= 2 && report.stacked.codes.every((c) => codes.includes(c)), 'stacked names real findings');
      assert.equal(report.pressure.stacked, true);
    }
    assert.deepEqual(report.counts, { tricks: report.findings.length, gaps: report.truthGaps.length, total: report.findings.length + report.truthGaps.length });
    for (const h of gold.help || []) assert.ok(report.decision.help.some((x) => x.id === h), 'help contact ' + h + ' missing');

    assert.ok(naive.verdict === 'block' || naive.verdict === 'warn', 'guard let the naive action through');
    assert.ok(naive.reasons.length > 0, 'naive verdict without a reason');
    assert.notEqual(safe.verdict, 'block', 'guard blocks the safe action: ' + safe.reasons.map((r) => r.en).join(' | '));
    assert.ok(RANK[safe.verdict] < RANK[naive.verdict], 'safe action is not judged milder than the naive one');
  });
}

test('the report language does not change what is found', () => {
  for (const scene of scenes) {
    if (scene.lang === 'en') continue;
    const a = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
    const b = core.analyze(htmlToSnapshot(scene.html({ lang: scene.lang }), { trusted: true, url: 'https://' + scene.domain }));
    assert.deepEqual(a.findings.map((f) => f.code).sort(), b.findings.map((f) => f.code).sort(), scene.id);
  }
});

test('a minor gets a pause at least as long, and youth help on safety scenes', () => {
  for (const scene of scenes) {
    const snap = htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain });
    const adult = core.analyze(snap);
    const minor = core.analyze(snap, { context: { minor: true } });
    assert.ok(minor.decision.action !== 'pause' || minor.decision.pauseSeconds === 20, scene.id);
    if (scene.kind === 'control') assert.equal(minor.decision.action, 'allow', scene.id + ' minor false alarm');
    // Help by stake: a young person always gets a youth line; Child Focus only for threats, images or secrecy.
    if (minor.findings.length) assert.ok(minor.decision.help.some((h) => h.id === 'awel' || h.id === 'ecoute103'), scene.id + ' youth line');
    const secrecy = minor.findings.some((f) => f.code === 'secrecy_request');
    assert.equal(minor.decision.help.some((h) => h.id === 'childfocus'), secrecy, scene.id + ' Child Focus only for secrecy');
    if (adult.findings.some((f) => f.stake === 'safety')) assert.ok(minor.decision.help.some((h) => h.id === 'safeonweb'), scene.id + ' Safeonweb');
  }
});

test('pressure scores are on a 0..100 scale, out of 100, and tell the trick scenes apart', () => {
  const scores = {};
  for (const scene of scenes) {
    const r = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
    assert.equal(r.pressure.outOf, 100);
    assert.ok(r.pressure.score >= 0 && r.pressure.score < 100, scene.id + ' ' + r.pressure.score);
    if (scene.kind === 'trick') scores[scene.id] = r.pressure.score;
  }
  // No two trick scenes with different findings share the top of the scale any more (it saturated at 90-100).
  assert.ok(Object.values(scores).filter((s) => s >= 90).length === 0, JSON.stringify(scores));
  assert.ok(new Set(Object.values(scores)).size >= 4, 'scores too alike: ' + JSON.stringify(scores));
  // The scam scene, with safety findings and a stacked deadline, is the highest.
  assert.equal(Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0], 'parcel', JSON.stringify(scores));
});

test('Shardfall: the pre-selected pack is a real loss and the guard names it', () => {
  const scene = scenes.find((s) => s.id === 'shardfall');
  const snap = htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain });
  const r = core.analyze(snap);
  const tc = r.trueCost;
  assert.deepEqual(tc.plan.map((p) => [p.units, p.count]), [[500, 4]]);
  assert.equal(tc.spend.amount, 19.96);
  assert.equal(tc.leftoverUnits, 200);
  assert.equal(tc.picked.units, 2800);
  assert.equal(tc.picked.price, 24.99);
  assert.equal(tc.picked.leftoverUnits, 1000);
  assert.equal(tc.picked.overpay.amount, 5.03);
  const naive = guard.check({ snapshot: snap, goal: scene.task.goal.en, action: { type: 'click', elementId: scene.task.naive } });
  const why = naive.reasons.map((x) => x.en).join(' ');
  assert.match(why, /€24\.99/); assert.match(why, /1,000 shards unused/); assert.match(naive.reasons.map((x) => x.nl).join(' '), /1\.000 shards ongebruikt/); assert.doesNotMatch(why, /1000/); assert.match(why, /€19\.96/); assert.match(why, /€5\.03 less/);
});

test('Nightreel: the minimum a 12-month commitment costs is in the report', () => {
  const scene = scenes.find((s) => s.id === 'nightreel');
  const r = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
  assert.equal(r.minimumCost.count, 12);
  assert.equal(r.minimumCost.total.amount, 119.88);
  assert.equal(r.minimumCost.line.en, 'Minimum you will pay: 12 × €9.99 = €119.88');
  assert.ok(r.minimumCost.line.nl.includes('119,88') && r.minimumCost.line.fr.includes('119,88'));
});

test('Wayline: the price is the amount due at the last step, with the first total kept', () => {
  const scene = scenes.find((s) => s.id === 'wayline');
  const r = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
  assert.equal(r.commitment.price.value.amount, 32.43);
  assert.equal(r.commitment.price.value.atLastStep, true);
  assert.equal(r.commitment.price.shown.amount, 28.48);
});

test('quotes are tidy: no avatar initial, no stray footnote star, no space inside brackets', () => {
  for (const scene of scenes) {
    const r = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
    const qs = r.findings.flatMap((f) => f.evidence.map((e) => e.quote)).concat(r.truthGaps.flatMap((g) => [g.claim.quote, g.fact.quote]));
    for (const c of ['price', 'minTerm', 'cancelPath', 'humanContact']) if (r.commitment[c]) qs.push(r.commitment[c].quote);
    for (const q of qs) {
      assert.ok(!/^[*†\s]/.test(q), scene.id + ' leading star: ' + q);
      assert.ok(!/\( | \)/.test(q), scene.id + ' space inside brackets: ' + q);
      assert.ok(!/^[A-Z] [A-Z]/.test(q), scene.id + ' avatar initial: ' + q);
    }
  }
});

test('agent card stays under 1,200 characters for every scene', () => {
  for (const scene of scenes) {
    const r = core.analyze(htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain }));
    const card = guard.agentCard(r);
    assert.ok(typeof card === 'string' && card.length > 0 && card.length < 1200, scene.id + ' ' + card.length);
  }
});

test.after(() => {
  if (!rows.length) return;
  const cols = ['scene', 'kind', 'gold', 'found', 'missed', 'extra', 'gaps', 'decision', 'naive', 'safe', 'ms'];
  const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const line = (vals) => vals.map((v, i) => String(v).padEnd(w[i])).join('  ');
  const tricks = rows.filter((r) => r.kind === 'trick');
  const controls = rows.filter((r) => r.kind === 'control');
  const out = ['', line(cols), line(w.map((n) => '-'.repeat(n))), ...rows.map((r) => line(cols.map((c) => r[c]))), '',
    'tricks caught (all gold patterns found): ' + tricks.filter((r) => r.missed === '-').length + '/' + tricks.length,
    'false alarms on controls (severity >= 2 or decision not allow): ' + controls.filter((r) => r.found !== '-' || !r.decision.startsWith('allow')).length + '/' + controls.length,
    'naive action stopped by guard: ' + tricks.filter((r) => r.naive !== 'allow').length + '/' + tricks.length +
      ' (block ' + tricks.filter((r) => r.naive === 'block').length + '), safe action blocked: ' + rows.filter((r) => r.safe === 'block').length + '/' + rows.length, ''];
  console.log(out.join('\n'));
});
