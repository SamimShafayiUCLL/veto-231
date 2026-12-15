// Switches in a "Settings" section of a dashboard (14 Dec, Lab): a service's own settings are saved state, not extras
// switched on for you, also when the page's address and title say "Dashboard" and something elsewhere has a price.
// Checkout extras, priced switches and marketing opt-ins in such a section still count. Fictional pages only.
// Run: node --test test/settings-section.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));

let n = 0;
const sw = (text, on, heading, o) => Object.assign({ id: 'sw-' + (++n), role: 'switch', text, checked: on, layer: 1, prominence: 0.3, heading }, o || {});
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const run = (lang, text, elements) => core.analyze({ url: 'https://panel.host.example.test/sites/42/dashboard', title: 'Dashboard', lang, text, elements, terms: [] }, { useTiny: false, context: {} });
const codes = (r) => r.findings.map((f) => f.code);

const SETS = {
  en: ['Settings', ['Page cache', 'Image compression', 'Custom redirect rules'], 'Maintenance mode', 'Refer a friend and earn up to $500', 'Plan details'],
  nl: ['Instellingen', ['Paginacache', 'Afbeeldingen comprimeren', 'Eigen doorverwijzingen'], 'Onderhoudsmodus', 'Verwijs een vriend en verdien tot € 500', 'Abonnementsdetails'],
  fr: ['Paramètres', ['Cache des pages', 'Compression des images', 'Règles de redirection'], 'Mode maintenance', 'Parrainez un ami et gagnez jusqu\'à 500 €', 'Détails de l\'offre'],
  de: ['Einstellungen', ['Seiten-Cache', 'Bildkomprimierung', 'Eigene Weiterleitungen'], 'Wartungsmodus', 'Freunde werben und bis zu 500 € verdienen', 'Tarifdetails']
};

test('settings section: switched-on features of your own service are not extras (EN/NL/FR/DE)', () => {
  for (const [lang, [head, feats, off, refer, plan]] of Object.entries(SETS)) {
    const els = [el('link', refer, { price: { amount: 500, currency: lang === 'en' ? 'USD' : 'EUR' } }), el('link', plan)]
      .concat(feats.map((f) => sw(f + ' Recommended', true, head)), [sw(off, false, head), el('button', 'Flush cache', { heading: head })]);
    const r = run(lang, [refer, plan, head].concat(feats, off).join(' '), els);
    assert.ok(!codes(r).includes('preticked_extra'), lang + ': ' + codes(r));
  }
});

test('settings section: what is sold or shared there still counts', () => {
  // a priced switch in the section
  let r = run('en', 'Settings Daily backups €2.99/month', [sw('Daily backups €2.99/month', true, 'Settings', { price: { amount: 2.99, currency: 'EUR' } })]);
  assert.ok(codes(r).includes('preticked_addon'), String(codes(r)));
  // a buy button in the section: the switches next to it are extras of that purchase
  r = run('en', 'Settings Priority support Upgrade now', [sw('Priority support', true, 'Settings'), el('button', 'Upgrade now', { heading: 'Settings' })]);
  assert.ok(codes(r).includes('preticked_extra'), String(codes(r)));
  // a marketing opt-in under "Preferences"
  r = run('nl', 'Voorkeuren Stuur me aanbiedingen en nieuws van partners', [sw('Stuur me aanbiedingen en nieuws van partners', true, 'Voorkeuren')]);
  assert.ok(codes(r).some((c) => c === 'data_grab' || c === 'preticked_extra'), String(codes(r)));
  // the same switch under a checkout heading
  r = run('fr', 'Options du voyage Assurance annulation', [sw('Assurance annulation', true, 'Options du voyage')]);
  assert.ok(codes(r).includes('preticked_extra'), String(codes(r)));
  // a long title that only mentions settings is not a settings section
  r = run('en', 'Pick the settings that suit your trip best Travel insurance', [sw('Travel insurance', true, 'Pick the settings that suit your trip best')]);
  assert.ok(codes(r).includes('preticked_extra'), String(codes(r)));
});

// The live sensor gives each control its section title (headless Chrome or Edge; skipped without one).
function findBrowser() {
  const cands = [process.env.VETO_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());
const row = (name, on) => '<div class="row"><div><b>' + name + '</b> <span>Recommended</span><p>Makes pages load faster for your visitors.</p></div><button role="switch" aria-checked="' + on + '" aria-label="' + name + '"></button></div>';
const CASES = {
  divTitle: '<header><a href="#">Refer &amp; earn up to $500</a></header><nav><a href="#">Plan details</a></nav><section><div class="t">Settings</div>' + row('Page cache', true) + row('Image compression', true) + row('Maintenance mode', false) + '<button>Flush cache</button></section>',
  h2Title: '<section><h2>Instellingen</h2><ul><li>' + row('Paginacache', true) + '</li><li>' + row('Beeldcompressie', true) + '</li></ul></section>',
  checkout: '<section><h2>Your trip</h2><p>Brussels to Lyon, 1 adult, €89</p><h3>Extras</h3>' + row('Seat reservation', true) + '<button>Continue to payment</button></section>'
};
function readPages() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-settings-'));
  try {
    const u = (p) => pathToFileURL(p).href;
    const scripts = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'].map((f) => u(path.join(ROOT, f)));
    const js = `(function () {
  var CASES = ${JSON.stringify(CASES)}, out = { rows: {}, errors: [] };
  try {
    Object.keys(CASES).forEach(function (k) {
      var host = document.createElement('main'); host.innerHTML = CASES[k]; document.body.appendChild(host);
      var snap = Veto.sensor.snapshot(host, { url: 'https://panel.host.example.test/dashboard', title: 'Dashboard', lang: 'en' });
      var r = Veto.analyze(snap, { useTiny: false });
      out.rows[k] = { heads: snap.elements.filter(function (e) { return e.role === 'switch'; }).map(function (e) { return e.heading || ''; }), codes: r.findings.map(function (f) { return f.code; }) };
      host.remove();
    });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;
    fs.writeFileSync(path.join(dir, 'page.js'), js);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>settings</title></head><body>' + scripts.map((s) => '<script src="' + s + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'), '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('sensor: a switch carries its section title (a heading, or a title-only block); settings stay quiet, checkout extras do not', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const res = readPages();
  assert.deepEqual(res.errors, []);
  const R = res.rows;
  assert.deepEqual(R.divTitle.heads, ['Settings', 'Settings', 'Settings']);
  assert.ok(!R.divTitle.codes.includes('preticked_extra'), String(R.divTitle.codes));
  assert.deepEqual(R.h2Title.heads, ['Instellingen', 'Instellingen']);
  assert.ok(!R.h2Title.codes.includes('preticked_extra'), String(R.h2Title.codes));
  assert.deepEqual(R.checkout.heads, ['Extras']);
  assert.ok(R.checkout.codes.includes('preticked_extra'), String(R.checkout.codes));
});
