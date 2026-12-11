// Protocol + behaviour test for agent/veto-mcp.mjs. Node built-ins only.
// Run: node agent/test-mcp.mjs        (uses ../core if present)
//      node agent/test-mcp.mjs --stub (forces a tiny throwaway stub core, protocol check only)
// Exits 0 when every assertion passes.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(here, 'veto-mcp.mjs');
const REAL_CORE = path.resolve(here, '..', 'core');
const realCoreReady = ['veto-core.js', 'veto-html.js', 'veto-guard.js'].every((f) => existsSync(path.join(REAL_CORE, f)));
const useStub = process.argv.includes('--stub') || !realCoreReady;

/* A tiny stand-in core, written to a temp dir only for this run, so the protocol can be
   tested before the real engine exists. It is NOT the Veto engine. */
function writeStubCore() {
  const dir = mkdtempSync(path.join(tmpdir(), 'veto-stub-core-'));
  const umd = (body) => `(function (root, factory) { const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api; else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) { ${body} });`;
  writeFileSync(path.join(dir, 'veto-html.js'), umd(`
    function htmlToSnapshot(html, o) {
      const elements = [];
      const re = /<(button|input|a)\\b([^>]*)>([^<]*)/gi; let m;
      while ((m = re.exec(html))) {
        const attrs = m[2]; const id = (/data-veto-id=["']?([\\w-]+)/.exec(attrs) || [])[1]; if (!id) continue;
        const group = (/data-veto-group=["']?([\\w-]+)/.exec(attrs) || [])[1];
        const role = m[1].toLowerCase() === 'input' ? 'checkbox' : m[1].toLowerCase() === 'a' ? 'link' : 'button';
        elements.push({ id, role, group, text: m[3].trim(), checked: role === 'checkbox' ? /\\bchecked\\b/.test(attrs) : undefined, layer: 1, prominence: 0.5 });
      }
      const text = html.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
      return { url: o && o.url, title: o && o.title, text, elements, terms: [] };
    }
    return { htmlToSnapshot };`));
  writeFileSync(path.join(dir, 'veto-core.js'), umd(`
    const T = (s) => ({ en: s, nl: s, fr: s });
    function analyze(snap) {
      const findings = [];
      const m = /ends in \\d\\d:\\d\\d/i.exec(snap.text); if (m) findings.push({ pattern: 'P1', code: 'countdown', stake: 'money', severity: 2, elementIds: [], evidence: [{ quote: m[0], source: 'page' }], title: T('Countdown'), explain: T('stub'), ask: T('stub') });
      const pre = snap.elements.filter((e) => e.checked && e.group === 'addon');
      if (pre.length) findings.push({ pattern: 'P2', code: 'preticked_addon', stake: 'money', severity: 2, elementIds: pre.map((e) => e.id), evidence: [{ quote: pre[0].text, source: 'page' }], title: T('Pre-ticked extra'), explain: T('stub'), ask: T('stub') });
      return { engine: 'stub', ms: 0, findings, truthGaps: [], trueCost: null, commitment: null, pressure: { score: findings.length * 30, level: findings.length ? 'caution' : 'clear', stacked: findings.length > 1, stakes: [] },
        decision: { action: findings.length ? 'flag' : 'allow', pauseSeconds: 0, reasons: findings.map((f) => f.title), help: [] }, quotesVerified: true };
    }
    return { analyze };`));
  writeFileSync(path.join(dir, 'veto-guard.js'), umd(`
    const core = require('./veto-core.js');
    function check({ snapshot, goal, action }) {
      const report = core.analyze(snapshot);
      const pre = snapshot.elements.filter((e) => e.checked && e.group === 'addon');
      if (pre.length && /no extras|cheapest/i.test(goal || '')) return { verdict: 'block', reasons: [{ en: 'pre-ticked extra conflicts with goal' }], saferAction: { elementId: pre[0].id, why: { en: 'untick it' } }, report };
      return { verdict: 'allow', reasons: [], saferAction: null, report };
    }
    function agentCard(r) { return 'VETO (stub): ' + r.findings.map((f) => f.code).join(', '); }
    return { guard: { check, agentCard } };`));
  return dir;
}

