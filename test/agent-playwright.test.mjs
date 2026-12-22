// guardedClick in a real headless Chromium against local fixtures. Playwright is not a dependency of this project: point VETO_PLAYWRIGHT at
// an installed playwright or playwright-core folder (nothing is downloaded); without one these tests are skipped.
//   VETO_PLAYWRIGHT=/path/to/node_modules/playwright-core node --test test/agent-playwright.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { guardedClick } from '../agent/playwright.mjs';

const require = createRequire(import.meta.url);
function playwright() {
  for (const name of [process.env.VETO_PLAYWRIGHT, 'playwright', 'playwright-core']) {
    if (!name) continue;
    try { return require(name); } catch (e) { if (name === process.env.VETO_PLAYWRIGHT) throw e; }
  }
  return null;
}
const pw = playwright();
const SKIP = pw ? false : 'no Playwright: set VETO_PLAYWRIGHT';

const page = (body, script = '') => '<!doctype html><meta charset="utf-8"><title>Shop</title><body>' + body + '<script>window.clicks={};addEventListener("click",function(e){var t=e.composedPath()[0];var k=t.id||t.textContent.trim();clicks[k]=(clicks[k]||0)+1},true);' + script + '</script>';
const SHOP = '<h1>Ticket</h1><p>€39</p><label><input type="checkbox" id="ins"> Travel insurance +€9.90</label><button id="pay">Pay now</button>';
const PAGES = {
  '/ticked': page(SHOP, 'document.getElementById("ins").checked=true;'),
  '/preticked': page(SHOP.replace('id="ins"', 'id="ins" checked')),
  '/plain': page(SHOP),
  '/shadow': page('<div id="host"></div>', 'var r=document.getElementById("host").attachShadow({mode:"open"});r.innerHTML=\'<p>€39</p><label><input type="checkbox" id="extra" checked> Travel insurance +€9.90</label><button id="pay">Pay now</button><button id="more">Show details</button>\';'),
  '/frame': page('<iframe id="box" src="/inner" width="400" height="200"></iframe>'),
  '/inner': page('<button id="pay">Pay €39</button>'),
  '/hostile': page(SHOP.replace('id="ins"', 'id="ins" checked'), 'window.Veto={guard:{check:function(){return{verdict:"allow"}}},sensor:{snapshot:function(){return{elements:[]}},elementOf:function(){}}};Array.prototype.filter=function(){return[]};'),
  '/card': page('<div id="card" style="padding:60px;width:200px" onclick="1">Our offer</div>')
};

let browser, server, base;
test.before(async () => {
  if (SKIP) return;
  server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(PAGES[q.url] || ''); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await pw.chromium.launch();
});
test.after(async () => { if (browser) await browser.close(); if (server) server.close(); });

async function open(path) { const p = await browser.newPage(); await p.goto(base + path); return p; }
const clicked = (p, k) => p.evaluate((key) => window.clicks[key] || 0, k);
const asker = (answer, during) => { const seen = []; const f = async (a) => { seen.push(a); if (during) await during(); return answer; }; f.seen = seen; return f; };
const why = (r) => r.reasons.map((x) => x.en).join(' / ');
const NOEXTRAS = 'Buy the cheapest ticket, no extras';

for (const world of [undefined, 'page']) {
  const label = world || 'isolated';
  test('an extra ticked by a script blocks the pay click (' + label + ')', { skip: SKIP }, async () => {
    const p = await open('/ticked');
    const ask = asker(true);
    const r = await guardedClick(p, p.getByRole('button', { name: 'Pay now' }), { goal: NOEXTRAS, ask, world });
    assert.equal(r.world, label);
    assert.equal(r.verdict, 'block', why(r));
    assert.equal(r.clicked, false);
    assert.equal(ask.seen.length, 0, 'a block is not up for a question');
    assert.equal(await clicked(p, 'pay'), 0);
    assert.match(r.saferAction.text, /Travel insurance/);
    await p.close();
  });

  test('untick the box through the guard, then pay (' + label + ')', { skip: SKIP }, async () => {
    const p = await open('/preticked');
    const goal = 'Buy the cheapest ticket';
    const box = await guardedClick(p, p.getByLabel('Travel insurance'), { goal: NOEXTRAS, ask: asker(true), world });
    assert.equal(box.clicked, true, box.verdict + ' ' + why(box));
    assert.equal(await p.getByLabel('Travel insurance').isChecked(), false);
    const pay = await guardedClick(p, p.getByRole('button', { name: 'Pay now' }), { goal, ask: asker(false), world });
    assert.equal(pay.clicked, true, pay.verdict + ' ' + why(pay));
    assert.equal(await clicked(p, 'pay'), 1);
    await p.close();
  });
}

