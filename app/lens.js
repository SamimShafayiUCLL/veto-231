/* Veto showcase: Screenshot check (#lens). Owner: lens.
   Veto for any app: a game, a shop inside a video app, a native app, a TV screen. There is no web page to read,
   so Veto reads the screenshot: text recognition (Tesseract.js, self-hosted in vendor/ocr/, run in a worker on
   this device), then Veto.ocr.toSnapshot, then the same engine as everywhere else (Veto.analyze).
   The image is never uploaded: it is decoded into a canvas here and handed to a local worker.
   Classic script. Registers { id: 'lens', title: 'Screenshot check', order: 4 } on Veto.views. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  /* Files are found next to this script, so the view works from index.html or any other page. */
  var BASE = (function () {
    try {
      var s = root.document && root.document.currentScript;
      if (s && s.src) return new URL('../', s.src).href;
    } catch (e) { /* fall through */ }
    try { return new URL('./', root.location.href).href; } catch (e) { return ''; }
  })();
  function at(rel) { try { return new URL(rel, BASE).href; } catch (e) { return rel; } }

  var STYLE_ID = 'veto-ln-style';
  var LANGS = ['en', 'nl', 'fr', 'de'];
  // No German language data is bundled (nothing may be fetched at run time), so German text is read with the English reader.
  // German has no reading data of its own here. The Dutch data knows ä, ö and ü and read our German sample word for word; only ß is missing.
  var TESS = { en: 'eng', nl: 'nld', fr: 'fra', de: 'nld' };
  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  var LANG_OWN = { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' };
  var MAX_PIXELS = 6e6;
  var NO_READER = 'The text reader file vendor/ocr/tesseract.min.js could not be loaded.';

  /* Fictional screenshots shipped with the showcase (samples/). */
  var SAMPLES = [
    { id: 'shardfall', file: 'samples/shardfall.webp', name: 'Shardfall Arena', what: 'Game shop: bundles, a countdown', lang: 'en' },
    { id: 'game-store', file: 'samples/game-store.webp', name: 'Tidewild', what: 'Mobile game shop', lang: 'fr' },
    { id: 'wayline', file: 'samples/wayline.webp', name: 'Wayline', what: 'Bus booking with extras', lang: 'nl' },
    { id: 'nightreel', file: 'samples/nightreel.webp', name: 'Nightreel+', what: 'Streaming plans, fine print', lang: 'fr' },
    { id: 'hampelmann', file: 'samples/hampelmann.webp', name: 'Hampelmann', what: 'Workout app, free week', lang: 'de' },
    { id: 'mira', file: 'samples/mira.webp', name: 'Mira', what: 'Companion app chat', lang: 'en' },
    { id: 'parcel', file: 'samples/parcel.webp', name: 'PakketPilot', what: 'Parcel fee page from a text', lang: 'nl' },
    { id: 'morning-ledger', file: 'samples/morning-ledger.webp', name: 'The Morning Ledger', what: 'News site cookie wall', lang: 'en' },
    { id: 'control-bakery', file: 'samples/control-bakery.webp', name: 'Bakkerij Zuurdesem', what: 'Honest shop (control)', lang: 'nl', control: true }
  ];

  /* What a Veto user reads here, in EN / NL / FR. */
  var T = {
    local: ['The image never leaves this device.', 'De afbeelding verlaat dit toestel nooit.', 'L’image ne quitte jamais cet appareil.', 'Das Bild verlässt dieses Gerät nie.'],
    reading: ['Reading the text in the image', 'De tekst in de afbeelding lezen', 'Lecture du texte de l’image', 'Den Text im Bild lesen'],
    'st.core': ['Loading the text reader', 'De tekstlezer laden', 'Chargement du lecteur de texte', 'Den Textleser laden'],
    'st.init': ['Starting the text reader', 'De tekstlezer starten', 'Démarrage du lecteur de texte', 'Den Textleser starten'],
    'st.lang': ['Loading language data', 'Taalgegevens laden', 'Chargement des données de langue', 'Sprachdaten laden'],
    'st.api': ['Preparing', 'Voorbereiden', 'Préparation', 'Vorbereiten'],
    'st.rec': ['Reading the text', 'De tekst lezen', 'Lecture du texte', 'Den Text lesen'],
    'st.rec2': ['Reading the small print', 'De kleine lettertjes lezen', 'Lecture des petits caractères', 'Das Kleingedruckte lesen'],
    'st.veto': ['Veto is checking what it read', 'Veto controleert wat het las', 'Veto vérifie ce qu’il a lu', 'Veto prüft, was es gelesen hat'],
    found: ['What Veto found', 'Wat Veto vond', 'Ce que Veto a trouvé', 'Was Veto gefunden hat'],
    gaps: ['Claim vs fine print', 'Belofte tegenover kleine lettertjes', 'Promesse contre petits caractères', 'Versprechen gegen Kleingedrucktes'],
    claim: ['The screen says', 'Het scherm zegt', 'L’écran dit', 'Der Bildschirm sagt'],
    fine: ['The fine print says', 'De kleine lettertjes zeggen', 'Les petits caractères disent', 'Das Kleingedruckte sagt'],
    ask: ['Ask yourself:', 'Vraag jezelf af:', 'Demandez-vous :', 'Frag dich:'],
    todo: ['What to do:', 'Wat je kunt doen:', 'Que faire :', 'Was du tun kannst:'],
    read: ['As read from the image:', 'Zoals gelezen uit de afbeelding:', 'Tel que lu dans l’image :', 'So aus dem Bild gelesen:'],
    show: ['Show on the image', 'Toon op de afbeelding', 'Voir sur l’image', 'Im Bild zeigen'],
    nobox: ['Veto could not place this on the image.', 'Veto kon dit niet aanduiden op de afbeelding.', 'Veto n’a pas pu le situer sur l’image.', 'Veto konnte das im Bild nicht verorten.'],
    pause: ['Veto would pause here for {s} seconds before you pay. You decide.', 'Veto zou hier {s} seconden pauzeren voor je betaalt. Jij beslist.', 'Veto ferait ici une pause de {s} secondes avant que vous payiez. C’est vous qui décidez.', 'Veto würde hier {s} Sekunden pausieren, bevor du zahlst. Du entscheidest.'],
    ocrWarn: ['Text recognition can misread small or styled text. Check each quote against the image.', 'Tekstherkenning kan kleine of opvallende letters verkeerd lezen. Vergelijk elk citaat met de afbeelding.', 'La reconnaissance de texte peut mal lire les petits caractères ou les polices décorées. Comparez chaque citation avec l’image.', 'Texterkennung kann kleine oder gestaltete Schrift falsch lesen. Vergleiche jedes Zitat mit dem Bild.'],
    noText: ['Veto found almost no text in this image.', 'Veto vond bijna geen tekst in deze afbeelding.', 'Veto n’a presque pas trouvé de texte dans cette image.', 'Veto hat in diesem Bild fast keinen Text gefunden.'],
    trueCost: ['True cost', 'Echte kostprijs', 'Coût réel', 'Echte Kosten'],
    youPay: ['You pay', 'Je betaalt', 'Vous payez', 'Du zahlst'],
    leftover: ['left over', 'over', 'restants', 'übrig'],
    tcHead: ['{units} {unit} = at least {money} in real money', '{units} {unit} = minstens {money} echt geld', '{units} {unit} = au moins {money} en vrai argent', '{units} {unit} = mindestens {money} echtes Geld'],
    tcPlan: ['Cheapest way to get them: {plan}.', 'Goedkoopste manier om ze te krijgen: {plan}.', 'La façon la moins chère de les obtenir : {plan}.', 'So bekommst du sie am günstigsten: {plan}.'],
    tcHeadAbout: ['{units} {unit} = about {money} in real money (not every mix of packs was checked)', '{units} {unit} = ongeveer {money} echt geld (niet elke combinatie van pakketten is nagekeken)', '{units} {unit} = environ {money} en vrai argent (toutes les combinaisons de packs n’ont pas été vérifiées)', '{units} {unit} = etwa {money} echtes Geld (nicht jede Kombination von Paketen wurde geprüft)'],
    tcPlanAbout: ['A way to get them: {plan}. A cheaper mix may exist.', 'Een manier om ze te krijgen: {plan}. Een goedkopere combinatie kan bestaan.', 'Une façon de les obtenir : {plan}. Une combinaison moins chère peut exister.', 'Ein Weg dorthin: {plan}. Eine günstigere Kombination kann es geben.'],
    tcCovered: ['Your balance already covers {units} {unit}: nothing to buy.', 'Je saldo dekt {units} {unit} al: je hoeft niets te kopen.', 'Votre solde couvre déjà {units} {unit} : rien à acheter.', 'Dein Guthaben deckt {units} {unit} bereits: Du musst nichts kaufen.'],
    tcWhole: ['Type a whole number of {unit}.', 'Typ een geheel aantal {unit}.', 'Tapez un nombre entier de {unit}.', 'Gib eine ganze Zahl von {unit} ein.'],
    tcLeft: ['{n} {unit} are left over (worth {money}): the bundles never match the price.', '{n} {unit} blijven over (waarde {money}): de pakketten passen nooit precies bij de prijs.', 'Il reste {n} {unit} (valeur {money}) : les packs ne correspondent jamais au prix.', '{n} {unit} bleiben übrig (Wert {money}): Die Pakete passen nie genau zum Preis.'],
    tcPicked: ['The pack picked for you costs {money} more than that.', 'Het pakket dat voor jou gekozen is, kost {money} meer.', 'Le pack choisi pour vous coûte {money} de plus.', 'Das für dich ausgewählte Paket kostet {money} mehr.'],
    sev: ['', 'low', 'medium', 'high'],
    found1: ['Veto found {n} trick.', 'Veto vond {n} truc.', 'Veto a trouvé {n} piège.', 'Veto hat {n} Trick gefunden.'],
    foundN: ['Veto found {n} tricks.', 'Veto vond {n} trucs.', 'Veto a trouvé {n} pièges.', 'Veto hat {n} Tricks gefunden.'],
    none: ['Veto found no tricks in the text it could read.', 'Veto vond geen trucs in de tekst die het kon lezen.', 'Veto n’a trouvé aucun piège dans le texte qu’il a pu lire.', 'Veto hat im lesbaren Text keine Tricks gefunden.']
  };
  function tr(key, lang, vars) {
    var row = T[key];
    var s = row ? (row[LANGS.indexOf(lang)] || row[0]) : key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }
  function vt(key, lang, fallback) {
    try { if (V.i18n && typeof V.i18n.t === 'function') { var s = V.i18n.t(key, lang); if (s && s !== key) return s; } } catch (e) { /* ignore */ }
    return fallback;
  }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    try { if (V.i18n && typeof V.i18n.pick === 'function') { var r = V.i18n.pick(obj, lang); if (r) return r; } } catch (e) { /* ignore */ }
    return obj[lang] || obj.en || obj.nl || obj.fr || '';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtMs(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return 'n/a';
    if (ms >= 1000) return (ms / 1000).toFixed(1) + ' s';
    if (ms < 0.1) return 'under 0.1 ms';
    return (ms < 10 ? ms.toFixed(1) : Math.round(ms)) + ' ms';
  }
  function fmtMoney(m, lang) {
    if (!m || typeof m.amount !== 'number') return '';
    try { return new Intl.NumberFormat({ en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[lang] || 'en-IE', { style: 'currency', currency: m.currency || 'EUR' }).format(m.amount); }
    catch (e) { return (m.currency || 'EUR') + ' ' + m.amount.toFixed(2); }
  }

  var CSS = [
    '.lens .page-head{padding-bottom:16px}',
    '.lens .ln-drop{border:1px dashed var(--mute);padding:22px 24px 18px;display:grid;gap:10px;justify-items:start}',
    '.lens .ln-drop.over{border-color:var(--act);background:var(--tint)}',
    '.lens .ln-drop p{margin:0}',
    '.lens .ln-file{position:absolute;width:1px;height:1px;opacity:0;overflow:hidden}',
    '.lens .ln-file:focus-visible+label{outline:3px solid var(--act);outline-offset:2px}',
    '.lens .ln-lang{display:grid}',
    '.lens .ln-lang .lbl{font-size:15px;font-weight:600;color:var(--mute)}',
    '.lens .ln-samples{margin-top:26px}',
    '.lens .ln-samples h2{font-size:19px;margin:0 0 10px}',
    '.lens .ln-demo{margin:14px 0 0;color:var(--mute)}',
    '.lens .ln-samples ul{list-style:none;margin:0;padding:0 0 4px;display:flex;flex-wrap:wrap;gap:18px 16px}',
    '.lens .ln-sample{display:grid;gap:2px;width:112px;padding:0;border:0;background:none;color:var(--ink);font:inherit;text-align:start;cursor:pointer}',
    '.lens .ln-sample img{display:block;width:112px;height:84px;object-fit:cover;object-position:center 40%;border:1px solid var(--rule);background:var(--sub);margin-bottom:6px}',
    '.lens .ln-sample .nm{font-size:15px;line-height:1.3}',
    '.lens .ln-sample .wt{font-size:14px;line-height:1.3;color:var(--mute)}',
    '.lens .ln-sample:hover .nm{text-decoration:underline;text-underline-offset:3px}',
    '.lens .ln-sample[aria-pressed=true] img{outline:2px solid var(--ink);outline-offset:2px}',
    '.lens .ln-sample[aria-pressed=true] .nm{font-weight:600}',
    '@media(max-width:640px){.lens .ln-samples ul{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:16px}.lens .ln-samples ul::-webkit-scrollbar{display:none}.lens .ln-samples li{flex:none}.lens .ln-drop{padding:18px 16px 14px}}',
    '.lens .ln-main{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:28px 40px;align-items:start;margin-top:32px;padding-top:28px;border-top:1px solid var(--rule)}',
    '.lens .ln-main.idle{display:block}',
    '.lens .ln-main.idle>.ln-stagewrap{display:none}',
    '@media(max-width:900px){.lens .ln-main{grid-template-columns:minmax(0,1fr)}}',
    '.lens .ln-stage{position:relative;max-height:min(82vh,1000px);overflow:auto;border:1px solid var(--rule);background:var(--sub);overscroll-behavior:contain}',
    '.lens .ln-stage:empty{display:none}',
    '.lens .ln-fig{position:relative;margin:0 auto;line-height:0}',
    '.lens .ln-fig img{display:block;width:100%;height:auto}',
    '.lens .ln-fig svg.ln-ov{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}',
    '.lens .ln-ov .hl{fill:none;stroke:#a4262c;stroke-width:2;vector-effect:non-scaling-stroke}',
    '.lens .ln-ov .hl.red{stroke-width:2.5}',
    '.lens .ln-ov .hl-bg{fill:none;stroke:#fff;stroke-width:5;stroke-opacity:.9;vector-effect:non-scaling-stroke}',
    '.lens .ln-ov .ln-l{fill:none;stroke:#2233c4;stroke-opacity:.75;stroke-width:1;vector-effect:non-scaling-stroke;stroke-dasharray:3 2}',
    '.lens .ln-badges{position:absolute;inset:0;pointer-events:none}',
    '.lens .ln-badge{position:absolute;display:grid;place-items:center;min-width:20px;height:20px;padding:0 4px;border-radius:10px;background:#a4262c;color:#fff;font:600 12px/1 var(--font);transform:translate(-75%,-75%)}',
    '.lens .ln-flash{animation:ln-flash 1.2s ease-out 1}',
    '@keyframes ln-flash{0%,40%{stroke-width:6}100%{stroke-width:2}}',
    '@media(prefers-reduced-motion:reduce){.lens .ln-flash{animation:none}}',
    ':root.calm .lens .ln-flash{animation:none}',
    '.lens .ln-capt[hidden]{display:none}',
    '.lens .ln-capt{display:flex;flex-wrap:wrap;gap:0 24px;align-items:center;margin-top:6px;font-size:15px}',
    '.lens .ln-side h2{font-size:21px;margin:0 0 8px}',
    '.lens .ln-side h3{font-size:17px;margin:22px 0 8px}',
    '.lens .ln-side p{margin:0 0 8px}',
    '.lens .ln-side .verdict{font-size:19px;margin-bottom:4px}',
    '.lens .ln-sum:empty{display:none}',
    '.lens .ln-sum{margin:0 0 14px}',
    '.lens .ln-sum p{margin:0 0 6px}',
    '.lens .ln-sum .verdict{font-size:21px;line-height:1.25;margin-bottom:4px}',
    '.lens .ln-tc{margin:12px 0 10px;padding:10px 14px 10px 16px;background:var(--find-bg)}',
    '.lens .ln-tc .big{font-size:22px;line-height:1.25;font-weight:700;margin-bottom:4px;font-variant-numeric:tabular-nums}',
    '.lens .ln-tc p{margin:0 0 4px}',
    '.lens .ln-calc{display:grid;gap:4px;margin-top:10px;padding-top:10px;border-top:1px solid var(--rule)}',
    '.lens .ln-calc label{font-weight:600}',
    '.lens .ln-calc input{width:9ch;font:inherit;font-variant-numeric:tabular-nums;padding:6px 8px;border:1px solid var(--mute);border-radius:6px;background:var(--bg);color:var(--ink)}',
    '.lens .ln-prog{display:grid;gap:8px;margin:4px 0 0}',
    '.lens .ln-prog .bar{height:4px}',
    '.lens .ln-prog .bar>i{background:var(--act)}',
    '.lens .ln-f p{margin:2px 0 0}',
    '.lens .ln-f .ask{font-style:italic;color:var(--mute)}',
    '.lens .ln-f .q{display:block;margin-top:4px;overflow-wrap:anywhere}',
    '.lens .ln-f .callout{margin:4px 0 8px}',
    '.lens .ln-f .callout.claim{border-color:var(--rule)}',
    '.lens .ln-help{margin:0;padding-left:1.2em}',
    '.lens .ln-raw{margin-top:14px}',
    '.lens .ln-raw pre{max-height:320px;overflow:auto;white-space:pre-wrap;font-size:13px}',
    '.lens .ln-err{color:var(--find);font-weight:600}',
    '.lens .ln-empty{color:var(--mute);margin:0}'
  ].join('\n');

  function injectStyle() {
    if (!root.document || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ------------------------------------------------------------------ the OCR engine, loaded on first use */
  var tessLoading = null;
  function loadTesseract() {
    if (root.Tesseract && typeof root.Tesseract.createWorker === 'function') return Promise.resolve(root.Tesseract);
    if (tessLoading) return tessLoading;
    tessLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = at('vendor/ocr/tesseract.min.js');
      s.async = true;
      s.addEventListener('load', function () { root.Tesseract ? resolve(root.Tesseract) : reject(new Error('The text reader did not start.')); });
      s.addEventListener('error', function () { tessLoading = null; reject(new Error(NO_READER)); });
      document.head.appendChild(s);
    });
    return tessLoading;
  }
  /* SIMD makes recognition faster; older devices get the plain build. */
  function simdOK() {
    try {
      return typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------ image preparation */
  function decode(src) {
    // src: { blob } or { url }. Returns { el: HTMLImageElement, w, h }.
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.decoding = 'async';
      img.addEventListener('load', function () {
        if (!img.naturalWidth || !img.naturalHeight) { reject(new Error('This image is empty.')); return; }
        resolve({ el: img, w: img.naturalWidth, h: img.naturalHeight });
      });
      img.addEventListener('error', function () { reject(new Error('This file could not be opened as an image.')); });
      img.src = src;
    });
  }
  function scaleFor(w, h) {
    var s = 1;
    if (w < 700) s = Math.min(2, 1000 / w);
    if (w * s * h * s > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (w * h));
    if (w * s > 2400) s = 2400 / w;
    return s;
  }
  /* Grey, and light background: the recognizer reads dark text on light best, so dark screens are inverted. */
  function prepare(img, w, h) {
    var s = scaleFor(w, h);
    var cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
    var color = document.createElement('canvas');
    color.width = cw; color.height = ch;
    var g = color.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, cw, ch);
    var data = g.getImageData(0, 0, cw, ch);
    var grey = document.createElement('canvas');
    grey.width = cw; grey.height = ch;
    var gg = grey.getContext('2d');
    var out = gg.createImageData(cw, ch);
    var p = data.data, q = out.data, sum = 0, n = p.length / 4, i, l;
    for (i = 0; i < p.length; i += 4) { l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]; q[i] = q[i + 1] = q[i + 2] = l; q[i + 3] = 255; sum += l; }
    var dark = sum / n < 128;
    if (dark) for (i = 0; i < q.length; i += 4) { q[i] = q[i + 1] = q[i + 2] = 255 - q[i]; }
    gg.putImageData(out, 0, 0);
    return { canvas: grey, rgba: data, scale: s, w: cw, h: ch, dark: dark };
  }

  /* Second pass, for small or low-contrast print (grey fine print on a dark app screen): only the horizontal bands
     where the first pass found no words, each turned into "difference from the local background", which makes any
     text dark on white whatever its colours. Bands are stacked into one canvas so the reader runs once. */
  function wordsOf(res) {
    var out = [];
    ((res && res.data && res.data.blocks) || []).forEach(function (b) {
      (b.paragraphs || []).forEach(function (p) { (p.lines || []).forEach(function (l) { (l.words || []).forEach(function (wd) {
        out.push({ text: wd.text, conf: wd.confidence, bbox: { x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1 } });
      }); }); });
    });
    return out;
  }
  function emptyBands(words, W, H) {
    var cov = new Uint8Array(H), i, y;
    words.forEach(function (w) {
      if (!(w.conf >= 50) || !/[0-9a-zà-ÿ]/i.test(w.text)) return;
      var hh = w.bbox.y1 - w.bbox.y0, a = Math.max(0, Math.floor(w.bbox.y0 - 0.25 * hh)), b = Math.min(H, Math.ceil(w.bbox.y1 + 0.25 * hh));
      for (y = a; y < b; y++) cov[y] = 1;
    });
    var bands = [], start = -1, minH = Math.max(16, Math.round(H * 0.006));
    for (y = 0; y <= H; y++) {
      var free = y < H && !cov[y];
      if (free && start < 0) start = y;
      if (!free && start >= 0) { if (y - start >= minH) bands.push({ y0: Math.max(0, start - 6), y1: Math.min(H, y + 6) }); start = -1; }
    }
    var merged = [];
    for (i = 0; i < bands.length; i++) {
      var last = merged[merged.length - 1];
      if (last && bands[i].y0 <= last.y1 + 4) last.y1 = Math.max(last.y1, bands[i].y1); else merged.push({ y0: bands[i].y0, y1: bands[i].y1 });
    }
    return merged;
  }
  function smallPrintCanvas(rgba, bands) {
    var W = rgba.width, H = rgba.height, d = rgba.data, GAP = 24;
    var r = Math.max(10, Math.min(28, Math.round(W / 40)));
    var total = bands.reduce(function (s, b) { return s + (b.y1 - b.y0) + GAP; }, 0);
    if (!total) return null;
    var c = document.createElement('canvas');
    c.width = W; c.height = total;
    var g = c.getContext('2d');
    var out = g.createImageData(W, total), q = out.data;
    for (var k = 0; k < q.length; k++) q[k] = 255;
    var offY = 0, map = [];
    bands.forEach(function (b) {
      var a0 = Math.max(0, b.y0 - r), a1 = Math.min(H, b.y1 + r), bh = a1 - a0;
      var L = new Float32Array(W * bh), I = new Float64Array((W + 1) * (bh + 1)), x, y;
      for (y = 0; y < bh; y++) for (x = 0; x < W; x++) { var i4 = ((a0 + y) * W + x) * 4; L[y * W + x] = 0.2126 * d[i4] + 0.7152 * d[i4 + 1] + 0.0722 * d[i4 + 2]; }
      for (y = 0; y < bh; y++) { var row = 0; for (x = 0; x < W; x++) { row += L[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
      for (y = b.y0; y < b.y1; y++) {
        var ly = y - a0, y0 = Math.max(0, ly - r), y1 = Math.min(bh, ly + r + 1);
        for (x = 0; x < W; x++) {
          var x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
          var mean = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
          var dev = Math.abs(L[ly * W + x] - mean);
          var v = dev < 6 ? 255 : 255 - Math.min(255, dev * 3.5);
          var o = ((offY + y - b.y0) * W + x) * 4;
          q[o] = q[o + 1] = q[o + 2] = v;
        }
      }
      map.push({ from: offY, to: offY + (b.y1 - b.y0), y0: b.y0 });
      offY += (b.y1 - b.y0) + GAP;
    });
    g.putImageData(out, 0, 0);
    return { canvas: c, map: map };
  }
  function mergeSparse(first, second) {
    var add = [];
    second.forEach(function (w) {
      if (!(w.conf >= 65) || !(/[a-zà-ÿ]{3}/i.test(w.text) || /\d.*\d|€\s?\d|\d\s?€/.test(w.text))) return;
      var hit = first.concat(add).some(function (f) {
        return Math.min(f.bbox.x1, w.bbox.x1) > Math.max(f.bbox.x0, w.bbox.x0) && Math.min(f.bbox.y1, w.bbox.y1) > Math.max(f.bbox.y0, w.bbox.y0);
      });
      if (!hit) add.push(w);
    });
    return first.concat(add);
  }
  function mergeSecond(first, second, map) {
    var add = [];
    second.forEach(function (w) {
      if (!(w.conf >= 70) || !(/[0-9a-zà-ÿ€]/i.test(w.text) || /^[*%:;«»()]{1,2}$/.test(w.text))) return;
      var cy = (w.bbox.y0 + w.bbox.y1) / 2, band = null;
      for (var i = 0; i < map.length; i++) if (cy >= map[i].from && cy < map[i].to) { band = map[i]; break; }
      if (!band) return;
      var dy = band.y0 - band.from;
      var bb = { x0: w.bbox.x0, y0: w.bbox.y0 + dy, x1: w.bbox.x1, y1: w.bbox.y1 + dy };
      var hit = first.some(function (f) {
        return Math.min(f.bbox.x1, bb.x1) > Math.max(f.bbox.x0, bb.x0) && Math.min(f.bbox.y1, bb.y1) > Math.max(f.bbox.y0, bb.y0);
      });
      if (!hit) add.push({ text: w.text, conf: w.conf, bbox: bb });
    });
    return first.concat(add);
  }

  /* Third look, for labels on buttons and price pills ("9,99 €" in white on a green pill): the page read often skips
     them. Veto.ocr.pills finds the coloured shapes no word covers and gives their insides as dark marks on white;
     they are stacked into one canvas, read once as a block of lines, and each word is put back where its shape is. */
  function pillCanvas(ps) {
    var M = 20, GAP = 28, items = ps.map(function (p) {
      var k = Math.max(1, Math.min(3, 90 / p.box.h));
      return { p: p, k: k, w: Math.round(p.box.w * k), h: Math.round(p.box.h * k), y: 0 };
    });
    var W = M * 2 + items.reduce(function (m, i) { return Math.max(m, i.w); }, 0);
    var H = M + items.reduce(function (sum, i) { return sum + i.h + GAP; }, 0);
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    var y = M;
    items.forEach(function (i) {
      var tc = document.createElement('canvas');
      tc.width = i.p.ink.width; tc.height = i.p.ink.height;
      tc.getContext('2d').putImageData(new ImageData(i.p.ink.data, i.p.ink.width, i.p.ink.height), 0, 0);
      g.drawImage(tc, M, y, i.w, i.h);
      i.y = y; i.x = M;
      y += i.h + GAP;
    });
    return { canvas: c, items: items };
  }
  function mergePills(first, read, items) {
    var add = [];
    read.forEach(function (w) {
      if (!(w.conf >= 60) || !/[0-9a-zà-ÿ]|^[€$£]$/i.test(w.text)) return;
      var cy = (w.bbox.y0 + w.bbox.y1) / 2, it = null;
      for (var i = 0; i < items.length; i++) if (cy >= items[i].y && cy < items[i].y + items[i].h) { it = items[i]; break; }
      if (!it) return;
      var b = it.p.box, k = it.k;
      add.push({ text: w.text, conf: w.conf, bbox: {
        x0: b.x + Math.max(0, (w.bbox.x0 - it.x) / k), y0: b.y + Math.max(0, (w.bbox.y0 - it.y) / k),
        x1: b.x + Math.min(b.w, (w.bbox.x1 - it.x) / k), y1: b.y + Math.min(b.h, (w.bbox.y1 - it.y) / k) } });
    });
    return first.concat(add);
  }
  function pillPass(w, prepared, all, t, t1) {
    var ps = V.ocr && typeof V.ocr.pills === 'function' ? V.ocr.pills(prepared.rgba, all) : [];
    if (!ps.length) { t.ocr = performance.now() - t1; return all; }
    var pc = pillCanvas(ps);
    return w.setParameters({ tessedit_pageseg_mode: '6' }).then(function () {
      return w.recognize(pc.canvas, {}, { blocks: true, text: false });
    }).then(function (res3) {
      return w.setParameters({ tessedit_pageseg_mode: '3' }).then(function () {
        t.ocr = performance.now() - t1;
        var out = mergePills(all, wordsOf(res3), pc.items);
        t.pills = ps.length;
        t.pillWords = out.length - all.length;
        return out;
      });
    });
  }

  /* ------------------------------------------------------------------ pixel pass: checkboxes and filled buttons */
  function px(rgba, x, y) {
    var i = ((y | 0) * rgba.width + (x | 0)) * 4, d = rgba.data;
    return [d[i], d[i + 1], d[i + 2]];
  }
  function dist(a, b) { var r = a[0] - b[0], g = a[1] - b[1], c = a[2] - b[2]; return Math.sqrt(r * r + g * g + c * c); }
  function medianColor(cols) {
    if (!cols.length) return [255, 255, 255];
    var ch = [0, 1, 2].map(function (k) { var a = cols.map(function (c) { return c[k]; }).sort(function (x, y) { return x - y; }); return a[a.length >> 1]; });
    return ch;
  }
  function ringSamples(rgba, x0, y0, x1, y1, step) {
    var W = rgba.width, H = rgba.height, out = [], x, y;
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(W - 1, Math.round(x1)); y1 = Math.min(H - 1, Math.round(y1));
    if (x1 <= x0 || y1 <= y0) return out;
    for (x = x0; x <= x1; x += step) { out.push(px(rgba, x, y0)); out.push(px(rgba, x, y1)); }
    for (y = y0; y <= y1; y += step) { out.push(px(rgba, x0, y)); out.push(px(rgba, x1, y)); }
    return out;
  }
  function findCheckbox(rgba, line) {
    var b = line.box, h = Math.max(8, line.height);
    var W = rgba.width, H = rgba.height;
    var wx0 = Math.max(0, Math.round(b.x - 3.2 * h)), wx1 = Math.max(0, Math.round(b.x - 0.15 * h));
    var wy0 = Math.max(0, Math.round(b.y - 0.9 * h)), wy1 = Math.min(H - 1, Math.round(b.y + 1.9 * h));
    var ww = wx1 - wx0, wh = wy1 - wy0;
    if (ww < 0.6 * h || wh < 0.6 * h) return null;
    var bg = medianColor(ringSamples(rgba, wx0, wy0, wx1, wy1, 2));
    var mask = new Uint8Array(ww * wh), x, y;
    for (y = 0; y < wh; y++) for (x = 0; x < ww; x++) if (dist(px(rgba, wx0 + x, wy0 + y), bg) > 70) mask[y * ww + x] = 1;
    // connected components (4-neighbour), keep the most box-like one
    var seen = new Uint8Array(ww * wh), best = null, stack = [];
    for (var start = 0; start < mask.length; start++) {
      if (!mask[start] || seen[start]) continue;
      var minx = ww, miny = wh, maxx = 0, maxy = 0, count = 0;
      stack.length = 0; stack.push(start); seen[start] = 1;
      while (stack.length) {
        var k = stack.pop(), kx = k % ww, ky = (k / ww) | 0;
        count++;
        if (kx < minx) minx = kx; if (kx > maxx) maxx = kx; if (ky < miny) miny = ky; if (ky > maxy) maxy = ky;
        if (kx > 0 && mask[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; stack.push(k - 1); }
        if (kx < ww - 1 && mask[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; stack.push(k + 1); }
        if (ky > 0 && mask[k - ww] && !seen[k - ww]) { seen[k - ww] = 1; stack.push(k - ww); }
        if (ky < wh - 1 && mask[k + ww] && !seen[k + ww]) { seen[k + ww] = 1; stack.push(k + ww); }
      }
      var bw = maxx - minx + 1, bh = maxy - miny + 1;
      var size = Math.max(bw, bh), aspect = bw / bh;
      if (aspect < 0.75 || aspect > 1.33 || size < 0.55 * h || size > 2.1 * h) continue;
      if (minx === 0 || miny === 0 || maxx === ww - 1 || maxy === wh - 1) continue;   // touches the window: part of something bigger
      var cand = { x: wx0 + minx, y: wy0 + miny, w: bw, h: bh, count: count };
      if (!best || cand.x > best.x) best = cand;   // the one nearest to the label
    }
    if (!best) return null;
    // Look inside the shape: an outline is hollow (unticked), a filled or ticked box is not.
    var inner = 0, innerN = 0, ring = 0, ringN = 0, corner = 0, cornerN = 0;
    var ix0 = best.x + best.w * 0.25, ix1 = best.x + best.w * 0.75, iy0 = best.y + best.h * 0.25, iy1 = best.y + best.h * 0.75;
    var cs = Math.max(1, Math.round(best.w * 0.14));
    for (y = best.y; y < best.y + best.h; y++) for (x = best.x; x < best.x + best.w; x++) {
      var ink = dist(px(rgba, x, y), bg) > 70 ? 1 : 0;
      var edge = x < best.x + best.w * 0.15 || x >= best.x + best.w * 0.85 || y < best.y + best.h * 0.15 || y >= best.y + best.h * 0.85;
      if (x >= ix0 && x < ix1 && y >= iy0 && y < iy1) { inner += ink; innerN++; }
      if (edge) { ring += ink; ringN++; }
      if ((x < best.x + cs || x >= best.x + best.w - cs) && (y < best.y + cs || y >= best.y + best.h - cs)) { corner += ink; cornerN++; }
    }
    var innerR = inner / Math.max(1, innerN), ringR = ring / Math.max(1, ringN), cornerR = corner / Math.max(1, cornerN);
    if (ringR < 0.35) return null;                     // a loose icon or a tick without a box
    var round = cornerR < 0.25;
    var checked = innerR > 0.35;
    if (!checked && innerR > 0.12) return null;        // something drawn inside, but not a tick box
    return { kind: round ? 'radio' : 'checkbox', box: { x: best.x, y: best.y, w: best.w, h: best.h }, checked: checked };
  }
  function findFill(rgba, line) {
    var b = line.box, h = Math.max(8, line.height), W = rgba.width, H = rgba.height;
    var pad = Math.max(3, Math.round(0.35 * h));
    var near = ringSamples(rgba, b.x - pad, b.y - pad, b.x + b.w + pad, b.y + b.h + pad, 3);
    if (near.length < 8) return null;
    var c = medianColor(near);
    var uniform = near.filter(function (s) { return dist(s, c) < 28; }).length / near.length;
    if (uniform < 0.85) return null;
    var cx = Math.round(b.x + b.w / 2), cy = Math.round(b.y + b.h / 2);
    var same = function (x, y) { return dist(px(rgba, x, y), c) < 34; };
    var top = b.y - pad, bottom = b.y + b.h + pad, left = b.x - pad, right = b.x + b.w + pad;
    var limitV = 2.6 * h, limitH = W;
    while (top > 0 && same(cx, top - 1) && (b.y - top) < limitV) top--;
    while (bottom < H - 1 && same(cx, bottom + 1) && (bottom - b.y - b.h) < limitV) bottom++;
    var ry = Math.max(0, Math.round(b.y - pad / 2));
    while (left > 0 && same(left - 1, ry) && (b.x - left) < limitH) left--;
    while (right < W - 1 && same(right + 1, ry) && (right - b.x - b.w) < limitH) right++;
    var fh = bottom - top, fw = right - left;
    if (fh > 4 * h || fh < 1.3 * h || fw > 0.97 * W) return null;
    if ((b.y - top) >= limitV || (bottom - b.y - b.h) >= limitV) return null;
    // The shape must stand out from what is around it.
    var outside = ringSamples(rgba, left - 4, top - 4, right + 4, bottom + 4, 4);
    if (!outside.length) return null;
    var oc = medianColor(outside);
    if (dist(oc, c) < 45) return null;
    return { kind: 'fill', box: { x: left, y: top, w: fw, h: fh } };
  }
  function midText(box, line, words) {
    var h = Math.max(8, line.height);
    return words.some(function (w) {
      var wb = w.bbox, ov = Math.min(wb.y1, box.y + box.h) - Math.max(wb.y0, box.y);
      if (ov < 0.5 * Math.min(box.h, wb.y1 - wb.y0)) return false;
      return wb.x1 > box.x - 1.2 * h && wb.x0 < box.x;     // ends just before the box, or runs into it
    });
  }
  function pixelPass(rgba, words, scale) {
    var out = [];
    if (!V.ocr || typeof V.ocr.lines !== 'function') return out;
    var lines = V.ocr.lines(words);
    lines.forEach(function (l) {
      try {
        var cb = findCheckbox(rgba, l);
        // A tick box starts its row. A word just to its left on the same row means the "box" is a letter of a
        // styled heading ("Royal Starter Pack" in a game shop), not a control.
        if (cb && midText(cb.box, l, words)) cb = null;
        if (cb) out.push(cb);
        var f = findFill(rgba, l);
        if (f) out.push(f);
      } catch (e) { /* a pixel hint is optional */ }
    });
    // back to image pixels
    return out.map(function (c) {
      var o = { kind: c.kind, box: { x: c.box.x / scale, y: c.box.y / scale, w: c.box.w / scale, h: c.box.h / scale } };
      if (c.checked !== undefined) o.checked = c.checked;
      return o;
    });
  }

  /* ------------------------------------------------------------------ the view */
  function mount(el, app) {
    app = app || {};
    var settings = app.settings || {};
    var icon = function (n, l) { try { return (app.icon || V.icon || function () { return ''; })(n, l) || ''; } catch (e) { return ''; } };
    injectStyle();

    var alive = true;
    var lang = LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en';
    var state = {
      textLang: 'auto', sampleId: null, running: false, token: 0,
      img: null, objectUrl: null, name: '', snapshot: null, report: null, marks: [],
      times: null, showMarks: true, showLines: false, worker: null, workerLangs: '', error: ''
    };
    var cleanups = [];
    function on(t, type, fn, opt) { t.addEventListener(type, fn, opt); cleanups.push(function () { t.removeEventListener(type, fn, opt); }); }

    var fileOK = root.location && root.location.protocol !== 'file:';
    var touch = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches);

    el.innerHTML =
      '<div class="wrap lens">' +
        '<header class="page-head">' +
          '<h1>Check a screenshot from any app</h1>' +
          '<p class="lede">Games, apps and TV screens have no web page Veto can read. Give it a screenshot: Veto reads the text on this device and marks the tricks on your image.</p>' +
        '</header>' +
        '<div class="ln-drop" data-drop>' +
          '<p>' + (touch ? 'Choose a screenshot, or take a photo of another screen.' : 'Drop an image here, paste one with Ctrl+V, or choose one. PNG, JPEG or WebP, from any screen.') + '</p>' +
          '<div class="row">' +
            '<input class="ln-file" type="file" accept="image/*" id="ln-file">' +
            '<label for="ln-file" class="btn">Choose a screenshot</label>' +
            (touch ? '<input class="ln-file" type="file" accept="image/*" capture="environment" id="ln-cam">' +
              '<label for="ln-cam" class="btn secondary">Photo of a screen</label>' : '') +
          '</div>' +
          '<p class="small" id="ln-share-hint" hidden></p>' +
          '<div class="ln-lang" data-veto-ignore><span class="lbl" id="ln-lbl-lang">Text in the image</span>' +
            '<div class="choice" role="group" aria-labelledby="ln-lbl-lang" data-ctl="tl">' +
              '<button type="button" data-v="auto">Auto</button>' +
              LANGS.map(function (l) { return '<button type="button" data-v="' + l + '" lang="' + l + '">' + LANG_OWN[l] + '</button>'; }).join('') +
            '</div>' +
            '<span class="small ln-lang-note"></span>' +
            '<p class="ln-again" hidden><button type="button" class="link" data-act="again">Read it again</button></p>' +
          '</div>' +
          (fileOK ? '' : '<p class="ln-err">This copy is opened from a file. Browsers do not allow the text reader to start a worker from a file, so the screenshot check needs the folder served over http, for example with <code>python -m http.server</code> in the showcase folder.</p>') +
        '</div>' +
        '<div class="ln-samples"><h2>Or try a fictional screenshot</h2><ul></ul>' +
          '<p class="small ln-demo">Showing Veto on a phone? Open the <a href="' + esc(at('demo/game.html')) + '" target="_blank" rel="noopener">fictional game Shardfall Arena</a>, take a screenshot with the phone’s buttons and share it to Veto.</p></div>' +
        '<div class="ln-main idle">' +
          '<div class="ln-stagewrap">' +
            '<div class="ln-sum" data-veto-ignore></div>' +
            '<div class="ln-stage" tabindex="-1" aria-label="Your image with Veto’s marks"></div>' +
            '<div class="ln-capt" data-veto-ignore hidden>' +
              '<label class="check"><input type="checkbox" data-ctl="marks" checked> Veto’s marks</label>' +
              '<label class="check"><input type="checkbox" data-ctl="lines"> Every line Veto read</label>' +
              '<button type="button" class="link" data-act="clear">Clear</button>' +
            '</div>' +
          '</div>' +
          '<aside class="ln-side" aria-label="What Veto found" data-veto-ignore>' +
            '<h2>What Veto read</h2>' +
            '<div class="ln-live sr" aria-live="polite" aria-atomic="true"></div>' +
            '<div class="ln-body"><p class="ln-empty">Pick a screenshot to start. The first time, the text reader loads from this site’s own files (about 3 MB, plus 1 to 3 MB per language).</p></div>' +
          '</aside>' +
        '</div>' +
      '</div>';

    var $ = function (s) { return el.querySelector(s); };
    var sumEl = $('.ln-sum'), stageEl = $('.ln-stage'), captEl = $('.ln-capt'), liveEl = $('.ln-live'), bodyEl = $('.ln-body'), dropEl = $('[data-drop]');
    var listEl = $('.ln-samples ul'), langNote = $('.ln-lang-note'), mainEl = $('.ln-main');

    listEl.innerHTML = SAMPLES.map(function (s) {
      return '<li><button type="button" class="ln-sample" data-sample="' + esc(s.id) + '" aria-pressed="false">' +
        '<img src="' + esc(at(s.file)) + '" alt="" width="112" height="84" decoding="async">' +
        '<span class="nm">' + esc(s.name) + '</span><span class="wt">' + esc(s.what) + ', in ' + esc(LANG_NAME[s.lang] || s.lang) + '</span></button></li>';
    }).join('');

    function langsFor() {
      var l = state.textLang;
      if (l === 'auto') {
        var s = state.sampleId && SAMPLES.filter(function (x) { return x.id === state.sampleId; })[0];
        l = s ? s.lang : lang;
      }
      var set = ['eng'];
      if (TESS[l] && TESS[l] !== 'eng') set.unshift(TESS[l]);
      return set.join('+');
    }
    function syncControls() {
      Array.prototype.forEach.call(el.querySelectorAll('[data-ctl=tl] button'), function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === state.textLang));
      });
      Array.prototype.forEach.call(listEl.querySelectorAll('.ln-sample'), function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-sample') === state.sampleId));
      });
      var german = state.textLang === 'de' || (state.textLang === 'auto' && (state.sampleId ? (SAMPLES.filter(function (x) { return x.id === state.sampleId; })[0] || {}).lang : lang) === 'de');
      var names = langsFor().split('+').map(function (c) { return { eng: 'English', nld: german ? 'German' : 'Dutch', fra: 'French' }[c]; });
      langNote.textContent = 'Reads ' + names.join(' and ') + (state.textLang === 'auto' ? ' (your Veto language, or the sample’s, plus English).' : '.') +
        (german ? ' German is read with the Dutch letter data, which has ä, ö and ü but not ß.' : '');
      // a result on screen was read with another choice: offer to read the same image again
      var again = el.querySelector('.ln-again');
      if (again) again.hidden = !(state.img && !state.running && state.readLangs && state.readLangs !== langsFor());
    }

    /* ----- worker ----- */
    var progressCb = null;
    // job = the token of the scan that asked: a worker that finishes starting after a newer scan or Clear began is thrown away,
    // so it can never replace the newer worker or keep running after the view moved on.
    function getWorker(langs, job) {
      var stale = function () { return !alive || (job != null && job !== state.token); };
      if (state.worker && state.workerLangs === langs) return Promise.resolve(state.worker);
      if (state.worker) {
        var w = state.worker;
        return w.reinitialize(langs).then(function () {
          if (stale() || state.worker !== w) throw new Error('stopped');
          state.workerLangs = langs; return w;
        });
      }
      return loadTesseract().then(function (Tesseract) {
        return Tesseract.createWorker(langs, 1, {
          workerPath: at('vendor/ocr/worker.min.js'),
          corePath: at('vendor/ocr/' + (simdOK() ? 'tesseract-core-simd-lstm.js' : 'tesseract-core-lstm.js')),
          langPath: at('vendor/ocr/lang'),
          workerBlobURL: false,   // a real file URL, so the worker loads its .wasm from vendor/ocr/
          cacheMethod: 'none',    // nothing stored in IndexedDB
          gzip: false,            // files are named *.traineddata (gzip inside is detected by the worker)
          logger: function (m) { if (progressCb) progressCb(m); }
        });
      }).then(function (w) {
        if (stale() || state.worker) { try { w.terminate(); } catch (e) { /* gone */ } throw new Error('stopped'); }
        state.worker = w; state.workerLangs = langs;
        return w;
      });
    }
    function killWorker() {
      if (state.worker) { try { state.worker.terminate(); } catch (e) { /* ignore */ } }
      state.worker = null; state.workerLangs = '';
    }

    /* ----- progress ----- */
    var STATUS = {
      'loading tesseract core': 'st.core', 'initializing tesseract': 'st.init', 'loading language traineddata': 'st.lang',
      'loading language traineddata (from cache)': 'st.lang', 'initializing api': 'st.api', 'recognizing text': 'st.rec'
    };
    var lastAnnounce = '';
    function showProgress(key, p) {
      var label = tr(key, lang);
      var pct = typeof p === 'number' ? Math.max(0, Math.min(100, Math.round(p * 100))) : null;
      mainEl.classList.remove('idle');
      sumEl.innerHTML = '';
      bodyEl.innerHTML = '<div class="ln-prog"><p>' + esc(label) + (pct != null ? ', ' + pct + '%' : '') + '.</p>' +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"' + (pct != null ? ' aria-valuenow="' + pct + '"' : '') + ' aria-label="' + esc(label) + '">' +
        '<i style="width:' + (pct != null ? pct : 8) + '%"></i></div>' +
        '<p class="src">' + esc(tr('local', lang)) + '</p></div>';
      if (label !== lastAnnounce) { lastAnnounce = label; liveEl.textContent = label + '…'; }
    }

    /* ----- run ----- */
    function revoke() { if (state.objectUrl) { try { URL.revokeObjectURL(state.objectUrl); } catch (e) { /* ignore */ } state.objectUrl = null; } }

    function run(src, name, isObjectUrl) {
      if (!fileOK) { showError('The screenshot check needs the showcase served over http (see the note on the left).'); return; }
      var token = ++state.token;
      state.readLangs = langsFor();
      if (state.running) killWorker();   // a newer image wins; recognition cannot be cancelled otherwise
      state.running = true;
      state.report = null; state.snapshot = null; state.marks = []; state.error = '';
      if (isObjectUrl) { revoke(); state.objectUrl = src; }
      state.name = name;
      captEl.hidden = true;
      stageEl.innerHTML = '';
      showProgress('reading');
      syncControls();
      V.showResult(mainEl, { focus: false });   // the image and the progress line
      var t = { load: 0, ocr: 0, snap: 0, analyse: 0 }, prepared, words, t0, pass = 1;
      var stillMine = function () { return alive && token === state.token; };

      decode(src).then(function (img) {
        if (!stillMine()) return null;
        state.img = img;
        renderStage();
        prepared = prepare(img.el, img.w, img.h);
        var langs = langsFor();
        progressCb = function (m) {
          if (!stillMine()) return;
          var k = STATUS[m.status];
          if (k === 'st.rec' && pass === 2) k = 'st.rec2';
          if (k) showProgress(k, m.progress);
        };
        t0 = performance.now();
        return getWorker(langs, token).then(function (w) {
          t.load = performance.now() - t0;
          if (!stillMine()) return null;
          var t1;
          return w.setParameters({ tessedit_pageseg_mode: '3', preserve_interword_spaces: '0' }).then(function () {
            t1 = performance.now();
            pass = 1;
            return w.recognize(prepared.canvas, {}, { blocks: true, text: false });
          }).then(function (res) {
            if (!stillMine()) return null;
            var first = wordsOf(res);
            var bands = emptyBands(first, prepared.w, prepared.h);
            var area = bands.reduce(function (sum, b) { return sum + (b.y1 - b.y0); }, 0) / prepared.h;
            if (area < 0.25) return { first: first, bands: bands, area: area };
            // App and game screens scatter short labels over tiles and pictures ("12,500 V-Bucks", "€89.99"); the
            // page-layout mode skips many of them. When a quarter or more of the image came back empty, read it once
            // more as sparse text and keep the confident words the first read did not have.
            t.sparse = true;
            return w.setParameters({ tessedit_pageseg_mode: '11' }).then(function () {
              return w.recognize(prepared.canvas, {}, { blocks: true, text: false });
            }).then(function (res2) {
              return w.setParameters({ tessedit_pageseg_mode: '3' }).then(function () {
                if (!stillMine()) return null;
                var all = mergeSparse(first, wordsOf(res2));
                t.sparseAdded = all.length - first.length;
                var b2 = emptyBands(all, prepared.w, prepared.h);
                return { first: all, bands: b2, area: b2.reduce(function (sum, b) { return sum + (b.y1 - b.y0); }, 0) / prepared.h };
              });
            });
          }).then(function (o) {
            if (!o) return null;
            var first = o.first, bands = o.bands, area = o.area;
            t.bands = bands.length;
            if (!bands.length || area < 0.04) { t.ocr = performance.now() - t1; return first; }
            var sp = smallPrintCanvas(prepared.rgba, bands);
            if (!sp) { t.ocr = performance.now() - t1; return first; }
            pass = 2;
            t.second = area;
            return w.recognize(sp.canvas, {}, { blocks: true, text: false }).then(function (res2) {
              t.ocr = performance.now() - t1;
              var all = mergeSecond(first, wordsOf(res2), sp.map);
              t.added = all.length - first.length;
              return all;
            });
          }).then(function (all) {
            if (!all || !stillMine()) return null;
            return pillPass(w, prepared, all, t, t1);
          });
        });
      }).then(function (scaledWords) {
        if (!scaledWords || !stillMine()) return;
        showProgress('st.veto');
        var s = prepared.scale;
        words = scaledWords.map(function (w) { return { text: w.text, conf: w.conf, bbox: { x0: w.bbox.x0 / s, y0: w.bbox.y0 / s, x1: w.bbox.x1 / s, y1: w.bbox.y1 / s } }; });
        var ta = performance.now();
        var controls = pixelPass(prepared.rgba, scaledWords, s);
        var snap = V.ocr.toSnapshot(words, { width: state.img.w, height: state.img.h, title: name, controls: controls });
        var tb = performance.now();
        var report = V.analyze(snap, { context: { minor: !!settings.minor } });
        var tc = performance.now();
        t.snap = tb - ta; t.analyse = tc - tb;
        state.snapshot = snap; state.report = report;
        state.marks = V.ocr.marks(report, snap);
        state.times = t; state.words = words.length; state.dark = prepared.dark; state.controls = controls.length;
        if (V.lensKit) V.lensKit.last = { snapshot: snap, report: report, times: t, controls: controls, words: words };
        prepared = null;
        state.running = false;
        renderStage();
        renderPanel(true);
        syncControls();
        V.showResult(sumEl.querySelector('.verdict'), { focus: true });
      }).catch(function (e) {
        if (!stillMine()) return;
        state.running = false;
        if (e && e.message === 'stopped') return;
        killWorker();
        var why = e && e.message ? e.message : String(e);
        // the reader is fetched on first use: without a connection say what to do, not which file failed
        var noReader = why === NO_READER || (root.navigator && root.navigator.onLine === false && !t.ocr);
        showError(noReader ? 'The text reader is not on this device yet. Connect once to download the text reader, then try again.'
          : 'Veto could not read this image: ' + why);
      });
    }

    function showError(msg, onLoad) {
      sumEl.innerHTML = '';
      bodyEl.innerHTML = '<p class="ln-err" role="alert">' + esc(msg) + '</p>' + captionHTML();
      liveEl.textContent = '';
      if (!onLoad) V.showResult(bodyEl.querySelector('.ln-err'), { focus: true });
    }
    // The words that came with a shared image are not part of the picture: show them, and offer to check them.
    function captionHTML() {
      return state.caption ? '<div data-veto-ignore><p class="small">The message that came with the image:</p><p class="q">' + esc(state.caption) + '</p>' +
        '<p><button type="button" class="link" data-act="caption">Check this message</button></p></div>' : '';
    }

    /* ----- stage: image + overlay ----- */
    function renderStage() {
      var img = state.img;
      mainEl.classList.toggle('idle', !img && !state.running);
      if (!img) { stageEl.innerHTML = ''; return; }
      var W = img.w, H = img.h;
      var portrait = H > 1.3 * W;
      var marks = state.marks || [];
      var pad = Math.max(3, Math.round(W * 0.006));
      var rects = '', badges = '', used = {};
      if (state.showLines && state.snapshot) {
        (state.snapshot.ocr.lines || []).forEach(function (l) {
          rects += '<rect class="ln-l" x="' + l.box.x + '" y="' + l.box.y + '" width="' + l.box.w + '" height="' + l.box.h + '"/>';
        });
      }
      if (state.showMarks) {
        marks.forEach(function (m) {
          m.boxes.forEach(function (b, bi) {
            var geo = ' rx="' + pad + '" x="' + (b.x - pad) + '" y="' + (b.y - pad) + '" width="' + (b.w + 2 * pad) + '" height="' + (b.h + 2 * pad) + '"/>';
            rects += '<rect class="hl-bg"' + geo + '<rect class="hl' + (m.red ? ' red' : '') + '" data-m="' + m.n + '"' + geo;
            if (bi === 0) {
              var key = Math.round(b.x / 20) + ':' + Math.round(b.y / 20);
              var k = used[key] = (used[key] || 0) + 1;
              var left = ((b.x - pad) / W * 100), top = ((b.y - pad) / H * 100);
              badges += '<span class="ln-badge' + (m.red ? ' red' : '') + '" style="left:' + left.toFixed(3) + '%;top:' + top.toFixed(3) + '%;margin-left:' + ((k - 1) * 24) + 'px">' + m.n + '</span>';
            }
          });
        });
      }
      stageEl.innerHTML = '<figure class="ln-fig" style="' + (portrait ? 'max-width:min(100%,430px)' : '') + '">' +
        '<img alt="' + esc(state.name || 'Your image') + '" width="' + W + '" height="' + H + '">' +
        '<svg class="ln-ov" data-veto-ignore viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + rects + '</svg>' +
        '<div class="ln-badges" data-veto-ignore aria-hidden="true">' + badges + '</div></figure>';
      stageEl.querySelector('img').src = img.el.src;
      captEl.hidden = !state.snapshot;
    }

    function scrollToMark(n) {
      var r = stageEl.querySelector('rect.hl[data-m="' + n + '"]');
      if (!r) return;
      var fig = stageEl.querySelector('.ln-fig');
      var img = state.img;
      var m = state.marks.filter(function (x) { return x.n === n; })[0];
      if (!fig || !m || !m.boxes.length) return;
      var k = fig.clientWidth / img.w;
      var y = m.boxes[0].y * k;
      stageEl.scrollTo({ top: Math.max(0, y - stageEl.clientHeight / 3), behavior: (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) || settings.calm ? 'auto' : 'smooth' });
      try { stageEl.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
      Array.prototype.forEach.call(stageEl.querySelectorAll('rect.hl[data-m="' + n + '"]'), function (x) {
        x.classList.remove('ln-flash'); void x.getBoundingClientRect(); x.classList.add('ln-flash');
      });
    }

    /* ----- panel ----- */
    // an image with another language or hardly any text on it: "could not judge", in the ink colour, never the green line
    function unreadOf(r) { return r && r.unread && !(r.findings || []).length && !(r.truthGaps || []).length && V.UNREAD ? V.UNREAD[r.unread.why] : null; }
    function verdictHTML(report) {
      var un = unreadOf(report);
      if (un) return '<p class="verdict">' + esc(pick(un.title, lang)) + '</p>';
      var a = report.decision && report.decision.action || 'allow';
      var word = vt('card.verdict.' + a, lang, { allow: 'Nothing is pushing you here', flag: 'Look before you click', pause: 'Several tricks at once: slow down', block: 'Stopped' }[a]);
      return '<p class="verdict ' + (a === 'allow' ? 'good' : 'bad') + '">' + esc(word) + '</p>';
    }
    function fmtNum(n) {
      try { return new Intl.NumberFormat({ en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[lang] || 'en-IE').format(n); } catch (e) { return String(n); }
    }
    /* Game money in euros: what the item takes at the least, the cheapest mix of packs, what is left over. */
    /* Game money in euros: what the item takes at the least, the cheapest mix of packs, what is left over.
       A box under it recalculates for any amount the person types (Veto.util.trueCostFor, same engine). */
    function tcLines(tc, unit) {
      if (!tc) return '<p>' + esc(vt('card.calcNone', lang, 'Veto cannot reach that amount with the packs on this image.')) + '</p>';
      // a balance that already covers the item, and a plan that is "about" the cheapest (the engine could not check every mix), are said as such
      if (tc.covered) return '<p class="big">' + esc(tr('tcCovered', lang, { units: fmtNum(tc.units), unit: unit })) + '</p>';
      var h = '<p class="big">' + esc(tr(tc.approx ? 'tcHeadAbout' : 'tcHead', lang, { units: fmtNum(tc.units), unit: unit, money: fmtMoney(tc.spend, lang) })) + '</p>';
      if (tc.plan && tc.plan.length) {
        var plan = tc.plan.map(function (p) { return (p.count > 1 ? p.count + ' × ' : '') + fmtNum(p.units) + ' ' + unit; }).join(' + ');
        h += '<p>' + esc(tr(tc.approx ? 'tcPlanAbout' : 'tcPlan', lang, { plan: plan + ' = ' + fmtMoney(tc.spend, lang) })) + '</p>';
      }
      if (tc.leftoverUnits > 0 && tc.leftoverValue) h += '<p>' + esc(tr('tcLeft', lang, { n: fmtNum(tc.leftoverUnits), unit: unit, money: fmtMoney(tc.leftoverValue, lang) })) + '</p>';
      if (tc.picked && tc.picked.covers && !tc.picked.cheapest && tc.picked.overpay && tc.picked.overpay.amount > 0) h += '<p>' + esc(tr('tcPicked', lang, { money: fmtMoney(tc.picked.overpay, lang) })) + '</p>';
      return h;
    }
    function calcFor(r, units) {
      var tc = r.trueCost, gm = r.gameMoney, U = V.util;
      // the engine's own result, whole (approx, covered, picked ... all stay); another amount is worked out in the currency the report chose
      if (tc && tc.item && tc.item.units === units) return Object.assign({ units: units }, tc);
      if (!gm || !U || typeof U.trueCostFor !== 'function') return null;
      return U.trueCostFor(gm.bundles, units, gm.balance || 0, { currency: gm.currency });
    }
    function trueCostHTML(r) {
      var tc = r.trueCost, gm = r.gameMoney;
      if (!(tc && tc.spend) && !(gm && gm.bundles && gm.bundles.length)) return '';
      var unit = (tc && tc.unit) || gm.unit;
      var start = tc && tc.item && tc.item.units ? tc.item.units : null;
      var h = '<div class="ln-tc"><h3 class="sr">' + esc(tr('trueCost', lang)) + '</h3>';
      h += '<div class="ln-tc-out" aria-live="polite">' + (start ? tcLines(calcFor(r, start), unit) : '') + '</div>';
      if (gm && gm.bundles && gm.bundles.length) {
        h += '<div class="ln-calc"><label for="ln-calc-n">' + esc(vt('card.calcAsk', lang, 'How many {unit} do you need?').split('{unit}').join(unit)) + '</label>' +
          '<span class="row"><input id="ln-calc-n" type="number" inputmode="numeric" min="1" step="1" value="' + (start || '') + '"> ' + esc(unit) + '</span>' +
          '<span class="small">' + esc(vt('card.calcHint', lang, 'Type the price in {unit} of what you want.').split('{unit}').join(unit)) + '</span></div>';
      }
      return h + '</div>';
    }
    function bindCalc(r) {
      var inp = sumEl.querySelector('#ln-calc-n'), out = sumEl.querySelector('.ln-tc-out');
      if (!inp || !out) return;
      var unit = (r.trueCost && r.trueCost.unit) || (r.gameMoney && r.gameMoney.unit) || '';
      inp.addEventListener('input', function () {
        // whole units only: 1.5 is asked again, not rounded into another amount
        var raw = Number(inp.value), n = Math.floor(raw) === raw && raw > 0 ? raw : 0;
        out.innerHTML = n > 0 ? tcLines(calcFor(r, n), unit) : (inp.value !== '' && raw > 0 ? '<p>' + esc(tr('tcWhole', lang, { unit: unit })) + '</p>' : '');
      });
    }
    function quoteHTML(q, terms) {
      // a quote from a shipped sample page gets its English gloss; text read from the person's own image is never glossed
      return V.gloss ? V.gloss.block(q, '', 'q') : '<span class="q">' + esc(q) + '</span>';
    }
    function renderPanel(announce) {
      var r = state.report, snap = state.snapshot;
      if (!r || !snap) return;
      var nF = r.findings.length;
      /* The answer first, above the image: the verdict, how many tricks, what the game money costs in euros,
         the pause. On a phone this is what the person sees right after sharing a screenshot. */
      var sum = verdictHTML(r);
      var nAll = nF + (r.truthGaps ? r.truthGaps.length : 0);
      var un = unreadOf(r);
      sum += '<p>' + esc(un ? pick(un.page, lang) : nAll ? tr(nAll === 1 ? 'found1' : 'foundN', lang, { n: nAll }) : tr('none', lang)) + '</p>';
      if (nAll && r.unread && r.unread.why === 'language') sum += '<p class="small">' + esc(pick(V.UNREAD.more, lang)) + '</p>';
      var t = state.times || {};
      if (!un && snap.text.length < 20) sum += '<p class="ln-err">' + esc(tr('noText', lang)) + '</p>';
      sum += trueCostHTML(r);
      if (r.decision && r.decision.action === 'pause' && r.decision.pauseSeconds) {
        /* the same length the live pause counts down: the engine's wait, at most 20 s under 16 (core/veto-sensor.js pauseSecs) */
        var ps = Math.round(r.decision.pauseSeconds); if (settings.minor && ps > 20) ps = 20;
        sum += '<p>' + esc(tr('pause', lang, { s: ps })) + '</p>';
      }
      sumEl.innerHTML = sum + captionHTML();
      bindCalc(r);
      var h = '';

      if (nF) {
        h += '<h3>' + esc(tr('found', lang)) + '</h3><ol class="found">';
        state.marks.filter(function (m) { return m.kind === 'finding'; }).forEach(function (m, i) {
          var f = r.findings[i];
          h += '<li class="ln-f" value="' + m.n + '"><b>' + esc(pick(f.title, lang)) + '</b>' +
            (f.stake ? ' <span class="small">' + esc(vt('stake.' + f.stake, lang, f.stake)) + '</span>' : '') +
            '<p>' + esc(pick(f.explain, lang)) + '</p>';
          var qs = (f.evidence || []).filter(function (e) { return e && e.quote; }).slice(0, 3);
          if (qs.length) h += '<p class="small">' + esc(tr('read', lang)) + '</p>' + qs.map(function (e) { return quoteHTML(e.quote.length > 220 ? e.quote.slice(0, 217) + '…' : e.quote, e.source !== 'page'); }).join('');
          h += '<p class="ask">' + esc(tr('ask', lang)) + ' ' + esc(pick(f.ask, lang)) + '</p>';
          if (f.todo) h += '<p class="do"><b>' + esc(tr('todo', lang)) + '</b> ' + esc(pick(f.todo, lang)) + '</p>';
          h += m.boxes.length ? '<button type="button" class="link" data-show="' + m.n + '">' + esc(tr('show', lang)) + '</button>'
            : '<p class="small">' + esc(tr('nobox', lang)) + '</p>';
          h += '</li>';
        });
        h += '</ol>';
      }
      if (r.truthGaps && r.truthGaps.length) {
        h += '<h3>' + esc(tr('gaps', lang)) + '</h3><ol class="found">';
        state.marks.filter(function (m) { return m.kind === 'gap'; }).forEach(function (m, i) {
          var g = r.truthGaps[i];
          h += '<li class="ln-f" value="' + m.n + '"><b>' + esc(vt('gap.' + g.kind, lang, g.kind)) + '</b>' +
            '<p>' + esc(pick(g.explain, lang)) + '</p>' +
            '<div class="callout claim"><p class="small">' + esc(tr('claim', lang)) + '</p>' + quoteHTML(g.claim.quote) + '</div>' +
            '<div class="callout"><p class="small">' + esc(tr('fine', lang)) + '</p>' + quoteHTML(g.fact.quote, true) + '</div>' +
            (m.boxes.length ? '<button type="button" class="link" data-show="' + m.n + '">' + esc(tr('show', lang)) + '</button>' : '') + '</li>';
        });
        h += '</ol>';
      }
      var help = (r.decision && r.decision.help) || [];
      // Belgium's lines have texts in the interface file; every other country's desk carries its own note
      function helpNote(x) {
        var n = x.id ? vt('help.' + x.id, lang, '') : '';
        if (!n && x.note) n = typeof x.note === 'string' ? x.note : (x.note[lang] || x.note.en || '');
        return n ? ' <span class="small">' + esc(n) + '</span>' : '';
      }
      if (help.length) {
        h += '<h3>' + esc(vt('card.help', lang, 'Talk to someone')) + '</h3><ul class="ln-help">' + help.map(function (x) {
          return '<li><b>' + esc(x.name) + '</b>: ' + esc(x.contact) + helpNote(x) + '</li>';
        }).join('') + '</ul>';
      }
      h += '<p class="src" style="margin-top:16px">' + esc(tr('ocrWarn', lang)) + ' ' + esc(tr('local', lang)) + '</p>';
      h += '<p class="src">Text recognition ' + fmtMs(t.ocr) + (t.load > 50 ? ' (plus ' + fmtMs(t.load) + ' to start the reader)' : '') +
        (t.sparse ? '; a sparse read for scattered labels added ' + (t.sparseAdded || 0) + ' words' : '') +
        (t.second ? '; a second look at ' + Math.round(t.second * 100) + '% of the image for small print added ' + (t.added || 0) + ' words' : '') +
        (t.pills ? '; a look at ' + t.pills + ' button and price shapes added ' + (t.pillWords || 0) + ' words' : '') +
        '. Veto analysis ' + fmtMs(t.analyse) + ' (reading the layout: ' + fmtMs(t.snap) + '). ' +
        'Read ' + snap.elements.length + ' lines, ' + state.words + ' words, mean confidence ' + snap.ocr.meanConf + '%' + (state.dark ? ', dark screen inverted' : '') + '.</p>';
      h += '<details class="ln-raw"><summary>What the text reader read</summary><pre tabindex="0">' + esc(snap.text) + '</pre>' +
        '<p class="small">' + (snap.url && snap.url.indexOf('https://') === 0 ? 'Address seen on screen: <code>' + esc(snap.url) + '</code>. ' : '') +
        (snap.terms.length ? snap.terms.length + ' block' + (snap.terms.length > 1 ? 's' : '') + ' of small print read as fine print. ' : '') +
        (state.controls ? state.controls + ' tick boxes or filled buttons found in the pixels. ' : '') +
        (snap.ocr.dropped.length ? 'Phone status bar left out.' : '') + '</p></details>';
      bodyEl.innerHTML = h;
      if (announce) {
        var n = nF + (r.truthGaps ? r.truthGaps.length : 0);
        liveEl.textContent = n ? tr(n === 1 ? 'found1' : 'foundN', lang, { n: n }) : tr('none', lang);
      }
    }

    /* ----- inputs ----- */
    function takeFile(file) {
      if (!file) return;
      state.caption = '';
      if (file.type && !/^image\//.test(file.type)) { showError('That file is not an image.'); return; }
      state.sampleId = null;
      syncControls();
      var url;
      try { url = URL.createObjectURL(file); } catch (e) { showError('This browser cannot open the file.'); return; }
      run(url, file.name || 'Your screenshot', true);
    }
    function takeSample(id) {
      var s = SAMPLES.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      state.caption = '';
      state.sampleId = id;
      syncControls();
      revoke();
      run(at(s.file), s.name + ' (fictional)', false);
    }

    Array.prototype.forEach.call(el.querySelectorAll('.ln-file'), function (inp) {
      on(inp, 'change', function () { takeFile(inp.files && inp.files[0]); inp.value = ''; });
    });
    on(listEl, 'click', function (e) {
      var b = e.target.closest && e.target.closest('[data-sample]');
      if (b) takeSample(b.getAttribute('data-sample'));
    });
    on(el.querySelector('[data-ctl=tl]'), 'click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-v]');
      if (!b) return;
      state.textLang = b.getAttribute('data-v');
      syncControls();
    });
    on(dropEl, 'dragover', function (e) { e.preventDefault(); dropEl.classList.add('over'); });
    on(dropEl, 'dragleave', function () { dropEl.classList.remove('over'); });
    on(dropEl, 'drop', function (e) {
      e.preventDefault(); dropEl.classList.remove('over');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      takeFile(f);
    });
    on(document, 'paste', function (e) {
      var tg = e.target;
      if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
      var items = (e.clipboardData && e.clipboardData.items) || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].kind === 'file' && /^image\//.test(items[i].type)) { e.preventDefault(); takeFile(items[i].getAsFile()); return; }
      }
    });
    on(captEl, 'change', function (e) {
      var c = e.target.getAttribute && e.target.getAttribute('data-ctl');
      if (c === 'marks') state.showMarks = e.target.checked;
      if (c === 'lines') state.showLines = e.target.checked;
      renderStage();
    });
    on(captEl, 'click', function (e) {
      var b = e.target.closest && e.target.closest('[data-act=clear]');
      if (!b) return;
      state.token++; state.running = false;
      killWorker();   // Clear stops any recognition still running and frees the worker
      revoke();
      state.img = null; state.snapshot = null; state.report = null; state.marks = []; state.sampleId = null; state.caption = '';
      stageEl.innerHTML = ''; captEl.hidden = true;
      sumEl.innerHTML = '';
      bodyEl.innerHTML = '<p class="ln-empty">Cleared. Nothing was kept.</p>';
      mainEl.classList.add('idle');
      liveEl.textContent = '';
      syncControls();
      // the Clear button has just been hidden: keep the focus on what replaced it
      var gone = bodyEl.querySelector('.ln-empty');
      gone.setAttribute('tabindex', '-1'); gone.focus();
    });
    // cancelled on the whole page while this view is open: a file dropped beside the box must not leave the site
    on(root, 'dragover', function (e) { e.preventDefault(); });
    on(root, 'drop', function (e) { e.preventDefault(); });
    on(el.querySelector('[data-act=again]'), 'click', function () {
      if (!state.img) return;
      run(state.img.el.src, state.name, false);
    });
    on(el, 'click', function (e) {
      if (!(e.target.closest && e.target.closest('[data-act=caption]'))) return;
      // the message check reads a shared text from here
      try { root.sessionStorage.setItem('veto-share-text', state.caption); } catch (err) { /* blocked: it opens empty */ }
      app.go('messages');
    });
    on(bodyEl, 'click', function (e) {
      var b = e.target.closest && e.target.closest('[data-show]');
      if (b) scrollToMark(Number(b.getAttribute('data-show')));
    });

    var unsub = null;
    if (typeof app.onSettings === 'function') {
      unsub = app.onSettings(function (s, changed) {
        var nl = LANGS.indexOf(s.lang) >= 0 ? s.lang : 'en';
        var minorChanged = !!s.minor !== !!settings.minor;
        var countryChanged = !!changed && changed.indexOf('country') >= 0;
        settings = s;
        if (nl !== lang) { lang = nl; syncControls(); }
        if (state.snapshot && (minorChanged || countryChanged)) {
          state.report = V.analyze(state.snapshot, { context: { minor: !!s.minor } });
          state.marks = V.ocr.marks(state.report, state.snapshot);
          renderStage();
        }
        if (state.report) renderPanel(false);
      });
    }

    syncControls();
    if (!V.ocr || typeof V.analyze !== 'function') showError('The Veto engine or the OCR reader (core/veto-ocr.js) is not loaded.', true);

    // A screenshot shared from another app (PWA share target, app/pwa.js): read it once, then forget it.
    function takeShared(sh) {
      if (!sh || !sh.image) return;
      var pw = V.pwa, got = (pw && typeof pw.takeShare === 'function' && pw.takeShare()) || sh;
      var blob = got.image, file;
      try { file = new File([blob], got.imageName || 'Shared screenshot', { type: blob.type || 'image/png' }); }
      catch (e) { file = blob; }
      var caption = String(got.text || '').trim();
      takeFile(file);
      state.caption = caption;   // after takeFile: it clears the words of the previous image
    }
    if (V.pwa && typeof V.pwa.hint === 'function') V.pwa.hint($('#ln-share-hint'), 'screenshot');
    // app/pwa.js re-renders this view once the share is in place (V.app.go), so reading it on mount is enough.
    if (V.pwa && V.pwa.share && V.pwa.share.image) takeShared(V.pwa.share);

    return function cleanup() {
      alive = false;
      state.token++;
      progressCb = null;
      cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
      cleanups = [];
      if (unsub) { try { unsub(); } catch (e) { /* ignore */ } }
      killWorker();
      revoke();
      state.img = null; state.snapshot = null; state.report = null;
      if (V.lensKit) V.lensKit.last = null;
    };
  }

  (V.views = V.views || []).push({ id: 'lens', title: 'Screenshot check', order: 4, mount: mount });
  // For tests and the integrator: the pixel helpers (pure, given an ImageData-like object), the sample files,
  // and the last result while the view is mounted (in memory only; cleared when the view closes).
  V.lensKit = { findCheckbox: findCheckbox, findFill: findFill, scaleFor: scaleFor, prepare: prepare, emptyBands: emptyBands, smallPrintCanvas: smallPrintCanvas, samples: SAMPLES.map(function (s) { return s.file; }), last: null };
})(typeof globalThis !== 'undefined' ? globalThis : this);
