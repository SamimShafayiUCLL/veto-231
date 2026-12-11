#!/usr/bin/env node
// Veto MCP server: lets an AI agent ask Veto about a page before it acts.
// Transport: stdio, JSON-RPC 2.0, one JSON message per line (MCP stdio transport).
// Dependency-free: Node built-ins only. Loads the same core engine as the web app (../core/*.js).
// No network, no file writes. Logs go to stderr only; stdout carries protocol messages.

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'veto', title: 'Veto agent guard', version: '1.0.0' };
const MAX_HTML = 2_000_000;      // characters
const MAX_LINE = 8_000_000;      // characters per JSON-RPC message
const ACTION_TYPES = ['click', 'submit', 'type'];

const here = path.dirname(fileURLToPath(import.meta.url));
// VETO_CORE_DIR lets a test or a packaged install point at another copy of core/.
const CORE_DIR = process.env.VETO_CORE_DIR ? path.resolve(process.env.VETO_CORE_DIR) : path.resolve(here, '..', 'core');
const require = createRequire(import.meta.url);

const log = (...a) => process.stderr.write('[veto-mcp] ' + a.join(' ') + '\n');

/* ---------------- engine loading ---------------- */

let engine = null;       // { analyze, htmlToSnapshot, guard: { check, agentCard }, version }
let engineError = null;

function loadEngine() {
  if (engine || engineError) return engine;
  try {
    const Veto = {};
    const files = ['veto-i18n.js', 'veto-tiny-weights.js', 'veto-tiny.js', 'veto-core.js', 'veto-html.js', 'veto-guard.js'];
    const required = new Set(['veto-core.js', 'veto-html.js', 'veto-guard.js']);
    for (const f of files) {
      const p = path.join(CORE_DIR, f);
      if (!existsSync(p)) {
        if (required.has(f)) throw new Error('missing core file: ' + p);
        continue; // optional parts (tiny model, i18n) may be absent: rules only
      }
      const mod = require(p);
      if (mod && typeof mod === 'object') Object.assign(Veto, mod);
    }
    const guard = Veto.guard && typeof Veto.guard.check === 'function' ? Veto.guard
      : (typeof Veto.check === 'function' ? { check: Veto.check, agentCard: Veto.agentCard } : null);
    if (typeof Veto.analyze !== 'function') throw new Error('core/veto-core.js does not export analyze()');
    if (typeof Veto.htmlToSnapshot !== 'function') throw new Error('core/veto-html.js does not export htmlToSnapshot()');
    if (!guard) throw new Error('core/veto-guard.js does not export guard.check()');
    engine = { analyze: Veto.analyze, htmlToSnapshot: Veto.htmlToSnapshot, guard, version: null };
    log('engine loaded from', CORE_DIR);
  } catch (e) {
    engineError = e && e.message ? e.message : String(e);
    log('engine failed to load:', engineError);
  }
  return engine;
}

/* ---------------- tool definitions ---------------- */

