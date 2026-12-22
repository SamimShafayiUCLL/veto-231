// A project with "type": "module" that copies the folders (as cli/github-action.example.yml says) must still load them.
// Copies core/, app/, cli/ and agent/ into a temporary ES-module project. Run: node --test test/module-project.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = '<label><input type="checkbox" checked> Travel insurance +€9.90</label><p>Offer ends in 09:59</p><button data-veto-id="pay">Pay €49.90</button>';

test('the copied folders work inside a "type": "module" project: core, scan CLI and MCP server', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-esm-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['core', 'app', 'cli', 'agent']) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }\n');
  fs.writeFileSync(path.join(dir, 'page.html'), PAGE);
  const run = (args, input) => spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', input, timeout: 60000 });

  fs.writeFileSync(path.join(dir, 'load.mjs'), "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n" +
    "const V = Object.assign({}, require('./core/veto-core.js'), require('./core/veto-html.js'), require('./core/veto-guard.js'));\nconsole.log(typeof V.analyze, typeof V.htmlToSnapshot, typeof V.guard.check);\n");
  assert.equal(run(['load.mjs']).stdout.trim(), 'function function function');

  const scan = run(['cli/veto-scan.mjs', 'page.html']);
  assert.ok(scan.status === 0 || scan.status === 1, 'exit ' + scan.status + ' ' + scan.stderr);
  assert.match(scan.stdout, /page\.html/);

  const lines = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'veto_guard_action', arguments: { html: PAGE, goal: 'no extras', elementId: 'pay' } } }
  ];
  const mcp = run(['agent/veto-mcp.mjs'], lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const reply = mcp.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
  assert.equal(reply.result.structuredContent.verdict, 'block', mcp.stdout.slice(0, 400) + mcp.stderr);
});
