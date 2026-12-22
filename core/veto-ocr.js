/* Veto OCR reader: turns the words an OCR engine read from a screenshot into a Veto snapshot.
   Veto.ocr.toSnapshot(words, { width, height, url?, title?, lang?, controls? }) -> Snapshot
     words    = [{ text, bbox: { x0, y0, x1, y1 }, conf }] in image pixels (what Tesseract returns per word)
     controls = optional hints a pixel pass found: [{ kind: 'checkbox', box: { x, y, w, h }, checked: bool }
                                                   | { kind: 'fill', box: { x, y, w, h } }]  (a filled button shape)
   Veto.ocr.lines(words, { width, height })        -> the text lines in reading order, with boxes (for a pixel pass)
   Veto.ocr.locate(snapshot, quote, ref?)          -> [{ x, y, w, h }] where a quote sits in the image
   Veto.ocr.marks(report, snapshot)                -> numbered marks for an overlay: findings and truth gaps with boxes
   Veto.ocr.pills(imageData, words)                -> unread labels on buttons and price pills, as crops for a one-line read
   Pure and deterministic: no DOM, no network, no clock. UMD: browser global (Veto.ocr) and Node require(). */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = 'veto-ocr@1.0.0';

  /* ---------------------------------------------------------------- helpers */
  function median(arr) {
    if (!arr.length) return 0;
    const a = arr.slice().sort(function (x, y) { return x - y; });
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function union(items) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      if (b.x0 < x0) x0 = b.x0; if (b.y0 < y0) y0 = b.y0;
      if (b.x1 > x1) x1 = b.x1; if (b.y1 > y1) y1 = b.y1;
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function toBox(b) { return { x: Math.round(b.x0), y: Math.round(b.y0), w: Math.round(b.x1 - b.x0), h: Math.round(b.y1 - b.y0) }; }
  function fromBox(b) { return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }; }
  function overlapLen(a0, a1, b0, b1) { return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)); }
  function areaOf(b) { return Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0); }
  function interArea(a, b) { return overlapLen(a.x0, a.x1, b.x0, b.x1) * overlapLen(a.y0, a.y1, b.y0, b.y1); }

  /* The core engine is optional here; when it is loaded its helpers keep both readers consistent. */
  function coreUtil() {
    try {
      if (root && root.Veto && root.Veto.util) return root.Veto.util;
      if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./veto-core.js').util;
    } catch (e) { /* rules below stand alone */ }
    return null;
  }

  /* ---------------------------------------------------------------- words Veto reads specially (EN, NL, FR) */
  // Same money grammar as the core (Veto.util.parsePrice reads the amount when the core is loaded): every EU currency +
  // USD/GBP/CHF/CAD, space/dot/comma/apostrophe grouping, either decimal separator, a sign after the symbol.
  // money-grammar:begin (the same code lines as in veto-core.js; test/money-parse.test.mjs fails when a copy drifts)
  const SUP = '[\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u2079]';
  const NUM = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:[\\u0020\\u00a0\\u202f\\u2009]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:[\\x27\\u2019]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?:,-|[.,][-\\u2013]|(?<![.,]\\d{1,2})' + SUP + '{2}(?!' + SUP + '))?(?!\\d)';
  const CUR_SYM = '(?:€|US\\$|CA\\$|CDN\\$|AU\\$|(?<![a-z])C\\$|(?<![a-z])A\\$|\\$|£)';
  const CUR_CODE = '(?:EUR|euros?|USD|CAD|AUD|GBP|CHF|SFr\\.?|Franken|francs?|Pfund(?!\\s+(?!pro\\b|je\\b|im\\b|per\\b|monatlich|jährlich|täglich|wöchentlich|sterling|gesamt|inkl|zzgl|exkl|brutto|netto)[a-zà-ÿ])|SEK|NOK|DKK|Kronen|kroner|kronor|PLN|zł|z[łl]oty|z[łl]otych|CZK|Kč|HUF|forints?|RON|lei|BGN|лв\\.?|ISK|kr\\.(?=\\s?\\d)|kr(?![a-zà-ÿ]))';
  const CUR = '(?:' + CUR_SYM + '|' + CUR_CODE + ')';
  const MAJOR_INT = '(?:\\d{1,3}(?:[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d{3})+|\\d+)';
  const PRICE_COMPACT = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + '(?:[€£$]\\d{2}(?![\\d]|[.,]\\d)|[\\u0020\\u00a0\\u202f\\u2009]?[€£$]' + SUP + '{2}(?!' + SUP + '))';
  const PLAIN_INT = '\\d{1,3}(?!\\d|[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d)';
  const QTY_NOUN_AFTER = '(?:tickets?|kaartjes?|billets?|karten?|seats?|places?|plaatsen|plätze|persons?|people|personen|personnes?|adults?|children|kids?|guests?|nights?|nachten|nuits?|nächte|items?|pcs|pieces?|stuks?|stück|licen[cs]es?|users?|packs?|boxes|orders?|passes|rooms?|chambres?|zimmer|kamers?|units?|articles?|artikel|cards?|shirts?|bottles?|gifts?)(?![a-zà-ÿ])';
  const QTY_FORM = '(?:(?<=\\s' + CUR_SYM + ')[\\-\\u2212]?\\d|\\s?[\\-\\u2212]?' + NUM + '\\s?' + QTY_NOUN_AFTER +
    '|(?<=(?<![\\d.,\\x27\\u2019])(?:[1-9]|1\\d|20)\\s?' + CUR + ')\\s?[\\-\\u2212]?' + NUM + '(?=\\s*(?:$|[.,;:!?)\\]])))';
  const SPACE1 = '[\\u0020\\u00a0\\u202f\\u2009]';
  const PRICE_SPACED = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?<!(?:€|£|\\$|EUR|CHF)' + SPACE1 + '?)' + MAJOR_INT + SPACE1 + '€' + SPACE1 +
    '(?:\\d[59]|00|50|90)(?![\\d]|[.,]\\d)(?!\\s?(?:€|£|\\$|%|EUR|CHF|[x×](?![a-z])|' + QTY_NOUN_AFTER +
    '|(?:[kmg]i?[bo]|mbit|std|stunden|h|uur|heures?|hours?|min(?:uten|utes)?|sec|dagen|days?|jours?|tage?n?|weeks?|weken|semaines?|wochen?|months?|maanden|mois|monate?n?|jaar|jaren|years?|ans?|jahre?n?|km|kg|g|l|cl|ml|m[²2]?|cm|mm)(?![a-zà-ÿ\'\u2019])))';
  const CUR_GAP = '[^\\S\\u2002]?';
  const PRICE_COLON = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + ':-(?![\\d:()\\[\\]\\-])';
  const PRICE = '(?:(?=\\d)(?:' + PRICE_COMPACT + '|' + PRICE_SPACED + '|' + PRICE_COLON + ')|' + CUR_SYM + CUR_GAP + '[\\-\\u2212]?' + NUM + '|(?<![a-z])' + CUR_CODE + CUR_GAP + NUM +
    '|(?=\\d)(?:(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + PLAIN_INT + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])(?!' + QTY_FORM + ')' +
    '|(?!' + PLAIN_INT + CUR_GAP + CUR + ')' + NUM + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])))';
  // money-grammar:end
  const RE_COMPACT_PRICE = /^(\d{1,3}(?:[.,'’\u00a0\u202f\u2009 ]\d{3})+|\d+)[\u0020\u00a0\u202f\u2009]?([€£$])[\u0020\u00a0\u202f\u2009]?(\d{2}|[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2})$/;
  const RE_PRICE = new RegExp(PRICE, 'i');
  const RE_PRICE_G = new RegExp(RE_PRICE.source, 'gi');
  // A clock that shows seconds is a timer on its own; "08:15" or "3 u 40 min" only next to countdown words.
  const RE_TIMER_STRONG = /\b\d{1,2}:\d{2}:\d{2}\b|\b\d{1,2}\s?(?:m|min)\s?\d{1,2}\s?(?:s|sec)\b/i;
  const RE_TIMER_WEAK = /\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(?:h|u|uur|hrs?|hours?|heures?)\s?\d{1,2}\s?(?:m|min|minuten|minutes)\b/i;
  const RE_COUNT_WORD = /\b(?:ends?|ending|expires?|closes?|left|remaining|offer|deal|sale|hurry|eindigt|verloopt|loopt af|nog|resterend|over|binnen|aanbieding|actie|korting|se termine|expire|prend fin|reste|restant|plus que|dans|offre|promo|vente)\b/i;
  const RE_STATUS_TIME = /^(?:\d{1,2}[:.]\d{2})(?:\s?(?:AM|PM))?(?:\s.{0,12})?$/i;
  const RE_HOST = /\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:example|[a-z]{2,12}))(?:\/\S*)?\b/i;
  const RE_COOKIE_CTX = /cookie|consent|partners?\b|privacy|privé|toestemming|vie privée|consentement|traceurs|legitimate interest|gerechtvaardigd belang|intérêt légitime|einwilligung|zustimmung|datenschutz|berechtigtes interesse/i;
  const RE_CARD = /card ?number|kaartnummer|numéro de (?:la )?carte|\bcvv\b|\bcvc\b|expiry|vervaldatum|date d.expiration|\biban\b|security code|beveiligingscode|cryptogramme/i;

  const ACTION_START = new RegExp('^(?:' + [
    // EN
    'buy', 'get', 'pay', 'order', 'check ?out', 'subscribe', 'start', 'join', 'book', 'confirm', 'continue', 'proceed', 'accept', 'allow',
    'agree', 'reject', 'decline', 'refuse', 'deny', 'cancel', 'keep', 'claim', 'unlock', 'upgrade', 'top ?up', 'try', 'play', 'watch', 'download',
    'install', 'sign (?:up|in)', 'log ?in', 'register', 'save', 'add', 'remove', 'manage', 'customi[sz]e', 'choose', 'select', 'redeem', 'collect',
    'renew', 'verify', 'track', 'send', 'view', 'open', 'go', 'stay', 'leave', 'skip', 'not now', 'no thanks', 'maybe later', 'later', 'remind me',
    // NL
    'koop', 'kopen', 'betaal', 'betalen', 'bestel', 'bestellen', 'afrekenen', 'abonneer', 'boek', 'boeken', 'bevestig\\w*', 'doorgaan', 'ga ',
    'verder', 'accepte\\w+', 'aanvaard\\w*', 'weiger\\w*', 'opzeggen', 'annule\\w+', 'beheer\\w*', 'probeer', 'speel', 'kijk', 'installeer',
    'registreer', 'inloggen', 'aanmelden', 'voeg', 'toevoegen', 'ontgrendel', 'kies', 'kiezen', 'volg', 'stuur', 'verstuur', 'bewaar', 'bekijk',
    'nee', 'neen', 'niet nu', 'overslaan', 'liever niet', 'opladen', 'opwaarderen', 'alles accepteren', 'alles weigeren', 'instellingen',
    // FR
    'achet\\w+', 'ach[eè]te', 'pay(?:er|ez)', 'command\\w+', "s.abonner", 'abonne\\w*', 'r[ée]serv\\w+', 'confirm\\w+', 'continu\\w+', 'accept\\w+',
    'tout (?:accepter|refuser)', 'refus\\w+', 'annul\\w+', 'r[ée]silier', 'g[ée]r\\w+', 'param[èe]tr\\w+', 'personnalis\\w+', 'essay\\w+',
    'commenc\\w+', 'jou\\w+', 'regard\\w+', 't[ée]l[ée]charg\\w+', 'install\\w+', "s.inscrire", 'se connecter', 'ajout\\w+', 'd[ée]bloqu\\w+',
    'profit\\w+', 'valid\\w+', 'choisi\\w+', 'recharg\\w+', 'obten\\w+', 'envoy\\w+', 'non', 'pas maintenant', 'plus tard', 'passer', 'ignorer'
  ].join('|') + ')(?![a-zà-ÿ])', 'i');
  const DECLINE_START = /^(?:no(?:pe)?\b|not now|maybe later|later\b|skip|remind me|nee|neen|niet nu|liever niet|overslaan|non\b|pas maintenant|plus tard|passer|ignorer|manage|customi[sz]e|beheer|instellingen|g[ée]rer|param[èe]tr|personnalis|annul|cancel)/i;

  /* Checkbox glyphs an OCR engine sometimes reads as text at the start of a line. Only unambiguous ones. */
  const GLYPH_ON = /^(?:☑|☒|✓|✔|✅|⊠|■|◼|●|◉|\[[xXvV✓✔]\]|\([xXvV✓✔]\))$/;
  const GLYPH_OFF = /^(?:☐|□|◻|○|◯|\[ ?\]|\( ?\))$/;

  function isPrice(s) { return RE_PRICE.test(s); }
  function parsePrice(s) {
    const u = coreUtil();
    if (u && typeof u.parsePrice === 'function') {
      const p = u.parsePrice(s);
      return p ? { amount: p.amount, currency: p.currency } : null;
    }
    s = String(s || '');
    const m = RE_PRICE.exec(s);
    if (!m) return null;
    const cmp = RE_COMPACT_PRICE.exec(m[0]);   // "19€99" is 19.99: major and minor units around the symbol
    const nm = cmp ? { 0: cmp[1], index: 0 } : new RegExp(NUM).exec(m[0]);
    if (!nm) return null;
    let amount = cmp ? Math.round(amountOfNumeral(cmp[1]) * 100 + Number(cmp[3].replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]/g, function (c) { return '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'.indexOf(c); }))) / 100 : amountOfNumeral(nm[0]);
    if (!isFinite(amount)) return null;
    const tok = cmp ? cmp[2] : (m[0].slice(0, nm.index) + m[0].slice(nm.index + nm[0].length)).replace(/[\s.\-\u2212]/g, '').toLowerCase();
    const currency = CUR_MAP[tok] || (/^[a-z]{3}$/.test(tok) ? tok.toUpperCase() : 'EUR');
    if (/[\-\u2212]\s?$/.test(m[0].slice(0, nm.index)) || (m.index > 0 && /[\-\u2212]/.test(s[m.index - 1]) && (m.index < 2 || !/[\w\u00c0-\u024f]/.test(s[m.index - 2])))) amount = -Math.abs(amount);
    return { amount: amount, currency: currency };
  }
  const CUR_MAP = { '€': 'EUR', '$': 'USD', eur: 'EUR', euro: 'EUR', euros: 'EUR', 'us$': 'USD', usd: 'USD', 'ca$': 'CAD', 'cdn$': 'CAD', 'c$': 'CAD', cad: 'CAD', 'au$': 'AUD', 'a$': 'AUD', aud: 'AUD', '£': 'GBP', gbp: 'GBP', chf: 'CHF', sfr: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', pln: 'PLN', 'zł': 'PLN', czk: 'CZK', 'kč': 'CZK', huf: 'HUF', ron: 'RON', lei: 'RON', bgn: 'BGN', 'лв': 'BGN', isk: 'ISK', franken: 'CHF', franc: 'CHF', francs: 'CHF', pfund: 'GBP', 'złoty': 'PLN', zloty: 'PLN', 'złotych': 'PLN', zlotych: 'PLN', forint: 'HUF', forints: 'HUF', kronen: 'SEK', kroner: 'NOK', kronor: 'SEK', kr: 'XKR', ':': 'XKR' };
  function amountOfNumeral(s) {
    s = String(s).replace(/[\s\u00a0\u202f\u2009'\u2019]/g, '').replace(/(?:,-|[.,][-\u2013])$/, '');
    if (/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2}$/.test(s)) { const d = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'; return Math.round(amountOfNumeral(s.slice(0, -2)) * 100 + d.indexOf(s[s.length - 2]) * 10 + d.indexOf(s[s.length - 1])) / 100; }
    const d = s.indexOf('.') >= 0, c = s.indexOf(',') >= 0;
    if (d && c) { const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','; return Number(s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.')); }
    if (d || c) {
      const parts = s.split(d ? '.' : ',');
      if (parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0')) return Number(parts.join(''));
      return Number(parts[0] + '.' + parts[1]);
    }
    return Number(s);
  }
  function isValueLike(s) {
    const t = s.trim();
    if (!t) return false;
    if (isPrice(t) && t.replace(RE_PRICE_G, '').replace(/[\s+\-−/a-z.]/gi, '').length <= 2) return true;
    return /^[+\-−]?\s?[\d.,:\s]+\s?(?:%|€|eur|min|u|h|s)?$/i.test(t);
  }
  function actionLike(s) {
    const t = s.trim();
    if (!t || t.length > 40 || t.split(/\s+/).length > 6) return false;
    if (ACTION_START.test(t)) return true;
    const u = coreUtil();
    if (u) {
      try { if (u.isCommit(t) && t.length <= 32) return true; if (u.isAccept(t) || u.isReject(t) || u.isDecline(t)) return true; } catch (e) { /* ignore */ }
    }
    return false;
  }
  /** Clean OCR spacing that would hide a time or a price from the rules: "09 : 59" -> "09:59", "€ 4 , 99" -> "€ 4,99". */
  function tidy(text) {
    return String(text)
      .replace(/(\d)\s*:\s*(\d{2})\b/g, '$1:$2')
      .replace(/(\d)\s+([.,])\s*(\d{2})(?!\d)/g, '$1$2$3')
      // In sans-serif type a capital I reads as a small l: "an Al companion" is "an AI companion".
      .replace(/\b(an?|een|une?|l['’]|by|door|par|de|is|est|are|zijn|sont) Al\b/g, '$1 AI')
      .replace(/\bAl(?=[- ](?:companion|coach|assistant|model|chat|agent|helper|generated|gegenereerd|généré|persona|bot)s?\b)/gi, 'AI')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ---------------------------------------------------------------- 1. clean the words */
  function cleanWords(words) {
    const out = [];
    const list = Array.isArray(words) ? words : [];
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || typeof w.text !== 'string' || !w.bbox) continue;
      const text = w.text.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const b = w.bbox;
      const x0 = +b.x0, y0 = +b.y0, x1 = +b.x1, y1 = +b.y1;
      if (!(x1 > x0) || !(y1 > y0)) continue;
      const conf = typeof w.conf === 'number' ? w.conf : (typeof w.confidence === 'number' ? w.confidence : 100);
      const alnum = /[0-9a-zà-ÿ€$£%]/i.test(text);
      const glyph = GLYPH_ON.test(text) || GLYPH_OFF.test(text);
      // Icons and shapes come back as low-confidence scraps ("°o", "|", "@"). Keep real words and checkbox glyphs.
      if (!glyph && !alnum && conf < 70) continue;
      if (!glyph && conf < 50 && text.length <= 2 && !/^\d+$/.test(text)) continue;
      const signal = (text.match(/[0-9a-zà-ÿ€$£%]/gi) || []).length / text.length;
      if (!glyph && conf < 75 && signal < 0.5) continue;
      out.push({ text: text, x0: x0, y0: y0, x1: x1, y1: y1, h: y1 - y0, cy: (y0 + y1) / 2, conf: conf, glyph: glyph });
    }
    return out;
  }

  /* ---------------------------------------------------------------- 2. rows, then segments split at wide gaps */
  function buildRows(ws) {
    const sorted = ws.slice().sort(function (a, b) { return a.cy - b.cy || a.x0 - b.x0; });
    const rows = [];
    for (let i = 0; i < sorted.length; i++) {
      const w = sorted[i];
      let best = null, bestScore = 0;
      for (let r = rows.length - 1; r >= 0 && r >= rows.length - 12; r--) {
        const row = rows[r];
        const ov = overlapLen(w.y0, w.y1, row.cy - row.h / 2, row.cy + row.h / 2);
        const ratio = ov / Math.min(w.h, row.h);
        const hr = Math.max(w.h, row.h) / Math.max(1, Math.min(w.h, row.h));
        if (ratio >= 0.5 && hr <= 2.2 && ratio > bestScore) { best = row; bestScore = ratio; }
      }
      if (!best) { best = { words: [], cy: w.cy, h: w.h }; rows.push(best); }
      best.words.push(w);
      best.cy = median(best.words.map(function (x) { return x.cy; }));
      best.h = median(best.words.map(function (x) { return x.h; }));
    }
    rows.sort(function (a, b) { return a.cy - b.cy; });
    const segs = [];
    rows.forEach(function (row, ri) {
      const ws2 = row.words.slice().sort(function (a, b) { return a.x0 - b.x0; });
      const h = Math.max(1, median(ws2.map(function (x) { return x.h; })));
      let cur = [];
      const flush = function () {
        if (!cur.length) return;
        const u = union(cur);
        segs.push({ words: cur, x0: u.x0, y0: u.y0, x1: u.x1, y1: u.y1, h: h, row: ri,
          conf: cur.reduce(function (s, x) { return s + x.conf; }, 0) / cur.length });
        cur = [];
      };
      for (let k = 0; k < ws2.length; k++) {
        const w = ws2[k];
        if (cur.length) {
          const prev = cur[cur.length - 1];
          const gap = w.x0 - prev.x1;
          if (gap > 1.15 * h) flush();
        }
        cur.push(w);
      }
      flush();
    });
    return segs;
  }

  /* ---------------------------------------------------------------- 3. reading order: recursive XY cut */
  function gapsAlong(segs, axis) {
    const a0 = axis === 'x' ? 'x0' : 'y0', a1 = axis === 'x' ? 'x1' : 'y1';
    const iv = segs.map(function (s) { return [s[a0], s[a1]]; }).sort(function (p, q) { return p[0] - q[0]; });
    const gaps = [];
    let end = iv[0][1];
    for (let i = 1; i < iv.length; i++) {
      if (iv[i][0] > end) gaps.push({ from: end, to: iv[i][0], size: iv[i][0] - end });
      if (iv[i][1] > end) end = iv[i][1];
    }
    return gaps;
  }
  function stackedClose(side) {
    if (side.length < 2) return false;
    const s = side.slice().sort(function (a, b) { return a.y0 - b.y0; });
    for (let i = 1; i < s.length; i++) {
      const g = s[i].y0 - s[i - 1].y1;
      if (g >= -2 && g < 1.6 * Math.max(s[i].h, s[i - 1].h) && s[i].row !== s[i - 1].row) return true;
    }
    return false;
  }
  function xyOrder(segs, hMed) {
    if (segs.length <= 1) return segs.slice();
    // A column split needs real columns: stacked text on both sides, and neither side only values (a price column).
    const xg = gapsAlong(segs, 'x').filter(function (g) { return g.size >= 0.8 * hMed; }).sort(function (a, b) { return b.size - a.size; });
    for (let i = 0; i < xg.length; i++) {
      const at = xg[i].from;
      const L = segs.filter(function (s) { return s.x1 <= at + 0.5; });
      const R = segs.filter(function (s) { return s.x1 > at + 0.5; });
      // A price column often carries a short badge ("BEST VALUE", "NEW": no digits) above a price: still a value column.
      const allValues = function (side) {
        const vals = side.filter(function (s) { return isValueLike(s.text); }).length;
        return vals > 0 && 2 * vals >= side.length && side.every(function (s) {
          return isValueLike(s.text) || (!/\d/.test(s.text) && s.text.trim().split(/\s+/).length <= 2 && s.text.trim().length <= 14);
        });
      };
      if (stackedClose(L) && stackedClose(R) && !allValues(L) && !allValues(R)) return xyOrder(L, hMed).concat(xyOrder(R, hMed));
    }
    const yg = gapsAlong(segs, 'y');
    if (yg.length) {
      let best = yg[0];
      for (let i = 1; i < yg.length; i++) if (yg[i].size > best.size) best = yg[i];
      const T = segs.filter(function (s) { return s.y1 <= best.from + 0.5; });
      const B = segs.filter(function (s) { return s.y1 > best.from + 0.5; });
      if (T.length && B.length) return xyOrder(T, hMed).concat(xyOrder(B, hMed));
    }
    return segs.slice().sort(function (a, b) { return a.row - b.row || a.x0 - b.x0; });
  }

  function orderedSegments(words) {
    const ws = cleanWords(words);
    if (!ws.length) return [];
    const segs = buildRows(ws);
    segs.forEach(function (s) { s.text = tidy(s.words.map(function (w) { return w.text; }).join(' ')); });
    const hMed = Math.max(1, median(segs.map(function (s) { return s.h; })));
    return xyOrder(segs, hMed);
  }

  /** Public: the text lines in reading order, with boxes in image pixels. */
  function lines(words) {
    return orderedSegments(words).map(function (s, i) {
      return { index: i, text: s.text, box: toBox(s), height: Math.round(s.h), row: s.row, conf: Math.round(s.conf) };
    });
  }

  /* ---------------------------------------------------------------- 4. the snapshot */
  function toSnapshot(words, opts) {
    const o = opts || {};
    const W = Math.max(1, +o.width || 0), H = Math.max(1, +o.height || 0);
    let segs = orderedSegments(words);
    const dropped = [];
    const controls = Array.isArray(o.controls) ? o.controls : [];
    const boxes = controls.filter(function (c) { return c && (c.kind === 'checkbox' || c.kind === 'radio') && c.box; }).map(function (c) { return { b: fromBox(c.box), checked: !!c.checked, radio: c.kind === 'radio', used: false }; });
    const fills = controls.filter(function (c) { return c && c.kind === 'fill' && c.box; }).map(function (c) { return fromBox(c.box); });

    // Phone status bar ("9:41", battery) is not part of the page.
    const topBand = 0.1 * Math.min(W, H || W);
    segs = segs.filter(function (s) {
      if (s.y1 <= topBand && RE_STATUS_TIME.test(s.text)) { dropped.push(s.text); return false; }
      return true;
    });

    // Address bar: the host the screenshot shows, if any (top fifth of the image).
    let url = o.url || '';
    if (!url) {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s.y0 > 0.2 * H) continue;
        const m = RE_HOST.exec(s.text);
        if (m && s.text.length <= 80 && /[a-z]/i.test(m[1]) && !/^\d+(?:[.,]\d+)+$/.test(m[1])) { url = 'https://' + m[1].toLowerCase() + '/'; break; }
      }
    }

    // A word that sits on a checkbox the pixel pass found is the box itself read as text: drop it.
    if (boxes.length) {
      segs.forEach(function (s) {
        s.words = s.words.filter(function (w) {
          for (let i = 0; i < boxes.length; i++) if (interArea(w, boxes[i].b) > 0.5 * areaOf(w)) return false;
          return true;
        });
        if (s.words.length) { const u = union(s.words); s.x0 = u.x0; s.y0 = u.y0; s.x1 = u.x1; s.y1 = u.y1; }
        s.text = tidy(s.words.map(function (w) { return w.text; }).join(' '));
      });
      segs = segs.filter(function (s) { return s.text; });
    }

    // Join pieces of one row that are consecutive in reading order ("Reisverzekering" + "+€4,99"),
    // unless both are separate actions ("Keep our memories" | "Not now").
    const items = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const prev = items[items.length - 1];
      const inFill = function (seg) { for (let k = 0; k < fills.length; k++) if (interArea(seg, fills[k]) > 0.6 * areaOf(seg)) return k; return -1; };
      if (prev && prev.row === s.row && s.x0 > prev.x1) {
        const a = prev.parts[prev.parts.length - 1];
        const bothActions = actionLike(a.text) && actionLike(s.text);
        const fa = inFill(a), fb = inFill(s);
        const splitFill = (fa >= 0 || fb >= 0) && fa !== fb;
        if (!bothActions && !splitFill && s.x0 - prev.x1 < 0.6 * W) {
          prev.parts.push(s);
          const u = union(prev.parts); prev.x0 = u.x0; prev.y0 = u.y0; prev.x1 = u.x1; prev.y1 = u.y1;
          prev.h = Math.max(prev.h, s.h);
          continue;
        }
      }
      items.push({ parts: [s], row: s.row, x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, h: s.h });
    }

    // An icon read as one stray symbol in front of a label ("© Nog 2 plaatsen", "@ Solde") is not text.
    items.forEach(function (it) {
      const p0 = it.parts[0], w0 = p0.words[0];
      if (w0 && !w0.glyph && p0.words.length > 1 && /^[^0-9a-zà-ÿ€$£%+*"'(\[–-]{1,2}$/i.test(w0.text)) {
        it.parts[0] = Object.assign({}, p0, { words: p0.words.slice(1) });
        const u = union(it.parts.map(function (p) { return union(p.words); }));
        it.x0 = u.x0; it.y0 = u.y0; it.x1 = u.x1; it.y1 = u.y1;
      }
    });

    // Leading checkbox glyph read as text ("☑ Travel insurance").
    items.forEach(function (it) {
      const first = it.parts[0].words[0];
      if (first && first.glyph && it.parts[0].words.length + it.parts.length > 1) {
        it.glyph = GLYPH_ON.test(first.text) ? 'on' : 'off';
        it.parts[0] = Object.assign({}, it.parts[0], { words: it.parts[0].words.slice(1) });
        if (!it.parts[0].words.length) it.parts.shift();
        const u = union(it.parts.map(function (p) { return p.words.length ? union(p.words) : p; }));
        it.glyphBox = { x0: first.x0, y0: first.y0, x1: first.x1, y1: first.y1 };
        it.x0 = u.x0; it.y0 = u.y0; it.x1 = u.x1; it.y1 = u.y1;
      }
      it.text = tidy(it.parts.map(function (p) { return p.words.map(function (w) { return w.text; }).join(' '); }).join(' '));
      it.conf = it.parts.reduce(function (s2, p) { return s2 + p.conf; }, 0) / it.parts.length;
    });
    let live = items.filter(function (it) { return it.text; });

    // The box a label belongs to: just left of its first word, on its first line.
    const boxOf = function (it) {
      for (let k = 0; k < boxes.length; k++) {
        const b = boxes[k].b, cyB = (b.y0 + b.y1) / 2;
        if (!boxes[k].used && b.x1 <= it.x0 + 0.3 * it.h && b.x1 >= it.x0 - 3 * it.h && cyB >= it.parts[0].y0 - 0.6 * it.h && cyB <= it.parts[0].y1 + 0.6 * it.h) return boxes[k];
      }
      return null;
    };
    // Does line b carry on the sentence of line a? Same left edge and type size, the next line down, and a was full: the first
    // word of b would not have fitted behind it. A list of short options ("Newsletter", "SMS") is never full, so it stays a list.
    const rightEdge = live.reduce(function (m, it) { return Math.max(m, it.x1); }, 0);
    const charW = function (it) { let n = 0, w = 0; it.parts.forEach(function (p) { p.words.forEach(function (x) { n += x.text.length; w += x.x1 - x.x0; }); }); return n ? w / n : 0; };
    const carriesOn = function (a, b) {
      if (!a || !b || a.row === b.row || /[.!?:]["”»)]?$/.test(a.text)) return false;
      const la = a.parts[a.parts.length - 1], fb = b.parts[0].words[0], ca = charW(a), cb = charW(b);
      if (!fb || !(ca > 0) || !(cb > 0) || cb / ca < 0.8 || cb / ca > 1.25) return false;
      const gap = b.y0 - la.y1;
      return Math.abs(b.x0 - (a.left == null ? a.x0 : a.left)) <= 0.8 * a.h && gap > -0.4 * a.h && gap < 1.3 * a.h && la.x1 + 0.5 * ca + (fb.x1 - fb.x0) > rightEdge;
    };
    live.forEach(function (it, i) { it.cont = carriesOn(live[i - 1], it); });
    // The label of a checkbox or radio is its whole sentence, not its first line ("Yes, you may share my health data / with partners").
    live = live.reduce(function (out, it) {
      const prev = out[out.length - 1];
      if (prev && prev.label && it.cont && !it.glyph && !boxOf(it) && prev.lines < 6 && prev.text.length + it.text.length < 400) {
        prev.parts = prev.parts.concat(it.parts); prev.text += ' ' + it.text; prev.lines++; prev.row = it.row;
        prev.y1 = Math.max(prev.y1, it.y1); prev.x1 = Math.max(prev.x1, it.x1); prev.x0 = Math.min(prev.x0, it.x0);
        prev.conf = Math.min(prev.conf, it.conf);
        return out;
      }
      it.label = !!(it.glyph || boxOf(it)); it.lines = 1; it.left = it.x0;
      out.push(it);
      return out;
    }, []);

    // Page text in reading order; every element is a contiguous slice of it.
    let text = '';
    live.forEach(function (it) {
      if (text) text += ' ';
      it.start = text.length;
      text += it.text;
      it.end = text.length;
    });
    const cookieCtx = RE_COOKIE_CTX.test(text);
    // Type size: box height says little (accents and descenders change it), so use the width per character of
    // longer words, and compare each block with the typical line of the page.
    const sizeOf = function (it) {
      const per = [];
      it.parts.forEach(function (p) { p.words.forEach(function (w) { const n = w.text.length; if (n >= 3) per.push((w.x1 - w.x0) / n); }); });
      return per.length ? median(per) : 0;
    };
    live.forEach(function (it) { it.size = sizeOf(it); });
    const bodySize = median(live.filter(function (it) { return it.size > 0; }).map(function (it) { return it.size; })) || 1;

    // Roles
    live.forEach(function (it, i) {
      const t = it.text;
      let role = 'text', checked;
      // checkbox: a box drawn just left of the first word, or a glyph read as text
      const cb = boxOf(it);
      if (cb) { cb.used = true; role = cb.radio ? 'radio' : 'checkbox'; checked = cb.checked; it.controlBox = cb.b; }
      else if (it.glyph) { role = 'checkbox'; checked = it.glyph === 'on'; it.controlBox = it.glyphBox; }
      const filled = (function () { for (let k = 0; k < fills.length; k++) if (interArea(it, fills[k]) > 0.6 * areaOf(it)) return fills[k]; return null; })();
      if (role === 'text') {
        const prevText = i > 0 ? live[i - 1].text : '';
        if (t.length <= 48 && (RE_TIMER_STRONG.test(t) || (RE_TIMER_WEAK.test(t) && (RE_COUNT_WORD.test(t) || RE_COUNT_WORD.test(prevText.slice(-40)))))) role = 'timer';
        else if (RE_CARD.test(t) && t.length <= 40) role = 'input';
        else if (isPrice(t) && t.length <= 16 && !filled) role = 'price';
        else if (filled && t.length <= 40) role = 'button';
        else if (!it.cont && actionLike(t)) {   // a line in the middle of a sentence is no button, whatever words it holds
          const alone = !live.some(function (o2, j) { return j !== i && o2.row === it.row && !actionLike(o2.text); });
          if (alone) role = DECLINE_START.test(t) ? 'link' : 'button';
        }
      }
      it.role = role;
      it.checked = checked;
      it.fill = filled;
      const p = isPrice(t) ? parsePrice(t) : null;
      const many = (t.match(RE_PRICE_G) || []).length;
      it.price = p && many === 1 ? p : undefined;
      let group;
      const u = coreUtil();
      if ((role === 'button' || role === 'link') && cookieCtx && u && (u.isAccept(t) || u.isReject(t) || /manage|options|settings|instellingen|beheer|param|personnalis|g[ée]rer|customi/i.test(t))) group = 'consent';
      else if ((role === 'checkbox' || role === 'radio') && it.price && it.price.amount > 0) group = 'addon';
      else if (role === 'button' && u && u.isCommit(t)) group = 'cta';
      it.group = group;
    });

    // Prominence: size of the control (its filled shape when there is one) and its type size.
    const score = live.map(function (it) {
      const b = it.fill || it;
      return Math.sqrt(areaOf(b)) * Math.sqrt(it.h) * (it.fill ? 1.5 : 1);
    });
    const maxScore = Math.max.apply(null, score.concat([1e-9]));

    const elements = live.map(function (it, i) {
      const el = {
        id: 'ocr-' + (i + 1),
        role: it.role,
        text: it.text,
        prominence: Math.round(score[i] / maxScore * 100) / 100,
        layer: 1,
        box: toBox(it.fill ? { x0: Math.min(it.x0, it.fill.x0), y0: Math.min(it.y0, it.fill.y0), x1: Math.max(it.x1, it.fill.x1), y1: Math.max(it.y1, it.fill.y1) } : it),
        conf: Math.round(it.conf)
      };
      if (it.controlBox) {
        const cb = it.controlBox;
        el.box = toBox({ x0: Math.min(cb.x0, el.box.x), y0: Math.min(cb.y0, el.box.y), x1: Math.max(cb.x1, el.box.x + el.box.w), y1: Math.max(cb.y1, el.box.y + el.box.h) });
      }
      if (it.checked !== undefined) el.checked = it.checked;
      if (it.group) el.group = it.group;
      if (it.price) el.price = it.price;
      return el;
    });

    // Blocks (paragraphs) and fine print: small type, several lines, or an asterisk note.
    const blocks = [];
    live.forEach(function (it, i) {
      const plain = it.role === 'text';
      const last = blocks[blocks.length - 1];
      const prev = i > 0 ? live[i - 1] : null;
      if (last && prev && plain && last.plain) {
        const gap = it.y0 - prev.y1;
        const sameSize = Math.abs(it.h - prev.h) / Math.max(it.h, prev.h) < 0.3;
        const aligned = Math.abs(it.x0 - prev.x0) < 3 * it.h || overlapLen(it.x0, it.x1, prev.x0, prev.x1) > 0;
        if (gap > -0.3 * it.h && gap < 1.0 * it.h && sameSize && aligned && it.row !== prev.row) { last.items.push(it); return; }
      }
      blocks.push({ items: [it], plain: plain });
    });
    const terms = [];
    const blockOut = blocks.map(function (b) {
      const first = b.items[0], lastIt = b.items[b.items.length - 1];
      const btext = text.slice(first.start, lastIt.end);
      const size = median(b.items.map(function (x) { return x.size; }).filter(function (v) { return v > 0; }));
      const star = /^\*{1,2}\s?\S/.test(btext);
      const small = size > 0 && size <= 0.86 * bodySize;
      const isTerms = b.plain && ((small && btext.length >= 60) || (star && btext.length >= 30));
      if (isTerms) terms.push({ source: star ? 'footnote' : 'terms', text: btext });
      return { start: first.start, end: lastIt.end, box: toBox(union(b.items)), terms: isTerms, lines: b.items.length };
    });

    const confs = live.map(function (it) { return it.conf; });
    return {
      url: url || 'screenshot:local',
      title: o.title || 'Screenshot',
      lang: o.lang,
      text: text,
      elements: elements,
      terms: terms,
      source: 'ocr',
      ocr: {
        version: VERSION, width: W, height: H,
        lines: live.map(function (it, i) { return { id: elements[i].id, start: it.start, end: it.end, box: elements[i].box }; }),
        blocks: blockOut,
        dropped: dropped,
        meanConf: confs.length ? Math.round(confs.reduce(function (a, b) { return a + b; }, 0) / confs.length) : 0
      }
    };
  }

  /* ---------------------------------------------------------------- 5. where is a quote? */
  function locate(snapshot, quote, ref) {
    const s = snapshot || {};
    const ocr = s.ocr || {};
    const ls = Array.isArray(ocr.lines) ? ocr.lines : [];
    const q = typeof quote === 'string' ? quote : '';
    if (ref != null) {
      const el = (s.elements || []).filter(function (e) { return String(e.id) === String(ref); })[0];
      if (el && el.box && (!q || el.text.indexOf(q) >= 0)) return [el.box];
    }
    if (!q || typeof s.text !== 'string') return [];
    const at = s.text.indexOf(q);
    if (at < 0) return [];
    const end = at + q.length;
    return ls.filter(function (l) { return l.start < end && l.end > at; }).map(function (l) { return l.box; });
  }

  /* ---------------------------------------------------------------- 6. marks for an overlay */
  const RED_CODES = { preticked_addon: 1, drip_pricing: 1, hidden_fee: 1, payment_pressure: 1, impersonation: 1, secrecy_request: 1, scam_signs: 1, cancel_friction: 1 };
  function marks(report, snapshot) {
    const out = [];
    const r = report || {};
    const els = (snapshot && snapshot.elements) || [];
    const byId = {};
    els.forEach(function (e) { byId[e.id] = e; });
    (r.findings || []).forEach(function (f) {
      const seen = {};
      const bs = [];
      const push = function (b) { if (!b) return; const k = b.x + ',' + b.y + ',' + b.w + ',' + b.h; if (!seen[k]) { seen[k] = 1; bs.push(b); } };
      (f.elementIds || []).forEach(function (id) { if (byId[id]) push(byId[id].box); });
      (f.evidence || []).forEach(function (e) {
        if (e.source === 'page' || e.source === 'terms' || e.source === 'footnote') locate(snapshot, e.quote, e.ref).forEach(push);
      });
      out.push({ kind: 'finding', n: out.length + 1, code: f.code, pattern: f.pattern, severity: f.severity, red: !!RED_CODES[f.code] || f.stake === 'safety', title: f.title, boxes: bs });
    });
    (r.truthGaps || []).forEach(function (g) {
      const bs = locate(snapshot, g.claim && g.claim.quote, g.claim && g.claim.ref);
      const fs = locate(snapshot, g.fact && g.fact.quote);
      out.push({ kind: 'gap', n: out.length + 1, code: g.kind, red: true, boxes: bs.concat(fs), claimBoxes: bs, factBoxes: fs });
    });
    return out;
  }

  /* ---------------------------------------------------------------- labels on buttons and price pills */
  /* A page read often skips a short label on a coloured shape (white "9,99 €" on a green pill, "Buy" on a filled
     button). pills() finds such shapes that no word covers: one flat colour, button-shaped, set off from what is
     around it, with marks inside. For each it gives the inside as dark marks on white (rounded corners and the
     outside left white), ready for a one-line read.
     img = { width, height, data } RGBA (an ImageData); words as for toSnapshot, in the same pixels.
     -> [{ box: { x, y, w, h }, fill: [r, g, b], ink: { width, height, data } }] top to bottom, at most opts.max (24). */
  function pills(img, words, opts) {
    opts = opts || {};
    if (!img) return [];
    const W = img.width, H = img.height, d = img.data, N = W * H;
    if (!(W > 0 && H > 0) || !d || d.length < N * 4) return [];
    const minH = Math.max(12, Math.round(0.02 * W)), maxH = Math.max(minH + 1, Math.round(0.16 * W));
    const lab = new Int32Array(N), stack = new Int32Array(N);
    const step = Math.max(3, Math.round(minH / 3));
    const regions = [];
    const covered = (words || []).filter(function (w) { return w && w.bbox && /[0-9a-zà-ÿ€$£]/i.test(w.text || '') && !(w.conf < 50); });
    let id = 0;
    for (let sy = 0; sy < H; sy += step) {
      for (let sx = 0; sx < W; sx += step) {
        const s0 = sy * W + sx;
        if (lab[s0]) continue;
        id++;
        const r0 = d[s0 * 4], g0 = d[s0 * 4 + 1], b0 = d[s0 * 4 + 2];
        let top = 0, x0 = sx, x1 = sx, y0 = sy, y1 = sy, n = 0, sr = 0, sg = 0, sb = 0;
        lab[s0] = id; stack[top++] = s0;
        while (top) {
          const p = stack[--top], px = p % W, py = (p - px) / W, q = p * 4;
          n++; sr += d[q]; sg += d[q + 1]; sb += d[q + 2];
          if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
          // Neighbours of nearly the same colour (small steps, so a soft gradient stays one shape; text edges do not).
          for (let k = 0; k < 4; k++) {
            const nx = k === 0 ? px - 1 : k === 1 ? px + 1 : px, ny = k === 2 ? py - 1 : k === 3 ? py + 1 : py;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const o = ny * W + nx;
            if (lab[o]) continue;
            const u = o * 4;
            const dr = d[u] - d[q], dg = d[u + 1] - d[q + 1], db = d[u + 2] - d[q + 2];
            if (dr * dr + dg * dg + db * db > 196) continue;
            const er = d[u] - r0, eg = d[u + 1] - g0, eb = d[u + 2] - b0;
            if (er * er + eg * eg + eb * eb > 4900) continue;
            lab[o] = id; stack[top++] = o;
          }
        }
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
        if (bh < minH || bh > maxH || bw < 1.6 * bh || bw > 0.97 * W) continue;
        if (n / (bw * bh) < 0.55) continue;
        regions.push({ id: id, x: x0, y: y0, w: bw, h: bh, n: n, fill: [sr / n, sg / n, sb / n] });
      }
    }
    const out = [];
    regions.forEach(function (r) {
      // Already read: a word sits inside.
      if (covered.some(function (w) { const cx = (w.bbox.x0 + w.bbox.x1) / 2, cy = (w.bbox.y0 + w.bbox.y1) / 2; return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h; })) return;
      // Set off from what is around it.
      const ring = [];
      const ok = function (x, y) { return x >= 0 && y >= 0 && x < W && y < H; };
      const pad = 3;
      for (let x = r.x; x < r.x + r.w; x += 4) { [r.y - pad, r.y + r.h - 1 + pad].forEach(function (y) { if (ok(x, y)) ring.push(y * W + x); }); }
      for (let y = r.y; y < r.y + r.h; y += 4) { [r.x - pad, r.x + r.w - 1 + pad].forEach(function (x) { if (ok(x, y)) ring.push(y * W + x); }); }
      const away = ring.filter(function (p) { const q = p * 4, a = d[q] - r.fill[0], b = d[q + 1] - r.fill[1], c = d[q + 2] - r.fill[2]; return a * a + b * b + c * c > 900; }).length;
      if (ring.length < 8 || away / ring.length < 0.6) return;
      // Marks inside: per row, what lies between the shape's own leftmost and rightmost pixel and is not the shape.
      const ink = { width: r.w, height: r.h, data: new Uint8ClampedArray(r.w * r.h * 4) };
      let marks = 0, inner = 0, my0 = Infinity, my1 = -Infinity;
      for (let y = 0; y < r.h; y++) {
        const row = (r.y + y) * W;
        let lo = -1, hi = -1;
        for (let x = 0; x < r.w; x++) if (lab[row + r.x + x] === r.id) { if (lo < 0) lo = x; hi = x; }
        for (let x = 0; x < r.w; x++) {
          const o = (y * r.w + x) * 4;
          let v = 255;
          if (lo >= 0 && x > lo && x < hi && lab[row + r.x + x] !== r.id) {
            const q = (row + r.x + x) * 4, a = d[q] - r.fill[0], b = d[q + 1] - r.fill[1], c = d[q + 2] - r.fill[2];
            const dist = Math.sqrt(a * a + b * b + c * c);
            v = dist < 22 ? 255 : Math.max(0, Math.round(255 - dist * 2.2));
            if (v < 160) { marks++; if (y < my0) my0 = y; if (y > my1) my1 = y; }
          }
          if (lo >= 0 && x > lo && x < hi) inner++;
          ink.data[o] = ink.data[o + 1] = ink.data[o + 2] = v; ink.data[o + 3] = 255;
        }
      }
      if (!inner || marks / inner < 0.02 || marks / inner > 0.5) return;
      if (my1 - my0 + 1 < 0.25 * r.h) return;            // a thin line or a dot, not a label
      out.push({ box: { x: r.x, y: r.y, w: r.w, h: r.h }, fill: r.fill.map(Math.round), ink: ink });
    });
    out.sort(function (a, b) { return a.box.y - b.box.y || a.box.x - b.box.x; });
    return out.slice(0, opts.max || 24);
  }

  return { ocr: { version: VERSION, toSnapshot: toSnapshot, lines: lines, locate: locate, marks: marks, pills: pills, _tidy: tidy, _parsePrice: parsePrice, _actionLike: actionLike } };
});
