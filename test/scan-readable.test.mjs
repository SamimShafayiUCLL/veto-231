// Veto Scan (audit 22 Dec 2026, findings 5, 10, 12, 15): a page that could not be read is never "Clear"; the CLI honours the page's
// character set; EU acts are cited by default, national articles only for a picked country; docs match the CLI.
// Run: node --test test/scan-readable.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeHtml, labelPaths, parseArgs } from '../cli/veto-scan.mjs';
import { requireBrowser } from './browser-required.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'cli', 'veto-scan.mjs');
const kit = require('../app/scan.js');
const V = Object.assign({}, require('../core/veto-core.js'), require('../core/veto-html.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
const why = (html) => { const snap = V.htmlToSnapshot(html, { url: 'x.html' }); return kit.unreadable(html, snap, V.analyze(snap, { useTiny: true })); };
function withDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-readable-'));
  const put = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };
  try { return fn(dir, put); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const page = (head, body) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My shop</title>' + head + '</head><body>' + body + '</body></html>';
const APP = '<script type="module" src="/assets/index.js"></script>';
// noise with the byte mix of a compressed file, the same on every run
const NOISE = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 197 + (i >> 3) * 31) % 256));

const IT = '<h1>Il tuo carrello</h1><p>L’offerta scade tra 10 minuti e ne restano solo 2. Il contratto dura 12 mesi e si rinnova automaticamente, anche se non usi più il servizio.</p><p>9,99 € al mese</p>';

const UNREADABLE = [
  ['nothing at all', '', 'empty'],
  ['only white space', ' \n\t\n ', 'empty'],
  ['Vite build', page(APP, '<div id="root"></div>'), 'app_shell'],
  ['Vue shell with a loading line and a noscript note', page(APP, '<noscript><strong>Please enable JavaScript to continue using this application.</strong></noscript><div id="app">Loading…</div>'), 'app_shell'],
  ['a long waiting line in another language', page(APP, '<div id="app">Even geduld, de winkel wordt geladen...</div>'), 'app_shell'],
  ['custom element shell', page('<script src="main.js" defer></script>', '<app-root></app-root>'), 'app_shell'],
  ['spinner inside the container', page('', '<div id="__next"><div class="spinner"></div></div><script src="/_next/main.js"></script>'), 'app_shell'],
  ['header links above an empty container', page(APP, '<nav><a href="/">Home</a> <a href="/help">Help centre</a> <a href="/account">My account</a></nav><main id="view"></main>'), 'app_shell'],
  ['empty document', page('', ''), 'no_content'],
  ['one picture', page('', '<img src="offer.png">'), 'no_content'],
  ['script and nothing else', '<script>boot()</script>', 'no_content'],
  // its rules know four languages: in any other, "nothing found" would be an all-clear for a page nobody read
  ['not in Latin script', page('', '<h1>Благодарим ви за поръчката</h1>'), 'language'],
  ['an Italian shop', page('', IT), 'language']
];
const READABLE = [
  ['one price and one button', page('', '<p>€12</p><button>Buy</button>')],
  ['one price and one button beside an empty toast and a script', page(APP, '<div id="toast"></div><div>€ 9,50</div><button>Order</button>')],
  ['noscript on a real page', page(APP, '<noscript><iframe src="https://tags.example/ns.html"></iframe></noscript><h1>Pottery class</h1><p>One evening, three hours.</p>')],
  ['small thank-you page with a chat box', page(APP, '<h1>Thank you</h1><p>Your order is confirmed.</p><div id="chat"></div>')],
  ['small honest page', page('', '<h1>Opening hours</h1><p>Monday to Friday, 9 to 17.</p>')],
  ['a short line in a named box beside a script', page(APP, '<div id="status">Open today until seventeen</div>'), ''],
  ['a button only', page('', '<button>Unsubscribe</button>')],
  ['a form with fields only', page(APP, '<div id="root"></div><form><input type="email"><button>OK</button></form>')],
  ['a price in kronor only', page('', '<div>49 kr</div>')]
];

