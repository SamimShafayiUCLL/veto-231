/* Veto terms diff: what changed between two versions of a contract, clause by clause, and what it does to you.
   Veto.diffTerms(oldText, newText, { lang? }) -> {
     engine, lang, ms, identical, truncated,
     clauses: [{ type: 'added'|'removed'|'changed', old, new, words?, sim? }],     // only the changes (contract shape)
     rows:    [{ type: 'same'|'added'|'removed'|'changed', old, new, words?, oldIndex, newIndex, oldPara, newPara }],  // full alignment
              // words: [{ op: '='|'-'|'+', text, oldText? }] for 'changed' rows
     stats:   { same, added, removed, changed, oldClauses, newClauses },
     commitment: { old: {field: fact|null}, new: {...} },
     commitmentChanges: [{ field, from, to, worse, direction, quotes: { old, new }, label, fromText, toText, say }]
   }
   How: sentences and clauses are cut per language (EN, NL, FR, DE; abbreviations and numbered headings kept whole),
   aligned with a longest-common-subsequence on lightly normalised clauses, unmatched neighbours paired as
   'changed' when their word overlap is high enough, then a word-level diff runs inside each changed clause.
   Commitments (price, minimum term, notice, cancel channel, early-cancel fee, auto-renewal, price-change right)
   are read from each version with Veto's own fine-print rules; every quote is a verbatim sentence of its version.
   Also: Veto.termsDiff = { segment, extract, wordDiff, similarity, sha256, detectLang, FIELDS }.
   UMD, pure, no DOM, no network. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ENGINE = 'veto-diff@1.0.0';
  const core = (function () {
    try { if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./veto-core.js'); } catch (e) { /* optional */ }
    return root && root.Veto && typeof root.Veto.analyze === 'function' ? root.Veto : null;
  })();
  const now = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? function () { return performance.now(); } : function () { return Date.now(); };

  // ------------------------------------------------------------------------------------------------------------
  // Language
  // ------------------------------------------------------------------------------------------------------------
  const STOP = {
    en: /\b(?:the|and|you|your|of|to|is|will|we|our|may|with|this|for|any)\b/g,
    nl: /\b(?:de|het|een|en|je|jouw|uw|van|wordt|niet|wij|we|met|voor|op|is|kan)\b/g,
    fr: /\b(?:le|la|les|des|du|et|vous|votre|est|une|pas|nous|avec|pour|au|aux|sur)\b/g,
    de: /\b(?:der|die|das|und|ist|nicht|wir|sie|du|dein|deine|ihr|mit|für|von|zu|ein|eine|wird|werden|auf|dem|den|oder|bei|wenn|nach)\b/g
  };
  function detectLang(text) {
    const s = String(text || '').toLowerCase().slice(0, 20000);
    let best = 'en', bestN = -1;
    ['en', 'nl', 'fr', 'de'].forEach(function (l) { const m = s.match(STOP[l]); const n = m ? m.length : 0; if (n > bestN) { best = l; bestN = n; } });
    return best;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Segmentation: paragraphs (lines) -> sentences / clauses
  // ------------------------------------------------------------------------------------------------------------
  // Words after which a full stop does not end a sentence (EN, NL, FR legal and everyday abbreviations).
  const ABBR = new Set(('e.g i.e etc vs art arts no nos nr nrs p pp min max approx incl excl cf ca resp viz para sec ' +
    'bv o.a m.a.w d.w.z enz blz zgn ivm i.v.m t.a.v n.a.v nl tel ' +
    'p.ex c.-à-d c-à-d env cf mme mlle mm me ste sté tél st ' +
    'z.b d.h u.a u.u z.t z.zt usw bzw ggf inkl zzgl evtl abs str tel-nr gem lt ' +
    'mr mrs ms dr prof ltd inc co corp vol fig al').split(' '));
  const RE_BULLET = /^(?:[-•–·*]|\(?[a-z0-9]{1,3}[.)])\s+/i;

  function splitLine(line, out, para) {
    let start = 0;
    const re = /[.!?;:]["»”’)\]]*(\s+)/g;
    let m;
    while ((m = re.exec(line))) {
      const end = m.index + m[0].length - m[1].length;   // after the punctuation (and closing quotes)
      const next = line.charAt(m.index + m[0].length);
      const punct = line.charAt(m.index);
      const piece = line.slice(start, end).trim();
      if (!piece) continue;
      if (punct === ';' || punct === ':') {
        // ':' never ends a clause ("Article 5: ..."); ';' only ends a long one followed by a new item or sentence.
        if (punct === ':' || piece.length < 60 || !/^[\p{Lu}\p{N}(•\-–]/u.test(next)) continue;
      } else {
        if (!/^[\p{Lu}\p{N}"«“'(\[•\-–]/u.test(next)) continue;          // "approx. 30" / lowercase next word
        if (punct === '.') {
          if (/^(?:\d+\.)*\d+\.?$/.test(piece)) continue;                 // "3." numbered heading stays with its text
          const w = /(?:^|[\s(])([\p{L}.\-]+)\.$/u.exec(piece.replace(/["»”’)\]]+$/, ''));
          const word = w ? w[1].toLowerCase() : '';
          if (word && (ABBR.has(word) || /^\p{Lu}$/u.test(w[1]))) continue;  // "Art. 5", "J. Peeters"; "17 h." does end
        }
      }
      out.push({ text: piece, para: para });
      start = m.index + m[0].length;
    }
    const rest = line.slice(start).trim();
    if (rest) out.push({ text: rest, para: para });
  }

  /** Cut a terms text into clauses: [{ text, para }]. Every text is a verbatim substring of the input. */
  function segment(text) {
    const out = [];
    const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    let para = 0, blank = true;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) { if (!blank) para++; blank = true; continue; }
      blank = false;
      // a bullet item is its own paragraph
      if (RE_BULLET.test(line) && out.length && out[out.length - 1].para === para) para++;
      splitLine(line, out, para);
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Normalising and similarity
  // ------------------------------------------------------------------------------------------------------------
  function norm(s) {
    return String(s).replace(/[   ]/g, ' ').replace(/[’‘`´]/g, "'").replace(/[“”«»„]/g, '"')
      .replace(/[‐‑‒–—]/g, '-').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  }
  const RE_WORD = /[\p{L}\p{N}]+(?:['’.,/-][\p{L}\p{N}]+)*/gu;
  function words(s) { return (norm(s).toLowerCase().match(RE_WORD) || []); }

  /** LCS length of two arrays (two-row DP). */
  function lcsLen(a, b) {
    if (!a.length || !b.length) return 0;
    let prev = new Uint16Array(b.length + 1), cur = new Uint16Array(b.length + 1);
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : (prev[j] > cur[j - 1] ? prev[j] : cur[j - 1]);
      const t = prev; prev = cur; cur = t; cur.fill(0);
    }
    return prev[b.length];
  }
  /** 0..1: how much of two clauses is the same words in the same order. */
  function similarity(a, b) {
    const wa = Array.isArray(a) ? a : words(a), wb = Array.isArray(b) ? b : words(b);
    if (!wa.length && !wb.length) return 1;
    if (!wa.length || !wb.length) return 0;
    return 2 * lcsLen(wa.slice(0, 300), wb.slice(0, 300)) / (Math.min(wa.length, 300) + Math.min(wb.length, 300));
  }
  const SIM_MIN = 0.45;

  // ------------------------------------------------------------------------------------------------------------
  // Clause alignment
  // ------------------------------------------------------------------------------------------------------------
  const MAX_DP = 2000;   // clauses per side after trimming the common head and tail

  function alignKeys(A, B) {
    // returns pairs [[i, j] | [i, -1] | [-1, j]] in order, exact matches only
    const pairs = [];
    let h = 0;
    while (h < A.length && h < B.length && A[h] === B[h]) { pairs.push([h, h]); h++; }
    let ta = A.length, tb = B.length;
    const tail = [];
    while (ta > h && tb > h && A[ta - 1] === B[tb - 1]) { ta--; tb--; tail.push([ta, tb]); }
    const n = ta - h, m = tb - h;
    let truncated = false;
    if (n && m && n <= MAX_DP && m <= MAX_DP) {
      const W = m + 1;
      const L = new Uint16Array((n + 1) * W);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        L[i * W + j] = A[h + i] === B[h + j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (A[h + i] === B[h + j]) { pairs.push([h + i, h + j]); i++; j++; }
        else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) { pairs.push([h + i, -1]); i++; }
        else { pairs.push([-1, h + j]); j++; }
      }
      while (i < n) pairs.push([h + i++, -1]);
      while (j < m) pairs.push([-1, h + j++]);
    } else {
      if (n > MAX_DP || m > MAX_DP) truncated = true;
      for (let i = 0; i < n; i++) pairs.push([h + i, -1]);
      for (let j = 0; j < m; j++) pairs.push([-1, h + j]);
    }
    for (let k = tail.length - 1; k >= 0; k--) pairs.push(tail[k]);
    return { pairs: pairs, truncated: truncated };
  }

  /** Pair removed and added clauses inside one gap as 'changed' (monotone, maximum total similarity). */
  function pairGap(oldIdx, newIdx, oldW, newW) {
    const p = oldIdx.length, q = newIdx.length;
    const out = [];
    if (!p || !q) {
      oldIdx.forEach(function (i) { out.push([i, -1, 0]); });
      newIdx.forEach(function (j) { out.push([-1, j, 0]); });
      return out;
    }
    if (p * q > 40000) {
      // a very large rewrite: pair by position only, no search
      for (let i = 0; i < Math.max(p, q); i++) {
        const s = i < p && i < q ? similarity(oldW[oldIdx[i]], newW[newIdx[i]]) : 0;
        if (s >= SIM_MIN) out.push([oldIdx[i], newIdx[i], s]);
        else { if (i < p) out.push([oldIdx[i], -1, 0]); if (i < q) out.push([-1, newIdx[i], 0]); }
      }
      return out;
    }
    const sim = [];
    for (let a = 0; a < p; a++) { sim.push([]); for (let b = 0; b < q; b++) sim[a].push(similarity(oldW[oldIdx[a]], newW[newIdx[b]])); }
    // DP: best[a][b] = best total for old[a..], new[b..]
    const best = [], move = [];
    for (let a = 0; a <= p; a++) { best.push(new Float64Array(q + 1)); move.push(new Uint8Array(q + 1)); }
    for (let a = p; a >= 0; a--) for (let b = q; b >= 0; b--) {
      if (a === p && b === q) continue;
      let v = -1, mv = 0;
      if (a < p && b < q && sim[a][b] >= SIM_MIN) { v = sim[a][b] + best[a + 1][b + 1]; mv = 1; }
      if (a < p && best[a + 1][b] > v) { v = best[a + 1][b]; mv = 2; }
      if (b < q && best[a][b + 1] > v) { v = best[a][b + 1]; mv = 3; }
      best[a][b] = v; move[a][b] = mv;
    }
    let a = 0, b = 0;
    const dels = [], adds = [];
    const flush = function () { dels.forEach(function (i) { out.push([i, -1, 0]); }); adds.forEach(function (j) { out.push([-1, j, 0]); }); dels.length = 0; adds.length = 0; };
    while (a < p || b < q) {
      const mv = move[a][b];
      if (mv === 1) { flush(); out.push([oldIdx[a], newIdx[b], sim[a][b]]); a++; b++; }
      else if (mv === 2) { dels.push(oldIdx[a]); a++; }
      else { adds.push(newIdx[b]); b++; }
    }
    flush();
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Word-level diff inside a changed clause
  // ------------------------------------------------------------------------------------------------------------
  const RE_TOKEN = /[\p{L}\p{N}]+(?:['’.,/-][\p{L}\p{N}]+)*\s*|[^\s\p{L}\p{N}]\s*|\s+/gu;
  function tokens(s) { return String(s).match(RE_TOKEN) || []; }
  function tkey(t) { return norm(t).toLowerCase(); }

  /** [{ op: '='|'-'|'+', text, oldText? }]: '=' oldText + '-' texts rebuild the old clause; '=' text + '+' texts the new one
      (an '=' run can differ in case or spacing only, so it carries both spellings). */
  function wordDiff(a, b) {
    const ta = tokens(a), tb = tokens(b);
    if (ta.length > 600 || tb.length > 600) return [{ op: '-', text: String(a) }, { op: '+', text: String(b) }];
    const ka = ta.map(tkey), kb = tb.map(tkey);
    const n = ta.length, m = tb.length, W = m + 1;
    const L = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      L[i * W + j] = ka[i] === kb[j] && ka[i] !== '' ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    }
    const raw = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (ka[i] === kb[j] && ka[i] !== '') { raw.push({ op: '=', text: tb[j], oldText: ta[i] }); i++; j++; }
      else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) { raw.push({ op: '-', text: ta[i] }); i++; }
      else { raw.push({ op: '+', text: tb[j] }); j++; }
    }
    while (i < n) raw.push({ op: '-', text: ta[i++] });
    while (j < m) raw.push({ op: '+', text: tb[j++] });

    // Semantic clean-up: a tiny equal island ("de", ",", a space) between two edits joins the edit, so a reader
    // sees "6 mois" -> "12 mois" as one replacement and not as confetti.
    for (let k = 1; k < raw.length - 1; k++) {
      const r = raw[k];
      if (r.op !== '=') continue;
      const core = r.text.trim();
      if (core.length > 3 || /\p{N}/u.test(core)) continue;
      if (raw[k - 1].op === '=' || raw[k + 1].op === '=') continue;
      raw.splice(k, 1, { op: '-', text: r.oldText }, { op: '+', text: r.text });
      k++;
    }
    // group: inside each run of edits, all deletions first, then all additions; merge neighbours of the same kind
    const out = [];
    let dels = '', adds = '';
    const flush = function () { if (dels) out.push({ op: '-', text: dels }); if (adds) out.push({ op: '+', text: adds }); dels = ''; adds = ''; };
    raw.forEach(function (r) {
      if (r.op === '-') dels += r.text;
      else if (r.op === '+') adds += r.text;
      else { flush(); const last = out[out.length - 1]; if (last && last.op === '=') { last.text += r.text; last.oldText += r.oldText; } else out.push({ op: '=', text: r.text, oldText: r.oldText }); }
    });
    flush();
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Commitments in one version of the terms
  // ------------------------------------------------------------------------------------------------------------
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, thirty: 30,
    een: 1, 'één': 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12, veertien: 14, dertig: 30,
    un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quatorze: 14, trente: 30,
    ein: 1, eine: 1, zwei: 2, drei: 3, fünf: 5, sechs: 6, sieben: 7, zehn: 10, 'zwölf': 12, vierzehn: 14, 'dreißig': 30 };
  // Durations: one small rule finds every "<number> <unit>"; the context rules below look only at the text just
  // before and after it. (One big rule with a duration inside every alternative took hundreds of ms to compile.)
  const LAT = 'A-Za-zÀ-ÖØ-öø-ÿœŒ';   // Latin letters (no 'u' flag: faster to compile)
  const RE_DUR = new RegExp('\\b(\\d{1,3}|[a-zà-ÿß]{2,9})[\\s\\u00a0-]?(hours?|days?|weeks?|months?|years?|uur|uren|dag(?:en)?|weken|week|maand(?:en)?|jaren|jaar|heures?|jours?|semaines?|mois|années?|ans?|stunden?|tag(?:e|en)?|wochen?|monat(?:e|en|s)?|jahr(?:e|en)?)(?![' + LAT + '])', 'gi');
  const RE_HAS_NUM = new RegExp('\\d|\\b(?:' + Object.keys(NUMW).join('|') + ')\\b', 'i');
  const AP = "['’]";
  function R(src) { return new RegExp(src, 'i'); }
  function unitOf(u) {
    u = u.toLowerCase();
    if (/^(?:hour|uur|uren|heure|stunde)/.test(u)) return 'hour';
    if (/^(?:day|dag|jour|tag)/.test(u)) return 'day';
    if (/^(?:week|weken|semaine|woche)/.test(u)) return 'week';
    if (/^(?:month|maand|mois|monat)/.test(u)) return 'month';
    return 'year';
  }
  /** Every duration in a clause: [{ n, unit, days, months, index, end }]. */
  function durations(s) {
    const out = [];
    if (!RE_HAS_NUM.test(s)) return out;
    RE_DUR.lastIndex = 0;
    let m;
    while ((m = RE_DUR.exec(s))) {
      const raw = m[1].toLowerCase();
      const n = /^\d/.test(raw) ? Number(raw) : (Object.prototype.hasOwnProperty.call(NUMW, raw) ? NUMW[raw] : null);
      if (n == null) { RE_DUR.lastIndex = m.index + 1; continue; }
      const unit = unitOf(m[2]);
      const days = unit === 'hour' ? n / 24 : unit === 'day' ? n : unit === 'week' ? n * 7 : unit === 'month' ? n * 30 : n * 365;
      const months = unit === 'year' ? n * 12 : unit === 'month' ? n : Math.round(days / 30.4 * 10) / 10;
      out.push({ n: n, unit: unit, days: days, months: months, index: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  /** First duration whose context fits a rule: before-rule (anchored at $), after-rule (anchored at ^), or both of a pair. */
  function durIn(s, durs, rule) {
    for (let i = 0; i < durs.length; i++) {
      const d = durs[i];
      const before = s.slice(Math.max(0, d.index - 70), d.index), after = s.slice(d.end, d.end + 40);
      if ((rule.b && rule.b.test(before)) || (rule.a && rule.a.test(after)) || (rule.pb && rule.pb.test(before) && rule.pa.test(after))) {
        return { dur: d, match: s.slice(Math.max(0, d.index - 40), Math.min(s.length, d.end + 20)) };
      }
    }
    return null;
  }

  // cheap keyword gates: the duration rules only run on clauses that could hold one
  const GATE_MIN = /minim|initial|fixed|commit|lock|tied|looptijd|duur|termijn|periode|verbintenis|engag|durée|période|laufzeit|mindest|bindung|gebunden|binde|vertragsdauer|vertragsl/i;
  const GATE_NOTICE = /notice|before|prior|advance|opzeg|voor|vooraf|préavis|avant|frist|vor|spätestens|mindestens/i;

  const RE_CANCEL = /cancel|terminat|unsubscri|end your|stop your|opzeg|stopzet|beëindig|stopp|résili|annul|mettre fin|désabonn|kündig/i;

  const MIN_RULE = {
    b: R('(?:minimum\\s(?:term|period|duration|commitment(?:\\speriod)?|contract(?:\\s(?:period|term))?|subscription(?:\\s(?:period|term))?)(?:\\sof|\\sis|\\sshall be|:)?' +
      '|(?:initial|fixed)\\s(?:term|period|commitment)(?:\\sof|\\sis|:)?|commit(?:ted|ment)?\\s(?:to|for)(?:\\sa\\s(?:period|minimum)\\sof)?|(?:locked|tied)\\sin\\sfor' +
      '|(?:minimale|minimum|vaste|initiële|eerste)\\s?(?:looptijd|duur|contractduur|termijn|periode)(?:\\svan|\\sis|\\sbedraagt|:)?' +
      '|(?:minimumduur|minimumlooptijd|verbintenis(?:speriode)?|looptijd)(?:\\svan|\\sis|\\sbedraagt|:)' +
      '|(?:période|durée)\\s(?:d' + AP + 'engagement|minimale|minimum|initiale)(?:\\sd' + AP + 'engagement)?(?:\\sde|\\sest de|\\sest fixée à|:)?' +
      '|engagement(?:\\s(?:minimum|minimal|initial|ferme))?(?:\\sde|\\sd' + AP + 'une durée de|\\ssur|\\spour)|engag\\w+[^.!?]{0,20}(?:pour|pendant)' +
      '|(?:mindest(?:vertrags)?laufzeit|vertragslaufzeit|erstlaufzeit|laufzeit|mindestbindung|bindungsfrist|mindestvertragsdauer|mindestdauer|vertragsdauer)(?:\\svon|\\sbeträgt|\\sist|:)?' +
      '|(?:bindest|bindet|binden|gebunden|bindung)\\s(?:dich\\s|dir\\s|sich\\s)?(?:für\\s|an\\s)?(?:uns\\s)?(?:zunächst\\s)?(?:für\\s)?' +
      '|(?:läuft|laufen)\\s(?:zunächst\\s|erstmal\\s)?(?:für\\s)?)' +
      '\\s?(?:at least\\s|minstens\\s|ten minste\\s|mindestens\\s|zunächst\\s)?$'),
    a: R('^\\s(?:(?:minimum|initial|fixed)\\s(?:term|period|commitment|contract)|d' + AP + 'engagement|minimum|ferme|mindest\\w*|vertragslaufzeit|laufzeit|bindung|erstlaufzeit)')
  };
  const RE_MIN_NONE = R(
    'no\\s(?:minimum\\s(?:term|period|commitment|duration)|commitment|lock-?in|fixed term)|without\\s(?:a\\s)?(?:minimum term|commitment)|month-to-month|rolling monthly|monthly rolling' +
    '|geen\\s(?:minimale\\s|minimum|vaste\\s)?(?:looptijd|duur|verbintenis|contractduur)|zonder\\s(?:vaste looptijd|verbintenis|minimale looptijd)|maandelijks opzegbaar' +
    '|sans\\s(?:engagement|durée minimale|période d' + AP + 'engagement)|aucune?\\s(?:durée minimale|engagement|période d' + AP + 'engagement)' +
    '|keine\\s(?:mindest\\w*|vertragsbindung|bindung|laufzeit|vertragslaufzeit)|ohne\\s(?:mindest\\w*|vertragsbindung|bindung|feste\\w*\\s\\w+)|monatlich kündbar|monatsweise kündbar');

  const NOTICE_RULE = {
    b: R('(?:notice(?:\\speriod)?(?:\\sof|\\sis|:)(?:\\sat least)?|opzeg(?:termijn|periode)(?:\\svan|\\sis|\\sbedraagt|:)?(?:\\s(?:minstens|minimaal|ten minste))?|préavis(?:\\sminimum)?(?:\\sde|\\sd' + AP + ')|kündigungsfrist(?:\\sbeträgt|\\sist|\\svon|:)?(?:\\s(?:mindestens|von))?|frist\\s(?:von|beträgt|:)|mit\\seiner\\sfrist\\svon)\\s?$'),
    a: R('^(?:' + AP + 's?)?\\s(?:written\\s|prior\\s|advance\\s)?notice'),
    pb: R('(?:at least|no later than|minimum of|minstens|minimaal|uiterlijk|ten minste|ten laatste|au moins|au plus tard|minimum|mindestens|spätestens|bis spätestens|frühestens)\\s$'),
    pa: R('^\\s(?:before|prior to|in advance|voor|vóór|op voorhand|vooraf|voordien|avant|vor\\s|zum\\s(?:ende|ablauf|monatsende|jahresende)|im voraus|vorher|vorab)')
  };
  const RE_NOTICE_NONE = R('no notice period|without (?:any )?notice|geen opzegtermijn|zonder opzegtermijn|sans préavis|keine kündigungsfrist|ohne kündigungsfrist');
  const RE_NOTICE_NOUN = /notice period|opzegtermijn|opzegperiode|préavis|kündigungsfrist/i;
  const RE_PROVIDER_CHANGE_DE = /(?:änder|anpass|erhöh|erhoeh)\w*[^.!?]{0,60}\b(?:preis\w*|gebühr\w*|entgelt\w*|tarif\w*|bedingung\w*|konditionen)|\b(?:preis|gebühr|entgelt|tarif)\w*[^.!?]{0,40}(?:änder|anpass|erhöh)/i;
  const RE_PROVIDER_CHANGE = /\b(?:change|modif|wijzig|increase|augment|verhog|aanpass|amend|revis|révis|adjust|adapt|index)\w*[^.!?]{0,60}\b(?:prices?|fees?|rates?|tarif|tarifs|tarieven|prijs|prijzen|terms|conditions|voorwaarden)\b|\b(?:prices?|fees?|rates?|tarif|tarifs|tarieven|prijs|prijzen)\b[^.!?]{0,40}\b(?:change|modif|wijzig|increase|augment|verhog|aanpass|revis|révis|adjust|index)/i;

  const CH = {
    online: /online|in (?:your|the) (?:account|app|settings|profile)|account settings|\bsettings\b|via (?:je|jouw|uw|de) (?:account|app|instellingen|profiel)|in (?:je|jouw|uw|de) (?:account|app|instellingen)|instellingen|en ligne|espace client|(?:votre|ton) (?:compte|espace|profil)|dans l['’]app|paramètres|réglages|in (?:one|1|één) (?:click|klik)|en (?:un|1) clic|(?:im|in\s(?:deinem|ihrem|dem|unserem)|über\s(?:dein|ihr|das|unser)\w*)\s?(?:kunden)?(?:konto|portal|bereich|profil)|in\s(?:den|deinen)\s(?:einstellungen|kontoeinstellungen)|in der app|über die app|per klick|mit einem klick|auf der website|über die website|über unsere (?:web)?seite/i,
    email: /e-?mail|courriel/i,
    phone: /phone|telephone|calling|call (?:us|our)|telefon|téléphone|appel(?:ant|ez|er)|bellen|bel ons|anruf|anrufen|hotline|kundenservice anrufen/i,
    post: /by (?:post|letter|mail)|registered (?:letter|mail|post)|in writing|per (?:aangetekende )?(?:brief|post)|aangetekend|schriftelijk|par (?:courrier|lettre|voie postale)|lettre recommandée|recommandé|schriftlich|per (?:brief|post|einschreiben)|postalisch|einschreiben|brieflich|in schriftform/i,
    'in person': /in person|in (?:a |one of our )?(?:store|shop)|in de winkel|ter plaatse|en (?:agence|magasin|boutique)|vor ort|in (?:der|einer unserer) filiale|im (?:geschäft|laden)|persönlich/iu
  };
  const CH_RANK = { online: 0, email: 1, phone: 2, post: 3, 'in person': 3 };
  const RE_CH_DENIED = /(?:not|niet|pas|geen|cannot|can't|ne peut pas|impossible|nicht|kein\w*|weder)[^.!?]{0,25}(?:online|en ligne|e-?mail|\bapp\b|website|site|webseite)/i;
  const RE_ONLY = /\bonly\b|solely|exclusively|\bmust\b|uitsluitend|\benkel\b|\balleen\b|slechts|uniquement|exclusivement|seulement|\bdoit\b|\bdient\b|\bnur\b|ausschließlich|ausschliesslich|lediglich|\bmuss\b|\bmusst\b|\bmüssen/i;

  const RE_FEE = R(
    'early[- ](?:termination|cancell?ation|exit)\\s(?:fee|charge|penalty)|(?:termination|cancell?ation|exit)\\s(?:fee|charge|penalty)' +
    '|remaining\\s(?:months?|instal?ments|payments|monthly (?:fees|payments))[^.!?]{0,60}(?:due|payable|charged|billed|owed|invoiced)' +
    '|(?:pay|charged?|owe|billed)[^.!?]{0,40}(?:remaining|rest of the)\\s(?:months?|term|contract|period)' +
    '|(?:opzeg|verbrekings|beëindigings|afkoop|annulerings)(?:vergoeding|kosten|boete)|(?:resterende|overige|openstaande)\\s(?:maanden|termijnen|maandbedragen|looptijd)[^.!?]{0,60}(?:verschuldigd|aangerekend|gefactureerd|betalen)' +
    '|frais de (?:résiliation|rupture)(?: anticipée)?|indemnité de (?:résiliation|rupture)|(?:mensualités|mois|échéances) restant(?:e?s)?[^.!?]{0,60}(?:dus?|dues|facturé\\w*|exigibles?|payables?)' +
    '|kündigungsgebühr|stornogebühr|stornierungsgebühr|vertragsstrafe|(?:vorzeitige|frühzeitige)[rn]?\\s(?:kündigung|beendigung)[^.!?]{0,40}(?:gebühr|kosten|entgelt)' +
    '|(?:verbleibende|restliche|übrige)n?\\s(?:monate|monatsraten|raten|monatsbeiträge|laufzeit)[^.!?]{0,60}(?:fällig|zahlen|bezahlen|berechnet|in rechnung|zu zahlen|gezahlt)' +
    '|(?:zahlst|zahlen|musst|schuldest|berechnen)[^.!?]{0,40}(?:restlaufzeit|(?:restlichen|verbleibenden|übrigen)\\s(?:monate|raten|laufzeit|beiträge))');
  const RE_FEE_NONE = R(
    'no\\s(?:early[- ])?(?:termination|cancell?ation|exit)\\s(?:fee|charge|penalt)|(?:free of charge|without (?:any )?(?:fees?|charges?|penalt\\w*|costs?))' +
    '|(?:geen|zonder)\\s(?:opzeg|verbrekings|annulerings)?(?:kosten|vergoeding|boete)|kosteloos|gratis op(?:zeg|te zeggen)' +
    '|sans (?:frais|pénalité|indemnité)|aucuns? frais|gratuitement' +
    '|keine\\s(?:kündigungs|stornierungs|abschluss)?(?:gebühr|gebühren|kosten|strafe)|ohne\\s(?:kündigungs)?(?:gebühr|gebühren|kosten|vertragsstrafe)|kostenlos(?:e[rn]?)?\\s(?:kündigung|kündbar)|gebührenfrei|kostenfrei kündbar');

  const RE_RENEW = R(
    '(?:automatically|tacitly) renew(?:s|ed)?|renews? (?:automatically|every|each)|auto-?renew(?:al|s)?|automatic renewal|renews? (?:monthly|yearly|annually)' +
    '|(?:stilzwijgend|automatisch) (?:verlengd|hernieuwd|vernieuwd)|(?:stilzwijgende|automatische) verlenging|loopt automatisch door|wordt (?:telkens |steeds |elke maand |maandelijks |jaarlijks )?(?:automatisch |stilzwijgend )?verlengd' +
    '|tacite(?:ment)? recondu\\w+|reconduction tacite|renouvel(?:é|ée|le|lement) (?:automatique(?:ment)?|tacite(?:ment)?)|automatiquement (?:renouvelée?|reconduite?)|se renouvelle (?:automatiquement|chaque)' +
    '|verlängert sich|verlängern sich|(?:automatische|stillschweigende)\\s(?:vertrags)?verlängerung|läuft\\s(?:automatisch|stillschweigend)\\sweiter|(?:automatisch|stillschweigend)\\sverlängert');
  const RE_RENEW_NONE = R(
    "(?:does not|doesn't|will not|won't|is not) (?:automatically )?renew|no automatic renewal|ends automatically|niet (?:automatisch|stilzwijgend) verlengd|geen (?:automatische|stilzwijgende) verlenging|stopt automatisch" +
    '|(?:n' + AP + 'est|ne sera) pas (?:reconduit|renouvel)|sans (?:reconduction|renouvellement)|prend fin automatiquement' +
    '|verlängert sich nicht|nicht (?:automatisch|stillschweigend) verlängert|keine (?:automatische|stillschweigende) (?:vertrags)?verlängerung|endet automatisch|endet von selbst|läuft automatisch aus');
  const RENEW_PERIOD_RULE = {
    b: R('(?:(?:for|by)\\s(?:a\\s(?:further|new)\\s|another\\s)?(?:period of\\s|term of\\s)?|(?:voor|met)\\s(?:een\\s)?(?:nieuwe\\s)?(?:periode|termijn)\\svan\\s|pour\\s(?:une\\s)?(?:nouvelle\\s)?(?:période|durée)\\sde\\s|(?:um|für)\\s(?:jeweils\\s)?(?:weitere\\s)?|jeweils\\s(?:um\\s|für\\s)?(?:weitere\\s)?)$')
  };
  const RE_MONTHLY = /\b(?:every|each) month|\bmonthly\b|elke maand|maandelijks|chaque mois|mensuellement|de mois en mois|jeden monat|monatlich|monatsweise/i;
  const RE_YEARLY = /\b(?:every|each) year|\byearly\b|annually|elk jaar|jaarlijks|chaque année|annuellement|jedes jahr|jährlich|jahrweise/i;

  const RE_PRICE_RIGHT = R(
    '(?:may|can|reserves? the right to|will)\\s(?:change|increase|adjust|modify|revise|raise)[^.!?]{0,40}(?:price|fee|rate|tariff|subscription)' +
    '|(?:price|fee|rate)s?\\s(?:may|can|will|are subject to|is subject to)[^.!?]{0,30}(?:change|increase|rise|adjust|index)' +
    '|(?:kan|mag|kunnen|behoudt zich het recht voor)[^.!?]{0,40}(?:prijs|prijzen|tarief|tarieven)[^.!?]{0,30}(?:wijzigen|verhogen|aanpassen|indexeren)' +
    '|(?:prijs|prijzen|tarief|tarieven)[^.!?]{0,40}(?:kunnen|kan|worden)[^.!?]{0,30}(?:gewijzigd|verhoogd|aangepast|geïndexeerd)' +
    '|(?:peut|peuvent|pourra|se réserve le droit de)[^.!?]{0,30}(?:modifier|augmenter|réviser|adapter|indexer)[^.!?]{0,30}(?:prix|tarifs?)' +
    '|(?:prix|tarifs?)[^.!?]{0,40}(?:peu(?:t|vent)|pourr\\w+|sont susceptibles)[^.!?]{0,30}(?:modifi|augment|révis|évolu|index)' +
    '|(?:behalten|behält)\\s(?:\\w+\\s){0,2}vor[^.!?]{0,60}(?:preis|entgelt|gebühr|tarif)\\w*[^.!?]{0,60}(?:ändern|anzupassen|erhöhen)' +
    '|(?:preise?|entgelte?|gebühren?|tarife?)[^.!?]{0,40}(?:können|kann|dürfen|darf|werden)[^.!?]{0,30}(?:geändert|angepasst|erhöht|ändern|anpassen|erhöhen)' +
    '|wir\\s(?:können|dürfen)[^.!?]{0,40}(?:preise?|entgelte?|gebühren?)[^.!?]{0,30}(?:ändern|anpassen|erhöhen)|preis(?:änderung|erhöhung|anpassung)\\w*[^.!?]{0,30}vorbehalt|preisanpassungs(?:klausel|recht)');
  const RE_PRICE_FIXED = R('(?:price|prijs|prix|tarif)[^.!?]{0,40}\\s(?:is|are|blijft|est|reste)\\s(?:fixed|guaranteed|locked|gegarandeerd|vast|garanti|fixe|bloqué)|will not (?:change|increase) (?:the |your )?price|vaste prijs|prijsgarantie|prix (?:fixe|garanti|bloqué)|tarif (?:fixe|garanti)|festpreis|preisgarantie|keine preiserhöhung|preise?\\s(?:bleiben|bleibt)\\s(?:\\w+\\s)?(?:gleich|konstant|unverändert|fest)|preis(?:e)?[^.!?]{0,40}\\s(?:ist|sind)\\s(?:fest|garantiert|fix)');
  const ANY_NOTICE_RULE = {
    b: R('(?:notice\\sof|préavis\\sde|minstens|ten minste|frist\\svon|ankündigung\\svon|mindestens|spätestens)\\s$'),
    a: R('^(?:(?:' + AP + 's?)?\\s(?:written\\s|prior\\s|advance\\s)?notice|\\s(?:op voorhand|vooraf|vooraleer|voordat|vorher|vorab|im voraus|zuvor|vorankündigung|ankündigung|frist))')
  };
  // Money comes from the engine's one parser (Veto.util.findPrices); the stand-in below follows the same grammar for when the core is
  // not loaded: every EU currency + USD/GBP/CHF/CAD, space/dot/comma/apostrophe grouping, either decimal separator, whole numerals only.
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
  const RE_MONEY = new RegExp(PRICE, 'gi');
  const CUR_MAP = { '€': 'EUR', '$': 'USD', eur: 'EUR', euro: 'EUR', euros: 'EUR', 'us$': 'USD', usd: 'USD', 'ca$': 'CAD', 'cdn$': 'CAD', 'c$': 'CAD', cad: 'CAD', 'au$': 'AUD', 'a$': 'AUD', aud: 'AUD', '£': 'GBP', gbp: 'GBP', chf: 'CHF', sfr: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', pln: 'PLN', 'zł': 'PLN', czk: 'CZK', 'kč': 'CZK', huf: 'HUF', ron: 'RON', lei: 'RON', bgn: 'BGN', 'лв': 'BGN', isk: 'ISK', franken: 'CHF', franc: 'CHF', francs: 'CHF', pfund: 'GBP', 'złoty': 'PLN', zloty: 'PLN', 'złotych': 'PLN', zlotych: 'PLN', forint: 'HUF', forints: 'HUF', kronen: 'SEK', kroner: 'NOK', kronor: 'SEK', kr: 'XKR', ':': 'XKR' };
  function amountOf(raw) {
    const s = String(raw).replace(/[\s\u00a0\u202f\u2009'\u2019]/g, '').replace(/(?:,-|[.,][-\u2013])$/, '');
    if (/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2}$/.test(s)) { const d = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'; return Math.round(amountOf(s.slice(0, -2)) * 100 + d.indexOf(s[s.length - 2]) * 10 + d.indexOf(s[s.length - 1])) / 100; }
    const d = s.indexOf('.') >= 0, c = s.indexOf(',') >= 0;
    if (d && c) { const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','; return Number(s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.')); }
    if (d || c) {
      const parts = s.split(d ? '.' : ',');
      if (parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0')) return Number(parts.join(''));
      return Number(parts[0] + '.' + parts[1]);
    }
    return Number(s);
  }
  /** Every money amount in a clause: [{ amount, currency, index, end }] (credits are negative). */
  function moneyIn(s) {
    s = String(s);
    if (core && core.util && typeof core.util.findPrices === 'function') {
      return core.util.findPrices(s).map(function (p) { return { amount: p.amount, currency: p.currency, index: p.index, end: p.index + p.quote.length }; });
    }
    const re = new RegExp(RE_MONEY.source, 'gi'), out = [];
    let m, k = 0;
    while ((m = re.exec(s)) && k++ < 200) {
      const cmp = RE_COMPACT_PRICE.exec(m[0]);   // "19€99" is 19.99: major and minor units around the symbol
      const nm = cmp ? { 0: cmp[1], index: 0 } : new RegExp(NUM).exec(m[0]);
      if (!nm) continue;
      let amount = cmp ? Math.round(amountOf(cmp[1]) * 100 + Number(cmp[3].replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]/g, function (c) { return '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'.indexOf(c); }))) / 100 : amountOf(nm[0]);
      if (!isFinite(amount)) continue;
      const tok = cmp ? cmp[2] : (m[0].slice(0, nm.index) + m[0].slice(nm.index + nm[0].length)).replace(/[\s.\-\u2212]/g, '').toLowerCase();
      if ((/[\-\u2212]\s?$/.test(m[0].slice(0, nm.index))) || (m.index > 0 && /[\-\u2212]/.test(s[m.index - 1]) && (m.index < 2 || !/[\w\u00c0-\u024f]/.test(s[m.index - 2])))) amount = -Math.abs(amount);
      out.push({ amount: amount, currency: CUR_MAP[tok] || (/^[a-z]{3}$/.test(tok) ? tok.toUpperCase() : 'EUR'), index: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  const RE_PER = /^[^.!?€$£\d]{0,40}?(?:\/\s?|\bper\s|\ba\s|\ban\s|\bpar\s|\bchaque\s|\bevery\s|\beach\s|\belke\s|\bp\.\s?|\bpro\s|\bje\s|\bim\s|\bjed(?:en|es|e)\s)(month|maand|mois|monat|year|jaar|an|année|jahr|week|woche|semaine)(?![A-Za-zÀ-ÖØ-öø-ÿœŒ])|^[^.!?€$£\d]{0,40}?\b(monthly|maandelijks|mensuel[a-zà-ÿ]*|yearly|annually|annuel[a-zà-ÿ]*|jaarlijks|monatlich|jährlich|wöchentlich)(?![A-Za-zÀ-ÖØ-öø-ÿœŒ])/i;

  function periodName(w) {
    w = w.toLowerCase();
    if (/^(?:month|maand|mois|monthly|maandelijks|mensuel|monat)/.test(w)) return 'month';
    if (/^(?:week|semaine|woche|wöchentl)/.test(w)) return 'week';
    return 'year';
  }

  /** Read the commitments of one terms version. Each fact = { value, quote, ... } with a verbatim quote, or null. */
  function extract(text, opts) {
    const o = opts || {};
    const clauses = Array.isArray(text) ? text : segment(text).map(function (c) { return c.text; });
    const facts = { price: null, minTerm: null, noticePeriod: null, cancelChannel: null, earlyCancelFee: null, autoRenew: null, priceChange: null };

    let minNone = null, noticeNone = null, feeNone = null, renewNone = null, fixedPrice = null;
    let chEasy = null, chOnly = null;
    for (let i = 0; i < clauses.length; i++) {
      const s = clauses[i];
      const isProvider = RE_PROVIDER_CHANGE.test(s) || RE_PROVIDER_CHANGE_DE.test(s);
      const durs = durations(s);
      // price with a period
      if (!facts.price) {
        const prices = moneyIn(s);
        for (let k = 0; k < prices.length; k++) {
          const pr = prices[k], amount = pr.amount;
          if (!(amount > 0)) continue;
          const after = s.slice(pr.end);
          const pm = RE_PER.exec(after);
          if (!pm) continue;
          const period = periodName(pm[1] || pm[2]);
          facts.price = { value: { amount: amount, currency: pr.currency, period: period, perMonth: Math.round((period === 'year' ? amount / 12 : period === 'week' ? amount * 52 / 12 : amount) * 100) / 100 }, quote: s };
          break;
        }
      }
      // minimum term
      if (!facts.minTerm) {
        const d = GATE_MIN.test(s) ? durIn(s, durs, MIN_RULE) : null;
        if (d && d.dur.months >= 1) facts.minTerm = { value: d.dur.months, dur: d.dur, quote: s, match: d.match };
        else if (!minNone && RE_MIN_NONE.test(s)) minNone = { value: 0, quote: s };
      }
      // notice the customer must give
      if (!facts.noticePeriod && !isProvider) {
        const d = GATE_NOTICE.test(s) ? durIn(s, durs, NOTICE_RULE) : null;
        if (d && (RE_CANCEL.test(s) || RE_NOTICE_NOUN.test(d.match) || RE_RENEW.test(s))) facts.noticePeriod = { value: d.dur.days, dur: d.dur, quote: s, match: d.match };
        else if (!noticeNone && RE_NOTICE_NONE.test(s) && RE_CANCEL.test(s)) noticeNone = { value: 0, quote: s };
      }
      // how to cancel
      if (RE_CANCEL.test(s)) {
        const denied = RE_CH_DENIED.test(s);
        const found = Object.keys(CH).filter(function (k) { return CH[k].test(s) && !(denied && (k === 'online' || k === 'email')); });
        if (found.length) {
          const easiest = found.sort(function (a, b) { return CH_RANK[a] - CH_RANK[b]; })[0];
          const f = { value: easiest, all: found, quote: s };
          if (RE_ONLY.test(s) && !chOnly) chOnly = f;
          if (!chEasy || CH_RANK[easiest] < CH_RANK[chEasy.value]) chEasy = f;
        }
      }
      // early-cancel fee
      if (!facts.earlyCancelFee) {
        if (RE_FEE_NONE.test(s) && RE_CANCEL.test(s)) { if (!feeNone) feeNone = { value: false, quote: s }; }
        else if (RE_FEE.test(s)) {
          facts.earlyCancelFee = { value: true, quote: s };
        }
      }
      // automatic renewal
      if (!facts.autoRenew) {
        if (RE_RENEW_NONE.test(s)) { if (!renewNone) renewNone = { value: { on: false, months: null }, quote: s }; }
        else if (RE_RENEW.test(s)) {
          const d = durIn(s, durs, RENEW_PERIOD_RULE);
          const months = d ? d.dur.months : RE_MONTHLY.test(s) ? 1 : RE_YEARLY.test(s) ? 12 : null;
          facts.autoRenew = { value: { on: true, months: months }, quote: s };
        }
      }
      // the company's right to change the price
      if (!facts.priceChange) {
        if (RE_PRICE_RIGHT.test(s)) {
          const d = durIn(s, durs, ANY_NOTICE_RULE);
          facts.priceChange = { value: { on: true, noticeDays: d ? d.dur.days : null }, quote: s };
        } else if (!fixedPrice && RE_PRICE_FIXED.test(s)) fixedPrice = { value: { on: false, noticeDays: null }, quote: s };
      }
    }
    if (!facts.minTerm && minNone) facts.minTerm = minNone;
    if (!facts.noticePeriod && noticeNone) facts.noticePeriod = noticeNone;
    facts.cancelChannel = chOnly || chEasy;
    if (!facts.earlyCancelFee && feeNone) facts.earlyCancelFee = feeNone;
    if (!facts.autoRenew && renewNone) facts.autoRenew = renewNone;
    if (!facts.priceChange && fixedPrice) facts.priceChange = fixedPrice;

    // Second opinion from the engine's own fine-print X-ray for what these rules missed (same rule family).
    if (core && o.useCore !== false && (!facts.minTerm || !facts.cancelChannel)) {
      try {
        const joined = clauses.join('\n');
        const rep = core.analyze({ text: '', elements: [], terms: [{ source: 'terms', text: joined }], lang: o.lang }, { useTiny: false });
        const c = rep && rep.commitment;
        const sentenceOf = function (q) { for (let i = 0; i < clauses.length; i++) if (clauses[i].indexOf(q) >= 0 || q.indexOf(clauses[i]) >= 0) return clauses[i]; return null; };
        if (!facts.minTerm && c && c.minTerm && !c.minTerm.prepaid && typeof c.minTerm.value === 'number' && c.minTerm.value >= 1) {
          const q = sentenceOf(c.minTerm.quote);
          if (q) facts.minTerm = { value: c.minTerm.value, dur: { n: c.minTerm.value, unit: 'month', days: c.minTerm.value * 30, months: c.minTerm.value }, quote: q, via: 'core' };
        }
        if (!facts.cancelChannel && c && c.cancelPath && CH_RANK[c.cancelPath.value] != null) {
          const q = sentenceOf(c.cancelPath.quote);
          if (q) facts.cancelChannel = { value: c.cancelPath.value, all: [c.cancelPath.value], quote: q, via: 'core' };
        }
      } catch (e) { /* the diff works without the engine */ }
    }
    return facts;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Comparing commitments
  // ------------------------------------------------------------------------------------------------------------
  const FIELDS = ['price', 'minTerm', 'noticePeriod', 'cancelChannel', 'earlyCancelFee', 'autoRenew', 'priceChange'];
  const LABEL = {
    price: { en: 'Price', nl: 'Prijs', fr: 'Prix', de: 'Preis' },
    minTerm: { en: 'Minimum term', nl: 'Minimale looptijd', fr: 'Durée minimale d’engagement', de: 'Mindestlaufzeit' },
    noticePeriod: { en: 'Notice to cancel', nl: 'Opzegtermijn', fr: 'Préavis de résiliation', de: 'Kündigungsfrist' },
    cancelChannel: { en: 'How to cancel', nl: 'Hoe je opzegt', fr: 'Comment résilier', de: 'So kündigst du' },
    earlyCancelFee: { en: 'Fee for leaving early', nl: 'Vergoeding als je vroeger stopt', fr: 'Frais de résiliation anticipée', de: 'Gebühr bei vorzeitigem Ende' },
    autoRenew: { en: 'Renews by itself', nl: 'Verlengt automatisch', fr: 'Reconduction automatique', de: 'Verlängert sich automatisch' },
    priceChange: { en: 'Right to change the price', nl: 'Recht om de prijs te wijzigen', fr: 'Droit de modifier le prix', de: 'Recht, den Preis zu ändern' }
  };
  const W = {
    notStated: { en: 'not stated', nl: 'niet vermeld', fr: 'non mentionné', de: 'nicht angegeben' },
    worse: { en: 'worse for you', nl: 'slechter voor jou', fr: 'moins favorable pour vous', de: 'schlechter für dich' },
    better: { en: 'better for you', nl: 'beter voor jou', fr: 'plus favorable pour vous', de: 'besser für dich' },
    unclear: { en: 'check the new text', nl: 'lees de nieuwe tekst', fr: 'lisez le nouveau texte', de: 'lies den neuen Text' },
    changed: { en: 'changed', nl: 'gewijzigd', fr: 'modifié', de: 'geändert' },
    yes: { en: 'yes', nl: 'ja', fr: 'oui', de: 'ja' },
    no: { en: 'no', nl: 'nee', fr: 'non', de: 'nein' }
  };
  const UNIT_W = {
    hour: { en: ['hour', 'hours'], nl: ['uur', 'uur'], fr: ['heure', 'heures'], de: ['Stunde', 'Stunden'] },
    day: { en: ['day', 'days'], nl: ['dag', 'dagen'], fr: ['jour', 'jours'], de: ['Tag', 'Tage'] },
    week: { en: ['week', 'weeks'], nl: ['week', 'weken'], fr: ['semaine', 'semaines'], de: ['Woche', 'Wochen'] },
    month: { en: ['month', 'months'], nl: ['maand', 'maanden'], fr: ['mois', 'mois'], de: ['Monat', 'Monate'] },
    year: { en: ['year', 'years'], nl: ['jaar', 'jaar'], fr: ['an', 'ans'], de: ['Jahr', 'Jahre'] }
  };
  const PER_W = { month: { en: 'a month', nl: 'per maand', fr: 'par mois', de: 'pro Monat' }, year: { en: 'a year', nl: 'per jaar', fr: 'par an', de: 'pro Jahr' }, week: { en: 'a week', nl: 'per week', fr: 'par semaine', de: 'pro Woche' } };
  const CH_W = {
    online: { en: 'online', nl: 'online', fr: 'en ligne', de: 'online' },
    email: { en: 'by e-mail', nl: 'per e-mail', fr: 'par e-mail', de: 'per E-Mail' },
    phone: { en: 'by phone', nl: 'telefonisch', fr: 'par téléphone', de: 'telefonisch' },
    post: { en: 'by letter', nl: 'per brief', fr: 'par courrier', de: 'per Brief' },
    'in person': { en: 'in person', nl: 'ter plaatse', fr: 'en personne', de: 'vor Ort' }
  };
  const ONLY_W = { en: ' only', nl: ', enkel zo', fr: ' uniquement', de: ', nur so' };
  const LOCALE = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' };
  const LANGS = ['en', 'nl', 'fr', 'de'];

  function each(fn) { const o = {}; LANGS.forEach(function (l) { o[l] = fn(l); }); return o; }
  function durText(d, l) { const n = Math.round(d.n * 10) / 10; return n + ' ' + UNIT_W[d.unit][l][n === 1 ? 0 : 1]; }
  const FMT = {};
  function money(v, l) {
    try {
      if (v.currency === 'XKR') return new Intl.NumberFormat(LOCALE[l], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v.amount) + ' kr';
      const k = l + (v.currency || 'EUR');
      if (!FMT[k]) FMT[k] = new Intl.NumberFormat(LOCALE[l], { style: 'currency', currency: v.currency || 'EUR' });
      return FMT[k].format(v.amount);
    }
    catch (e) { return (v.currency && v.currency !== 'EUR' ? v.currency + ' ' : '€') + v.amount.toFixed(2); }
  }

  function valueText(field, fact, l) {
    if (!fact) return W.notStated[l];
    const v = fact.value;
    switch (field) {
      case 'price': return money(v, l) + ' ' + PER_W[v.period][l];
      case 'minTerm': return v === 0 ? { en: 'none', nl: 'geen', fr: 'aucune', de: 'keine' }[l] : durText(fact.dur, l);
      case 'noticePeriod': return v === 0 ? { en: 'none', nl: 'geen', fr: 'aucun', de: 'keine' }[l] : durText(fact.dur, l);
      case 'cancelChannel': {
        const only = fact.all && fact.all.length === 1 && RE_ONLY.test(fact.quote);
        const list = (fact.all || [v]).slice().sort(function (a, b) { return CH_RANK[a] - CH_RANK[b]; }).map(function (k) { return CH_W[k][l]; });
        return list.join({ en: ' or ', nl: ' of ', fr: ' ou ', de: ' oder ' }[l]) + (only ? ONLY_W[l] : '');
      }
      case 'earlyCancelFee':
        if (!v) return { en: 'none', nl: 'geen', fr: 'aucuns', de: 'keine' }[l];
        return W.yes[l];
      case 'autoRenew':
        if (!v.on) return W.no[l];
        if (v.months === 1) return { en: 'yes, every month', nl: 'ja, elke maand', fr: 'oui, chaque mois', de: 'ja, jeden Monat' }[l];
        if (v.months) return { en: 'yes, for ' + v.months + ' months at a time', nl: 'ja, telkens met ' + v.months + ' maanden', fr: 'oui, par périodes de ' + v.months + ' mois', de: 'ja, jeweils um ' + v.months + ' Monate' }[l];
        return W.yes[l];
      case 'priceChange':
        if (!v.on) return { en: 'no, fixed price', nl: 'nee, vaste prijs', fr: 'non, prix fixe', de: 'nein, Festpreis' }[l];
        if (v.noticeDays != null) {
          const d = { n: v.noticeDays, unit: 'day' };
          return { en: 'yes, with ' + durText(d, 'en') + (d.n === 1 ? '’s' : '’') + ' notice',nl: 'ja, ' + durText(d, 'nl') + ' op voorhand', fr: 'oui, avec un préavis de ' + durText(d, 'fr'), de: 'ja, Vorankündigung: ' + durText(d, 'de') }[l];
        }
        return W.yes[l];
    }
    return String(v);
  }

  /** A number: the higher, the more the contract ties or costs you. null = not stated. */
  function burden(field, fact) {
    if (!fact) return null;
    const v = fact.value;
    switch (field) {
      case 'price': return v.perMonth;
      case 'minTerm': return v;
      case 'noticePeriod': return v;
      case 'cancelChannel': return CH_RANK[v] + (fact.all && fact.all.length === 1 && RE_ONLY.test(fact.quote) ? 0.5 : 0);
      case 'earlyCancelFee': return v ? 1 : 0;
      case 'autoRenew': return v.on ? 1 + (v.months || 0) / 100 : 0;
      case 'priceChange': return v.on ? 2 - Math.min(v.noticeDays == null ? 0 : v.noticeDays, 365) / 365 : 0;
    }
    return null;
  }
  function sameValue(field, a, b) {
    if (!a || !b) return !a && !b;
    // the channels themselves are compared (a swap of equally heavy ways is still a change); how much it weighs is burden()'s job
    if (field === 'cancelChannel') {
      const set = function (f) { return (f.all || [f.value]).slice().sort().join('|'); };
      return set(a) === set(b) && burden(field, a) === burden(field, b);
    }
    return JSON.stringify(a.value) === JSON.stringify(b.value);
  }

  function compare(oldF, newF) {
    const out = [];
    FIELDS.forEach(function (field) {
      const a = oldF[field], b = newF[field];
      if (sameValue(field, a, b)) return;
      const ba = burden(field, a), bb = burden(field, b);
      // €9 and CHF 9 are not the same number: a price in another currency cannot be called better or worse without a rate
      const otherCurrency = field === 'price' && a && b && (a.value.currency || 'EUR') !== (b.value.currency || 'EUR');
      let direction;
      if (otherCurrency) direction = 'unclear';
      else if (ba != null && bb != null) direction = bb > ba ? 'worse' : bb < ba ? 'better' : 'changed';
      else if (ba == null) direction = field === 'price' ? 'changed' : bb > 0 ? 'worse' : 'better';
      else direction = 'unclear';
      const fromText = each(function (l) { return valueText(field, a, l); });
      const toText = each(function (l) { return valueText(field, b, l); });
      out.push({
        field: field,
        from: a ? a.value : null,
        to: b ? b.value : null,
        worse: direction === 'worse',
        direction: direction,
        incomparable: otherCurrency || undefined,
        fromAll: field === 'cancelChannel' && a ? (a.all || [a.value]) : undefined,
        toAll: field === 'cancelChannel' && b ? (b.all || [b.value]) : undefined,
        quotes: { old: a ? a.quote : null, new: b ? b.quote : null },
        label: LABEL[field],
        fromText: fromText,
        toText: toText,
        say: each(function (l) { return LABEL[field][l] + ': ' + fromText[l] + ' → ' + toText[l] + ', ' + W[direction][l]; })
      });
    });
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // diffTerms
  // ------------------------------------------------------------------------------------------------------------
  function diffTerms(oldText, newText, opts) {
    const t0 = now();
    const o = opts || {};
    const a = String(oldText == null ? '' : oldText), b = String(newText == null ? '' : newText);
    const lang = ['en', 'nl', 'fr', 'de'].indexOf(o.lang) >= 0 ? o.lang : detectLang(b || a);
    const A = segment(a), B = segment(b);
    const ka = A.map(function (c) { return norm(c.text); }), kb = B.map(function (c) { return norm(c.text); });
    const al = alignKeys(ka, kb);
    const wa = A.map(function (c) { return words(c.text); }), wb = B.map(function (c) { return words(c.text); });

    const rows = [];
    let gapOld = [], gapNew = [];
    const flushGap = function () {
      pairGap(gapOld, gapNew, wa, wb).forEach(function (p) {
        if (p[0] >= 0 && p[1] >= 0) rows.push({ type: 'changed', old: A[p[0]].text, new: B[p[1]].text, oldIndex: p[0], newIndex: p[1], sim: Math.round(p[2] * 100) / 100, words: wordDiff(A[p[0]].text, B[p[1]].text) });
        else if (p[0] >= 0) rows.push({ type: 'removed', old: A[p[0]].text, new: null, oldIndex: p[0], newIndex: -1 });
        else rows.push({ type: 'added', old: null, new: B[p[1]].text, oldIndex: -1, newIndex: p[1] });
      });
      gapOld = []; gapNew = [];
    };
    al.pairs.forEach(function (p) {
      if (p[0] >= 0 && p[1] >= 0) { flushGap(); rows.push({ type: 'same', old: A[p[0]].text, new: B[p[1]].text, oldIndex: p[0], newIndex: p[1] }); }
      else if (p[0] >= 0) gapOld.push(p[0]);
      else gapNew.push(p[1]);
    });
    flushGap();
    // a 'changed' pair whose only difference is spacing or quote style is the same clause
    rows.forEach(function (r) { if (r.type === 'changed' && r.words.every(function (w) { return w.op === '=' || !w.text.trim(); })) { r.type = 'same'; delete r.words; delete r.sim; } });

    rows.forEach(function (r) {   // paragraph numbers, so a view can keep the document's shape
      r.oldPara = r.oldIndex >= 0 ? A[r.oldIndex].para : null;
      r.newPara = r.newIndex >= 0 ? B[r.newIndex].para : null;
    });
    const stats = { same: 0, added: 0, removed: 0, changed: 0, oldClauses: A.length, newClauses: B.length };
    rows.forEach(function (r) { stats[r.type]++; });
    const clauses = rows.filter(function (r) { return r.type !== 'same'; });

    const factsOld = extract(A.map(function (c) { return c.text; }), { lang: lang });
    const factsNew = extract(B.map(function (c) { return c.text; }), { lang: lang });
    const commitmentChanges = clauses.length ? compare(factsOld, factsNew) : [];

    return {
      engine: ENGINE,
      lang: lang,
      ms: Math.round((now() - t0) * 100) / 100,
      identical: clauses.length === 0,
      truncated: al.truncated,
      clauses: clauses,
      rows: rows,
      stats: stats,
      commitment: { old: factsOld, new: factsNew },
      commitmentChanges: commitmentChanges
    };
  }

  // ------------------------------------------------------------------------------------------------------------
  // SHA-256 (dated proof: a fingerprint of each stored version). Pure JS so it works in Node, file:// and workers.
  // ------------------------------------------------------------------------------------------------------------
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    const out = [];
    const str = unescape(encodeURIComponent(s));
    for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i));
    return new Uint8Array(out);
  }
  function sha256(text) {
    const msg = utf8(String(text));
    const len = msg.length, bitLen = len * 8;
    const total = ((len + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(msg); buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(bitLen / 0x100000000)); dv.setUint32(total - 4, bitLen >>> 0);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const w = new Uint32Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = w[i - 15], y = w[i - 2];
        const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    let hex = '';
    for (let i = 0; i < 8; i++) hex += ('00000000' + H[i].toString(16)).slice(-8);
    return hex;
  }

  const termsDiff = { version: ENGINE, segment: segment, extract: extract, compare: compare, wordDiff: wordDiff, similarity: similarity, sha256: sha256, detectLang: detectLang, FIELDS: FIELDS, LABEL: LABEL, _moneyIn: moneyIn };
  return { diffTerms: diffTerms, termsDiff: termsDiff };
});
