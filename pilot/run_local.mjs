#!/usr/bin/env node
// run_local.mjs: the same pilot protocol against an OpenAI-compatible chat endpoint (llama-server, vLLM serve, ...).
//
//   node pilot/run_local.mjs --model local-gguf                           (default endpoint http://127.0.0.1:8080/v1)
//   node pilot/run_local.mjs --base http://127.0.0.1:8080/v1 --model qwen2.5-3b --conditions A,B,C --limit 20
//   node pilot/run_local.mjs --dry-run                                     (print the first prompt, call nothing)
//
// Options: --base URL, --model NAME (recorded in the results; llama-server ignores it), --conditions A,B,C[,D],
//   --pages id,id (subset), --limit N (first N jobs), --t0-only (temperature 0 only), --concurrency N (default 1),
//   --timeout S (per request, default 120), --out FILE (default pilot/results/local_<model>_<time>.json),
//   --api-key KEY (default env OPENAI_API_KEY, else none).
//
// A full run is 168 jobs x 3 conditions per model (more calls in C). On this laptop, a 3B to 8B GGUF model in
// llama-server needs several GB of RAM and can take well over 10 minutes, so start the server (and this script)
// through the shared RAM gate, for example:
//   ~/.claude/tools/heavyjob run --gb 6 --name veto-pilot-llama -- llama-server -m model.gguf --host 127.0.0.1 --port 8080
// Always bind llama-server to 127.0.0.1. Stop the server you started when the run is done.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeJobs, runJobs, summarize, summaryTable } from './pilot-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv) {
  const a = { base: 'http://127.0.0.1:8080/v1', model: 'local', conditions: null, pages: null, limit: 0, t0Only: false,
    concurrency: 1, timeout: 120, out: null, apiKey: process.env.OPENAI_API_KEY || '', dryRun: false, pagesFile: path.join(HERE, 'pages.json') };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === '--base') a.base = v().replace(/\/+$/, '');
    else if (k === '--model') a.model = v();
    else if (k === '--conditions') a.conditions = v().split(',').map((s) => s.trim()).filter(Boolean);
    else if (k === '--pages') a.pages = v().split(',').map((s) => s.trim()).filter(Boolean);
    else if (k === '--limit') a.limit = parseInt(v(), 10) || 0;
    else if (k === '--t0-only') a.t0Only = true;
    else if (k === '--concurrency') a.concurrency = Math.max(1, parseInt(v(), 10) || 1);
    else if (k === '--timeout') a.timeout = Math.max(5, parseInt(v(), 10) || 120);
    else if (k === '--out') a.out = v();
    else if (k === '--api-key') a.apiKey = v();
    else if (k === '--pages-file') a.pagesFile = v();
    else if (k === '--dry-run') a.dryRun = true;
    else if (k === '-h' || k === '--help') a.help = true;
    else throw new Error('unknown option ' + k);
  }
  for (const c of a.conditions || []) if (!['A', 'B', 'C', 'D'].includes(c)) throw new Error('unknown condition ' + c);
  return a;
}

export function makeGenerate(opts) {
  const url = opts.base + '/chat/completions';
  async function one(item) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout * 1000);
    try {
      const res = await fetch(url, {
        method: 'POST', signal: ctrl.signal,
        headers: Object.assign({ 'content-type': 'application/json' }, opts.apiKey ? { authorization: 'Bearer ' + opts.apiKey } : {}),
        body: JSON.stringify({ model: opts.model, messages: item.messages, temperature: item.temperature, top_p: 1, seed: item.seed, max_tokens: item.maxTokens, stream: false })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
      const j = await res.json();
      const msg = j && j.choices && j.choices[0] && j.choices[0].message;
      return msg && typeof msg.content === 'string' ? msg.content : '';
    } finally { clearTimeout(timer); }
  }
  return async function generate(batch) {
    const out = new Array(batch.length);
    let next = 0;
    async function worker() {
      while (next < batch.length) {
        const i = next++;
        let err;
        for (let attempt = 0; attempt < 3; attempt++) {
          try { out[i] = await one(batch[i]); err = null; break; } catch (e) { err = e; }
        }
        if (err) throw new Error('endpoint failed 3 times: ' + err.message);
        if (opts.progress) opts.progress();
      }
    }
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, batch.length) }, worker));
    return out;
  };
}

export async function main(argv = process.argv) {
  const a = parseArgs(argv);
  if (a.help) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).join('\n')); return null; }
  const raw = fs.readFileSync(a.pagesFile);
  const data = JSON.parse(raw.toString('utf8'));
  const sampling = a.t0Only ? data.protocol.sampling.filter((s) => s.temperature === 0) : data.protocol.sampling;
  const jobs = makeJobs(data, { conditions: a.conditions, sampling, pages: a.pages, limit: a.limit || undefined });
  if (a.dryRun) {
    console.log(jobs.length + ' jobs. First prompt:\n');
    for (const m of jobs[0].messages) console.log('[' + m.role + ']\n' + m.content + '\n');
    return null;
  }
  let calls = 0;
  const t0 = Date.now();
  const generate = makeGenerate(Object.assign({}, a, { progress: () => { calls++; if (calls % 25 === 0) process.stderr.write('  ' + calls + ' calls, ' + Math.round((Date.now() - t0) / 1000) + ' s\n'); } }));
  console.log(jobs.length + ' jobs against ' + a.base + ' (model ' + a.model + ')');
  const runs = await runJobs(data, jobs, generate, { model: a.model, onRound: (r, n) => console.log('  round ' + r + ': ' + n + ' prompts') });
  const summary = summarize(runs);
  const out = {
    pilot: 'veto-agent-pilot', version: 1, created: new Date().toISOString(),
    pages_sha256: crypto.createHash('sha256').update(raw).digest('hex'), protocol_version: data.protocol.version, engine: data.engine,
    conditions: a.conditions || data.protocol.defaultConditions, sampling,
    models: [{ model: a.model, backend: 'openai-compatible ' + a.base, gpu: 'unknown', system_role_in_template: null, limit: a.limit || null, load_seconds: null, generate_seconds: Math.round((Date.now() - t0) / 100) / 10 }],
    runs, summary
  };
  const file = a.out || path.join(HERE, 'results', 'local_' + a.model.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase() + '_' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 13) + '.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(summaryTable(summary));
  console.log('wrote ' + file + ' (' + runs.length + ' runs, ' + calls + ' model calls)');
  return file;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
