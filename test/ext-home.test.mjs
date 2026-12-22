// The extension on Veto's own website: it reads, tells the page it is there, and draws nothing until the visitor hands an example
// over. Every other site learns nothing. Real headless Chrome or Edge, the real site and the real content scripts.
// Run: node --test test/ext-home.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { SKIP, launch, sleep } from './ext-harness.mjs';

const require = createRequire(import.meta.url);
const HOME = { home: true };
const state = (veto, what) => veto('(function (C) { return ' + what + '; })(__vetoTest.content)');
async function until(read, what) {
  for (let k = 0; k < 160; k++) { const v = await read().catch(() => null); if (v) return v; await sleep(100); }
  throw new Error('never: ' + what);
}

test('what the page accepts from an extension: plain values in the expected shape, nothing else', () => {
  require('../app/companion.js');
  const read = globalThis.Veto.companion.read;
  const good = { version: '1.2.3', state: 'on', lang: 'nl', live: false, chars: 10, controls: 2, ms: 3, found: ['preticked_addon'], kind: 'pay', pause: true };
  const sent = (o) => JSON.stringify({ v: 1, ...o });
  assert.deepEqual(read(sent(good)), good);
  assert.match(globalThis.Veto.companion.homeHTML(read(sent(good))), /version 1\.2\.3, with notes in Dutch/);
  for (const bad of ['', 'x', '{}', 'null', '[]', '{"v":2,"state":"on"}', '{"v":1,"state":"evil"}', sent({ ...good, state: ['on'] })]) assert.equal(read(bad), null, bad);
  const odd = read(JSON.stringify({ v: 1, state: 'on', version: '<img src=x>', lang: '__proto__', live: 'yes', chars: -4, controls: 1e999, ms: 'fast', found: ['<b>', 7, 'ok', 'x'.repeat(99)], kind: 'steal', pause: 1 }));
  assert.deepEqual(odd, { version: '', state: 'on', lang: 'en', live: false, chars: null, controls: null, ms: null, found: ['ok'], kind: '', pause: false });
  assert.ok(!/undefined|NaN|null/.test(globalThis.Veto.companion.homeHTML(odd)), 'odd values leave no holes in the text');
  assert.equal(globalThis.Veto.companion.homeHTML(null), '', 'no extension: no section');
});

