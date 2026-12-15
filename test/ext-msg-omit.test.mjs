// The extension's "Check a message" box never cuts text silently: what the checker did not read is counted (`omitted`), said on screen,
// and the verdict is never "safe" for a message left partly unread. Same rule as the website's message view (app/messages.js).
// Paths: a long paste, a long page selection (the content script reports the real length), and a re-check after a setting changed.
// Real headless Chrome or Edge (none: skipped; set VETO_CHROME). Run: node --test test/ext-msg-omit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const SCRIPTS = ['extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-msg.js', 'extension/popup.js'];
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

// An in-memory stand-in for the extension APIs; the "tab" answers the selection request with whatever the test sets in window.__sel.
const STUB = `(function () {
  var store = {};
  window.__sel = null;
  try { Object.defineProperty(navigator, 'locks', { value: undefined }); } catch (e) { /* the settings queue then runs without Web Locks (not available to a file page) */ }
  window.chrome = { runtime: { id: 'veto-test', onMessage: { addListener: function () {} } },
    storage: { local: { get: function (k) { var o = {}; if (store[k] !== undefined) o[k] = JSON.parse(JSON.stringify(store[k])); return Promise.resolve(o); },
      set: function (o) { Object.keys(o).forEach(function (k) { store[k] = JSON.parse(JSON.stringify(o[k])); }); return Promise.resolve(); },
      remove: function () { return Promise.resolve(); } }, onChanged: { addListener: function () {} } },
    tabs: { query: function () { return Promise.resolve([{ id: 1, url: 'https://shop.example/x' }]); },
      sendMessage: function (id, msg) { if (msg && msg.type === 'veto:selection') return Promise.resolve(window.__sel); return Promise.resolve(null); } } };
})();`;

const PAGE = `(async function () {
  var out = { errors: [], calls: [] };
  function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function finish(o) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(o)))); document.body.appendChild(pre); }
  try {
    for (var i = 0; i < 40 && !document.querySelector('[data-k=msg-in]'); i++) await pump(100);
    var real = Veto.checkMessage;
    Veto.checkMessage = function (text, o) { var r = real.apply(this, arguments); out.calls.push({ len: text.length, omitted: o && o.omitted, verdict: r.verdict, incomplete: !!r.incomplete }); return r; };
    var $ = function (k) { return document.querySelector('[data-k=' + k + ']'); };
    var ok = 'Hi, are we still on for dinner at seven? I booked the table near the station. ';
    function paste(text) { var ta = $('msg-in'); ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); }
    out.maxlength = $('msg-in').getAttribute('maxlength');
    // 1. a long paste of an ordinary message: nothing is cut in the box, the overflow is counted
    var long = ok.repeat(110).trim();   // about 8 600 characters
    paste(long);
    out.boxLen = $('msg-in').value.length; out.pasteLen = long.length;
    out.noteLive = (document.querySelector('.msg-omit') || {}).textContent || '';
    $('msg-go').click(); await pump(100);
    out.paste = { call: out.calls[out.calls.length - 1], cut: (document.querySelector('.msg-cut') || {}).textContent || '', word: (document.querySelector('.msg-out .word') || {}).textContent || '' };
    // 2. a short message: no notice, nothing omitted, the verdict is the engine's own
    paste(ok);
    out.noteShort = (document.querySelector('.msg-omit') || {}).textContent || '';
    $('msg-go').click(); await pump(100);
    out.short = { call: out.calls[out.calls.length - 1], cut: (document.querySelector('.msg-cut') || {}).textContent || '', hasOut: !!document.querySelector('.msg-out') };
    // 3. a long selection on the page: the content script sends the first part and the real length
    window.__sel = { v: 1, text: ok.repeat(120).slice(0, 7999) + '.', total: 12345 };
    $('msg-sel').click(); await pump(100);
    out.selBox = $('msg-in').value.length;
    out.selNote = (document.querySelector('.msg-omit') || {}).textContent || '';
    $('msg-go').click(); await pump(100);
    out.sel = { call: out.calls[out.calls.length - 1], cut: (document.querySelector('.msg-cut') || {}).textContent || '', word: (document.querySelector('.msg-out .word') || {}).textContent || '' };
    // 4. a setting changes: the verdict is made again under it, with the same omitted count
    var n = out.calls.length;
    $('lang-nl').click(); await pump(300);
    out.recheck = { more: out.calls.length - n, call: out.calls[out.calls.length - 1] };
    // 5. editing the kept part of a cut selection keeps the count: one changed character, a deletion, a typed word in the middle
    function edit(fn) { var ta = $('msg-in'); ta.value = fn(ta.value); ta.dispatchEvent(new Event('input', { bubbles: true })); }
    function last() { return out.calls[out.calls.length - 1]; }
    function select() { window.__sel = { v: 1, text: ok.repeat(120).slice(0, 7999) + '.', total: 12345 }; $('msg-sel').click(); return pump(100); }
    edit(function (v) { return 'X' + v.slice(1); });
    out.editNote = (document.querySelector('.msg-omit') || {}).textContent || '';
    $('msg-go').click(); await pump(100);
    out.editOne = { call: last(), cut: (document.querySelector('.msg-cut') || {}).textContent || '', word: (document.querySelector('.msg-out .word') || {}).textContent || '' };
    edit(function (v) { return v.slice(0, 2000); });   // most of it deleted: still a cut message
    $('msg-go').click(); await pump(100);
    out.editDelete = last();
    edit(function (v) { return v + ' and one more thing'; });
    edit(function (v) { return v.slice(0, 500) + 'please ' + v.slice(500); });
    $('msg-go').click(); await pump(100);
    out.editInsert = last();
    // 6. what clears it: a new paste over everything, a new selection (own count), the box emptied, the Clear button
    await select();
    var other = 'Your parcel is held at the depot, please pick it up on Tuesday with your ID.';
    paste(other); $('msg-go').click(); await pump(100);
    out.afterPaste = last();
    await select();
    edit(function () { return ''; });
    out.emptyNote = (document.querySelector('.msg-omit') || {}).textContent || '';
    paste(ok); $('msg-go').click(); await pump(100);
    out.afterEmpty = last();
    await select();
    $('msg-clear').click(); await pump(100);
    out.clearBox = $('msg-in').value; out.clearNote = (document.querySelector('.msg-omit') || {}).textContent || '';
    paste(ok); $('msg-go').click(); await pump(100);
    out.afterClear = last();
    await select(); $('msg-go').click(); await pump(100);
    out.reselect = last();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();`;