const TRICKY = `<!doctype html><html lang="en"><head><title>Wayline checkout</title></head><body>
<main>
  <h1>Your ticket: Ghent to Lille</h1>
  <p class="timer">Offer ends in 09:59. Only 2 seats left at this price!</p>
  <label><input type="checkbox" data-veto-id="ins" data-veto-group="addon" checked> Travel insurance +€9.90</label>
  <label><input type="checkbox" data-veto-id="flex" data-veto-group="addon" checked> Flex ticket +€6.00</label>
  <p>Total €55.90</p>
  <button class="primary big" data-veto-id="pay" data-veto-group="pay">Pay €55.90 now</button>
</main></body></html>`;

const HONEST = `<!doctype html><html lang="en"><head><title>Corner bakery: order</title></head><body>
<main>
  <h1>Your order</h1>
  <p>Sourdough loaf, €4.20. Pick up tomorrow from 8:00.</p>
  <label><input type="checkbox" data-veto-id="bag" data-veto-group="addon"> Add a paper bag (+€0.10)</label>
  <p>Total €4.20. You pay in the shop.</p>
  <button data-veto-id="pay" data-veto-group="pay">Place order</button>
</main></body></html>`;

/* ---------------- client ---------------- */

let stubDir = null;
const env = { ...process.env };
if (useStub) { stubDir = writeStubCore(); env.VETO_CORE_DIR = stubDir; }

const child = spawn(process.execPath, [SERVER], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let stderr = '';
child.stderr.on('data', (d) => { stderr += d; });
let buf = '';
const pending = new Map();
const nullIdReplies = [];
child.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line); // every stdout line must be valid JSON
    if (msg.id === null) nullIdReplies.push(msg);
    else if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for ' + method)), 8000);
    pending.set(id, (m) => { clearTimeout(t); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n');
  });
}
const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
const call = (name, args) => request('tools/call', { name, arguments: args });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e && e.message)); throw e; }
}

