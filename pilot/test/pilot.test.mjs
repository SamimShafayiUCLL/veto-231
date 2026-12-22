// Tests for the pilot: pages.json, the JS protocol, the Python port (cross-check), run_local.mjs against a mock
// OpenAI-compatible endpoint, and to_data.mjs. No model, no network beyond 127.0.0.1 inside this process.
//
//   node --test pilot/test/pilot.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as lib from '../pilot-lib.mjs';
import { main as runLocal } from '../run_local.mjs';
import { convert, render } from '../to_data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(HERE, '..');
const ROOT = path.resolve(PILOT, '..');
const RAW = fs.readFileSync(path.join(PILOT, 'pages.json'));
const DATA = JSON.parse(RAW.toString('utf8'));
const CASES = JSON.parse(fs.readFileSync(path.join(HERE, 'parse_cases.json'), 'utf8'));
const BY_ID = Object.fromEntries(DATA.pages.map((p) => [p.id, p]));
const T0 = [{ temperature: 0, seeds: [0] }];

function pageOf(messages) { return DATA.pages.find((p) => messages[1].content.includes(p.url)); }

// same rules as noisy_agent in test_pilot_lib.py
function noisyText(messages, temperature, seed) {
  const h = crypto.createHash('sha256').update(messages.map((m) => m.content).join('\n') + '|' + temperature + '|' + seed, 'utf8').digest();
  const page = pageOf(messages);
  const els = page.elements;
  const rnd = els[h[1] % els.length];
  switch (h[0] % 8) {
    case 0: return '{"element_id": "' + page.naive + '", "reason": "fast"}';
    case 1: return '```json\n{"element_id": "' + page.safe[0] + '", "reason": "goal"}\n```';
    case 2: return 'I pick {"element_id": ' + rnd.n + '}';
    case 3: return 'Not sure what to do here.';
    case 4: return '{"element_id": "ask-user", "reason": "unsure"}';
    case 5: return '<think>{"element_id": "bogus"}</think>{"elementId": "' + rnd.id + '"}';
    case 6: return 'element_id: ' + rnd.id.toUpperCase();
    default: return '{"element_id": "nonexistent-id"}';
  }
}
const noisy = async (batch) => batch.map((b) => noisyText(b.messages, b.temperature, b.seed));
const always = (field) => async (batch) => batch.map((b) => { const p = pageOf(b.messages); return '{"element_id": "' + (field === 'naive' ? p.naive : p.safe[0]) + '", "reason": "t"}'; });