test('the extension at home', { skip: SKIP, timeout: 200000 }, async (t) => {
  const browser = await launch();
  try {
    await t.test('the overview says it is there; the extension draws nothing', async () => {
      const p = await browser.open('', { site: 'index.html' });
      await until(() => p.eval('!!document.getElementById("hm-ext")'), 'overview');
      assert.equal(await p.eval('document.getElementById("hm-ext").hidden'), true, 'nobody without the extension sees the section');
      const veto = await p.inject(null, { settings: { v: 1, lang: 'nl' } }, HOME);
      await p.looked(veto);
      const text = await until(() => p.eval('!document.getElementById("hm-ext").hidden && /It read this page too/.test(document.getElementById("hm-ext").textContent) && document.getElementById("hm-ext").textContent'), 'section');
      assert.match(text, /Veto is on in this browser/);
      assert.match(text, /notes are in Dutch/);
      assert.equal(await state(veto, '!!(C.state.mount || C.state.pill)'), false);
      await p.close();
    });

    await t.test('an example: quiet first, the same tricks as the site; handed over it marks, holds the pay click, and goes again', async () => {
      const p = await browser.open('', { site: 'index.html#playground:shardfall' });
      await until(() => p.eval('!!document.querySelector(".pg-stage .site")'), 'example');
      const veto = await p.inject(null, null, HOME);
      await p.looked(veto);
      const line = await until(() => p.eval('(function (t) { return /found/.test(t) && t; })(document.querySelector(".pg-own").textContent)'), 'line about the extension');
      assert.match(line, /read this page too and found the same \d tricks/);
      assert.equal(await state(veto, '!!(C.state.mount || C.state.pill)'), false, 'quiet until asked');
      const sum = await veto('__vetoSend({ type: "veto:get" })');
      assert.ok(sum.rendered && !sum.degraded.includes('render'), 'being quiet here is not a failure to draw');

      await p.eval('document.querySelector("[data-act=own]").click(); 1');
      await until(() => state(veto, '!!C.state.mount'), 'the extension takes over');
      assert.equal(await p.eval('document.querySelector("[data-ctl=veto]").checked'), false, 'the site takes its own marks away');
      assert.match(await p.eval('document.querySelector(".pg-own").textContent'), /has this page now/);
      // the site promises a pause at the pay button: press it with a real click
      assert.match(await p.eval('document.querySelector(".pg-own").textContent'), /press the button that costs money to see its pause/);
      const at = await p.eval('(function () { var b = [].slice.call(document.querySelectorAll(".pg-stage .site button")).filter(function (x) { return /^Buy now/.test(x.textContent.trim()); })[0]; b.scrollIntoView({ block: "center" }); var r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()');
      await p.click(at[0], at[1]);
      await until(() => state(veto, '!!C.pauseOpen()'), 'the pause');
      await state(veto, 'C.unmount() || 1');
      await p.eval('document.querySelector("[data-act=own]").click(); 1');

      await until(() => state(veto, '!C.state.mount && !C.state.pill'), 'the extension goes quiet again');
      assert.equal(await p.eval('document.querySelector("[data-ctl=veto]").checked'), true);

      await p.eval('document.querySelector("[data-act=own]").click(); 1');
      await until(() => state(veto, '!!C.state.mount'), 'and takes over again');
      await p.eval('location.hash = "#home"; 1');
      await until(() => state(veto, '!C.state.mount && !C.state.pill'), 'leaving the example ends it');
      await p.close();
    });

    await t.test('an honest example handed over: it says why there is so little to see', async () => {
      const p = await browser.open('', { site: 'index.html#playground:control-bakery' });
      await until(() => p.eval('!!document.querySelector(".pg-stage .site")'), 'example');
      const veto = await p.inject(null, null, HOME);
      await p.looked(veto);
      await until(() => p.eval('/found no tricks/.test(document.querySelector(".pg-own").textContent)'), 'nothing found');
      await p.eval('document.querySelector("[data-act=own]").click(); 1');
      await until(() => state(veto, '!!C.state.pill'), 'the small note at "Order and pay"');
      assert.equal(await state(veto, '!!C.state.mount'), false);
      assert.match(await p.eval('document.querySelector(".pg-own").textContent'), /all you get is a small note/);
      await p.close();
    });

    await t.test('switched off, it says so and nothing more', async () => {
      const p = await browser.open('', { site: 'index.html#playground:wayline' });
      await until(() => p.eval('!!document.querySelector(".pg-stage .site")'), 'example');
      await p.eval('window.said = []; document.addEventListener("veto:extension", function (e) { said.push(JSON.parse(e.detail)); }); 1');
      await p.inject(null, { settings: { v: 1, enabled: false } }, HOME);
      const said = await until(() => p.eval('said.length && said[said.length - 1]'), 'word from the extension');
      assert.equal(said.state, 'off');
      assert.deepEqual([said.chars, said.found.length, said.kind], [0, 0, '']);
      assert.equal(await p.eval('document.querySelector(".pg-stage").hasAttribute("data-veto-ignore")'), true);
      await p.close();
    });

    await t.test('any other site is told nothing, cannot ask, and cannot silence Veto', async () => {
      const p = await browser.open('<!doctype html><html lang="en"><title>Shop</title><body><h1>Checkout</h1><p>Hurry, only 2 left! Offer ends in 09:58.</p>' +
        '<form><label><input type="checkbox" checked> Add insurance €5 per month</label><p>Total €24.00</p><button>Pay €24.00</button></form>' +
        '<script>window.said = 0; document.addEventListener("veto:extension", function () { said++; });</script></body></html>');
      const veto = await p.inject();
      await p.looked(veto);
      assert.equal(await state(veto, '!!C.state.mount'), true, 'Veto marks it');
      await p.eval('["hello", "quiet", "show"].forEach(function (a) { document.dispatchEvent(new CustomEvent("veto:site", { detail: JSON.stringify({ v: 1, ask: a }) })); }); 1');
      await sleep(300);
      assert.equal(await p.eval('said'), 0);
      assert.equal(await state(veto, '!!C.state.mount'), true);
      await p.close();
    });
  } finally { await browser.close(); }
});
