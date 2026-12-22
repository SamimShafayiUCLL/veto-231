// Time limits for pages that are large or busy: nothing else in the tests notices when Veto becomes slow on them. Each case is
// compared with a control on the same machine, plus a generous fixed limit, so a slow laptop passes and a real regression does not.
// Real headless Chrome or Edge (no browser: skipped; set VETO_CHROME). Every page is invented.
// Run: node --test test/ext-speed.test.mjs
// To see the limits fail on an older sensor: VETO_SPEED_SENSOR=<that veto-sensor.js> node --test test/ext-speed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SKIP, launch, sleep } from './ext-harness.mjs';

const page = (title, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + title + '</title></head><body>' + body + '</body></html>';
const clock = (i, sep) => String(6 + ((i / 6) | 0) % 18).padStart(2, '0') + sep + String((i * 7) % 60).padStart(2, '0');
const timetable = (sep) => page('timetable', '<h1>Departures</h1><table>' + Array.from({ length: 1000 }, (_, i) =>
  `<tr><td>${clock(i, sep)}</td><td>Line ${i % 40}</td><td>Platform ${i % 12}</td><td>On time</td></tr>`).join('') + '</table>');
const chat = (sep) => page('chat', '<h1>Team chat</h1><div>' + Array.from({ length: 1000 }, (_, i) =>
  `<div><b>Person ${i % 9}</b> <time>${clock(i, sep)}</time><p>Message ${i}: shall we look at the plan again tomorrow, the notes are in the shared folder.</p></div>`).join('') + '</div>');
const mail = page('mail', '<div id="ed" contenteditable="true" style="border:1px solid #888;min-height:80px"><p>Hi</p></div>' + Array.from({ length: 600 }, (_, i) =>
  `<div><input type="checkbox"><span>Sender ${i}</span> <a href="#m${i}">Subject line number ${i}</a> <span>A short note about the planning for next week ${i}</span> <button>Archive</button></div>`).join(''));

// one full look at the page, the slower of the first and a second one
async function lookTime(browser, html) {
  const p = await browser.open(html);
  const veto = await p.inject();
  await p.looked(veto);
  const ms = await veto('(function () { var C = __vetoTest.content, first = C.state.ms, t = performance.now(); C.run("popup"); return Math.max(first, performance.now() - t); })()');
  await p.close();
  return ms;
}
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

test('speed: large and busy pages', { skip: SKIP, timeout: 240000 }, async (t) => {
  const browser = await launch();
  try {
    // A list of times is not a list of countdowns: the same page with a dot in the times is the control.
    for (const [name, make] of [['a timetable of 1,000 rows', timetable], ['a chat of 1,000 messages', chat]]) {
      await t.test(name + ' with clock times costs what it costs without them', async () => {
        const control = await lookTime(browser, make('.'));
        const times = await lookTime(browser, make(':'));
        t.diagnostic(`${name}: ${Math.round(times)} ms with times, ${Math.round(control)} ms without`);
        assert.ok(times < 2.5 * control + 800, `${Math.round(times)} ms against ${Math.round(control)} ms for the control`);
        assert.ok(times < 15000, `${Math.round(times)} ms`);
      });
    }

    await t.test('typing 40 characters with spaces in an editor on a large page starts no immediate look', async () => {
      const p = await browser.open(mail);
      assert.ok(await p.eval('document.getElementsByTagName("*").length') > 3600);
      const veto = await p.inject();
      await p.looked(veto);
      await sleep(2500);   // past the gap between two looks
      await p.eval('var e = document.getElementById("ed"); e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); 1');
      const before = await veto('__vetoTest.content.state.runs');
      const cost = { letter: [], space: [] };
      const start = performance.now();
      for (const ch of 'we meet on a day in may to go on the up ') {
        const at = performance.now();
        await p.key(ch);
        cost[ch === ' ' ? 'space' : 'letter'].push(performance.now() - at);
      }
      const seconds = (performance.now() - start) / 1000;
      const runs = (await veto('__vetoTest.content.state.runs')) - before;
      t.diagnostic(`space ${Math.round(median(cost.space))} ms, letter ${Math.round(median(cost.letter))} ms, ${runs} looks in ${seconds.toFixed(1)} s`);
      assert.equal(await p.eval('document.getElementById("ed").textContent.length > 40'), true, 'the text was typed');
      // the page changes with every key, so the ordinary rate-limited look may run (at most one per 2 s); a look per space may not
      assert.ok(runs <= Math.ceil(seconds / 2), `${runs} looks while typing for ${seconds.toFixed(1)} s`);
      assert.ok(median(cost.space) < 3 * median(cost.letter) + 60, `a space took ${Math.round(median(cost.space))} ms`);
      await p.close();
    });

    await t.test('30 small frames: Veto stands down in each, and quickly', async () => {
      const frames = Array.from({ length: 30 }, () => '<iframe src="/small" width="200" height="100"></iframe>').join('');
      const p = await browser.open(page('news', '<h1>News</h1><p>The council met on Tuesday about the new bridge.</p>' + frames),
        { frames: { '/small': page('widget', '<p>Offer ends in 09:59! Only 2 left.</p><button>Buy now</button>') } });
      const ids = (await p.frameIds()).slice(1);
      assert.equal(ids.length, 30);
      const start = performance.now();
      const worlds = [];
      for (const id of ids) worlds.push(await p.inject(id));
      const ms = performance.now() - start;
      t.diagnostic(`30 small frames: ${Math.round(ms)} ms`);
      assert.ok(ms < 20000, `${Math.round(ms)} ms`);
      await sleep(500);
      for (const veto of [worlds[0], worlds[29]]) {
        assert.deepEqual(await veto('({ skip: Veto.skip, ui: !!(Veto.ext), sensor: !!Veto.sensor, look: !!__vetoTest.content })'), { skip: true, ui: false, sensor: false, look: false });
      }
      await p.close();
    });
  } finally { await browser.close(); }
});
