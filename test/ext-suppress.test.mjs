// Suppression in the extension: when findings are taken out (a scam sign the person checked, a site marked "not a trick", the quiet mode),
// the counts, the pressure, the reasons and the decision are worked out again from what is left. And what the person checked is scoped
// to that one sign, on that page state. Real headless Chrome or Edge (none: skipped; set VETO_CHROME).
// Run: node --test test/ext-suppress.test.mjs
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
const SCENES = fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => /\.js$/.test(f)).map((f) => 'scenes/' + f);
const EXT_LIBS = ['extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'extension/lib/commit.js'];
const CONTENT_JS = path.join(ROOT, 'extension/content.js');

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
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

function runPage(scripts, body, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-supp-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>suppress</title><script>window.__vetoTest = {};</script></head><body>' +
      scripts.map((s) => '<script src="' + u(path.isAbsolute(s) ? s : path.join(ROOT, s)) + '"></script>').join('') +
      (opts.pre || '') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const FINISH = `function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }`;

const SCRIPT = `(function () {
${FINISH}
function pick(r) {
  return { counts: r.counts, pressure: { score: r.pressure.score, points: r.pressure.points, level: r.pressure.level, stacked: r.pressure.stacked, stakes: r.pressure.stakes },
    action: r.decision.action, secs: r.decision.pauseSeconds, reasons: (r.decision.reasons || []).map(function (x) { return x.en; }), stacked: !!r.stacked,
    helpIds: (r.decision.help || []).map(function (h) { return h.id; }) };
}
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [], same: [], inv: [] };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.started; i++) await pump(100);
    C.unmount();
    // 1. nothing removed: the re-derived numbers are the engine's own (so the port of its rules cannot drift unseen)
    var variants = [{ minor: false, country: 'BE' }, { minor: true, country: 'BE' }, { minor: false, country: 'FR' }];
    for (var sc = 0; sc < Veto.scenes.length; sc++) {
      var scene = Veto.scenes[sc];
      for (var v = 0; v < variants.length; v++) {
        var host = document.createElement('main');
        var st = document.createElement('style'); st.textContent = scene.css || ''; document.head.appendChild(st);
        host.appendChild(document.createRange().createContextualFragment(scene.html({ lang: 'en' })));
        document.body.appendChild(host);
        var snap = Veto.sensor.snapshot(host, { url: 'https://shop.example/c', title: scene.id, pageMarks: false });
        var ctx = { useTiny: true, context: { minor: variants[v].minor, country: variants[v].country, lang: 'en' } };
        var report = Veto.analyze(snap, ctx);
        S.settings.minor = variants[v].minor;
        var again = C.rederive(report, report.findings, report.truthGaps);
        out.same.push({ id: scene.id, v: v, a: pick(report), b: pick(again) });
        // 2. take each finding out in turn: the numbers follow
        var firstCodes = report.findings.map(function (f) { return f.code; });
        firstCodes.forEach(function (code) {
          var keep = report.findings.filter(function (f) { return f.code !== code; });
          var r2 = C.rederive(report, keep, report.truthGaps);
          out.inv.push({ id: scene.id, v: v, removed: code, total: r2.counts.total, n: keep.length + report.truthGaps.length, pointsBefore: report.pressure.points, points: r2.pressure.points,
            stackedBefore: !!report.stacked, stacked: !!r2.stacked, reasons: r2.decision.reasons.length, action: r2.decision.action, secs: r2.decision.pauseSeconds, help: r2.decision.help.length,
            level: r2.pressure.level, members: r2.stacked ? r2.stacked.codes : [], hasStacked: r2.decision.reasons.some(function (x) { return /^Several pressure/.test(x.en); }) });
        });
        // everything removed: nothing is left of the verdict
        var none = C.rederive(report, [], []);
        out.inv.push({ id: scene.id, v: v, removed: '*', total: none.counts.total, n: 0, points: none.pressure.points, level: none.pressure.level, action: none.decision.action, secs: none.decision.pauseSeconds, reasons: none.decision.reasons.length, help: none.decision.help.length, stacked: !!none.stacked });
        host.remove(); st.remove();
      }
    }
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('suppression re-derives counts, pressure, reasons and the decision from what is left', { skip: SKIP }, async (t) => {
  const res = runPage(['extension/test/stub.js', ...CORE, ...SCENES, ...EXT_LIBS, CONTENT_JS], SCRIPT);
  assert.deepEqual(res.errors, []);
  assert.ok(res.same.length >= 20, 'scenes x variants: ' + res.same.length);
  await t.test('with nothing removed, the numbers are the engine\'s own (every scene, adult and under 16, two countries)', () => {
    const bad = res.same.filter((x) => JSON.stringify(x.a) !== JSON.stringify(x.b));
    assert.deepEqual(bad.map((x) => x.id + '/' + x.v + ' ' + JSON.stringify(x.a) + ' != ' + JSON.stringify(x.b)).slice(0, 3), []);
  });
  const removed = res.inv.filter((x) => x.removed !== '*');
  await t.test('not vacuous: findings were removed in many scenes', () => assert.ok(removed.length >= 15, 'removals: ' + removed.length));
  await t.test('the count is the count of what is left, and the points never go up', () => {
    removed.forEach((x) => {
      assert.equal(x.total, x.n, JSON.stringify(x));
      assert.ok(x.points <= x.pointsBefore, JSON.stringify(x));
    });
  });
  await t.test('a stack that lost a member is not a stack: no stacked reason, no pause for it', () => {
    removed.filter((x) => x.stackedBefore && !x.stacked).forEach((x) => assert.equal(x.hasStacked, false, JSON.stringify(x)));
    removed.forEach((x) => { if (!x.stacked) assert.equal(x.hasStacked, false, JSON.stringify(x)); else assert.ok(x.members.length >= 2, JSON.stringify(x)); });
  });
  await t.test('everything removed: clear, allow, no wait, no reasons, no help', () => {
    res.inv.filter((x) => x.removed === '*').forEach((x) => {
      assert.deepEqual([x.total, x.points, x.level, x.action, x.secs, x.reasons, x.help, x.stacked], [0, 0, 'clear', 'allow', 0, 0, 0, false], JSON.stringify(x));
    });
  });
  await t.test('a flag always has a reason; a pause always has a wait', () => {
    removed.forEach((x) => {
      if (x.action !== 'allow') assert.ok(x.reasons >= 1, JSON.stringify(x));
      if (x.action === 'pause') assert.ok(x.secs > 0, JSON.stringify(x));
      if (x.action !== 'pause') assert.equal(x.secs, 0, JSON.stringify(x));
    });
  });
});

// "I checked, it is safe" on one scam sign: that sign, as it is worded now, on this page state, this visit.
const CHECKED = `(function () {
${FINISH}
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [] };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.report; i++) await pump(150);
    var r = S.report;
    out.before = { codes: r.findings.map(function (f) { return f.code; }), action: C.effective(r).decision.action, total: r.counts && r.counts.total };
    var target = r.findings.filter(function (f) { return f.stake === 'safety'; })[0] || r.findings[0];
    out.target = target && target.code;
    C.onAction({ type: 'checked-safe', code: target.code });
    await pump(300);
    var r2 = S.report;
    out.after = { codes: r2.findings.map(function (f) { return f.code; }), action: C.effective(r2).decision.action, total: r2.counts && r2.counts.total, n: r2.findings.length + r2.truthGaps.length };
    out.visitOk = Array.from(S.visitOk).map(function (k) { return k.split('|').slice(1).join('|'); });
    // another page state (the hash route changes): the sign is shown again
    location.hash = '#/step/2';
    C.unmount();
    S.lastRun = -1e9;
    S.settings = Object.assign({}, S.settings);
    await pump(50);
    out.keyWithHash = C.pageKey();
    C.unmount();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('"checked, it is safe" is for that one sign on that page state; the rest is judged again', { skip: SKIP }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-supp-prep-'));
  try {
    const prep = path.join(dir, 'prep.js');
    fs.writeFileSync(prep, `(function () {
      var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      var inner = document.createElement('main');
      inner.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
      document.body.appendChild(inner);
    })();`);
    const res = runPage(['extension/test/stub.js', ...CORE, ...SCENES, ...EXT_LIBS, prep, CONTENT_JS], CHECKED);
    assert.deepEqual(res.errors, []);
    await t.test('only the checked sign is gone; the other findings stay, and the count follows', () => {
      assert.ok(res.before.codes.length >= 2, JSON.stringify(res.before));
      assert.ok(!res.after.codes.includes(res.target), JSON.stringify(res));
      assert.equal(res.after.codes.length, res.before.codes.length - 1, JSON.stringify(res));
      assert.equal(res.after.total, res.after.n, JSON.stringify(res));
    });
    await t.test('the choice is kept for that evidence, not as "this page may not pause again"', () => {
      assert.equal(res.visitOk.length, 1, JSON.stringify(res.visitOk));
      assert.ok(res.visitOk[0].split('|').length >= 2 && res.visitOk[0].split('|')[0] === res.target, JSON.stringify(res.visitOk));
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ quiet mode and the note
const QUIET = `(function () {
${FINISH}
function read(html) {
  var site = document.createElement('main'); site.innerHTML = html; document.body.appendChild(site);
  var snap = Veto.sensor.snapshot(site, { url: 'https://portal.example/', title: 'Portal', pageMarks: false });
  var report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  site.remove();
  return { snap: snap, report: report };
}
function brief(r) { return { codes: r.findings.map(function (f) { return f.code; }), total: r.counts.total, gaps: r.truthGaps.length, action: r.decision.action, secs: r.decision.pauseSeconds, level: r.pressure.level, reasons: r.decision.reasons.length }; }
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [] };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.started; i++) await pump(100);
    C.unmount(); C.hidePill();
    var URGENT = '<h1>Course portal</h1><p>Hurry! Registration closes in 09:59. Only 2 places left, last chance!</p>';
    var calm = read(URGENT);
    out.calm = { raw: brief(calm.report), gated: brief(C.quietGate(calm.report, calm.snap, null)), quiet: S.quietCount };
    // the same wording on a page that asks for money (a price in a European format: no euro sign before it, a thousands dot)
    var priced = read(URGENT + '<p>Fee: 1.299,00 EUR for the full year</p>');
    out.priced = { raw: brief(priced.report), gated: brief(C.quietGate(priced.report, priced.snap, null)), quiet: S.quietCount };
    var chf = read(URGENT + '<p>Preis: CHF 1\\'299.00 pro Jahr</p>');
    out.chf = { raw: brief(chf.report), gated: brief(C.quietGate(chf.report, chf.snap, null)), quiet: S.quietCount };
    // the price far down a very long page is still a price
    var far = read(URGENT + '<p>' + new Array(9000).join('Lorem ipsum dolor sit amet. ') + '</p><p>Total: 49,90 €</p>');
    out.far = { raw: brief(far.report), gated: brief(C.quietGate(far.report, far.snap, null)), quiet: S.quietCount };
    // "show warnings anyway" lasts for those findings only
    S.forceNext = true;
    var forced = C.quietGate(calm.report, calm.snap, null);
    out.forced = brief(forced);
    var again = C.quietGate(calm.report, calm.snap, null);
    out.forcedAgain = brief(again);
    var other = read('<h1>Course portal</h1><p>Hurry! Registration closes in 09:59. Only 7 places left, last chance!</p><p>Everyone is signing up right now, 41 people looking!</p>');
    out.forcedOther = { raw: brief(other.report), gated: brief(C.quietGate(other.report, other.snap, null)) };
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('quiet mode: what is left is judged again; European prices count as something at stake; a forced display is for those findings only', { skip: SKIP }, async (t) => {
  const res = runPage(['extension/test/stub.js', ...CORE, ...SCENES, ...EXT_LIBS, CONTENT_JS], QUIET);
  assert.deepEqual(res.errors, []);
  await t.test('nothing to buy: the money tricks go, and the verdict goes with them (no stale counts, pressure or pause)', () => {
    assert.ok(res.calm.raw.total > 0, 'not vacuous: ' + JSON.stringify(res.calm));
    assert.equal(res.calm.gated.total, res.calm.gated.codes.length + res.calm.gated.gaps, JSON.stringify(res.calm));
    assert.ok(res.calm.gated.total < res.calm.raw.total, JSON.stringify(res.calm));
    assert.equal(res.calm.gated.secs, 0);
    assert.notEqual(res.calm.gated.action, 'pause');
    if (res.calm.gated.total === 0) assert.deepEqual([res.calm.gated.level, res.calm.gated.action, res.calm.gated.reasons], ['clear', 'allow', 0], JSON.stringify(res.calm));
    else assert.ok(res.calm.gated.reasons >= 1, JSON.stringify(res.calm));
  });
  for (const k of ['priced', 'chf', 'far']) {
    await t.test('a price in this format counts as something at stake: nothing is quieted (' + k + ')', () => {
      assert.ok(res[k].raw.total > 0, JSON.stringify(res[k]));
      assert.deepEqual(res[k].gated, res[k].raw, JSON.stringify(res[k]));
    });
  }
  await t.test('"show warnings anyway" holds for those findings; new findings are quieted again', () => {
    assert.deepEqual(res.forced, res.calm.raw);
    assert.deepEqual(res.forcedAgain, res.calm.raw, 'the same findings still show');
    // the second page is a different evidence set with suppressible findings (nothing on it costs money), so the forced display of the first
    // page must not carry over: every one of them is quieted again, and the decision follows
    const o = res.forcedOther;
    assert.deepEqual(o.raw.codes, ['countdown', 'fake_urgency', 'false_scarcity', 'social_pressure'], 'not vacuous: the fixture has suppressible findings ' + JSON.stringify(o));
    assert.notDeepEqual(o.raw.codes, res.calm.raw.codes, 'a different set of findings from the page that was forced');
    assert.deepEqual(o.gated.codes, [], 'no finding is left: the override has expired');
    assert.deepEqual([o.gated.total, o.gated.gaps, o.gated.level, o.gated.action, o.gated.secs, o.gated.reasons], [0, 0, 'clear', 'allow', 0, 0], JSON.stringify(o.gated));
  });
});

const PILL = `(function () {
${FINISH}
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [] };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.started; i++) await pump(100);
    C.unmount(); C.hidePill();
    // a page that claims the element name Veto used to use, and styles every div away
    try { customElements.define('veto-note', class extends HTMLElement { constructor() { super(); throw new Error('taken over'); } }); } catch (e) { /* ignore */ }
    var css = document.createElement('style'); css.textContent = 'body > div[data-veto-ignore]{display:none !important;opacity:0 !important;transform:translateX(-9999px) !important}'; document.head.appendChild(css);
    var r = { findings: [], truthGaps: [], commitment: { price: { value: { amount: 12, currency: 'EUR', period: 'month' }, quote: '12 EUR a month' }, notFound: ['minTerm', 'cancelPath'], recurring: { value: true, quote: 'a month' } }, decision: { action: 'allow', pauseSeconds: 0, reasons: [], help: [] }, counts: { tricks: 0, gaps: 0, total: 0 } };
    C.showPill(r, 'signup');
    var host = S.pill && S.pill.host;
    out.tag = host && host.tagName;
    out.shadowClosed = !!host && host.shadowRoot === null;
    out.visible = !!host && getComputedStyle(host).display === 'block' && getComputedStyle(host).opacity === '1';
    // the page removes it, and the same words come round again: it comes back
    host.remove();
    C.showPill(r, 'signup');
    out.backSame = !!(S.pill && S.pill.host.isConnected && S.pill.host.parentNode === document.body);
    // the page hides it by script; the timer puts the presentation right
    S.pill.host.style.setProperty('display', 'none', 'important');
    S.pill.host.remove();
    await pump(2600);
    out.backTimer = !!(S.pill && S.pill.host.isConnected && getComputedStyle(S.pill.host).display === 'block');
    // the example overlay is a plain element too
    out.exTag = null;
    C.hidePill();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('the quiet note: an ordinary element, hardened, and it comes back when the page takes it away', { skip: SKIP }, async (t) => {
  const res = runPage(['extension/test/stub.js', ...CORE, ...SCENES, ...EXT_LIBS, CONTENT_JS], PILL);
  assert.deepEqual(res.errors, []);
  assert.equal(res.tag, 'DIV', 'a page-registered custom element name cannot take it over: ' + JSON.stringify(res));
  assert.equal(res.shadowClosed, true);
  assert.equal(res.visible, true, 'page CSS cannot hide it: ' + JSON.stringify(res));
  assert.equal(res.backSame, true, 'unchanged words do not stop it from coming back: ' + JSON.stringify(res));
  assert.equal(res.backTimer, true, JSON.stringify(res));
});