test('5: what counts as not readable', () => {
  for (const [name, html, reason] of UNREADABLE) assert.equal(why(html), reason, name);
  assert.equal(why(NOISE.toString('latin1')), 'binary', 'binary, read as windows-1252');
  assert.equal(why(NOISE.toString('utf8')), 'binary', 'binary, read as UTF-8 (the web page reads files so)');
  for (const k of Object.keys(kit.UNREADABLE)) assert.ok(kit.UNREADABLE[k].length > 20, k);
});

test('5 counter: short, honest and real pages still give a normal result', () => {
  for (const [name, html] of READABLE) assert.equal(why(html), '', name);
  for (const f of ['cli/examples/honest-booking.html', 'cli/examples/tricky-checkout.html']) assert.equal(why(read(f)), '', f);
});

test('5: CLI says "Not readable", exits 2 and writes no label', () => withDir((dir, put) => {
  put('shell.html', page(APP, '<div id="root"></div>'));
  put('empty.html', '');
  put('noise.html', NOISE);
  for (const extra of [[], ['--fail-on', 'flag']]) {
    const r = run(dir, '--label', ...extra);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /3 not readable/);
    assert.ok(!/\bClear\b|no dark pattern/.test(r.stdout), r.stdout);
    assert.deepEqual(fs.readdirSync(dir).filter((f) => /veto-label/.test(f)), [], 'no label written');
  }
  const data = JSON.parse(run(dir, '--format', 'json').stdout);
  assert.deepEqual(data.files.map((f) => [f.status, f.notReadable.reason, f.summary]), [['not_readable', 'empty', null], ['not_readable', 'binary', null], ['not_readable', 'app_shell', null]]);
  assert.equal(data.summary.notReadable, 3); assert.equal(data.summary.clean, 0); assert.equal(data.summary.scanned, 0); assert.equal(data.summary.exitCode, 2);
  const md = run(dir, '--format', 'md');
  assert.equal(md.status, 2); assert.match(md.stdout, /\| \*\*Not readable\*\* \|/); assert.match(md.stdout, /outer HTML/);
}));

test('5: --verify-label never confirms a label against a page it could not read', () => withDir((dir, put) => {
  const good = put('page.html', page('', '<h1>Pottery class</h1><p>One evening for €40.</p><button>Book</button>'));
  assert.equal(run(good, '--label').status, 0);
  const label = labelPaths(good).json;
  const shell = put('shell.html', page(APP, '<div id="root"></div>'));
  for (const fmt of ['text', 'md', 'json']) {
    const r = run(shell, '--verify-label', label, '--format', fmt);
    assert.equal(r.status, 2, r.stdout);
    assert.ok(!/matches every page|the label matches the page|"verified": true|every claim on it is confirmed/.test(r.stdout), r.stdout);
  }
  assert.match(run(shell, '--verify-label', label).stdout, /could not be checked against 1 of 1 page/);
}));

test('B: the character set is honoured: BOM, meta charset, http-equiv, UTF-8, windows-1252 fallback', () => {
  const text = '<p>Total €9,90 “now” é</p>';
  const cp = (s) => Buffer.from(s.replace(/€/g, '\x80').replace(/“/g, '\x93').replace(/”/g, '\x94'), 'latin1');
  assert.equal(decodeHtml(cp('<meta charset="windows-1252">' + text)), '<meta charset="windows-1252">' + text);
  assert.equal(decodeHtml(cp('<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1">' + text)).slice(-text.length), text);
  assert.equal(decodeHtml(cp(text)), text, 'undeclared and not valid UTF-8');
  assert.equal(decodeHtml(cp('<meta charset="utf-8">' + text)).slice(-text.length), text, 'says UTF-8, is not');
  assert.equal(decodeHtml(Buffer.from(text)), text);
  assert.equal(decodeHtml(Buffer.from('\ufeff' + text)), text);
  assert.equal(decodeHtml(Buffer.from('\ufeff' + text, 'utf16le')), text);
  assert.equal(decodeHtml(Buffer.from('\ufeff' + text, 'utf16le').swap16()), text);
  assert.equal(decodeHtml(Buffer.from(text, 'utf16le')), text, 'UTF-16 without a mark');
  // only a charset declaration counts: not a comment, not words in another meta
  for (const head of ['<!-- <meta charset="windows-1252"> -->', '<meta name="description" content="about charset=windows-1252">']) assert.ok(decodeHtml(Buffer.from(head + text)).endsWith(text), head);
  assert.ok(decodeHtml(Buffer.from('<meta charset="no-such-set">' + text)).endsWith(text));
  assert.equal(decodeHtml(Buffer.from('<meta charset="iso-8859-15">\xa4', 'latin1')).slice(-1), '€');
});