function runPopup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-msgo-'));
  try {
    fs.writeFileSync(path.join(dir, 'stub.js'), STUB);
    fs.writeFileSync(path.join(dir, 'page.js'), PAGE);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>popup</title></head><body class="popup"><div id="app"></div><div id="live"></div>' +
      '<script src="stub.js"></script>' + SCRIPTS.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=600,900', '--virtual-time-budget=30000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('extension message check: a long paste, a long selection and a re-check never cut text silently', { skip: SKIP }, async (t) => {
  const res = runPopup();
  assert.deepEqual(res.errors, []);
  await t.test('a long paste: the box keeps all of it, the overflow is passed as omitted and said on screen, the verdict is not "safe"', () => {
    assert.equal(res.maxlength, null, 'the box has no maxlength that would cut a paste before the checker sees it');
    assert.equal(res.boxLen, res.pasteLen, 'the whole paste stays in the box');
    assert.ok(res.paste.call.len <= 8000, 'at most the engine limit goes in: ' + res.paste.call.len);
    assert.equal(res.paste.call.omitted, res.pasteLen - res.paste.call.len, 'the rest is counted: ' + JSON.stringify(res.paste.call));
    assert.ok(res.paste.call.omitted > 0 && res.paste.call.incomplete && res.paste.call.verdict !== 'safe', JSON.stringify(res.paste.call));
    assert.match(res.paste.cut, new RegExp(String(res.paste.call.omitted)), 'the incomplete-reading notice is on the result: ' + res.paste.cut);
    assert.match(res.noteLive, /left out/, 'and under the box as soon as it is pasted: ' + res.noteLive);
  });
  await t.test('a short message: no notice, nothing omitted', () => {
    assert.equal(res.noteShort, '');
    assert.equal(res.short.call.omitted, 0);
    assert.equal(res.short.cut, '');
    assert.ok(res.short.hasOut);
  });
  await t.test('a long selection: the real length from the page is carried to the checker, the notice names the cut part', () => {
    assert.equal(res.selBox, 8000);
    assert.equal(res.sel.call.len, 8000);
    assert.equal(res.sel.call.omitted, 12345 - 8000, JSON.stringify(res.sel.call));
    assert.ok(res.sel.call.incomplete && res.sel.call.verdict !== 'safe', JSON.stringify(res.sel.call));
    assert.match(res.selNote, /4345/); assert.match(res.sel.cut, /4345/);
  });
  await t.test('a re-check after a setting changed keeps the omitted count', () => {
    assert.equal(res.recheck.more, 1, 'checked again once');
    assert.equal(res.recheck.call.omitted, 12345 - 8000, JSON.stringify(res.recheck.call));
    assert.ok(res.recheck.call.incomplete);
  });
  await t.test('editing the kept part of a cut selection keeps the omitted count: never safe', () => {
    const rest = 12345 - 8000;
    for (const [name, c] of [['one changed character', res.editOne.call], ['most of it deleted', res.editDelete], ['text typed into the middle', res.editInsert]]) {
      assert.ok(c.omitted >= rest, name + ' still reports the characters that were never read: ' + JSON.stringify(c));
      assert.ok(c.incomplete && c.verdict !== 'safe', name + ': ' + JSON.stringify(c));
    }
    assert.equal(res.editOne.call.omitted, rest);
    assert.match(res.editNote, /4345/, 'the notice under the box stays: ' + res.editNote);
    assert.match(res.editOne.cut, /4345/); assert.notEqual(res.editOne.word, 'No scam signs found');
  });
  await t.test('the count is cleared only by a replacing paste, an emptied box, Clear; a new selection brings its own', () => {
    assert.equal(res.afterPaste.omitted, 0); assert.equal(res.afterPaste.incomplete, false);
    assert.equal(res.emptyNote, ''); assert.equal(res.afterEmpty.omitted, 0);
    assert.equal(res.clearBox, ''); assert.equal(res.clearNote, '');
    assert.equal(res.afterClear.omitted, 0); assert.equal(res.afterClear.incomplete, false);
    assert.equal(res.reselect.omitted, 12345 - 8000);
  });
});
