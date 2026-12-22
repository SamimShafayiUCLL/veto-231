// The examples we publish (app/agent.js developer tab, agent/README.md) are taken out of the files and run as printed, so they cannot drift.
// Node examples run here; the live-page example runs in headless Chrome or Edge. Run: node --test test/agent-docs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runGuard, SKIP } from './guard-live.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

// a snippet of the page: the array literal between "var NAME = " and ".join"
function pageSnippet(name) {
  const m = new RegExp('var ' + name + ' = (\\[[\\s\\S]*?\\n {2}\\])\\.join\\(\'\\\\n\'\\);').exec(read('app/agent.js'));
  assert.ok(m, name + ' is in app/agent.js');
  return vm.runInNewContext(m[1]).join('\n');
}
const readme = [...read('agent/README.md').matchAll(/```js\n([\s\S]*?)```/g)].map((x) => x[1]);
const liveDocs = readme.filter((c) => c.includes('Veto.sensor.snapshot'));
const staticDocs = readme.filter((c) => c.includes('Veto.htmlToSnapshot') && c.includes('require('));

function runNode(code, fromDir) {
  const log = [];
  const require = createRequire(path.join(ROOT, fromDir, 'snippet.js'));
  const out = new Function('require', 'console', code + '\nreturn { g, card, target };')(require, { log: (...a) => log.push(a.join(' ')) });
  return { log, ...out };
}

test('the static example on the page and in the README runs as printed and blocks the pre-ticked extra', () => {
  assert.equal(staticDocs.length, 1, 'one static example in the README');
  for (const [name, code, dir] of [['app/agent.js', pageSnippet('JS_SNIPPET'), '.'], ['agent/README.md', staticDocs[0], 'agent']]) {
    const r = runNode(code, dir);
    assert.equal(r.target.role, 'button', name);
    assert.equal(r.g.verdict, 'block', name + ': ' + r.g.reasons.map((x) => x.en).join(' / '));
    assert.ok(r.g.saferAction, name + ' names the box to untick');
    assert.match(r.log.join('\n'), /^Do not click:/, name);
    assert.ok(r.card.length > 0 && r.card.length < 1200, name);
  }
});

test('both places say that HTML text is for static files and loses ticks and typed values', () => {
  for (const f of ['app/agent.js', 'agent/README.md']) assert.match(read(f), /static files/, f);
  assert.match(read('agent/README.md'), /box you have since unticked and words you typed are not in it/);
});

test('the live example runs as printed on a running page: blocked while the box is ticked, clicked once it is not', { skip: SKIP }, () => {
  const live = pageSnippet('LIVE_SNIPPET');
  assert.equal(liveDocs.length, 1);
  assert.equal(liveDocs[0].trim(), live.trim(), 'the README and the page print the same live example');
  const body = '<label><input type="checkbox" id="ins"> Travel insurance +€9.90</label><p id="n"></p><button id="pay">Pay €49.90</button>';
  const out = runGuard(body, `
    var logs = [], clicks = 0, box = document.getElementById('ins');
    console.log = function () { logs.push(Array.prototype.join.call(arguments, ' ')); };
    document.getElementById('pay').addEventListener('click', function () { clicks++; });
    var run = function () {
${live}
    };
    var out = {};
    box.checked = true;               // ticked by a script, as a controlled input does: the HTML never says so
    run(); out.ticked = { log: logs.splice(0).join(' | '), clicks: clicks };
    box.checked = false;
    run(); out.unticked = { log: logs.splice(0).join(' | '), clicks: clicks };
    finish(out);`);
  assert.match(out.ticked.log, /^Do not click: .*<input type="checkbox" id="ins">/);
  assert.equal(out.ticked.clicks, 0);
  assert.equal(out.unticked.clicks, 1, out.unticked.log);
});

test('the README shows the Playwright hook by the names it really has, and the snippet parses', async () => {
  const hook = readme.find((c) => c.includes('guardedClick(page'));
  assert.ok(hook);
  const { guardedClick } = await import('../agent/playwright.mjs');
  assert.equal(typeof guardedClick, 'function');
  // run the printed lines with a stand-in for the hook: same call shape, the block branch included
  const body = hook.replace(/^import .*$/m, '');
  const calls = [];
  const stub = async (page, locator, opts) => { calls.push(opts.goal, await opts.ask({ reasons: [{ en: 'why' }] })); return { clicked: false, verdict: 'block', reasons: [{ en: 'x' }], saferAction: null }; };
  const AsyncFunction = (async () => {}).constructor;
  await new AsyncFunction('guardedClick', 'page', 'askThePerson', 'tellTheAgent', body)(stub, { getByRole: () => ({}) }, async () => true, (...a) => calls.push(a[0]));
  assert.deepEqual(calls, ['Cheapest ticket, no extras', true, 'block']);
});