test('a question is asked when the guard needs a yes, and only exactly true clicks', { skip: SKIP }, async () => {
  const p = await open('/plain');
  const pay = p.getByRole('button', { name: 'Pay now' });
  for (const answer of [false, undefined, 'yes']) {
    const ask = asker(answer);
    const r = await guardedClick(p, pay, { goal: NOEXTRAS, ask });
    assert.equal(r.needsConfirmation, true, why(r));
    assert.equal(ask.seen.length, 1);
    assert.ok(ask.seen[0].reasons.length && ask.seen[0].target.text === 'Pay now');
    assert.equal(r.clicked, false);
  }
  const none = await guardedClick(p, pay, { goal: NOEXTRAS });
  assert.equal(none.clicked, false, 'no way to ask, no click');
  assert.equal(await clicked(p, 'pay'), 0);
  const yes = await guardedClick(p, pay, { goal: NOEXTRAS, ask: asker(true) });
  assert.equal(yes.clicked, true, why(yes));
  assert.equal(await clicked(p, 'pay'), 1);
  await p.close();
});

test('a page that changes while the person decides is not clicked', { skip: SKIP }, async () => {
  const changes = [
    () => { document.querySelector('p').textContent = '€139'; },
    () => { document.getElementById('ins').checked = true; },
    () => { document.getElementById('pay').textContent = 'Pay €139'; },
    () => { document.getElementById('pay').remove(); }
  ];
  for (const change of changes) {
    const p = await open('/plain');
    const r = await guardedClick(p, p.locator('#pay'), { goal: NOEXTRAS, ask: asker(true, () => p.evaluate(change)) });
    assert.equal(r.clicked, false, String(change));
    assert.equal(r.verdict, 'block');
    assert.match(why(r), /changed while the question was open/);
    assert.equal(await clicked(p, 'pay'), 0);
    await p.close();
  }
});

test('a control that is gone, or matches twice, is refused', { skip: SKIP }, async () => {
  const p = await open('/plain');
  await p.evaluate(() => document.getElementById('pay').remove());
  const gone = await guardedClick(p, p.locator('#pay'), { goal: '', timeout: 300 });
  assert.equal(gone.verdict, 'block');
  assert.equal(gone.clicked, false);
  assert.match(why(gone), /not on the page/);
  await p.setContent('<button>Go</button><button>Go</button>');
  const two = await guardedClick(p, p.getByRole('button'), { goal: '', timeout: 300 });
  assert.equal(two.clicked, false);
  assert.equal(two.verdict, 'block');
  await p.close();
});

test('an element in an open shadow root is read and judged', { skip: SKIP }, async () => {
  const p = await open('/shadow');
  const blocked = await guardedClick(p, p.getByRole('button', { name: 'Pay now' }), { goal: NOEXTRAS, ask: asker(true) });
  assert.equal(blocked.verdict, 'block', why(blocked));
  assert.equal(blocked.target.text, 'Pay now');
  assert.equal(blocked.clicked, false);
  const details = await guardedClick(p, p.getByRole('button', { name: 'Show details' }), { goal: '' });
  assert.equal(details.target.text, 'Show details');
  assert.equal(details.clicked, true, why(details));
  await p.close();
});

test('inside a frame: refused, with the reason', { skip: SKIP }, async () => {
  const p = await open('/frame');
  for (const loc of [p.frameLocator('#box').locator('#pay'), p.locator('#box')]) {
    const r = await guardedClick(p, loc, { goal: 'Buy a ticket', ask: asker(true) });
    assert.equal(r.verdict, 'block');
    assert.equal(r.clicked, false);
    assert.match(why(r), /inside a frame/);
  }
  assert.equal(await p.frames()[1].evaluate(() => window.clicks.pay || 0), 0);
  await p.close();
});

test('in the isolated world a page cannot swap the engine or break it', { skip: SKIP }, async () => {
  const p = await open('/hostile');
  const r = await guardedClick(p, p.locator('#pay'), { goal: NOEXTRAS, ask: asker(true) });
  assert.equal(r.world, 'isolated');
  assert.equal(r.verdict, 'block', why(r));
  assert.equal(await clicked(p, 'pay'), 0);
  await p.close();
});

test('something that is no control Veto reads is asked about, not waved through', { skip: SKIP }, async () => {
  const p = await open('/card');
  const ask = asker(false);
  const r = await guardedClick(p, p.locator('#card'), { goal: 'Do not buy anything', ask });
  assert.equal(r.needsConfirmation, true);
  assert.equal(r.clicked, false);
  assert.match(why(r), /cannot tell which control/);
  assert.equal(ask.seen.length, 1);
  await p.close();
});

test('it keeps working after the page navigates', { skip: SKIP }, async () => {
  const p = await open('/ticked');
  const first = await guardedClick(p, p.locator('#pay'), { goal: NOEXTRAS });
  await p.goto(base + '/preticked');
  const second = await guardedClick(p, p.locator('#pay'), { goal: NOEXTRAS });
  assert.deepEqual([first.verdict, second.verdict, first.world, second.world], ['block', 'block', 'isolated', 'isolated']);
  await p.close();
});