test('B: a windows-1252 page with "€" and a UTF-16 file scan like their UTF-8 twin', () => withDir((dir, put) => {
  const body = '<main><p>Offer ends in 09:59. Only 2 left!</p><label><input type="checkbox" checked> Insurance +€9.90</label><button>Pay €19.90</button></main>';
  put('a-utf8.html', '<meta charset="utf-8">' + body);
  put('b-cp1252.html', Buffer.from('<meta charset="windows-1252">' + body.replace(/€/g, '\x80'), 'latin1'));
  put('c-utf16.html', Buffer.from('\ufeff<meta charset="utf-16">' + body, 'utf16le'));
  const data = JSON.parse(run(dir, '--format', 'json').stdout);
  const [a, b, c] = data.files.map((f) => [f.status, f.summary.score, f.findings.map((x) => x.code), JSON.stringify(f.findings.map((x) => x.evidence.map((e) => e.quote)))]);
  assert.ok(a[2].length && a[3].includes('€9.90'), a[3]);
  assert.deepEqual(b, a); assert.deepEqual(c, a);
}));

const belgian = (rules) => rules.some((r) => r.id === 'be_cel');
const CODES = Object.keys(kit.CODE_RULES);
const GAPS = Object.keys(kit.GAP_RULES);

test('12: by default only EU acts are cited, and directives say they apply as national law', () => {
  for (const ctx of [undefined, {}, { country: '' }, { country: 'NL' }, { country: 'FR' }, { country: 'constructor' }]) {
    for (const code of CODES) assert.ok(!belgian(kit.rulesFor({ code, pattern: 'P5' }, ctx)), code);
    for (const kind of GAPS.concat('something_new')) assert.ok(!belgian(kit.gapRulesFor({ kind }, ctx)), kind);
    assert.ok(!belgian(kit.rulesFor({ code: 'something_new', pattern: 'P5' }, ctx)));
  }
  assert.match(kit.ruleCite(kit.rulesFor({ code: 'preticked_addon' })[0]), /2011\/83\/EU.*as put into national law in your country/);
  assert.ok(!/national law/.test(kit.ruleCite(kit.rulesFor({ code: 'data_grab' })[0])), 'a regulation applies directly');
});

test('12 counter: a picked country that has a row adds its articles, and the table holds rows per country', () => {
  assert.ok(belgian(kit.rulesFor({ code: 'fake_urgency' }, { country: 'BE' })));
  assert.ok(belgian(kit.rulesFor({ code: 'something_new', pattern: 'P5' }, { country: 'be' })));
  assert.ok(belgian(kit.gapRulesFor({ kind: 'min_term' }, { country: 'BE' })));
  assert.ok(!belgian(kit.rulesFor({ code: 'preticked_addon' }, { country: 'BE' })));
  for (const [c, row] of Object.entries(kit.NATIONAL)) { assert.match(c, /^[A-Z]{2}$/); assert.ok(kit.RULES[row.rule] && row.codes && row.patterns && row.gaps, c); }
});

