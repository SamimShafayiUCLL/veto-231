// The English versions of the Dutch and French demo pages (data/scene-en.js, app/scene-en.js), in real headless Chrome/Edge:
//   a. every string has an English version, also what the scenes' own scripts write after every control was used;
//   b. the engine answers the same on the original and on the English page;
//   c. the switch on playground, learn, agent, AI and pitch, the default rule, the home hero, and the choice after a reload.
// No browser: skipped. Set VETO_CHROME to a browser to use.   Run: node --test test/scene-en.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(findBrowser());
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

const SCENES = ['wayline', 'parcel', 'control-bakery', 'nightreel', 'control-library', 'hampelmann'];
const CONTROLS = ['control-bakery', 'control-library'];

/* the detector of test/gloss-sweep.test.mjs: two stopwords of one language, or a phrase of the gloss table */
const STOP = {
  nl: 'de het een niet voor je jij u uw jouw van met bij naar wordt geen dit deze zijn ook maar wij nog aan dat te om worden moet kunt kan heeft',
  fr: 'le la les des vous pas pour une un du au aux est sont avec dans sur votre vos nous ce cette ces que qui ne ou et chez tout',
  de: 'der die das nicht und sie für ein eine ist mit von zu auf den dem des im wir ihr ihre sich oder auch wird sind bei nach aus'
};
const loose = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^0-9a-z\u00c0-\u024f]+/g, ' ').trim();
const glossCtx = { Veto: {} }; glossCtx.globalThis = glossCtx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data', 'gloss.js'), 'utf8'), glossCtx);
const PHRASES = Object.values(glossCtx.Veto.glossData).flatMap((t) => Object.entries(t).filter(([k, v]) => loose(k) !== loose(v) && loose(k).length >= 8).map(([k]) => ' ' + loose(k) + ' '));
function foreign(text) {
  const words = (text.toLowerCase().match(/\p{L}+/gu) || []);
  if (Object.values(STOP).some((list) => { const set = new Set(list.split(' ')); return words.filter((w) => set.has(w)).length >= 2; })) return true;
  const lt = ' ' + loose(text) + ' ';
  return PHRASES.some((k) => lt.includes(k));
}

const PRE = `
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function done(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function sceneOf(id) { return Veto.scenes.filter(function (s) { return s.id === id; })[0]; }
`;