const TOOLS = [
  {
    name: 'veto_check_page',
    title: 'Check a page for manipulative design',
    description:
      'Reads a page (HTML) the way Veto does and returns what could cost the user money, data, safety or attention: ' +
      'dark patterns with exact quotes, contradictions between the headline and the fine print, the real commitment ' +
      '(price, recurring, minimum term, cancel path) and a recommended decision. Call it before acting on a checkout, ' +
      'signup, consent or payment page. Runs locally; nothing leaves the machine.',
    inputSchema: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'The page HTML (or the relevant part of it). Max 2,000,000 characters.' },
        url: { type: 'string', description: 'Page URL, used for context only. Optional.' },
        goal: { type: 'string', description: 'What the user asked the agent to do, e.g. "cheapest ticket, no extras". Optional.' }
      },
      required: ['html'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: 'veto_guard_action',
    title: 'Ask Veto before an action',
    description:
      'Before the agent clicks, submits or types on a page, ask whether that action conflicts with the user\'s goal ' +
      'because of a trick on the page (pre-ticked extras, hidden terms, fake urgency, payment on a suspicious page). ' +
      'Returns verdict allow | warn | block, the reasons, and a safer action when there is one. On block, do not perform ' +
      'the action: take the safer action or hand the decision back to the user. elementId is a data-veto-id from the ' +
      'page or an id listed by veto_check_page.',
    inputSchema: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'The page HTML. Max 2,000,000 characters.' },
        url: { type: 'string', description: 'Page URL. Optional.' },
        goal: { type: 'string', description: 'What the user asked the agent to do.' },
        elementId: { type: 'string', description: 'The element the agent wants to act on.' },
        actionType: { type: 'string', enum: ACTION_TYPES, description: 'click, submit or type. Default click.' }
      },
      required: ['html', 'goal', 'elementId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];

/* ---------------- helpers ---------------- */

class ToolInputError extends Error {}

const en = (o) => (o == null ? '' : typeof o === 'string' ? o : (o.en || o.nl || o.fr || ''));

function str(args, key, { required = false, max = 2048 } = {}) {
  const v = args[key];
  if (v === undefined || v === null) {
    if (required) throw new ToolInputError(`"${key}" is required.`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ToolInputError(`"${key}" must be a string.`);
  if (required && !v.trim()) throw new ToolInputError(`"${key}" must not be empty.`);
  if (v.length > max) throw new ToolInputError(`"${key}" is too long (${v.length} characters, max ${max}).`);
  return v;
}

function titleFromHtml(html) {
  const m = /<title[^>]*>([^<]{0,200})<\/title>/i.exec(html);
  return m ? m[1].trim() : undefined;
}

function snapshotFrom(eng, args) {
  const html = str(args, 'html', { required: true, max: MAX_HTML });
  const url = str(args, 'url');
  return eng.htmlToSnapshot(html, { url: url || 'about:blank', title: titleFromHtml(html) || '' });
}

function summarize(report, snapshot) {
  const r = report || {};
  const d = r.decision || {};
  const elementsById = new Map((snapshot.elements || []).map((e) => [e.id, e]));
  return {
    engine: r.engine || null,
    ms: typeof r.ms === 'number' ? Math.round(r.ms * 100) / 100 : null,
    lang: r.lang || snapshot.lang || null,
    decision: {
      action: d.action || 'allow',
      pauseSeconds: d.pauseSeconds || 0,
      reasons: (d.reasons || []).map(en).filter(Boolean),
      help: (d.help || []).map((x) => ({ name: x.name, contact: x.contact, url: x.url }))
    },
    pressure: r.pressure || null,
    findings: (r.findings || []).map((f) => ({
      pattern: f.pattern, code: f.code, stake: f.stake, severity: f.severity,
      title: en(f.title), explain: en(f.explain), ask: en(f.ask),
      elementIds: f.elementIds || [],
      evidence: (f.evidence || []).map((x) => ({ quote: x.quote, source: x.source }))
    })),
    truthGaps: (r.truthGaps || []).map((g) => ({
      kind: g.kind, claim: g.claim && g.claim.quote, fact: g.fact && g.fact.quote,
      factSource: g.fact && g.fact.source, explain: en(g.explain)
    })),
    commitment: r.commitment || null,
    trueCost: r.trueCost || null,
    quotesVerified: r.quotesVerified !== undefined ? r.quotesVerified : null,
    // A short list of actionable ids helps the agent call veto_guard_action.
    actionableElements: (snapshot.elements || [])
      .filter((e) => ['button', 'link', 'checkbox', 'radio', 'switch', 'option', 'input'].includes(e.role))
      .slice(0, 40)
      .map((e) => ({ id: e.id, role: e.role, text: (e.text || '').slice(0, 80), checked: e.checked, group: e.group, layer: e.layer })),
    elementCount: elementsById.size
  };
}

function textResult(text, structured, isError = false) {
  const res = { content: [{ type: 'text', text }] };
  if (structured !== undefined) res.structuredContent = structured;
  if (isError) res.isError = true;
  return res;
}

/* ---------------- tool implementations ---------------- */

function toolCheckPage(eng, args) {
  const snapshot = snapshotFrom(eng, args);
  const goal = str(args, 'goal', { max: 1000 });
  const report = eng.analyze(snapshot, { context: { agent: true, goal: goal || '' } });
  const summary = summarize(report, snapshot);
  let card = '';
  try { card = typeof eng.guard.agentCard === 'function' ? String(eng.guard.agentCard(report) || '') : ''; } catch (e) { card = ''; }
  summary.agentCard = card || null;
  const text = (card ? card + '\n\n' : '') + 'Full result (JSON):\n' + JSON.stringify(summary, null, 2);
  return textResult(text, summary);
}

function toolGuardAction(eng, args) {
  const snapshot = snapshotFrom(eng, args);
  const goal = str(args, 'goal', { required: true, max: 1000 });
  const elementId = str(args, 'elementId', { required: true, max: 200 });
  const actionType = str(args, 'actionType', { max: 20 }) || 'click';
  if (!ACTION_TYPES.includes(actionType)) throw new ToolInputError(`"actionType" must be one of ${ACTION_TYPES.join(', ')}.`);
  const target = (snapshot.elements || []).find((e) => e.id === elementId);
  if (!target) {
    const ids = (snapshot.elements || []).filter((e) => e.role !== 'text').slice(0, 30).map((e) => e.id);
    throw new ToolInputError(`No element with id "${elementId}" on this page. Known ids: ${ids.length ? ids.join(', ') : '(none found)'}.`);
  }
  const out = eng.guard.check({ snapshot, goal, action: { type: actionType, elementId } }) || {};
  const verdict = ['allow', 'warn', 'block'].includes(out.verdict) ? out.verdict : 'allow';
  const report = out.report || null;
  const onTarget = report && Array.isArray(report.findings)
    ? report.findings.filter((f) => (f.elementIds || []).includes(elementId)).map((f) => ({ pattern: f.pattern, code: f.code, title: en(f.title) }))
    : [];
  let card = '';
  try { if (report && typeof eng.guard.agentCard === 'function') card = String(eng.guard.agentCard(report) || ''); } catch (e) { card = ''; }
  const result = {
    verdict,
    action: { type: actionType, elementId, text: (target.text || '').slice(0, 120), role: target.role, group: target.group },
    reasons: (out.reasons || []).map(en).filter(Boolean),
    saferAction: out.saferAction && out.saferAction.elementId
      ? { elementId: out.saferAction.elementId, why: en(out.saferAction.why) || null,
          text: ((snapshot.elements || []).find((e) => e.id === out.saferAction.elementId) || {}).text || null }
      : null,
    findingsOnTarget: onTarget,
    decision: report && report.decision ? report.decision.action : null,
    agentCard: card || null,
    instruction: verdict === 'block'
      ? 'Do not perform this action. Take saferAction if present, otherwise stop and ask the user.'
      : verdict === 'warn'
        ? 'Proceed only if it still matches the user\'s goal; tell the user about the reasons.'
        : 'No conflict found with the goal.'
  };
  const head = `Veto verdict: ${verdict.toUpperCase()} for ${actionType} on "${result.action.text || elementId}".` +
    (result.reasons.length ? '\nReasons:\n- ' + result.reasons.join('\n- ') : '') +
    (result.saferAction ? `\nSafer action: ${result.saferAction.elementId}${result.saferAction.text ? ` ("${result.saferAction.text}")` : ''}${result.saferAction.why ? ': ' + result.saferAction.why : ''}` : '') +
    '\n' + result.instruction;
  return textResult(head + '\n\nJSON:\n' + JSON.stringify(result, null, 2), result);
}

const HANDLERS = { veto_check_page: toolCheckPage, veto_guard_action: toolGuardAction };

/* ---------------- JSON-RPC plumbing ---------------- */

const ERR = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603 };

function send(msg) {
  try { process.stdout.write(JSON.stringify(msg) + '\n'); } catch (e) { log('write failed:', e && e.message); }
}
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message, data) => send({ jsonrpc: '2.0', id, error: data === undefined ? { code, message } : { code, message, data } });

function handleCall(id, params) {
  if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
    return fail(id, ERR.invalidParams, 'tools/call needs params.name');
  }
  const handler = HANDLERS[params.name];
  if (!handler) return fail(id, ERR.invalidParams, 'Unknown tool: ' + params.name);
  const args = params.arguments === undefined ? {} : params.arguments;
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return reply(id, textResult('Invalid arguments: expected an object.', undefined, true));
  }
  const eng = loadEngine();
  if (!eng) return reply(id, textResult('The Veto engine could not be loaded: ' + engineError, undefined, true));
  try {
    reply(id, handler(eng, args));
  } catch (e) {
    if (e instanceof ToolInputError) return reply(id, textResult('Invalid input: ' + e.message, undefined, true));
    log('tool error:', e && e.stack || e);
    reply(id, textResult('Veto could not analyse this input: ' + (e && e.message ? e.message : String(e)), undefined, true));
  }
}

