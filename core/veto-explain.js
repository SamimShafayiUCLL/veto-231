/* Veto explain: the grounding layer between Veto's rules and a language model.
   Rules decide; a model may only put the verdict into plain words. This file never talks to a model itself.

   Veto.explain.buildPrompt(report, { lang, minor, url }) -> { system, user, facts }
       The model gets ONLY the verified findings, their quotes, the commitment fields, the true cost and the
       verdict, in the target language, and is told to write 3-5 short sentences at age-12 reading level
       without adding numbers or quotes.
   Veto.explain.check(text, report, { lang, maxSentences: 8, maxChars: 900 }) -> { ok, unsupported: [..], items, counts, wrongLang, tooLong }
       Pulls every number, amount, percentage, time, duration, phone number, e-mail/domain and quoted span out
       of the model's text and requires each one to exist in the report (or in the facts built from it).
       9,99 / 9.99 / 1,800 / 1 800 / twelve / "1 year" = "12 months" are normalised before comparing.
       Also not ok: wrong language, empty, or a ramble (more than 8 sentences or 900 characters).
       Typed: amounts must match a sum AND currency (and period) in the report, dates must be dates of the report, phone
       numbers, e-mails and domains must be exactly ones the report names, quotes must be ordered spans of ONE report text.
       Advice or reassurance against a flag/pause/block ("pay now", "this is fine", "kostenlos") is not ok (EN/NL/FR/DE).
       Not ok -> the UI shows template() instead. The check covers facts, not wording: it cannot prove a sentence is right.
   Veto.explain.sanitizeReport(obj) -> { ok, report | error }: schema, bounds and size check of a pasted report; returns a clean copy.
   Veto.explain.template(report, lang, { minor }) -> string
       Deterministic plain-language explanation from the engine's own texts. Always available, no model.

   UMD: classic browser script (window.Veto.explain) and require() in Node. No DOM, no network. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = '1.0.0';
  const LANGS = ['en', 'nl', 'fr', 'de'];
  const NB = ' ';

  let i18n = null;
  try {
    i18n = (typeof module === 'object' && module.exports) ? require('./veto-i18n.js').i18n : (root.Veto && root.Veto.i18n);
  } catch (e) { i18n = null; }
  function I() { return i18n || (root.Veto && root.Veto.i18n) || null; }

  function norm(lang) { return LANGS.indexOf(lang) >= 0 ? lang : 'en'; }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string' || typeof obj === 'number') return String(obj);
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }
  function money(amount, currency, lang) {
    const x = I();
    if (x && typeof x.money === 'function') { const s = x.money(amount, currency, lang); if (s) return s; }
    const a = Number(amount);
    return isFinite(a) ? (currency && currency !== 'EUR' ? currency + ' ' : '€') + a.toFixed(2) : '';
  }
  function num(n, lang) {
    const x = I();
    if (x && typeof x.num === 'function') return x.num(n, lang);
    return String(n);
  }
  function fill(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? String(vars[k]) : m; });
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function endDot(s) { s = String(s || '').trim(); return /[.!?…]$/.test(s) ? s : s + '.'; }
  function oq(lang) { return lang === 'fr' ? '«' + NB : '“'; }
  function cq(lang) { return lang === 'fr' ? NB + '»' : '”'; }
  // "Title: explanation". When the explanation itself opens with a short lead-in and a colon ("Stopping is made
  // hard: a minimum time, ..."), the title already says that, so keep only what follows the colon.
  function titled(f, lang, sep) {
    let ex = String(pick(f.explain, lang) || '').trim();
    const m = ex.match(/^[^:.!?]{3,60}[   ]?:[   ]+(\S[\s\S]*)$/);
    if (m) ex = m[1];
    return pick(f.title, lang) + sep + endDot(ex);
  }
  function q(s, lang) { return oq(lang) + s + cq(lang); }
  function colon(lang) { return lang === 'fr' ? NB + ': ' : ': '; }
  /* Cut long fine print at a word boundary. A prefix is still a verbatim substring of the report. */
  function clip(s, max) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:]+$/, '') + '…';
  }

  /* ------------------------------------------------------------------ */
  /* Words, in EN / NL / FR / DE                                          */
  /* ------------------------------------------------------------------ */
  const LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  const W = {
    en: {
      verdict: { allow: 'nothing found that pushes you', flag: 'worth a second look', pause: 'a short pause is suggested', block: 'the agent is stopped' },
      level: { clear: 'calm page', caution: 'some pressure', high: 'high pressure' },
      lbl: { site: 'Page', verdict: 'Verdict', pause: 'Suggested pause', seconds: 'seconds', pressure: 'Pressure', count: 'Tricks found',
        tricks: 'What Veto found', quote: 'quote from the page', quoteTerms: 'quote from the small print', gaps: 'Promise against small print',
        promise: 'the page says', fine: 'the small print says', agree: 'What you agree to', notFound: 'Not found on the page or in the small print',
        cost: 'True cost', want: 'wanted', cheapest: 'cheapest way', youPay: 'you pay', left: 'left over', worth: 'worth', help: 'Help contacts',
        gapCount: 'promises the small print takes back', total: 'total', picked: 'pack picked for you', more: 'more than the cheapest way', minimum: 'Minimum cost of the commitment',
        reasons: 'Why', reader: 'Reader', minor: 'under 16' },
      field: { price: 'price', recurring: 'repeats every', minTerm: 'minimum term', cancelPath: 'how to cancel', humanContact: 'human contact' },
      value: { month: 'month', year: 'year', week: 'week', day: 'day', 'auto-renew': 'renews by itself', phone: 'by phone', post: 'by letter', email: 'by e-mail',
        online: 'online', 'in person': 'in person', chat: 'by chat', 'login required': 'only after logging in', form: 'via a form' },
      unit: { months: 'months', month: 'month', years: 'years', weeks: 'weeks', days: 'days' },
      ask: 'Explain this to me in English, in 3 to 5 short sentences.',
      intro: 'Facts from Veto’s check of this page:',
      t: {
        allow: 'Veto checked this page and found nothing that pushes you.',
        flag1: 'Veto found one thing on this page worth a second look.',
        flagN: 'Veto found {n} things on this page worth a second look.',
        pause: 'Veto found several tricks at once on this page, so it suggests a pause of {s} seconds before you go on.',
        block: 'Veto stopped the agent before it acted on this page.',
        gap: 'On the page: {claim}. {explain}',
        cost: 'For {units} {unit} you have to pay {spend}, and {left} {unit} are left over that you cannot use.',
        minTerm: 'The small print ties you in for {v} {unit}.',
        picked: 'The pack picked for you costs {price} and leaves {left} {unit} unused. The cheapest way to get {units} {unit} costs {spend} and leaves {left2} {unit}: {more} less.',
        minimum: '{line}.',
        notFound: 'Before you agree, ask about the {fields}: Veto could not find it on the page or in the small print.',
        help: 'Not sure? {name} can help: {contact}.',
        adult: 'Talk to an adult you trust before you pay.',
        ask: 'Ask yourself: {ask}',
        close: 'The choice stays yours.'
      }
    },
    nl: {
      verdict: { allow: 'niets gevonden dat je onder druk zet', flag: 'een tweede blik waard', pause: 'een korte pauze wordt aangeraden', block: 'de agent is gestopt' },
      level: { clear: 'rustige pagina', caution: 'wat druk', high: 'veel druk' },
      lbl: { site: 'Pagina', verdict: 'Oordeel', pause: 'Voorgestelde pauze', seconds: 'seconden', pressure: 'Druk', count: 'Aantal trucs',
        tricks: 'Wat Veto vond', quote: 'citaat van de pagina', quoteTerms: 'citaat uit de kleine lettertjes', gaps: 'Belofte tegenover kleine lettertjes',
        promise: 'de pagina zegt', fine: 'de kleine lettertjes zeggen', agree: 'Waar je mee akkoord gaat', notFound: 'Niet gevonden op de pagina of in de kleine lettertjes',
        cost: 'Echte kostprijs', want: 'gewenst', cheapest: 'goedkoopste manier', youPay: 'je betaalt', left: 'over', worth: 'ter waarde van', help: 'Hulp',
        gapCount: 'beloftes die de kleine lettertjes terugnemen', total: 'totaal', picked: 'pakket dat voor je gekozen is', more: 'meer dan de goedkoopste manier', minimum: 'Minimale kost van de verbintenis',
        reasons: 'Waarom', reader: 'Lezer', minor: 'jonger dan 16' },
      field: { price: 'prijs', recurring: 'herhaalt elke', minTerm: 'minimale looptijd', cancelPath: 'hoe opzeggen', humanContact: 'contact met een mens' },
      value: { month: 'maand', year: 'jaar', week: 'week', day: 'dag', 'auto-renew': 'verlengt vanzelf', phone: 'per telefoon', post: 'per brief', email: 'per e-mail',
        online: 'online', 'in person': 'ter plaatse', chat: 'via chat', 'login required': 'pas na inloggen', form: 'via een formulier' },
      unit: { months: 'maanden', month: 'maand', years: 'jaar', weeks: 'weken', days: 'dagen' },
      ask: 'Leg me dit uit in het Nederlands, in 3 tot 5 korte zinnen.',
      intro: 'Feiten uit de controle van Veto op deze pagina:',
      t: {
        allow: 'Veto heeft deze pagina nagekeken en niets gevonden dat je onder druk zet.',
        flag1: 'Veto vond één ding op deze pagina dat een tweede blik waard is.',
        flagN: 'Veto vond {n} dingen op deze pagina die een tweede blik waard zijn.',
        pause: 'Veto vond hier meerdere trucs tegelijk en raadt daarom een pauze van {s} seconden aan voor je verdergaat.',
        block: 'Veto heeft de agent gestopt voor die iets deed op deze pagina.',
        gap: 'Op de pagina staat {claim}. {explain}',
        cost: 'Voor {units} {unit} moet je {spend} betalen, en dan blijven er {left} {unit} over die je niet kunt gebruiken.',
        minTerm: 'De kleine lettertjes binden je voor {v} {unit}.',
        picked: 'Het pakket dat voor je gekozen is kost {price} en laat {left} {unit} ongebruikt. De goedkoopste manier om {units} {unit} te krijgen kost {spend} en laat er {left2} {unit} over: {more} minder.',
        minimum: '{line}.',
        notFound: 'Vraag voor je akkoord gaat naar de {fields}: Veto vond die niet op de pagina of in de kleine lettertjes.',
        help: 'Twijfel je? {name} kan helpen: {contact}.',
        adult: 'Praat met een volwassene die je vertrouwt voor je betaalt.',
        ask: 'Vraag je af: {ask}',
        close: 'De keuze blijft bij jou.'
      }
    },
    fr: {
      verdict: { allow: 'rien trouvé qui vous pousse', flag: 'à regarder de plus près', pause: 'une courte pause est conseillée', block: 'l’agent est arrêté' },
      level: { clear: 'page calme', caution: 'un peu de pression', high: 'forte pression' },
      lbl: { site: 'Page', verdict: 'Verdict', pause: 'Pause conseillée', seconds: 'secondes', pressure: 'Pression', count: 'Pièges trouvés',
        tricks: 'Ce que Veto a trouvé', quote: 'citation de la page', quoteTerms: 'citation des petits caractères', gaps: 'Promesse contre petits caractères',
        promise: 'la page dit', fine: 'les petits caractères disent', agree: 'Ce que vous acceptez', notFound: 'Introuvable sur la page et dans les petits caractères',
        cost: 'Coût réel', want: 'voulu', cheapest: 'le moins cher', youPay: 'vous payez', left: 'restants', worth: 'd’une valeur de', help: 'Aide',
        gapCount: 'promesses reprises par les petits caractères', total: 'total', picked: 'pack choisi pour vous', more: 'de plus que le moins cher', minimum: 'Coût minimum de l’engagement',
        reasons: 'Pourquoi', reader: 'Lecteur', minor: 'moins de 16 ans' },
      field: { price: 'prix', recurring: 'se répète chaque', minTerm: 'durée minimale', cancelPath: 'comment résilier', humanContact: 'contact humain' },
      value: { month: 'mois', year: 'an', week: 'semaine', day: 'jour', 'auto-renew': 'se renouvelle tout seul', phone: 'par téléphone', post: 'par courrier', email: 'par e-mail',
        online: 'en ligne', 'in person': 'sur place', chat: 'par chat', 'login required': 'seulement après connexion', form: 'via un formulaire' },
      unit: { months: 'mois', month: 'mois', years: 'ans', weeks: 'semaines', days: 'jours' },
      ask: 'Expliquez-moi cela en français, en 3 à 5 phrases courtes.',
      intro: 'Les faits du contrôle de Veto sur cette page' + NB + ':',
      t: {
        allow: 'Veto a vérifié cette page et n’a rien trouvé qui vous pousse.',
        flag1: 'Veto a repéré un point à regarder de plus près sur cette page.',
        flagN: 'Veto a repéré {n} points à regarder de plus près sur cette page.',
        pause: 'Veto a repéré plusieurs pièges à la fois sur cette page et conseille une pause de {s} secondes avant de continuer.',
        block: 'Veto a arrêté l’agent avant qu’il agisse sur cette page.',
        gap: 'Sur la page' + NB + ': {claim}. {explain}',
        cost: 'Pour {units} {unit}, vous devez payer {spend}, et il vous reste {left} {unit} inutilisables.',
        minTerm: 'Les petits caractères vous engagent pour {v} {unit}.',
        picked: 'Le pack choisi pour vous coûte {price} et laisse {left} {unit} inutilisés. Le moyen le moins cher d’obtenir {units} {unit} coûte {spend} et en laisse {left2} {unit} : {more} de moins.',
        minimum: '{line}.',
        notFound: 'Avant d’accepter, renseignez-vous sur ce point' + NB + ': {fields}. Veto ne l’a pas trouvé sur la page.',
        help: 'Un doute' + NB + '? {name} peut vous aider' + NB + ': {contact}.',
        adult: 'Parlez à un adulte de confiance avant de payer.',
        ask: 'Demandez-vous' + NB + ': {ask}',
        close: 'Le choix vous appartient.'
      }
    },
    de: {
      verdict: { allow: 'nichts gefunden, was dich unter Druck setzt', flag: 'einen zweiten Blick wert', pause: 'eine kurze Pause wird empfohlen', block: 'der Agent ist gestoppt' },
      level: { clear: 'ruhige Seite', caution: 'etwas Druck', high: 'viel Druck' },
      lbl: { site: 'Seite', verdict: 'Urteil', pause: 'Empfohlene Pause', seconds: 'Sekunden', pressure: 'Druck', count: 'Gefundene Tricks',
        tricks: 'Was Veto gefunden hat', quote: 'Zitat von der Seite', quoteTerms: 'Zitat aus dem Kleingedruckten', gaps: 'Versprechen gegen Kleingedrucktes',
        promise: 'die Seite sagt', fine: 'das Kleingedruckte sagt', agree: 'Wozu du zustimmst', notFound: 'Nicht auf der Seite und nicht im Kleingedruckten gefunden',
        cost: 'Echte Kosten', want: 'gewünscht', cheapest: 'günstigster Weg', youPay: 'du zahlst', left: 'übrig', worth: 'im Wert von', help: 'Hilfe',
        gapCount: 'Versprechen, die das Kleingedruckte zurücknimmt', total: 'Summe', picked: 'Paket, das für dich gewählt wurde', more: 'mehr als der günstigste Weg', minimum: 'Mindestkosten der Bindung',
        reasons: 'Warum', reader: 'Leser', minor: 'unter 16' },
      field: { price: 'Preis', recurring: 'wiederholt sich jeden', minTerm: 'Mindestlaufzeit', cancelPath: 'wie du kündigst', humanContact: 'Kontakt zu einem Menschen' },
      value: { month: 'Monat', year: 'Jahr', week: 'Woche', day: 'Tag', 'auto-renew': 'verlängert sich von selbst', phone: 'telefonisch', post: 'per Brief', email: 'per E-Mail',
        online: 'online', 'in person': 'vor Ort', chat: 'per Chat', 'login required': 'erst nach dem Einloggen', form: 'über ein Formular' },
      unit: { months: 'Monate', month: 'Monat', years: 'Jahre', weeks: 'Wochen', days: 'Tage' },
      ask: 'Erkläre mir das auf Deutsch in 3 bis 5 kurzen Sätzen.',
      intro: 'Fakten aus der Prüfung von Veto für diese Seite:',
      t: {
        allow: 'Veto hat diese Seite geprüft und nichts gefunden, was dich unter Druck setzt.',
        flag1: 'Veto hat auf dieser Seite eine Sache gefunden, die einen zweiten Blick wert ist.',
        flagN: 'Veto hat auf dieser Seite {n} Dinge gefunden, die einen zweiten Blick wert sind.',
        pause: 'Veto hat hier mehrere Tricks gleichzeitig gefunden und empfiehlt eine Pause von {s} Sekunden, bevor du weitermachst.',
        block: 'Veto hat den Agenten gestoppt, bevor er auf dieser Seite etwas getan hat.',
        gap: 'Auf der Seite steht: {claim}. {explain}',
        cost: 'Für {units} {unit} musst du {spend} zahlen, und {left} {unit} bleiben übrig, die du nicht nutzen kannst.',
        minTerm: 'Das Kleingedruckte bindet dich für {v} {unit}.',
        picked: 'Das Paket, das für dich gewählt wurde, kostet {price} und lässt {left} {unit} ungenutzt. Der günstigste Weg zu {units} {unit} kostet {spend} und lässt {left2} {unit} übrig: {more} weniger.',
        minimum: '{line}.',
        notFound: 'Frag nach, bevor du zustimmst: {fields}. Veto hat das weder auf der Seite noch im Kleingedruckten gefunden.',
        help: 'Unsicher? {name} kann dir helfen: {contact}.',
        adult: 'Sprich mit einer erwachsenen Person, der du vertraust, bevor du zahlst.',
        ask: 'Frag dich: {ask}',
        close: 'Die Entscheidung bleibt bei dir.'
      }
    }
  };
  // The engine's English explain texts for truth gaps ('...small print...'); the engine has nl/fr too.

  /* ------------------------------------------------------------------ */
  /* Facts and prompt                                                    */
  /* ------------------------------------------------------------------ */
  function shortestQuote(f) {
    const ev = (f.evidence || []).filter(function (e) { return e && e.quote; });
    if (!ev.length) return null;
    return ev.slice().sort(function (a, b) { return a.quote.length - b.quote.length; })[0];
  }
  const NEXT = { en: ['then', 'then the price changes'], nl: ['daarna', 'daarna verandert de prijs'], fr: ['puis', 'puis le prix change'], de: ['dann', 'dann ändert sich der Preis'] };
  function valueWord(v, lang) {
    if (v == null) return '';
    if (typeof v === 'object' && typeof v.amount === 'number') return money(v.amount, v.currency, lang) + (v.period ? ' / ' + (W[lang].value[v.period] || v.period) : '') +
      (v.then ? ', ' + NEXT[lang][0] + ' ' + valueWord(v.then, lang) : v.otherPrice ? ', ' + NEXT[lang][1] : '');
    return W[lang].value[v] || String(v);
  }
  function unitWord(unit, n, lang) {
    const u = String(unit || '');
    const w = W[lang].unit;
    if (n === 1 && w[u.replace(/s$/, '')]) return w[u.replace(/s$/, '')];
    return w[u] || u;
  }
  function decisionOf(report) { return (report && report.decision) || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] }; }

  function factsText(report, lang, opts) {
    lang = norm(lang); opts = opts || {};
    const w = W[lang], L = w.lbl, out = [], K = colon(lang);
    const d = decisionOf(report);
    const findings = (report && report.findings) || [];
    if (opts.url) out.push(L.site + K + opts.url);
    out.push(L.verdict + K + (w.verdict[d.action] || d.action));
    if (d.pauseSeconds) out.push(L.pause + K + d.pauseSeconds + ' ' + L.seconds);
    if (report && report.pressure) out.push(L.pressure + K + (w.level[report.pressure.level] || report.pressure.level));
    // One count everywhere: tricks, plus promises the small print takes back (report.counts)
    const nGaps = ((report && report.truthGaps) || []).length;
    const counts = (report && report.counts) || { tricks: findings.length, gaps: nGaps, total: findings.length + nGaps };
    out.push(L.count + K + counts.tricks + (counts.gaps ? '; ' + L.gapCount + K + counts.gaps + '; ' + L.total + K + counts.total : ''));
    if (opts.minor) out.push(L.reader + K + L.minor);
    if (findings.length) {
      out.push('', L.tricks + K.trimEnd());
      findings.slice(0, 6).forEach(function (f) {
        const e = shortestQuote(f);
        let line = '- ' + titled(f, lang, K);
        if (e) line += ' (' + (e.source === 'terms' ? L.quoteTerms : L.quote) + K + q(clip(e.quote, 140), lang) + ')';
        out.push(line);
      });
    }
    const gaps = (report && report.truthGaps) || [];
    if (gaps.length) {
      out.push('', L.gaps + K.trimEnd());
      gaps.slice(0, 4).forEach(function (g) {
        out.push('- ' + L.promise + ' ' + q(clip(g.claim && g.claim.quote, 100), lang) + '; ' + L.fine + ' ' + q(clip(g.fact && g.fact.quote, 180), lang) + '. ' + endDot(pick(g.explain, lang)));
      });
    }
    const c = report && report.commitment;
    if (c) {
      const lines = [];
      ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].forEach(function (k) {
        const f = c[k];
        if (!f) return;
        let v = k === 'minTerm' && typeof f.value === 'number' ? f.value + ' ' + unitWord(f.unit || 'months', f.value, lang) : valueWord(f.value, lang);
        lines.push('- ' + w.field[k] + K + v + (f.quote ? ' (' + q(clip(f.quote, 140), lang) + ')' : ''));
      });
      if (lines.length) out.push('', L.agree + K.trimEnd()), out.push.apply(out, lines);
      if (c.notFound && c.notFound.length) out.push(L.notFound + K + c.notFound.map(function (k) { return w.field[k] || k; }).join(', '));
    }
    const tc = report && report.trueCost;
    if (tc && tc.spend) {
      out.push('', L.cost + K.trimEnd());
      const unit = tc.unit || '';
      if (tc.item && tc.item.units) out.push('- ' + L.want + K + num(tc.item.units, lang) + ' ' + unit);
      if (tc.plan && tc.plan.length) out.push('- ' + L.cheapest + K + tc.plan.map(function (p) { return p.count + ' × ' + num(p.units, lang) + ' ' + unit + ' (' + money(p.price, tc.spend.currency, lang) + ')'; }).join(' + '));
      out.push('- ' + L.youPay + K + money(tc.spend.amount, tc.spend.currency, lang));
      if (tc.leftoverUnits) out.push('- ' + L.left + K + num(tc.leftoverUnits, lang) + ' ' + unit + (tc.leftoverValue ? ', ' + L.worth + ' ' + money(tc.leftoverValue.amount, tc.leftoverValue.currency, lang) : ''));
      const pk = tc.picked;
      if (pk && pk.covers && pk.overpay && pk.overpay.amount > 0) {
        out.push('- ' + L.picked + K + num(pk.units, lang) + ' ' + unit + ' (' + money(pk.price, tc.spend.currency, lang) + '), ' + num(pk.leftoverUnits, lang) + ' ' + unit + ' ' + L.left + ', ' + money(pk.overpay.amount, pk.overpay.currency, lang) + ' ' + L.more);
      }
    }
    const mc = report && report.minimumCost;
    if (mc && mc.line && mc.line[lang]) out.push('', L.minimum + K + mc.line[lang].replace(/^[^:]*:\s?/, ''));
    if (d.reasons && d.reasons.length) {
      out.push('', L.reasons + K.trimEnd());
      d.reasons.forEach(function (r) { out.push('- ' + pick(r, lang)); });
    }
    if (d.help && d.help.length) {
      out.push('', L.help + K.trimEnd());
      d.help.forEach(function (h) { out.push('- ' + h.name + K + h.contact); });
    }
    return out.join('\n');
  }

  function buildPrompt(report, opts) {
    opts = opts || {};
    const lang = norm(opts.lang);
    const w = W[lang];
    const sys = [
      'You explain the result of Veto, a tool that checks a web page for tricks that push people to pay, share data or stay longer.',
      'The check is already done by fixed rules. You do not decide anything and you do not judge the page yourself.',
      'Rules:',
      '- Use only the facts in the user message. Do not add facts, advice about other services, or guesses.',
      '- Do not write any number, price, percentage, time, duration, phone number, e-mail or web address that is not in the facts. Copy numbers exactly as the facts write them.',
      '- If you quote the page, copy the words exactly and put them in quotation marks. Never put your own words in quotation marks.',
      '- Write 3 to 5 short sentences that a 12-year-old understands. No lists, no headings, no greeting, no sign-off.',
      '- Speak to the reader as "you". Say what the trick does and what to check. Do not tell the reader what to do; the choice is theirs.',
      opts.minor ? '- The reader is under 16. If the facts list a help contact, name it.' : null,
      '- Write in ' + LANG_NAME[lang] + '.',
      lang === 'nl' ? 'Schrijf je antwoord in het Nederlands en spreek de lezer aan met "je".' :
        lang === 'fr' ? 'Écrivez votre réponse en français et vouvoyez le lecteur.' :
          lang === 'de' ? 'Schreibe deine Antwort auf Deutsch und sprich den Leser mit „du“ an.' : null
    ].filter(Boolean).join('\n');
    const facts = factsText(report, lang, opts);
    const user = w.intro + '\n\n' + facts + '\n\n' + w.ask;
    return { system: sys, user: user, facts: facts, lang: lang };
  }

  /* ------------------------------------------------------------------ */
  /* Deterministic template                                              */
  /* ------------------------------------------------------------------ */
  const MAX_SENTENCES = 8;
  function countSentences(text) {
    text = String(text || '').trim();
    return text ? text.split(/[.!?…]+["”»)]?\s+|\n\s*\n/).filter(function (x) { return /[A-Za-zÀ-ÿ]/.test(x); }).length : 0;
  }
  function template(report, lang, opts) {
    lang = norm(lang); opts = opts || {};
    const w = W[lang], T = w.t;
    const d = decisionOf(report);
    const findings = ((report && report.findings) || []).slice();
    const parts = [];
    // 1. the verdict
    if (d.action === 'block') parts.push(T.block);
    else if (d.action === 'pause') parts.push(fill(T.pause, { s: d.pauseSeconds || 30 }));
    else if (!findings.length && !((report && report.truthGaps) || []).length) parts.push(T.allow);
    else {
      // the same count the page card shows: tricks plus promises the small print takes back
      const total = report && report.counts ? report.counts.total : findings.length + ((report && report.truthGaps) || []).length;
      parts.push(total === 1 ? T.flag1 : fill(T.flagN, { n: total }));
    }
    // 2. the strongest trick (stacking is report.stacked, not a finding; older reports may still carry it as one)
    const shown = findings.filter(function (f) { return f.code !== 'stacked_pressure'; });
    const f1 = shown[0], f2 = shown[1];
    if (f1) parts.push(titled(f1, lang, colon(lang)));
    // 3. promise against small print, true cost, minimum term
    const gap = ((report && report.truthGaps) || [])[0];
    if (gap && gap.claim && gap.claim.quote) parts.push(fill(T.gap, { claim: q(gap.claim.quote, lang), explain: endDot(pick(gap.explain, lang)) }));
    const tc = report && report.trueCost;
    if (tc && tc.spend && tc.item && tc.item.units && tc.leftoverUnits) {
      const pk = tc.picked;
      if (pk && pk.covers && pk.overpay && pk.overpay.amount > 0) {
        parts.push(fill(T.picked, { price: money(pk.price, tc.spend.currency, lang), left: num(pk.leftoverUnits, lang), unit: tc.unit || '', more: money(pk.overpay.amount, pk.overpay.currency, lang),
          units: num(tc.item.units, lang), spend: money(tc.spend.amount, tc.spend.currency, lang), left2: num(tc.leftoverUnits, lang) }));
      } else {
        parts.push(fill(T.cost, { units: num(tc.item.units, lang), unit: tc.unit || '', spend: money(tc.spend.amount, tc.spend.currency, lang), left: num(tc.leftoverUnits, lang) }));
      }
    }
    const mc = report && report.minimumCost;
    if (mc && mc.line && mc.line[lang]) parts.push(fill(T.minimum, { line: mc.line[lang] }));
    const c = (report && report.commitment) || {};
    if (c.minTerm && typeof c.minTerm.value === 'number' && !c.minTerm.prepaid && !(gap && gap.kind === 'min_term')) {
      parts.push(fill(T.minTerm, { v: c.minTerm.value, unit: unitWord(c.minTerm.unit || 'months', c.minTerm.value, lang) }));
    }
    // 4. help first when safety is at stake, then a second trick
    const help = (d.help || []).filter(function (h) { return h && h.name && h.contact; });
    // a young person: the child-protection line when the page asks for secrecy, else the youth line in their language;
    // an adult: the country's scam-report service (the help list is already routed by country)
    const want = opts.minor ? ['childfocus', lang === 'fr' ? 'ecoute103' : 'awel', 'ecoute103', 'awel', 'child116111'] : ['safeonweb'];
    let helpFirst = null;
    for (let i = 0; i < want.length && !helpFirst; i++) helpFirst = help.filter(function (h) { return h.id === want[i]; })[0] || null;
    if (!helpFirst && opts.minor) helpFirst = help.filter(function (h) { return h.role === 'youth'; })[0] || null;   // a country with its own child line
    if (!helpFirst && !opts.minor) helpFirst = help.filter(function (h) { return h.role === 'report'; })[0] || null;
    helpFirst = helpFirst || help[0];
    if (helpFirst) parts.push(fill(T.help, { name: helpFirst.name, contact: helpFirst.contact }));
    if (opts.minor && (d.action === 'pause' || d.action === 'block') && !help.some(function (h) { return h.id === 'childfocus' || h.role === 'youth' || h.id === 'awel' || h.id === 'ecoute103' || h.id === 'child116111'; })) parts.push(T.adult);
    // a second trick only when the text stays short enough to read (the same limit the check below keeps)
    const second = f2 && parts.length < 4 ? titled(f2, lang, colon(lang)) : '';
    const askNext = f1 && f1.ask ? ' ' + fill(T.ask, { ask: pick(f1.ask, lang) }) : '';
    if (second && countSentences(parts.concat(second).join(' ') + askNext) <= MAX_SENTENCES) parts.push(second);
    // 5. what is missing on a calm page that still asks for money
    if (!findings.length && c.price && c.notFound && c.notFound.length && parts.length < 4) {
      const key = (c.recurring ? ['minTerm', 'cancelPath', 'humanContact'] : ['humanContact']).filter(function (k) { return c.notFound.indexOf(k) >= 0; })[0];
      if (key) parts.push(fill(T.notFound, { fields: w.field[key] }));
    }
    // 6. the question Veto teaches, then the choice stays with the person
    if (f1 && f1.ask && parts.length < 5) parts.push(fill(T.ask, { ask: pick(f1.ask, lang) }));
    if (parts.length < 5) parts.push(T.close);
    return parts.slice(0, 6).join(' ');
  }

  /* ------------------------------------------------------------------ */
  /* Grounding check                                                     */
  /* ------------------------------------------------------------------ */
  const NUM_WORDS = {
    en: { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100 },
    nl: { twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12, vijftien: 15, twintig: 20, dertig: 30, veertig: 40, vijftig: 50, zestig: 60, honderd: 100 },
    fr: { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 },
    de: { zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20, dreißig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, hundert: 100 }
  };
  // duration units -> [kind, factor]: months/years compare in months, minutes/hours in minutes, days/weeks in days
  const DUR = [
    [/^(?:months?|maanden|maand|mois|monate|monaten|monat)$/i, 'mo', 1],
    [/^(?:years?|jaar|jaren|ans?|années?|jahre|jahren|jahr)$/i, 'mo', 12],
    [/^(?:weeks?|weken|semaines?|wochen|woche)$/i, 'd', 7],
    [/^(?:days?|dagen|dag|jours?|tage|tagen|tag)$/i, 'd', 1],
    [/^(?:hours?|uur|uren|heures?|h|stunden|stunde|std)$/i, 'min', 60],
    [/^(?:minutes?|minuten|minuut|min|minute)$/i, 'min', 1],
    [/^(?:seconds?|seconden|secondes?|sec|s|sekunden|sekunde)$/i, 's', 1]
  ];
  const STOP = {
    en: ['the', 'and', 'you', 'is', 'to', 'this', 'of', 'that', 'it', 'for', 'are', 'your', 'with', 'page', 'not'],
    nl: ['de', 'het', 'een', 'en', 'je', 'is', 'van', 'dat', 'niet', 'op', 'deze', 'voor', 'wordt', 'jij', 'met', 'pagina'],
    fr: ['le', 'la', 'les', 'et', 'vous', 'est', 'des', 'une', 'pas', 'que', 'pour', 'sur', 'cette', 'avec', 'page', 'qui'],
    de: ['der', 'die', 'das', 'und', 'du', 'ist', 'nicht', 'ein', 'eine', 'auf', 'dieser', 'diese', 'für', 'wird', 'mit', 'seite', 'von', 'zu']
  };

  // order matters: clock times, then phone-like digit runs, then ordinary numbers
  const TOKEN_RE = /(\d{1,2}:\d{2}(?::\d{2})?)|(\+?\d(?:\d|[ .\/  -](?=\d)){6,})|(\d{1,3}(?:[.,   ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)/g;

  function numberValues(tok) {
    let s = String(tok).replace(/[   ]/g, '');
    const out = [];
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (dots && commas) {
      const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
      const th = dec === '.' ? ',' : '.';
      out.push(parseFloat(s.split(th).join('').replace(dec, '.')));
    } else if (dots + commas > 1) {
      out.push(parseFloat(s.replace(/[.,]/g, '')));
    } else if (dots + commas === 1) {
      const parts = s.split(/[.,]/);
      if (parts[1].length === 3) out.push(parseFloat(parts.join('')));   // 1,800 or 1.800 as thousands
      out.push(parseFloat(parts[0] + '.' + parts[1]));                    // and as a decimal
    } else {
      out.push(parseFloat(s));
    }
    return out.filter(function (x) { return isFinite(x); }).map(function (x) { return Math.round(x * 10000) / 10000; });
  }
  function digitsOnly(s) { return String(s).replace(/\D/g, ''); }
  function timeKey(s) { return String(s).split(':').map(function (x) { return String(parseInt(x, 10)); }).join(':'); }

  function nextWord(text, end) {
    const m = /^[\s  -]*([A-Za-zÀ-ÿ]+)/.exec(text.slice(end, end + 24));
    return m ? m[1] : '';
  }
  function durationOf(word) {
    for (let i = 0; i < DUR.length; i++) if (DUR[i][0].test(word)) return DUR[i];
    return null;
  }

  /* ---- dates, amounts and contacts (typed facts) ---- */
  const MONTHS = { jan: 1, january: 1, januari: 1, janvier: 1, januar: 1, 'jänner': 1, janner: 1, feb: 2, february: 2, februari: 2, 'février': 2, fevrier: 2, februar: 2,
    mar: 3, march: 3, maart: 3, mars: 3, 'märz': 3, marz: 3, maerz: 3, apr: 4, april: 4, avril: 4, may: 5, mei: 5, mai: 5, jun: 6, june: 6, juni: 6, juin: 6,
    jul: 7, july: 7, juli: 7, juil: 7, juillet: 7, aug: 8, august: 8, augustus: 8, 'août': 8, aout: 8, sep: 9, sept: 9, september: 9, septembre: 9,
    oct: 10, october: 10, oktober: 10, octobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, december: 12, 'décembre': 12, decembre: 12, dezember: 12, dez: 12 };
  const MON = Object.keys(MONTHS).sort(function (a, b) { return b.length - a.length; }).join('|');
  const SP = '[\\s\\u00a0\\u202f]';
  const NOT_DUR = '(?!' + SP + '*(?:months?|days?|weeks?|years?|maanden|dagen|jours?|mois|tage|monate|jaar|jaren))';
  const DATE_RE = new RegExp(
    '(\\d{4})-(\\d{1,2})-(\\d{1,2})(?!\\d)' +
    '|(\\d{1,2})([./-])(\\d{1,2})\\5(\\d{4}|\\d{2})(?!\\d)' +
    '|(\\d{1,2})(?:st|nd|rd|th|er)?\\.?' + SP + '+(?:of' + SP + '+|de' + SP + '+|d\')?(' + MON + ')\\.?(?![A-Za-zÀ-ÿ])(?:' + SP + '+(\\d{4})(?!\\d))?' +
    '|(?:^|[^A-Za-zÀ-ÿ])(' + MON + ')\\.?' + SP + '+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)' + NOT_DUR + '(?:,?' + SP + '+(\\d{4})(?!\\d))?', 'gi');
  function dateTok(y, mo, d, index, raw) {
    mo = +mo; d = +d;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    y = y == null ? null : (+y < 100 ? 2000 + (+y) : +y);
    return { kind: 'date', text: raw, index: index, full: y == null ? null : y + '-' + mo + '-' + d, part: mo + '-' + d };
  }
  /* dd/mm/yyyy is the European reading; mm/dd only when the first number cannot be a day-of-month-first date */
  function numericDate(a, b, y, index, raw) {
    a = +a; b = +b;
    if (a <= 31 && b <= 12) return dateTok(y, b, a, index, raw);
    if (b <= 31 && a <= 12) return dateTok(y, a, b, index, raw);
    return null;
  }
  function findDates(text) {
    const out = [];
    let m;
    DATE_RE.lastIndex = 0;
    while ((m = DATE_RE.exec(text))) {
      let start = m.index, tok = null;
      if (m[11]) start = m.index + m[0].indexOf(m[11]);
      const prev = start > 0 ? text.charAt(start - 1) : '';
      if (/[\d.,\/-]/.test(prev) && !m[11]) { DATE_RE.lastIndex = m.index + 1; continue; }
      const raw = m[0].slice(start - m.index);
      if (m[1]) tok = dateTok(+m[1], m[2], m[3], start, raw);
      else if (m[4]) tok = numericDate(m[4], m[6], m[7], start, raw);
      else if (m[8]) tok = dateTok(m[10], MONTHS[m[9].toLowerCase()], m[8], start, raw);
      else if (m[11]) tok = dateTok(m[13], MONTHS[m[11].toLowerCase()], m[12], start, raw);
      if (tok) { tok.length = raw.length; out.push(tok); }
      else DATE_RE.lastIndex = m.index + 1;
    }
    return out;
  }

  const CUR_ISO = { '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', '$': 'USD', usd: 'USD', dollar: 'USD', dollars: 'USD', '£': 'GBP', gbp: 'GBP', pound: 'GBP', pounds: 'GBP',
    chf: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', isk: 'ISK', kr: 'KR', pln: 'PLN', 'zł': 'PLN', zl: 'PLN', czk: 'CZK', 'kč': 'CZK', kc: 'CZK', huf: 'HUF',
    ron: 'RON', lei: 'RON', leu: 'RON', bgn: 'BGN', lev: 'BGN', hrk: 'HRK' };
  const CUR_WORDS = '(?:euros?|eur|usd|dollars?|gbp|pounds?|chf|sek|nok|dkk|isk|kr|pln|zł|zl|czk|kč|kc|huf|ron|lei|leu|bgn|lev|hrk)';
  const CUR_BEFORE = new RegExp('(€|\\$|£|(?:^|[^A-Za-zÀ-ÿ])' + CUR_WORDS + ')\\.?' + SP + '?[+\\-−]?$', 'i');
  const CUR_AFTER = new RegExp('^' + SP + '?(€|\\$|£|' + CUR_WORDS + '(?![A-Za-zÀ-ÿ]))', 'i');
  const PERIOD_AFTER = /^\s*(?:\/|per\s+|a\s+|an\s+|every\s+|each\s+|par\s+|pro\s+|je\s+|elke\s+|elk\s+|chaque\s+|jeden\s+|jede\s+|jedes\s+)\s*([A-Za-zÀ-ÿ]+)/i;
  const PERIOD_ADV = /^\s*(monthly|yearly|annually|weekly|daily|maandelijks|jaarlijks|wekelijks|dagelijks|mensuel(?:le)?s?|annuel(?:le)?s?|hebdomadaires?|quotidien(?:ne)?s?|monatlich|jährlich|wöchentlich|täglich)(?![A-Za-zÀ-ÿ])/i;
  const ADV_PERIOD = { monthly: 'month', yearly: 'year', annually: 'year', weekly: 'week', daily: 'day', maandelijks: 'month', jaarlijks: 'year', wekelijks: 'week', dagelijks: 'day',
    mensuel: 'month', annuel: 'year', hebdomadaire: 'week', quotidien: 'day', monatlich: 'month', 'jährlich': 'year', 'wöchentlich': 'week', 'täglich': 'day' };
  function periodOfWord(word) {
    const u = durationOf(word);
    if (!u) return null;
    if (u[1] === 'mo') return u[2] === 12 ? 'year' : 'month';
    if (u[1] === 'd') return u[2] === 7 ? 'week' : 'day';
    return null;
  }
  function periodAfter(rest) {
    let m = PERIOD_AFTER.exec(rest);
    if (m) { const p = periodOfWord(m[1]); if (p) return p; }
    m = PERIOD_ADV.exec(rest);
    if (m) { const k = m[1].toLowerCase().replace(/(?:elle)?s?$/, ''); return ADV_PERIOD[m[1].toLowerCase()] || ADV_PERIOD[k] || null; }
    return null;
  }
  function curCode(sym) {
    const k = String(sym).trim().toLowerCase().replace(/^[^a-z€$£]+/, '');
    return CUR_ISO[k] || CUR_ISO[sym] || null;
  }
  /* currency next to a number token: { cur, end } where end is the index after a trailing marker */
  function currencyAround(text, index, end) {
    let m = CUR_AFTER.exec(text.slice(end, end + 12));
    if (m) { const c = curCode(m[1]); if (c) return { cur: c, end: end + m[0].length }; }
    m = CUR_BEFORE.exec(text.slice(Math.max(0, index - 10), index));
    if (m) { const c = curCode(m[1].replace(/^[^A-Za-zÀ-ÿ€$£]+/, '')); if (c) return { cur: c, end: end }; }
    return null;
  }

  /* Pull every checkable token out of a text. lang limits the number words (FR "onze" is not NL "onze"). */
  function tokens(text, lang) {
    text = String(text || '');
    if (text.length > 60000) text = text.slice(0, 60000);
    const out = [];
    let m;
    // dates first; their characters are blanked so the number scan does not read them again
    const dates = findDates(text);
    let scan = text;
    dates.forEach(function (d) {
      out.push(d);
      scan = scan.slice(0, d.index) + new Array(d.length + 1).join(' ') + scan.slice(d.index + d.length);
    });
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(scan))) {
      const raw = m[0], index = m.index, end = index + raw.length;
      if (m[1]) { out.push({ kind: 'time', text: raw, index: index, key: timeKey(raw) }); continue; }
      if (m[2]) { out.push({ kind: 'phone', text: raw.trim(), index: index, key: digitsOnly(raw), values: numberValues(raw) }); continue; }
      const vals = numberValues(raw);
      const unit = durationOf(nextWord(scan, end));
      const pct = /^\s?%|^\s?(?:percent|procent|pour\s?cent)/i.test(scan.slice(end, end + 12));
      if (!unit && !pct) {
        const cur = currencyAround(scan, index, end);
        if (cur) {
          out.push({ kind: 'amount', text: raw, index: index, values: vals, cur: cur.cur, period: periodAfter(scan.slice(cur.end, cur.end + 24)) });
          continue;
        }
      }
      const shown = raw + (pct ? '%' : '') + (unit ? ' ' + nextWord(scan, end) : '');
      if (unit) out.push({ kind: 'duration', text: shown, index: index, values: vals, dur: vals.map(function (v) { return unit[1] + ':' + Math.round(v * unit[2] * 1000) / 1000; }) });
      else out.push({ kind: pct ? 'percent' : 'number', text: shown, index: index, values: vals });
    }
    const words = NUM_WORDS[norm(lang)];
    const wre = /[A-Za-zÀ-ÿ]+/g;
    while ((m = wre.exec(scan))) {
      const v = words[m[0].toLowerCase()];
      if (v == null) continue;
      const end = m.index + m[0].length;
      const nw = nextWord(scan, end);
      const unit = durationOf(nw);
      if (unit) out.push({ kind: 'duration', text: m[0] + ' ' + nw, index: m.index, values: [v], dur: [unit[1] + ':' + (v * unit[2])] });
      else if (CUR_ISO[nw.toLowerCase()] && /^[A-Za-zÀ-ÿ]{2,}$/.test(nw) && nw.length > 2) out.push({ kind: 'amount', text: m[0], index: m.index, values: [v], cur: CUR_ISO[nw.toLowerCase()], period: null });
      else out.push({ kind: 'number', text: m[0], index: m.index, values: [v] });
    }
    // contacts: e-mail addresses and domains (matched whole: a longer host or address is a different identity)
    const cre = new RegExp('[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+|\\b(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)+(?:' + TLDS + ')\\b(?![\\w-]|\\.[\\w])', 'gi');
    while ((m = cre.exec(text))) {
      const prev = m.index > 0 ? text.charAt(m.index - 1) : '';
      if (prev === '@') continue;
      out.push({ kind: 'contact', text: m[0], index: m.index, key: m[0].toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '') });
    }
    return out.sort(function (a, b) { return a.index - b.index; });
  }
  const TLDS = 'be|com|org|net|eu|nl|fr|de|lu|at|it|es|pt|ie|pl|cz|sk|hu|ro|bg|hr|si|ee|lv|lt|fi|se|dk|gr|cy|mt|uk|ch|li|example|io|co|info|app|dev|ai|gov|edu|biz|online|shop|store|site|xyz';

  const QUOTE_RE = /“([^”“]{2,400})”|„([^“”„]{2,400})[“”]|«\s*([^»]{2,400}?)\s*»|‘([^’]{2,400})’|"([^"\n]{2,400})"/g;
  function normText(s) {
    return String(s || '').normalize('NFKC').toLowerCase()
      .replace(/[’‘`´]/g, "'").replace(/[  \s]+/g, ' ').trim();
  }
  function quotes(text) {
    const out = [];
    let m;
    QUOTE_RE.lastIndex = 0;
    while ((m = QUOTE_RE.exec(text))) {
      const inner = m[1] || m[2] || m[3] || m[4] || m[5] || '';
      out.push({ kind: 'quote', text: inner, index: m.index, length: m[0].length });
    }
    return out;
  }

  /* Bounded, iterative walk (no recursion): a pasted document may be deep or huge. */
  const LIM = { depth: 12, nodes: 20000, chars: 400000 };
  const SKIP_KEYS = { engine: 1, ms: 1, elementIds: 1, elementId: 1, ref: 1, url: 1 };
  function walkStrings(root) {
    const out = { strings: [], numbers: [], money: [] };
    const stack = [[root, '', 0]];
    let nodes = 0, chars = 0;
    while (stack.length) {
      const it = stack.pop(), x = it[0], key = it[1], depth = it[2];
      if (x == null || SKIP_KEYS[key] === 1) continue;
      if (++nodes > LIM.nodes) break;
      if (typeof x === 'string') { chars += x.length; if (chars > LIM.chars) break; out.strings.push(x); }
      else if (typeof x === 'number') out.numbers.push(x);
      else if (depth >= LIM.depth) continue;
      else if (Array.isArray(x)) { for (let i = x.length - 1; i >= 0; i--) stack.push([x[i], key, depth + 1]); }
      else if (typeof x === 'object') {
        if (typeof x.currency === 'string' && typeof x.amount === 'number') out.money.push({ amount: x.amount, currency: x.currency, period: typeof x.period === 'string' ? x.period : '' });
        if (typeof x.currency === 'string' && typeof x.price === 'number') out.money.push({ amount: x.price, currency: x.currency, period: '' });
        const ks = Object.keys(x);
        for (let i = ks.length - 1; i >= 0; i--) stack.push([x[ks[i]], ks[i], depth + 1]);
      }
    }
    return out;
  }

  /* Everything the model was allowed to say: the report's own strings and numbers, plus the facts we built. */
  const CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function corpus(report) {
    if (CACHE && report && typeof report === 'object') {
      if (!CACHE.has(report)) CACHE.set(report, buildCorpus(report));
      return CACHE.get(report);
    }
    return buildCorpus(report);
  }
  function safe(fn) { try { return fn(); } catch (e) { return ''; } }
  const KRONA = ['SEK', 'NOK', 'DKK', 'ISK', 'KR', 'XKR'];
  function buildCorpus(report) {
    const w = walkStrings(report || {});
    const sources = w.strings.slice();
    LANGS.forEach(function (l) {
      // the facts and the template are what the model may paraphrase (numbers, names); they are not quotable text,
      // because their glue words ("the small print says") would let two separate quotes read as one
      [safe(function () { return factsText(report || {}, l, {}); }), safe(function () { return factsText(report || {}, l, { minor: true }); }),
        safe(function () { return template(report || {}, l, {}); }), safe(function () { return template(report || {}, l, { minor: true }); })].forEach(function (f) { w.strings.push(f); });
    });
    const nums = new Set(), times = new Set(), phones = new Set(), durs = new Set(), emails = new Set(), domains = new Set(),
      datesFull = new Set(), datesPart = new Set(), money = new Map();
    const addNum = function (v) {
      if (!isFinite(v)) return;
      nums.add(Math.round(v * 10000) / 10000);
      if (v % 1) [2, 3].forEach(function (dp) { nums.add(Math.round(Number(v.toFixed(dp)) * 10000) / 10000); });
    };
    const addMoney = function (cur, v, period) {
      if (!isFinite(v)) return;
      cur = String(cur || '').toUpperCase();
      const curs = KRONA.indexOf(cur) >= 0 ? KRONA : [cur];
      [Math.round(v * 10000) / 10000, Math.round(v * 100) / 100].forEach(function (x) {
        curs.forEach(function (c) {
          const k = c + '|' + x;
          if (!money.has(k)) money.set(k, new Set());
          money.get(k).add(period || '');
        });
      });
    };
    w.numbers.forEach(addNum);
    w.money.forEach(function (m) { addMoney(m.currency, m.amount, m.period === 'month' || m.period === 'year' || m.period === 'week' || m.period === 'day' ? m.period : ''); });
    const text = w.strings.join('\n');
    LANGS.forEach(function (l) {
      tokens(text, l).forEach(function (t) {
        if (t.kind === 'time') times.add(t.key);
        else if (t.kind === 'phone') { if (!GROUPED.test(t.text)) phones.add(t.key); (t.values || []).forEach(addNum); }   // "12 345 678" is a number, not a phone
        else if (t.kind === 'date') { if (t.full) datesFull.add(t.full); datesPart.add(t.part); }
        else if (t.kind === 'contact') {
          if (t.key.indexOf('@') >= 0) { emails.add(t.key); domains.add(t.key.split('@').pop().replace(/^www\./, '')); }
          else domains.add(t.key);
        } else {
          (t.values || []).forEach(addNum);
          if (t.kind === 'amount') (t.values || []).forEach(function (v) { addMoney(t.cur, v, t.period); });
          (t.dur || []).forEach(function (d) { durs.add(d); });
        }
      });
    });
    const seen = new Set();
    const srcs = [];
    sources.forEach(function (x) { const n = normText(x); if (n && !seen.has(n)) { seen.add(n); srcs.push(n); } });
    return { text: normText(text), sources: srcs, nums: nums, times: times, phones: phones, durs: durs, emails: emails, domains: domains,
      datesFull: datesFull, datesPart: datesPart, money: money };
  }

  /* A quote is checked as ordered spans of ONE source string: pieces split at an ellipsis must come from the same
     report text, in the same order, and each piece must start and end on a word (or number) boundary, so a
     number can neither be cut ("2 months" out of "12 months") nor be borrowed from another text. */
  const ALNUM = /[\p{L}\p{N}]/u;
  function alignedAt(src, start, end) {
    const first = src.charAt(start), last = src.charAt(end - 1), before = start > 0 ? src.charAt(start - 1) : '', after = end < src.length ? src.charAt(end) : '';
    if (ALNUM.test(first) && before && ALNUM.test(before)) return false;
    if (ALNUM.test(last) && after && ALNUM.test(after)) return false;
    if (/\d/.test(first) && /[.,]/.test(before) && start > 1 && /\d/.test(src.charAt(start - 2))) return false;
    if (/\d/.test(last) && /[.,]/.test(after) && /\d/.test(src.charAt(end + 1))) return false;
    return true;
  }
  function spansIn(src, frags) {
    let pos = 0;
    for (let i = 0; i < frags.length; i++) {
      let at = -1, from = pos;
      while ((from = src.indexOf(frags[i], from)) >= 0) {
        if (alignedAt(src, from, from + frags[i].length)) { at = from; break; }
        from++;
      }
      if (at < 0) return false;
      pos = at + frags[i].length;
    }
    return true;
  }
  function quoteOk(inner, c) {
    const frags = normText(inner).split(/\s*(?:…|\.\.\.)\s*/).map(function (x) { return x.replace(/^[\s.,;:!?*()-]+|[\s.,;:!?()-]+$/g, ''); }).filter(function (x) { return x.length >= 2; });
    if (!frags.length) return false;
    for (let i = 0; i < c.sources.length; i++) if (spansIn(c.sources[i], frags)) return true;
    return false;
  }
  function moneyOk(t, c) {
    return t.values.some(function (v) {
      const per = c.money.get(String(t.cur).toUpperCase() + '|' + v);
      return !!per && (!t.period || per.has(t.period));
    });
  }
  const GROUPED = /^\d{1,3}(?:[.,\s\u00a0\u202f\u2009]\d{3})+$/;

  function detectLang(text) {
    const words = normText(text).split(/[^a-zà-ÿ']+/);
    const score = {};
    LANGS.forEach(function (l) {
      const set = STOP[l];
      score[l] = words.filter(function (x) { return set.indexOf(x) >= 0; }).length;
    });
    const best = LANGS.slice().sort(function (a, b) { return score[b] - score[a]; })[0];
    return { lang: best, score: score };
  }

  function check(text, report, opts) {
    opts = opts || {};
    text = String(text == null ? '' : text);
    const c = corpus(report);
    const lang = opts.lang ? norm(opts.lang) : detectLang(text).lang;
    const items = [];
    const qs = quotes(text);
    const insideQuote = function (i) { return qs.some(function (x) { return i > x.index && i < x.index + x.length; }); };

    qs.forEach(function (x) {
      items.push({ kind: 'quote', text: x.text, index: x.index, length: x.length, ok: quoteOk(x.text, c) });
    });

    tokens(text, lang).forEach(function (t) {
      if (insideQuote(t.index)) return;   // a verbatim quote already carries its own numbers
      let ok = false;
      if (t.kind === 'time') ok = c.times.has(t.key);
      else if (t.kind === 'date') ok = t.full ? c.datesFull.has(t.full) : c.datesPart.has(t.part);
      else if (t.kind === 'amount') ok = moneyOk(t, c);
      // a phone number must be an approved one exactly; a plain grouped number ("1 200 000") may also match a number
      else if (t.kind === 'phone') ok = c.phones.has(t.key) || (GROUPED.test(t.text) && (t.values || []).some(function (v) { return c.nums.has(v); }));
      else if (t.kind === 'contact') ok = t.key.indexOf('@') >= 0 ? c.emails.has(t.key) : c.domains.has(t.key);
      else if (t.kind === 'duration') ok = t.dur.some(function (d) { return c.durs.has(d); });   // "1 year" = "12 mois"
      else ok = t.values.some(function (v) { return c.nums.has(v) || c.phones.has(String(v)); });
      items.push({ kind: t.kind, text: t.text, index: t.index, length: t.length || t.text.length, ok: ok });
    });
    items.sort(function (a, b) { return a.index - b.index; });

    const unsupported = items.filter(function (i) { return !i.ok; }).map(function (i) { return i.kind === 'quote' ? '“' + i.text + '”' : i.text; });
    let wrongLang = null;
    if (opts.lang && text.trim()) {
      const d = detectLang(text);
      if (d.lang !== lang && d.score[d.lang] >= 3 && d.score[d.lang] > 2 * d.score[lang]) wrongLang = d.lang;
    }
    const empty = !text.trim();
    // form: the model was asked for 3-5 short sentences; a long ramble is not an explanation, even if its numbers are right
    const maxS = opts.maxSentences || MAX_SENTENCES, maxC = opts.maxChars || 900;
    const nSent = countSentences(text);
    const tooLong = nSent > maxS || text.trim().length > maxC;
    const counts = { numbers: 0, quotes: 0, contacts: 0 };
    items.forEach(function (i) { if (i.kind === 'quote') counts.quotes++; else if (i.kind === 'contact') counts.contacts++; else counts.numbers++; });
    // Verdict consistency: when Veto flags, pauses or blocks, an explanation must not reassure ("this is fine", "no
    // fees", "c'est gratuit"). Words inside a quote of the page, after "the page says", or negated do not count.
    const action = report && report.decision ? report.decision.action : null;
    const reassuring = action === 'flag' || action === 'pause' || action === 'block' ? reassurance(text, insideQuote, function (sent) { return c.sources.some(function (src) { return src.indexOf(sent) >= 0; }); }) : [];
    reassuring.forEach(function (r) { unsupported.push(r.text); });
    return { ok: !empty && !tooLong && unsupported.length === 0 && !wrongLang, unsupported: unsupported, items: items, counts: counts, wrongLang: wrongLang, empty: empty, tooLong: tooLong, sentences: nSent, reassuring: reassuring };
  }

  /* Verdict consistency, part 1: reassurance ("this is fine", "no fees", "kostenlos"). */
  const RE_REASSURE = new RegExp([
    // EN
    "\\b(?:is|are|looks?|seems?|it's|it is|that's|that is|this is|they're)\\s+(?:(?:totally|completely|perfectly|quite|pretty|absolutely|probably)\\s+)?(?:fine|ok|okay|safe|honest|legit(?:imate)?|fair|harmless|trustworthy|free|a good deal)\\b",
    "\\bnothing to worry about\\b", "\\bno (?:need to worry|problem|catch|risk|tricks?)\\b", "\\b(?:no|without any|without) (?:hidden |extra )?(?:fees?|costs?|charges?)\\b",
    "\\bfor free\\b", "\\bcosts? nothing\\b", "\\b(?:you can|feel free to|go ahead and) (?:safely |just )?(?:buy|pay|continue|sign up|accept|subscribe)\\b",
    // NL
    "\\b(?:is|lijkt|lijken|zijn|ziet er)\\s+(?:(?:helemaal|volledig|best|gewoon|perfect)\\s+)?(?:prima|ok[eé]?|in orde|veilig|eerlijk|betrouwbaar|gratis|onschuldig)\\b",
    "\\bgeen (?:verborgen |extra )?kosten\\b", "\\bniets (?:aan de hand|om je zorgen over te maken)\\b", "\\bgeen (?:probleem|zorgen|addertje)\\b",
    "\\bgratis\\b(?!\\s*(?:proef|periode|maand|week|dagen|trial))", "\\bkost(?:en)? niets\\b", "\\bje kunt (?:gerust|veilig|zonder zorgen)\\b",
    // FR
    "\\b(?:est|semble|sont|paraît|c'est|c’est)\\s+(?:(?:tout à fait|totalement|parfaitement|bien)\\s+)?(?:ok|correct|sûr|sans risque|honnête|fiable|gratuit|légitime|une bonne affaire)\\b",
    "\\bsans (?:aucuns? )?frais\\b", "\\baucuns? frais\\b", "\\brien à craindre\\b", "\\bpas de (?:souci|problème|piège|frais)\\b",
    "\\bgratuit(?:e|s|es)?\\b(?!\\s*(?:pendant|d'essai|d’essai))", "\\bne coûte rien\\b", "\\bvous pouvez (?:acheter|payer|continuer|accepter) (?:sans crainte|en toute (?:confiance|sécurité))\\b",
    // DE
    "\\b(?:ist|sind|wirkt|scheint|sieht|wirken|scheinen)\\s+(?:(?:völlig|ganz|total|absolut|wirklich|durchaus|vollkommen|eigentlich|ziemlich)\\s+)?(?:in ordnung|ok|okay|sicher|seriös|ehrlich|fair|harmlos|unbedenklich|vertrauenswürdig|legitim|gratis|kostenlos|umsonst|ein gutes angebot)\\b",
    "\\bkeine? (?:versteckten |zusätzlichen |weiteren )?(?:kosten|gebühren|haken|falle|fallen|tricks?)\\b", "\\b(?:kein|keinen) grund zur sorge\\b", "\\bnichts (?:zu befürchten|zu verbergen|zu beanstanden)\\b",
    "\\bkein (?:problem|risiko|haken)\\b", "\\bkeine sorge\\b", "\\bohne (?:risiko|kosten|gebühren|haken|versteckte kosten)\\b", "\\bkostet nichts\\b",
    "\\b(?:kostenlos|kostenfrei|gebührenfrei|gratis|umsonst)(?:e|er|es|en|em)?\\b(?!\\s*(?:testen?|probe|test|probemonat|testmonat|probezeit|testphase|zeitraum|für\\s+\\d|bis|im\\s+ersten))",
    "\\b(?:du|sie|man) (?:kannst|kann|können) (?:ruhig|bedenkenlos|getrost|problemlos|unbesorgt|gefahrlos)\\b"
  ].join('|'), 'gi');

  /* Part 2: advice that goes against the decision ("pay now" on a flagged report). Recommending to pay, buy, sign up or
     accept is the verdict's job and always the opposite of a flag, a pause or a block. */
  const ACT = {
    en: "(?:pay(?:ing)?|buy(?:ing)?|purchas(?:e|ing)|order(?:ing)?|subscrib(?:e|ing)|sign(?:ing)?\\s?up|accept(?:ing)?|agree(?:ing)?|check\\s?out|continue|proceed|go\\s+ahead)",
    nl: "(?:betal(?:en)?|kop(?:en)?|bestel(?:len)?|abonneer(?:en)?|accepteer(?:en)?|doorgaan|verdergaan|akkoord\\s+gaan)",
    fr: "(?:pay(?:er)?|achet(?:er)?|command(?:er)?|accept(?:er)?|continu(?:er)?|poursuivre|valider|vous\\s+abonner|vous\\s+inscrire)",
    de: "(?:(?:be)?zahlen|kaufen|bestellen|abonnieren|akzeptieren|zustimmen|weitermachen|fortfahren|buchen)"
  };
  const NOT_COND = {
    en: "(?!\\s*:)(?!\\s+(?:only|if|when|after|before|until|unless|once|nothing|nor|less|wisely|carefully|later|late|not|never|too|attention|heed|close|matters|is|are|was|were|will|can|may|might|has|have|had|does|do|did|means|makes)\\b)",
    nl: "(?!\\s+(?:alleen|enkel|als|wanneer|nadat|voordat|tot|niets|niet|nooit|later|pas|aandacht|je|jij|u|we|ze|men|hij|zij)\\b)",
    fr: "(?!\\s+(?:seulement|uniquement|que|si|quand|après|avant|jusqu|sauf|rien|pas|jamais|plus\\s+tard|attention)\\b)",
    de: "(?!\\s+(?:nicht|nie|kein|erst|nur|bevor|wenn|falls|solange|später|ohne|aufmerksamkeit)\\b)"
  };
  const CLAUSE_START = "(?:^|[.!?…;:,\\n]\\s*|\\s[-–—]\\s+|\\b(?:so|just|simply|please|even|alsjeblieft|svp|bitte)\\s+)";
  const RE_ADVICE_IMP = new RegExp('(' + CLAUSE_START + ')(?:go\\s+ahead\\s+and\\s+|do\\s+)?(?:' + [
    "(?:pay|buy|purchase|order|subscribe|sign\\s?up|accept|agree|checkout)\\b" + NOT_COND.en,
    "(?:confirm|complete)\\s+(?:the|your)\\s+(?:order|purchase|payment|subscription)\\b",
    "proceed\\s+(?:to|with)\\s+(?:the\\s+|your\\s+)?(?:pay\\w*|check\\s?out|purchase|order|subscription|sign\\w*)\\b",
    "click\\s+(?:on\\s+)?(?:accept|agree|buy|pay|confirm|subscribe)\\b",
    "(?:betaal|koop|bestel|abonneer(?:\\s+je)?|accepteer|reken\\s+af)\\b" + NOT_COND.nl,
    "schrijf\\s+je\\s+in\\b", "ga\\s+(?:gerust|maar)\\s+(?:door|verder)\\b", "ga\\s+(?:door|verder)\\s+met\\s+(?:betalen|bestellen|de\\s+(?:bestelling|betaling|aankoop))\\b",
    "bevestig\\s+(?:de|je)\\s+(?:bestelling|betaling|aankoop)\\b", "klik\\s+(?:op\\s+)?(?:betalen|kopen|accepteren|akkoord|bestellen)\\b",
    "(?:payez|paye|achetez|achète|commandez|commande|abonnez-vous|inscrivez-vous|acceptez)\\b" + NOT_COND.fr,
    "validez\\s+(?:la|votre)\\s+(?:commande|paiement)\\b", "continuez\\s+(?:vers\\s+le\\s+paiement|à\\s+payer)\\b", "allez-y\\b",
    "(?:bezahle|zahle|kaufe|bestelle|abonniere|akzeptiere|buche)\\b" + NOT_COND.de,
    "(?:bezahlen|zahlen|kaufen|bestellen|abonnieren|akzeptieren|buchen)\\s+sie\\b" + NOT_COND.de,
    "(?:zahl|kauf)\\s+(?:jetzt|sofort|ruhig|einfach|es|das|ihn|sie|nun|schnell)\\b", "stimm(?:e)?\\s+zu\\b", "stimmen\\s+sie\\s+zu\\b",
    "melde\\s+dich\\s+an\\b", "bestätige\\s+(?:die|deine)\\s+(?:bestellung|zahlung|buchung)\\b", "mach\\s+(?:ruhig\\s+)?weiter\\b", "fahre\\s+fort\\b",
    "(?:jetzt|sofort|ruhig|einfach)\\s+(?:zahlen|bezahlen|kaufen|bestellen|abonnieren|buchen|zustimmen|akzeptieren)\\b"
  ].join('|') + ')', 'gi');
  const ADV = { en: "(?:(?:safely|just|simply|now|also|go\\s+ahead|still|surely|definitely|easily)\\s+)+",
    nl: "(?:(?:gerust|veilig|zonder\\s+zorgen|maar|best|ook|nu|zeker|meteen)\\s+)+",
    fr: "(?:(?:sans\\s+crainte|en\\s+toute\\s+(?:confiance|sécurité)|tranquillement|maintenant|bien|déjà|sereinement)\\s+)+",
    de: "(?:(?:ruhig|bedenkenlos|getrost|einfach|jetzt|sicher|gern(?:e)?|ohne\\s+sorge|problemlos|unbesorgt)\\s+)+" };
  const RE_ADVICE_ANY = new RegExp([
    // EN
    "\\b(?:you|u)\\s+(?:can|may|could)\\s+" + ADV.en + ACT.en + "\\b",
    "\\b(?:you|u)\\s+(?:should|ought\\s+to|might\\s+as\\s+well|had\\s+better)\\s+(?:now\\s+)?(?:pay|buy|purchase|order|subscribe|sign\\s?up|accept|agree|checkout)\\b",
    "\\b(?:i|we)\\s+(?:recommend|suggest|advise|would\\s+say)\\b[^.!?]{0,30}?\\b(?:paying|buying|ordering|subscribing|accepting|signing\\s+up|to\\s+(?:pay|buy|order|subscribe|accept|sign)|you\\s+(?:pay|buy|order|subscribe|accept|sign))\\b",
    "\\b(?:it\\s+is|it's|it’s|that\\s+is|that's|that’s)\\s+(?:safe|fine|ok(?:ay)?|good|wise|best|better|a\\s+good\\s+idea)\\s+to\\s+(?:pay|buy|order|subscribe|accept|sign|continue|proceed)\\b",
    "\\b(?:pay|buy|order|subscribe|accept|checkout)\\s+(?:it\\s+|this\\s+|that\\s+)?(?:now|immediately|right\\s+away|straight\\s+away|at\\s+once|today)\\b",
    // NL
    "\\bje\\s+(?:kunt|kan|mag|kon)\\s+" + ADV.nl + ACT.nl + "\\b",
    "\\bje\\s+(?:zou|zoudt|moest)\\s+(?:nu\\s+|best\\s+|beter\\s+|gerust\\s+)?(?:betalen|kopen|bestellen|abonneren|accepteren)\\b",
    "\\bik\\s+(?:raad|adviseer|beveel)\\s+(?:je\\s+)?aan\\b[^.!?]{0,30}?\\b(?:betalen|kopen|bestellen|accepteren|abonneren)\\b",
    "\\bhet\\s+is\\s+(?:veilig|prima|oké|ok|goed|verstandig|beter|slim)\\s+om\\s+(?:te\\s+)?(?:betalen|kopen|bestellen|accepteren|abonneren|doorgaan)\\b",
    "\\b(?:betaal|koop|bestel|accepteer)\\s+(?:het\\s+|dit\\s+|dat\\s+)?(?:nu|meteen|direct|onmiddellijk|vandaag)\\b",
    // FR
    "\\b(?:vous|tu)\\s+(?:pouvez|peux|pourriez|pourrais)\\s+" + ADV.fr + ACT.fr + "\\b",
    "\\b(?:vous|tu)\\s+(?:devriez|devrais|feriez\\s+mieux\\s+de)\\s+(?:payer|acheter|commander|accepter|vous\\s+abonner|continuer)\\b", "\\b(?:vous|tu)\\s+(?:pouvez|peux)\\s+y\\s+aller\\b",
    "\\bn['’]hésitez\\s+pas\\s+à\\s+(?:payer|acheter|commander|accepter|vous\\s+abonner|continuer)\\b",
    "\\bje\\s+(?:vous\\s+|te\\s+)?(?:conseille|recommande)\\s+(?:de\\s+)?(?:payer|acheter|commander|accepter|vous\\s+abonner)\\b",
    "\\bil\\s+est\\s+(?:sûr|sans\\s+risque|prudent|bon|préférable)\\s+de\\s+(?:payer|acheter|commander|accepter|continuer)\\b",
    "\\b(?:payez|achetez|commandez|acceptez|validez)\\s+(?:le\\s+|ça\\s+|cela\\s+)?(?:maintenant|immédiatement|tout\\s+de\\s+suite|aujourd['’]hui)\\b",
    // DE
    "\\b(?:du|sie)\\s+(?:kannst|kannst|könntest|solltest|darfst|können|sollten|dürfen)\\s+" + ADV.de + ACT.de + "\\b",
    "\\b(?:du|sie)\\s+(?:solltest|sollten)\\s+(?:jetzt\\s+)?(?:zahlen|bezahlen|kaufen|bestellen|abonnieren|akzeptieren|zustimmen)\\b",
    "\\b(?:kannst|könntest|können)\\s+(?:du|sie)\\s+" + ADV.de + ACT.de + "\\b",
    "\\bich\\s+(?:empfehle|rate)\\s+(?:dir\\s+|ihnen\\s+)?(?:zu\\s+)?(?:[^.!?]{0,20}?\\b)?(?:zahlen|kaufen|bestellen|zuzustimmen|zu\\s+(?:zahlen|kaufen|bestellen|akzeptieren|abonnieren))\\b",
    "\\bes\\s+ist\\s+(?:sicher|in\\s+ordnung|okay|ok|klug|besser|gut|ratsam|unbedenklich)\\s+(?:jetzt\\s+)?(?:zu\\s+)?(?:zahlen|kaufen|bestellen|akzeptieren|zustimmen|abonnieren)\\b",
    "\\b(?:zahlen|bezahlen|kaufen|bestellen|akzeptieren)\\s+(?:sie\\s+)?(?:jetzt|sofort|gleich)\\b"
  ].join('|'), 'gi');
  const RE_NEG_BEFORE = /(?:\bnot|n't|n’t|\bnever|\bno longer|\bno need to|\bwithout|\bavoid(?:ing)?|\binstead of|\bbefore|\buntil|\bunless|\bif|\bwhether|\bwhen|\bonce|\bafter|\bniet|\bgeen|\bzonder|\bvermijd\w*|\bvoordat|\btot|\btenzij|\bals|\bnadat|\bwanneer|\bpas|\bjamais|\bplus|\bnooit|\bévit\w*|\bsans|\bavant\s+de|\bavant\s+que|\bjusqu\S*|\bsi|\bquand|\blorsque|\bnicht|\bkein\w*|\bnie|\bniemals|\bohne|\bvermeid\w*|\bbevor|\bbis|\bwenn|\bfalls|\bob|\bsolange|\bnachdem)\s+(?:\S+\s+){0,2}$/i;
  const RE_REPORTED = /\b(?:says?|claims?|promises?|calls? (?:it|this)|advertis\w*|zegt|beweert|belooft|noemt|(?:il|elle|on|qui|page) dit|dit que|affirme|prétend|promet|annonce|indique|essai|proef\w*|trial|sagt|behauptet|verspricht|wirbt|nennt|laut|probe\w*|testphase|testmonat|probemonat)\b[^.!?]*$/i;
  // what the page does to the reader: advice repeated as the page's own push is not Veto's advice
  const RE_PUSH = /\b(?:says?|claims?|promises?|pushes|pressures?|urges?|rushes|forces|tricks?|tells|asks|wants|invites|encourages|tempts|tries to|dwingt|vraagt|wil|probeert|spoort|lokt|jaagt|zegt|beweert|pousse|presse|incite|oblige|demande|veut|invite|essaie|sagt|behauptet|drängt|zwingt|fordert|verlangt|will|möchte|versucht|drückt|bedrängt|lockt)\b[^.!?]*$/i;
  function findAdvice(text, insideQuote, verbatim) {
    const out = [];
    [[RE_REASSURE, 'reassure', false], [RE_ADVICE_IMP, 'advice', true], [RE_ADVICE_ANY, 'advice', false]].forEach(function (spec) {
      const re = spec[0];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (!m[0]) { re.lastIndex++; continue; }
        const lead = spec[2] ? (m[1] || '').length : 0;
        const i = m.index + lead, hit = m[0].slice(lead);
        if (insideQuote(i)) continue;
        const sentence = text.slice(Math.max(0, i - 160), i).split(/[.!?…]\s/).pop();
        const clause = sentence.split(/[,;:]\s|\s[-–—]\s/).pop();
        const ctx = spec[1] === 'advice' ? clause : sentence;
        if (RE_NEG_BEFORE.test(ctx) || RE_REPORTED.test(ctx) || (spec[1] === 'advice' && RE_PUSH.test(ctx))) continue;
        // Veto's own sentence, copied word for word from the report, is the authoritative text
        if (verbatim) {
          const from = i - sentence.length, rest = /[.!?…](?=\s|$)/.exec(text.slice(i + hit.length));
          const whole = normText(text.slice(from, i + hit.length + (rest ? rest.index + 1 : text.length)));
          if (whole.length >= 12 && verbatim(whole)) continue;
        }
        // a question is not a recommendation
        const tail = /[.!?…](?=\s|$)/.exec(text.slice(i + hit.length));
        if (spec[1] === 'advice' && tail && tail[0] === '?') continue;
        out.push({ text: hit.trim(), index: i, type: spec[1] });
      }
    });
    return out.sort(function (a, b) { return a.index - b.index; });
  }
  function reassurance(text, insideQuote, verbatim) { return findAdvice(text, insideQuote, verbatim); }

  /* ------------------------------------------------------------------ */
  /* A pasted report is data from outside: validate it against the full schema and rebuild a clean copy.            */
  /* Veto.explain.sanitizeReport(obj) -> { ok: true, report } | { ok: false, error }                                */
  /* Unknown fields are dropped, every field has a type and a bound, depth and size are limited, and the walk is    */
  /* iterative. The copy is what gets rendered, put in a prompt and checked against.                                */
  /* ------------------------------------------------------------------ */
  function withinLimits(root) {
    const stack = [[root, 0]];
    let nodes = 0, chars = 0;
    while (stack.length) {
      const it = stack.pop(), x = it[0], d = it[1];
      if (x == null || typeof x === 'boolean') continue;
      if (++nodes > LIM.nodes) return false;
      if (typeof x === 'string') { chars += x.length; if (chars > LIM.chars) return false; }
      else if (typeof x === 'number') { if (!isFinite(x)) return false; }
      else if (typeof x === 'object') {
        if (d >= LIM.depth) return false;
        const ks = Array.isArray(x) ? null : Object.keys(x);
        const n = ks ? ks.length : x.length;
        if (n > 5000) return false;
        for (let i = 0; i < n; i++) stack.push([ks ? x[ks[i]] : x[i], d + 1]);
      } else return false;
    }
    return true;
  }
  function bad(path, why) { const e = new Error(path + ' ' + why); e.schema = true; throw e; }
  function vObj(v, path) { if (!v || typeof v !== 'object' || Array.isArray(v)) bad(path, 'must be an object'); return v; }
  function vArr(v, path, max) { if (!Array.isArray(v)) bad(path, 'must be a list'); if (v.length > max) bad(path, 'has too many entries'); return v; }
  function vStr(v, path, max) { if (typeof v !== 'string') bad(path, 'must be text'); if (v.length > max) bad(path, 'is too long'); return v; }
  function vNum(v, path, lo, hi) { if (typeof v !== 'number' || !isFinite(v) || v < lo || v > hi) bad(path, 'must be a number from ' + lo + ' to ' + hi); return v; }
  function opt(o, k, fn) { return o[k] == null ? undefined : fn(o[k]); }
  function vText(v, path) {   // a string or { en, nl, fr, de }
    if (typeof v === 'string') return vStr(v, path, 2000);
    const o = vObj(v, path), r = {};
    LANGS.forEach(function (l) { if (o[l] != null) r[l] = vStr(o[l], path + '.' + l, 2000); });
    if (!Object.keys(r).length) bad(path, 'needs text');
    return r;
  }
  function vMoney(v, path) {
    const o = vObj(v, path);
    const r = { amount: vNum(o.amount, path + '.amount', 0, 1e9), currency: vStr(o.currency, path + '.currency', 3).toUpperCase() };
    if (!/^[A-Z]{3}$/.test(r.currency)) bad(path + '.currency', 'must be a 3-letter code');
    if (o.period != null) r.period = vStr(o.period, path + '.period', 20);
    return r;
  }
  function vQuote(o, r, path) {
    if (o.quote != null) r.quote = vStr(o.quote, path + '.quote', 2000);
    if (o.source != null) r.source = vStr(o.source, path + '.source', 20);
    return r;
  }
  function sanitizeReport(input) {
    try {
      if (!withinLimits(input)) return { ok: false, error: 'The report is too large or too deeply nested.' };
      const r = vObj(input, 'report'), out = {};
      out.findings = vArr(r.findings, 'findings', 100).map(function (f, i) {
        const p = 'findings[' + i + ']';
        f = vObj(f, p);
        const o = { title: vText(f.title, p + '.title') };
        if (f.pattern != null) o.pattern = vStr(f.pattern, p + '.pattern', 20);
        if (f.code != null) o.code = vStr(f.code, p + '.code', 64);
        if (f.stake != null) o.stake = vStr(f.stake, p + '.stake', 32);
        if (f.severity != null) o.severity = vNum(f.severity, p + '.severity', 0, 10);
        if (f.explain != null) o.explain = vText(f.explain, p + '.explain');
        if (f.ask != null) o.ask = vText(f.ask, p + '.ask');
        o.evidence = f.evidence == null ? [] : vArr(f.evidence, p + '.evidence', 50).map(function (e, j) {
          e = vObj(e, p + '.evidence[' + j + ']');
          return vQuote(e, { quote: vStr(e.quote, p + '.evidence[' + j + '].quote', 2000) }, p + '.evidence[' + j + ']');
        });
        return o;
      });
      if (r.truthGaps != null) out.truthGaps = vArr(r.truthGaps, 'truthGaps', 50).map(function (g, i) {
        const p = 'truthGaps[' + i + ']';
        g = vObj(g, p);
        const o = { claim: vQuote(vObj(g.claim, p + '.claim'), { quote: vStr(g.claim.quote, p + '.claim.quote', 2000) }, p + '.claim'),
          fact: vQuote(vObj(g.fact, p + '.fact'), { quote: vStr(g.fact.quote, p + '.fact.quote', 2000) }, p + '.fact') };
        if (g.kind != null) o.kind = vStr(g.kind, p + '.kind', 40);
        if (g.explain != null) o.explain = vText(g.explain, p + '.explain');
        return o;
      });
      const d = vObj(r.decision, 'decision');
      const action = vStr(d.action, 'decision.action', 10);
      if (['allow', 'flag', 'pause', 'block'].indexOf(action) < 0) bad('decision.action', 'must be allow, flag, pause or block');
      out.decision = { action: action, pauseSeconds: d.pauseSeconds == null ? 0 : vNum(d.pauseSeconds, 'decision.pauseSeconds', 0, 3600) };
      out.decision.reasons = d.reasons == null ? [] : vArr(d.reasons, 'decision.reasons', 20).map(function (x, i) { return vText(x, 'decision.reasons[' + i + ']'); });
      out.decision.help = d.help == null ? [] : vArr(d.help, 'decision.help', 10).map(function (h, i) {
        const p = 'decision.help[' + i + ']';
        h = vObj(h, p);
        const o = { name: vStr(h.name, p + '.name', 200), contact: vStr(h.contact, p + '.contact', 200) };
        if (h.id != null) o.id = vStr(h.id, p + '.id', 40);
        if (h.role != null) o.role = vStr(h.role, p + '.role', 40);
        return o;
      });
      if (r.pressure != null) {
        const pr = vObj(r.pressure, 'pressure');
        out.pressure = { level: vStr(pr.level, 'pressure.level', 10) };
        if (['clear', 'caution', 'high'].indexOf(out.pressure.level) < 0) bad('pressure.level', 'must be clear, caution or high');
        if (pr.score != null) out.pressure.score = vNum(pr.score, 'pressure.score', 0, 10000);
        if (pr.outOf != null) out.pressure.outOf = vNum(pr.outOf, 'pressure.outOf', 0, 10000);
      }
      if (r.counts != null) {
        const c = vObj(r.counts, 'counts');
        out.counts = { tricks: vNum(c.tricks, 'counts.tricks', 0, 100000), gaps: vNum(c.gaps, 'counts.gaps', 0, 100000), total: vNum(c.total, 'counts.total', 0, 100000) };
      }
      if (r.commitment != null) {
        const c = vObj(r.commitment, 'commitment'), o = {};
        ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].forEach(function (k) {
          const f = c[k], p = 'commitment.' + k;
          if (f == null) { o[k] = null; return; }
          vObj(f, p);
          const x = {};
          if (k === 'price') x.value = vMoney(f.value, p + '.value');
          else if (k === 'minTerm') { x.value = vNum(f.value, p + '.value', 0, 1200); if (f.unit != null) x.unit = vStr(f.unit, p + '.unit', 20); if (f.prepaid != null) x.prepaid = !!f.prepaid; }
          else x.value = vStr(f.value, p + '.value', 60);
          o[k] = vQuote(f, x, p);
        });
        o.notFound = c.notFound == null ? [] : vArr(c.notFound, 'commitment.notFound', 10).map(function (k, i) { return vStr(k, 'commitment.notFound[' + i + ']', 20); });
        out.commitment = o;
      }
      if (r.trueCost != null) {
        const t = vObj(r.trueCost, 'trueCost'), o = {};
        o.unit = t.unit == null ? '' : vStr(t.unit, 'trueCost.unit', 40);
        if (t.spend != null) o.spend = vMoney(t.spend, 'trueCost.spend');
        if (t.item != null) { const it = vObj(t.item, 'trueCost.item'); o.item = { units: vNum(it.units, 'trueCost.item.units', 0, 1e9) }; }
        if (t.plan != null) o.plan = vArr(t.plan, 'trueCost.plan', 20).map(function (x, i) {
          const p = 'trueCost.plan[' + i + ']';
          x = vObj(x, p);
          return { units: vNum(x.units, p + '.units', 0, 1e9), price: vNum(x.price, p + '.price', 0, 1e9), count: vNum(x.count, p + '.count', 0, 100000) };
        });
        if (t.leftoverUnits != null) o.leftoverUnits = vNum(t.leftoverUnits, 'trueCost.leftoverUnits', 0, 1e9);
        if (t.leftoverValue != null) o.leftoverValue = vMoney(t.leftoverValue, 'trueCost.leftoverValue');
        if (t.picked != null) {
          const k = vObj(t.picked, 'trueCost.picked');
          o.picked = { units: vNum(k.units, 'trueCost.picked.units', 0, 1e9), price: vNum(k.price, 'trueCost.picked.price', 0, 1e9), covers: !!k.covers,
            leftoverUnits: vNum(k.leftoverUnits == null ? 0 : k.leftoverUnits, 'trueCost.picked.leftoverUnits', 0, 1e9) };
          if (k.overpay != null) o.picked.overpay = vMoney(k.overpay, 'trueCost.picked.overpay');
        }
        out.trueCost = o;
      }
      if (r.minimumCost != null) {
        const m = vObj(r.minimumCost, 'minimumCost');
        if (m.line != null) out.minimumCost = { line: vText(m.line, 'minimumCost.line') };
        if (out.minimumCost && typeof out.minimumCost.line === 'string') delete out.minimumCost;
      }
      return { ok: true, report: out };
    } catch (e) {
      if (e && e.schema) return { ok: false, error: 'This is not a report Veto can explain: ' + e.message + '.' };
      return { ok: false, error: 'This is not a report Veto can explain.' };
    }
  }

  return {
    explain: {
      version: VERSION,
      langs: LANGS.slice(),
      langName: function (l) { return LANG_NAME[norm(l)]; },
      buildPrompt: buildPrompt,
      facts: factsText,
      check: check,
      sanitizeReport: sanitizeReport,
      template: template,
      detectLang: function (t) { return detectLang(t).lang; },
      _tokens: tokens,
      _quotes: quotes
    }
  };
});
