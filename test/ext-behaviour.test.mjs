// What Veto does around the person's own actions, in a real headless Chrome or Edge with trusted input (no browser: skipped;
// set VETO_CHROME): typing is never a press, the page's controls stay reachable, a hidden card stays hidden, frames speak only
// when they ask for something, nothing is printed. Every page is invented. Run: node --test test/ext-behaviour.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SKIP, launch, sleep } from './ext-harness.mjs';

const page = (body, head = '') => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>t</title>' + head + '</head><body>' + body + '</body></html>';
const tricks = '<h1>Winter coat</h1><p>Offer ends in 09:59! Only 2 left in stock.</p><p>Total €24.00</p>';
const bar = '<div style="position:fixed;left:0;right:0;bottom:0;height:60px;background:#fff;display:flex;justify-content:space-between;align-items:center;padding:0 10px">' +
  '<b>€24.00</b><button id="buy" type="button" style="height:40px;width:110px">Buy now</button></div>';

// of 15 points spread over an element, how many the person can still press
const reachable = (p, id) => p.eval(`(function () { var e = document.getElementById('${id}'), r = e.getBoundingClientRect(), n = 0;
  for (var x = 1; x <= 5; x++) for (var y = 1; y <= 3; y++) if (document.elementFromPoint(r.left + r.width * x / 6, r.top + r.height * y / 4) === e) n++; return n; })()`);
const state = (veto, expr) => veto('(function (C) { return ' + expr + '; })(__vetoTest.content)');