test('12: fix texts name the desk of the country, or a neutral one', () => {
  for (const code of ['payment_pressure', 'impersonation', 'scam_signs']) {
    const neutral = kit.fixFor({ code });
    assert.match(neutral, /your national cybersecurity team \(csirtsnetwork\.eu\)/);
    assert.ok(!/safeonweb|Belgium|\{desk\}/i.test(neutral), neutral);
    assert.match(kit.fixFor({ code }, { country: 'BE' }), /Safeonweb \(suspicious@safeonweb\.be\)/);
    assert.match(kit.fixFor({ code }, { country: 'PL' }), /CERT Polska/);
    assert.match(kit.fixFor({ code }, { country: 'ZZ' }), /csirtsnetwork\.eu/);
  }
  assert.match(kit.rulesFor({ code: 'impersonation' }, { country: 'LV' })[0].short, /CERT\.LV/);
});

test('12, D: CLI --country and --platform', () => {
  const ex = path.join(ROOT, 'cli', 'examples');
  for (const fmt of ['text', 'json', 'md']) assert.ok(!/Belgian|BE Code|safeonweb/i.test(run(ex, '--format', fmt).stdout), fmt);
  assert.match(run(ex, '--country', 'be').stdout, /BE Code of Economic Law/);
  assert.match(run(ex, '--country', 'BE', '--format', 'md').stdout, /Belgian Code of Economic Law/);
  assert.ok(!/BE Code|Belgian/.test(run(ex, '--country', 'NL').stdout));
  assert.ok(!/DSA Art\. 25/.test(run(ex).stdout));
  const p = run(ex, '--platform');
  assert.equal(p.status, 0, p.stderr); assert.match(p.stdout, /DSA Art\. 25/);
  assert.match(run(ex, '--platform', '--format', 'md').stdout, /Digital Services Act/);
  assert.equal(JSON.parse(run(ex, '--platform', '--format', 'json').stdout).options.platform, true);
  assert.equal(run(ex, '--country', 'Belgium').status, 2);
  assert.throws(() => parseArgs(['--country']), /needs a value/);
});