function run(script, budget) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-scene-en-'));
  try {
    const rootUrl = pathToFileURL(ROOT).href.replace(/\/?$/, '/');
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<meta[^>]*Content-Security-Policy[^>]*>/i, '')
      .replace(/(\s(?:src|href))="(?!https?:|data:|#|\/\/|file:|tel:|mailto:)([^"]*)"/g, (m, a, v) => a + '="' + rootUrl + v + '"')
      .replace('</body>', '<script src="page.js"></script></body>');
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    fs.writeFileSync(path.join(dir, 'page.js'), `(function () {${PRE}
var out = { errors: [] };
window.addEventListener('error', function (e) { out.errors.push(String(e.message)); });
(async function () { await sleep(800); ${script} })().then(function () { if (!out.reloading) done(out); }, function (e) { out.errors.push(String(e && e.stack || e)); done(out); });
})();`);
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1280,1000', '--virtual-time-budget=' + budget, '--allow-file-access-from-files', '--dump-dom', pathToFileURL(path.join(dir, 'index.html')).href + '#home'],
      { encoding: 'utf8', timeout: 200000, maxBuffer: 256 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('a. every string of the five pages has an English version, also after every control was used', { skip: SKIP }, () => {
  const res = run(`
    var ids = ${JSON.stringify(SCENES)};
    out.scenes = {};
    for (var i = 0; i < ids.length; i++) {
      var sc = sceneOf(ids[i]), v = Veto.sceneEn.view(sc, true), r = out.scenes[ids[i]] = { missing: Veto.sceneEn.missing(sc), left: [], texts: [], lang: v.lang, clicks: 0 };
      var box = document.createElement('div'); box.className = 'site'; box.innerHTML = '<style>' + sc.css + '</style>' + v.html({ lang: v.lang }); document.body.appendChild(box);
      var cleanup = v.bind(box, { lang: v.lang });
      var grab = function () {
        Veto.sceneEn.missing(sc, box.querySelector('.s-' + sc.id)).forEach(function (s) { if (r.left.indexOf(s) < 0) r.left.push(s); });
        var w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), n;
        while ((n = w.nextNode())) { var t = n.nodeValue.replace(/\\s+/g, ' ').trim(); if (t && !n.parentNode.closest('style') && r.texts.indexOf(t) < 0) r.texts.push(t); }
        Array.prototype.forEach.call(box.querySelectorAll('[aria-label],[placeholder],[title],[alt]'), function (el) {
          ['aria-label', 'placeholder', 'title', 'alt'].forEach(function (a) { var t = el.getAttribute(a); if (t && r.texts.indexOf(t) < 0) r.texts.push(t); });
        });
      };
      await sleep(50); grab();
      if (sc.id === 'parcel') { await sleep(31 * 60 * 1000); grab(); r.expired = !box.querySelector('[data-pp-sim]').hidden; }   // the countdown runs out
      // every control, twice over: the second round sees what the first one opened (steps, options, pay, cancel)
      for (var round = 0; round < 2; round++) {
        var list = box.querySelectorAll('button, input, label, a[role=link], [data-act], summary');
        for (var k = 0; k < list.length; k++) { list[k].click(); r.clicks++; await sleep(20); grab(); }
      }
      if (cleanup) cleanup();
      box.remove();
    }
  `, 4000000);
  assert.deepEqual(res.errors, []);
  for (const id of SCENES) {
    const r = res.scenes[id];
    assert.equal(r.lang, 'en');
    assert.ok(r.clicks > 0 || id === 'none', id + ' has controls');
    assert.deepEqual(r.missing, [], id + ': strings in the HTML without an English version');
    assert.deepEqual(r.left, [], id + ': strings left on the live English page without an English version');
    assert.deepEqual(r.texts.filter(foreign), [], id + ': foreign text on the English page');
  }
  assert.ok(res.scenes.parcel.expired, 'the parcel countdown ran out');
});

test('b. the engine gives the same answer on the original and on the English page', { skip: SKIP }, () => {
  const res = run(`
    var ids = ${JSON.stringify(SCENES)};
    function money(f) { return f && f.value != null ? (typeof f.value === 'object' ? f.value.amount : f.value) : null; }
    function facts(rep) {
      var c = rep.commitment || {};
      return {
        codes: rep.findings.map(function (f) { return f.code; }).sort(),
        gaps: (rep.truthGaps || []).map(function (g) { return g.kind; }).sort(),
        action: rep.decision.action,
        price: money(c.price), shown: c.price && c.price.shown ? c.price.shown.amount : null,
        recurring: money(c.recurring), minTerm: money(c.minTerm),
        stated: ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].filter(function (k) { return c[k] && c[k].value != null; }),
        notFound: (c.notFound || []).slice().sort(),
        spend: rep.trueCost && rep.trueCost.spend ? rep.trueCost.spend.amount : null,
        minimum: rep.minimumCost && rep.minimumCost.total ? rep.minimumCost.total.amount : null
      };
    }
    out.scenes = {};
    for (var i = 0; i < ids.length; i++) {
      var sc = sceneOf(ids[i]), both = {};
      for (var on = 0; on < 2; on++) {
        var v = Veto.sceneEn.view(sc, !!on), meta = { trusted: true, url: 'https://' + sc.domain + '/', title: sc.name };
        var box = document.createElement('div'); box.className = 'site'; box.setAttribute('lang', v.lang); box.style.width = '1000px';
        box.innerHTML = '<style>' + sc.css + '</style>' + v.html({ lang: v.lang }); document.body.appendChild(box);
        var cleanup = v.bind(box, { lang: v.lang });
        await sleep(100);
        both[on ? 'en' : 'original'] = {
          html: facts(Veto.analyze(Veto.htmlToSnapshot(v.html({ lang: v.lang }), meta), { context: { minor: false } })),
          live: facts(Veto.analyze(Veto.sensor.snapshot(box, meta), { context: { minor: false } }))
        };
        if (cleanup) cleanup();
        box.remove();
      }
      out.scenes[ids[i]] = both;
    }
  `, 60000);
  assert.deepEqual(res.errors, []);
  for (const id of SCENES) {
    const { original, en } = res.scenes[id];
    for (const how of ['html', 'live']) {
      assert.deepEqual(en[how], original[how], id + ' (' + how + ' snapshot): the English page reads differently');
      if (CONTROLS.includes(id)) assert.deepEqual([en[how].codes, en[how].gaps, en[how].action], [[], [], 'allow'], id + ' stays clean');
      else assert.ok(en[how].codes.length, id + ' still shows its tricks');
    }
  }
});

test('c. the switch on every view, the default rule, the home hero and the choice after a reload', { skip: SKIP }, () => {
  const res = run(`
    var app = Veto.app;
    function key() { return localStorage.getItem('veto.pageEn'); }
    async function go(hash) { location.hash = '#home'; await sleep(150); location.hash = hash; await sleep(1200); }
    function langOf(sel) { var n = document.querySelector(sel); return n ? n.getAttribute('lang') : null; }
    function textOf(sel) { var n = document.querySelector(sel); return n ? n.textContent : null; }

    if (sessionStorage.getItem('veto.reloaded')) {   // second load: the stored choice applies to the next view
      out = JSON.parse(sessionStorage.getItem('veto.reloaded'));
      out.afterReload = { key: key() };
      await go('#playground:wayline'); out.afterReload.playground = langOf('#view .site');
      await go('#learn:wayline'); out.afterReload.learn = langOf('#view .site');
      return;
    }
    localStorage.removeItem('veto.pageEn');
    app.set({ lang: 'en' });

    var views = {
      playground: { hash: '#playground:wayline', probe: '#view .site' },
      learn: { hash: '#learn:wayline', probe: '#view .site' },
      agent: { hash: '#agent', probe: '#view .ag-page', pick: '.ag-sbtn[data-scene=wayline]' },
      ai: { hash: '#ai:nightreel', probe: '#view .ai-rep' },
      pitch: { hash: '#pitch:3', probe: '#view .pt-site' }
    };
    out.views = {};
    for (var name in views) {
      var cfg = views[name], r = out.views[name] = [];
      await go(cfg.hash);
      if (cfg.pick) { document.querySelector(cfg.pick).click(); await sleep(300); }
      for (var step = 0; step < 3; step++) {
        var btn = document.querySelector('#view [data-act=page-en]');
        if (step) { btn.focus(); btn.click(); await sleep(400); btn = document.querySelector('#view [data-act=page-en]'); }
        r.push({ text: textOf(cfg.probe), lang: name === 'agent' || name === 'ai' ? null : langOf(cfg.probe), key: key(), label: btn && btn.textContent.trim(), pressed: btn && btn.getAttribute('aria-pressed'), focus: !!btn && document.activeElement === btn });
      }
      localStorage.removeItem('veto.pageEn');
    }

    // the default rule: a reader whose Veto speaks Dutch gets the Dutch page in Dutch and the French one in English
    out.rule = {};
    async function look(tag) {
      await go('#playground:wayline'); var w = langOf('#view .site');
      await go('#playground:nightreel'); out.rule[tag] = [w, langOf('#view .site')];
    }
    await look('freshEn');
    app.set({ lang: 'nl' });
    await look('freshNl');
    await go('#home');
    function hero() { return { page: textOf('#hm-xray .layer:not(.veto)'), veto: textOf('#hm-xray .layer.veto') }; }
    out.heroNl = hero();
    app.set({ lang: 'en' }); await sleep(300); out.heroEn = hero();
    app.set({ lang: 'fr' }); await sleep(300); out.heroFr = hero();
    app.set({ lang: 'nl' }); await sleep(300); out.heroBack = hero();
    Veto.sceneEn.set(true);
    await look('pressedEnNl');
    Veto.sceneEn.set(false);
    app.set({ lang: 'en' });
    await look('pressedOriginalEn');

    sessionStorage.setItem('veto.reloaded', JSON.stringify(out));
    out.reloading = true;
    location.hash = '#home';
    location.reload();
    await sleep(5000);
  `, 200000);
  assert.deepEqual(res.errors, []);
  for (const [name, steps] of Object.entries(res.views)) {
    const [first, off, on] = steps;
    assert.equal(first.key, null, name + ': nothing stored for a fresh visitor');
    assert.equal(off.key, '0', name + ': "show the original" is stored');
    assert.equal(on.key, '1', name + ': "read it in English" is stored');
    assert.ok(off.focus && on.focus, name + ': focus stays on the button');
    if (name === 'pitch') assert.deepEqual([first.pressed, off.pressed, on.pressed, first.label], ['true', 'false', 'true', 'Pages in English']);
    else assert.deepEqual([first.label, off.label, on.label], ['Show the original', 'Read it in English', 'Show the original'], name);
    if (first.lang !== null) assert.deepEqual([first.lang, off.lang, on.lang], ['en', 'nl', 'en'], name);
    const probe = name === 'ai' ? /engagement de 12 mois/ : /Nog 2 plaatsen|Reisverzekering/;
    assert.ok(!probe.test(first.text) && probe.test(off.text) && !probe.test(on.text), name + ': English, then the original, then English\n' + JSON.stringify([first.text, off.text].map((t) => t && t.slice(0, 200))));
  }
  assert.deepEqual(res.rule, { freshEn: ['en', 'en'], freshNl: ['nl', 'en'], pressedEnNl: ['en', 'en'], pressedOriginalEn: ['nl', 'fr'] });
  assert.match(res.heroNl.page, /Nog 2 plaatsen aan deze prijs.*page in Dutch|page in Dutch.*Nog 2 plaatsen/);
  assert.match(res.heroEn.page, /Only 2 seats left at this price/);
  assert.doesNotMatch(res.heroEn.page + res.heroEn.veto, /Nog 2|Doorgaan|Reisverzekering|page in/);
  assert.match(res.heroEn.veto, /2 seats left at this price/);
  assert.match(res.heroFr.page, /Only 2 seats left/);
  assert.match(res.heroBack.page, /Nog 2 plaatsen/);
  assert.match(res.heroBack.veto, /Je betaalt echt/);
  assert.deepEqual(res.afterReload, { key: '0', playground: 'nl', learn: 'nl' });
});

// a quote taken from a demo page finds its English in that page's own table, so a new page needs no second translation (no browser)
test('d. quotes from the demo pages get their English line, and nothing else does', () => {
  const ctx = { Veto: {}, console }; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const f of ['data/gloss.js', 'data/scene-en.js', 'app/gloss.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const { gloss, sceneEnData, sceneEnLang } = ctx.Veto;
  const langs = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((n) => n.endsWith('.js') && n !== '_site.js')) {
    const src = fs.readFileSync(path.join(ROOT, 'scenes', f), 'utf8');
    const id = /^ {4}id: '([\w-]+)'/m.exec(src), lang = /\blang: '([a-z]{2})'/.exec(src);
    if (id && lang) langs[id[1]] = lang[1];
  }
  assert.deepEqual(Object.keys(sceneEnLang).sort(), Object.keys(sceneEnData).sort(), 'every table states its language');
  for (const id of Object.keys(sceneEnLang)) assert.equal(sceneEnLang[id], langs[id], 'language of ' + id);
  for (const id of Object.keys(sceneEnData)) {
    for (const [k, en] of Object.entries(sceneEnData[id])) {
      if (k === en || k.includes('{amt}') || !/\p{L}.*\p{L}/u.test(k)) continue;
      assert.ok(gloss.en(k, sceneEnLang[id]), id + ': ' + k);
    }
  }
  assert.equal(gloss.en('Nur noch 3 Abos zu diesem Preis'), sceneEnData.hampelmann['Nur noch 3 Abos zu diesem Preis']);
  // a lone word only in a stated language; English text and unknown text never
  assert.equal(gloss.en('Hilfe', 'de'), 'Help');
  assert.equal(gloss.en('Hilfe'), null);
  assert.equal(gloss.en('Hilfe', 'en'), null);
  assert.equal(gloss.en('Nur noch 3 Abos zu diesem Preis', 'en'), null);
  assert.equal(gloss.en('Nur noch 4 Karten zu diesem Preis', 'de'), null);
});