test('the extension around the person', { skip: SKIP, timeout: 200000 }, async (t) => {
  const browser = await launch();
  try {
    await t.test('space and Enter while typing are not presses; Enter that submits the form still pauses', async () => {
      const p = await browser.open(page(tricks +
        '<form id="f" action="javascript:void(window.sent=1)"><label><input type="checkbox" checked> Add insurance €5 per month</label>' +
        '<input id="name" type="text"><textarea id="note"></textarea><button>Pay €24.00</button></form>' +
        '<div id="ed" contenteditable="true">x</div><div id="host"></div>' +
        '<script>document.getElementById("host").attachShadow({mode:"open"}).innerHTML = "<div contenteditable=true>y</div>";</script>'));
      const veto = await p.inject();
      await p.looked(veto);
      await sleep(2600);
      for (const at of ['getElementById("note")', 'getElementById("ed")', 'getElementById("host").shadowRoot.firstChild']) {
        await p.eval('document.' + at + '.focus(); 1');
        const runs = await state(veto, 'C.state.runs');
        for (const k of ['a', ' ', 'b', 'Enter', ' ']) await p.key(k);
        assert.equal(await state(veto, '!!C.pauseOpen()'), false, 'typing in ' + at);
        assert.ok((await state(veto, 'C.state.runs')) - runs <= 1, 'typing in ' + at + ' does not look again at each key');
      }
      await p.eval('document.getElementById("name").focus(); 1');
      for (const k of ['a', ' ']) await p.key(k);
      assert.equal(await state(veto, '!!C.pauseOpen()'), false);
      await p.key('Enter');
      await sleep(400);
      assert.equal(await state(veto, '!!C.pauseOpen()'), true, 'Enter in a form field submits: Veto pauses');
      assert.equal(await p.eval('window.sent || 0'), 0, 'and the form has not been sent');
      await p.close();
    });

    let remembered;
    await t.test('the pay button in a bottom bar stays reachable; the closed-up card has a close button and is remembered', async () => {
      const p = await browser.open(page(tricks + bar), { width: 390, height: 780, mobile: true });
      const veto = await p.inject();
      await p.looked(veto);
      await sleep(600);
      // a narrow screen starts with the closed-up bar
      const drawn = async () => { const x = await p.own('data-act=close'); return !!(x && x.drawn); };
      assert.equal(await reachable(p, 'buy'), 15, 'closed up');
      assert.equal(await drawn(), true, 'the closed-up card has a close button');
      await p.clickOwn('data-act=toggle');
      await sleep(600);
      assert.equal(await reachable(p, 'buy'), 15, 'open');
      assert.equal(await drawn(), false, 'the open card keeps its one button, Hide');
      assert.equal(await veto('Object.keys(__vetoStore.hidden || {}).length'), 0);
      await p.clickOwn('data-act=toggle');
      await sleep(600);
      assert.equal(await reachable(p, 'buy'), 15, 'closed up again');
      assert.equal(await drawn(), true);
      remembered = await veto('__vetoStore');
      assert.deepEqual(Object.keys(remembered.hidden), ['127.0.0.1']);
      assert.equal(typeof remembered.hidden['127.0.0.1'], 'number');
      await p.clickOwn('data-act=close');
      await sleep(400);
      const left = await p.own('data-act=close');
      assert.ok(!left || !left.drawn, 'the card is gone');
      assert.equal(await p.eval('Object.keys(sessionStorage).filter(k => !k.startsWith("veto.touched")).length + localStorage.length'), 0, 'nothing is kept in the page\'s own storage');
      await p.close();
    });

    await t.test('the next page of that site starts closed up; a scam sign still opens', async () => {
      // a wide screen, where the card otherwise opens in full
      // an armed pause (the default with these tricks beside a buy button) still opens in full
      const quiet = Object.assign({}, remembered, { settings: { v: 1, pauseScreen: false } });
      for (const [store, closedUp] of [[quiet, true], [{ settings: quiet.settings }, false], [remembered, false]]) {
        const p = await browser.open(page(tricks + bar));
        const veto = await p.inject(null, store);
        await p.looked(veto);
        await sleep(600);
        const x = await p.own('data-act=close');
        assert.equal(!!(x && x.drawn), closedUp, closedUp ? 'closed up from the start' : 'open: ' + JSON.stringify(Object.keys(store)));
        await p.close();
      }
      const p = await browser.open(page(tricks + '<p>Pay the release fee with gift cards today or a warrant will be issued for your arrest.</p>'));
      const veto = await p.inject(null, quiet);
      await p.looked(veto);
      await sleep(600);
      assert.equal(await state(veto, 'C.state.report.findings.some(function (f) { return f.stake === "safety"; })'), true, 'the page has a safety finding');
      const x = await p.own('data-act=close');
      assert.ok(!x || !x.drawn, 'it opens in full');
      await p.close();
    });

    await t.test('the "nothing pushy" note keeps off the pay button and follows the corner setting', async () => {
      const p = await browser.open(page('<h1>Checkout</h1><p>Total €24.00</p><form><label>Card number <input autocomplete="cc-number"></label></form>' + bar), { width: 1000, height: 700 });
      const veto = await p.inject(null, { settings: { v: 1, dock: 'bl', quiet: true } });
      await p.looked(veto);
      await sleep(600);
      const box = await p.own('class=box');
      assert.ok(box && box.drawn, 'the note is shown');
      assert.ok(box.right < 500, 'in the left corner: ' + JSON.stringify(box));
      assert.ok(box.bottom <= 640, 'above the bar: ' + JSON.stringify(box));
      assert.equal(await reachable(p, 'buy'), 15);
      await p.cdp('Emulation.setEmulatedMedia', { media: 'print' });
      const printed = await p.own('class=box');
      assert.ok(!printed || !printed.drawn, 'not printed');
      await p.close();
    });

    await t.test('nothing of the card or the marks is printed', async () => {
      const p = await browser.open(page(tricks + bar));
      const veto = await p.inject();
      await p.looked(veto);
      await sleep(600);
      assert.ok((await p.own('data-act=toggle')).drawn);
      await p.cdp('Emulation.setEmulatedMedia', { media: 'print' });
      const card = await p.own('data-act=toggle');
      assert.ok(!card || !card.drawn);
      await p.close();
    });

    await t.test('a French label has a non-breaking space before its colon', async () => {
      const p = await browser.open(page('<h1>Paiement</h1><p>Total 24,00 €</p><form><label>Numéro de carte <input autocomplete="cc-number"></label></form>').replace('lang="en"', 'lang="fr"'));
      const veto = await p.inject(null, { settings: { v: 1, lang: 'fr', quiet: true } });
      await p.looked(veto);
      await sleep(600);
      assert.equal(await veto('Veto.ext.colon("fr")'), '\u00a0: ');
      assert.equal(await veto('Veto.ext.colon("nl")'), ': ');
      const { root } = await p.cdp('DOM.getDocument', { depth: -1, pierce: true });
      assert.match(JSON.stringify(root), /Veto\u00a0: /);
      await p.close();
    });

    await t.test('frames: an advert gets nothing; a frame that asks for a card or a choice and a payment does, and is counted', async () => {
      const frames = {
        '/advert': page(tricks + '<a href="#x">Buy now</a><button type="button">Buy now</button>'),
        '/card': page(tricks + '<label>Card number <input autocomplete="cc-number"></label><button type="button">Pay €24.00</button>'),
        '/choose': page(tricks + '<label><input type="radio" name="b" checked> 3 months €24.00</label><button type="button">Buy now</button>')
      };
      const p = await browser.open(page('<h1>News</h1><p>The council met on Tuesday about the new bridge.</p>' +
        Object.keys(frames).map((f) => '<iframe src="' + f + '" width="600" height="400"></iframe>').join('')), { width: 1280, height: 1400, frames });
      const ids = await p.frameIds();
      const worlds = [];
      for (const id of ids) worlds.push(await p.inject(id));
      const [top, advert, card, choose] = worlds;
      for (const w of worlds) await p.looked(w);
      await sleep(600);
      assert.ok(await state(advert, 'C.state.report.findings.length > 0'), 'the advert frame has findings of its own');
      assert.equal(await state(advert, '!!(C.state.mount || C.state.pill)'), false, 'and shows none of them');
      assert.equal(await state(card, '!!C.state.mount'), true);
      assert.equal(await state(choose, '!!C.state.mount'), true);
      for (const w of [advert, card, choose]) await w('__vetoSend({ type: "veto:get" }); 1');
      const reply = await top('__vetoSend({ type: "veto:get" })');
      assert.equal(reply.frames, 2);
      await p.close();
    });
  } finally { await browser.close(); }
});