test('D, 10: help, README, Scan page and CI example agree', () => {
  const help = run('--help').stdout, readme = read('cli/README.md'), view = read('app/scan.js'), yml = read('cli/github-action.example.yml');
  assert.match(help, /en\|nl\|fr\|de/); assert.match(readme, /`en`, `nl`, `fr`, `de`/); assert.match(view, /--lang en\|nl\|fr\|de/);
  for (const text of [help, readme, view]) for (const flag of ['--platform', '--country']) assert.ok(text.includes(flag), flag);
  for (const code of [0, 1, 2, 3]) { assert.match(help, new RegExp('^  ' + code + '  ', 'm')); assert.match(readme, new RegExp('\\| `' + code + '` \\|')); }
  assert.match(view, /Exit codes: 0 [^<]*1 [^<]*2 [^<]*3 /);
  assert.match(view, /href="\$\{REPO\}"/);
  const sha = /VETO_COMMIT: ([0-9a-f]{40})\b/.exec(yml);
  assert.ok(sha, 'pinned to a full commit');
  assert.ok(view.includes("'" + sha[1] + "'"), 'the Scan page pins the same commit');
  for (const text of [yml, view]) {
    assert.match(text, /SamimShafayiUCLL\/veto-231/);
    assert.match(text, /::error::Veto could not be fetched[^\n]*exit 2/);
    assert.match(text, /steps\.veto\.outcome == 'success'/);
    assert.ok(!/node cli\/veto-scan\.mjs \.\/dist --fail-on high',?\n\s*'?\s*- name: Report/.test(text));
  }
  assert.ok(!/run: node cli\//.test(yml), 'the workflow never runs a copy that is not there');
});

// ---- the real Scan view ------------------------------------------------------------------------------------------------
function findBrowser() {
  return [process.env.VETO_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(findBrowser());
const SCRIPTS = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-label.js', 'app/scan.js'];
const DRIVER = `(async function () {
  var out = {};
  var pump = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var $ = function (s) { return document.querySelector(s); };
  var text = function (s) { return ($(s) || {}).textContent || ''; };
  var type = async function (html) { $('#vs-html').value = html; $('#vs-html').dispatchEvent(new Event('input', { bubbles: true })); await pump(900); };
  try {
    var listener, settings = { lang: 'en', country: 'auto' };
    Veto.views.filter(function (v) { return v.id === 'scan'; })[0].mount($('#app'), { settings: settings, scenes: [], onSettings: function (f) { listener = f; return function () {}; } });
    await type(${JSON.stringify(page(APP, '<div id="root"></div>'))});
    out.shell = { report: text('#vs-report'), status: text('#vs-status'), label: text('#vs-lab-card'), end: text('#vs-end') };
    $('#vs-vl').value = '{}'; $('#vs-vl-run').click(); await pump(100);
    out.shell.verify = text('#vs-vl-out');
    await type('<h1>Thank you</h1><p>Your order is confirmed.</p>');
    out.small = { report: text('#vs-report') };
    await type('<p>Offer ends in 09:59. Only 2 left!</p><button>Pay €19.90</button>');
    out.eu = { report: text('#vs-report'), map: text('#vs-map') };
    settings.country = 'BE'; listener(settings); await pump(200);
    out.be = { report: text('#vs-report'), map: text('#vs-map') };
  } catch (e) { out.error = String(e && e.stack || e); }
  var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;

test('the Scan view: not readable is its own result; national articles follow the chosen country', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => withDir((dir, put) => {
  put('driver.js', DRIVER);
  const html = put('page.html', '<!doctype html><meta charset="utf-8"><body><div id="app"></div>' +
    SCRIPTS.map((s) => '<script src="' + pathToFileURL(path.join(ROOT, s)).href + '"></script>').join('') + '<script src="driver.js"></script></body>');
  const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--user-data-dir=' + path.join(dir, 'profile'),
    '--virtual-time-budget=30000', '--dump-dom', pathToFileURL(html).href], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
  assert.ok(m, 'no result from the browser: ' + String(r.stderr || '').slice(-400));
  const out = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  assert.equal(out.error, undefined);
  assert.match(out.shell.report, /Not readable: Veto could not read this page/);
  assert.match(out.shell.report, /outer HTML/);
  assert.ok(!/Nothing found/.test(out.shell.report));
  assert.equal(out.shell.end, '', 'no Markdown export of a page that was not read');
  assert.match(out.shell.status, /not a clear result/);
  assert.match(out.shell.label, /No label/); assert.match(out.shell.verify, /Not checked/);
  assert.match(out.small.report, /Nothing found/);
  assert.ok(!/BE Code/.test(out.eu.report) && !/Belgian/.test(out.eu.map));
  assert.match(out.be.report, /BE.Code/); assert.match(out.be.map, /Belgian/);
}));
test('a page in another language with a ticked box: the finding stands, and every output says the wording was not read', () => {
  const html = page('', IT + '<form><label><input type="checkbox" checked name="n"> Sì, voglio ricevere la newsletter e le offerte dei partner</label><button>Paga ora</button></form>');
  withDir((dir, put) => {
    const f = put('it.html', html);
    const snap = V.htmlToSnapshot(html, { url: 'it.html' }), r = V.analyze(snap, { useTiny: true });
    assert.ok(r.findings.length > 0, 'the pre-ticked box is found in any language');
    assert.equal(kit.unreadable(html, snap, r), '');
    assert.match(kit.toMarkdown(r, { label: 'it.html' }), /Partly read\..*language Veto cannot read/);
    assert.match(run(f).stdout, /partly read:/);
    const clean = put('it-clean.html', page('', IT)), o = run(clean);
    assert.equal(o.status, 2, 'a build must not pass on a page nobody read');
    assert.match(o.stdout, /not readable: .*language/);
    assert.doesNotMatch(o.stdout, /right-click the page/, 'copying it again would not help');
  });
});