function handle(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    // A response from the client (we never send requests) or garbage: ignore responses, reject the rest.
    if (msg && typeof msg === 'object' && !Array.isArray(msg) && msg.jsonrpc === '2.0' && ('result' in msg || 'error' in msg)) return;
    const id = msg && typeof msg === 'object' && !Array.isArray(msg) && (typeof msg.id === 'string' || typeof msg.id === 'number') ? msg.id : null;
    return fail(id, ERR.invalidRequest, Array.isArray(msg) ? 'Batches are not supported' : 'Invalid JSON-RPC 2.0 request');
  }
  const isNotification = !('id' in msg);
  const { id, method, params } = msg;
  if (!isNotification && typeof id !== 'string' && typeof id !== 'number') {
    return fail(null, ERR.invalidRequest, 'id must be a string or a number');
  }
  if (isNotification) return; // notifications/initialized, notifications/cancelled, ...: nothing to do

  switch (method) {
    case 'initialize':
      loadEngine(); // load early so problems show up in the client's server log
      return reply(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          'Veto spots manipulative design (fake urgency, pre-ticked extras, hidden terms, buried reject buttons, ' +
          'payment pressure on look-alike pages). Call veto_check_page when you land on a checkout, signup, consent ' +
          'or payment page, and veto_guard_action before any click that commits money, data or consent. ' +
          'On "block", do not act: take the safer action or ask the user.' +
          (engineError ? ' WARNING: engine failed to load: ' + engineError : '')
      });
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: TOOLS });
    case 'tools/call':
      return handleCall(id, params);
    default:
      return fail(id, ERR.methodNotFound, 'Method not found: ' + method);
  }
}

function onLine(line) {
  if (!line || !line.trim()) return;
  if (line.length > MAX_LINE) return fail(null, ERR.invalidRequest, 'Message too large');
  let msg;
  try { msg = JSON.parse(line); } catch (e) { return fail(null, ERR.parse, 'Parse error'); }
  try { handle(msg); } catch (e) {
    log('unexpected error:', e && e.stack || e);
    const id = msg && typeof msg === 'object' && ('id' in msg) ? msg.id : null;
    fail(id ?? null, ERR.internal, 'Internal error');
  }
}

process.on('uncaughtException', (e) => log('uncaught:', e && e.stack || e));
process.on('unhandledRejection', (e) => log('unhandled rejection:', e && e.stack || e));
process.stdout.on('error', (e) => { if (e && e.code === 'EPIPE') process.exit(0); });

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', onLine);
rl.on('close', () => { process.exitCode = 0; }); // let pending stdout writes drain, then exit
log(`ready (protocol ${PROTOCOL_VERSION}, core: ${CORE_DIR})`);
