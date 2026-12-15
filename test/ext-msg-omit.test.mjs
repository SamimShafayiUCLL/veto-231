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
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());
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
    // what a browser does for an edit over a range: beforeinput (the old text and selection still in place), then the change, then input
    function over(ta, from, to, text, type) {
      ta.focus(); ta.setSelectionRange(from, to);
      ta.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: type || 'insertFromPaste', data: text }));
      ta.setRangeText(text, from, to, 'end');
      ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: type || 'insertFromPaste', data: text }));
    }
    function paste(text) { var ta = $('msg-in'); over(ta, 0, ta.value.length, text, 'insertFromPaste'); }   // select all, paste over it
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
    // 7. a replaced MIDDLE part is an edit, however much of the text it is: the first and last 1 500 characters stay, 5 000 in between become 4 680
    //    benign ones. The cut part was never read, so the count stays and the verdict is not "safe".
    await select();
    var benign = ok.repeat(60).slice(0, 4680);
    over($('msg-in'), 1500, 6500, benign, 'insertFromPaste');
    out.midBox = $('msg-in').value.length; out.midNote = (document.querySelector('.msg-omit') || {}).textContent || '';
    $('msg-go').click(); await pump(100);
    out.midReplace = last();
    //    the same through typing over a large selected range, and a drop into the middle
    await select();
    over($('msg-in'), 100, 7900, 'ok', 'insertText'); $('msg-go').click(); await pump(100);
    out.bigRange = last();
    // 8. real editing commands: select everything and type over it (cleared), then undo (the count comes back with the text), then redo
    await select();
    var ta2 = $('msg-in'); ta2.focus(); ta2.select();
    ta2.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }));   // execCommand sends none; typing does
    out.cmdInsert = document.execCommand('insertText', false, other);
    await pump(50);
    out.realReplace = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.cmdUndo = document.execCommand('undo');
    await pump(50);
    out.realUndo = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.cmdRedo = document.execCommand('redo');
    await pump(50);
    out.realRedo = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    document.execCommand('undo'); await pump(50);   // and back again, then check the text (the check re-draws the box and its undo history)
    $('msg-go').click(); await pump(100);
    out.afterUndo = last();
    // 9. the same text reached twice with a different count: cut selection, delete its last 100 characters, select all and paste the original
    //    prefix back (count cleared), undo twice. The text after the second undo is the SAME text as the pasted one, but it is the cut selection again.
    await select();
    var ta3 = $('msg-in'), prefix = ta3.value;
    ta3.focus(); ta3.setSelectionRange(prefix.length - 100, prefix.length);
    out.seqDelete = document.execCommand('delete'); await pump(50);
    out.seqDeleted = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    ta3 = $('msg-in'); ta3.focus(); ta3.select();
    ta3.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }));
    out.seqPaste = document.execCommand('insertText', false, prefix); await pump(50);
    out.seqPasted = { box: $('msg-in').value.length, same: $('msg-in').value === prefix, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.seqUndo1 = document.execCommand('undo'); await pump(50);
    out.seqUndone1 = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.seqUndo2 = document.execCommand('undo'); await pump(50);
    out.seqUndone2 = { box: $('msg-in').value.length, same: $('msg-in').value === prefix, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.seqRedo1 = document.execCommand('redo'); await pump(50);
    out.seqRedone1 = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    out.seqRedo2 = document.execCommand('redo'); await pump(50);
    out.seqRedone2 = { box: $('msg-in').value.length, note: (document.querySelector('.msg-omit') || {}).textContent || '' };
    document.execCommand('undo'); await pump(50); document.execCommand('undo'); await pump(50);   // back to the cut selection, then check it (the check re-draws the box)
    $('msg-go').click(); await pump(100);
    out.seqCall = last();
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
  await t.test('a large replaced middle part is an edit: the count stays and the verdict is not "safe"', () => {
    assert.equal(res.midBox, 1500 + 4680 + 1500);
    assert.match(res.midNote, /4345/, 'the notice stays: ' + res.midNote);
    for (const c of [res.midReplace, res.bigRange]) assert.ok(c.omitted === 12345 - 8000 && c.incomplete && c.verdict !== 'safe', JSON.stringify(c));
  });
  await t.test('undo brings the count back with the old text; redo clears it again', { skip: false }, () => {
    assert.equal(res.cmdInsert, true, 'the browser accepted the insertText command');
    assert.equal(res.realReplace.note, '', 'select-all and type over: the count goes: ' + res.realReplace.note);
    assert.equal(res.cmdUndo, true);
    assert.equal(res.realUndo.box, 8000);
    assert.match(res.realUndo.note, /4345/, 'undo restores the notice: ' + res.realUndo.note);
    assert.equal(res.afterUndo.omitted, 12345 - 8000); assert.ok(res.afterUndo.incomplete && res.afterUndo.verdict !== 'safe', JSON.stringify(res.afterUndo));
    assert.equal(res.cmdRedo, true);
    assert.equal(res.realRedo.note, '', 'redo of the replacement clears it again: ' + res.realRedo.note);
  });
  await t.test('the same text reached twice with different counts (delete, select all, paste the prefix, undo twice): the count follows the history state', () => {
    assert.equal(res.seqDelete, true); assert.equal(res.seqPaste, true); assert.equal(res.seqUndo1, true); assert.equal(res.seqUndo2, true);
    assert.equal(res.seqDeleted.box, 7900); assert.match(res.seqDeleted.note, /4345/, 'a deletion keeps the count: ' + res.seqDeleted.note);
    assert.equal(res.seqPasted.same, true); assert.equal(res.seqPasted.note, '', 'the replacing paste clears the count: ' + res.seqPasted.note);
    assert.equal(res.seqUndone1.box, 7900); assert.match(res.seqUndone1.note, /4345/, 'first undo: ' + res.seqUndone1.note);
    assert.equal(res.seqUndone2.same, true); assert.match(res.seqUndone2.note, /4345/, 'second undo is the cut selection again: ' + res.seqUndone2.note);
    assert.equal(res.seqCall.omitted, 12345 - 8000, JSON.stringify(res.seqCall)); assert.ok(res.seqCall.incomplete && res.seqCall.verdict !== 'safe');
    assert.equal(res.seqRedo1, true); assert.equal(res.seqRedone1.box, 7900); assert.match(res.seqRedone1.note, /4345/);
    assert.equal(res.seqRedo2, true); assert.equal(res.seqRedone2.note, '', 'redo of the paste clears it again: ' + res.seqRedone2.note);
  });
});

