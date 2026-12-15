// The sensor draws Veto's marks, notes, card and pause screen on top of someone else's web page. Everything on that page
// (button labels, prices, quotes, fine print, hostnames) is hostile input. This test renders the real sensor over scenes
// whose text and attributes are full of markup and script payloads, and checks the shadow root Veto draws into:
//   - no img, script, iframe, object, embed, form, input, style, link or stray svg is created,
//   - no on* attribute, no attribute outside a short list, no href that is not http(s), tel: or mailto:,
//   - the payload text itself is shown literally (so the card is not hiding it by dropping it).
// A DOM is needed, and Node has none, so the page runs in headless Chrome or Edge (--dump-dom). No Chrome or Edge on the
// machine: the browser part is skipped (the static check below still runs). Set VETO_CHROME to a browser to use.
// Run: node --test test/sensor-hostile.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SENSOR = process.env.VETO_SENSOR_UNDER_TEST ? path.resolve(process.env.VETO_SENSOR_UNDER_TEST) : path.join(ROOT, 'core/veto-sensor.js');
const PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  '"><svg onload=alert(1)>',
  "' onmouseover='x",
  'javascript:alert(1)',
  '</textarea><script>x</script>'
];

// ---------------------------------------------------------------- static: no HTML-string sink in the sensor
test('veto-sensor.js has no way to turn a string into HTML', () => {
  const src = fs.readFileSync(path.join(ROOT, 'core/veto-sensor.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
  for (const sink of [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bDOMParser\b/, /\bcreateContextualFragment\b/, /\bdocument\.write\b/, /\bsetHTML\b/]) {
    assert.ok(!sink.test(src), 'sensor must not use ' + sink);
  }
  const vend = path.join(ROOT, 'extension/vendor/veto-sensor.js');
  if (fs.existsSync(vend)) assert.equal(fs.readFileSync(vend, 'utf8'), fs.readFileSync(path.join(ROOT, 'core/veto-sensor.js'), 'utf8'), 'the extension copy is byte-identical to core/');
});

// ---------------------------------------------------------------- in a browser
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());

// The page script: for each scene and payload, put the payload into the page (text nodes, or attributes of the controls),
// read the page, analyse it, mount the sensor, open the card and the pause sheet (by pressing the pay button), use
// "Ask someone" without a clipboard, then audit everything inside Veto's shadow root.
function pageScript() {
  return `(function () {
  var PAYLOADS = ${JSON.stringify(PAYLOADS)};
  var SCENES = [['shardfall', 'en'], ['nightreel', 'fr'], ['wayline', 'nl']];
  var HTML_OK = /^(?:class|id|part|hidden|tabindex|role|type|rows|readonly|href|target|rel|title|style|inert|open|data-[a-z-]+|aria-[a-z]+)$/;
  var BAD_TAGS = /^(?:img|script|iframe|object|embed|form|input|link|meta|base|video|audio|source|math|frame|frameset|style)$/i;
  var out = { cases: [], errors: [], alerts: 0 };
  function audit(sr) {
    var bad = [], n = 0, ink = sr.querySelector('.ink');
    sr.querySelectorAll('*').forEach(function (el) {
      n++;
      var tag = el.tagName.toLowerCase();
      // The one form control Veto draws itself: the game-money calculator, a number box whose value is a number from the engine.
      var calc = tag === 'input' && el.id === 'vt-calc' && el.type === 'number' && /^\\d*$/.test(el.getAttribute('value') || '');
      if (BAD_TAGS.test(tag) && !calc) bad.push('element <' + tag + '>');
      var inSvg = el.namespaceURI === 'http://www.w3.org/2000/svg';
      if (tag === 'svg' && el !== ink && !ink.contains(el) && !el.closest('.ink')) bad.push('svg outside the ink layer');
      for (var i = 0; i < el.attributes.length; i++) {
        var a = el.attributes[i], name = a.name.toLowerCase();
        if (/^on/.test(name)) bad.push('attribute ' + name + ' on <' + tag + '>');
        else if (calc && /^(?:inputmode|min|step|value)$/.test(name)) continue;
        else if (tag === 'label' && name === 'for' && a.value === 'vt-calc') continue;
        else if (!inSvg && !HTML_OK.test(name)) bad.push('unexpected attribute ' + name + ' on <' + tag + '>');
        if ((name === 'href' || name === 'src' || name === 'action' || name === 'formaction' || name === 'xlink:href') && !/^(?:https?:\\/\\/|tel:|mailto:)/i.test(a.value)) bad.push(name + '=' + a.value);
        if (name === 'href' && /^\\s*(?:javascript|data|vbscript):/i.test(a.value)) bad.push('script url ' + a.value);
      }
    });
    return { bad: bad, nodes: n };
  }
  function inject(rootEl, payload, mode) {
    var w = document.createTreeWalker(rootEl, 4, null), nodes = [], t;
    while ((t = w.nextNode())) {
      var p = t.parentElement;
      if (p && !/^(SCRIPT|STYLE|TEXTAREA|TITLE)$/.test(p.tagName) && !p.closest('svg') && t.nodeValue.trim().length > 1) nodes.push(t);
    }
    if (mode === 'text') nodes.forEach(function (tn) { tn.nodeValue = tn.nodeValue.replace(/\\s+$/, '') + ' ' + payload; });
    else rootEl.querySelectorAll('button,a,input,label,[role=button],select,summary').forEach(function (el) {
      el.setAttribute('aria-label', (el.textContent || el.value || '').trim().slice(0, 20) + ' ' + payload);
      el.setAttribute('title', payload);
      el.setAttribute('data-veto-name', payload);
    });
    return nodes.length;
  }
  function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function one(sceneId, lang, payload, mode) {
    var sc = Veto.scenes.filter(function (s) { return s.id === sceneId; })[0];
    var site = document.createElement('main');
    var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
    site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: lang })));
    document.body.appendChild(site);
    if (typeof sc.bind === 'function') { try { sc.bind(site, { lang: lang }); } catch (e) { /* scene wiring only */ } }
    var injected = inject(site, payload, mode);
    var snap = Veto.sensor.snapshot(site, { url: 'https://hostile.example/checkout', title: 'Checkout ' + payload });
    var report = Veto.analyze(snap, { useTiny: true, context: { minor: true, country: 'BE', lang: lang } });
    var m = Veto.sensor.mount(site, report, { lang: lang, mode: 'both', minor: true, dismiss: true, pocketMoney: 10, calm: true, pauseOn: 'commit', url: 'https://hostile.example/checkout', trustSynthetic: true /* this test drives the card with script clicks */, onAction: function () {} });
    await pump(300);
    var host = site.querySelector('[data-veto-overlay]'), sr = host.shadowRoot;
    var c = { scene: sceneId, mode: mode, payload: payload, injected: injected, findings: report.findings.length, gaps: (report.truthGaps || []).length };
    var a1 = audit(sr); c.cardNodes = a1.nodes; c.bad = a1.bad.slice();
    c.card = !!sr.querySelector('.card .trick');
    // the pay button: pressing it opens the pause sheet, which names the held button
    var pay = Array.prototype.filter.call(site.querySelectorAll('button,input[type=submit],a'), function (b) { return /buy|pay|subscribe|abonner|reserv|bestel|boek/i.test((b.textContent || b.value || '')); })[0];
    if (pay) pay.click();
    await pump(300);
    if (!m.pauseState().open) m.pauseNow();
    await pump(300);
    c.pause = m.pauseState().open;
    var askBtn = sr.querySelector('.pz [data-act=askp]') || sr.querySelector('[data-act=askp]');
    if (askBtn) { try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch (e) { /* ignore */ } askBtn.click(); await pump(300); }
    c.ask = !!sr.querySelector('[data-askbox]');
    var a2 = audit(sr); c.pauseNodes = a2.nodes; c.bad = c.bad.concat(a2.bad);
    var text = sr.textContent + ' ' + Array.prototype.map.call(sr.querySelectorAll('textarea'), function (t) { return t.value; }).join(' ');
    c.literal = text.indexOf(payload) >= 0;
    c.labels = Array.prototype.map.call(sr.querySelectorAll('[aria-label],[title]'), function (e) { return (e.getAttribute('aria-label') || '') + (e.getAttribute('title') || ''); }).join(' ').indexOf(payload) >= 0;
    m.destroy(); site.remove();
    return c;
  }
  (async function () {
    try {
      for (var s = 0; s < SCENES.length; s++) for (var p = 0; p < PAYLOADS.length; p++) for (var k = 0; k < 2; k++) {
        out.cases.push(await one(SCENES[s][0], SCENES[s][1], PAYLOADS[p], k ? 'attr' : 'text'));
      }
    } catch (e) { out.errors.push(String(e && e.stack || e)); }
    out.alerts = window.__alerts;
    var pre = document.createElement('pre'); pre.id = 'veto-result';
    pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out))));
    document.body.appendChild(pre);
  })();
})();`;
}

function runInBrowser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hostile-'));
  try {
    const u = (p) => pathToFileURL(p).href;
    const scripts = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js'].map((f) => u(path.join(ROOT, f)))
      .concat(u(SENSOR)).concat(['shardfall', 'nightreel', 'wayline'].map((n) => u(path.join(ROOT, 'scenes', n + '.js'))));
    fs.writeFileSync(path.join(dir, 'page.js'), pageScript());
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>hostile</title>' +
      // a payload that runs would call alert: count it instead of blocking the browser on a dialog
      '<script>window.__alerts = 0; window.alert = function () { window.__alerts++; };</script></head><body>' +
      scripts.map((s) => '<script src="' + s + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=120000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('hostile page text never becomes markup in Veto\'s shadow root', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, async (t) => {
  const res = runInBrowser();
  assert.deepEqual(res.errors, [], 'the page script threw');
  assert.equal(res.alerts, 0, 'a payload ran: alert() was called');
  assert.equal(res.cases.length, 3 * PAYLOADS.length * 2, 'every scene, payload and mode ran');
  t.diagnostic(res.cases.length + ' renders; findings ' + Math.min(...res.cases.map((c) => c.findings)) + '..' + Math.max(...res.cases.map((c) => c.findings)) + ', up to ' + Math.max(...res.cases.map((c) => c.pauseNodes)) + ' nodes audited each; payload shown literally in ' + res.cases.filter((c) => c.literal).length + ' of ' + res.cases.length);
  await t.test('Veto really rendered something to audit (not a vacuous pass)', () => {
    for (const c of res.cases) {
      assert.ok(c.findings > 0, `${c.scene}/${c.mode}: no findings, nothing to render`);
      assert.ok(c.card, `${c.scene}/${c.mode}: no card list`);
      assert.ok(c.pause, `${c.scene}/${c.mode}: the pause sheet did not open`);
      assert.ok(c.ask, `${c.scene}/${c.mode}: Ask someone did not open its text box`);
      assert.ok(c.cardNodes > 30 && c.pauseNodes > c.cardNodes, `${c.scene}/${c.mode}: too few nodes (${c.cardNodes}, ${c.pauseNodes})`);
    }
  });
  await t.test('no forbidden element, no event attribute, no stray attribute, no script URL', () => {
    const bad = res.cases.filter((c) => c.bad.length).map((c) => `${c.scene}/${c.mode}/${c.payload}: ${[...new Set(c.bad)].join('; ')}`);
    assert.deepEqual(bad, []);
  });
  await t.test('the text of the page shows literally in Veto\'s UI (text mode)', () => {
    for (const p of PAYLOADS) {
      const shown = res.cases.filter((c) => c.mode === 'text' && c.payload === p && c.literal).length;
      assert.ok(shown >= 1, `payload ${p} appears literally in no scene`);
    }
  });
});