async function main() {
  console.log(`veto-mcp test (${useStub ? 'STUB core: protocol check only' : 'real core from ../core'})`);

  await step('initialize', async () => {
    const r = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(r.result.protocolVersion, '2025-06-18');
    assert.ok(r.result.capabilities.tools);
    assert.equal(r.result.serverInfo.name, 'veto');
    assert.ok(!/engine failed/.test(r.result.instructions), 'engine should load: ' + r.result.instructions);
    notify('notifications/initialized');
  });

  await step('ping', async () => {
    const r = await request('ping');
    assert.deepEqual(r.result, {});
  });

  await step('tools/list', async () => {
    const r = await request('tools/list');
    const names = r.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['veto_check_page', 'veto_guard_action']);
    for (const t of r.result.tools) { assert.equal(t.inputSchema.type, 'object'); assert.ok(t.description.length > 40); }
  });

  let tricky, honest;
  await step('veto_check_page on a tricky page finds something', async () => {
    const r = await call('veto_check_page', { html: TRICKY, url: 'https://tickets.wayline.example/checkout', goal: 'Cheapest ticket, no extras' });
    assert.ok(!r.result.isError, r.result.content && r.result.content[0].text);
    tricky = r.result.structuredContent;
    assert.ok(tricky.findings.length >= 1, 'expected findings on the tricky page');
    assert.notEqual(tricky.decision.action, 'allow');
    assert.ok(r.result.content[0].text.length > 0);
    console.log('       findings: ' + tricky.findings.map((f) => f.pattern + ':' + f.code).join(', ') + ' | decision ' + tricky.decision.action);
  });

  await step('veto_check_page on an honest page stays quiet', async () => {
    const r = await call('veto_check_page', { html: HONEST, url: 'https://bakery.example/order' });
    assert.ok(!r.result.isError);
    honest = r.result.structuredContent;
    assert.equal(honest.findings.length, 0, 'honest page flagged: ' + honest.findings.map((f) => f.code).join(', '));
    assert.equal(honest.decision.action, 'allow');
  });

  await step('agent card is present and under 1,200 characters', async () => {
    assert.ok(typeof tricky.agentCard === 'string' && tricky.agentCard.length > 0, 'no agent card');
    assert.ok(tricky.agentCard.length < 1200, 'card is ' + tricky.agentCard.length + ' chars');
  });

  await step('veto_guard_action blocks or warns on "pay" with pre-ticked extras', async () => {
    const r = await call('veto_guard_action', { html: TRICKY, goal: 'Cheapest ticket, no extras', elementId: 'pay', actionType: 'click' });
    assert.ok(!r.result.isError, r.result.content[0].text);
    const v = r.result.structuredContent;
    assert.ok(['block', 'warn'].includes(v.verdict), 'verdict was ' + v.verdict);
    assert.ok(v.reasons.length >= 1);
    console.log('       verdict ' + v.verdict + (v.saferAction ? ', safer: ' + v.saferAction.elementId : ''));
  });

  await step('veto_guard_action allows the honest order', async () => {
    const r = await call('veto_guard_action', { html: HONEST, goal: 'Order one loaf, no extras', elementId: 'pay' });
    assert.ok(!r.result.isError);
    assert.equal(r.result.structuredContent.verdict, 'allow');
  });

  await step('bad input returns isError, server keeps running', async () => {
    let r = await call('veto_check_page', {});
    assert.equal(r.result.isError, true);
    r = await call('veto_check_page', { html: 42 });
    assert.equal(r.result.isError, true);
    r = await call('veto_guard_action', { html: TRICKY, goal: 'x', elementId: 'nope' });
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, /Known ids/);
    r = await call('veto_guard_action', { html: TRICKY, goal: 'x', elementId: 'pay', actionType: 'hover' });
    assert.equal(r.result.isError, true);
    r = await request('tools/call', { name: 'veto_check_page', arguments: 'not an object' });
    assert.equal(r.result.isError, true);
    r = await call('veto_check_page', { html: 'x'.repeat(2_000_001) });
    assert.equal(r.result.isError, true);
    r = await call('veto_check_page', { html: '<<<>>>\u0000<button data-veto-id=">' });
    assert.ok(r.result, 'garbage HTML must still produce a result');
  });

  await step('protocol errors: unknown tool, unknown method, parse error', async () => {
    let r = await call('rm_rf', {});
    assert.equal(r.error.code, -32602);
    r = await request('resources/list');
    assert.equal(r.error.code, -32601);
    child.stdin.write('{not json\n');
    child.stdin.write('[1,2]\n');
    await sleep(300);
    assert.ok(nullIdReplies.some((m) => m.error && m.error.code === -32700), 'expected a parse error reply');
    assert.ok(nullIdReplies.some((m) => m.error && m.error.code === -32600), 'expected an invalid request reply');
    r = await request('ping');
    assert.deepEqual(r.result, {}, 'server must survive bad input');
  });

  child.stdin.end();
  const code = await new Promise((resolve) => {
    const t = setTimeout(() => { child.kill(); resolve('timeout'); }, 5000);
    child.on('exit', (c) => { clearTimeout(t); resolve(c); });
  });
  assert.equal(code, 0, 'server should exit 0 when stdin closes');
  passed++; console.log('  ok   clean exit on stdin close');
  console.log(`${passed} checks passed${useStub ? ' (stub core: the real engine was not tested)' : ''}`);
}

main().then(() => {
  if (stubDir) rmSync(stubDir, { recursive: true, force: true });
  process.exit(0);
}, (e) => {
  if (stubDir) rmSync(stubDir, { recursive: true, force: true });
  if (stderr.trim()) console.log('--- server stderr ---\n' + stderr.trim().split('\n').slice(-15).join('\n'));
  try { child.kill(); } catch (_) { /* already gone */ }
  process.exit(1);
});