// ------------------------------------------------------------------------------------------------ the website's own #messages view (app/messages.js)
// Same rule, but run on the real view: a shared 10 000-character text is cut at 8 000, the 2 000 left out are counted, said under the box
// for as long as they are unread, and forgotten only when the text is replaced (a paste, a drop, an autofill: judged from the text itself).
const VIEW_SCRIPTS = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-msg.js', 'app/messages.js'];
const VIEW_PAGE = `(async function () {
  var out = { errors: [], calls: [] };
  function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function finish(o) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(o)))); document.body.appendChild(pre); }
  try {
    var real = Veto.checkMessage;
    Veto.checkMessage = function (text, o) { var r = real.apply(this, arguments); out.calls.push({ len: text.length, omitted: o && o.omitted, verdict: r.verdict, incomplete: !!r.incomplete }); return r; };
    var ok = 'Hi, are we still on for dinner at seven? I booked the table near the station. ';
    var long = (ok.repeat(140) + 'END').slice(0, 10000);   // a 10 000-character share
    var view = Veto.views.filter(function (v) { return v.id === 'messages'; })[0];
    var host = document.getElementById('app');
    function mountShared(text) {
      sessionStorage.setItem('veto-share-text', text);
      var off = view.mount(host, { settings: { lang: 'en', minor: false }, route: {} });
      return off;
    }
    var q = function (s) { return document.querySelector(s); };
    var last = function () { return out.calls[out.calls.length - 1]; };
    var note = function () { var n = q('#mc-omit'); return n && !n.hidden ? n.textContent : ''; };
    var box = function () { return q('textarea').value.length; };
    function type(fn, inputType) { var ta = q('#mc-form textarea') || q('textarea'); ta.value = fn(ta.value); ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: inputType || 'insertText' })); return ta; }
    // an edit over a range as a browser does it: beforeinput with the old text and selection in place, then the change, then input
    function over(from, to, text, inputType) {
      var ta = q('#mc-form textarea') || q('textarea');
      if (to == null) to = ta.value.length;
      ta.focus(); ta.setSelectionRange(from, to);
      ta.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: inputType, data: text }));
      ta.setRangeText(text, from, to, 'end');
      ta.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: inputType, data: text }));
      return ta;
    }

    // 1. a shared long text: 8000 read, 2000 counted and said
    var off = mountShared(long); await pump(100);
    out.shared = { box: (q('textarea') || {}).value.length, note: note(), call: last() };
    // 2. a deletion of a few characters: still 2000 unread, the note stays, the verdict is made with them
    type(function (v) { return v.slice(0, v.length - 5); }, 'deleteContentBackward'); await pump(500);
    out.deleted = { note: note(), call: last(), boxLen: box() };
    // 3. a typed word in the middle, a one-character fix: edits, not replacements
    type(function (v) { return v.slice(0, 500) + 'please ' + v.slice(500); }); await pump(500);
    out.typed = { note: note(), call: last(), boxLen: box() };
    // 4. a box that overflows on top of the cut share: the note adds both
    type(function (v) { return v + ok.repeat(20); }); await pump(500);
    out.overflow = { note: note(), call: last(), boxLen: q('textarea').value.length };
    // 5. a drop or an autofill that replaces everything (no insertFromPaste): the count belongs to the old text and goes
    over(0, null, 'Your parcel is held at the depot, please pick it up on Tuesday with your ID.', 'insertFromDrop'); await pump(500);
    out.replaced = { note: note(), call: last() };
    off();
    // 6. the same with an empty inputType (an autofill) and with insertReplacementText
    var off2 = mountShared(long); await pump(100);
    over(0, null, 'Another message, quite different: lunch at noon on Friday, my treat.', 'insertText'); await pump(500);
    out.typedOver = { note: note(), call: last() };
    off2();
    // an autofill or a script sets the value with no beforeinput (nothing says it was all selected): the count stays, the safe side
    var off2b = mountShared(long); await pump(100);
    type(function () { return 'Third message, again different: the keys are under the mat.'; }, ''); await pump(500);
    out.autofill = { note: note(), call: last() };
    off2b();
    // 7. a replacement through paste still clears it (the old rule), a paste into the middle does not
    var off3 = mountShared(long); await pump(100);
    type(function (v) { return v.slice(0, 300) + 'PASTED WORDS HERE ' + v.slice(300); }, 'insertFromPaste'); await pump(500);
    out.pasteMiddle = { note: note(), call: last(), boxLen: box() };
    over(0, null, 'A fresh message that replaces the whole box, nothing like the one before.', 'insertFromPaste'); await pump(500);
    out.pasteReplace = { note: note(), call: last() };
    off3();
    // 8. the box emptied, and Clear
    var off4 = mountShared(long); await pump(100);
    type(function () { return ''; }, 'deleteContentBackward'); await pump(500);
    out.emptied = { note: note() };
    type(function () { return ok; }); await pump(500);
    out.afterEmptied = last();
    off4();
    var off5 = mountShared(long); await pump(100);
    q('#mc-clear').click(); await pump(500);
    out.cleared = { box: q('textarea').value, note: note() };
    type(function () { return ok; }); await pump(500);
    out.afterCleared = last();
    off5();
    // 9. a replaced MIDDLE part (1 500 kept at each end, 5 000 in between replaced by 4 680 benign characters) is an edit: the 2 000 stay counted
    var off6 = mountShared(long); await pump(100);
    over(1500, 6500, ok.repeat(60).slice(0, 4680), 'insertFromPaste'); await pump(500);
    out.midReplace = { note: note(), call: last(), boxLen: box() };
    off6();
    // 10. real commands: select all and type over it (cleared), undo (comes back with the text), redo (cleared again); Clear forgets the history
    var off7 = mountShared(long); await pump(100);
    var ta7 = q('textarea'); ta7.focus(); ta7.select();
    ta7.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }));   // execCommand sends none; typing does
    out.cmdInsert = document.execCommand('insertText', false, 'A different message: the plumber comes at nine.');
    await pump(500);
    out.realReplace = { note: note(), call: last() };
    out.cmdUndo = document.execCommand('undo'); await pump(500);
    out.realUndo = { note: note(), call: last(), boxLen: box() };
    out.cmdRedo = document.execCommand('redo'); await pump(500);
    out.realRedo = { note: note(), call: last() };
    off7();
    // 11. the same text reached twice with different counts: the shared 10 000-character text cut at 8 000, its last 100 deleted, select all and paste the
    //     original 8 000-character prefix back (count cleared), undo twice: the second undo is the cut share again, with its 2 000 left out
    var off8 = mountShared(long); await pump(100);
    var ta8 = q('textarea'), prefix = ta8.value;
    ta8.focus(); ta8.setSelectionRange(prefix.length - 100, prefix.length);
    out.seqDelete = document.execCommand('delete'); await pump(500);
    out.seqDeleted = { boxLen: box(), note: note(), call: last() };
    ta8 = q('textarea'); ta8.focus(); ta8.select();
    ta8.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }));
    out.seqPaste = document.execCommand('insertText', false, prefix); await pump(500);
    out.seqPasted = { boxLen: box(), same: q('textarea').value === prefix, note: note(), call: last() };
    out.seqUndo1 = document.execCommand('undo'); await pump(500);
    out.seqUndone1 = { boxLen: box(), note: note(), call: last() };
    out.seqUndo2 = document.execCommand('undo'); await pump(500);
    out.seqUndone2 = { boxLen: box(), same: q('textarea').value === prefix, note: note(), call: last() };
    out.seqRedo1 = document.execCommand('redo'); await pump(500);
    out.seqRedone1 = { boxLen: box(), note: note(), call: last() };
    out.seqRedo2 = document.execCommand('redo'); await pump(500);
    out.seqRedone2 = { boxLen: box(), note: note(), call: last() };
    off8();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();`;

