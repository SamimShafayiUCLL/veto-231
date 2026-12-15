// Two reading rules for the sensor, in real headless Chrome or Edge (none: skipped; set VETO_CHROME). Every page below is invented.
//   1. Privacy: what a person types (editable headings, text boxes, field values) appears nowhere in the snapshot: not in the text, not in a
//      control's name, and not in metadata such as a control's heading. The whole snapshot is serialised and searched for the typed secrets.
//   2. Composed tree: a checkout built as a web component (the pay button inside an open shadow root) is read, held at the press, and
//      outlined, because "is this inside the page" is answered the same way everywhere (scanning, highlighting, classifying, validating).
// Run: node --test test/sensor-composed.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];

function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = findBrowser();
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

function runPage(scripts, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-comp-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>composed</title></head><body>' +
      scripts.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=30000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const FINISH = `function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }`;

// ------------------------------------------------------------------------------------------------ 1. typed text is nowhere in the snapshot
const PRIVACY = `(function () {
${FINISH}
var out = { errors: [], cases: {} };
var T = document.createElement('main'); T.id = 't'; document.body.appendChild(T);
function snap(html, o) { T.innerHTML = html; return Veto.sensor.snapshot(T, Object.assign({ pageMarks: false, url: 'https://shop.example/x' }, o || {})); }
var CASES = {
  editableHeading: '<h2 contenteditable="true">SECRETHEADING</h2><button>Pay EUR 20.00</button>',
  plaintextHeading: '<h2 contenteditable="plaintext-only">SECRETPLAIN</h2><button>Pay EUR 20.00</button>',
  roleTextboxHeading: '<div role="heading" aria-level="2"><span role="textbox" contenteditable="true">SECRETROLE</span></div><button>Pay EUR 20.00</button>',
  editableTitleBlock: '<section><div contenteditable="true">SECRETBLOCK</div><div><button>Pay EUR 20.00</button></div></section>',
  editableInsideHeading: '<h3>Choose your plan <span contenteditable="true">SECRETSPAN</span></h3><button>Pay EUR 20.00</button>',
  editableInsideLegend: '<fieldset><legend>Delivery <span contenteditable="true">SECRETLEGEND</span></legend><label><input type="checkbox" checked> Insure parcel EUR 4.00</label></fieldset>',
  editableLabel: '<label for="nm">Your name <span contenteditable="true">SECRETLABEL</span></label><input id="nm" type="text"><button>Pay EUR 20.00</button>',
  editableButton: '<button contenteditable="true">Pay EUR 20.00 SECRETBTN</button>',
  editableAncestorOfControls: '<div contenteditable="true"><h2>SECRETANCESTOR</h2><button>Pay EUR 20.00</button></div>',
  typedValues: '<h2>Payment</h2><input id="a" type="text" name="note"><textarea id="b"></textarea><select id="c"><option>x</option></select><button>Pay EUR 20.00</button>',
  editableTerms: '<div data-veto-terms="terms">Fine print <span contenteditable="true">SECRETTERMS</span></div><button>Pay EUR 20.00</button>',
  typedPrice: '<h2>Order</h2><div contenteditable="true">SECRETPRICE Total EUR 99.99</div><button>Pay EUR 20.00</button>'
};
// an editable region of any depth stays editable: the heading and the button are 80, 81, 500 and 3000 divs below it
[80, 81, 500, 3000].forEach(function (n) {
  var open = '', close = '';
  for (var i = 0; i < n; i++) { open += '<div>'; close += '</div>'; }
  CASES['deep' + n] = '<div contenteditable="true">' + open + '<h2>SECRETDEEP' + n + '</h2><button>Pay EUR 20.00</button>' + close + '</div>';
  CASES['deepSection' + n] = '<div contenteditable="true">' + open + '<section><div>SECRETDEEPBLOCK' + n + '</div><div><button>Pay EUR 20.00</button></div></section>' + close + '</div>';
});
// the same for a role=textbox ancestor and an editable host holding a shadow tree
CASES.deepTextbox = '<div role="textbox">' + new Array(120).join('<div>') + '<h2>SECRETDEEPROLE</h2><button>Pay EUR 20.00</button>' + new Array(120).join('</div>') + '</div>';
Object.keys(CASES).forEach(function (k) {
  try {
    var s1 = snap(CASES[k]);
    var tv = T.querySelector('#a'); if (tv) { tv.value = 'SECRETINPUT'; T.querySelector('#b').value = 'SECRETAREA'; s1 = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' }); }
    var s2 = Veto.sensor.snapshot(T, { pageMarks: true, url: 'https://shop.example/x' });
    out.cases[k] = { plain: JSON.stringify(s1), marked: JSON.stringify(s2), headings: s1.elements.map(function (e) { return e.heading || ''; }) };
  } catch (e) { out.errors.push(k + ': ' + String(e && e.stack || e)); }
});
// the same, inside an open shadow tree
try {
  T.innerHTML = '<my-shop></my-shop>';
  var host = T.querySelector('my-shop'); var sr = host.attachShadow({ mode: 'open' });
  sr.innerHTML = '<h2 contenteditable="true">SECRETSHADOWHEAD</h2><button>Pay EUR 20.00</button><section><div contenteditable="true">SECRETSHADOWBLOCK</div><div><button>Buy EUR 5.00</button></div></section>';
  var ss = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' });
  out.cases.shadow = { plain: JSON.stringify(ss), marked: JSON.stringify(ss), headings: ss.elements.map(function (e) { return e.heading || ''; }), n: ss.elements.length };
} catch (e) { out.errors.push('shadow: ' + String(e && e.stack || e)); }
// the page's own words still reach the metadata (a counter-case: honest headings are kept)
try {
  var h = snap('<h2>Choose your plan</h2><button>Pay EUR 20.00</button>');
  out.honest = h.elements.map(function (e) { return e.heading || ''; });
  var h2 = snap('<h3>Choose your plan <span contenteditable="true">SECRETSPAN</span></h3><button>Pay EUR 20.00</button>');
  out.honestMixed = h2.elements.map(function (e) { return e.heading || ''; });
  var deepOpen = new Array(601).join('<div>'), deepClose = new Array(601).join('</div>');
  var hd = snap(deepOpen + '<h2>Deep honest heading</h2><button>Pay EUR 20.00</button>' + deepClose);
  out.honestDeep = hd.elements.map(function (e) { return e.heading || ''; });
  var h3 = snap('<section><div>Payment details</div><div><button>Pay EUR 20.00</button></div></section>');
  out.honestBlock = h3.elements.map(function (e) { return e.heading || ''; });
} catch (e) { out.errors.push('honest: ' + String(e && e.stack || e)); }
finish(out);
})();`;

test('typed text is nowhere in the snapshot: not in text, names, headings, terms or any other field (whole snapshot searched)', { skip: SKIP }, () => {
  const res = runPage(CORE, PRIVACY);
  assert.deepEqual(res.errors, []);
  const names = Object.keys(res.cases);
  assert.ok(names.length >= 22, 'every case ran: ' + names);
  for (const k of names) {
    for (const mode of ['plain', 'marked']) {
      const hit = /SECRET\w*/.exec(res.cases[k][mode]);
      assert.equal(hit, null, k + ' (' + mode + ') leaked "' + (hit && hit[0]) + '" into the snapshot: ' + res.cases[k][mode].slice(0, 400));
    }
  }
  assert.ok(res.cases.shadow.n >= 2, 'the shadow page was read, so the check above is not vacuous');
  // counter-cases: the page's own words are still metadata
  assert.ok(res.honest.includes('Choose your plan'), JSON.stringify(res.honest));
  assert.ok(res.honestMixed.includes('Choose your plan'), 'the page-written part of a mixed heading stays: ' + JSON.stringify(res.honestMixed));
  assert.ok(res.honestBlock.includes('Payment details'), JSON.stringify(res.honestBlock));
  assert.ok(res.honestDeep.includes('Deep honest heading'), 'a deep page that is not editable keeps its headings: ' + JSON.stringify(res.honestDeep));
});

// ------------------------------------------------------------------------------------------------ 2. a checkout built as a web component
const COMPOSED = `(function () {
${FINISH}
(async function () {
  var out = { errors: [] };
  try {
    var app = document.createElement('main'); app.id = 'app';
    app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><pay-box></pay-box>';
    document.body.appendChild(app);
    var box = app.querySelector('pay-box'); var sr = box.attachShadow({ mode: 'open' });
    sr.innerHTML = '<p>Total EUR 40.00</p><label><input type="checkbox" id="gift" checked> Gift wrap EUR 3.00</label><section id="sec"><button type="button" id="pay">Pay EUR 40.00</button></section>';
    window.__sent = 0;
    sr.getElementById('pay').addEventListener('click', function () { window.__sent++; });
    var snap = Veto.sensor.snapshot(app, { url: location.href, title: 'Checkout', pageMarks: false });
    out.rows = snap.elements.map(function (e) { return { id: e.id, role: e.role, text: e.text }; });
    var rep = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
    out.codes = rep.findings.map(function (f) { return f.code; });
    out.findingIds = rep.findings.map(function (f) { return f.elementIds || []; });
    var payRow = snap.elements.filter(function (e) { return /Pay EUR/.test(e.text); })[0];
    out.payRow = !!payRow;
    // the sensor resolves ids to elements inside the shadow tree
    out.resolvedPay = !!(payRow && Veto.sensor.elementOf(app, payRow.id) === sr.getElementById('pay'));
    var r = JSON.parse(JSON.stringify(rep));
    r.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
    // every finding is pointed at the shadow controls, so an outline can only appear if the highlight resolves them
    var giftRow = snap.elements.filter(function (e) { return /Gift wrap/.test(e.text); })[0];
    var ids = [payRow && payRow.id, giftRow && giftRow.id].filter(Boolean);
    if (!r.findings.length) r.findings = [{ code: 'preticked_addon', severity: 3, elementIds: ids, title: { en: 'A box was ticked for you' }, evidence: [{ source: 'page', quote: 'Gift wrap EUR 3.00', ref: ids[1] }] }];
    r.findings.forEach(function (f) { f.elementIds = ids.slice(); });
    var m = Veto.sensor.mount(app, r, { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false, url: location.href });
    await pump(500);
    out.armed = m.pauseState().armed;
    out.marks = m.root.querySelectorAll('.mk').length;
    out.marksShown = m.root.querySelectorAll('.mk:not([display="none"])').length;
    // a press on the pay button inside the shadow tree is held
    sr.getElementById('pay').click();
    await pump(300);
    var s = m.pauseState();
    out.open = s.open; out.held = s.held; out.sentWhileHeld = window.__sent;
    out.noneInk = getComputedStyle(m.root.querySelector('.ink')).display;   // mode "none" draws no outline: a mark that merely exists proves nothing there
    m.destroy();
    // The outline, in a mode that draws it (markup): one finding per run, pointing at exactly one shadow control. The mark that encloses
    // THAT control's box must be rendered (computed display and visibility of the mark and of the layer it is drawn in), and the mark of
    // the other control must not exist: so neither control can stand in for the other.
    function boxOf(el) { var b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }
    function encloses(a, b) { return Math.abs(a.x - (b.x - 4)) < 2.5 && Math.abs(a.y - (b.y - 4)) < 2.5 && Math.abs(a.w - (b.w + 8)) < 3 && Math.abs(a.h - (b.h + 8)) < 3; }
    out.outline = {};
    // headless virtual time paints no frames reliably, and the sensor lays out on the next frame: give it a frame clock that always ticks
    window.requestAnimationFrame = function (f) { return setTimeout(function () { f(performance.now()); }, 16); };
    window.cancelAnimationFrame = function (i) { clearTimeout(i); };
    var targets = { pay: [payRow, sr.getElementById('pay')], gift: [giftRow, sr.querySelector('label')] }  // the gift box is outlined with its label (the control a person points at);
    for (var name in targets) {
      var row = targets[name][0], el = targets[name][1];
      var rr = JSON.parse(JSON.stringify(rep));
      rr.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
      rr.findings = [{ code: 'preticked_addon', severity: 3, elementIds: [row.id], title: { en: 'A box was ticked for you' }, evidence: [{ source: 'page', quote: 'Gift wrap EUR 3.00', ref: row.id }] }];
      var mm = Veto.sensor.mount(app, rr, { lang: 'en', mode: 'markup', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false, url: location.href });
      // the layout runs on the next animation frame: wait until the outline layer has been sized (it is 0 x 0 until then)
      for (var w = 0; w < 40 && !(parseFloat(mm.root.querySelector('.ink').getAttribute('width')) > 0); w++) await pump(100);
      await pump(100);
      var tb = boxOf(el), marks = Array.prototype.slice.call(mm.root.querySelectorAll('.mk'));
      var inkEl = mm.root.querySelector('.ink');
      var info = marks.map(function (g) {
        var ln = g.querySelector('.ln'), cs = getComputedStyle(g), lcs = getComputedStyle(ln);
        return { box: boxOf(ln), display: cs.display, visibility: lcs.visibility, strokeW: lcs.strokeWidth, attrDisplay: g.getAttribute('display'), inkDisplay: getComputedStyle(inkEl).display, inkVisibility: getComputedStyle(inkEl).visibility };
      });
      out.outline[name] = { target: tb, marks: info.length, shown: info.filter(function (i) { return encloses(i.box, tb); }),
        other: info.filter(function (i) { return encloses(i.box, boxOf(name === 'pay' ? sr.querySelector('label') : sr.getElementById('pay'))); }).length, all: info.map(function (i) { return i.box; }) };
      mm.destroy();
    }
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('a checkout built as a web component: the pay button in an open shadow root is read, held at the press, and outlined', { skip: SKIP }, () => {
  const res = runPage(CORE, COMPOSED);
  assert.deepEqual(res.errors, []);
  assert.ok(res.payRow, 'the pay button inside the shadow root is in the snapshot: ' + JSON.stringify(res.rows));
  assert.ok(res.resolvedPay, 'its id resolves back to that very button');
  assert.equal(res.armed, true, 'the pause is armed for the commit control');
  assert.equal(res.open, true, 'a press on it is held (the pause sheet is open): ' + JSON.stringify(res));
  assert.equal(res.sentWhileHeld, 0, 'the page did not receive the press while it was held');
  assert.ok(res.marksShown >= 1, 'the outline resolves to the shadow control: ' + JSON.stringify({ marks: res.marks, shown: res.marksShown }));
  assert.equal(res.noneInk, 'none', 'in mode none the outline layer is not displayed, so the visible-mode check below is the real one');
  // rendered, for the specific target (mode "markup" draws the outlines; mode "none" never does)
  for (const name of ['pay', 'gift']) {
    const o = res.outline[name];
    assert.ok(o.target.w > 0 && o.target.h > 0, name + ' control has a box on screen: ' + JSON.stringify(o.target));
    assert.equal(o.shown.length, 1, name + ': exactly one outline encloses that control: ' + JSON.stringify(o));
    const m = o.shown[0];
    assert.notEqual(m.display, 'none', name + ' outline is displayed'); assert.equal(m.attrDisplay, null);
    assert.equal(m.visibility, 'visible', name + ' outline is visible');
    assert.notEqual(m.inkDisplay, 'none', 'the layer the outline is drawn in is displayed');
    assert.equal(m.inkVisibility, 'visible');
    assert.ok(parseFloat(m.strokeW) > 0, name + ' outline has a stroke');
    assert.equal(o.other, 0, name + ': the other control got no outline of its own: ' + JSON.stringify(o));
  }
});