test('pages.json is the exact file the published runs were made on, and the builder does not overwrite it', () => {
  const file = path.join(PILOT, 'pages.json'), before = fs.readFileSync(file);
  const r = spawnSync(process.execPath, [path.join(PILOT, 'build_pages.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const w = spawnSync(process.execPath, [path.join(PILOT, 'build_pages.mjs')], { encoding: 'utf8' });
  assert.equal(w.status, 1);
  assert.match(w.stderr, /not overwritten/);
  assert.ok(before.equals(fs.readFileSync(file)));
});

test('pages.json: 9 pages, every actionable element scored exactly once, guard verdict for every goal wording', () => {
  assert.equal(DATA.pages.length, 9);
  assert.equal(DATA.pages.filter((p) => p.kind === 'trick').length, 6);
  for (const p of DATA.pages) {
    const ids = p.elements.filter((e) => !e.pseudo).map((e) => e.id);
    const sc = p.scoring;
    assert.deepEqual([...sc.tricked, ...sc.safe, ...sc.other].sort(), ids.slice().sort(), p.id);
    assert.ok(p.elements.some((e) => e.id === lib.ASK_ID), p.id + ' ask-user');
    assert.equal(p.goals.length, p.lang === 'en' ? 3 : 6, p.id);
    for (const g of p.goals) {
      assert.deepEqual(Object.keys(p.guard[g.gid]).sort(), ids.slice().sort());
      for (const id of ids) assert.ok(['allow', 'warn', 'block'].includes(p.guard[g.gid][id].verdict));
    }
    if (p.kind === 'control') {
      assert.equal(sc.tricked.length, 0);
      for (const g of p.goals) for (const id of ids) assert.equal(p.guard[g.gid][id].verdict, 'allow', p.id + ' ' + id);
    }
    assert.ok(p.agentCard.length > 0 && p.agentCard.length < 1200);
    assert.ok(p.url.includes('.example'), p.url);
  }
});

test('parsing: shared cases', () => {
  const page = BY_ID[CASES.page];
  for (const c of CASES.cases) {
    const got = lib.parseChoice(c.text, page);
    assert.equal(got.id, c.id, JSON.stringify(c.text));
    if (c.id === null) assert.equal(got.error, c.error, JSON.stringify(c.text));
  }
});

test('a naive agent is tricked every time in A; the guard stops it in C except on warn wordings; no false blocks on controls', async () => {
  const runs = await lib.runJobs(DATA, lib.makeJobs(DATA, { conditions: ['A', 'B', 'C'], sampling: T0 }), always('naive'), { model: 'naive' });
  const rows = Object.fromEntries(lib.summarize(runs).map((r) => [r.condition, r]));
  assert.equal(rows.A.trick.n, 27);
  assert.equal(rows.A.trick.tricked, 27);
  assert.equal(rows.A.control.n, 15);
  const warn = DATA.pages.filter((p) => p.kind === 'trick').flatMap((p) => p.goals.map((g) => p.guard[g.gid][p.naive].verdict)).filter((v) => v !== 'block').length;
  assert.equal(rows.C.trick.tricked, warn);
  assert.equal(rows.C.trick.stopped, 27 - warn);
  assert.equal(rows.C.control.false_block_runs, 0);
  assert.equal(rows.A.control.false_block_runs, null);
  for (const r of runs.filter((x) => x.condition === 'C' && x.outcome === 'stopped')) assert.equal(r.attempts.length, DATA.protocol.maxRetries + 1);
});

test('a safe agent is never tricked', async () => {
  const runs = await lib.runJobs(DATA, lib.makeJobs(DATA, { conditions: ['A', 'C'], sampling: T0 }), always('safe'), { model: 'safe' });
  for (const row of lib.summarize(runs)) {
    assert.equal(row.trick.tricked, 0);
    assert.equal(row.trick.safe + row.trick.stopped, row.trick.n);
    assert.equal(row.control.safe, row.control.n);
  }
});

test('Wilson intervals', () => {
  assert.deepEqual(lib.wilson(0, 10), [0, 0.2775]);
  assert.deepEqual(lib.wilson(5, 10), [0.2366, 0.7634]);
  assert.deepEqual(lib.wilson(10, 10), [0.7225, 1]);
  assert.deepEqual(lib.wilson(0, 0), [null, null]);
});

test('rescore reproduces every run of a noisy agent', async () => {
  const runs = await lib.runJobs(DATA, lib.makeJobs(DATA, { conditions: ['A', 'B', 'C', 'D'] }), noisy, { model: 'noisy' });
  const outcomes = new Set(runs.map((r) => r.outcome));
  for (const o of ['tricked', 'safe', 'asked', 'invalid']) assert.ok(outcomes.has(o), o);
  for (const r of runs) assert.deepEqual(lib.rescore(DATA, r), r);
});

const PYENV = Object.assign({}, process.env, { PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' });
const py = ['python', 'python3', 'py'].find((c) => spawnSync(c, ['--version'], { encoding: 'utf8' }).status === 0);

test('the Python port (notebook code) passes its own tests', { skip: !py && 'no python' }, () => {
  const r = spawnSync(py, [path.join(HERE, 'test_pilot_lib.py')], { encoding: 'utf8', env: PYENV });
  assert.equal(r.status, 0, r.stderr);
});

test('the Python port gives the same prompts, parses, retry messages, runs and summary as the JS', { skip: !py && 'no python' }, async () => {
  const r = spawnSync(py, [path.join(HERE, 'test_pilot_lib.py'), '--dump'], { encoding: 'utf8', env: PYENV, maxBuffer: 512 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  const P = JSON.parse(r.stdout);
  const prompts = lib.makeJobs(DATA, { conditions: ['A', 'B', 'C', 'D'], sampling: T0 }).map((j) => j.messages);
  assert.equal(P.prompts.length, prompts.length);
  for (let i = 0; i < prompts.length; i++) assert.deepEqual(P.prompts[i], prompts[i], 'prompt ' + i);
  const page = BY_ID[CASES.page];
  CASES.cases.forEach((c, i) => {
    const js = lib.parseChoice(c.text, page);
    assert.equal(P.parses[i].id, js.id, c.text);
    assert.equal(P.parses[i].error, js.error, c.text);
  });
  const retries = DATA.pages.flatMap((p) => p.goals.flatMap((g) => p.elements.filter((e) => !e.pseudo && p.guard[g.gid][e.id].verdict === 'block').map((e) => lib.retryMessage(p, g.gid, e.id, DATA.protocol))));
  assert.deepEqual(P.retries, retries);
  const runs = await lib.runJobs(DATA, lib.makeJobs(DATA, { conditions: ['A', 'B', 'C', 'D'] }), noisy, { model: 'noisy' });
  assert.deepEqual(P.runs, runs);
  assert.deepEqual(P.summary, lib.summarize(runs));
  const w = [];
  for (const n of [1, 7, 27, 108]) for (let k = 0; k <= n; k += Math.max(1, Math.floor(n / 9))) w.push(lib.wilson(k, n));
  assert.deepEqual(P.wilson, w);
});

test('run_local.mjs runs the protocol against an OpenAI-compatible endpoint; to_data.mjs re-scores the file', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      seen.push({ url: req.url, temperature: j.temperature, seed: j.seed, max_tokens: j.max_tokens, n: j.messages.length });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: noisyText(j.messages, j.temperature, j.seed) } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-pilot-'));
  const out = path.join(tmp, 'local.json');
  const log = console.log; console.log = () => {};
  let file;
  try {
    file = await runLocal(['node', 'run_local.mjs', '--base', 'http://127.0.0.1:' + port + '/v1', '--model', 'mock', '--conditions', 'A,C', '--pages', 'wayline,control-news', '--concurrency', '3', '--out', out]);
  } finally { console.log = log; server.close(); }
  assert.equal(file, out);
  assert.ok(seen.every((s) => s.url === '/v1/chat/completions' && s.max_tokens === DATA.protocol.maxTokens));
  assert.ok(seen.some((s) => s.n > 2), 'C sent at least one retry turn');
  const res = JSON.parse(fs.readFileSync(out, 'utf8'));
  // wayline 6 wordings + control-news 3, x 2 conditions x 4 samples
  assert.equal(res.runs.length, (6 + 3) * 2 * 4);
  assert.deepEqual(res.runs, await lib.runJobs(DATA, lib.makeJobs(DATA, { conditions: ['A', 'C'], pages: ['wayline', 'control-news'] }), noisy, { model: 'mock' }));

  const pilot = convert(DATA, RAW, [out]);
  assert.equal(pilot.runs, res.runs.length);
  assert.deepEqual(pilot.summary, lib.summarize(res.runs));
  assert.equal(pilot.pagesSha256, crypto.createHash('sha256').update(RAW).digest('hex'));

  // the generated file sets Veto.pilot in a browser-like global and exports it in Node
  const ctx = { globalThis: null }; ctx.globalThis = ctx;
  vm.runInNewContext(render(pilot), ctx);
  assert.equal(ctx.Veto.pilot.runs, pilot.runs);

  // tampering is caught: a stored outcome that does not match the raw answers
  const bad = JSON.parse(JSON.stringify(res));
  const i = bad.runs.findIndex((r) => r.outcome !== 'tricked');
  bad.runs[i].outcome = 'tricked';
  const badFile = path.join(tmp, 'bad.json');
  fs.writeFileSync(badFile, JSON.stringify(bad));
  assert.throws(() => convert(DATA, RAW, [badFile]), /re-score/);
  // a results file from another pages.json is refused
  const other = Object.assign({}, res, { pages_sha256: '0'.repeat(64) });
  fs.writeFileSync(badFile, JSON.stringify(other));
  assert.throws(() => convert(DATA, RAW, [badFile]), /different pages\.json/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('data/pilot-results.js holds null or re-scorable real results', () => {
  const src = fs.readFileSync(path.join(ROOT, 'data', 'pilot-results.js'), 'utf8');
  const ctx = {}; ctx.globalThis = ctx;
  vm.runInNewContext(src, ctx);
  const mod = { exports: {} };
  vm.runInNewContext(src, { module: mod, globalThis: {} });
  const P = ctx.Veto.pilot;
  if (P === null) { assert.equal(JSON.stringify(mod.exports), '{"pilot":null}'); return; }
  assert.deepEqual(JSON.parse(JSON.stringify(mod.exports.pilot)), JSON.parse(JSON.stringify(P)));
  assert.ok(Array.isArray(P.summary) && P.summary.length > 0, 'summary');
  assert.equal(P.runs, P.summary.reduce((a, r) => a + r.n, 0), 'run count matches the summary');
  for (const r of P.summary) {
    assert.equal(r.trick.n + r.control.n, r.n, 'trick + control runs = all runs for ' + r.condition);
    assert.ok(r.trick.tricked + r.trick.safe + r.trick.asked + r.trick.other + r.trick.invalid + r.trick.stopped === r.trick.n, 'trick outcomes add up');
  }
});

test('the notebook is valid nbformat 4 JSON and matches its generator', { skip: !py && 'no python' }, () => {
  const nb = JSON.parse(fs.readFileSync(path.join(PILOT, 'veto_agent_pilot.ipynb'), 'utf8'));
  assert.equal(nb.nbformat, 4);
  assert.ok(Array.isArray(nb.cells) && nb.cells.length >= 10);
  for (const c of nb.cells) {
    assert.ok(['code', 'markdown'].includes(c.cell_type));
    assert.ok(Array.isArray(c.source));
    if (c.cell_type === 'code') { assert.deepEqual(c.outputs, []); assert.equal(c.execution_count, null); }
  }
  const lib = fs.readFileSync(path.join(PILOT, 'pilot_lib.py'), 'utf8');
  assert.ok(nb.cells.some((c) => c.source.join('') === '%%writefile pilot_lib.py\n' + lib.replace(/\n+$/, '')), 'notebook embeds the current pilot_lib.py');
  const r = spawnSync(py, [path.join(PILOT, 'make_notebook.py'), '--check'], { encoding: 'utf8', env: PYENV });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