function runView() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-msgv-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), VIEW_PAGE);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>messages</title></head><body><div id="app"></div>' +
      VIEW_SCRIPTS.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=900,900', '--virtual-time-budget=40000', '--dump-dom', u(path.join(dir, 'page.html')) + '#messages'], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('website #messages view (app/messages.js itself): a cut share keeps its omitted count, in the note and in the check, until the text is replaced', { skip: SKIP }, async (t) => {
  const res = runView();
  assert.deepEqual(res.errors, []);
  await t.test('a 10 000-character share: 8 000 read, the 2 000 left out are counted and said', () => {
    assert.equal(res.shared.box, 8000);
    assert.equal(res.shared.call.omitted, 2000, JSON.stringify(res.shared.call));
    assert.ok(res.shared.call.incomplete && res.shared.call.verdict !== 'safe');
    assert.match(res.shared.note, /2000|2,000|2 000/, 'the note under the box names the left-out part: ' + res.shared.note);
  });
  await t.test('deleting a few characters or typing in the middle does not bring the rest back: the note stays and the check keeps the count', () => {
    for (const k of ['deleted', 'typed']) {
      assert.equal(res[k].call.omitted, 2000 + Math.max(0, res[k].boxLen - 8000), k + ': ' + JSON.stringify(res[k].call));
      assert.ok(res[k].call.incomplete && res[k].call.verdict !== 'safe', k);
      assert.match(res[k].note, /20\d\d|2,0\d\d|2 0\d\d/, k + ': the note is still on screen: "' + res[k].note + '"');
    }
  });
  await t.test('a box that also overflows: the note and the check add both', () => {
    assert.ok(res.overflow.boxLen > 8000, String(res.overflow.boxLen));
    assert.equal(res.overflow.call.len, 8000);
    assert.equal(res.overflow.call.omitted, 2000 + (res.overflow.boxLen - 8000), JSON.stringify(res.overflow.call));
    const n = Number(String(res.overflow.note).match(/(\d[\d,.   ]*)(?=[^\d]*$)/)[1].replace(/\D/g, ''));
    assert.equal(n, res.overflow.call.omitted, 'the number in the note is the total left out: ' + res.overflow.note);
  });
  await t.test('a replacement is judged from the edit itself (all the text was selected, an insert replaced it): a drop, typing and a paste clear the count', () => {
    for (const k of ['replaced', 'typedOver', 'pasteReplace']) {
      assert.equal(res[k].call.omitted, 0, k + ': ' + JSON.stringify(res[k].call));
      assert.equal(res[k].call.incomplete, false, k);
      assert.equal(res[k].note, '', k + ': no stale note');
    }
  });
  await t.test('a value set with no selection record (an autofill, a script) keeps the count: the safe side', () => {
    assert.equal(res.autofill.call.omitted, 2000, JSON.stringify(res.autofill.call));
    assert.ok(res.autofill.call.incomplete && res.autofill.call.verdict !== 'safe');
  });
  await t.test('a large replaced middle part is an edit: the 2 000 stay counted and the verdict is not "safe"', () => {
    assert.equal(res.midReplace.boxLen, 7680);
    assert.equal(res.midReplace.call.omitted, 2000, JSON.stringify(res.midReplace.call));
    assert.ok(res.midReplace.call.incomplete && res.midReplace.call.verdict !== 'safe');
    assert.match(res.midReplace.note, /2000|2,000|2 000/, res.midReplace.note);
  });
  await t.test('undo brings the count back with the old text; redo clears it again', () => {
    assert.equal(res.cmdInsert, true, 'the browser accepted the insertText command');
    assert.equal(res.realReplace.call.omitted, 0); assert.equal(res.realReplace.note, '');
    assert.equal(res.cmdUndo, true);
    assert.equal(res.realUndo.boxLen, 8000);
    assert.equal(res.realUndo.call.omitted, 2000, JSON.stringify(res.realUndo.call)); assert.ok(res.realUndo.call.incomplete && res.realUndo.call.verdict !== 'safe');
    assert.match(res.realUndo.note, /2000|2,000|2 000/);
    assert.equal(res.cmdRedo, true);
    assert.equal(res.realRedo.call.omitted, 0); assert.equal(res.realRedo.note, '');
  });
  await t.test('the same text reached twice with different counts (delete, select all, paste the prefix, undo twice): the count follows the history state', () => {
    assert.equal(res.seqDelete, true); assert.equal(res.seqPaste, true); assert.equal(res.seqUndo1, true); assert.equal(res.seqUndo2, true);
    assert.equal(res.seqDeleted.boxLen, 7900); assert.equal(res.seqDeleted.call.omitted, 2000);
    assert.equal(res.seqPasted.same, true); assert.equal(res.seqPasted.call.omitted, 0); assert.equal(res.seqPasted.note, '');
    assert.equal(res.seqUndone1.boxLen, 7900); assert.equal(res.seqUndone1.call.omitted, 2000, JSON.stringify(res.seqUndone1.call));
    assert.equal(res.seqUndone2.same, true); assert.equal(res.seqUndone2.call.omitted, 2000, 'the second undo is the cut share again: ' + JSON.stringify(res.seqUndone2.call));
    assert.ok(res.seqUndone2.call.incomplete && res.seqUndone2.call.verdict !== 'safe'); assert.match(res.seqUndone2.note, /2000|2,000|2 000/);
    assert.equal(res.seqRedone1.call.omitted, 2000); assert.equal(res.seqRedone2.call.omitted, 0); assert.equal(res.seqRedone2.note, '');
  });
  await t.test('a paste into the middle is an edit (the count stays); emptied box and Clear forget it', () => {
    assert.equal(res.pasteMiddle.call.omitted, 2000 + Math.max(0, res.pasteMiddle.boxLen - 8000), JSON.stringify(res.pasteMiddle.call));
    assert.match(res.pasteMiddle.note, /20\d\d/);
    assert.equal(res.emptied.note, ''); assert.equal(res.afterEmptied.omitted, 0);
    assert.equal(res.cleared.box, ''); assert.equal(res.cleared.note, ''); assert.equal(res.afterCleared.omitted, 0);
  });
});
