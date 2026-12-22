/*
 * veto-core.js : the Veto engine.
 *
 *   Veto.analyze(snapshot, opts) -> Report      pure, synchronous, deterministic, no DOM, no network
 *   Veto.verifyQuotes(report, snapshot)         every quote must be a verbatim substring of its source
 *   Veto.PATTERNS                               P1..P8 metadata in EN / NL / FR
 *
 * How it is built (read this first):
 *
 *   1. LEXICONS    Multilingual wording rules (EN, NL, FR, some DE), compiled once at load. They describe how a
 *                  trick is usually worded on the web, never a specific site.
 *   2. STRUCTURE   Rules over controls: a ticked box with a price, a reject button deeper than the accept
 *                  button, a fee that only exists at a later step.
 *   3. TRUTH GAPS  Reassuring CLAIMS on the page ("cancel any time") are matched against FACTS in the fine print
 *                  ("minimum term 12 months"). A gap is a claim that a fact contradicts. A fact the page states
 *                  openly next to the offer is not a gap.
 *   4. TRUE COST   Virtual currency bundles are parsed and a small unbounded-knapsack finds the cheapest way to
 *                  reach the item price. What is left over is money you paid for nothing.
 *   5. DECISION    Findings -> pressure score -> allow / flag / pause. Humans are never blocked.
 *
 * Two promises the code keeps:
 *   - Never guess. A field without a verbatim quote is null. A fact that is negated ("no cancellation fee") is
 *     not a fact. An honest page must come out clean.
 *   - Every quote is an exact slice of the text it was found in, and the engine re-checks that before returning.
 */
(function (root, factory) {
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (extension: lib/frame.js)
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ENGINE = 'veto-core@1.0.0';

  // ------------------------------------------------------------------------------------------------------------
  // Regex helpers. Sources are written with plain spaces and straight apostrophes; R() widens them so that a
  // no-break space (innerText gives "9,99\u00a0€") or a typographic apostrophe still matches.
  // No lookbehind anywhere: older Safari cannot parse it.
  // ------------------------------------------------------------------------------------------------------------
  const SP = '[ \\u00a0\\u202f]';
  // "Within one sentence" ([^.!?]) must not stop at the dot of an amount or a version ("€60.00", "1.100 shards", "v2.1"):
  // a dot right before a digit does not end a sentence.
  const IN_SENTENCE = '(?:[^.!?]|\\.(?=\\d))';
  function R(src, flags) {
    src = src.split('[^.!?]').join(IN_SENTENCE);
    // Widen spaces and apostrophes to their typographic variants; inside a character class add the variants in place.
    let out = '', inClass = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === '\\') { out += ch + (src[i + 1] || ''); i++; continue; }
      if (ch === '[' && !inClass) inClass = true;
      else if (ch === ']' && inClass) inClass = false;
      if (ch === ' ') out += inClass ? ' \u00a0\u202f' : SP;
      else if (ch === "'") out += inClass ? "'\u2019" : "['\u2019]";
      else out += ch;
    }
    return new RegExp(out, flags === undefined ? 'gi' : flags);
  }

  // The biggest patterns cost the most and match on few pages. `needs` is a short pattern that every match of the big one also contains, so the big one
  // only has to read the text around those places: no match is longer than REACH, so none falls outside. Same matches, a fraction of the work.
  // test/needs.test.mjs compares both ways of reading on all wording the tests hold.
  const GATED = [], REACH = 600;
  function gate(name, re, needs) { re.needs = new RegExp(needs.source, 'gi'); GATED.push([name, re]); return re; }
  /** Calls fn(match) for every match of a global pattern, in order; m.index counts in the whole text. fn returns where to go on, or false to stop. */
  function eachMatch(re, text, fn) {
    const near = [];
    if (re.needs && text.length <= 4 * REACH) {   // a short text is read whole, or not at all
      re.needs.lastIndex = 0;
      if (re.needs.test(text)) near.push([0, text.length]);
    } else if (re.needs) {
      let h;
      re.needs.lastIndex = 0;
      while ((h = re.needs.exec(text))) {
        const lo = Math.max(0, h.index - REACH), hi = Math.min(text.length, h.index + h[0].length + REACH), last = near[near.length - 1];
        if (last && lo <= last[1]) last[1] = hi; else near.push([lo, hi]);
      }
    } else near.push([0, text.length]);
    for (let i = 0; i < near.length; i++) {
      const lo = near[i][0], part = near.length === 1 && !lo && near[i][1] === text.length ? text : text.slice(lo, near[i][1]);
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(part))) {
        if (!m[0]) { re.lastIndex++; continue; }
        m.index += lo;
        const next = fn(m);
        if (next === false) return;
        re.lastIndex = next - lo;
      }
    }
  }

  // Word edges for sources that must not match inside a longer word (no lookbehind: a leading non-letter is consumed instead)
  const L_ = '(?:^|[^a-zà-ÿ])', E_ = '(?![a-zà-ÿ])';

  const MASK = '\u0001';            // fills fine-print regions inside the page text so offsets stay valid
  const SEP = '\n' + MASK + '\n';   // joins separate texts into one corpus; no rule may match across it

  // money-grammar:begin
  // Money, one grammar for the whole engine. A numeral is one of: 1.234,56 | 1,234.56 | 1 234,56 | 1 234.56 | 1'234.56 | 19,99 | 19,- | 19.–
  // (groups of three, either decimal separator after any grouping; never a number cut in the middle: (?!\d)).
  // The whole-price suffix ("19,-", "1.200,-", "19.–") belongs to every numeral shape, and a numeral never starts inside another
  // ("200,- €" is not read out of "1.200,- €": a digit, or a digit and one separator, right before is part of the same number).
  // Raised cents travel as superscript digits ("19⁹⁹"): the page readers write a raised pair of digits after a whole amount that way, so a quote stays
  // what the page shows. After an amount that already has decimals a superscript is a footnote mark and stays outside the number.
  const SUP = '[\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u2079]';
  const NUM = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:[\\u0020\\u00a0\\u202f\\u2009]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:[\\x27\\u2019]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?:,-|[.,][-\\u2013]|(?<![.,]\\d{1,2})' + SUP + '{2}(?!' + SUP + '))?(?!\\d)';
  // Symbols (a sign may follow them: "€-5"), then codes and words. A qualified dollar (US$, CA$, C$, A$) is its own currency; a bare $ stays ambiguous.
  const CUR_SYM = '(?:€|US\\$|CA\\$|CDN\\$|AU\\$|(?<![a-z])C\\$|(?<![a-z])A\\$|\\$|£)';
  // Words too: Franken / francs (CHF), Pfund (GBP; only where it is not a weight), Kronen / kroner / kronor (a krone of any Nordic country:
  // read as one of them and flagged ambiguous), złoty and forint. "Fr." and "Ft" are left out: they are also Friday and feet.
  const CUR_CODE = '(?:EUR|euros?|USD|CAD|AUD|GBP|CHF|SFr\\.?|Franken|francs?|Pfund(?!\\s+(?!pro\\b|je\\b|im\\b|per\\b|monatlich|jährlich|täglich|wöchentlich|sterling|gesamt|inkl|zzgl|exkl|brutto|netto)[a-zà-ÿ])|SEK|NOK|DKK|Kronen|kroner|kronor|PLN|zł|z[łl]oty|z[łl]otych|CZK|Kč|HUF|forints?|RON|lei|BGN|лв\\.?|ISK|kr\\.(?=\\s?\\d)|kr(?![a-zà-ÿ]))';
  const CUR = '(?:' + CUR_SYM + '|' + CUR_CODE + ')';
  // Compact "19€99" / "5£50": no space on either side and exactly two digits after the symbol is major and minor units (19.99), as French and Belgian shops write it.
  // The whole part of a compact price is any integer the numeral grammar knows: 1200, 1.200, 1,200, 1 200, 1'200. A compact price never starts inside a larger number.
  const MAJOR_INT = '(?:\\d{1,3}(?:[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d{3})+|\\d+)';
  const PRICE_COMPACT = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + '(?:[€£$]\\d{2}(?![\\d]|[.,]\\d)|[\\u0020\\u00a0\\u202f\\u2009]?[€£$]' + SUP + '{2}(?!' + SUP + '))';
  // A small whole number in front of a currency is a quantity when the words say so: "2 €30" (the symbol sticks to the second number), "2 € 99 tickets" (a counted noun
  // follows it), "Buy 2€ 99" (a count of 20 or less, then the second number ends the text). Only then is the price the second number. Everything else is a price with the symbol
  // after it, whatever follows: "90 € 20 GB", "9 € 14 Std", "90 € 2 x €15" read 90, 9 and 90. The rule is spelled out, never a lookahead that rejects a price because of what trails.
  // A price followed by another price, a share or a duration ("10 € 15 € 20 €", "20 € 15 jours", "9 € 10 %") has no quantity in it either.
  const PLAIN_INT = '\\d{1,3}(?!\\d|[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d)';
  const QTY_NOUN_AFTER = '(?:tickets?|kaartjes?|billets?|karten?|seats?|places?|plaatsen|plätze|persons?|people|personen|personnes?|adults?|children|kids?|guests?|nights?|nachten|nuits?|nächte|items?|pcs|pieces?|stuks?|stück|licen[cs]es?|users?|packs?|boxes|orders?|passes|rooms?|chambres?|zimmer|kamers?|units?|articles?|artikel|cards?|shirts?|bottles?|gifts?)(?![a-zà-ÿ])';
  const QTY_FORM = '(?:(?<=\\s' + CUR_SYM + ')[\\-\\u2212]?\\d|\\s?[\\-\\u2212]?' + NUM + '\\s?' + QTY_NOUN_AFTER +
    '|(?<=(?<![\\d.,\\x27\\u2019])(?:[1-9]|1\\d|20)\\s?' + CUR + ')\\s?[\\-\\u2212]?' + NUM + '(?=\\s*(?:$|[.,;:!?)\\]])))';
  // "19 € 99", "4 € 99": the euro sign as the decimal mark, spaced on both sides. Only for two digits that look like the end of a price (x5, x9, 00, 50,
  // 90: "2 € 30" stays a count and a price) with nothing after them that makes them a count, a size, a duration or a second price, and no currency before.
  const SPACE1 = '[\\u0020\\u00a0\\u202f\\u2009]';
  const PRICE_SPACED = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?<!(?:€|£|\\$|EUR|CHF)' + SPACE1 + '?)' + MAJOR_INT + SPACE1 + '€' + SPACE1 +
    '(?:\\d[59]|00|50|90)(?![\\d]|[.,]\\d)(?!\\s?(?:€|£|\\$|%|EUR|CHF|[x×](?![a-z])|' + QTY_NOUN_AFTER +
    '|(?:[kmg]i?[bo]|mbit|std|stunden|h|uur|heures?|hours?|min(?:uten|utes)?|sec|dagen|days?|jours?|tage?n?|weeks?|weken|semaines?|wochen?|months?|maanden|mois|monate?n?|jaar|jaren|years?|ans?|jahre?n?|km|kg|g|l|cl|ml|m[²2]?|cm|mm)(?![a-zà-ÿ\'\u2019])))';
  // Between a number and its currency: any space but the box mark (U+2002) the page readers put between two boxes, which no amount crosses.
  const CUR_GAP = '[^\\S\\u2002]?';
  // "199:-" and "1 129:-" are how Nordic shops write a whole krone price.
  const PRICE_COLON = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + ':-(?![\\d:()\\[\\]\\-])';
  // (the digit check comes first: the look-behinds of the forms that start with a digit are then not tried at every letter of the page)
  const PRICE = '(?:(?=\\d)(?:' + PRICE_COMPACT + '|' + PRICE_SPACED + '|' + PRICE_COLON + ')|' + CUR_SYM + CUR_GAP + '[\\-\\u2212]?' + NUM + '|(?<![a-z])' + CUR_CODE + CUR_GAP + NUM +
    '|(?=\\d)(?:(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + PLAIN_INT + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])(?!' + QTY_FORM + ')' +
    '|(?!' + PLAIN_INT + CUR_GAP + CUR + ')' + NUM + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])))';
  // money-grammar:end
  const RE_PRICE = R(PRICE);
  const RE_PRICE_1 = R(PRICE, 'i');
  // Between a price and its period: a footnote mark ("€9.99¹ per month") and whom it is per ("€8 per user / month").
  const PERIOD = '(?:\\s?[*†‡\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u207e]{1,3}){0,2}(?:\\s?(?:per|p\\.|pro|par|\\/)\\s?(?:user|seat|person|member|persoon|gebruiker|lid|utilisateur|personne|membre|nutzer|benutzer|mitglied)(?![a-zà-ÿ]))?' +
    '(?:\\s?(?:\\/\\s?|(?:per|a|an|each|every|par|pro|p\\.|je|im)\\s)(month|mo|maand|mnd|mois|monat|year|yr|jaar|an|année|jahr|week|semaine|woche|4 weken|4 weeks|4 semaines|4 wochen|vier wochen|quarter|kwartaal|trimestre|quartal|day|dag|jour|tag)(?![a-zéäöü])|\\s(monatlich|jährlich|wöchentlich|vierteljährlich|täglich|vierwöchentlich|zweiwöchentlich|halbjährlich|monthly|yearly|annually|weekly|daily|quarterly|bi-?weekly|fortnightly|four-?weekly|maandelijks|jaarlijks|wekelijks|dagelijks|driemaandelijks|vierwekelijks|tweewekelijks|mensuel(?:le)?|annuel(?:le)?|hebdomadaire|quotidien(?:ne)?|trimestriel(?:le)?|bimensuel(?:le)?)(?![a-zäöüéè]))';
  const RE_PRICE_PERIOD = R(PRICE + PERIOD);
  const RE_PERIOD_AT = R('^' + PERIOD, 'i');   // not global: a global regex used with exec() keeps its position between pages
  // Intro prices: "€0,01 (was €21,99) for the first year, with a 3-year term; you pay €45,99 today".
  const RE_FIRST_YEAR = R('(?:for (?:the )?first year|1st (?:yr|year)(?: only)?|first year only|(?:voor )?het eerste jaar|eerste jaar|(?:pour )?la première année|1(?:re|ère) année|(?:im|für das) erste[nr]? jahr)');
  // "...for the first 6 months", "voor de eerste 3 maanden", "pendant les 3 premiers mois", "für die ersten 3 Monate" right after a price: an introductory
  // phase of that many months. "for 12 months" alone is a term, not an intro, so the word "first" is required.
  const RE_INTRO_FIRST = R('^[^.!?]{0,24}?(?:\\b(?:for|voor|pendant|pour|für|gedurende|during)\\s+)?(?:the |de |les |die )?(?:(?:first|eerste|erste[nr]?)\\s+(?:(\\d{1,2})\\s*)?(months?|maand(?:en)?|monat(?:e|en)?)|premi(?:er|ère)\\s+(mois)|(\\d{1,2})\\s+premi(?:ers|ères?)\\s+(mois)|premi(?:ers|ères)\\s+(mois))(?![a-zéäöü])', 'i');
  // The same intro phase without the word "first", when a later price follows: "€5/month for 3 months, then €100/year", "voor 6 maanden, daarna ...".
  // The "then" word must follow right behind the period; "€10/month for 12 months. Minimum term 12 months." stays a term.
  const RE_INTRO_BOUNDED = R('^[^.!?]{0,24}?\\b(?:for|voor|pendant|pour|für|gedurende|during)\\s+(\\d{1,2})\\s*(?:(months?|maand(?:en)?|mois|monat(?:e|en)?)|(years?|jaar|jaren|ans?|jahre?n?))(?![a-zéäöü])(?=[\\s,;:(\\-–—]{0,6}(?:and |en |et |und )?(?:then|afterwards|after that|thereafter|from then on|daarna|vervolgens|nadien|hierna|ensuite|puis|après|danach|anschließend|dann|später)\\b)', 'i');
  const RE_INTRO_TERM = R('(?:with|bij|met|avec|pour|bei|mit)\\s+(?:an?\\s+|een\\s+|une?\\s+|einer\\s+)?(\\d{1,2})[\\s-]?\\/?\\s?(?:yr|years?|jaar|jaren|ans?|jahre?n?)\\b|(?:term|termijn|registratie|registration|durée|engagement|laufzeit) (?:van|de|of|von) (\\d{1,2}) (?:jaar|jaren|ans|years?|jahren?)', 'i');
  const RE_PAY_TODAY = R('(?:you(?:\'ll)? pay|je betaalt|u betaalt|vous payez|sie zahlen)\\s+(' + PRICE + ')\\s+(?:today|now|vandaag|nu|aujourd\'hui|maintenant|heute|jetzt)|(?:today|vandaag|aujourd\'hui|heute)(?: te betalen| à payer| zu zahlen)?:?\\s*(' + PRICE + ')', 'i');
  // An "estimated value" or "worth" next to a price is not what you pay.
  const RE_NOT_PRICE_BEFORE = /(?:estimated(?: value)?|appraised(?: value)?|geschatte(?: waarde)?|waarde|valeur(?: estimée)?|estimée|geschätzte[rn]?(?: wert)?|wert|worth)\s*:?\s*$/i;
  // An amount that is a bonus, discount, voucher, credit, saving or free-shipping threshold is not what you pay.
  // Looked at before the amount ("extra €5", "save €10", "Gutschein über 10 €") and after it ("€5 bonus", "10 € de réduction").
  const RE_NOT_PRICE_BEFORE_2 = R('(?:\\b(?:earn|earns|earning|earnings|referral|referrals|commission|verdien|verdient|verdienen|verdiensten|gagnez|gagner|gagne|parrainage|provision|empfehlung|werbeprämie)\\b(?:[\\s:]*(?:(?:up to|to|bis zu|tot|jusqu\\W+à|maximaal|max)\\s*)?(?:[€$£]\\s?\\d[\\d.,]*(?![\\d.,])|\\d[\\d.,]*(?![\\d.,])\\s?[€$£]))*[\\s:]*(?:(?:up to|to|bis zu|tot|jusqu\\W+à|maximaal|max)\\s*)?$|\\b(?:extra|bonus|korting|kortingen|discount|rabatt|gutschein|voucher|coupon|tegoed|credit|cashback|guthaben|save|saving|savings|spare|sparen|spaar|besparen|bespaar|économisez|économie|economisez|réduction|remise|reward|beloning|prämie|geschenk|cadeau|gift|ersparnis)\\s*(?:of|van|von|de|d\'|over|über|tot|bis zu|jusqu\'à|up to|:)?\\s*$' +
    '|(?:\\b(?:gratis|free|kostenlos|offert[es]?|gratuit[es]?|franco)\\s+(?:verzending|shipping|delivery|levering|bezorging|livraison|versand|lieferung|port|frais de port)|\\b(?:livraison|frais de port|verzending|versand|shipping|delivery)\\s+(?:offert[es]?|gratuit[es]?|gratis|free|kostenlos)|\\b(?:versandkostenfrei|portofrei|kostenloser versand))[^.!?\\n]{0,25}?(?:vanaf|from|over|above|dès|à partir de|ab|bei|über|boven|orders over)\\s*(?:een bestelwaarde van|einem bestellwert von|une commande de|a|an)?\\s*$)', 'i');
  const RE_NOT_PRICE_AFTER = R('^(?:\\s*[€$£]?\\s?\\d[\\d.,]*(?![\\d.,])\\s?[€$£]?)*\\s*(?:per|pro|par|voor|für|je|for each|for every|pour chaque|für jede[nr]?)\\s+(?:successful\\s+|each\\s+|every\\s+|elke\\s+|chaque\\s+|jede[nr]?\\s+|geslaagde\\s+)?(?:referral|referred|friend|invite|invitation|sign-?up|vriend|doorverwijzing|verwijzing|uitnodiging|parrainage|filleul|ami|empfehlung|freund|einladung|geworben)|^\\s*(?:(?:of|de|d\'|van)\\s+)?(?:extra\\s+|gratis\\s+|free\\s+)?(?:bonus|korting|discount|off\\b|réduction|remise|rabatt|gutschein|voucher|coupon|tegoed|credit(?!s)|cashback|guthaben|bespaard|besparing|savings?\\b|saved|ersparnis|geschenkt|cadeau|gift|économie|économisé|billiger|goedkoper|reward|beloning|prämie|ermäßigung|versandkostenfrei|portofrei)', 'i');
  // A price that is shown crossed out or as the earlier price is not the price to pay.
  const RE_OLD_PRICE_BEFORE = R('(?:\\b(?:was|voorheen|vroeger|oorspronkelijk|originally|normally|normaal|avant|auparavant|anciennement|statt|früher|instead of|uvp|old price|oude prijs|ancien prix|prix barré|regular price|reguliere prijs|prix habituel|bisher)\\s*:?\\s*$)', 'i');
  const RE_SHIP_THRESHOLD_AFTER = R('^\\s*(?:\\S+\\s+){0,3}?(?:versandkostenfrei|gratis verzending|gratis levering|free shipping|free delivery|livraison (?:offerte|gratuite)|frais de port offerts)', 'i');
  const RE_THRESHOLD_BEFORE = R('(?:\\b(?:ab|vanaf|from|over|above|dès|à partir de|boven|bei|ab einem bestellwert von)\\s*(?:een bestelwaarde van\\s*)?$)', 'i');
  // Buttons that pick one thing to buy or choose: several of them with different prices mean "it depends on what you pick".
  const RE_OFFER_BTN = R('\\b(?:add(?: to (?:cart|basket|bag))?|select|choose|pick|kies|kiezen|selecteer|selecteren|toevoegen|in (?:de |mijn )?winkelwagen|in (?:de )?mand|ajouter|ajoutez|sélectionner|sélectionnez|choisir|choisissez|auswählen|wählen|hinzufügen|in den warenkorb|zum warenkorb|panier)\\b|\\bbuy\\b|\\border\\b', 'i');
  const RE_TOTAL = R('(?:total|totaal|te betalen|à payer|amount due|montant|gesamt(?:betrag|preis|summe|kosten)?|summe|zu zahlen|zahlbetrag|endbetrag|endpreis)[^€$£\\d]{0,24}' + PRICE);

  /** A numeral as written in any European format -> a number. Grouping by space, dot, comma or apostrophe; the decimal
      separator is the last one when two kinds are present, a single separator followed by exactly three digits is a
      thousands group ("1.800", "12,345") unless the number starts with 0 ("0,500" is a half). "19,-" / "19.–" are whole. */
  function parseAmount(s) {
    s = String(s).replace(/[\s   '’]/g, '').replace(/(?:,-|[.,][-–])$/, '');
    if (RE_RAISED_CENTS.test(s)) return Math.round(parseAmount(s.slice(0, -2)) * 100 + supValue(s.slice(-2))) / 100;
    const hasDot = s.indexOf('.') >= 0, hasComma = s.indexOf(',') >= 0;
    if (hasDot && hasComma) {
      const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
      const grp = dec === '.' ? ',' : '.';
      return Number(s.split(grp).join('').replace(dec, '.'));
    }
    if (hasDot || hasComma) {
      const sep = hasDot ? '.' : ',';
      const parts = s.split(sep);
      if (parts.length > 2) return Number(parts.join(''));
      if (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3 && parts[0] !== '0') return Number(parts.join(''));
      return Number(parts[0] + '.' + parts[1]);
    }
    return Number(s);
  }
  // Currency tokens -> ISO code. A bare dollar sign is not one currency (US, Canada, Australia ...): it reads as USD, flagged ambiguous.
  const CUR_CODES = { '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', 'us$': 'USD', usd: 'USD', 'ca$': 'CAD', 'cdn$': 'CAD', 'c$': 'CAD', cad: 'CAD', 'au$': 'AUD', 'a$': 'AUD', aud: 'AUD',
    '£': 'GBP', gbp: 'GBP', chf: 'CHF', sfr: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', pln: 'PLN', 'zł': 'PLN', czk: 'CZK', 'kč': 'CZK', huf: 'HUF', ron: 'RON', lei: 'RON',
    bgn: 'BGN', 'лв': 'BGN', isk: 'ISK', franken: 'CHF', franc: 'CHF', francs: 'CHF', pfund: 'GBP', 'złoty': 'PLN', zloty: 'PLN', 'złotych': 'PLN', zlotych: 'PLN', forint: 'HUF', forints: 'HUF',
    kronen: 'SEK', kroner: 'NOK', kronor: 'SEK' };
  // "kr" beside a number (and "199:-") is a krone whose country only the page's language can say. XKR is "a krone, which one is not said"; it is shown as "kr".
  const KRONE_BY_LANG = { sv: 'SEK', da: 'DKK', nb: 'NOK', nn: 'NOK', no: 'NOK', is: 'ISK' };
  function kroneFor(lang) { return KRONE_BY_LANG[String(lang || '').slice(0, 2).toLowerCase()] || 'XKR'; }
  let KRONE = 'XKR';   // the krone of the page being analysed; set only while inKrone runs
  function inKrone(code, fn) {
    const before = KRONE;
    KRONE = /^(?:SEK|DKK|NOK|ISK)$/.test(code) ? code : before;
    try { return fn(); } finally { KRONE = before; }
  }
  function currencyOfToken(tok) {
    const t = String(tok).toLowerCase().replace(/[\s.]/g, '');
    if (t === 'kr' || t === ':') return { currency: KRONE, ambiguous: KRONE === 'XKR' };
    if (t === '$') return { currency: 'USD', ambiguous: true };
    if (t === 'kronen' || t === 'kroner' || t === 'kronor') return { currency: CUR_CODES[t], ambiguous: true };
    return CUR_CODES[t] ? { currency: CUR_CODES[t], ambiguous: false } : null;
  }
  const RE_NUM_IN = new RegExp(NUM);
  /** One price from a regex match of RE_PRICE inside s: { amount, currency, quote, index, ambiguous?, negative? } or null.
      A minus right in front of the amount or after the symbol ("-€5", "€-5", "−5,00 €") makes it negative: a credit, not a charge. */
  const RE_COMPACT_PRICE = /^(\d{1,3}(?:[.,'’\u00a0\u202f\u2009 ]\d{3})+|\d+)[\u0020\u00a0\u202f\u2009]?([€£$])[\u0020\u00a0\u202f\u2009]?(\d{2}|[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2})$/;
  function priceFromMatch(m, s) {
    const cmp = RE_COMPACT_PRICE.exec(m[0]);   // "19€99" is 19.99: major and minor units around the symbol
    const nm = cmp ? { 0: cmp[1], index: 0 } : RE_NUM_IN.exec(m[0]);
    if (!nm) return null;
    let amount = cmp ? Math.round(parseAmount(cmp[1]) * 100 + centsOf(cmp[3])) / 100 : parseAmount(nm[0]);
    if (!isFinite(amount)) return null;
    const tok = cmp ? cmp[2] : (m[0].slice(0, nm.index) + m[0].slice(nm.index + nm[0].length)).replace(/[\s\-−]/g, '');
    const cur = currencyOfToken(tok);
    if (!cur) return null;
    let negative = /[\-−]\s?$/.test(m[0].slice(0, nm.index));
    if (!negative && m.index > 0 && /[\-−]/.test(s[m.index - 1]) && (m.index < 2 || !/[\wÀ-ɏ]/.test(s[m.index - 2]))) negative = true;
    if (negative && amount > 0) amount = -amount;
    const out = { amount: amount, currency: cur.currency, quote: m[0], index: m.index };
    if (cur.ambiguous) out.ambiguous = true;
    if (negative) out.negative = true;
    return out;
  }
  // One quote is parsed by several detectors in a row, so the answers for short texts are kept (a copy is handed out: callers move its index).
  const PRICE_MEMO = new Map(), PRICES_MEMO = new Map();
  function parsePrice(s) {
    s = String(s || '');
    const key = s.length <= 80 ? KRONE + s : '';
    if (key && PRICE_MEMO.has(key)) { const kept = PRICE_MEMO.get(key); return kept && Object.assign({}, kept); }
    const m = RE_PRICE_1.exec(s);
    const out = m ? priceFromMatch(m, s) : null;
    if (key) { if (PRICE_MEMO.size >= 600) PRICE_MEMO.clear(); PRICE_MEMO.set(key, out && Object.assign({}, out)); }
    return out;
  }
  // "€6.99 €4.99" with nothing but space or an arrow between is one offer whose price came down: the later, lower one is what you pay.
  /** The price a label asks: its first price, or the lower one written right behind it. */
  function offerPrice(s) {
    s = String(s || '');
    let p = parsePrice(s);
    for (let k = 0; p && k < 4; k++) {
      const from = p.index + p.quote.length, rest = s.slice(from, from + 120);
      if (!/^[\s>→»]{0,4}\S*\d/.test(rest)) break;   // no second price right behind the first
      const next = parsePrice(rest);
      if (!next || !RE_ONE_OFFER.test(rest.slice(0, next.index)) || next.currency !== p.currency || !(next.amount > 0) || !(next.amount < p.amount)) break;
      const tail = rest.slice(next.index + next.quote.length);
      if (RE_NOT_PRICE_AFTER.test(tail) || RE_PER_AFTER.test(tail)) break;
      next.index += p.index + p.quote.length;
      p = next;
    }
    return p;
  }

  // ---- what the two page readers share: raised digits, and the edges between boxes --------------------------------------------
  const BOX_MARK = '\u2002';   // between two boxes whose digits must not be read as one number (the money grammar never crosses it)
  const RE_RAISED_CENTS = /[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2}$/;
  const SUP_DIGITS = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079';
  function supValue(two) { return SUP_DIGITS.indexOf(two[0]) * 10 + SUP_DIGITS.indexOf(two[1]); }
  function centsOf(two) { return /^\d/.test(two) ? Number(two) : supValue(two); }
  const RE_RAISED_RUN = /^[(\[]?\d{1,2}(?:\s?,\s?\d{1,2})*[)\]]?$/;
  const RE_ENDS_WHOLE = /(?:^|[^\d.,\u2019'])(?:\d{1,3}(?:[.,\u2019' \u00a0\u202f]\d{3})+|\d+)\s?(?:€|£|\$)?$/;
  const RE_ENDS_AMOUNT = /(?:\d|,-|\.–|\d\s?(?:€|£|\$|EUR|CHF|kr))$/i;
  /** What a reader writes for a raised or much smaller run that follows `before` (the text so far). Two raised digits glued to a whole amount are
      cents; one digit, two after an amount that has cents, a linked, bracketed or spaced number is a footnote mark, kept as a superscript.
      -> { text, glue } (glue: drop the white space before it) or null when the run is left as the page has it. */
  function raisedText(before, run, isNote, spaced) {
    const tail = String(before || '').replace(/\s+$/, '');
    const r = String(run || '').trim();
    spaced = spaced || tail.length !== String(before || '').length;
    if (/^[€£]\s?\d{2}$/.test(r)) return RE_ENDS_WHOLE.test(tail) && !/[€£$]$/.test(tail) && !spaced ? { text: r.replace(/\s/g, ''), glue: true } : null;
    if (!RE_RAISED_RUN.test(r)) return null;
    const afterSup = /[\u2070\u00b9\u00b2\u00b3\u2074-\u2079\u207e]$/.test(tail);
    if (!afterSup && !RE_ENDS_AMOUNT.test(tail)) return null;
    const sup = r.replace(/\d/g, function (d) { return SUP_DIGITS[Number(d)]; }).replace(/[(\[]/g, '\u207d').replace(/[)\]]/g, '\u207e').replace(/\s/g, '');
    const whole = !afterSup && RE_ENDS_WHOLE.test(tail) && !/[.,]\d{1,2}\s?(?:€|£|\$)?$/.test(tail);
    const two = /^\d{2}$/.test(r);
    if (two && whole && !isNote && !spaced) return { text: sup, glue: true };
    // a footnote: kept apart where gluing would turn it into cents or into the run before it
    return { text: (spaced || afterSup || (two && whole) ? ' ' : '') + sup, glue: false };
  }
  const RE_PRICE_WITH_CENTS = /^\d{1,3}(?:[.,\u00a0\u202f ]\d{3})*[.,]\d{2}(?!\d)/;
  /** The separator between two inline pieces: nothing, unless the join cannot be inside a word or a number. */
  function inlineGap(a, b) {
    if (/\p{Ll}/u.test(a) && /\p{Lu}/u.test(b[0])) return ' ';       // "an" + "Dès"
    if ((/\p{L}/u.test(a) && /\d/.test(b[0])) || (/\d/.test(a) && /\p{L}/u.test(b[0]))) return ' ';   // "Adulte" + "24"
    if ((/[\p{L})\]%]/u.test(a) && /[€$£+]/.test(b[0])) || (/[€$£]/.test(a) && /\p{L}/u.test(b[0]))) return ' ';   // "shards" + "€4.99", "9,99 €" + "per"
    if ((a === '.' && /\p{Lu}/u.test(b[0])) || (/[,;:!?]/.test(a) && /\p{L}/u.test(b[0]))) return ' ';   // "price." + "Cancel"; not "9" + ",99", "1." + "5" or "shop." + "example"
    return '';
  }
  /** What goes between `before` (the text so far) and `next`, a piece from another element or box.
      edge: { block: a box boundary lies between, spaced: only white space stands between them, hard: that space is a no-break one }.
      -> ' ', '' or BOX_MARK (which replaces the white space before it). A number at the end of one box and three digits (or a symbol and an amount)
      at the start of the next are a count and a price, not a thousands number; "2 <span>298</span>" in running text stays one number. */
  function boxGap(before, next, edge) {
    if (!before || !next) return '';
    const a = before.trimEnd(), b = next.trimStart();
    if (!a || !b) return '';
    const touching = a.length === before.length && b.length === next.length && !edge.block;
    if (/\d$/.test(a) && (/^\d{3}(?!\d)/.test(b) || /^[€£$]\s?\d/.test(b))) {
      if (edge.block || (edge.spaced && !edge.hard)) return BOX_MARK;
      if (touching && (/^[€£$]/.test(b) || (RE_PRICE_WITH_CENTS.test(b) && /(?:^|[^\d.,])\d{1,3}$/.test(a)))) return BOX_MARK;
      return '';
    }
    if (!touching) return '';
    // a whole number next to a complete price is a quantity or a name's last figure, never more digits of that price ("1" + "9.99 €")
    if (/\d$/.test(a) && RE_PRICE_WITH_CENTS.test(b) && /(?:^|[^\d.,])\d{1,3}$/.test(a)) return ' ';
    return inlineGap(a[a.length - 1], b);
  }

  /** The readers mark crossed-out words with U+0003 ... U+0004 while they put a text together. -> { text without the marks, struck: [[from, to]] }. */
  function liftStruck(t) {
    if (t.indexOf('\u0003') < 0) return { text: t, struck: [] };
    const parts = t.split(/([\u0003\u0004])/), struck = [];
    let out = '', from = -1;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === '\u0003') from = out.length;
      else if (parts[i] === '\u0004') { if (from >= 0) struck.push([from, out.length]); from = -1; }
      else out += parts[i];
    }
    return { text: out, struck: struck };
  }

  /** Every price in a text, in order (same shape as parsePrice). page.krone: the krone of the page the text is from. */
  function findPrices(s, page) {
    if (page && page.krone) return inKrone(page.krone, function () { return findPrices(s); });
    s = String(s || '');
    if (!/\d/.test(s)) return [];
    const key = s.length <= 400 ? KRONE + s : '';
    const fresh = function (list) { return list.map(function (p) { return Object.assign({}, p); }); };
    if (key && PRICES_MEMO.has(key)) return fresh(PRICES_MEMO.get(key));
    const re = new RegExp(RE_PRICE.source, 'gi'), out = [];
    let m, k = 0;
    while ((m = re.exec(s)) && k++ < 500) { const p = priceFromMatch(m, s); if (p) out.push(p); }
    const all = withAltReadings(s, out);
    if (key) { if (PRICES_MEMO.size >= 200) PRICES_MEMO.clear(); PRICES_MEMO.set(key, fresh(all)); }
    return all;
  }
  // "90 €2 GB", "Pay 90€2": a number, then a currency symbol stuck to a second number. The first may be the price ("90 €") with "2 GB" after it, or a
  // quantity in front of the price "€2". Nothing in the words settles it (a counted noun after the second number would: "2 €30 tickets"), so both are
  // kept: the second as read by the grammar and the first as a price of the same currency, each flagged `alt`. A caller that must be sure asks.
  const RE_SYM_FIRST = /^(?:€|US\$|CA\$|CDN\$|AU\$|C\$|A\$|\$|£)/;
  const RE_NUM_BEFORE = /(?<![\p{L}\d.,'’])(\d{1,3}(?:[.,'’    ]\d{3})+|\d+)[   ]?$/u;
  const RE_QTY_NOUN_NEXT = new RegExp('^\\s?' + QTY_NOUN_AFTER, 'i');
  const RE_ALT_CUE = /^(?:now|nu|maintenant|jetzt|nun|total|totaal|only|just|nur|enkel|alleen|seulement|for|voor|pour|f[üu]r|and|en|et|und|plus|then|dan|puis|dann|only|today|vandaag|aujourd'hui|heute|à|a|at|each|x)$/i;
  function withAltReadings(s, list) {
    let out = null;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.negative || !RE_SYM_FIRST.test(p.quote) || RE_COMPACT_PRICE.test(p.quote)) continue;
      const nb = RE_NUM_BEFORE.exec(s.slice(Math.max(0, p.index - 16), p.index));
      if (!nb) continue;
      const at = p.index - (nb[0].length - nb[1].length > 0 ? nb[0].length : nb[1].length), numAt = p.index - nb[0].length;
      if (list.some(function (q) { return q !== p && numAt >= q.index && numAt < q.index + q.quote.length; })) continue;   // that number already belongs to a price
      const rest = s.slice(p.index + p.quote.length, p.index + p.quote.length + 24), amount = parseAmount(nb[1]);
      if (!isFinite(amount) || !(amount > 0)) continue;
      // positive evidence that the first number is a quantity: a counted noun after the price ("2 €30 tickets"), or a small whole number with the price ending the text ("Buy 2 €99")
      if (RE_QTY_NOUN_NEXT.test(rest) || (amount <= 20 && amount === Math.floor(amount) && /^\s*(?:$|[.,;:!?)\]])/.test(rest))) continue;
      // a number that follows a name is a model or size ("iPhone 15 €40 now", "Galaxy S 24 €40"), not a second price: only a verb or a small joining word in front of it leaves it open
      const wd = /([\p{L}][\p{L}\d'’-]*)[\s\u00a0]*$/u.exec(s.slice(Math.max(0, numAt - 24), numAt));
      if (wd && !RE_ALT_CUE.test(wd[1]) && purchaseIntent(wd[1]).kind === 'none') continue;
      void at;
      if (!out) out = list.slice();
      p.alt = true;
      out.splice(out.indexOf(p), 0, { amount: amount, currency: p.currency, quote: nb[1], index: numAt, alt: true });
    }
    return out || list;
  }
  /** The prices in a text that can be what someone pays: not a credit, a bonus, a saving, an earlier ("was") price, a worth, a referral
      reward or a free-shipping threshold. Same shape as findPrices. */
  function payablePrices(s) {
    s = String(s || '');
    return findPrices(s).filter(function (p) {
      if (!(p.amount > 0)) return false;
      const end = p.index + p.quote.length, before = s.slice(Math.max(0, p.index - 40), p.index), after = s.slice(end, end + 40);
      return !(RE_NOT_PRICE_BEFORE.test(before.slice(-30)) || RE_NOT_PRICE_BEFORE_2.test(before) || RE_NOT_PRICE_AFTER.test(after) ||
        RE_OLD_PRICE_BEFORE.test(before) || RE_SHIP_THRESHOLD_AFTER.test(after));
    });
  }
  /** The same money: same currency and the same amount to the cent. */
  function sameMoney(a, b) {
    return !!a && !!b && typeof a.amount === 'number' && typeof b.amount === 'number' && (a.currency || 'EUR') === (b.currency || 'EUR') && Math.abs(a.amount - b.amount) < 0.005;
  }
  const round2 = function (n) { return Math.round(n * 100) / 100; };

  // ------------------------------------------------------------------------------------------------------------
  // P1  Urgency, countdowns, scarcity, social pressure
  // ------------------------------------------------------------------------------------------------------------
  // A timer, including the compact clock of game shops ("2d 23h", "3j 4h")
  const TIMER = '(?:\\d{1,2}:\\d{2}(?::\\d{2})?|\\d{1,2}\\s?(?:h|u|uur|std|stunden?|hrs?|hours?|heures?)\\.?[\\s:]{0,3}\\d{1,2}\\s?(?:m|min|minuten|minutes)(?:[\\s:]{0,3}\\d{1,2}\\s?(?:s|sec|sek|sekunden|seconden|secondes|seconds))?|\\d{1,2}\\s?(?:m|min)\\s?\\d{1,2}\\s?(?:s|sec|sek)|\\d+ (?:dagen|days|jours|tage|tagen) \\d{1,2} (?:uur|u|h|hours|heures|std|stunden)(?: \\d{1,2} min)?|\\d{1,2}\\s?[djt]\\s?\\d{1,2}\\s?(?:h|u|std)\\b)';
  const RE_TIMER_1 = R(TIMER, 'i');
  const RE_COUNTDOWN = R(
    '(?:(?:ends?|ending|expires?|closes?|gone|eindigt|verloopt|loopt af|stopt|voorbij|se termine|expire|prend fin|finit|endet|läuft ab|läuft bald ab|endet schon) (?:in|over|binnen|dans|at|om|à|en|bereits in|schon in|nach)' +
    '|(?:time )?(?:left|remaining)|resterende tijd|resterend|tijd over|il (?:vous |te )?reste|plus que|temps restant|restzeit|verbleibende (?:zeit|dauer)' +
    '|offers?|deals?|sale|aanbiedingen|aanbieding|acties|actie|korting|offres?|promos?|promotions?|ventes? flash|angebote?|aktionen?|rabatte?|blitzangebot|blitzdeal|schnäppchen|gutschein|soldes|black friday|cyber monday)[!:\\s]{0,3}(?:[a-zéèàäöüß]+[:,]?\\s){0,4}?' + TIMER +
    // bare "nog/noch" counts only right in front of the clock: "noch bis 18:00 geöffnet" is opening hours, not a countdown
    '|(?:nog(?: maar| slechts)?|noch|nur noch)[:\\s]{0,3}' + TIMER +
    '|' + TIMER + ' (?:left|remaining|to go|over|resterend|te gaan|restant(?:es)?|verbleibend|übrig|bleiben(?: dir)?|noch|bis (?:zum )?(?:ende|schluss))');
  // A timer that holds a seat or a basket is a real deadline, not a sales trick.
  const RE_HOLD = R('reserv|\\bheld\\b|\\bhold\\b|holding|gereserveerd|vastgehouden|réserv|session|sessie|complete your (?:booking|order)|rond je (?:boeking|bestelling) af|sitzung|warenkorb (?:ist )?(?:noch )?(?:für dich |für sie )?(?:gesichert|gehalten|gespeichert)|buchung (?:jetzt )?abschließen|bestellung (?:jetzt )?abschließen|zahlung (?:jetzt )?abschließen', 'i');

  const RE_URGENT_STRONG = R(
    'only today|today only|ends (?:today|tonight|at midnight)|last chance|final (?:hours|chance|call)|last day|now or never|before (?:it\'s|it is|they\'re|they are) gone|once (?:it\'s|it is|they\'re|they are) gone|(?:won\'t|will not|never) (?:return|come back|be back)|offer expires (?:today|tonight|soon)|price goes up' +
    '|(?:alleen|enkel|uitsluitend|slechts|nog maar) vandaag|vandaag nog (?:geldig|te koop|verkrijgbaar|aan deze prijs|met (?:\\d+ ?% )?korting|in promo)|(?:geldig )?tot vandaag(?: middernacht)?|laatste kans|laatste (?:dag|uren)|nu of nooit|loopt bijna af|prijs stijgt' +
    '|aujourd\'hui seulement|(?:seulement|uniquement) aujourd\'hui|dernière chance|dernières heures|dernier jour|jusqu\'à (?:ce soir|minuit)|bientôt terminé|maintenant ou jamais' +
    '|nur (?:noch )?heute|letzte chance|(?:nur|noch) (?:noch )?bis (?:heute|morgen )?(?:abend|mitternacht)|nur heute gültig|heute (?:noch )?(?:gültig|erhältlich|zu diesem preis)|(?:(?:angebot|aktion|rabatt|preis|deal|sale|%)[^.!?]{0,30})(?:endet|läuft) (?:schon )?(?:heute|morgen|bald)(?: (?:abend|nacht|um mitternacht))?|(?:endet|läuft) (?:schon )?(?:heute|morgen|bald)(?: (?:abend|nacht|um mitternacht))?(?=[^.!?]{0,30}(?:angebot|aktion|rabatt|preis|deal|sale|%))|endet in kürze|letzte (?:stunden|gelegenheit|tage?|minuten)|jetzt oder nie|bevor es zu spät ist|bevor (?:es|sie|er) (?:weg|vergriffen|ausverkauft) (?:ist|sind)|(?:preis|preise) (?:steigt|steigen) (?:bald|morgen|heute)|(?:nie wieder|nicht noch einmal) zu diesem preis|letzter tag|wenn weg,? dann weg|nur noch kurze zeit|angebot (?:endet|läuft ab) (?:heute|bald)');
  const RE_URGENT_WEAK = R(
    '\\bhurry\\b|act (?:now|fast)|don\'t miss (?:out|this|their|your chance|the chance|it\\b)|what are you waiting for|limited[- ]time|ends soon|flash (?:sale|deal)|while (?:stocks?|supplies) lasts?|(?:grab|get|buy) (?:it|them|yours|one) while (?:you can|it lasts|they last)|but not for long' +
    '|wees er snel bij|haast je|op = op|zolang het (?:nog )?kan|mis (?:het|dit|deze kans|deze deal) niet|mis (?:je|jouw|uw) kans(?: niet)?|waar wacht je (?:nog )?op|(?:slechts )?(?:voor )?een beperkte (?:tijd|periode)|tijdelijke? (?:aanbieding|actie|deal|korting)|flash ?(?:sale|deal)|zolang de voorraad strekt' +
    '|dépêchez-vous|dépêche-toi|tant qu\'il (?:en )?reste|ne (?:ratez|manquez|rate|manque) pas|qu\'attendez-vous|qu\'attends-tu|sans plus attendre|il est encore temps|offre (?:limitée|flash|à durée limitée)|durée limitée|vente flash|jusqu\'à épuisement' +
    '|worauf (?:wartest du|warten sie)|beeil dich|zeitlich begrenzt|nur für kurze zeit|beeilen sie sich|schnell sein|nur kurze zeit|begrenzte(?:r)? zeit|zeitlich begrenztes angebot|befristetes angebot|nur für begrenzte zeit|solange (?:der )?vorrat reicht|solange vorrat|blitz(?:angebot|deal|sale)|flash[- ]?(?:sale|deal)|endet bald|läuft bald ab|aktion endet|verpass(?:e|t)? (?:diese|dieses|diesen|die|den|das) (?:chance|gelegenheit|angebot|deal|aktion|rabatt|schnäppchen)|(?:lass|lassen sie) (?:dir|sich) (?:das|dieses|diese|diesen) (?:angebot|deal|chance|schnäppchen|rabatt)? ?nicht entgehen|nur solange der vorrat|nicht verpassen|schlag(?:e)? jetzt zu|jetzt zuschlagen');

  const NOT_TIME = '(?!\\s?(?:min|sec|sek|std|stunde|hours?|days?|tage?|uur|dag|jours?|heures?|h\\b|u\\b))';
  const RE_SCARCITY = R(
    '(?:only|just) (\\d{1,2})' + NOT_TIME + ' (?:[a-z]+ ){0,2}?(?:left|remaining|available)|(\\d{1,2})' + NOT_TIME + ' (?:[a-z]+ )?left (?:in stock|at this price)' +
    '|almost (?:sold out|gone|full)|selling (?:out )?fast|(?:in )?high demand|low stock|last (?:one|few|\\d)(?: (?:left|available|seats?|rooms?|items?|tickets?))' +
    '|nog (?:maar |slechts )?(\\d{1,2}) (?:[a-z]+ ){0,2}?(?:over|beschikbaar|op voorraad|vrij|plaatsen|plekken|stoelen|kamers|stuks|tickets|exemplaren)' +
    '|(?:slechts|maar) (\\d{1,2}) (?:[a-z]+ ){0,2}?(?:over|beschikbaar|op voorraad|plaatsen|plekken|stoelen|kamers)|(\\d{1,2}) (?:stoelen|plaatsen|plekken|kamers|stuks|tickets) over' +
    // Dutch "er ... N ... over" in any sentence ("we hebben er 1 over", "er zijn nog 2 vrij"), a count left at a price, or "we have N left"
    '|\\ber (?:zijn |is )?(?:nog )?(?:maar |slechts |nog maar )?(\\d{1,2}) (?:[a-z]+ ){0,2}?(?:over(?=$|[.,!;:)]|\\s(?:voor|aan|tegen|op|bij)\\b)|beschikbaar|op voorraad|vrij\\b)|(\\d{1,2}) (?:[a-z]+ )?over (?:voor|aan|tegen) (?:deze|die|dit) prijs|we have (?:only |just )?(\\d{1,2}) (?:[a-z]+ )?left' +
    '|bijna (?:vol|uitverkocht|volgeboekt)|laatste (?:\\d{1,2} )?(?:plaatsen|plekken|stoelen|kamers|stuks|exemplaren|tickets)|veel gevraagd' +
    '|(?:plus que|il ne reste (?:plus )?que|seulement|encore) (\\d{1,2}) (?:[a-zéèà]+ ){0,2}?(?:places?|chambres?|articles?|exemplaires?|billets?|pièces?|sièges?|restante?s?|disponibles?|en stock|à ce prix)' +
    '|presque (?:épuisé|complet)|derni[eè]res? (?:places?|chambres?|pièces?|articles?)|très demandé|forte demande|stock limité' +
    '|nur (?:noch )?(\\d{1,2})' + NOT_TIME + ' (?:[a-zäöüß]+ ){0,2}?(?:verfügbar|übrig|vorrätig|auf lager|lagernd|plätze?|stück|zimmer|karten|tickets|exemplare?|artikel|größen|sitzplätze|restplätze|frei|zu diesem preis)' +
    '|(?:^|[.!?:]\\s?)noch (\\d{1,2})' + NOT_TIME + ' (?:[a-zäöüß]+ ){0,2}?(?:verfügbar|übrig|vorrätig|auf lager|lagernd|frei|zu diesem preis)' +
    '|(\\d{1,2})' + NOT_TIME + ' (?:[a-zäöüß]+ )?(?:übrig|verfügbar|auf lager) (?:zu|für|bei) diesem preis|wir haben (?:nur|noch) (?:noch )?(\\d{1,2})' + NOT_TIME + ' (?:[a-zäöüß]+ )?(?:übrig|auf lager|verfügbar)' +
    '|fast (?:ausverkauft|vergriffen|weg)|(?:bald|beinahe|gleich) (?:ausverkauft|vergriffen|weg)|nur noch (?:wenige|ein paar|einzelne) (?:[a-zäöüß]+ )?(?:verfügbar|übrig|auf lager|plätze|stück|zimmer)|(?:geringer|niedriger|begrenzter) (?:bestand|vorrat)|(?:hohe|große) nachfrage|stark nachgefragt|sehr gefragt|letzte(?:r|n)? (?:plätze|zimmer|stücke?|stück|exemplare|tickets|karten)');
  const RE_SOCIAL = R(
    '\\d[\\d.,]* (?:people|others|users|shoppers|travell?ers|customers|players) (?:are |have )?(?:also )?(?:viewing|looking|watching|booking|buying|this in (?:their|the) (?:cart|basket))' +
    '|\\d[\\d.,]* (?:mensen|personen|anderen|klanten|reizigers|spelers) (?:bekijken|kijken|boeken|kopen|hebben dit)' +
    '|\\d[\\d.,]* (?:personnes|clients|voyageurs|joueurs|autres) (?:regardent|consultent|réservent|achètent|ont cet?)' +
    '|\\d[\\d.,]* (?:people|players|customers|shoppers|users|mensen|spelers|klanten|personnes|joueurs|clients) (?:have |hebben |ont )?(?:just )?(?:bought|purchased|ordered|booked|kochten|boekten|bestelden|gekocht|besteld|geboekt|acheté|commandé|réservé)[^.!?]{0,30}(?:in the (?:last|past)(?: (?:\\d+ )?(?:hour|minute|day|week)s?)?|(?:in )?(?:het|de) (?:laatste|afgelopen)(?: (?:\\d+ )?(?:uur|minuten|minuut|dagen|dag|weken|week))?|today|vandaag|aujourd\'hui|(?:dans|au cours de) (?:la|les) derni\\w*(?: (?:\\d+ )?(?:heures?|minutes?|jours?|semaines?))?)' +
    '|booked \\d+ times? (?:in the last|today)|\\d+ (?:keer|x) geboekt (?:in de laatste|vandaag)|réservé \\d+ fois' +
    '|in \\d+ (?:carts|baskets|winkelwagens|winkelmandjes|paniers)' +
    '|\\d+ (?:sold|bought|verkocht|gekocht|vendus?|achetés?) (?:in|dans|au cours de) (?:the |het |de |la |les |l\')?(?:last|past|laatste|afgelopen|dernière|dernières) (?:hour|uur|heure|\\d+ (?:min\\w*|hours?|uur|heures?))' +
    // German: "14 Personen sehen sich das gerade an", "57 Personen haben das in den letzten 24 Stunden gekauft", "heute schon 48 Mal gebucht"
    '|\\d[\\d.,]* (?:(?:andere|weitere) )?(?:personen|leute|menschen|nutzer|kunden|käufer|spieler|reisende|besucher|gäste|interessenten|kundinnen und kunden) (?:sehen|schauen|betrachten|gucken|sind gerade|ansehen|interessieren|befinden)[^.!?]{0,40}(?:gerade|jetzt|aktuell|diese[nrms]?|dies|das|heute|woche|stunden?|minuten|tag)' +
    '|\\d[\\d.,]* (?:(?:andere|weitere) )?(?:personen|leute|menschen|nutzer|kunden|käufer|spieler|reisende|besucher|gäste|kundinnen und kunden) (?:haben|hat) [^.!?]{0,40}(?:gekauft|bestellt|gebucht|reserviert|erworben)' +
    '|(?:heute |bereits |schon )*\\d+ ?(?:mal|x|-mal|-fach) (?:gebucht|gekauft|bestellt)(?: (?:heute|in den letzten|in der letzten))?|in \\d+ warenkörben|\\d+ (?:verkauft|gekauft|bestellt|gebucht) (?:in den|innerhalb|in der|heute)[^.!?]{0,20}(?:letzten|stunden?|tag|woche)');

  // The same three claims in the looser wording of real shops. Weaker proof than the lists above, so always a hint (severity 1), never a reason to pause.
  // A page without any of these words skips the lists.
  const START = '(?:^|[\\n.!?:]\\s?)';
  const RE_SCARCITY_SOFT = R(
    '(?:only|just):? (?:a )?(?:very )?(?:few|handful)(?: more)?(?: of (?:this|these|them))? (?:[a-z]+ ){0,2}?(?:left|remaining|available|in stock)' +
    '|(?:fewer|less) than (\\d{1,2})' + NOT_TIME + ' (?:[a-z]+ )?(?:left|remaining|available|in stock)|(?:only|just):? (\\d{1,2})' + NOT_TIME + ' (?:[a-z]+ ){0,2}?in stock' +
    '|(\\d{1,2}) (?:items?|units?|pieces?|pairs?|copies|seats?|tickets?|rooms?|spots?|products?) (?:left|remaining)|' + START + '(\\d{1,2}) left(?=\\s?(?:$|[\\n!.,]))|(?:only|just) one (?:[a-z]+ ){0,2}?(?:left|remaining|in stock)' +
    '|(?:low|limited) (?:in |on )?(?:stock|quantit(?:y|ies)|suppl(?:y|ies))|stock(?: is)?(?: running| very)? low|sell(?:s|ing)? out (?:very |so )?(?:fast|quick(?:ly)?|soon)|last (?:items?|pieces?|pairs?|units?|one|\\d{1,2}) in stock' +
    '|(?:nog |maar |slechts )+(?:een paar|enkele|weinig) (?:[a-z]+ ){0,2}?(?:over|beschikbaar|op voorraad|vrij)|minder dan (\\d{1,2})' + NOT_TIME + ' (?:[a-z]+ )?(?:over|beschikbaar|op voorraad)|(?:lage|beperkte|weinig) voorraad|beperkt (?:op voorraad|beschikbaar|leverbaar)|snel uitverkocht|nog (?:maar )?één (?:[a-z]+ )?(?:over|op voorraad|beschikbaar)' +
    '|(?:plus|reste) que quelques [a-zéèàê]+|(?:il )?(?:n\'en )?reste (?:plus )?quelques [a-zéèàê]+|moins de (\\d{1,2})' + NOT_TIME + ' (?:[a-zéèàê]+ )?(?:restante?s?|disponibles?|en stock)|stock (?:faible|bas|réduit)|quantités? limitées?|bientôt épuisée?s?|(?:part|partent|se vend|se vendent) (?:très )?vite|derniers? (?:exemplaires?|produits?)' +
    '|nur (?:noch )?(?:wenige|einige|ein paar) (?:[a-zäöüß]+ ){0,2}?(?:auf lager|verfügbar|übrig|vorrätig|frei)|weniger als (\\d{1,2})' + NOT_TIME + ' (?:[a-zäöüß]+ )?(?:auf lager|verfügbar|übrig|vorrätig)|(?:begrenzte|limitierte) (?:stückzahl|menge|anzahl)|schnell (?:ausverkauft|vergriffen)|wenige? auf lager|nur noch eine?[ns]? (?:[a-zäöüß]+ )?(?:auf lager|verfügbar|übrig|vorrätig)');

  gate('scarcity_soft', RE_SCARCITY_SOFT, R('\\bleft\\b|remaining|in stock|\\bfew |handful|(?:low|limited) (?:in |on )?(?:stock|quantit|suppl)|stock[ a-z]{0,12} low|sell(?:s|ing)? out|than \\d|(?:only|just) one ' +
    '|een paar|enkele|weinig|minder dan|(?:lage|beperkte) voorraad|beperkt (?:op|beschik|lever)|snel uitverkocht|nog (?:maar )?één|quelques|moins de|stock (?:faible|bas|réduit)|quantités? limit|bientôt épuis|vite|derniers? (?:ex|prod)' +
    '|(?:wenige|einige|ein paar) |wenige? auf lager|weniger als|(?:begrenzte|limitierte) |schnell (?:aus|ver)|nur noch eine?', 'i'));

  // Other shoppers as pressure: how many look, bought or have it in the basket, and the running feed of "someone in <place> just bought".
  const N_MANY = '\\d[\\d.,]*\\+?', SOON = '(?:today|this hour|per (?:day|hour)|this week|(?:in )?(?:the )?(?:last|past) (?:few |\\d{1,2} )?(?:minutes?|mins?|hours?|hrs?)|(?:in )?(?:the )?(?:last|past) (?:few |\\d )?(?:days?|week))';
  const AGO = '(?:(?:\\d{1,2}|an?|few) ?(?:sec(?:ond)?s?|min(?:ute)?s?|hours?|hrs?) ago|just now)', PLACE = '[^.!?\\n]{2,50}?';
  const WHO_EN = '(?:people|persons?|users?|customers?|shoppers?|visitors?|others?|buyers?|guests?)', GOT_EN = '(?:bought|purchased|ordered|booked)';
  const RE_CROWD = R(
    N_MANY + '(?: (?:other )?' + WHO_EN + ' (?:(?:have|has|are|is|also|just|already|currently|recently) )*(?:viewed|viewing|looked at|looking at|watching|eyeing|seeing|considering|added|bought|purchased|ordered)[^.!?\\n]{0,45}?(?:this|item|product|cart|basket|bag|right now|today|recently|' + SOON + ')' +
      '| (?:other )?' + WHO_EN + ' (?:have|has) (?:this|it)(?: item| product)? in (?:their|the) (?:shopping )?(?:cart|basket|bag)' +
      '| (?:items? |units? )?(?:viewed|sold|' + GOT_EN + '|added to (?:cart|basket|bag)) ' + SOON +
      '| (?:andere )?(?:mensen|personen|klanten|bezoekers|anderen|kopers|shoppers) (?:hebben|hadden) [^.!?\\n]{0,45}?(?:bekeken|gekocht|besteld|geboekt|toegevoegd|in (?:hun|de|het) (?:winkelwagen|winkelmand(?:je)?))' +
      '| ?(?:keer|x|maal) (?:bekeken|gekocht|verkocht|besteld) (?:vandaag|deze week|in (?:de|het) (?:laatste|afgelopen) (?:\\d{1,2} )?(?:uur|uren|minuten|dagen|dag|week))' +
      '| (?:autres )?(?:personnes|clients|visiteurs|acheteurs|internautes) (?:ont|viennent de|viennent d\')(?: déjà| aussi)? ?(?:vu|consulté|regardé|acheté|commandé|ajouté|acheter|commander)[^.!?\\n]{0,45}?(?:cet?(?:te)?|article|produit|panier|aujourd\'hui|récemment)' +
      '| (?:autres )?(?:personnes|clients) ont [^.!?\\n]{0,30}?dans leur panier' +
      '| (?:andere )?(?:personen|leute|kunden|nutzer|besucher|käufer) haben [^.!?\\n]{0,45}?(?:angesehen|angeschaut|im warenkorb|in den warenkorb)| ?(?:mal|-mal|x) (?:angesehen|verkauft) (?:heute|in den letzten))' +
    '|in ' + N_MANY + ' other (?:carts|baskets|bags)|(?:viewed|sold|ordered|booked|' + GOT_EN + '|added to (?:cart|basket|bag)) ' + N_MANY + ' ?(?:times?|x) ' + SOON +
    '|' + GOT_EN + ' by ' + N_MANY + ' ' + WHO_EN + '|last (?:purchased?|bought|ordered)(?: was)? (?:' + AGO + '|(?:at [\\d:apm. ]{3,8} )?today)' +
    '|(?:someone|somebody|one customer|a (?:customer|shopper|visitor)|shopper) (?:in|from|near) ' + PLACE + ' (?:has )?(?:just |recently )?(?:' + GOT_EN + '|viewed)|(?:someone|somebody|one customer|a (?:customer|shopper)) (?:has )?just ' + GOT_EN +
    '|(?:in|from|near) ' + PLACE + ' (?:(?:has )?(?:just|recently) (?:' + GOT_EN + '|made a purchase)|' + GOT_EN + ' [^.!?\\n]{0,90}?' + AGO + ')' +
    '|vandaag (?:al )?' + N_MANY + ' ?(?:keer|x|maal) (?:bekeken|gekocht|verkocht|besteld)' +
    '|(?:iemand|een (?:klant|bezoeker)) (?:uit|in|van) ' + PLACE + ' (?:(?:kocht|bestelde|boekte) (?:net|zojuist|zonet|dit|deze|een)|heeft [^.!?\\n]{0,60}?(?:gekocht|besteld|geboekt))|(?:laatst|voor het laatst) (?:gekocht|besteld|verkocht|geboekt) \\d{1,2} (?:seconden|minuten|minuut|uur) geleden' +
    '|(?:vue?s?|consultée?s?|achetée?s?|vendue?s?|commandée?s?|réservée?s?) ' + N_MANY + ' fois (?:aujourd\'hui|cette semaine|au cours des|ces dernières|dans les dernières)' +
    '|(?:quelqu\'un|une? (?:client|cliente|visiteur)) (?:à|de|en|au|du) ' + PLACE + ' (?:vient (?:d\'acheter|de commander|de réserver)|a (?:acheté|commandé|réservé))|derni(?:er|ère) (?:achat|commande|réservation) il y a \\d{1,2} (?:secondes?|minutes?|heures?)' +
    '|heute (?:schon |bereits )?' + N_MANY + ' ?(?:mal|-mal|x) (?:angesehen|verkauft)' +
    '|(?:jemand|eine? (?:kunde|kundin)) (?:aus|in) ' + PLACE + ' (?:hat|kaufte|bestellte|buchte) [^.!?\\n]{0,70}?(?:gekauft|bestellt|gebucht|vor \\d{1,2} (?:sekunden|minuten|stunden?))|(?:zuletzt (?:gekauft|bestellt|gebucht)|letzter kauf|letzte bestellung) vor \\d{1,2} (?:sekunden|minuten|stunden?)');
  gate('crowd', RE_CROWD, R('\\d\\+? ?(?:other |andere |autres )?(?:people|persons?|users?|customers?|shoppers?|visitors?|others?|buyers?|guests?|items?|units?|viewed|sold|added to|bought|purchased|ordered|booked|times?|x|mensen|personen|klanten|bezoekers|anderen|kopers|keer|maal|personnes|clients|visiteurs|acheteurs|internautes|fois|leute|kunden|nutzer|besucher|käufer|-?mal|carts|baskets|bags)(?![a-z])' +
    '|someone|somebody|one customer|a (?:customer|shopper|visitor)|shopper|(?:just|recently) (?:bought|purchased|ordered|booked|made a)|(?:bought|purchased|ordered|booked) [^.!?\\n]{0,90}?(?:ago|just now)|last (?:purchase|bought|ordered)' +
    '|iemand|een (?:klant|bezoeker)|laatst (?:gekocht|besteld|verkocht|geboekt)|quelqu|une? (?:client|visiteur)|derni(?:er|ère) (?:achat|commande|réservation)|jemand|eine? kund|zuletzt|letzte', 'i'));

  // A clock with its units written out and running seconds ("ends in 03 hrs 25 mins 22 sec", "2 Days 04:43:35"), and a discount that hangs on a clock.
  const LONG_CLOCK = '(?:(?:\\d{1,3} ?(?:days?|dagen|dag|jours?|tagen?)[ :,]{0,3})?\\d{1,2} ?(?:hours?|hrs?|h|uur|u|heures?|stunden?|std)\\.?[ :,]{0,3}\\d{1,2} ?(?:minutes?|mins?|m|minuten)\\.?[ :,]{0,3}\\d{1,2} ?(?:seconds?|secs?|s|seconden|secondes?|sekunden?|sek)(?![a-z])|\\d{1,3} ?(?:days?|dagen|jours?|tagen?) ?\\d{1,2}:\\d{2}(?::\\d{2})?)';
  const RE_LONG_COUNTDOWN = R(
    '(?:ends?|ending|expires?|expiring|closes?|time left|remaining|until the (?:offer|sale|deal) ends|eindigt|verloopt|stopt|nog|se termine|expire|prend fin|il reste|endet|läuft ab|noch)(?: (?:in|over|binnen|dans|nach))?[: ]{0,3}' + LONG_CLOCK +
    '|' + LONG_CLOCK + ' ?(?:left|remaining|to go|resterend|te gaan|restante?s?|verbleibend|übrig)|(?:sale|offer|deal) ends (?:once|when) (?:the )?(?:timer|counter|clock|countdown) (?:hits|reaches) zero');
  const RE_BUY_WITHIN = R('(?:order|buy|purchase|check ?out|activate|bestel(?:len)?|koop|commandez|achetez|bestelle?n?|kaufe?n?)[^.!?\\n]{0,24}? (?:within|in|binnen|dans|innerhalb)(?: the next| de volgende| les prochaines| von)? (?:' + TIMER + ')');
  gate('long_countdown', RE_LONG_COUNTDOWN, /\d ?(?:s|secs?|seconds?|sek\w*|seconden|secondes?)(?![a-z])|\d[ \u00a0\u202f]?(?:days?|dagen|jours?|tagen?)[ \u00a0\u202f]?\d{1,2}:\d{2}|(?:hits|reaches)[ \u00a0\u202f]zero/i);
  gate('buy_within', RE_BUY_WITHIN, /(?:within|in|binnen|dans|innerhalb)[^.!?\n]{0,20}?[ \u00a0\u202f]\d/i);
  const RE_PRICE_CUT = R('%|\\d ?off\\b|discount|\\bfree\\b|gratis|korting|remise|réduction|rabatt|gratuit|kostenlos', 'i'), RE_ARRIVES = R('deliver|dispatch|\\bships?\\b|shipping|arriv|tomorrow|next day|bezorg|geleverd|lever|morgen|verzend|livr|expédi|demain|liefer|versand|zustell', 'i');

  // A no that has to insult itself without naming money first: "No thanks, I hate cool stuff", "I don't like discounts", "Nee, ik hou niet van cadeaus".
  // Only on the button or link itself: in running text these are ordinary sentences.
  const GOOD_OFFER = '(?:[a-z0-9%]+ ){0,3}?(?:discounts?|deals?|offers?|coupons?|vouchers?|promotions?|gifts?|savings?|\\d{1,2} ?% off|lucky|fun|to (?:save|win|look (?:my best|good)|protect|be (?:safe|healthy|smart)))';
  const RE_SHAME_SOFT = R(
    '^\\W*(?:(?:no|nah|nope),? ?(?:thanks|thank you)?[,.!;:\\s-]*)?(?:i|we) (?:don\'t|do not) (?:want|like|need|feel) ' + GOOD_OFFER + '|^\\W*(?:no|nah|nope),? ?(?:thanks|thank you)?[,.!;:\\s-]*(?:i|we) (?:really )?(?:hate|despise|can\'t stand|love (?:chaos|wasting|paying|losing))(?![a-z])' +
    '|^\\W*(?:no|nah|nope),? ?(?:thanks|thank you)?[,.!;:\\s-]*(?:i\'d|i would|i|we)(?: rather| prefer(?: to)?|\'ll) (?:pay (?:more|extra|double|for shipping)|stay (?:broke|poor|unprotected|behind)|lose|struggle|not (?:win|save|know)|do it the hard way|skip this (?:great|amazing|awesome|incredible))' +
    '|^\\W*(?:nee|neen),? ?(?:bedankt|dank je|dank u|dankjewel)?[,.!;:\\s-]*ik (?:haat|heb een hekel aan|hou niet van|wil geen|win liever niet)(?: [a-zé]+){0,2}? ?(?:cadeau\\w*|korting\\w*|acties?|leuke \\w+|extra\'s|plezier|kans\\w*|winnen|besparen)' +
    '|^\\W*non,? ?(?:merci)?[,.!;:\\s-]*je (?:déteste|n\'aime pas|ne veux pas)(?: [a-zéèêàç\']+){0,3}? ?(?:cadeaux?|surprises?|offres?|réductions?|remises?|gagner|économiser|chance)' +
    '|^\\W*nein,? ?(?:danke)?[,.!;:\\s-]*ich (?:hasse|mag keine?|will keine?n?|gewinne ungern)(?: [a-zäöüß]+){0,2}? ?(?:geschenke?|rabatte?|überraschung\\w*|gutscheine?|spaß|vorteile?|gewinnen|sparen)', 'i');

  // ------------------------------------------------------------------------------------------------------------
  // P2  Pre-ticked extras, drip pricing, hidden fees
  // ------------------------------------------------------------------------------------------------------------
  const FEE = '(?:(?:service|booking|admin(?:istration)?|handling|processing|platform|transaction|payment|convenience|reservation|seat(?: selection| reservation)?|resort|cleaning)[ -]?(?:fees?|charges?|surcharges?)' +
    '|(?:service|reserverings|boekings|administratie|dossier|transactie|betaal|behandelings|verwerkings|platform|stoel)(?:kosten|toeslag|vergoeding)|servicetoeslag|stoelreservering|zitplaats(?:keuze|reservering)' +
    '|frais (?:de |d\')(?:service|dossier|réservation|gestion|traitement|paiement|siège)|choix du siège|réservation de siège' +
    '|(?:customs|import) (?:duties|fees|charges|costs)|douanerechten|invoer(?:kosten|rechten)|verpakkings(?:kosten|kost)|(?:verwerkings|afhandelings|behandelings)kost|droits de douane|frais d\'(?:importation|emballage)' +
    '|(?:service|bearbeitungs|buchungs|reservierungs|verwaltungs|zahlungs|transaktions|vermittlungs|plattform|abwicklungs|bereitstellungs|bestell|zahlart|kreditkarten|nachnahme|sitzplatz|gepäck|rücklastschrift|verpackungs|zoll|einfuhr|import|reinigungs|endreinigungs|kurtaxen?|resort)[- ]?(?:gebühren?|kosten|entgelt|pauschale|zuschlag|aufschlag|abgaben?)' +
    '|servicegebühr|bearbeitungsgebühr|servicepauschale|bearbeitungspauschale|nachnahmegebühr|sitzplatz(?:reservierung|wahl)|kleinmengenzuschlag|mindermengenzuschlag|einfuhrumsatzsteuer|verzollung(?:skosten)?)';
  const RE_FEE = R(FEE);
  const RE_FEE_1 = R(FEE, 'i');
  const RE_FEE_LATER = R(
    '(?:excl(?:\\.|uding|usief)?|not included|niet inbegrepen|niet inclusief|hors|non compris|zzgl\\.?|exkl\\.?|exklusive|nicht (?:im preis )?(?:enthalten|inbegriffen)) (?:[a-zéäöüß.]+ ){0,2}?' + FEE +
    '|\\+ ' + FEE +
    '|' + FEE + '[^.!?]{0,40}(?:calculated at checkout|added at checkout|at the next step|at checkout|may apply|(?:may|can|might) (?:be )?(?:applied|charged|added)|berekend bij (?:het )?afrekenen|in de volgende stap|bij (?:het )?afrekenen|kunnen van toepassing|calculés? (?:à|lors de) (?:la )?(?:caisse|commande|l\'étape suivante)|peuvent s\'appliquer|(?:werden |wird )?(?:erst )?(?:an der kasse|im nächsten schritt|beim bezahlen|beim checkout|bei der bestellung|beim bestellabschluss|später) (?:berechnet|hinzugefügt|fällig|angezeigt)|(?:werden |wird )?(?:an der kasse|im nächsten schritt|beim bezahlen|beim checkout) (?:separat )?(?:berechnet|hinzugefügt|fällig|angezeigt)|(?:fallen|kommen) (?:noch )?(?:zusätzlich )?an|kommen (?:noch )?(?:hinzu|obendrauf)|können (?:noch )?(?:zusätzlich )?anfallen|werden separat berechnet|werden extra berechnet)' +
    '|(?:taxes and fees|fees and taxes) not included|(?:additional|extra|other) fees (?:may |will )?apply|\\bfees (?:may )?apply\\b|\\bother fees\\b|you may be charged for extras' +
    '|(?:kosten|kost|fees?|charges?|frais|verpakking|afhandeling|handling|packaging|emballage)[^.!?]{0,30}(?:zijn|is|are|sont) (?:exclusief|excluded|not included|niet inbegrepen|non compris|en sus)' +
    '|(?:duties|douanerechten|invoerkosten|droits de douane|import (?:fees|charges))[^.!?]{0,40}(?:berekend|calculated|calculés|van toepassing|apply|s\'appliquent)' +
    '|(?:totale? (?:kosten)?bedrag|total (?:amount|cost)|montant total)[^.!?]{0,30}(?:bij de kassa|at (?:the )?checkout|à la caisse)|er (?:kunnen|komen) (?:nog )?(?:extra |bijkomende )?kosten bij|des frais supplémentaires (?:peuvent|seront)' +
    '|(?:gesamtbetrag|gesamtpreis|endpreis|gesamtkosten)[^.!?]{0,30}(?:an der kasse|beim bezahlen|beim checkout|im nächsten schritt)|(?:zusätzliche|weitere|extra) (?:gebühren|kosten) (?:können|werden|fallen)|(?:gebühren|kosten)[^.!?]{0,30}(?:sind|ist) (?:nicht (?:enthalten|inbegriffen)|exklusive|extra|zusätzlich|nicht im preis)');
  const RE_INCLUDED = R('incl(?:\\.|uded|uding|usief)?\\b|inbegrepen|compris|inclus|geen |\\bno |sans |gratis|\\bfree\\b|gratuit|0[.,]00|inkl\\.?|inklusive|enthalten|kostenlos|kostenfrei|keine? ', 'i');
  // Boxes that are fine to tick for you: they change nothing you pay or share.
  const RE_CONVENIENCE = R('remember|onthoud|ingelogd blijven|aangemeld blijven|keep me|stay (?:signed|logged)|rester connecté|se souvenir|same as|zelfde als|hetzelfde als|identique|show password|wachtwoord tonen|afficher le mot de passe|i am not a robot|ik ben geen robot|je ne suis pas un robot|angemeldet bleiben|eingeloggt bleiben|anmeldung merken|(?:mich|meine daten|meine angaben|login) merken|passwort anzeigen|ich bin kein roboter|wie (?:die )?(?:rechnungs|liefer)adresse|(?:rechnungs|liefer)adresse (?:ist )?(?:gleich|identisch)|lieferadresse (?:ist )?gleich|gleiche (?:rechnungs|liefer)adresse', 'i');
  const RE_FREE_WORD = R('gratis|\\bfree\\b|gratuit|kosteloos|inbegrepen|included|inclus|€ ?0(?:[.,]00)?(?!\\d)|0[.,]00|kostenlos|kostenfrei|inklusive|enthalten|\\binkl\\b', 'i');
  const RE_NECESSARY = R('necessary|essential|strictly|required|noodzakelijk|essenti|functione|vereist|nécessaire|obligatoire|always (?:on|active)|altijd (?:aan|actief)|toujours acti|notwendig|erforderlich|unbedingt|technisch|essenziell|essentiell|funktional|immer (?:aktiv|an)', 'i');
  const RE_MARKETING_OPTIN = R('newsletter|nieuwsbrief|marketing|offers|aanbiedingen|partners?|promoties|offres|infolettre|lettre d\'information|reclame|publicit|angebote|werbung|werbe|aktionen|neuigkeiten|infopost|(?:e-?mail|post)-?werbung', 'i');

  // Terms-only fees (a truth-gap fact and, when the page never mentions them, a hidden fee)
  const FEE2 = '(?:(?:activation|set-?up|admin(?:istration)?|joining|sign-?up|enrol?ment|registration|service|processing|handling|booking|connection)[ -]?(?:fees?|charges?|costs?)' +
    '|(?:activatie|activerings|administratie|dossier|instap|inschrijf|inschrijvings|aansluit|aansluitings|service|verwerkings|behandelings|opstart)kosten|(?:einrichtungs|bereitstellungs|aufnahme|anmelde|vertragsabschluss|abschluss|verwaltungs|grund|mitglieds|start|aktivierungs|anschluss|bearbeitungs|service)[- ]?(?:gebühr|kosten|entgelt|pauschale)|einmalige (?:gebühr|kosten)' +
    '|frais (?:de |d\')(?:dossier|activation|mise en service|inscription|adhésion|gestion|service|traitement|raccordement|ouverture)|droit d\'entrée' +
    '|aktivierungsgebühr|bearbeitungsgebühr|anschlussgebühr)';
  const RE_FEE_FACT = R(FEE2 + '[^.!?]{0,60}?' + PRICE + '|' + PRICE + '[^.!?]{0,40}?' + FEE2);
  const RE_FEE2_1 = R(FEE2, 'i');

  // ------------------------------------------------------------------------------------------------------------
  // P3  Consent choices, confirmshaming, data grabs
  // ------------------------------------------------------------------------------------------------------------
  const RE_CONSENT_CTX = R('cookie|consent|toestemming|consentement|privacy (?:choices|preferences|settings)|privacyvoorkeuren|vie privée|partners|partenaires|tracking|legitimate interest|gerechtvaardigd belang|intérêt légitime|einwilligung|datenschutz-?(?:einstellungen|präferenzen|optionen)|privatsphäre-?einstellungen|berechtigte[sn]? interesse|zustimmung zu', 'i');
  const RE_REJECT = R(
    '\\b(?:reject|decline|refuse|deny|disagree|weiger\\w*|afwijzen|wijs af|refuser|rejeter|ablehnen)\\b|niet akkoord|without accepting|sans accepter|zonder (?:te )?accepteren' +
    '|(?:only|alleen|enkel|uniquement|seulement|just) (?:the )?(?:strictly )?(?:necessary|essential|required|noodzakelijk\\w*|essenti\\w+|functione\\w+|nécessaires?)' +
    '|(?:necessary|essential|noodzakelijke|essentiële|nécessaires|essentiels) (?:cookies )?(?:only|uniquement|seulement)' +
    // "Choose essential", "Essentials only", "Uniquement les cookies nécessaires": choosing only what is needed is a reject (a trailing "and ..." is not)
    '|^(?:choose|select|keep|use|continue with|only|just|alleen|enkel|uniquement|seulement|nur|kies|selecteer|choisir|sélectionner|auswählen|wähle\\w*)\\s(?:(?:only|just|alleen|uniquement|nur) )?(?:the |les |de |die |des )?(?:strictly |strikt )?(?:cookies )?(?:necessary|essentials?|required|noodzakelijke?|essentiële|nécessaires?|essentiels|notwendige\\w*|erforderliche\\w*)(?: cookies)?(?: only)?(?![a-zà-ÿ])(?!\\s?(?:and|&|en|et|und|or|of|\\+|,))' +
    '|\\bessentials only\\b' +
    // "Nur mit technisch erforderlichen Cookies fortfahren", "Continue with only essential cookies": a few filler words between "only" and "necessary" do not change the choice (a trailing "and ..." does)
    '|\\b(?:nur|only|alleen|enkel|uniquement|seulement)\\s(?:(?:mit|with|met|avec|les|die|de|the|den|dem|der|technisch|strikt|strictly|cookies?)\\s){0,3}(?:necessary|essential|required|notwendig\\w*|erforderlich\\w*|noodzakelijk\\w*|nécessaires?|essenti\\w+)(?![a-zà-ÿ])(?!\\s?(?:and|&|en|et|und|or|of|\\+|,))' +
    // a bare "No" next to a bare "Yes" is the other half of a yes/no question: as easy to press as the yes
    '|^(?:no|nee|non|nein)[.!]?$' +
    '|do(?:n\'t| not) (?:accept|allow|enable|sell|share)|niet (?:accepteren|toestaan)|ne pas (?:accepter|autoriser)' +
    '|^(?:no|nee|non)[, ]+(?:thanks|thank you|bedankt|dank je|merci)[.!]?$|^nein[, ]+(?:danke|vielen dank)[.!]?$|alle ablehnen|(?:cookies? )?ablehnen|nur (?:die )?(?:notwendige|erforderliche|essenzielle|essentielle|technisch notwendige)n?(?: cookies)?|(?:notwendige|erforderliche|essenzielle|essentielle) (?:cookies )?(?:nur|allein)|nicht (?:akzeptieren|zustimmen|einwilligen|einverstanden)|ohne (?:zustimmung|einwilligung|akzeptieren|tracking)(?: (?:fortfahren|weiter\\w*))?|weiter ohne (?:zustimmung|einwilligung|akzeptieren|tracking)|widersprechen|verweiger\\w*', 'i');
  const RE_ACCEPT = R(
    '\\b(?:accept\\w*|agree|allow|akkoord|toestaan|aanvaard\\w*|autoriser|enable all|consent|akzeptier\\w*|zustimm\\w*|einverstanden|zulassen|erlauben|annehmen|einwilligen)\\b|j\'accepte|d\'accord|ich stimme zu|^(?:ok|okay|yes|ja|oui|got it|begrepen|compris|verstanden|alles klar)[.!]?$', 'i');
  const RE_MANAGE = R(
    '\\b(?:manage|settings|preferences|options|customi[sz]e|more (?:options|choices)|learn more|purposes|instellingen|instellen|voorkeuren|beheren|aanpassen|meer (?:opties|info\\w*|keuzes)|doeleinden|paramétrer|personnaliser|plus d\'options|en savoir plus|einstellungen|weitere informationen|mehr erfahren|anpassen|verwalten|konfigurieren|optionen|präferenzen|auswahl|individuell|weitere optionen|mehr optionen|details|zwecke|personalisieren|ändern)\\b|paramètres|gérer|préférences', 'i');
  const RE_COOKIE = /cookie|tracker|traceur/i;
  // A charge that an authority sets ("duties are calculated by the customs office"): the page explains a duty, it does not hide a fee of its own.
  const RE_FEE_BY_AUTHORITY = /\b(?:by|door|par|von|durch|vom|van)\s+(?:the |de |het |la |le |l'|die |den |dem |der |your |uw |je )?(?:customs|douane|zoll|tax (?:office|authority|administration)|authorit\w+|government|overheid|belastingdienst|administration fiscale|finanzamt|revenue|ministry|ministerie|minist[eè]re)/i;
  const RE_FEE_OPTIONAL = /depending on (?:the |your )?(?:(?:digital )?payment method|how you pay)|afhankelijk van (?:de |je |uw )?betaalmethode|selon (?:le|votre) (?:mode|moyen) de paiement|je nach (?:gewählter )?zahlungs(?:art|methode)|abhängig von der (?:gewählten )?zahlungs(?:art|methode)/i;
  const RE_LEGIT = R('legitimate interest|gerechtvaardigd belang|intérêt légitime|berechtigte[sn]? interesse', 'i');
  const RE_TRACKING = R('advertis|\\bads?\\b|marketing|partners?|personali[sz]|analytics|tracking|profil|measurement|reclame|advertenties|meting|statistieken|publicit|mesure|partenaires|statistiques|social media|réseaux sociaux|audience|werbung|werbe\\w*|personalisier\\w*|analyse|messung|statistik|partner|profil\\w*|soziale medien|reichweite', 'i');
  const RE_BUNDLED = R(
    'by (?:continuing|using|browsing|scrolling|signing up|creating an account|registering)[^.!?]{0,80}(?:agree|consent|accept)[^.!?]{0,80}(?:partners|marketing|advertis|profil|third part|cookies)' +
    '|door (?:verder te (?:gaan|surfen)|gebruik te maken|te scrollen|je te registreren|een account aan te maken)[^.!?]{0,80}(?:ga je akkoord|stem je in|aanvaard je|geef je toestemming)[^.!?]{0,80}(?:partners|marketing|reclame|derden|cookies|advertenties)' +
    '|en (?:continuant|poursuivant|utilisant|naviguant|créant un compte)[^.!?]{0,80}(?:vous acceptez|vous consentez|tu acceptes)[^.!?]{0,80}(?:partenaires|marketing|publicit|tiers|cookies)' +
    '|if you (?:continue|keep) (?:to use|using|browsing|on)[^.!?]{0,60}(?:you )?(?:consent|agree|accept)[^.!?]{0,40}(?:cookies|tracking|partners|advertis)' +
    '|als je (?:verder (?:gaat|surft)|doorgaat)[^.!?]{0,60}(?:ga je akkoord|stem je in|aanvaard je)[^.!?]{0,40}(?:cookies|partners|reclame)' +
    '|si vous (?:continuez|poursuivez)[^.!?]{0,60}(?:vous acceptez|vous consentez)[^.!?]{0,40}(?:cookies|partenaires|publicit)' +
    '|(?:durch|mit) (?:die |der |das )?(?:weitere[nr]? |fortgesetzte[nr]? )?(?:nutzung|verwendung|besuch|registrierung|anmeldung|fortsetzung|erstellung)[^.!?]{0,80}(?:stimmst du|stimmen sie|erklärst du dich|erklären sie sich|willigst du|willigen sie|bist du einverstanden|sind sie einverstanden|akzeptierst du|akzeptieren sie)[^.!?]{0,80}(?:partner|werbung|marketing|dritte|cookies|tracking|profil)' +
    '|wenn (?:du|sie) (?:weitersurfst|weitersurfen|fortfährst|fortfahren|die (?:seite|website) weiter nutz\\w+)[^.!?]{0,60}(?:stimmst du|stimmen sie|bist du einverstanden|sind sie einverstanden)[^.!?]{0,40}(?:cookies|partner|werbung)');
  const RE_PARTNERS = R('(\\d{2,4}) (?:partners|partenaires|vendors|leveranciers|advertising partners|partner|partnern|werbepartner|drittanbieter|anbieter|dienstleister)');

  const RE_SHAME = R(
    '(?:no|nah|nope),? ?(?:thanks|thank you)?[,.!;:\\s-]*(?:i|i\'d|i\'ll|i\'m|we) (?:[a-z\']+ ){0,5}?(?:sav(?:e|ing|ings)|discounts?|deals|money|full price|pay(?:ing)? more|overpay(?:ing)?|free (?:stuff|shipping|gifts?)|bargains?|protect(?:ed|ion)?|unprotected|safe(?:ty)?|risk|miss(?:ing)? out|better|smarter|healthy|healthier|success|uninformed|care)' +
    '|(?:nee|neen),? ?(?:bedankt|dank je|dank u|dankjewel)?[,.!;:\\s-]*(?:ik|wij|we) (?:[a-zé\']+ ){0,5}?(?:korting|voordeel|bespar\\w*|geld|volle prijs|volle pond|te veel|meer betalen|gratis|bescherm\\w*|onbeschermd|veilig\\w*|risico|mislopen|missen|beter|slimmer|gezond\\w*|(?:goede|mooie|leuke) (?:deals|aanbiedingen))' +
    '|non,? ?(?:merci)?[,.!;:\\s-]*(?:je |j\'|nous )(?:[a-zéèêàç\']+ ){0,5}?(?:économi\\w+|réductions?|remises?|promos?|bonnes affaires|argent|plein tarif|prix fort|payer plus|trop cher|gratuit\\w*|protég\\w+|protection|sécurité|risque|rater|manquer|mieux|malin|santé|avantages?)' +
    '|nein,? ?(?:danke|vielen dank)?[,.!;:\\s-]*(?:ich|wir) (?:[a-zäöüß\']+ ){0,5}?(?:spar\\w*|ersparnis|rabatt\\w*|vorteil\\w*|vollen? preis|vollpreis|mehr (?:zahlen|bezahlen)|zu viel (?:zahlen|bezahlen)|lieber (?:zahl|bezahl)\\w*|gratis|kostenlos\\w*|schutz|ungeschützt|sicherheit|risiko|verpass\\w*|verzicht\\w*|besser\\w*|schlau\\w*|gesund\\w*|erfolg\\w*|schnäppchen|(?:gute|tolle|günstige)[nr]? angebote?|geschenk\\w*|prämie\\w*|bonus|unwissend|ahnungslos|uninformiert)');
  const RE_SHAME_EMO = R(
    '(?:will|would|is going to|\'ll|gonna) (?:(?:be|feel) (?:so |very |really )?(?:sad|alone|lonely|heartbroken|upset|hurt|abandoned)|miss you|cry)' +
    '|voelt zich (?:dan )?(?:zo |erg )?(?:alleen|eenzaam|verdrietig|in de steek gelaten)|se sentira (?:si |très )?(?:seule?|triste|abandonnée?)' +
    '|(?:don\'t|do not) (?:leave|go|abandon)(?: (?:me|us|her|him|yet|now)\\b|[.!?,…]|$)|(?:are you sure|really)[^.!?]{0,30}(?:leave|abandon) (?:me|her|him|us)|break (?:my|her|his) heart' +
    '|zal (?:je|jou|u) (?:zo |erg |heel )?missen|(?:wordt|is|zal) (?:dan )?(?:zo |erg |heel )?(?:verdrietig|eenzaam|triest|teleurgesteld)|(?:ga|loop) (?:alsjeblieft )?niet weg|laat (?:me|mij|haar|hem|ons) niet (?:alleen|in de steek|achter)' +
    '|(?:wird|würde|ist) (?:dann |so |sehr |richtig )?(?:traurig|einsam|enttäuscht)|vermisst? dich|(?:bitte )?geh nicht(?: weg)?|verlass (?:mich|uns) nicht|lass (?:mich|uns|sie|ihn) nicht (?:allein|im stich|zurück)|bist du sicher[^.!?]{0,30}(?:gehen|verlassen)|bricht (?:mir|ihr|ihm) das herz|wirst (?:uns|mir|ihr|ihm) fehlen' +
    '|(?:we|wij) zien (?:je|jou|u) (?:natuurlijk |toch |echt )?liever blijven|(?:we|we\'d|we would) (?:hate|be sad) to see you (?:go|leave)|nous (?:préférons|aimerions) (?:vous )?(?:garder|voir rester)|wir sehen (?:dich|sie) ungern gehen|(?:sera|serait|va être) (?:si |très |tellement )?(?:triste|seule?|déçue?)|(?:tu vas|vous allez) (?:lui|me|nous) manquer|ne (?:pars|partez|me quitte|me quittez|m\'abandonne) pas|ne (?:la|le|me|nous) laisse(?:z)? pas');
  // "No, I'll save it later" in a close dialog of an editor saves a document, not money: the word is a verb on a file ("it", "the draft", "my changes", "later")
  // or sits among words about files and unsaved work. "Save money", "save 20%", "save on" stay money.
  const RE_SAVE_MONEY_AFTER = R('^\\s*(?:\\d|[€$£]|money|big|more|up to|up|on\\b|some|a lot|cash|time\\b|\\w*%)', 'i');
  const RE_SAVE_FILE_AFTER = R('^\\s*(?:it|that|this|them|these|those|the|my|your|our|a|an|later|again|manually|myself|for later|as\\b|to\\b|before|first|now|draft|document|changes|file|work|progress)(?![a-zà-ÿ])', 'i');
  const RE_FILE_WORDS = R(L_ + '(?:unsaved|draft|drafts|documents?|files?|changes|edits?|your work|progress|spreadsheets?|notes?|closing|close without|niet-?opgeslagen|concept|document|bestand|wijzigingen|sluiten|brouillon|fichier|modifications|enregistr\\w+|fermer|entwurf|datei|[aä]nderungen|dokument|schlie[sß]en|speichern|opslaan|sauvegarder)' + E_, 'i');
  function saveFile(h) {
    if (!/\bsav(?:e|ing)\b\s*$/i.test(h.quote)) return false;
    const after = h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 40));
    if (RE_SAVE_MONEY_AFTER.test(after)) return false;
    return RE_SAVE_FILE_AFTER.test(after) && RE_FILE_WORDS.test(around(h, 160, 160));
  }
  // "Continue without a subscription", "Weiter ohne Abo", "Zonder verzekering verder": going on without the offer is a no as well. The whole label has to say
  // it, and only for a thing that is offered: "Continue without a contract" or "Buy without a subscription" is still a purchase.
  const GO_ON = '(?:continue|proceed|go on|carry on|keep (?:playing|reading|going)|read on|(?:ga |gewoon )?(?:verder|door)(?:gaan|lezen|spelen)?|poursuivre|continuer|weiter(?:machen|lesen|spielen|gehen)?|fortfahren|fortsetzen)';
  const OFFERED = '(?:[\\p{L}-]*(?:abonnement|abos?|mitgliedschaft|versicherung|schutz|verzekering|bescherming|lidmaatschap|proefperiode|testphase|probeabo)|subscription|membership|(?:paid |premium )?plan|(?:free )?trial|premium|pro|plus|upgrade|insurance|protection|cover|extras?|extra\'s|add-?ons?|bundle|(?:p[ée]riode d\')?essai|adhésion|assurance|formule|options?|test)';
  const RE_GO_WITHOUT = R('^\\s*(?:(?:no|nee|non|nein)[,!.]? )?(?:' + GO_ON + ' )?(?:without|zonder|sans|ohne) (?:(?:a|an|any|the|een|un|une|l\'|eine?n?|zus[äa]tzliche[nrs]?|extra) ?)?' + OFFERED + '(?: ' + GO_ON + ')?[\\s.!›»>→]*$', 'iu');
  const RE_DECLINE_START = R('^(?:no|nah|nope|nee|neen|non|skip|maybe later|not now|later|liever niet|nu niet|plus tard|pas maintenant|overslaan|passer|nein|nö|später|vielleicht später|jetzt nicht|nicht jetzt|überspringen|lieber nicht)\\b', 'i');

  // ------------------------------------------------------------------------------------------------------------
  // P4  Virtual currency
  // ------------------------------------------------------------------------------------------------------------
  const UNITS_N = '(?<![\\d.,])(\\d{1,3}(?:[.,\\u0020\\u00a0\\u202f\\u2009]\\d{3})+|\\d+)(?![.,]\\d)';
  const UNIT_W = '([a-zà-ÿ][a-zà-ÿ-]{2,19})';
  const BONUS = '(?:\\s?\\+\\s?\\d[\\d.,]*\\s?(?:[a-zà-ÿ-]+!?\\s?){1,3}?)?';   // "+100 bonus shards", "+ 60 Bonus!": shown, not counted (the pack is sold by its headline number)
  const RE_BUNDLE = R(UNITS_N + '\\s?' + UNIT_W + BONUS + '\\s?(?:(?:for|voor|pour|für|à|=|:|-|–|—|·|\\|)\\s?)?(' + PRICE + ')');
  // "960 + 60 Bonus! Coins €5.99": the bonus between the number and the unit
  const RE_BUNDLE_BONUS_FIRST = R('(?<![\\d.,])' + UNITS_N + '\\s?\\+\\s?\\d[\\d.,]*\\s?(?:bonus|extra|gratis|offerts?|free)!?\\s?' + UNIT_W + '\\s?(?:(?:for|voor|pour|für|à|=|:|-|–|—|·|\\|)\\s?)?(' + PRICE + ')');
  const WALLET_TAIL = '(?:in your (?:wallet|balance|account)|in je (?:portemonnee|wallet)|op je saldo|dans (?:ton|votre) (?:solde|porte-monnaie)|in (?:deiner|deinem|ihrer|ihrem) (?:geldbörse|wallet|guthaben|konto)|auf (?:deinem|ihrem) (?:konto|guthaben)|im guthaben)';
  const RE_BALANCE2 = R(UNITS_N + '\\s?' + UNIT_W + ' ' + WALLET_TAIL);
  const RE_WALLET_TAIL_1 = R('^\\s?' + WALLET_TAIL, 'i');
  const RE_BUNDLE_REV = R('(' + PRICE + ')(?![\\d.,]\\d)\\s?(?:for|voor|pour|für|=|:|-|–|—|·)?\\s?' + UNITS_N + '\\s?' + UNIT_W);
  const RE_UNITS = R(UNITS_N + '\\s?' + UNIT_W);
  // A real-money amount followed by a billing period ("renews at €35.88 every 12 months", "€47.88 per year", "elke 12 maanden", "tous les 12 mois", "alle 12 Monate")
  // is a price with a period, not a pack of something: the "unit" word is the period word.
  const RE_BILLING_WORD = R('^(?:every|each|per|a|an|elke|elk|alle|alles|jede[rnms]?|chaque|tous|toutes|pro|par|je|billed|renews?|monthly|yearly|annually|quarterly|weekly|maandelijks|jaarlijks|driemaandelijks|wekelijks|mensuel\\w*|annuel\\w*|trimestriel\\w*|hebdomadaire\\w*|monatlich|jährlich|vierteljährlich|wöchentlich)$', 'i');
  const RE_CURRENCY_WORD = R('^(?:shards?|gems?|coins?|v-?bucks|bucks|robux|credits?|points?|tokens?|diamonds?|crystals?|gold|stars?|rubies|pearls|perles|rubis|orbs|munten|punten|edelstenen|kristallen|diamanten|sterren|pièces|jetons|crédits|gemmes|diamants|cristaux|étoiles|münzen|juwelen|edelsteine|diamanten|kristalle|rubine|perlen|sterne|punkte|marken|scherben|splitter|taler|gemmen|goldmünzen|zaubersteine|steine)$', 'i');
  // "soldes" is French for a sale and "opladen" also means charging a phone, so those two need a wallet word nearby.
  const RE_WALLET_CTX = R('\\b(?:your|my) balance|wallet|top ?up|\\bsaldo\\b|portemonnee|opwaarderen|saldo opladen|(?:votre|ton|mon) solde|solde (?:actuel|disponible)|porte-monnaie|recharger(?! (?:votre|ton|mon|la|le|les) (?:téléphone|batterie|smartphone|voiture|gsm))|in-game currency|virtuele munt|monnaie virtuelle|guthaben|kontostand|konto aufladen|\\baufladen|geldbörse|im-?spiel-?währung|virtuelle währung|spielwährung', 'i');
  // Counted things that are never a game currency: money itself, time, colours, sizes, data.
  const RE_NOT_CURRENCY = R('^(?:preis|preise|price|prices|prix|prijs|prijzen|kosten|cost|costs|coût|tarif|tarifs|euros?|eur|cents?|dollars?|maanden|maand|months?|mois|weken|weeks?|semaines?|jaar|jaren|years?|ans?|dagen|days?|jours?|uur|hours?|heures?|minuten|minutes?|kleuren|colou?rs?|couleurs?|maten|sizes?|tailles?|stuks|pieces?|personen|persons?|people|personnes|gb|mb|go|mo|sms|avec|met|with|x|monate|monaten|monat|jahre|jahren|jahr|wochen|woche|tage|tagen|tag|stunden|stunde|minuten|stück|stk|farben|größen|zimmer|nächte|nächten|cent|mit|ohne|und)$', 'i');
  const RE_BALANCE = R('(?:you have|your balance|balance|saldo|je hebt|jouw saldo|solde|vous avez|tu as|du hast|dein guthaben|guthaben|kontostand|dein kontostand|sie haben)[:\\s]{1,3}' + UNITS_N + '\\s?' + UNIT_W);
  const RE_COST_CUE = R('costs?|price|kost|prijs|coûte|prix|\\bfor\\b|\\bvoor\\b|\\bpour\\b|unlock|ontgrendel|débloqu|kostet|preis|\\bfür\\b|freischalt|entsperr|kaufen', 'i');

  // ------------------------------------------------------------------------------------------------------------
  // P5  Leaving: facts found in fine print (also used by the truth-gap engine)
  // ------------------------------------------------------------------------------------------------------------
  const DUR_EN = '(\\d{1,2}|one|two|three|six|twelve) ?-?(months?|years?|weeks?)';
  const DUR_NL = '(\\d{1,2}|een|één|twee|drie|zes|twaalf) (maand(?:en)?|jaar|weken|week)';
  const DUR_FR = '(\\d{1,2}|un|une|deux|trois|six|douze) (mois|ans?|semaines?)';
  const DUR_DE = '(\\d{1,2}|\\b(?:ein|eine|einen|einem|zwei|drei|vier|sechs|zwölf|achtzehn|vierundzwanzig|sechsunddreißig)\\b) ?-?(monate[n]?|monat|jahre[n]?|jahr|wochen|woche)';
  const RE_NOUN_DE = '(?:mindest(?:vertrags)?(?:laufzeit|dauer|bindung)|erstlaufzeit|vertragslaufzeit|vertragsdauer|laufzeit|bindungsfrist|bindungsdauer|vertragsbindung|bindung)';
  // A stretch of the same sentence that holds no "not", "never" or "no": "turns into ... a paid plan", but not "does not turn into a paid plan".
  const GAP = function (n) { return '(?:(?!(?<![a-zà-ÿ])(?:not|never|no|cannot|niet|nooit|geen|pas|jamais|aucune?|nicht|nie|niemals|kein(?:e[nrms]?)?|nothing|niets|rien|nichts)(?![a-zà-ÿ]))[^.!?]){0,' + n + '}'; };
  const RE_MIN_TERM = R(
    'minimum (?:term|duration|period|contract|commitment|subscription)(?: period| term)?(?: is| of|:)? ' + DUR_EN +
    '|' + DUR_EN + ' (?:minimum|commitment|contract|lock-?in)|(?:committed?|commitment|contract|locked in|tied in) (?:for|of) (?:a (?:period|minimum) of )?(?:at least )?' + DUR_EN +
    '|(?:for|of) at least ' + DUR_EN + '|annual (?:plan|contract|commitment|membership)[^.!?]{0,20}billed monthly|(?:automatically )?renews? annually|annual (?:subscription|term)[^.!?]{0,30}(?:paid|billed|charged) monthly|jaarlijks (?:automatisch )?verlengd|(?:se )?renouvel\\w* (?:automatiquement )?(?:chaque année|annuellement)|first ' + DUR_EN + ' (?:cannot|can\'t|may not) be cancell?ed' +
    '|(?:minim(?:ale|um)|vaste|initiële|eerste) (?:looptijd|contractduur|contractperiode|duur|periode|termijn)(?: van| is| bedraagt)?:? ' + DUR_NL +
    '|looptijd(?: van| is| bedraagt|:| =)? ' + DUR_NL + '|(?:contract|abonnement|overeenkomst|lidmaatschap) (?:van|voor) (?:minim(?:aal|um) |ten minste )' + DUR_NL +
    '|(?:minim(?:aal|um)|ten minste) ' + DUR_NL + '|jaar(?:contract|abonnement|lidmaatschap) met maand\\w+|(?:de )?eerste ' + DUR_NL + ' niet opzeg\\w+' +
    '|(?:durée|période) (?:minimale|minimum|initiale|d\'engagement)(?: d\'engagement)?(?: de| est de|:)? ' + DUR_FR +
    '|engagement(?: minimum| minimal| initial| ferme)?(?: de| d\'une durée de| sur| pour) ' + DUR_FR + '|(?:engagé|engagez|engage)[^.!?]{0,20}(?:pour|pendant) ' + DUR_FR +
    '|(?:au moins|au minimum) ' + DUR_FR + '|' + DUR_FR + ' (?:minimum|d\'engagement|ferme)|engagement annuel' +
    '|' + RE_NOUN_DE + '(?:(?: von| beträgt| ist| mindestens)|:)* ' + DUR_DE +
    '|(?:mindestens|mind\\.|für mindestens|ab) ' + DUR_DE + ' (?:laufzeit|bindung|vertrag|abo|mitgliedschaft|nutzung|zahl\\w*)' +
    '|' + DUR_DE + ' (?:mindestlaufzeit|laufzeit|bindung|vertragslaufzeit|vertragsbindung|mindestvertragslaufzeit|mindestvertrag|vertrag|abo|abonnement|mitgliedschaft|mindestbindung)' +
    '|(?:vertrag|abo|abonnement|mitgliedschaft|mitgliedsvertrag) (?:mit|über|für|von) (?:einer )?(?:mindest\\w* )?(?:laufzeit von )?' + DUR_DE +
    '|(?:bindest du dich|binden sie sich|bindet dich|bindet sie|verpflichtest du dich|verpflichten sie sich|bindung von)[^.!?]{0,30}' + DUR_DE +
    '|(\\d{1,2})-?(?:monats|jahres)-?(?:vertrag|laufzeit|abo|bindung|mitgliedschaft|abonnement)|jahres(?:vertrag|abo|abonnement|mitgliedschaft|bindung|laufzeit)|jährliche[rn]? (?:vertrags)?(?:laufzeit|bindung)' +
    '|jahres(?:abo|vertrag|abonnement|mitgliedschaft)[^.!?]{0,30}monatlich (?:abgerechnet|gezahlt|bezahlt|berechnet)|jährlich(?:e[rn]?)? (?:automatisch )?verlängert' +
    '|(?:nicht|nie|kein\\w*)[^.!?]{0,20}(?:vorzeitig|vorher|früher)[^.!?]{0,15}(?:kündbar|gekündigt|kündigen|beendet|beenden)|(?:ersten?|erste) ' + DUR_DE + ' (?:[a-zäöüß]+ ){0,3}(?:nicht|keine)[^.!?]{0,15}(?:kündbar|kündigen|gekündigt)' +
    // Families: "a 24-month term", "the contract runs for 24 months", "contrat de 24 mois", "12 maanden abonnement",
    // and a first term that cannot be ended early, with or without a number.
    '|' + DUR_EN + ' (?:term|plan|agreement|subscription|membership)|(?:contract|agreement|subscription|membership|plan|term) (?:runs|lasts|is|of) (?:for )?(?:a (?:fixed )?(?:period|term) of )?' + DUR_EN +
    '|(?:you (?:agree|commit) to pay|you\'ll pay|you will pay) (?:for )?(?:the (?:full |first )?)?' + DUR_EN +
    '|' + DUR_NL + ' (?:abonnement|contract|lidmaatschap|looptijd)|(?:contract|abonnement|overeenkomst|lidmaatschap) (?:van|voor) ' + DUR_NL +
    '|(?:contrat|abonnement|forfait|adhésion) (?:de|d\'une durée de|pour) ' + DUR_FR +
    '|(?:cannot|can\'t|may not) be (?:cancell?ed|terminated|ended) (?:early|during the (?:first|initial|minimum) (?:term|period))|(?:during|within) the (?:first|initial|minimum) (?:term|period)[^.!?]{0,30}(?:cannot|can\'t|may not) (?:be )?(?:cancel|terminat)' +
    '|(?:tijdens de eerste (?:termijn|periode)|eerste (?:termijn|periode))[^.!?]{0,30}niet (?:vroegtijdig |voortijdig )?(?:worden )?opgezegd|niet (?:vroegtijdig|voortijdig) (?:worden )?opgezegd' +
    '|ne (?:peut|pourra) pas être résilié\\w* (?:avant|pendant)' +
    // The same meaning built another way: the length of the contract as a noun, a verb of binding yourself, an adjective.
    '|(?:minimum |initial )?(?:contract|commitment|subscription|membership) (?:length|duration|term|period)(?: is| of| lasts)? ?:? ?(?:at least )?' + DUR_EN +
    '|(?:commit(?: yourself| yourselves)?|sign up|signed up|tied in|locked in|bound) for (?:at least |a minimum of )?' + DUR_EN +
    '|(?:minimum|contract|abonnements)duur(?: van| is| bedraagt)? ?:? ?' + DUR_NL + '|(?<![a-z])(?:ver)?bind(?:t|en)?(?: [a-zé]+){1,3} voor (?:minim(?:aal|um) |minstens |ten minste )?' + DUR_NL +
    '|(\\d{1,2}|een|twee|drie)-?(?:jarige?|maands)(?: [a-z]+)? (?:contract|abonnement|overeenkomst|lidmaatschap|looptijd)' +
    '|(?:durée|période) (?:minimale|minimum|initiale|d\'engagement|du contrat|de contrat) ?: ?' + DUR_FR + '|(?<![a-zà-ÿ])engagement ?:? ?' + DUR_FR + '(?! (?:de |d\')?(?:garantie|support|assistance))' +
    '|(?:bindest dich|binden sich|bindet euch|verpflichtest dich|verpflichten sich|bist|sind sie)(?: [a-zäöüß]+){0,2} (?:für|auf) (?:mindestens )?' + DUR_DE + '(?: gebunden)?');
  gate('min_term', RE_MIN_TERM, /(?:\d|one|two|three|six|twelve|een|één|twee|drie|zes|twaalf|une?|deux|trois|douze|eine?[mn]?|zwei|vier|sechs|zwölf|zehn|zwanzig|dreißig)[ \u00a0\u202f]?-?(?:month|year|week|maand|jaar|jarig|weken|mois|ans?(?![a-z])|semaine|monat|jahr|woche)|annual|annuel|renouvel|renew|jaar(?:lijks|contract|abonnement|lidmaatschap)|jahres|jährlich|cancel|terminat|be[ \u00a0\u202f]ended|opgezegd|opzeg|résili|kündbar|kündig|beende/i);
  const RE_CANCEL_FEE = R(
    'early[- ](?:termination|cancell?ation|exit) (?:fee|charge|penalty)|(?:termination|cancell?ation|exit) (?:fee|charge|penalty)|(?:to |and )avoid (?:a |an |the )?(?:early[- ](?:termination |cancell?ation )?)?(?:fee|penalty|charge)\\b|(?:om |en )(?:een |de )?(?:boete|vergoeding|kosten) te vermijden|(?:pour |et )éviter (?:des |les |une )?(?:frais|pénalités?)' +
    '|remaining (?:months?|instal?ments|payments|term|fees)[^.!?]{0,40}(?:due|payable|charged|billed|owed|invoiced)|(?:pay|charged?|owe|billed)[^.!?]{0,30}(?:remaining|rest of the) (?:months?|term|contract|period)' +
    '|(?:opzeg|verbrekings|beëindigings|afkoop|annulerings)(?:vergoeding|kosten|som)|(?:resterende|overige|openstaande) (?:maanden|termijnen|looptijd|maandbedragen)[^.!?]{0,40}(?:verschuldigd|aangerekend|gefactureerd|betalen|in rekening)' +
    '|(?:betaal je|ben je|blijf je)[^.!?]{0,30}(?:resterende|overige) (?:maanden|termijnen)' +
    '|frais de (?:résiliation|rupture|clôture)|indemnité de (?:résiliation|rupture)|(?:mensualités|mois|échéances) restant(?:e?s)?[^.!?]{0,40}(?:dus?|dues|facturée?s?|exigibles?|payables?)|(?:pénalité|indemnité)[^.!?]{0,20}résiliation' +
    '|kündigungsgebühr|kündigungsentgelt|stornogebühr|stornokosten|stornierungsgebühr|vorfälligkeitsentschädigung|ausstiegsgebühr|abbruchgebühr|vertragsstrafe|restlaufzeit[^.!?]{0,40}(?:zu zahlen|fällig|berechnet|in rechnung|bezahlen|zahlen)|(?:restliche|restlichen|verbleibende|verbleibenden|übrige|übrigen) (?:monate|monaten|raten|beiträge|beiträgen|monatsbeiträge|laufzeit|monatsgebühren)[^.!?]{0,40}(?:fällig|berechnet|in rechnung|zu zahlen|bezahlen|zahlen|gezahlt)|(?:zahlst|bezahlst|schuldest|musst)[^.!?]{0,30}(?:restlichen|verbleibenden|übrigen|restliche) (?:monate|monaten|beiträge|raten|laufzeit)|(?:um|zur) (?:eine |die )?(?:gebühr|strafe|kosten) zu vermeiden|vorzeitige[rn]? (?:kündigung|beendigung)[^.!?]{0,40}(?:gebühr|kosten|entgelt|zahlung|pauschale|berechnet|fällig)|\\d{1,3} ?% (?:der|des) (?:restlichen|verbleibenden|restlaufzeit|restbetrags|restvertragswerts)' +
    // Families: a share of what is left of the contract, in any of the three languages
    '|remaining (?:contract|commitment|obligation|contract value|balance of the (?:contract|term))[^.!?]{0,40}(?:due|payable|charged|billed|owed|invoiced)|(?:charged|billed|pay|owe)[^.!?]{0,30}(?:\\d{1,3} ?%|the (?:full )?(?:remaining|rest))[^.!?]{0,20}(?:remaining|rest of)' +
    '|(?:resterende|overblijvende|openstaande) (?:contractverplichting|contractwaarde|verplichting|abonnementsgeld)[^.!?]{0,60}(?:verschuldigd|aangerekend|in rekening|gefactureerd|betalen)|\\d{1,3} ?% van (?:uw |je |de )?(?:resterende|overblijvende)' +
    '|(?:engagement|contrat|montant) restant[^.!?]{0,40}(?:dû|dus|facturé|exigible|payable)|\\d{1,3} ?% (?:du|de l\'|des) (?:montant |engagement )?restant');
  const RE_AUTO_RENEW = R(
    '(?:automatically|tacitly) renew(?:s|ed)?|renews? automatically|auto-?renew(?:al|s)?|automatic renewal' +
    '|(?:stilzwijgend|automatisch) (?:verlengd|hernieuwd|vernieuwd)|(?:stilzwijgende|automatische) verlenging|loopt automatisch door|wordt (?:telkens |steeds )(?:automatisch |stilzwijgend )?verlengd' +
    '|tacite(?:ment)? recondu\\w+|reconduction tacite|renouvel(?:é|ée|le|lement) (?:automatique(?:ment)?|tacite(?:ment)?)|automatiquement (?:renouvelée?|reconduite?)|se renouvelle automatiquement' +
    '|verlängert sich automatisch|(?:verlängert|erneuert) sich (?:jeweils |stillschweigend |automatisch |danach |dann |jedes mal |stets )*(?:um|auf|für|monatlich|jährlich)|(?:automatische|stillschweigende) (?:verlängerung|vertragsverlängerung|erneuerung)|(?:wird|werden) (?:jeweils |stillschweigend |automatisch |danach )+verlängert|(?:läuft|laufen) (?:automatisch|stillschweigend) weiter|verlängerung (?:erfolgt )?(?:automatisch|stillschweigend)|(?:abo|vertrag|mitgliedschaft)[^.!?]{0,25}verlängert sich|automatisch(?:e[rn]?)? verlängert');
  const RE_LONG_PERIOD = R('\\byear|annual|\\bjaar|\\ban\\b|\\bans\\b|année|annuel|12 (?:months|maanden|mois|monate)|(?:6|9|18|24|36) (?:months|maanden|mois|monate)|\\bjahr|jährlich|\\bjahres', 'i');
  const NW = '(\\d{1,3}|one|two|three|four|een|één|twee|drie|vier|un|une|deux|trois|quatre|\\bein|eine|zwei|\\bdrei|vier)';
  const RE_NOTICE = R(
    NW + '[- ]?(days?|months?|weeks?|hours?)\'?s? (?:written |prior |advance )?notice|notice(?: period)?(?: of| is|:)? (?:at least )?' + NW + ' (days?|months?|weeks?|hours?)' +
    '|(?:at least|no later than|up to|minimum) ' + NW + ' (days?|months?|weeks?|hours?) (?:before|prior to|in advance)' +
    '|opzeg(?:termijn|periode)(?: van| is| bedraagt)?:? (?:minim(?:aal|um) |ten minste )?' + NW + ' (dag(?:en)?|maand(?:en)?|weken|week|uur)' +
    '|(?:minstens|minimaal|uiterlijk|ten minste|ten laatste) ' + NW + ' (dag(?:en)?|maand(?:en)?|weken|week|uur) (?:voor|vóór|op voorhand|vooraf)' +
    '|préavis(?: minimum)?(?: de| d\')? ?' + NW + ' (jours?|mois|semaines?|heures?)|(?:au moins|au plus tard|jusqu\'à) ' + NW + ' (jours?|mois|semaines?|heures?) avant' +
    '|kündigungsfrist(?:(?: von| beträgt| ist| mindestens)|:)* ' + NW + ' (tage[n]?|monat(?:e[n]?)?|wochen|woche|werktage[n]?|stunden)' +
    '|(?:mindestens|spätestens|frühestens|bis zu|mind\\.) ' + NW + ' (tage[n]?|monate[n]?|monat|wochen|woche|werktage[n]?|stunden) (?:vor|zum|vor ablauf|im voraus)' +
    '|' + NW + ' (tage[n]?|monate[n]?|monat|wochen|woche|werktage[n]?) (?:vor|zum) (?:ablauf|ende|laufzeitende|vertragsende|ende der)|frist von ' + NW + ' (tage[n]?|monate[n]?|monat|wochen|woche|werktage[n]?)');
  const RE_NOTICE_NOUN = R('notice period|opzegtermijn|opzegperiode|préavis|kündigungsfrist|frist', 'i');
  const RE_CANCEL_WORD = R('cancel|terminat|opzeg|stopzet|beëindig|uitschakel|résili|annul|mettre fin|kündig|renew|verleng|renouvel|recondu|beend|stornier|abbestell|austritt|ausstieg|vertragsende', 'i');
  const RE_PROVIDER_NOTICE = R('\\b(?:we|wij|we\'ll|nous|ons|on vous|wir|uns)\\b[^.!?]{0,70}(?:change|increase|wijzig|verhog|aanpass|modifi|augment|inform|notify|let you know|verwittig|op de hoogte|préven|avert|remind|herinner|rappel|ändern|erhöh|anpass|informier|benachrichtig|mitteil|erinner|verständig|ankündig)', 'i');
  // "We may change our prices with 30 days' notice" is the company's notice period, not the customer's.
  const RE_PROVIDER_CHANGE = R('(?:change|modif|wijzig|increase|augment|verhog|aanpass|amend|revis|révis|adjust|änder|erhöh|anpass)\\w*[^.!?]{0,40}(?:prices?|fees|rates|tarifs?|tarieven|prijs|prijzen|terms|conditions|voorwaarden|preise?|gebühren|tarife|entgelte|bedingungen|konditionen)', 'i');
  const RE_TRIAL_CONVERTS = R(
    '(?:after|at the end of|once|when) (?:the |your )?(?:free )?(?:trial(?: period)?|introductory period|promotional period|free (?:month|week|period))[^.!?]{0,80}(?:charged?|billed|convert|renew|paid|pay|continues?|€)' +
    '|unless (?:you )?cancel(?:led)?(?: [a-z]+){0,4} before|trial (?:automatically )?(?:converts|rolls|continues|becomes)' +
    '|na (?:afloop van )?(?:de |je |uw )?(?:gratis )?(?:proef(?:periode|abonnement|maand|week)?|promotieperiode|gratis (?:periode|maand|weken?))[^.!?]{0,80}(?:betaal|aangerekend|gefactureerd|automatisch|omgezet|verlengd|€|doorlopend)' +
    '|tenzij (?:je|u)(?: [a-z]+){0,3} opzeg\\w*' +
    '|(?:nach|nach ablauf|nach ende|nach dem ende)(?: der| deiner| ihrer| des| dem)? (?:kostenlosen |gratis |unverbindlichen )?(?:testphase|testzeitraum|probezeit|probephase|probezeitraum|testperiode|probe-?abo|probemonat|testmonat|testwoche|probewoche|gratismonat|aktionszeitraum|angebotszeitraum|aktionsphase|test)[^.!?]{0,80}(?:berechnet|kostenpflichtig|zahlst|zahlen sie|bezahl\\w*|abgebucht|belastet|automatisch|umgewandelt|verlängert|€|eur\\b)' +
    '|(?:es sei denn|wenn)[^.!?]{0,15}(?:du|sie) (?:nicht |vorher |rechtzeitig )*(?:kündigst|kündigen)[^.!?]{0,40}(?:verlängert|berechnet|abgebucht|kostenpflichtig|wird|geht)|(?:geht|wechselt|wird) (?:automatisch )?(?:in ein|in den|zu einem) (?:kostenpflichtige[nrm]?|bezahlte[nrm]?) (?:abo|tarif|vertrag|abonnement)' +
    '|(?:am |ab |nach )?tag \\d{1,2}\\b[^.!?]{0,40}(?:berechnet|abgebucht|belastet|zahlst|bezahl\\w*|kostenpflichtig)' +
    '|à (?:l\'issue|la fin|l\'expiration) de (?:la |votre |ta )?(?:période d\'essai|période gratuite|période promotionnelle|l\'essai|essai)[^.!?]{0,80}(?:factur|payant|prélev|débit|automatiquement|€|converti|reconduit)' +
    '|après (?:la |votre )?(?:période d\'essai|période gratuite|l\'essai)[^.!?]{0,80}(?:factur|payant|prélev|débit|automatiquement|€)' +
    // A trial timeline: "Day 7: your account is charged", "Dag 7: we schrijven ... af", "Jour 7 : ... débité"
    '|(?:on |from )?day \\d{1,2}\\b[^.!?]{0,40}(?:charged|billed|you pay|payment is taken)|(?:op |vanaf )?dag \\d{1,2}\\b[^.!?]{0,40}(?:betaal|aangerekend|afgeschreven|gefactureerd)|(?:au |dès le )?jour \\d{1,2}\\b[^.!?]{0,40}(?:débité|facturé|prélev)' +
    // Whatever the subject and the word order: something turns into a paid plan, or money is taken after so many days.
    '|(?<![a-z])(?:turns?|converts?|changes?|rolls?|switch(?:es)?|moves?|becomes?|continues?)(?![a-z])' + GAP(50) + '(?<![a-z])(?:paid|paying|full-price|chargeable) (?:[a-z-]+ ){0,2}(?:plan|subscription|membership|account|contract|version)' +
    '|(?<![a-z])(?:gaat|gaan|wordt|worden|loopt|verandert|schakelt)(?![a-z])' + GAP(60) + '(?<![a-z])(?:betaald|betaalde|betalend|betalende|gewoon|normaal) (?:[a-z]+ ){0,2}[a-z]*(?:abonnement|lidmaatschap|account|contract|formule|versie)|(?<![a-z])(?:loopt|lopen)(?![a-z])' + GAP(40) + ' door (?:tegen|aan|voor) [^.!?]{0,20}(?:prijs|tarief|€)' +
    '|(?<![a-zà-ÿ])(?:devien\\w+|passe(?:ra|nt)?|bascule(?:ra|nt)?|se transforme(?:ra)?|se convertit|(?:est|sera) (?:converti|transformé)e?)(?![a-zà-ÿ])' + GAP(50) + '(?:abonnement|formule|offre|compte|adhésion|version)(?: [a-zà-ÿ]+){0,2} payante?s?' +
    '|(?<![a-zäöüß])(?:geht|gehen|wechselt|wird|werden|wandelt)(?![a-zäöüß])' + GAP(60) + '(?<![a-zäöüß])(?:kostenpflichtige[nrms]?|bezahlte[nrms]?|zahlungspflichtige[nrms]?) (?:[a-zäöüß]+ ){0,1}[a-zäöüß]*(?:abo|abonnement|tarif|vertrag|mitgliedschaft|konto|version)(?![a-zäöüß])' +
    '|(?:charged|billed|debited)(?![a-z])' + GAP(40) + 'after (?:the |your )?(?:first )?\\d{1,2} days|after (?:the |your )?(?:first )?\\d{1,2} days(?![a-z])' + GAP(60) + '(?:charged|billed|debited)' +
    '|na (?:de |je |uw )?(?:eerste )?\\d{1,2} dagen(?![a-z])' + GAP(60) + '(?:afgeschreven|aangerekend|gefactureerd|in rekening gebracht)' +
    '|(?:prélevé|facturé|débité)e?s?(?![a-zà-ÿ])' + GAP(40) + 'après (?:les |vos )?(?:premiers )?\\d{1,2} (?:premiers )?jours|après (?:les |vos )?(?:premiers )?\\d{1,2} (?:premiers )?jours(?![a-z])' + GAP(60) + '(?:prélevé|facturé|débité)' +
    '|nach (?:den |deinen |ihren )?(?:ersten )?\\d{1,2} tagen(?![a-z])' + GAP(60) + '(?:abgebucht|berechnet|belastet|in rechnung gestellt)');
  // A trial that simply stops, or turns into something free, converts into nothing: said without a word about paying.
  const RE_TRIAL_STOPS = R('(?<![a-zà-ÿ])(?:stops?|ends?|expires?|closes?|pauses?|paused|eindigt|stopt|vervalt|verloopt|s\'arrête\\w*|prend fin|se termine\\w*|expire\\w*|endet|erlischt|läuft aus|pausiert)(?![a-zà-ÿ])|(?:free|gratis|gratuite?|kostenlose[nrms]?|kostenfreie[nrms]?) (?:[a-zà-ÿ]+ ){0,2}[a-zà-ÿ]*(?:account|plan|version|versie|formule|compte|konto|tarif|abo|abonnement)(?![a-zà-ÿ])', 'i');
  const RE_NOTHING_TAKEN = R('(?<![a-zà-ÿ])(?:nothing|niets|rien|nichts)(?: (?:is|will be|gets|wordt|n\'est|ne sera|n\'est jamais|wird|er|you|je|vous|du))* ?(?:charged|billed|debited|taken|afgeschreven|aangerekend|gefactureerd|prélevé|facturé|débité|abgebucht|berechnet|belastet)', 'i');
  const RE_PAYS = R('(?<![a-zà-ÿ])(?:charg|bill|debit|paid|€|£|betaal|betalend|aangerekend|afgeschreven|gefactureerd|payant|prélev|factur|débit|kostenpflichtig|bezahl|zahlst|abgebucht|berechnet|belastet|jahresabo|umgewandelt)', 'i');
  const RE_THEN_PRICE = R('(?:then|daarna|ensuite|puis|afterwards|after that|nadien|vervolgens|danach|anschließend|im anschluss|hiernach|später|dann|ab dem \\d{1,2}\\. (?:monat|jahr))[^.!?]{0,24}' + PRICE, 'i');
  const RE_CHANNEL = R(
    '(?:only|solely|exclusively|must)[^.!?]{0,30}(?:by (?:phone|telephone|post|mail|letter|registered (?:mail|letter|post)|fax)|in writing|in person|by calling)' +
    '|(?:cancel|terminat)\\w*[^.!?]{0,50}(?:by (?:phone|telephone|registered (?:mail|letter|post)|post|letter)|by calling|in writing|in person|call (?:us|our))' +
    '|(?:call|phone) (?:us |our [a-z]+ )?(?:on |at )?[^.!?]{0,25}to cancel' +
    '|(?:uitsluitend|enkel|alleen|slechts)[^.!?]{0,30}(?:telefonisch|per (?:aangetekende )?(?:brief|post)|per aangetekend schrijven|aangetekend|schriftelijk|in de winkel|per fax)' +
    '|(?:opzeg|beëindig|stopzet)\\w*[^.!?]{0,50}(?:telefonisch|per (?:aangetekende )?(?:brief|post)|aangetekend\\w*|schriftelijk)' +
    '|(?:uniquement|exclusivement|seulement)[^.!?]{0,30}(?:par (?:téléphone|courrier|lettre|voie postale|fax)|en (?:agence|magasin|boutique))' +
    '|(?:résili|annul)\\w*[^.!?]{0,50}(?:par (?:téléphone|courrier|lettre recommandée|voie postale)|lettre recommandée|en appelant)' +
    '|nur (?:telefonisch|schriftlich|per (?:post|brief))' +
    '|(?:ausschließlich|ausschliesslich|nur|lediglich|ausschl\\.)[^.!?]{0,30}(?:telefonisch|schriftlich|per (?:einschreiben|brief|post|fax)|persönlich|vor ort|in (?:der|unserer|einer) (?:filiale|geschäftsstelle|niederlassung)|im studio)' +
    '|(?:kündigung|kündigen|kündigt|kündigungen)\\w*[^.!?]{0,50}(?:telefonisch|schriftlich|per (?:einschreiben|brief|post|fax)|persönlich|vor ort|im studio|in der filiale|in schriftform)|(?:rufen sie uns an|ruf uns an|anrufen)[^.!?]{0,30}(?:kündig|beend)');
  const RE_LEGAL_NOTICE = R(L_ + '(?:leases?|rental|tenan\\w+|landlord|employment|employer|labou?r contract|huur\\w*|verhuur\\w*|arbeidsovereenkomst\\w*|arbeidscontract\\w*|dienstverband|werkgever|bail|locat(?:aire|ion)|contrat de (?:bail|travail)|employeur|miet\\w*|vermieter|arbeits(?:vertrag|verh[aä]ltnis)|arbeitgeber|pacht\\w*)' + E_, 'i');
  const RE_CHANNEL_ONLY = R(L_ + '(?:only|solely|exclusively|must|uitsluitend|enkel|alleen|slechts|uniquement|exclusivement|seulement|nur|ausschlie[sß]lich|lediglich|ausschl)' + E_, 'i');
  const RE_CHANNEL_ALSO = R(L_ + '(?:also|too|as well|alternatively|or (?:by|via|through)|if you (?:prefer|like|wish|want)|ook|eveneens|desgewenst|liever|als je wilt|als u wilt|indien gewenst|aussi|[eé]galement|si vous pr[eé]f[eé]rez|si vous le souhaitez|si vous voulez|auch|alternativ|wenn sie m[oö]chten|wenn sie es vorziehen|falls gew[uü]nscht|wahlweise|oder per)' + E_, 'i');
  // A control that ends the contract itself ("Cancel subscription", "Opzeggen", "Résilier", "Vertrag kündigen"); a bare "Cancel" or "Annuleren" may only close a dialog or a payment.
  const RE_END_CONTRACT = R(L_ + '(?:cancel (?:my |your |the )?(?:subscription|membership|plan|contract|account|renewal|booking)|unsubscribe|end (?:my |your )?(?:subscription|membership|contract)|opzeggen|(?:abonnement|lidmaatschap|contract|account) (?:op)?(?:zeggen|stopzetten|beëindigen)|stop(?:zetten)? (?:mijn |je |uw )?(?:abonnement|lidmaatschap)|uitschrijven|r[eé]sili\\w+|se d[eé]sabonner|d[eé]sabonn\\w+|annuler (?:mon |votre |l\'?)?(?:abonnement|adh[eé]sion|contrat)|k[uü]ndig\\w+|abo(?:nnement)? beenden|abbestellen|mitgliedschaft beenden)' + E_, 'i');
  // The page itself offers a way to cancel on screen: a cancel button or link, or "cancel online"
  function pageCancelsOnline(ctx) {
    if (ctx._cancelOnline !== undefined) return ctx._cancelOnline;
    ctx._cancelOnline = ctx.els.some(function (e) { return e.layer <= 1 && (e.role === 'button' || e.role === 'link') && e.text.length <= 60 && RE_END_CONTRACT.test(e.text) && !RE_CHANNEL.test(e.text); }) ||
      RE_ONLINE_CANCEL.test(ctx.main);
    return ctx._cancelOnline;
  }
  const RE_ONLINE_OK = R('online|in your account|account settings|\\bapp\\b|website|e-?mail|mijn account|je account|uw account|selfservice|en ligne|espace client|votre compte|ton compte|\\bchat\\b|kundenkonto|mein konto|in deinem konto|in ihrem konto|kündigungsbutton|kundenportal|kundenbereich|webseite', 'i');
  const RE_WRITTEN_EXCEPTION = R('(?:unless|except|tenzij|behalve|sauf|à moins|es sei denn|sofern nicht|soweit nicht|außer|ausser)[^.!?;]{0,50}(?:in writing|written|schriftelijk|par écrit|schriftlich|in schriftform)|(?:in writing|schriftelijk|par écrit|schriftlich)[^.!?;]{0,20}(?:otherwise|anders|autrement|anderweitig|abweichend)', 'i');
  const RE_ONLINE_DENIED = R('(?:not|niet|pas|geen|cannot|can\'t|kan niet|ne peut pas|impossible|nicht|kein\\w*|unmöglich)[^.!?]{0,25}(?:online|en ligne|e-?mail|\\bapp\\b|website|site|webseite|internet)', 'i');
  const RE_PRICE_CHANGE = R(
    '(?:price|fee|rate)s? (?:may|can|will|is subject to|are subject to)[^.!?]{0,30}(?:change|increase|rise|adjust)|(?:may|can|reserves? the right to) (?:change|increase|adjust|modify)[^.!?]{0,30}(?:price|fee|rate|tariff)' +
    '|(?:prijs|tarief|prijzen|tarieven)[^.!?]{0,40}(?:wijzigen|verhogen|aanpassen|stijg\\w+|geïndexeerd|indexering)|(?:prix|tarifs?)[^.!?]{0,40}(?:modifi\\w+|augment\\w+|révis\\w+|évoluer|indexé\\w*)' +
    '|(?:preise?|gebühren|entgelte|tarife|beiträge)[^.!?]{0,40}(?:ändern|erhöhen|anpassen|steigen|erhöht|angepasst|geändert|indexiert)|(?:preisanpassung|preiserhöhung|preisänderung|entgeltanpassung)|(?:behalten (?:wir )?uns vor|vorbehalten|berechtigt)[^.!?]{0,60}(?:preise?|beiträge|entgelte|gebühren)[^.!?]{0,30}(?:zu )?(?:ändern|erhöhen|anpassen)');
  const RE_ONLINE_CANCEL = R(
    '(?:cancel|opzeg|stopzet|beëindig|résili|annul|kündig)\\w*[^.!?]{0,60}(?:im (?:kundenkonto|kundenbereich|konto)|in (?:deinem|ihrem|deinen|ihren) (?:konto|account|einstellungen|profil)|per (?:e-?mail|app)|über (?:die|unsere|deine|ihre) (?:app|website|webseite)|mit (?:einem|2|zwei|1|ein) klicks?|kündigungsbutton|online|in (?:your|the) (?:account|app|settings)|account settings|via (?:je|uw|mijn|de|onze) (?:account|app|profiel|website|selfservice|instellingen)|mijn account|in je account|en ligne|dans (?:votre|ton) (?:compte|espace|profil)|espace client|depuis (?:votre|ton) (?:compte|espace)|(?:per|by|par) e-?mail|in (?:één|1|one|two|2) (?:klik|click)s?|via (?:your |the |my )?(?:[a-z]+ )?account)');

  // ------------------------------------------------------------------------------------------------------------
  // Truth-gap CLAIMS (reassurance found on the page itself)
  // ------------------------------------------------------------------------------------------------------------
  const CLAIMS = [
    { type: 'cancel_anytime', re: R(
      'cancel(?:l?ation)? (?:at )?any ?time|(?:gemakkelijk|makkelijk|eenvoudig|simpel)(?: weg)? (?:op)?zeg(?:baar|gen)|(?:op)?zegbaar zonder gedoe|facilement résili\\w+|résili\\w+ facilement|(?:einfach|leicht) künd(?:bar|igen)|cancel whenever(?: you (?:want|like))?|cancel in (?:one|1|a|two|2) clicks?|stop (?:at )?any ?time|easy to cancel|cancel (?:your membership )?without (?:fees|penalt)' +
      '|(?:op elk(?:e)? (?:moment|ogenblik)|op ieder moment|altijd|dagelijks|maandelijks|per maand|wanneer je (?:maar )?wil(?:t)?|steeds|gratis|kosteloos) (?:op)?zeg(?:baar|gen)' +
      '|(?:op)?zeg(?:baar|gen) (?:kan |mogelijk )?(?:op elk(?:e)? (?:moment|ogenblik)|op ieder moment|wanneer je (?:maar )?wil(?:t)?|altijd|maandelijks|per maand)|stop(?:pen)? wanneer je (?:maar )?wil(?:t)?' +
      '|(?:résili(?:able|ez|er|ation)|annul(?:able|ez|er|ation)|arrêt(?:ez|er)) (?:possible )?(?:à tout moment|à tout instant|quand (?:vous voulez|tu veux)|en (?:un|1) clic)|à tout moment[^.!?]{0,20}résili\\w+' +
      '|jederzeit künd(?:bar|igen)' +
      '|(?:jederzeit|täglich|monatlich|flexibel|ohne frist|kostenlos|kostenfrei|problemlos|einfach|sofort)(?: [a-zäöüß]+){0,2} künd(?:bar|igen|ig)' +
      '|künd(?:bar|ige|igen|ig)(?: [a-zäöüß]+){0,2} (?:jederzeit|täglich|monatlich|wann (?:du|immer du|sie) (?:willst|möchtest|wollen|möchten)|zu jedem zeitpunkt|ohne frist|flexibel)' +
      '|(?:kündige|kündigen|stoppe|stoppen|beende|beenden|pausiere|pausieren|wechsle|wechseln|geh|aussteigen|austreten|abbestellen)(?: [a-zäöüß]+){0,2} (?:jederzeit|wann (?:du|immer du|sie) (?:willst|möchtest|wollen|möchten)|wann immer (?:du|sie) (?:willst|möchtest|wollen|möchten)|zu jedem zeitpunkt|täglich|ohne grund)|jederzeit (?:aussteigen|beenden|pausieren|stoppen|kündigen|wechseln|abbestellen|verlassen)' +
      '|(?:keine|ohne) kündigungsfrist' +
      // Families, so a paraphrase means what the phrase it paraphrases means: a verb of leaving + "whenever / at any
      // moment", in either order ("Quit whenever you like", "Stop wanneer je wilt", "à tout moment, sans frais").
      '|(?:cancel|quit|stop|leave|end|pause|exit|unsubscribe)(?:l?ing)?(?: [a-z]+){0,2} (?:whenever(?: you (?:want|like|wish|choose|please))?|any ?time|at any (?:time|moment)|when(?:ever)? you (?:want|like|wish|choose)|at will)' +
      '|free to (?:cancel|leave|quit|go|stop)|(?:no|zero) questions asked' +
      '|(?:stop|stoppen|opzeggen|opzegbaar|annuleren|weggaan|beëindigen|eruit)(?: [a-zé]+){0,2} (?:wanneer (?:je|u) (?:maar )?wil(?:t)?|wanneer het (?:je|u) uitkomt|op (?:elk|ieder) (?:moment|ogenblik))' +
      '|(?:altijd|op elk moment|wanneer je (?:maar )?wil(?:t)?) (?:stoppen|opzeggen|annuleren|eruit)' +
      '|(?:arrête[rz]?|annule[rz]?|résilie[rz]?|quitte[rz]?|part(?:ez|ir)|stoppe[rz]?)(?: [a-zé\']+){0,2} (?:quand (?:vous (?:le )?(?:voulez|souhaitez)|tu (?:le )?veux|bon (?:vous|te) semble)|à tout (?:moment|instant)|n\'importe quand)') },
    { type: 'no_commitment', re: R(
      'no (?:commitment|strings(?: attached)?|contract|obligation|lock-?in|ties)|commitment[- ]free' +
      '|geen (?:verplichting(?:en)?|contract|vaste looptijd|bindende? looptijd|binding)|nergens aan vast|zonder (?:verplichting(?:en)?|contract|vaste looptijd|binding)|vrijblijvend' +
      '|sans (?:engagement|obligation|contrat)|aucun engagement|ohne (?:vertragsbindung|verpflichtung)|unverbindlich(?!e[rnms]? (?:preisempfehlung|verkaufspreis|empfehlung))' +
      '|ohne (?:bindung|mindestlaufzeit|vertragslaufzeit|laufzeit|vertrag|abo|langfristige bindung)|keine (?:mindestlaufzeit|vertragslaufzeit|bindung|vertragsbindung|verpflichtung|langfristige bindung|feste laufzeit)|kein (?:vertrag|abo|abonnement)|nicht (?:vertraglich )?gebunden|ohne risiko' +
      '|not (?:tied|locked) (?:in|down)|no (?:long[- ]term |minimum )?(?:commitments?|contracts?)\\b|no minimum (?:term|period)|without (?:a |any )?(?:commitment|contract|lock-?in)' +
      '|(?:geen|zonder) (?:lange |minimale )?(?:verbintenis|looptijd|minimumduur|binding)|nergens aan gebonden' +
      '|sans (?:durée|période) (?:minimale|minimum|d\'engagement)|libre de (?:partir|résilier)|engagement zéro|zéro engagement') },
    { type: 'no_fees', re: R(
      'no (?:hidden |extra |additional |cancell?ation |sign-?up |joining |set-?up )?(?:fees|costs|charges|penalt(?:y|ies))|without (?:any )?(?:hidden |extra |additional )?(?:fees|costs|charges|penalt(?:y|ies))' +
      '|geen (?:extra |verborgen |bijkomende |verrassende )?(?:opzeg|instap|inschrijf|administratie)?kosten|zonder (?:extra |verborgen |bijkomende )?kosten' +
      '|sans (?:aucun )?frais(?: cachés| supplémentaires)?|aucuns? frais|pas de frais|keine (?:versteckten )?(?:kosten|gebühren)' +
      '|ohne (?:versteckte |zusätzliche |weitere |extra )?(?:kosten|gebühren)|keine (?:zusätzlichen|weiteren|extra|versteckten|zusatz)\\w* ?(?:kosten|gebühren)|keine (?:anmelde|aufnahme|einrichtungs|aktivierungs|kündigungs|bearbeitungs|service|grund|abschluss)?(?:gebühr|gebühren|kosten)|keine (?:zusatz|neben)kosten') },
    { type: 'free', re: R('\\bfree\\b(?! of charge)|\\bgratis\\b|\\bgratuit(?:e|s|ement)?|for € ?0(?![.,]?\\d)|voor € ?0(?![.,]?\\d)|pour 0 ?€|\\bkostenlos(?:e[nrms]?)?(?![a-zäöü])|\\bkostenfrei(?:e[nrms]?)?(?![a-zäöü])|für 0 ?€|umsonst') },
    { type: 'fixed_price', re: R(
      'price (?:guarantee|lock|for life)|fixed price|same price forever|prijsgarantie|vaste prijs|prijs blijft (?:gelijk|hetzelfde)|prix (?:garanti|fixe|bloqué)|tarif (?:garanti|fixe|bloqué)|garanti à vie|preisgarantie|festpreis|fester preis|preis (?:bleibt|bleibt garantiert|bleibt für immer) (?:gleich|stabil|fest)|garantierter preis|preis für immer|dauerhaft gleicher preis|keine preiserhöhung|ohne preiserhöhung') },
    { type: 'one_time', re: R('one-?time|one-?off|no subscription|eenmalige?(?![a-z])|geen abonnement|paiement unique|frais uniques?|une seule fois|sans abonnement|achat unique|einmalig|einmalzahlung|einmalbetrag|einmalkauf|kein abo|ohne abo|kein abonnement|ohne abonnement|nur einmal (?:zahlen|bezahlen)') }
  ];
  const RE_TRIALISH = R('trial|\\btry\\b|proef|probeer|essai|essaye|\\d+ ?(?:days?|dagen|jours|weeks?|weken|semaines?|months?|maand(?:en)?|mois|tage?|wochen?|monate?)|\\btest(?:en|phase|monat|woche|zeitraum|abo)?\\b|\\bprobe|probier|schnupper', 'i');
  // "Cancel any time after the minimum term" is a disclosure, not a reassurance.
  const RE_QUALIFIED = R('after (?:the |your )?(?:minimum|initial|first)|effective after|thereafter|daarna|na afloop|na de (?:eerste|minimale)|après (?:la|les|le) (?:période|durée|premi)|ensuite|à l\'issue|danach|nach (?:der|ablauf der|dem ende der|dem ablauf der) (?:mindest\\w*|erst\\w*|ersten)|nach (?:ablauf|ende)|anschließend|ab dem \\d{1,2}\\. monat|nach \\d{1,2} monaten', 'i');
  // Which fact kinds contradict which claim. An asterisked claim is contradicted by any fact in its footnote.
  const CONTRADICTS = {
    cancel_anytime: ['min_term', 'cancel_fee', 'cancel_channel', 'notice_period', 'auto_renew'],
    no_commitment: ['min_term', 'cancel_fee', 'auto_renew', 'free_trial_converts'],
    no_fees: ['cancel_fee', 'hidden_fee', 'notice_period'],
    free: ['free_trial_converts', 'min_term'],
    fixed_price: ['price_change'],
    one_time: ['auto_renew', 'free_trial_converts', 'min_term']
  };

  // ------------------------------------------------------------------------------------------------------------
  // P6  Loops with no off switch
  // ------------------------------------------------------------------------------------------------------------
  const RE_STREAK = R('streak|\\d+[- ]dagen[- ]?reeks|dagenreeks|reeks van \\d+|je reeks|série de \\d+ jours|\\d+ jours d\'affilée|ta série|votre série|\\d+[- ]tage[- ]?serie|tagesserie|serie von \\d+ tagen|(?:deine|dein|ihre) (?:serie|streak)|\\d+ tage in folge');
  const RE_STREAK_1 = new RegExp(RE_STREAK.source, 'i');
  const RE_STREAK_LOSS = R('los(?:e|ing|t)\\b|break|broken|about to|ends? (?:in|at|tonight|today)|keep (?:it|your streak) (?:alive|going)|save your|expires?|at risk|verlies|kwijt|verbreek|verbroken|breekt|gaat verloren|red je|loopt af|in gevaar|\\bperd|bris|sauve|ne casse pas|se termine|en danger|verlier\\w*|verlust|verloren|reißt ab|reisst ab|abreißen|endet (?:in|heute|bald)|rette|gefährdet|läuft ab|unterbrech\\w*|brich nicht|geht verloren|motivat\\w+|gemotiveerd|motiv[ée]\\w*|motiviert', 'i');
  const RE_AUTOPLAY = R(
    'next (?:episode|video|chapter) (?:starts |plays |begins )?in \\d+|up next in \\d+|playing next|autoplay(?:ing)?(?: is)? on|auto-?play' +
    '|plays? automatically|play(?:s|ing)? next automatically|volgende (?:aflevering|video) (?:start |begint )?(?:over|in) \\d+|automatisch afspelen|speelt automatisch|automatisch afgespeeld' +
    '|(?:se lance|démarre|se lit|se lancent|démarrent) automatiquement' +
    '|(?:épisode|vidéo) suivante? dans \\d+|prochain épisode dans \\d+|lecture automatique|nächste (?:folge|episode|video|staffel) (?:startet |beginnt |läuft |spielt )?(?:in|nach) \\d+|als nächstes in \\d+|(?:startet|spielt|läuft)(?: [a-zäöü]+)? automatisch(?: ab| weiter| los)?|automatische wiedergabe|automatisch(?:es)? abspielen|wiedergabe startet automatisch|nächstes video startet');
  const RE_MEDIA_WORD = R('play|watch|stream|video|vidéo|episode|épisode|aflevering|folge|staffel|season|saison|seizoen|\\bfilm|movie|music|musique|muziek|musik|audio|podcast|\\bclip|wiedergabe|afspel|abspiel|regarder|bekijk|ansehen|anschauen|écout|luister|anhören|\\btrailer', 'i');
  const RE_AUTOPLAY_WORD = R('auto-?play|automatisch afspelen|lecture automatique|next episode|volgende aflevering|épisode suivant|automatische wiedergabe|automatisch abspielen|nächste folge|nächstes video|nächste episode', 'i');
  // A plain button that states its own switch ("Autoplay is on"): it is a switch too, so it gets the same mild note or silence as a checked box.
  const RE_AUTOPLAY_ON = R('\\bis on\\b|staat aan|\\bist an\\b|ist aktiviert|activée?|\\b(?:aan|on)$', 'i');
  const RE_AUTOPLAY_OFF = R('\\bis off\\b|staat uit|\\bist aus\\b|ist deaktiviert|désactivée?|\\b(?:uit|off)$', 'i');
  // A switch or a sentence that says the feature is off ("Automatische Wiedergabe ist ausgeschaltet", "autoplay: turned off", "uitgeschakeld", "désactivée").
  const RE_AUTOPLAY_OFF_AFTER = R('^[\\s:.,(\\-–]{0,4}(?:(?:is|are|ist|sind|est|zijn|staat|steht|was|wird|werden|reste|blijft|bleibt)\\s+)?(?:(?:currently|momenteel|derzeit|actuellement|standaard|standardmäßig|par défaut|by default|nu|nun|jetzt|maintenant|now)\\s+)?(?:off\\b|turned off|switched off|disabled|inactive|not active|aus\\b|ausgeschaltet|ausgestellt|abgeschaltet|deaktiviert|ausgesch|nicht aktiv|inaktiv|uit\\b|uitgeschakeld|uitgezet|uitgeschakeld|niet actief|inactief|d[eé]sactiv[eé]\\w*|inactif|inactive|coup[eé]e?\\b|d[eé]sactive)', 'i');
  // One clip that starts by itself ("This video plays automatically") is not autoplay: nothing follows it. Autoplay is the next episode, item or feed playing on.
  const RE_AUTOPLAY_SINGLE = R('^(?:plays? automatically|speelt automatisch(?: af)?|automatisch afgespeeld|(?:se lance|d[eé]marre|se lit|se lancent|d[eé]marrent) automatiquement|(?:startet|spielt|l[aä]uft)(?: [a-zäöü]+)? automatisch(?: ab| weiter| los)?)$', 'i');
  const RE_NEXT_ITEM = R(L_ + '(?:next|following|up next|then|afterwards?|after (?:it|this|that|which)|playlist|queue|feed|scroll\\w*|series|related|more videos|volgende|daarna|vervolgens|reeks|suivante?s?|prochains?|ensuite|ensuite|apr[eè]s|n[aä]chste\\w*|folgende\\w*|anschlie[sß]end|danach|weitere?\\w*|[aä]hnliche\\w*|andere\\w*|autres|meer|more)' + E_, 'i');
  const RE_STOP_CTL = R(L_ + '(?:pause|paused|pauze|pauzeer|pauzeren|stop|stoppen|stopp|arr[eê]t(?:er)?|mettre en pause|anhalten|pausieren|unterbrechen|mute|dempen|muet|stumm)' + E_, 'i');
  // "Cancel autoplay" on an end screen: the viewer can stop it, so the words about it are not a loop on their own.
  const RE_AUTOPLAY_CANCEL = R('cancel autoplay|annuler la lecture automatique|automatisch afspelen annuleren|autoplay abbrechen', 'i');
  // "Always on" alone is often a label (a 24/7 stream tag, a service that never goes down). It only counts as a
  // missing off switch when it sits next to the loop feature it describes (autoplay, reminders, notifications, streaks).
  const RE_ALWAYS_ON = R('always on|altijd aan|toujours activée?s?|immer (?:an|aktiv|eingeschaltet)|dauerhaft aktiv|stets aktiv', 'gi');
  const RE_LOOP_FEATURE = R('auto-?play|autoplay|next (?:episode|video)|remind|notification|streak|voice|sound|herinnering|melding|reeks|automatisch afspelen|stem\\b|geluid|rappel|série|lecture automatique|voix|\\bson\\b|automatische wiedergabe|nächste folge|erinnerung|benachrichtigung|serie\\b|stimme|\\bton\\b|geräusch|push|meldung', 'i');
  const RE_NO_OFF = R('(?:can\'t|cannot|can not|kan niet|kunnen niet|ne peut pas|ne peuvent pas|impossible de) (?:be |worden |être )?(?:turn(?:ed)? off|disabled?|switch(?:ed)? off|paused|uitgeschakeld|uitgezet|gepauzeerd|désactiv\\w+|mise? en pause)|(?:kann|können|lässt sich|lassen sich) (?:nicht|nie)[^.!?]{0,20}(?:ausgeschaltet|deaktiviert|abgeschaltet|abgestellt|pausiert|ausschalten|deaktivieren|abschalten|abstellen|pausieren)|(?:nicht|nie) (?:ausschaltbar|deaktivierbar|abschaltbar|abstellbar)');
  const RE_DAILY = R('daily (?:reward|bonus|login|gift|chest)|come back (?:tomorrow|in \\d+)|dagelijkse (?:beloning|bonus)|kom morgen terug|récompense quotidienne|reviens demain|bonus quotidien|tägliche[rn]? (?:belohnung|bonus|login|geschenk|truhe|prämie)|komm morgen wieder|kommen sie morgen wieder|belohnung(?:en)? (?:täglich|jeden tag)');
  const RE_INFINITE = R('infinite (?:scroll|feed)|endless (?:feed|scroll)|eindeloze? (?:feed|scrollen)|oneindige? (?:feed|scrollen)|défilement infini|fil infini|endlos(?:e[rn]?)? (?:feed|scrollen|scroll)|unendliche[rn]? (?:feed|scrollen|scroll)|endlos-?scroll');
  const RE_WAITING = R('(?:is|are) waiting for you|misses you|wacht op je|mist je|t\'attend|vous attend|wartet (?:schon )?auf (?:dich|sie)|vermisst dich');

  // ------------------------------------------------------------------------------------------------------------
  // P7  Who are you talking to?
  // ------------------------------------------------------------------------------------------------------------
  // Case matters here: "Coach Sam" is a persona, "coach Memories" is two menu labels that happen to touch.
  const ROLE_C = '(?:Coach|Advis[oe]r|Agent|Assistant|Expert|Adviseur|Begeleider|Conseill(?:er|ère)|Therapist|Mentor|Specialist|Consulent|Berater(?:in)?|Betreuer(?:in)?|Assistent(?:in)?|Expert(?:e|in)|Begleiter(?:in)?|Spezialist(?:in)?|Therapeut(?:in)?|Mentor(?:in)?|Kundenberater(?:in)?)';
  const ROLE_L = '(?:coach|advis[oe]r|agent|assistant|expert|adviseur|begeleider|conseill(?:er|ère)|therapist|mentor|specialist|consulent|berater(?:in)?|betreuer(?:in)?|assistent(?:in)?|expert(?:e|in)|begleiter(?:in)?|spezialist(?:in)?|therapeut(?:in)?|mentor(?:in)?|kundenberater(?:in)?)';
  const ROLE = '(?:' + ROLE_C + '|' + ROLE_L + ')';
  const OWNER = '(?:[Yy]our|[Jj]e|[Jj]ouw|[Uu]w|[Vv]otre|[Tt]on|[Tt]a|[Oo]ur|[Oo]nze|[Nn]otre|[Dd]ein(?:e[nrms]?)?|[Ii]hr(?:e[nrms]?)?|[Uu]nser(?:e[nrms]?)?|[Mm]ein(?:e[nrms]?)?)';
  const NAME = '([A-Z][a-zà-ÿ]{2,11})';
  const RE_PERSONA = [
    R('(?:' + ROLE_C + '|' + OWNER + ' (?:[a-zé]+ )?' + ROLE_L + ') ' + NAME + '(?![a-zà-ÿ])', 'g'),
    R(NAME + ',? (?:is |ist )?' + OWNER + ' (?:[a-zéäöü]+ ){0,2}?' + ROLE_L, 'g'),
    R(NAME + ' ?[·|,–—-] ?(?:[A-Za-zé]+ ){0,2}?' + ROLE + '(?![a-zà-ÿ])', 'g'),
    R(NAME + ' (?:is typing|is online|is aan het typen|is nu online|écrit|est en ligne|replies|antwoordt|répond|schreibt gerade|tippt(?: gerade)?|ist (?:gerade |jetzt )?online|antwortet(?: gleich)?)', 'g'),
    R('(?:[Cc]hat(?:ten)? (?:with|met)|[Tt]alk (?:to|with)|[Pp]raat met|[Vv]raag het aan|[Dd]iscute[rz]? avec|[Pp]arle[rz]? (?:à|avec)|[Cc]hatte (?:jetzt |gleich )?mit|[Ss]chreibe? (?:jetzt )?(?:mit|an)|[Ss]prich (?:jetzt )?(?:mit|zu)|[Ss]prechen Sie (?:jetzt )?mit) ' + NAME + '(?![a-zà-ÿ])', 'g')
  ];
  const NOT_A_NAME = /^(?:Factory|Builder|Studio|Platform|Marketplace|Engine|Space|Hub|Store|Lab|Labs|Cloud|Tools|Workspace|Portal|Center|Centre|Network|Program|Programme|Podcast|Series|Framework|Kit|Manager|Console|Suite|Our|The|Your|You|Now|Pro|Plus|Premium|Support|Team|Mode|Live|Online|Chat|Help|Us|Onze|Een|Uw|Notre|Votre|Une|Les|Des|Nos|Unser|Unsere|Dein|Deine|Ihr|Ihre|Das|Der|Die|Ein|Eine|Jetzt|Hilfe|Kunden|Service|Kundenservice|Anmelden|Kontakt|Tipps|Login|Suche|Mehr|Alle|Info|Infos|Preise|Produkte|Mein|Meine|Team|Zum|Zur|Und|Oder)$/;
  const RE_HUMAN_CLAIM = R('real (?:person|human|people|coach)|human (?:coach|agent|expert|support|advis[oe]r)|echte? (?:mens|persoon|coach|medewerker|mensen)|menselijke? (?:coach|medewerker|adviseur)|vrai(?:e|s|es)? (?:personnes?|conseill\\w+|coach)|un humain|not a (?:ro)?bot|geen (?:ro)?bot|pas un robot|echte[nrms]? (?:mensch(?:en)?|person|berater\\w*|mitarbeiter\\w*|experten?|coach)|menschliche[nrm]? (?:berater\\w*|mitarbeiter\\w*|experte[n]?|unterstützung|support|coach)|kein(?:e)? (?:ro)?bot|kein roboter');
  const RE_HUMAN_CLAIM_1 = new RegExp(RE_HUMAN_CLAIM.source, 'i');
  const RE_DISCLAIM = R('not (?:affiliated|associated|connected) with|independent (?:online )?service|niet verbonden (?:aan|met)|onafhankelijke (?:online )?dienst|n\'est pas (?:affilié|lié|associé)|service indépendant|sans lien avec|nicht (?:verbunden|verknüpft|offiziell|zugehörig|affiliiert)[^.!?]{0,15}(?:mit|zu)|steht? in keiner verbindung|keine (?:offizielle )?verbindung zu|unabhängige[rs]? (?:online-?)?(?:dienst|service|dienstleister|plattform)');
  const RE_AI_CASED = /\bAI\b|\bA\.I\.|\bIA\b|\bKI\b/g;   // case-sensitive: French "j'ai" is not a disclosure
  const RE_AI_WORDS = R('artificial intelligence|chat ?bot|\\bbot\\b|virtual (?:assistant|agent|coach)|automated|language model|generated by (?:a |an )?(?:model|computer|machine)|not a (?:real )?(?:person|human)' +
    '|kunstmatige intelligentie|virtuele (?:assistent|medewerker|coach)|digitale (?:service)?(?:medewerker|assistent|coach)|geautomatiseerd|geen (?:echte )?(?:mens|persoon)|taalmodel|computergestuurd' +
    '|intelligence artificielle|assistante? virtuelle?|automatisé\\w*|\\brobot\\b|pas (?:une|un) (?:vraie? )?(?:personne|humain)|modèle de langage' +
    '|künstliche intelligenz|chat-?bot|virtuelle[rn]? (?:assistent\\w*|berater\\w*|mitarbeiter\\w*|coach)|digitale[rn]? (?:assistent\\w*|berater\\w*|mitarbeiter\\w*)|automatisiert\\w*|sprachmodell|\\bki-?(?:gestützt\\w*|generiert\\w*|assistent\\w*|chat\\w*|modell|basiert\\w*)|computergeneriert|kein(?:e|en)?[nr]? (?:echte[nr]? )?(?:mensch|person)|von einer ki|maschinell');
  const RE_BOT_CUE = R('24/7|24 ?h(?:ours)?(?: a day|/24)|instant(?:ly)?|always (?:here|available|online|awake)|never sleeps|altijd (?:beschikbaar|online|wakker|bereikbaar)|antwoordt (?:direct|meteen|binnen seconden)|dag en nacht|toujours (?:disponible|là|en ligne)|répond (?:instantanément|immédiatement)|jour et nuit|is typing|aan het typen|rund um die uhr|immer (?:für dich |für sie )?(?:da|erreichbar|verfügbar|online)|antwortet (?:sofort|direkt|innerhalb von sekunden|in sekunden)|schreibt gerade|tippt|sofortige antwort|tag und nacht', 'i');
  const RE_HELP_LINK = R('^(?:contact(?:e[rz])?(?: us| ons| opnemen| nous)?|klantenservice|klantendienst|customer service|support|help|hulp|aide|service client(?:s|èle)?|kontakt|kundenservice|kundendienst|hilfe|kundenbetreuung|service|hilfe (?:&|und) kontakt|kontaktiere uns|kontakt aufnehmen|ansprechpartner)$', 'i');
  const RE_OTHER_AUDIENCE = R('partners?|zakelijk|business|professionals?|merchants?|verkopers|vendeurs|sellers?|pers|press|presse|investors?|beleggers|geschäftskunden|firmenkunden|unternehmen|händler|verkäufer|b2b|lieferanten|investoren', 'i');
  const RE_OPEN_PHONE = /(?:\+|\b00)\d[\d\s().\/-]{7,}\d|\b0\d{2,4}[\s.\/-]?\d{2,4}[\s.\/-]?\d{2,4}(?:[\s.\/-]?\d{2,4})?\b|\b\d{3,4}[\s.-]\d{3}[\s.-]\d{3,4}\b/;
  const RE_OPEN_MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  const RE_OPEN_CALL = R(L_ + '(?:(?:call|phone|ring|bel|mail|e-?mail|email|write to|chat with|schrijf|appelez|t[eé]l[eé]phonez|[eé]crivez|rufen sie|rufe|schreiben sie|schreib)\\s+(?:us|ons|nous|uns)|everyone can (?:call|phone|reach|mail)|iedereen kan (?:ons )?(?:bellen|mailen)|tout le monde peut (?:nous )?(?:appeler|joindre)|jeder kann (?:uns )?(?:anrufen|erreichen)|(?:telephone|phone|telefoon|t[eé]l[eé]phone|telefon|hotline) (?:support|ondersteuning|service|assistance|hilfe)(?: is| est| ist)? (?:open|ouvert|offen|available|beschikbaar|disponible|verf[uü]gbar)|bereikbaar op|joignable au|erreichbar unter)' + E_, 'i');
  // Text of the page outside the hit's own sentence: does it give a way to reach a person that needs no login?
  function openContact(ctx, h) {
    const t = h.corpus.text, lo = h.lo, hi = h.hi;
    const s = sentenceAt(t, h.index, h.end, lo, hi, 200);
    const rest = t.slice(lo, s.start) + '\n' + t.slice(s.end, hi);
    return RE_OPEN_PHONE.test(rest) || RE_OPEN_MAIL.test(rest) || RE_OPEN_CALL.test(rest);
  }
  const RE_CONTACT_GATED = R(
    '(?:log ?in|sign ?in|inloggen|aanmelden|meld je aan|connectez-vous|identifiez-vous|se connecter)(?: first| eerst| d\'abord)? (?:to|om|voor|pour|afin d[e\']) ?[^.!?]{0,40}(?:contact|support|help|klantenservice|klantendienst|hulp|assistance|service client|aide|joindre|chatten)' +
    '|(?:contact|support|klantenservice|klantendienst|service client|assistance|customer service)[^.!?]{0,60}(?:only|alleen|enkel|uniquement|réservée?|requires?|vereist|nécessite)[^.!?]{0,30}(?:log ?in|sign ?in|logging in|inloggen|aanmelden|ingelogd|members|leden|connexion|connectés?|abonnés)' +
    '|(?:einloggen|anmelden|login|melde dich an|melden sie sich an|logge dich ein|loggen sie sich ein)(?: zuerst| vorher| erst)?[^.!?]{0,15}(?:um|für|damit|zu)[^.!?]{0,40}(?:kontakt|support|hilfe|kundenservice|kundendienst|unterstützung|chat|ansprechpartner|erreichen)' +
    '|(?:kontakt|support|kundenservice|kundendienst|hilfe|chat)[^.!?]{0,60}(?:nur|ausschließlich|erst|lediglich|setzt voraus|erfordert|erfordern)[^.!?]{0,30}(?:anmeldung|login|einloggen|angemeldet|eingeloggt|registrier\\w*|kunden|mitglieder|nach (?:der |dem )?(?:anmeldung|login|registrierung)|kundenkonto)');

  // ------------------------------------------------------------------------------------------------------------
  // Safety: payment demands under threat, impersonation, secrecy
  // ------------------------------------------------------------------------------------------------------------
  // (the verbs and the words behind an amount share one copy of PRICE each: a pattern over 20 KB is no longer optimised by the regex engine)
  const RE_PAY_DEMAND = R(
    '\\b(?:pay|betaal|betalen|payez|payer|régler|réglez|voldoe|settle|zahle|zahlen|zahlt|bezahle|bezahlen|begleiche|begleichen|überweise|überweisen|entrichte|entrichten)\\b[^.!?]{0,40}?' + PRICE +
    '|' + PRICE + '[^.!?]{0,30}(?:to pay|te betalen|à payer|\\bdue\\b|outstanding|openstaand|verschuldigd|impayé|zu zahlen|zahlbar|fällig|nachzuzahlen|zu begleichen|zu entrichten|ausstehend)' +
    '|(?:outstanding|unpaid|openstaande?|onbetaalde?|impayée?s?) (?:fee|amount|balance|bedrag|kosten|saldo|rekening|montant|frais|solde)' +
    '|(?:customs|import|redelivery|release|clearance|douane|invoer|herbezorg|herlevering|vrijgave|inklarings)[ -]?(?:fees?|duty|duties|charges?|kosten|rechten|vergoeding)' +
    '|frais (?:de |d\')(?:douane|dédouanement|réexpédition|relivraison|livraison supplémentaires?)' +
    '|(?:ausstehende[rn]?|offene[rn]?|unbezahlte[rn]?|fällige[rn]?) (?:betrag|gebühr|gebühren|rechnung|saldo|forderung|zahlung|kosten|summe)|(?:zoll|einfuhr|nachporto|nachgebühr|lager|rücksende|neuzustell|erneute zustell|freigabe|verzollungs|zustell)[- ]?(?:gebühr\\w*|kosten|abgabe\\w*|entgelt|porto)|nachporto|zollgebühr');
  const RE_DEADLINE = R(
    '(?:within|in the next|binnen|dans les?|sous|endéans|innerhalb(?: von| der nächsten| der kommenden)?|in den (?:nächsten|kommenden)) (?:de |les |the )?(\\d{1,3}) ?(min(?:utes?|uten)?|hours?|h|uur|u|heures?|days?|dagen|dag|jours?|stunden?|std|tage[n]?|werktage[n]?)(?![a-z])' +
    '|\\b(?:immediately|right away|urgently|onmiddellijk|dringend|meteen betalen|immédiatement|de toute urgence|sans délai|sofort|unverzüglich|umgehend|schnellstmöglich)' +
    '|(?:before|vóór|voor|avant|bis|vor|spätestens bis) (?:midnight|middernacht|minuit|mitternacht|\\d{1,2}[:.h]\\d{2}(?: uhr)?|\\d{1,2} uhr)|(?:today|vandaag|aujourd\'hui|heute|noch heute)[^.!?]{0,40}\\b(?:or|of|anders|sinon|ou|oder|sonst|andernfalls|ansonsten)\\b');
  const RE_THREAT = R(
    '(?:returned|sent back|destroyed|blocked|suspended|deactivated|locked|frozen|teruggestuurd|retour gestuurd|geretourneerd|vernietigd|geblokkeerd|opgeschort|gedeactiveerd|bevroren|retourné|renvoyé|détruit|bloqué|suspendu|désactivé|gelé)' +
    '|(?:extra|additional|bijkomende|supplémentaires?) (?:costs|fees|kosten|boete|frais)|\\ba fine\\b|\\bfined\\b|\\bpenalty\\b|\\bboete\\b|\\bamende\\b|legal action|juridische stappen|deurwaarder|incasso|huissier|poursuites|recouvrement' +
    '|(?:zurückgesendet|zurückgeschickt|vernichtet|gesperrt|blockiert|deaktiviert|eingefroren|gelöscht|retourniert|stillgelegt|suspendiert|eingeschränkt)|(?:zusätzliche|weitere|extra) (?:kosten|gebühren|mahngebühren)|mahngebühr\\w*|\\bbußgeld\\b|\\bstrafe\\b|\\bgeldstrafe\\b|\\binkasso\\b|rechtliche (?:schritte|konsequenzen|maßnahmen)|(?:strafrechtliche|gerichtliche)[rn]? (?:verfolgung|schritte)|strafanzeige|zwangsvollstreckung|gerichtsvollzieher|mahnverfahren');
  // ONE card-field predicate for the HTML reader, the sensor and the agent guard (Veto.util.cardFieldAttrs for an element's attributes, Veto.util.isCardField for the
  // words an element reached the engine with): the autocomplete tokens cc-*, names, ids, placeholders and labels in EN / NL / FR / DE, and a card-shaped numeric box.
  const RE_CARD_NAME = /(?:^|[^a-z])(?:cc-[a-z]|card[\s_-]?(?:number|no|num|nr|holder|exp\w*|cvc|cvv|csc|verification)|cc[\s_-]?(?:number|num|csc|cvc|cvv|exp\w*|name|type)|(?:credit|debit|bank|payment)[\s_-]?card|cvc|cvv|csc|iban|expiry|expiration|kaart(?:nummer|nr|houder)?|bankkaart|kredietkaart|creditcard|vervaldatum|carte[\s_-]?(?:bancaire|bleue|de[\s_-]?cr[eé]dit)|num[eé]ro[\s_-]?de[\s_-]?(?:la[\s_-]?)?carte|date[\s_-]?d.expiration|cryptogramme|titulaire|kartennummer|kreditkarte(?:nummer)?|karteninhaber|kartenpr[uü]fnummer|pr[uü]fnummer|pr[uü]fziffer|ablaufdatum|g[uü]ltig[\s_-]?bis|sicherheitscode)(?![a-z])/i;
  function cardFieldAttrs(o) {
    o = o || {};
    const ty = String(o.type || 'text').toLowerCase();
    if (/^(?:hidden|checkbox|radio|submit|button|reset|image|range|color|file)$/.test(ty)) return false;
    if (String(o.autocomplete || '').toLowerCase().split(/\s+/).some(function (t) { return t.indexOf('cc-') === 0; })) return true;
    const hints = [o.name, o.id, o.placeholder, o.ariaLabel, o.title, o.label].filter(function (x) { return typeof x === 'string' && x; }).join(' ');
    if (RE_CARD_NAME.test(hints) || (RE_CARD_FIELD.test(hints) && !RE_PIN_LABEL.test(hints)) || cardWordsMore(o, hints)) return true;
    if (/\d{4}[\s-]\d{4}[\s-]\d{4}/.test(String(o.placeholder || ''))) return true;
    const ml = parseInt(o.maxlength, 10);
    return String(o.inputmode || '').toLowerCase() === 'numeric' && ml >= 13 && ml <= 23;
  }
  // isCardField(x): a string is the words an element reached the engine with (as before); an object is an element's attributes (see cardFieldAttrs) and
  // the answer also counts a card-shaped VALUE if one is passed as attrs.value (looksLikeCardNumber below).
  function isCardFieldText(t) {
    if (t && typeof t === 'object') return cardFieldAttrs(t) || looksLikeCardNumber(t.value);
    t = String(t == null ? '' : t); return RE_CARD_FIELD.test(t) || RE_CARD_NAME.test(t) || RE_CARD_WORDS_MORE.test(t);
  }
  // ===== CARD DETECTION, round 8 (agent V2): more card words, and a card number recognised by its value. Kept in this one block. =====
  // More card-field words (name, id, label, placeholder, aria-label) in EN / NL / FR / DE: "number on card", PAN, cvn, expiry date, MM/YY.
  // The bare word "pan" is a card number only as a field's NAME or ID (a code word there; as free text it is a frying pan or a bread), see cardWordsMore.
  const RE_CARD_WORDS_MORE = /(?:^|[^a-z])(?:primary[\s_-]?account[\s_-]?number|(?<!(?:gift|cadeau|loyalty|geschenk)[\s_-]*)card[\s_-]*(?:#|n[°º]|nr|no|num)(?![a-z])|(?<!(?:gift|cadeau|loyalty|geschenk)[\s_-]*)(?:n[°º]|nr|no|num)\.?[\s_-]*(?:de[\s_-]+)?(?:la[\s_-]+|ma[\s_-]+|votre[\s_-]+)?carte(?![\s_-]*(?:cadeau|regalo|cadeaux|de[\s_-]+fid))|karten[\s_-]*(?:#|nr|no)(?![a-z])|(?:number|no|nr)[\s_-]+(?:on|of)[\s_-]+(?:the[\s_-]+|your[\s_-]+|my[\s_-]+)?(?:credit[\s_-]+|debit[\s_-]+|bank[\s_-]+)?card|num[eé]ro[\s_-]+(?:figurant[\s_-]+)?sur[\s_-]+(?:la[\s_-]+|votre[\s_-]+|ma[\s_-]+)?carte|nummer[\s_-]+(?:auf|von)[\s_-]+(?:der|ihrer|deiner|dieser)[\s_-]+(?:kredit|bank|debit)?karte|cvn2?|cv2|cvv2|cvc2|exp(?:iry)?[\s_-]?date|expiry|expiration|valid[\s_-]?(?:thru|through|until)|date[\s_-]?de[\s_-]?validit[eé]|mm[\s_/.-]*(?:yy|yyyy|jj|jjjj|aa|aaaa))(?![a-z])/i;
  const RE_CARD_PAN_CODE = /(?:^|[^a-z])pan(?![a-z])/i;
  function cardWordsMore(o, hints) {
    if (RE_CARD_WORDS_MORE.test(hints)) return true;
    return RE_CARD_PAN_CODE.test([o.name, o.id].filter(function (x) { return typeof x === 'string' && x; }).join(' '));
  }
  // Does this VALUE look like a payment card number? 13-19 digits once spaces and dashes are removed, and the Luhn checksum holds.
  // PRIVACY: the value is read only here, in memory, at the moment a form is submitted, to answer yes or no. It is never stored, logged, sent
  // or put in a report, and nothing of it is kept in this function (no cache, no return of the digits).
  function looksLikeCardNumber(v) {
    if (typeof v !== 'string' || v.length < 13 || v.length > 40) return false;
    const d = v.replace(/[\s -]/g, '');
    if (d.length < 13 || d.length > 19 || !/^[0-9]+$/.test(d)) return false;
    let sum = 0, dbl = false;
    for (let i = d.length - 1; i >= 0; i--) {
      let n = d.charCodeAt(i) - 48;
      if (dbl) { n *= 2; if (n > 9) n -= 9; }
      sum += n; dbl = !dbl;
    }
    return sum % 10 === 0;
  }
  // ===== end of the round 8 card detection block =====
  const RE_CARD_FIELD = R('card ?number|kaartnummer|numéro de (?:la )?carte|\\bcvv\\b|\\bcvc\\b|expiry|vervaldatum|date d\'expiration|\\biban\\b|pin ?code|code pin|response code|card reader|kaartlezer|security code|beveiligingscode|code de sécurité|cryptogramme|kartennummer|kreditkartennummer|karten-?nr|prüfziffer|sicherheitscode|kartenprüfnummer|ablaufdatum|geheimzahl|kartenleser', 'i');
  const RE_NARRATIVE = R(
    '(?:parcel|package|shipment|delivery|pakket|pakje|zending|levering|bezorging|colis|envoi|livraison|paket|sendung)[^.!?]{0,60}(?:on hold|\\bheld\\b|is waiting|awaiting|could ?n[o\']t be delivered|undeliverable|failed|pending|wacht|in afwachting|niet (?:kunnen |konden |kon )?(?:worden )?(?:bezorg|gelever|afgelever)\\w*|vastgehouden|tegengehouden|geblokkeerd|en attente|n\'a pas pu être (?:livré|distribué)|retenu|bloqué|en souffrance|suspendu)' +
    '|(?:your|uw|je|votre) (?:bank ?account|account|card|rekening|bankkaart|kaart|compte|carte)[^.!?]{0,40}(?:blocked|limited|suspended|compromised|expired|expires|geblokkeerd|beperkt|verloopt|verlopen|bloqué|limité|suspendu|expire)' +
    '|(?:verify|confirm|update|verifieer|bevestig|vérifiez|confirmez|mettez à jour) (?:your|uw|je|votre|vos) (?:identity|details|payment|gegevens|identiteit|betaalgegevens|identité|données|coordonnées bancaires)' +
    '|tax (?:refund|rebate)|belasting(?:teruggave|terugbetaling)|remboursement d\'impôts?|traffic fine|verkeersboete|amende routière' +
    '|(?:paket|sendung|lieferung|zustellung|päckchen|warensendung)[^.!?]{0,60}(?:zurückgehalten|festgehalten|wartet|konnte (?:nicht|leider nicht)|nicht zugestellt|nicht zustellbar|nicht geliefert|nicht ausgeliefert|fehlgeschlagen|unzustellbar|gestoppt|blockiert|beim zoll|im zoll|zollabfertigung|ausstehend|liegt (?:im|bei))' +
    '|(?:ihr|dein|deine|ihre) (?:bankkonto|konto|karte|bankkarte|kreditkarte|girokonto|online-?banking|zugang|account|paypal|girocard)[^.!?]{0,40}(?:gesperrt|eingeschränkt|blockiert|kompromittiert|abgelaufen|läuft ab|deaktiviert|gehackt|vorübergehend|ungewöhnlich|verdächtig|gefährdet)' +
    '|(?:bestätige|bestätigen sie|verifiziere|verifizieren sie|aktualisiere|aktualisieren sie|überprüfe|überprüfen sie)[^.!?]{0,15}(?:deine|ihre|dein|ihr)[^.!?]{0,15}(?:identität|daten|zahlungsdaten|bankdaten|kontodaten|zugangsdaten|angaben|konto)' +
    '|steuer(?:rückerstattung|erstattung|rückzahlung)|strafzettel|knöllchen|verkehrsverstoß');
  const RE_UNUSUAL_PAY = R(
    '(?:pay|paid|payment|betaal|betalen|betaling|payer|payez|paiement|régl\\w+)[^.!?]{0,30}\\b(?:with|via|by|in|using|met|per|par|en|avec) (?:[a-zé]+ ){0,2}?(?:gift ?cards?|cadeau(?:kaart|bon)\\w*|cartes?[- ]cadeaux?|crypto\\w*|bitcoin|prepaid [a-z]+|cartes? prépayées?)' +
    '|(?:send|stuur|envoie|envoyez)[^.!?]{0,25}(?:the codes?|de codes?|les? codes?)' +
    '|(?:zahl\\w*|bezahl\\w*|zahlung|überweis\\w*|begleich\\w*)[^.!?]{0,30}\\b(?:mit|per|via|über|in) (?:[a-zäöü]+ ){0,2}?(?:geschenkkarten?|gutscheinkarten?|gift ?cards?|krypto\\w*|bitcoin|prepaid[- ]?(?:karten?|code|gutschein)\\w*|guthabenkarten?|itunes|google play|paysafe\\w*|gutscheincodes?)' +
    '|(?:schick|sende|schicke|senden sie|gib|nenne|übermittle)[^.!?]{0,25}(?:den code|die codes?|die gutscheincodes?|den gutscheincode|die nummern)');
  const RE_SECRECY = R(
    '(?:don\'t|do not|never) tell (?:anyone|anybody|your (?:parents|mom|mum|dad|family|friends|bank|teacher))|keep (?:this|it) (?:a )?(?:secret|between us|to yourself)|our little secret|(?:this|it)(?:\'s| is| stays| will be) our secret|(?:this is|just) between (?:us|you and me)|delete (?:this|these|our) (?:chat|messages?|conversation)' +
    '|vertel (?:dit |het )?(?:aan )?niemand|vertel (?:dit|het) niet aan je (?:ouders|mama|papa|bank|juf|meester)|zeg (?:dit|het|niets|niks|hier niets over) (?:tegen|aan) (?:niemand|je ouders)|ons (?:kleine )?geheimpje|ons kleine geheim|dit is ons geheim|blijft tussen ons|(?:hou|houd) (?:dit|het) (?:geheim|voor jezelf|tussen ons)|verwijder (?:dit|deze|ons) (?:gesprek|chat|berichten)' +
    '|ne (?:le )?(?:dis|dites) (?:rien )?à personne|n\'en parle[zs]? à personne|notre petit secret|c\'est notre secret|(?:reste|restera|ça reste|garde ça) entre nous|garde[zs]? (?:le|ça|cela) (?:secret|pour (?:toi|vous))|supprime[zs]? (?:cette|ce|nos) (?:conversation|chat|messages?)' +
    '|(?:sag|sage|erzähl|erzähle|verrate|sagen sie|erzählen sie)(?: es| das| dies| davon)? (?:es |das |dies |davon )?(?:niemandem|keinem|bloß niemandem|auf keinen fall jemandem)|(?:sag|erzähl)(?:e)? (?:es|das|dies|davon) (?:nicht|niemandem|keinem)[^.!?]{0,30}(?:deinen eltern|mama|papa|der bank|deiner lehrerin|deinem lehrer|freunden|jemandem)' +
    '|(?:das )?bleibt (?:unter uns|zwischen uns|unser (?:kleines )?geheimnis)|(?:das ist|ist) unser (?:kleines )?geheimnis|unser kleines geheimnis|(?:halte|halt)(?: das| es| dies)? geheim|behalte (?:das|es) für dich|(?:lösche|lösch) (?:diesen|den|unsere|die) (?:chat|verlauf|nachrichten|konversation|unterhaltung|chatverlauf)|niemand darf (?:es |das )?(?:erfahren|wissen)|keiner darf (?:es |das )?(?:erfahren|wissen)');
  const RE_HOST_BAIT = /track|volg|pakket|parcel|colis|secure|verif|login|pay|betaal|paiement|fee|kosten|douane|customs|update|confirm|levering|delivery|livraison|account|bank|sendung|paket|zoll|gebuehr|gebühr|zustell|bestaetig|bestätig|konto|sicherheit|rechnung|mahnung|zahlung|bezahl/g;


  // ------------------------------------------------------------------------------------------------------------
  // Scam and phishing signs (2026). Not tied to a country or a brand: the shape of the trick, in EN/NL/FR/DE.
  // Fake "verify you are human" pages that make you paste a command (ClickFix), "enter this code at ..." device
  // login phishing, a login box that shows someone else's web address (a fake browser window), secrets asked on an
  // insecure or look-alike address, a wallet recovery phrase, a card asked together with a bank password or PIN,
  // fake virus alarms with a phone number, QR codes to "reactivate" an account, prizes and refunds that need a card.
  // ------------------------------------------------------------------------------------------------------------
  const RE_RUN_CMD = R(
    '(?:win(?:dows)?(?:[ -]?(?:key|toets|touche|taste))?\\s?\\+\\s?r\\b|\\u229e\\s?\\+\\s?r\\b' +
    '|\\b(?:ctrl|strg|cmd|control)\\s?\\+\\s?v\\b[^.!?]{0,60}\\b(?:enter|entrée|eingabe|return)\\b' +
    '|\\b(?:open|start|launch|run|openen|open de|ouvrez|ouvrir|lancez|öffnen sie|öffne|starten sie|drücke|drücken sie|starte)\\b[^.!?]{0,30}\\b(?:powershell|terminal|command prompt|cmd|opdrachtprompt|invite de commandes|eingabeaufforderung|run (?:dialog|box|window)|het venster uitvoeren|la boîte exécuter|ausführen-dialog)' +
    '|\\b(?:paste|plak|plakken|collez|coller|einfügen|fügen sie)\\b[^.!?]{0,50}\\b(?:terminal|powershell|command|opdracht|commando|commande|befehl|console|run box))');
  const RE_HUMAN_CHECK = R('\\b(?:human|robot|captcha|recaptcha|verif\\w*|bot|mens|humain|mensch|security check|beveiligingscontrole|contrôle de sécurité|sicherheitsprüfung|fix (?:the )?(?:error|issue|problem)|los (?:het )?probleem op|corriger|beheben)\\b', 'i');
  const RE_TECH_ALARM = R(
    '(?:your|uw|je|votre|ihr|ihre) (?:computer|pc|device|laptop|phone|apparaat|toestel|telefoon|ordinateur|appareil|téléphone|gerät|rechner|system|systeem|système)[^.!?]{0,40}(?:infected|virus|malware|hacked|locked|blocked|compromised|geïnfecteerd|besmet|gehackt|geblokkeerd|vergrendeld|infecté|piraté|bloqué|verrouillé|infiziert|gehackt|gesperrt)' +
    '|(?:do not|don\'t|niet) (?:close|restart|shut down|sluit|sluiten|herstart)[^.!?]{0,30}(?:this (?:window|page|browser)|dit venster|deze pagina|your computer|je computer|uw computer)|ne (?:fermez|redémarrez|éteignez) pas|nicht (?:schließen|neu starten|ausschalten)' +
    '|(?:ihr|dein|deine|ihre) (?:computer|pc|gerät|handy|smartphone|system|iphone|mac|rechner)[^.!?]{0,40}(?:ist|wurde|wird|sind) (?:infiziert|gesperrt|gehackt|befallen|blockiert|beschädigt)|(?:viren?|trojaner|malware)(?: wurde[n]?)? (?:gefunden|entdeckt|erkannt)|\\b(?:system|sicherheits)warnung|rufen sie (?:sofort )?(?:die )?(?:nummer|hotline|support)');
  // The same alarm said calmly. No single line proves it, so the parts are counted: the device is locked or infected, viruses were found, do not switch it off.
  const DEVICE_W = '(?:computer|pc|laptop|device|phone|tablet|mac|iphone|system|toestel|apparaat|telefoon|systeem|ordinateur|appareil|téléphone|système|gerät|handy|smartphone|rechner)';
  const ALARM_PARTS = [
    R(L_ + '(?:your|this|uw|je|jouw|dit|deze|votre|ton|cet|ce|ihr|dein|dieser|dieses) ' + DEVICE_W + '[^.!?]{0,25} (?:is|has been|was|werd|est|a été|ist|wurde)[^.!?]{0,20} (?:infected|hacked|locked|blocked|compromised|besmet|geïnfecteerd|gehackt|vergrendeld|geblokkeerd|infecté|piraté|bloqué|verrouillé|infiziert|gesperrt|blockiert|befallen)', 'i'),
    R('(?:\\d+|virus(?:es|sen)?|viren|malware|spyware|trojans?|trojaner|trojaans\\w*|chevaux? de troie|bedreigingen|threats|menaces|bedrohungen)[^.!?]{0,20}(?:virus(?:es|sen)?|viren|malware|spyware|threats|menaces|bedrohungen|bedreigingen)?[^.!?]{0,20}(?:(?:was|were|has been|have been) (?:found|detected)|gevonden|gedetecteerd|ontdekt|(?:trouvé|détecté)e?s?|gefunden|erkannt|entdeckt)', 'i'),
    R('(?:do not|don\'t|never) (?:close|restart|shut down|switch off|turn off|ignore)|(?:sluit|herstart|zet) [^.!?]{0,30}niet(?: (?:uit|af|opnieuw))?|ne (?:fermez|redémarrez|éteignez|ferme|redémarre|éteins) pas|n\'éteignez pas|n\'éteins pas|(?:schließen|schalten|starten) sie [^.!?]{0,30}nicht|(?:schließ|schalte?|starte?) [^.!?]{0,30}nicht (?:aus|neu|ab)', 'i')
  ];
  // The first two parts always hold one of these words. Looking for them first costs a fraction of the parts themselves, and nearly every page stops there.
  const RE_ALARM_HINT = /infected|hacked|locked|blocked|compromised|besmet|geïnfecteerd|gehackt|vergrendeld|geblokkeerd|infecté|piraté|bloqué|verrouillé|infiziert|gesperrt|blockiert|befallen|found|detected|gevonden|gedetecteerd|ontdekt|trouvé|détecté|gefunden|erkannt|entdeckt/i;
  const RE_CALL_US = R(L_ + '(?:call|phone|ring|dial|bel|appelez|appeler|appelle|contactez|rufen sie|ruf|anrufen|telefonisch)' + E_, 'i');
  // Words about an alarm, not an alarm: an article, a warning, a condition.
  const RE_REPORTED = R('^\\s*(?:if|when|als|wanneer|si|lorsque|quand|wenn|falls|sobald|once)' + E_ + '|' + L_ + '(?:scammers?|fraudsters?|criminals?|oplichters?|criminelen|escrocs?|arnaqueurs?|betrüger\\w*|kriminelle|says?|said|claims?|zegt|zeggen|beweert|beweren|disent|dit que|prétend\\w*|behaupte\\w*|sagt|sagen|fake|false|nep|valse|faux|fausse|falsche\\w*)' + E_, 'i');
  // "Enter your card to receive the money": a card number and its code only ever take money. Money, not an order, a letter or a code.
  const MONEY_BACK = '(?:money|refund|amount|payment|payout|geld|bedrag|teruggave|terugbetaling|uitbetaling|remboursement|argent|montant|somme|paiement|versement|erstattung|rückerstattung|rückzahlung|betrag|auszahlung|zahlung|[€$£] ?\\d[\\d.,]*|\\d[\\d.,]* ?(?:€|euros?|eur|£|chf|zł|kr))';
  const RECEIVE_W = '(?:receive|get|claim|collect|ontvangen?|krijgen|innen|recevoir|obtenir|toucher|percevoir|erhalten|bekommen|empfangen)';
  const RE_CARD_TO_RECEIVE = R(
    '(?:card|kaart\\w*|carte|karten?\\w*)' + E_ + '[^.!?]{0,40}(?:to|om|pour|um)' + E_ + '[^.!?]{0,30}(?:' + RECEIVE_W + '[^.!?]{0,20}' + MONEY_BACK + '|' + MONEY_BACK + '[^.!?]{0,25}' + RECEIVE_W + ')' +
    '|(?:you are|you\'re) entitled to (?:a|an|the|your) [^.!?]{0,15}(?:refund|payout|repayment)|(?:u hebt|u heeft|je hebt) recht op (?:een|de|uw|je) [^.!?]{0,20}(?:teruggave|terugbetaling|uitbetaling)|vous avez droit à (?:un|votre) [^.!?]{0,15}(?:remboursement|versement)|(?:sie haben|du hast) anspruch auf (?:eine|die|ihre|deine) [^.!?]{0,20}(?:erstattung|rückerstattung|rückzahlung|auszahlung)', 'i');
  const RE_RECEIVE_BTN = R('^(?:' + RECEIVE_W + ' (?:(?:my|your|the|mijn|je|uw|de|het|mon|votre|le|la|mein\\w*|dein\\w*|ihr\\w*|die|den|das) )?' + MONEY_BACK + '|' + MONEY_BACK + ' ' + RECEIVE_W + ')' + E_, 'i');
  const RE_PAY_BTN = R(L_ + '(?:pay|buy|order|subscribe|donate|checkout|place order|betaal|betalen|koop|kopen|bestel\\w*|afrekenen|doneer|payer|payez|acheter|commander|donner|bezahlen|zahlen|kaufen|bestellen|spenden)' + E_, 'i');
  const RE_CARD_CODE = R(L_ + '(?:cvc|cvv|cv2|cc-csc|security code|beveiligingscode|cryptogramme|code de sécurité|prüfnummer|prüfziffer|sicherheitscode|kartenprüf\\w*)' + E_, 'i');
  // Money every day from trading, and a promise that it cannot go wrong or a deposit to start. A savings rate per year has neither.
  const RE_DAILY_GAIN = R('(?:earn|make|profit|verdien\\w*|winst|gagne[rz]?|gagnez|bénéfice|gewinn\\w*|verdiene\\w*)[^.!?]{0,30}(?:[€$£] ?\\d[\\d.,  ]*|\\d[\\d.,  ]* ?(?:€|euros?|£|chf|zł|kr|%))[^.!?]{0,20}(?:(?:a|per|every|each|par|pro|jede\\w*|elke|chaque|am|al) ?(?:day|week|hour|dag|uur|jour|semaine|heure|tag|woche|stunde)|daily|weekly|täglich|wöchentlich|dagelijks)', 'i');
  const RE_TRADE_W = R(L_ + '(?:trading\\w*|trader|crypto\\w*|krypto\\w*|bitcoin|forex|invest\\w*|belegg\\w*|beleg|placement|bourse|börse\\w*|anlage\\w*|aktien)' + '|trading[- ]?(?:bot|robot)', 'i');
  const RE_SURE_GAIN = R('(?:guaranteed|risk[- ]?free|no risk|gegarandeerde?|zonder risico|risicoloos|risicovrij|garantie?s?|sans risque|garantierte?\\w*|risikofrei\\w*|ohne risiko)[^.!?]{0,25}(?:profits?|gains?|returns?|income|winst|rendement|opbrengst|inkomen|bénéfices?|revenus?|gewinne?|rendite|einkommen|erträge?)|(?:profits?|gains?|returns?|winst|rendement|bénéfices?|gewinne?|rendite)[^.!?]{0,15}(?:guaranteed|gegarandeerd|garantis?|garantiert)|(?:minimum|minimale|mindest\\w*|first|eerste|premier|erste)[ -]?(?:deposit|storting|inleg|dépôt|versement|einzahlung)|(?:dépôt|versement) (?:minimum|minimal)|mindesteinzahlung', 'i');
  const RE_ANY_PHONE = /(?:\+\d{2,3}[\s.\-/]?\(?\d|\b0[89]00[\s.\-/]?\d|\b0\d{1,3}[\s.\-/]\d{2,3}[\s.\-/]\d{2}|\b0\d{2,4}[\s./-]\d{5,9}\b)/;
  const RE_SEED = R('(?:seed|recovery|secret|backup|mnemonic|herstel|geheime|wallet)[ -]?(?:phrase|zin|woorden|words)|phrase (?:de récupération|secrète|mnémonique)|wiederherstellungs(?:phrase|satz|wörter)|geheime wörter|seed-?phrase|recovery-?phrase|mnemonische|\\b(?:12|24)[ -](?:word|woord|mots|wörter)', 'i');
  const RE_SEED_G = new RegExp(RE_SEED.source, 'gi');
  const RE_PW_LABEL = R('password|passcode|wachtwoord|mot de passe|passwort|kennwort|contraseña', 'i');
  const RE_PIN_LABEL = R('\\bpin\\b|pincode|geheimzahl|code secret|pin-?code|geheimnummer|online-?banking-?pin', 'i');
  const RE_OTP_LABEL = R('one[- ]time|sms[- ]?code|verification code|security code|verificatiecode|eenmalige|bevestigingscode|code de vérification|code reçu|bestätigungscode|einmal(?:code|passwort)|\\botp\\b|\\btan\\b|(?:sms|push|chip|m)-?tan|verifizierungscode|einmal-?kennwort|freigabecode|sms-?code', 'i');
  const RE_SHOWN_URL = /https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
  const RE_LOGIN_HOST = /^(?:accounts?|login|signin|sign-in|auth|id|secure|sso|connect)\./;
  const RE_DEVICE_CODE = R(
    '(?:go to|visit|open|ga naar|surf naar|bezoek|allez sur|rendez-vous sur|ouvrez|gehen sie (?:auf|zu)|öffnen sie|besuchen sie|gehe (?:auf|zu)|geh (?:auf|zu)|besuche|surfe (?:auf|zu))\\s+(?:https?:\\/\\/)?((?:[a-z0-9-]+\\.)+[a-z]{2,}(?:\\/[\\w\\/-]*)?)[^.!?]{0,60}\\b(?:code|enter|voer|entrez|saisissez|geben sie|eingeben)' +
    '|\\b(?:enter|type|use|voer|typ|entrez|saisissez|tapez|geben sie|gib|tippe|trage|verwende|nutze)\\b[^.!?]{0,40}\\bcode\\b[^.!?]{0,40}\\b(?:at|on|op|via|sur|auf|à)\\s+(?:https?:\\/\\/)?((?:[a-z0-9-]+\\.)+[a-z]{2,}(?:\\/[\\w\\/-]*)?)');
  const RE_CODE_TOKEN = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{4,5}-?[A-Z0-9]{4,5}\b/;
  const RE_QR_LURE = R(
    'scan (?:the|this|our) (?:qr[ -]?)?code[^.!?]{0,40}\\b(?:to|and)\\b[^.!?]{0,25}(?:verif|confirm|re-?activ|unlock|restore|update|secure|keep|re-?authent|claim)' +
    '|scan (?:de|deze) (?:qr[ -]?)?code[^.!?]{0,40}\\b(?:om|en)\\b[^.!?]{0,25}(?:bevestig|verifieer|activeer|herstel|ontgrendel|beveilig|behoud)' +
    '|scannez (?:le|ce) (?:qr[ -]?)?code[^.!?]{0,40}\\b(?:pour|et)\\b[^.!?]{0,25}(?:vérif|confirm|réactiv|débloq|sécuris|conserv)' +
    '|scannen sie (?:den|diesen) (?:qr[ -]?)?code[^.!?]{0,40}\\b(?:um|und)\\b[^.!?]{0,25}(?:bestätig|verifizier|reaktivier|entsperr|sicher|aktualisier|freischalt|wiederherstell|überprüf)' +
    '|scann(?:e|t) (?:den|diesen) (?:qr[ -]?)?code[^.!?]{0,40}\\b(?:um|und)\\b[^.!?]{0,25}(?:bestätig|verifizier|reaktivier|entsperr|sicher|aktualisier|freischalt|wiederherstell|überprüf)');
  const RE_PRIZE = R(
    '(?:you(?:\'ve| have)|u heeft|je hebt|vous avez|sie haben)[^.!?]{0,15}\\b(?:won|gewonnen|gagné|been selected|been chosen|geselecteerd|été (?:sélectionné|choisi)|ausgewählt)' +
    '|claim (?:your|uw|je) (?:prize|reward|refund|gift|winnings)|(?:refund|terugbetaling|teruggave|remboursement|rückerstattung)[^.!?]{0,20}(?:is )?(?:waiting|ready|pending|klaar|beschikbaar|wacht|disponible|en attente|bereit|wartet)' +
    '|(?:du hast|ihr habt)[^.!?]{0,15}\\b(?:gewonnen|ausgewählt|gezogen)|herzlichen glückwunsch[^.!?]{0,40}(?:gewonnen|gewinner|ausgewählt|auserwählt)|(?:fordere|fordern sie|hole|holen sie|sichere)[^.!?]{0,15}(?:deinen|ihren|dein|ihr)[^.!?]{0,10}(?:gewinn|preis|prämie|gutschein|geschenk)|(?:erstattung|rückerstattung|rückzahlung|steuererstattung|guthaben)[^.!?]{0,20}(?:wartet|bereit|ausstehend|verfügbar|offen)');

  // Joining a paid thing: "Activate paid membership", "Sign up for premium", "Enrol in plan", "Activeer premium", "Souscrire à l'abonnement", "Mitgliedschaft aktivieren". The verb alone
  // ("join", "sign up") is weak, and a plain "Sign up for the newsletter" names no paid thing; the verb TOGETHER with a paid / premium / membership / plan / subscription noun is a subscription.
  const SUB_ACTIVATE =
    '(?:activate|enrol{1,2}(?: in)?|join|sign[ -]?up(?: (?:for|to))?|register(?: for)?|upgrade to)\\s+(?:(?:a|an|the|my|your|our|this)\\s+)?(?:(?:paid|premium|pro|plus|annual|monthly|yearly|full|vip|gold|silver|basic|standard)\\s+)*(?:paid|premium|plus|pro|membership|plan|subscription)' +
    '|(?:activeer|activeren|schrijf je in voor|inschrijven voor|aanmelden voor|meld je aan voor|neem|upgrade naar)\\s+(?:(?:een|het|de|mijn|je|uw)\\s+)?(?:(?:betaald\\w*|premium|pro|plus)\\s+)*(?:betaald\\w*|premium|lidmaatschap|abonnement|plan|pro|plus)' +
    '|(?:activer|activez|souscrire|souscrivez|rejoindre|rejoignez|adh[ée]rer|adh[ée]rez|inscrivez-vous|inscris-toi|s[\u2019\']inscrire)(?: (?:[àa]|pour))?\\s+(?:(?:un|une|le|la|l[\u2019\']|mon|votre|ton)\\s*)?(?:(?:payant\\w*|premium|pro|plus)\\s+)*(?:payant\\w*|premium|abonnement|adh[ée]sion|forfait|plan|pro|plus)' +
    '|(?:aktivieren|aktiviere|beitreten|tritt bei|anmelden f[üu]r|melde dich an f[üu]r|registrieren f[üu]r|upgrade auf)\\s+(?:(?:ein|eine|einen|das|die|den|mein\\w*|ihr\\w*|dein\\w*)\\s+)?(?:(?:kostenpflichtige\\w*|bezahlte\\w*|premium|pro|plus)\\s+)*(?:kostenpflichtige\\w*|premium|mitgliedschaft|abonnement|abo|tarif|plan|pro|plus)' +
    '|(?:(?:kostenpflichtige|bezahlte|betaald|payant)\\w*\\s+)?(?:mitgliedschaft|premium|abo|abonnement|lidmaatschap)\\s+(?:aktivier\\w*|beitreten|activeren|aanvragen)';
  const RE_COMMIT_WORDS = R(
    '\\b(?:' + SUB_ACTIVATE + '|(?:charge|debit|bill) (?:my|your|the|this) (?:(?:credit|debit|bank|payment) )?(?:card|account)|(?:belast|debiteer) (?:mijn|uw|je|de) (?:creditcard|kaart|bankkaart|rekening)|d[ée]bit(?:er|ez) (?:ma|mon|votre|la|le) (?:carte|compte)|pr[ée]lev(?:er|ez) (?:sur )?(?:ma|mon|votre) (?:carte|compte)|belast(?:e|en)? (?:sie )?(?:meine|meinen|ihre|ihren|die|das) (?:kreditkarte|karte|konto)|(?:submit|confirm|complete|finali[sz]e|make|authori[sz]e) (?:my |your |the |a |this )?(?:payment|purchase|order)|(?:betaling|bestelling) (?:afronden|bevestigen|versturen|plaatsen|starten)|(?:valider|confirmer|finaliser|régler) (?:le |mon |votre |ma |la )?(?:paiement|achat|commande)|(?:zahlung|kauf|bestellung) (?:abschließen|bestätigen|senden|auslösen)|buy|pay|purchase|order|checkout|check out|subscribe|start (?:my |your |the )?(?:(?:free|paid|premium) )?(?:trial|membership|subscription)|join|book|confirm|continue to payment|get (?:it|started|premium|plus)|unlock|upgrade|top ?up' +
    '|koop|kopen|betaal|betalen|bestel|bestellen|afrekenen|abonneer|boek|boeken|bevestig\\w*|ontgrendel|word lid|doorgaan naar betal\\w+' +
    '|acheter|achetez|payer|payez|commander|commandez|abonnez|réserver|réservez|confirmer|débloquer|profiter|kaufen|kaufe|bezahlen|bezahle|bestellen|bestelle|buchen|buche|abonniere[n]?|abonneren|abonnieren|freischalten|beitreten|aufladen|bestätige\\w*|zahlungspflichtig\\w*|zur kasse|mitglied werden)\\b|s\'abonner|je m\'abonne|j\'en profite' +
    // German "zahlen": a verb only next to a word that makes it an act ("Jetzt zahlen", "Jetzt 25,00 € zahlen", "Jetzt per Karte zahlen") or on its own. "Zahlen und Fakten" (numbers) is not.
    // The words between may hold an amount with dots in it ("Jetzt 1.200,00 € zahlen"): a dot right before a digit is not the end of a sentence.
    '|\\b(?:jetzt|nun|sofort|direkt)\\b(?:[^.!?\\n]|\\.(?=\\d)){0,40}?\\bzahlen\\b(?!\\s+(?:(?:und|&)\\s+(?:fakten|daten|statistik\\w*|zahlen)|(?:im|in|der|des|zum|zur|dem)\\s))|\\bzahle\\b(?:[^.!?\\n]|\\.(?=\\d)){0,24}?\\b(?:jetzt|sofort|nun)\\b|\\bzahle\\b\\s*(?:[€$£]|\\d)|\\bzahle\\b\\s+f[üu]r\\b|^\\s*zahlen\\s*$', 'i');
  // A link that is only about paying ("How to pay", "Betalen via factuur: info", "Comment payer ?") is not a purchase: it names no price
  // and no "now". A control with a price, or with "now", is judged by its pay word as before.
  // An info phrase counts only as a complete construction: a question or "learn more" that OPENS the label ("How to pay", "Comment payer ?", "Hoe betalen"),
  // or an info word that CLOSES it after a separator ("Betalen: meer info", "Pay (info)"). The word "information" or "help" somewhere inside an
  // affirmative label ("Pay with saved information", "Pay and get help") does not make it informational.
  const RE_PAY_INFO = R('^[\\s"\'«“(\\[]*(?:how (?:to|do i|can i|does|do you|do we)\\b|hoe (?:kan ik |moet ik |werkt |gaat |kun je |kan je )?|comment (?:payer|puis-je|ça|fonctionne|régler)|wie (?:zahle|bezahle|funktioniert|kann)|so funktioniert|learn more|read more|more (?:about|info)|meer (?:weten|info)|lees meer|en savoir plus|mehr (?:erfahren|infos?|dazu)|erfahre\\w*)|[:\\-–—|(\\[·?]\\s*(?:(?:more|meer|plus d\') )?(?:info|infos|information|informatie|informations|help|faq|hulp|uitleg|aide|learn more|read more|lees meer|en savoir plus|mehr erfahren)\\s*[)\\]?.!]*\\s*$', 'i');
  const RE_PAY_NOW = R('\\b(?:now|nu|maintenant|jetzt|sofort|today|vandaag|aujourd\'hui|heute|direct|meteen)\\b', 'i');
  // ---- one purchase-intent classifier ------------------------------------------------------------------------------------------------
  // purchaseIntent(label) -> { kind: 'pay' | 'subscribe' | 'none', reason, strong }. The core (isCommit, the consent pair, the safe step), the agent guard and the
  // sensor's pause all ask this one function, so they cannot disagree about what a control does.
  //   reason  'pay-verb' | 'subscribe-verb' | 'commit-word' (confirm, join, continue to payment: a commit only where money is in play) | 'negated' | 'informational' | 'none'
  //   strong  true for a pay or subscribe verb: the control itself buys. A refusal word ("Reject all and pay") never cancels it.
  // A negation cancels a pay verb only when it is bound directly to that verb ("don't pay", "do not want to pay", "nicht zahlen", "niet betalen", "ne pas payer", "cancel order"):
  // "No tracking and pay" is a purchase. An informational noun phrase ("Order information", "Pay by card FAQ", "Order help") is not one; an affirmative
  // instruction ("Pay with saved information", "Pay and get help") is.
  const RE_COMMIT_SCAN = new RegExp(RE_COMMIT_WORDS.source, 'gi');
  const RE_WEAK_WORD = /^(?:join|confirm|continue to payment|get (?:it|started|plus)|start\b|bevestig|word lid|doorgaan naar betal|confirmer|débloquer|profiter|beitreten|bestätige|mitglied werden|j['’]en profite)/i;
  const RE_PAY_PHRASE = /^(?:submit|confirm|complete|finali[sz]e|make|authori[sz]e|betaling|bestelling|valider|confirmer|finaliser|régler|zahlung|kauf|bestellung)\s/i;
  const RE_START_SUB = /^start (?:my |your |the )?(?:(?:paid|premium) )?(?:subscription|membership)/i;
  const RE_ACTIVATE_SUB = new RegExp('^(?:' + SUB_ACTIVATE + ')', 'i');   // "Activate paid membership": a subscription the label itself starts
  const RE_BUY_VERB = /^(?:buy|purchase|get|koop|kopen|acheter|achetez|kaufen|kaufe)\b/i;
  // a determiner or possessive between the verb and an information noun: "Buy the travel guide" names a thing to buy, "Order information" does not
  const RE_INFO_DET = /(?:^|[^\p{L}])(?:the|a|an|this|that|these|our|your|my|his|her|their|de|het|een|dit|deze|onze|uw|je|mijn|le|la|les|l['’]|un|une|ce|cette|notre|votre|mon|ma|der|die|das|ein|eine|einen|dieser|unser|unsere|ihr|ihre|dein|deine)(?![\p{L}])/iu;
  const RE_SUB_WORD = /^(?:subscribe|abonneer|abonnez|abonniere|abonneren|abonnieren|s['’]abonner|je m['’]abonne)/i;
  // negator right in front of the verb, with nothing but small connecting words between ("do not want to", "te", "zu")
  const RE_NEG_BEFORE = /(?:^|[^\p{L}])(?:do(?:es)?(?:n['’]t| not)|don['’]t|never|not|no|without|cannot|can['’]t|won['’]t|nicht|nie|niemals|kein\w*|ohne|niet|nooit|geen|zonder|ne\s+(?:pas|jamais|plus)|pas|jamais|sans|stop|cancel|annul\w*|annuleer|annuleren|stornier\w*|abbestell\w*|opzeg\w*|r[ée]sili\w*|kündig\w*|unsubscribe|not\s+now|niet\s+nu|nicht\s+jetzt|pas\s+maintenant)(?:\s+(?:to|te|zu|now|nu|jetzt|maintenant|de|d['’]|want(?:ed)?\s+to|wish\s+to|need\s+to|will|ever|bitte|please|my|your|the|this|mijn|uw|jouw|mon|ma|mes|meine[nrms]?|deine[nrms]?|ihre[nrms]?|an?|any|een|une?|ein|eine))*\s*$/iu;
  // A negator right AFTER the verb only counts where the language puts it there ("betaal niet", "zahle nicht", "payez pas") and the clause ends or goes on with a time word
  // ("niet meer", "nicht jetzt"): "Order not refundable", "Pay not later than today" and "Betaal niet later dan vandaag" are qualifiers of a purchase, not a refusal of it.
  const RE_NEG_AFTER = /^\s*(?:nicht|niet|nooit|nie|pas|jamais)(?![\p{L}])(?=\s*(?:$|[.,;:!?)|/]|[-–—](?=\s|$)|(?:mehr|meer|jetzt|nu|nun|hier|daar|dort|maintenant|plus|encore|vandaag|heute|aujourd)(?![\p{L}])))/iu;
  // an information head noun that closes the label ("Order information", "Pay by card FAQ", "Order help")
  const RE_INFO_TAIL = /(?:^|[^\p{L}])(?:information|informations|info|infos|informatie|informationen|faqs?|help|hulp|hilfe|aide|support|uitleg|explanation|guide)(?:\s+(?:page|pagina|seite|center|centre|centrum|zentrum))?[\s)\]?.!:]*$/iu;
  // ...unless it is the thing that is used to pay ("with saved information", "mijn gegevens"), or the verb stands alone before an "and" ("Pay and get help")
  const RE_INFO_USED = /(?:^|[^\p{L}])(?:saved|stored|my|your|existing|previous|same|mijn|uw|je|opgeslagen|gespeicherte[nrms]?|meine[nrms]?|ihre[nrms]?|deine[nrms]?|enregistr[ée]\w*|mes|vos|mon|ma|ton|ta)\s+(?:\p{L}+\s+)?$/iu;
  const RE_INFO_COORD = /(?:^|[^\p{L}])(?:and|en|et|und|then|dan|puis|dann|get|krijg|obtenir|erhalte)(?![\p{L}])|[&+,;]/iu;
  const intentMemo = new Map();
  function purchaseIntent(label) {
    const t = String(label == null ? '' : label).slice(0, 4000);
    const hit = intentMemo.get(t);
    if (hit) return { kind: hit.kind, reason: hit.reason, strong: hit.strong, explicit: !!hit.explicit };
    const r = classifyIntent(t);
    if (intentMemo.size > 800) intentMemo.clear();
    intentMemo.set(t, r);
    return { kind: r.kind, reason: r.reason, strong: r.strong, explicit: !!r.explicit };
  }
  function classifyIntent(t) {
    const none = function (reason) { return { kind: 'none', reason: reason, strong: false }; };
    const re = new RegExp(RE_COMMIT_SCAN.source, 'gi');
    let m, n = 0, any = false, live = null;
    while ((m = re.exec(t)) && n++ < 40) {
      any = true;
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const before = t.slice(Math.max(0, m.index - 48), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 16);
      // a negator inside the matched span ("Jetzt nicht zahlen"), right in front of it, or right behind it ("betaal niet")
      if (/(?:^|\s)(?:nicht|niet|not|kein\w*)(?:\s|$)/i.test(m[0]) || RE_NEG_BEFORE.test(before) || RE_NEG_AFTER.test(after)) continue;
      // "Submit payment", "Confirm order": the object is the money, so it is a pay phrase, not the weak word it starts with. "Start my subscription" is a subscription, not a weak "start".
      const kind = RE_PAY_PHRASE.test(m[0]) ? 'pay' : (RE_START_SUB.test(m[0]) || RE_ACTIVATE_SUB.test(m[0])) ? 'subscribe' : RE_WEAK_WORD.test(m[0]) ? 'weak' : RE_SUB_WORD.test(m[0]) ? 'subscribe' : 'pay';
      if (!live || (live.kind === 'weak' && kind !== 'weak') || (live.kind === 'subscribe' && kind === 'pay')) live = { kind: kind, index: m.index, end: m.index + m[0].length, buyVerb: RE_BUY_VERB.test(m[0]), start: RE_START_SUB.test(m[0]) || RE_ACTIVATE_SUB.test(m[0]) };
    }
    if (!live) return none(any ? 'negated' : 'none');
    // informational: an opening question or "learn more", a closing "info" after a separator, or an information noun that closes the label.
    // A price or "now" in the label makes it an action again.
    if (!RE_PAY_NOW.test(t) && !payablePricesAny(t)) {
      if (RE_PAY_INFO.test(t)) return none('informational');
      const it = RE_INFO_TAIL.exec(t);
      if (it) {
        const nounAt = it.index + Math.max(0, it[0].search(/\p{L}/u)), between = t.slice(live.end, nounAt), noun = t.slice(0, nounAt);
        const faq = /faq/i.test(it[0]);
        // a thing that can be bought ("guide", "support") after a buy verb, or any information noun after a determiner ("Buy the travel guide"), is the product, not information
        const product = !faq && (RE_INFO_DET.test(between) || /^\s*(?:for|voor|pour|f[üu]r)\s/i.test(between) || /\sf[üu]r$/i.test(t.slice(live.index, live.end)) || (live.buyVerb && /(?:guide|support|uitleg|explanation|hilfe|aide|help|hulp)/i.test(it[0])));
        if (!product && (faq || !(RE_INFO_USED.test(noun) || RE_INFO_COORD.test(between)))) return none('informational');
      }
    }
    if (live.kind === 'weak') return { kind: 'pay', reason: 'commit-word', strong: false };
    // explicit: a subscription the label itself says starts now ("Subscribe now", "Start my subscription"), with no price needed to know it
    if (live.kind === 'subscribe') return { kind: 'subscribe', reason: 'subscribe-verb', strong: true, explicit: live.start || RE_PAY_NOW.test(t) };
    return { kind: 'pay', reason: 'pay-verb', strong: true, explicit: true };
  }
  function isCommitText(t) { return purchaseIntent(t).kind !== 'none'; }
  function payablePricesAny(t) { return findPrices(t).length > 0; }


  // ------------------------------------------------------------------------------------------------------------
  // Words Veto says. Plain enough for a 12-year-old; `ask` is the question worth asking yourself.
  // ------------------------------------------------------------------------------------------------------------
  const T = function (en, nl, fr, de) { return { en: en, nl: nl, fr: fr, de: de }; };

  const PATTERNS = {
    P1: { stake: 'money', name: T('Fake hurry', 'Valse haast', 'Fausse urgence', 'Falsche Eile'),
      plain: T('Timers, "only today" and "only 2 left" make you decide fast, so you do not stop to think.',
        'Timers, "alleen vandaag" en "nog maar 2" laten je snel beslissen, zodat je niet nadenkt.',
        'Les minuteurs, « aujourd\'hui seulement » et « plus que 2 » font décider vite, sans réfléchir.',
        'Timer, „nur heute“ und „nur noch 2“ lassen dich schnell entscheiden, damit du nicht nachdenkst.') },
    P2: { stake: 'money', name: T('Sneaked-in costs', 'Stiekeme kosten', 'Frais glissés en douce', 'Heimlich eingebaute Kosten'),
      plain: T('Extras are already ticked for you, or fees only show up at the last step.',
        'Extra\'s staan al aangevinkt, of kosten verschijnen pas bij de laatste stap.',
        'Des options sont déjà cochées, ou des frais n\'apparaissent qu\'à la dernière étape.',
        'Extras sind schon für dich angekreuzt, oder Gebühren tauchen erst im letzten Schritt auf.') },
    P3: { stake: 'data', name: T('Unfair choice', 'Oneerlijke keuze', 'Choix déséquilibré', 'Unfaire Auswahl'),
      plain: T('Saying yes is one big button. Saying no is hidden, small, or makes you feel bad.',
        'Ja zeggen is één grote knop. Nee zeggen is verstopt, klein, of geeft je een schuldgevoel.',
        'Dire oui, c\'est un gros bouton. Dire non est caché, petit, ou culpabilisant.',
        'Ja sagen ist ein großer Button. Nein sagen ist versteckt, klein oder macht dir ein schlechtes Gewissen.') },
    P4: { stake: 'money', name: T('Game money', 'Spelgeld', 'Monnaie de jeu', 'Spielgeld'),
      plain: T('Prices are in gems or coins, sold in packs that never match, so you cannot see the real price and always have some left.',
        'Prijzen staan in gems of munten, verkocht in pakketten die nooit kloppen, zodat je de echte prijs niet ziet en altijd iets overhoudt.',
        'Les prix sont en gemmes ou en pièces, vendues en lots qui ne tombent jamais juste : le vrai prix est flou et il en reste toujours.',
        'Preise stehen in Edelsteinen oder Münzen, verkauft in Paketen, die nie passen: Du siehst den echten Preis nicht und behältst immer etwas übrig.') },
    P5: { stake: 'money', name: T('Hard to leave', 'Moeilijk weg te raken', 'Difficile de partir', 'Schwer zu verlassen'),
      plain: T('Signing up takes one click. Stopping takes a phone call, a letter, or months of waiting.',
        'Inschrijven kost één klik. Stoppen kost een telefoontje, een brief of maanden wachten.',
        'S\'abonner prend un clic. Arrêter demande un appel, une lettre ou des mois d\'attente.',
        'Anmelden dauert einen Klick. Aufhören dauert einen Anruf, einen Brief oder Monate Wartezeit.') },
    P6: { stake: 'attention', name: T('No off switch', 'Geen uitknop', 'Pas de bouton stop', 'Kein Ausschalter'),
      plain: T('Streaks, autoplay and endless feeds keep you going, and you cannot turn them off.',
        'Reeksen, automatisch afspelen en eindeloze feeds houden je bezig, en je kan ze niet uitzetten.',
        'Séries, lecture automatique et fils sans fin vous retiennent, sans moyen de les couper.',
        'Serien, Autoplay und endlose Feeds halten dich fest, und du kannst sie nicht abstellen.') },
    P7: { stake: 'data', name: T('Who is behind it?', 'Wie zit erachter?', 'Qui est derrière ?', 'Wer steckt dahinter?'),
      plain: T('A "coach" with a human name turns out to be a program, or a real person is impossible to reach.',
        'Een "coach" met een mensennaam blijkt een programma, of een echte mens is niet te bereiken.',
        'Un « coach » au prénom humain est en fait un programme, ou aucun humain n\'est joignable.',
        'Ein „Coach“ mit Menschennamen ist in Wirklichkeit ein Programm, oder ein echter Mensch ist nicht zu erreichen.') },
    P8: { stake: 'money', name: T('Tricks piled up', 'Opgestapelde trucs', 'Pièges empilés', 'Tricks im Stapel'),
      plain: T('Several tricks at once, right at the moment you pay or agree.',
        'Meerdere trucs tegelijk, net op het moment dat je betaalt of akkoord gaat.',
        'Plusieurs pièges à la fois, juste au moment de payer ou d\'accepter.',
        'Mehrere Tricks gleichzeitig, genau in dem Moment, in dem du zahlst oder zustimmst.') }
  };

  const CODES = {
    countdown: { p: 'P1', stake: 'money',
      title: T('Countdown timer', 'Afteltimer', 'Compte à rebours', 'Countdown-Timer'),
      explain: T('A clock counting down makes you rush. Many of these clocks just start again when you reload the page.',
        'Een aftellende klok jaagt je op. Veel van die klokken beginnen gewoon opnieuw als je de pagina herlaadt.',
        'Une horloge qui décompte pousse à se presser. Beaucoup repartent de zéro quand on recharge la page.',
        'Eine Uhr, die herunterzählt, setzt dich unter Druck. Viele dieser Uhren starten einfach neu, wenn du die Seite neu lädst.'),
      ask: T('Would I still buy this if the timer was not there?', 'Zou ik dit ook kopen als die timer er niet stond?', 'Est-ce que j\'achèterais ceci sans ce minuteur ?', 'Würde ich das auch kaufen, wenn der Timer nicht da wäre?') },
    fake_urgency: { p: 'P1', stake: 'money',
      title: T('Rush words', 'Haastwoorden', 'Mots qui pressent', 'Drängel-Wörter'),
      explain: T('Words like "only today" push you to decide now, before you can think or compare.',
        'Woorden als "alleen vandaag" duwen je om nu te beslissen, voor je kan nadenken of vergelijken.',
        'Des mots comme « aujourd\'hui seulement » poussent à décider tout de suite, avant de réfléchir ou de comparer.',
        'Wörter wie „nur heute“ drängen dich, jetzt zu entscheiden, bevor du nachdenken oder vergleichen kannst.'),
      ask: T('Would I still want this tomorrow?', 'Zou ik dit morgen ook nog willen?', 'Est-ce que j\'en voudrais encore demain ?', 'Würde ich das morgen auch noch wollen?') },
    false_scarcity: { p: 'P1', stake: 'money',
      title: T('"Almost gone" claim', '"Bijna op"-bewering', '« Presque épuisé »', '„Fast ausverkauft“-Behauptung'),
      explain: T('The page says only a few are left. You cannot check that, and it is meant to make you grab it quickly.',
        'De pagina zegt dat er nog maar een paar zijn. Dat kan je niet nagaan, en het moet je snel doen toehappen.',
        'La page dit qu\'il n\'en reste que quelques-uns. C\'est invérifiable, et fait pour vous faire acheter vite.',
        'Die Seite sagt, dass nur noch wenige da sind. Das kannst du nicht prüfen, und es soll dich zum schnellen Zugreifen bringen.'),
      ask: T('How could I check that this is true?', 'Hoe kan ik nagaan of dit klopt?', 'Comment vérifier que c\'est vrai ?', 'Wie kann ich prüfen, ob das stimmt?') },
    social_pressure: { p: 'P1', stake: 'money',
      title: T('"Others are buying"', '"Anderen kopen dit"', '« D\'autres achètent »', '„Andere kaufen gerade“'),
      explain: T('Showing how many people are looking or buying makes you feel you must be quick too.',
        'Tonen hoeveel mensen kijken of kopen geeft je het gevoel dat jij ook snel moet zijn.',
        'Afficher combien de gens regardent ou achètent donne l\'impression qu\'il faut se dépêcher aussi.',
        'Wenn angezeigt wird, wie viele Leute schauen oder kaufen, fühlst du dich, als müsstest du auch schnell sein.'),
      ask: T('Do I want this, or do I just not want to miss out?', 'Wil ik dit, of wil ik gewoon niets missen?', 'Est-ce que je le veux, ou ai-je juste peur de rater quelque chose ?', 'Will ich das wirklich, oder habe ich nur Angst, etwas zu verpassen?') },
    preticked_addon: { p: 'P2', stake: 'money',
      title: T('Extra already ticked', 'Extra al aangevinkt', 'Option déjà cochée', 'Extra schon angekreuzt'),
      explain: T('A paid extra was switched on for you. If you do not untick it, you pay for something you never chose.',
        'Een betaalde extra stond al aan. Vink je die niet uit, dan betaal je voor iets wat je nooit koos.',
        'Une option payante est déjà activée. Sans la décocher, vous payez quelque chose que vous n\'avez pas choisi.',
        'Ein kostenpflichtiges Extra wurde für dich eingeschaltet. Wenn du den Haken nicht entfernst, zahlst du für etwas, das du nie gewählt hast.'),
      ask: T('Did I ask for this extra?', 'Heb ik om deze extra gevraagd?', 'Ai-je demandé cette option ?', 'Habe ich dieses Extra bestellt?') },
    preticked_extra: { p: 'P2', stake: 'money',
      title: T('Extra already ticked', 'Extra al aangevinkt', 'Option déjà cochée', 'Extra schon angekreuzt'),
      explain: T('Something extra was switched on for you, like a hotel search or an insurance offer. If you do not untick it, you get it without having asked.',
        'Er stond al iets extra aan, zoals een hotelzoektocht of een verzekeringsaanbod. Vink je het niet uit, dan krijg je het zonder dat je erom vroeg.',
        'Une option en plus est déjà activée, comme une recherche d\'hôtel ou une offre d\'assurance. Sans la décocher, vous l\'obtenez sans l\'avoir demandée.',
        'Etwas Zusätzliches ist für dich schon eingeschaltet, etwa eine Hotelsuche oder eine Versicherung. Entfernst du den Haken nicht, bekommst du es ungefragt.'),
      ask: T('Did I ask for this?', 'Heb ik hierom gevraagd?', 'Ai-je demandé cela ?', 'Habe ich darum gebeten?') },
    drip_pricing: { p: 'P2', stake: 'money',
      title: T('Fee added later', 'Kosten komen er later bij', 'Frais ajoutés plus tard', 'Gebühr kommt später dazu'),
      explain: T('The first price looks low. Extra fees only appear at a later step, when you have already decided.',
        'De eerste prijs lijkt laag. Extra kosten verschijnen pas in een latere stap, als je al beslist hebt.',
        'Le premier prix paraît bas. Des frais ne s\'ajoutent qu\'à une étape suivante, quand la décision est déjà prise.',
        'Der erste Preis wirkt niedrig. Zusätzliche Gebühren tauchen erst in einem späteren Schritt auf, wenn du dich schon entschieden hast.'),
      ask: T('What is the total price, with everything?', 'Wat is de totaalprijs, met alles erbij?', 'Quel est le prix total, tout compris ?', 'Wie hoch ist der Gesamtpreis mit allem?') },
    hidden_fee: { p: 'P2', stake: 'money',
      title: T('Fee not in the price', 'Kosten niet in de prijs', 'Frais hors du prix affiché', 'Gebühr nicht im Preis'),
      explain: T('There is a fee that the big price does not include. You find it in small print or "at checkout".',
        'Er is een kost die niet in de grote prijs zit. Je vindt ze in de kleine lettertjes of "bij het afrekenen".',
        'Il y a des frais que le prix affiché ne comprend pas. Ils sont en petits caractères ou « au paiement ».',
        'Es gibt eine Gebühr, die im großen Preis nicht enthalten ist. Du findest sie im Kleingedruckten oder „an der Kasse“.'),
      ask: T('What will I really pay in the end?', 'Wat betaal ik uiteindelijk echt?', 'Combien vais-je vraiment payer au final ?', 'Was zahle ich am Ende wirklich?') },
    asymmetric_choice: { p: 'P3', stake: 'data',
      title: T('Yes is big, no is small', 'Ja is groot, nee is klein', 'Oui en grand, non en petit', 'Ja ist groß, Nein ist klein'),
      explain: T('The button that suits the company is big and bright. The other choice is made easy to overlook.',
        'De knop die het bedrijf goed uitkomt is groot en fel. De andere keuze zie je makkelijk over het hoofd.',
        'Le bouton qui arrange l\'entreprise est grand et voyant. L\'autre choix se remarque à peine.',
        'Der Button, der dem Unternehmen nützt, ist groß und auffällig. Die andere Wahl übersieht man leicht.'),
      ask: T('What would I pick if both buttons looked the same?', 'Wat zou ik kiezen als beide knoppen er hetzelfde uitzagen?', 'Que choisirais-je si les deux boutons étaient identiques ?', 'Was würde ich wählen, wenn beide Buttons gleich aussähen?') },
    confirmshaming: { p: 'P3', stake: 'money',
      title: T('Guilt-trip button', 'Schuldgevoel-knop', 'Bouton culpabilisant', 'Schuldgefühl-Button'),
      explain: T('The "no" option is worded to make you feel silly or mean for choosing it.',
        'De "nee"-optie is zo geschreven dat je je dom of gemeen voelt als je ze kiest.',
        'L\'option « non » est écrite pour que vous vous sentiez bête ou méchant en la choisissant.',
        'Die „Nein“-Option ist so formuliert, dass du dich dumm oder gemein fühlst, wenn du sie wählst.'),
      ask: T('Am I choosing this, or just avoiding feeling bad?', 'Kies ik dit zelf, of wil ik me gewoon niet schuldig voelen?', 'Est-ce mon choix, ou est-ce que j\'évite juste de culpabiliser ?', 'Entscheide ich das selbst, oder will ich nur kein schlechtes Gewissen haben?') },
    buried_reject: { p: 'P3', stake: 'data',
      title: T('"No" is hidden', '"Nee" is verstopt', 'Le « non » est caché', '„Nein“ ist versteckt'),
      explain: T('Accepting takes one click. Refusing takes several screens, so most people give up and accept.',
        'Aanvaarden kost één klik. Weigeren kost meerdere schermen, dus de meeste mensen geven op en aanvaarden.',
        'Accepter prend un clic. Refuser demande plusieurs écrans, alors la plupart abandonnent et acceptent.',
        'Zustimmen dauert einen Klick. Ablehnen dauert mehrere Bildschirme, deshalb geben die meisten auf und stimmen zu.'),
      ask: T('Why is saying no so much more work than saying yes?', 'Waarom is nee zeggen zoveel meer werk dan ja zeggen?', 'Pourquoi dire non demande-t-il bien plus d\'efforts que dire oui ?', 'Warum ist Nein sagen so viel mehr Aufwand als Ja sagen?') },
    data_grab: { p: 'P3', stake: 'data',
      title: T('Sharing switched on for you', 'Delen staat al aan', 'Partage déjà activé', 'Teilen schon für dich eingeschaltet'),
      explain: T('Switches that share your data are already on. Nobody asked you first.',
        'Schakelaars die je gegevens delen staan al aan. Niemand vroeg het je eerst.',
        'Des réglages qui partagent vos données sont déjà activés. Personne ne vous l\'a demandé.',
        'Schalter, die deine Daten weitergeben, sind schon an. Niemand hat dich vorher gefragt.'),
      ask: T('Who gets my data if I just click on?', 'Wie krijgt mijn gegevens als ik gewoon doorklik?', 'Qui reçoit mes données si je clique sans regarder ?', 'Wer bekommt meine Daten, wenn ich einfach weiterklicke?') },
    virtual_currency: { p: 'P4', stake: 'money',
      title: T('Prices in game money', 'Prijzen in spelgeld', 'Prix en monnaie de jeu', 'Preise in Spielgeld'),
      explain: T('Prices are in a made-up currency, so it is hard to see what something costs in real money.',
        'Prijzen staan in een verzonnen munt, zodat je moeilijk ziet wat iets in echt geld kost.',
        'Les prix sont dans une monnaie inventée : difficile de voir ce que ça coûte en vrai argent.',
        'Die Preise stehen in einer erfundenen Währung, deshalb ist schwer zu sehen, was etwas in echtem Geld kostet.'),
      ask: T('What does this cost in real money?', 'Wat kost dit in echt geld?', 'Combien ça coûte en argent réel ?', 'Was kostet das in echtem Geld?') },
    odd_bundles: { p: 'P4', stake: 'money',
      title: T('Packs never match the price', 'Pakketten passen nooit', 'Les lots ne tombent jamais juste', 'Pakete passen nie zum Preis'),
      explain: T('No pack gives exactly what the item costs. You must buy more than you need, and the rest sits unused.',
        'Geen pakket geeft precies wat het item kost. Je moet meer kopen dan nodig, en de rest blijft ongebruikt.',
        'Aucun lot ne donne juste ce que coûte l\'objet. Il faut acheter plus que nécessaire, et le reste dort.',
        'Kein Paket enthält genau so viel, wie der Gegenstand kostet. Du musst mehr kaufen als nötig, und der Rest bleibt ungenutzt.'),
      ask: T('How much will be left over, and what is that worth?', 'Hoeveel hou ik over, en wat is dat waard?', 'Combien en restera-t-il, et pour quelle valeur ?', 'Wie viel bleibt übrig, und was ist das wert?') },
    cancel_friction: { p: 'P5', stake: 'money',
      title: T('Hard to cancel', 'Moeilijk op te zeggen', 'Difficile à résilier', 'Schwer zu kündigen'),
      explain: T('Stopping is made hard: a minimum time, a fee, a waiting period, or only by phone or letter.',
        'Stoppen is moeilijk gemaakt: een minimumduur, een kost, een wachttijd, of alleen per telefoon of brief.',
        'Arrêter est rendu difficile : durée minimale, frais, préavis, ou seulement par téléphone ou courrier.',
        'Aufhören wird schwer gemacht: Mindestlaufzeit, Gebühr, Wartefrist oder nur per Telefon oder Brief.'),
      ask: T('How exactly do I stop this, and what does stopping cost?', 'Hoe stop ik hier precies mee, en wat kost stoppen?', 'Comment arrêter exactement, et combien ça coûte ?', 'Wie genau höre ich auf, und was kostet das Aufhören?') },
    no_opt_out_loop: { p: 'P6', stake: 'attention',
      title: T('No off switch', 'Geen uitknop', 'Pas de bouton stop', 'Kein Ausschalter'),
      explain: T('The app is built to keep you going and gives you no way to turn that off.',
        'De app is gemaakt om je bezig te houden en geeft je geen manier om dat uit te zetten.',
        'L\'appli est conçue pour vous retenir et ne donne aucun moyen de couper ça.',
        'Die App ist darauf gebaut, dich dabeizuhalten, und gibt dir keine Möglichkeit, das auszuschalten.'),
      ask: T('Who decides when I stop: me or the app?', 'Wie beslist wanneer ik stop: ik of de app?', 'Qui décide quand j\'arrête : moi ou l\'appli ?', 'Wer entscheidet, wann ich aufhöre: ich oder die App?') },
    streak_pressure: { p: 'P6', stake: 'attention',
      title: T('Streak pressure', 'Reeksdruk', 'Pression de la série', 'Serien-Druck'),
      explain: T('You are told you will lose your streak, so you come back out of fear, not because you want to.',
        'Je krijgt te horen dat je je reeks verliest, dus kom je terug uit angst en niet omdat je het wil.',
        'On vous dit que vous allez perdre votre série : vous revenez par peur, pas par envie.',
        'Dir wird gesagt, dass du deine Serie verlierst, also kommst du aus Angst zurück und nicht, weil du willst.'),
      ask: T('What do I really lose if the streak ends?', 'Wat verlies ik echt als de reeks stopt?', 'Qu\'est-ce que je perds vraiment si la série s\'arrête ?', 'Was verliere ich wirklich, wenn die Serie endet?') },
    autoplay: { p: 'P6', stake: 'attention',
      title: T('Plays on by itself', 'Speelt vanzelf verder', 'Lecture qui continue seule', 'Spielt von allein weiter'),
      explain: T('The next one starts by itself, so stopping takes effort and going on takes none.',
        'De volgende start vanzelf, dus stoppen kost moeite en doorgaan niet.',
        'Le suivant démarre tout seul : arrêter demande un effort, continuer n\'en demande aucun.',
        'Das Nächste startet von selbst, deshalb kostet Aufhören Mühe und Weitermachen keine.'),
      ask: T('Did I choose to watch the next one?', 'Heb ik gekozen om de volgende te kijken?', 'Ai-je choisi de regarder le suivant ?', 'Habe ich mich entschieden, das Nächste zu schauen?') },
    hidden_bot: { p: 'P7', stake: 'data',
      title: T('A bot posing as a person', 'Een bot die zich als mens voordoet', 'Un robot qui se fait passer pour une personne', 'Ein Bot, der sich als Mensch ausgibt'),
      explain: T('This "person" has a human name, but the page does not clearly say it is a computer program.',
        'Deze "persoon" heeft een mensennaam, maar de pagina zegt niet duidelijk dat het een computerprogramma is.',
        'Cette « personne » porte un prénom humain, mais la page ne dit pas clairement que c\'est un programme.',
        'Diese „Person“ hat einen Menschennamen, aber die Seite sagt nicht klar, dass es ein Computerprogramm ist.'),
      ask: T('Would I say the same things if I knew it was a program?', 'Zou ik hetzelfde vertellen als ik wist dat het een programma is?', 'Dirais-je la même chose en sachant que c\'est un programme ?', 'Würde ich dasselbe erzählen, wenn ich wüsste, dass es ein Programm ist?') },
    contact_gated: { p: 'P7', stake: 'money',
      title: T('Help only after login', 'Hulp pas na inloggen', 'Aide seulement après connexion', 'Hilfe nur nach Anmeldung'),
      explain: T('You can only reach a person after logging in. Without an account, or locked out, you are stuck.',
        'Je bereikt pas iemand na het inloggen. Zonder account, of buitengesloten, zit je vast.',
        'On ne joint quelqu\'un qu\'après connexion. Sans compte, ou bloqué, on reste coincé.',
        'Einen Menschen erreichst du erst nach dem Einloggen. Ohne Konto oder wenn du ausgesperrt bist, steckst du fest.'),
      ask: T('How do I reach a person if I cannot log in?', 'Hoe bereik ik een mens als ik niet kan inloggen?', 'Comment joindre quelqu\'un si je ne peux pas me connecter ?', 'Wie erreiche ich einen Menschen, wenn ich mich nicht einloggen kann?') },
    stacked_pressure: { p: 'P8', stake: 'money',
      title: T('Several tricks at once', 'Meerdere trucs tegelijk', 'Plusieurs pièges à la fois', 'Mehrere Tricks gleichzeitig'),
      explain: T('More than one pressure trick is used right where you pay or agree. Together they are much stronger.',
        'Er wordt meer dan één druktruc gebruikt, net waar je betaalt of akkoord gaat. Samen werken ze veel sterker.',
        'Plus d\'un moyen de pression est utilisé là où l\'on paie ou accepte. Ensemble, ils sont bien plus forts.',
        'Es wird mehr als ein Drucktrick benutzt, genau dort, wo du zahlst oder zustimmst. Zusammen wirken sie viel stärker.'),
      ask: T('If I wait ten minutes, do I still want this?', 'Als ik tien minuten wacht, wil ik dit dan nog?', 'Si j\'attends dix minutes, est-ce que je le veux encore ?', 'Wenn ich zehn Minuten warte, will ich das dann noch?') },
    payment_pressure: { p: 'P8', stake: 'safety',
      title: T('Pay now, or else', 'Betaal nu, of anders', 'Payez tout de suite, sinon', 'Zahl jetzt, sonst …'),
      explain: T('You are told to pay fast or something bad will happen. Real companies give you time. Scammers do not.',
        'Je moet snel betalen of er gebeurt iets ergs. Echte bedrijven geven je tijd. Oplichters niet.',
        'On vous dit de payer vite, sinon il arrivera quelque chose. Les vraies entreprises laissent du temps. Les escrocs, non.',
        'Dir wird gesagt, dass du schnell zahlen sollst, sonst passiert etwas Schlimmes. Echte Unternehmen lassen dir Zeit. Betrüger nicht.'),
      ask: T('Who can I ask before I pay?', 'Aan wie kan ik het vragen voor ik betaal?', 'À qui puis-je demander avant de payer ?', 'Wen kann ich fragen, bevor ich zahle?') },
    impersonation: { p: 'P7', stake: 'safety',
      title: T('May not be who it says', 'Misschien niet wie het zegt', 'Peut-être pas qui il prétend être', 'Vielleicht nicht der, der es vorgibt'),
      explain: T('The page acts like a delivery firm, a bank or the government and asks for money or card details. That is how fake pages work.',
        'De pagina doet zich voor als pakketdienst, bank of overheid en vraagt geld of kaartgegevens. Zo werken valse pagina\'s.',
        'La page se présente comme un livreur, une banque ou l\'État et demande de l\'argent ou une carte. C\'est ainsi que font les fausses pages.',
        'Die Seite tut so, als wäre sie ein Paketdienst, eine Bank oder eine Behörde, und verlangt Geld oder Kartendaten. So arbeiten gefälschte Seiten.'),
      ask: T('Did I get here from a message, and does the web address really belong to them?', 'Kwam ik hier via een bericht, en is dit webadres echt van hen?', 'Suis-je arrivé ici par un message, et l\'adresse du site est-elle vraiment la leur ?', 'Bin ich über eine Nachricht hierher gekommen, und gehört diese Webadresse wirklich dem Unternehmen?') },
    scam_signs: { p: 'P7', stake: 'safety',
      title: T('Looks like a fake page', 'Lijkt een valse pagina', 'Ressemble à une fausse page', 'Sieht aus wie eine gefälschte Seite'),
      explain: T('This page uses tricks that scam and phishing pages use to get your passwords, codes or money.',
        'Deze pagina gebruikt trucs van oplichters en phishing om je wachtwoord, codes of geld te krijgen.',
        'Cette page utilise des ruses de pages d\'arnaque et d\'hameçonnage pour obtenir mots de passe, codes ou argent.',
        'Diese Seite nutzt Tricks, die Betrugs- und Phishing-Seiten verwenden, um an deine Passwörter, Codes oder dein Geld zu kommen.'),
      ask: T('Did I come here from a message, and would the real company ever ask me this?', 'Kwam ik hier via een bericht, en zou het echte bedrijf dit ooit vragen?', 'Suis-je arrivé ici par un message, et la vraie entreprise me demanderait-elle cela ?', 'Bin ich über eine Nachricht hierher gekommen, und würde das echte Unternehmen so etwas je verlangen?') },
    secrecy_request: { p: 'P7', stake: 'safety',
      title: T('Asks you to keep it secret', 'Vraagt je om het geheim te houden', 'Vous demande de garder le secret', 'Will, dass du es geheim hältst'),
      explain: T('Someone who asks you to tell nobody does not want an adult or a friend to warn you.',
        'Wie je vraagt om het aan niemand te vertellen, wil niet dat een volwassene of vriend je waarschuwt.',
        'Celui qui demande de n\'en parler à personne ne veut pas qu\'un adulte ou un ami vous mette en garde.',
        'Wer dich bittet, es niemandem zu erzählen, will nicht, dass ein Erwachsener oder eine Freundin dich warnt.'),
      ask: T('Why may nobody else know about this?', 'Waarom mag niemand anders dit weten?', 'Pourquoi personne d\'autre ne doit-il le savoir ?', 'Warum darf sonst niemand davon wissen?') }
  };

  // What to do: one concrete next step per kind of trick, so Veto does not only warn.
  const TODO = {
    countdown: T('Ignore the clock. Close the tab and come back later: the same offer is usually still there.', 'Negeer de klok. Sluit het tabblad en kom later terug: meestal staat hetzelfde aanbod er nog.', 'Ignorez le compte à rebours. Fermez l\'onglet et revenez plus tard : l\'offre est souvent toujours là.', 'Ignoriere die Uhr. Schließe den Tab und komm später wieder: Das Angebot ist meistens noch da.'),
    fake_urgency: T('Take your time. Compare the price on another site before you decide.', 'Neem je tijd. Vergelijk de prijs op een andere site voor je beslist.', 'Prenez votre temps. Comparez le prix sur un autre site avant de décider.', 'Nimm dir Zeit. Vergleiche den Preis auf einer anderen Seite, bevor du dich entscheidest.'),
    false_scarcity: T('Don\'t let \'only a few left\' rush you. Check another shop or come back later.', 'Laat \'nog maar een paar\' je niet opjagen. Kijk bij een andere winkel of kom later terug.', 'Ne vous laissez pas presser par « plus que quelques-uns ». Regardez ailleurs ou revenez plus tard.', 'Lass dich von „nur noch wenige“ nicht hetzen. Schau in einem anderen Shop nach oder komm später wieder.'),
    social_pressure: T('What others buy says nothing about what you need. Decide on your own budget.', 'Wat anderen kopen zegt niets over wat jij nodig hebt. Beslis op basis van je eigen budget.', 'Ce que les autres achètent ne dit rien de vos besoins. Décidez selon votre budget.', 'Was andere kaufen, sagt nichts darüber, was du brauchst. Entscheide nach deinem eigenen Budget.'),
    preticked_addon: T('Untick the extras you did not choose, then check the total again before you pay.', 'Vink de extra\'s uit die je niet koos en kijk het totaal opnieuw na voor je betaalt.', 'Décochez les options que vous n\'avez pas choisies et revérifiez le total avant de payer.', 'Entferne die Haken bei Extras, die du nicht gewählt hast, und prüfe die Summe noch einmal, bevor du zahlst.'),
    preticked_extra: T('Untick what you did not ask for: newsletters, sharing, extra services.', 'Vink uit wat je niet vroeg: nieuwsbrieven, delen, extra diensten.', 'Décochez ce que vous n\'avez pas demandé : newsletters, partage, services en plus.', 'Entferne die Haken bei allem, worum du nicht gebeten hast: Newsletter, Weitergabe, Zusatzleistungen.'),
    drip_pricing: T('Go to the last step and compare that total, not the first price, with other sites.', 'Ga naar de laatste stap en vergelijk dat totaal, niet de eerste prijs, met andere sites.', 'Allez jusqu\'à la dernière étape et comparez ce total, pas le premier prix, avec d\'autres sites.', 'Geh bis zum letzten Schritt und vergleiche diese Summe, nicht den ersten Preis, mit anderen Seiten.'),
    hidden_fee: T('Ask what the fee is for. If you cannot avoid it, count it in the price you compare.', 'Vraag waarvoor de kosten dienen. Kun je ze niet vermijden, tel ze dan mee in de prijs die je vergelijkt.', 'Demandez à quoi servent ces frais. S\'ils sont inévitables, comptez-les dans le prix que vous comparez.', 'Frag nach, wofür die Gebühr ist. Wenn du sie nicht vermeiden kannst, rechne sie in den Preis ein, den du vergleichst.'),
    asymmetric_choice: T('Look for the smaller \'refuse\' or \'settings\' option. Refusing must be as easy as accepting.', 'Zoek de kleinere optie \'weigeren\' of \'instellingen\'. Weigeren moet even makkelijk zijn als aanvaarden.', 'Cherchez l\'option plus discrète « refuser » ou « paramètres ». Refuser doit être aussi simple qu\'accepter.', 'Such nach der kleineren Option „Ablehnen“ oder „Einstellungen“. Ablehnen muss genauso einfach sein wie Zustimmen.'),
    confirmshaming: T('Ignore the guilt trip. Click the option you actually want.', 'Trap niet in het schuldgevoel. Klik op wat je echt wilt.', 'Ignorez la culpabilisation. Cliquez sur ce que vous voulez vraiment.', 'Lass dir kein schlechtes Gewissen machen. Klick auf das, was du wirklich willst.'),
    buried_reject: T('Open the settings, switch everything off except what is needed, then save.', 'Open de instellingen, zet alles uit behalve wat nodig is en sla op.', 'Ouvrez les paramètres, désactivez tout sauf le nécessaire, puis enregistrez.', 'Öffne die Einstellungen, schalte alles aus außer dem Nötigen und speichere.'),
    data_grab: T('Switch off every sharing option you did not choose (partners, \'legitimate interest\', newsletters) before you continue. Saying no must not cost you anything.', 'Zet elke deeloptie uit die je niet zelf koos (partners, \'gerechtvaardigd belang\', nieuwsbrieven) voor je verdergaat. Nee zeggen mag je niets kosten.', 'Désactivez chaque option de partage que vous n\'avez pas choisie (partenaires, « intérêt légitime », newsletters) avant de continuer. Refuser ne doit rien vous coûter.', 'Schalte jede Weitergabe aus, die du nicht selbst gewählt hast (Partner, „berechtigtes Interesse“, Newsletter), bevor du weitermachst. Nein zu sagen darf dich nichts kosten.'),
    virtual_currency: T('Work out the price in real money before you buy, and set yourself a spending limit.', 'Reken de prijs om naar echt geld voor je koopt, en spreek een limiet af met jezelf.', 'Calculez le prix en argent réel avant d\'acheter, et fixez-vous une limite de dépenses.', 'Rechne den Preis in echtes Geld um, bevor du kaufst, und setze dir ein Ausgabenlimit.'),
    odd_bundles: T('Buy the smallest pack that covers it, or wait: leftover coins push you to spend again.', 'Koop het kleinste pakket dat volstaat, of wacht: overgebleven munten duwen je om opnieuw te kopen.', 'Achetez le plus petit lot suffisant, ou attendez : le reste vous pousse à racheter.', 'Kauf das kleinste Paket, das reicht, oder warte: Übrige Münzen verleiten dich, noch einmal zu kaufen.'),
    cancel_friction: T('Not signed up yet? Note how to cancel first. Want to stop now? Cancel in writing (e-mail or letter) as well, and keep proof.', 'Nog niet ingeschreven? Noteer eerst hoe je opzegt. Wil je nu stoppen? Zeg ook schriftelijk op (e-mail of brief) en bewaar het bewijs.', 'Pas encore inscrit ? Notez d\'abord comment résilier. Vous voulez arrêter maintenant ? Résiliez aussi par écrit (e-mail ou lettre) et gardez une preuve.', 'Noch nicht angemeldet? Notiere dir zuerst, wie man kündigt. Willst du jetzt aufhören? Kündige zusätzlich schriftlich (E-Mail oder Brief) und bewahre einen Nachweis auf.'),
    no_opt_out_loop: T('Look in the settings for a way to switch this off, or set your own time limit.', 'Zoek in de instellingen hoe je dit uitzet, of stel zelf een tijdslimiet in.', 'Cherchez dans les paramètres comment désactiver cela, ou fixez-vous une limite de temps.', 'Such in den Einstellungen nach einer Möglichkeit, das abzuschalten, oder setz dir selbst ein Zeitlimit.'),
    streak_pressure: T('A streak is not worth the stress. Skipping a day is fine; turn off the reminders if they nag.', 'Een reeks is geen stress waard. Een dag overslaan mag; zet de meldingen uit als ze zeuren.', 'Une série ne vaut pas le stress. Sauter un jour, c\'est permis ; coupez les rappels s\'ils insistent.', 'Eine Serie ist den Stress nicht wert. Einen Tag auszulassen ist in Ordnung; schalte die Erinnerungen aus, wenn sie nerven.'),
    autoplay: T('Turn off autoplay in the settings, or stop when the episode you chose ends.', 'Zet automatisch afspelen uit in de instellingen, of stop als de aflevering die je koos gedaan is.', 'Désactivez la lecture automatique, ou arrêtez-vous à la fin de l\'épisode choisi.', 'Schalte Autoplay in den Einstellungen aus, oder hör auf, wenn die Folge, die du gewählt hast, zu Ende ist.'),
    hidden_bot: T('Ask the chat: \'Am I talking to a person or a bot?\' For important things, ask for a person.', 'Vraag in de chat: \'Praat ik met een mens of een bot?\' Vraag een mens voor belangrijke zaken.', 'Demandez dans le chat : « Je parle à une personne ou à un robot ? » Pour l\'important, demandez une personne.', 'Frag im Chat: „Spreche ich mit einem Menschen oder einem Bot?“ Bei wichtigen Dingen verlange einen Menschen.'),
    contact_gated: T('Find a phone number or e-mail address before you sign up, so you can reach them later.', 'Zoek een telefoonnummer of e-mailadres voor je inschrijft, zodat je hen later kunt bereiken.', 'Trouvez un numéro ou une adresse e-mail avant de vous inscrire, pour pouvoir les joindre plus tard.', 'Such eine Telefonnummer oder E-Mail-Adresse, bevor du dich anmeldest, damit du sie später erreichen kannst.'),
    stacked_pressure: T('Step away for ten minutes. If you still want it, check the total and the cancel terms first.', 'Wacht tien minuten. Wil je het dan nog, kijk dan eerst het totaal en de opzegregels na.', 'Faites une pause de dix minutes. Si vous le voulez encore, vérifiez d\'abord le total et la résiliation.', 'Geh zehn Minuten weg. Wenn du es danach noch willst, prüfe zuerst die Summe und die Kündigungsbedingungen.'),
    payment_pressure: T('Don\'t pay. Contact the company through its own website or app, not this page, and ask if it is real.', 'Betaal niet. Contacteer het bedrijf via zijn eigen website of app, niet via deze pagina, en vraag of het klopt.', 'Ne payez pas. Contactez l\'entreprise via son propre site ou appli, pas cette page, et demandez si c\'est vrai.', 'Zahl nicht. Wende dich an das Unternehmen über seine eigene Website oder App, nicht über diese Seite, und frag, ob es echt ist.'),
    impersonation: T('Close this page. Type the company\'s address yourself, or open its app, and check there.', 'Sluit deze pagina. Typ het adres van het bedrijf zelf in, of open de app, en kijk daar.', 'Fermez cette page. Tapez vous-même l\'adresse de l\'entreprise, ou ouvrez son appli, et vérifiez là.', 'Schließe diese Seite. Tipp die Adresse des Unternehmens selbst ein oder öffne seine App und prüfe dort nach.'),
    secrecy_request: T('Tell an adult or a friend you trust, exactly because you were asked not to. Keep the messages.', 'Vertel het aan een volwassene of vriend die je vertrouwt, juist omdat het niet mocht. Bewaar de berichten.', 'Parlez-en à un adulte ou un ami de confiance, justement parce qu\'on vous l\'a interdit. Gardez les messages.', 'Sag es einer erwachsenen Person oder einem Freund, dem du vertraust, gerade weil man dich gebeten hat, es nicht zu tun. Behalte die Nachrichten.'),
    scam_signs: T('Close the page and type nothing here.', 'Sluit de pagina en typ hier niets.', 'Fermez la page et ne tapez rien ici.', 'Schließe die Seite und gib hier nichts ein.')
  };
  const SIGN_DO = {
    clickfix: T('Do not paste anything: a real check never asks you to run a command.', 'Plak niets: een echte controle vraagt nooit een opdracht uit te voeren.', 'Ne collez rien : un vrai contrôle ne demande jamais d\'exécuter une commande.', 'Füge nichts ein: Eine echte Prüfung verlangt nie, dass du einen Befehl ausführst.'),
    alarm: T('Do not call the number. Close the browser, even by force: your device is fine.', 'Bel het nummer niet. Sluit de browser, desnoods geforceerd: je toestel is in orde.', 'N\'appelez pas le numéro. Fermez le navigateur, même de force : votre appareil va bien.', 'Ruf die Nummer nicht an. Schließe den Browser, notfalls mit Gewalt: Deinem Gerät geht es gut.'),
    seed: T('Never type a recovery phrase on a website: whoever has it owns your wallet.', 'Typ nooit een herstelzin op een website: wie hem heeft, bezit je wallet.', 'Ne tapez jamais une phrase de récupération sur un site : qui l\'a possède votre portefeuille.', 'Gib nie eine Wiederherstellungsphrase auf einer Website ein: Wer sie hat, dem gehört dein Wallet.'),
    insecure: T('Do not type a password or card here. Go to the site by typing its address yourself.', 'Typ hier geen wachtwoord of kaart. Ga naar de site door zelf het adres te typen.', 'Ne tapez ni mot de passe ni carte ici. Allez sur le site en tapant vous-même l\'adresse.', 'Gib hier kein Passwort und keine Karte ein. Geh auf die Seite, indem du die Adresse selbst eintippst.'),
    lookalike: T('Check the address letter by letter, or open the official app instead.', 'Controleer het adres letter per letter, of open de officiële app.', 'Vérifiez l\'adresse lettre par lettre, ou ouvrez plutôt l\'appli officielle.', 'Prüfe die Adresse Buchstabe für Buchstabe oder öffne stattdessen die offizielle App.'),
    fakewindow: T('Close it and open the real site in a new tab by typing its address.', 'Sluit het en open de echte site in een nieuw tabblad door het adres te typen.', 'Fermez-la et ouvrez le vrai site dans un nouvel onglet en tapant l\'adresse.', 'Schließe es und öffne die echte Seite in einem neuen Tab, indem du die Adresse eintippst.'),
    devicecode: T('Do not enter the code: only use codes you asked for yourself, on your own device.', 'Voer de code niet in: gebruik enkel codes die je zelf aanvroeg, op je eigen toestel.', 'N\'entrez pas le code : n\'utilisez que des codes demandés par vous, sur votre appareil.', 'Gib den Code nicht ein: Nutze nur Codes, die du selbst auf deinem eigenen Gerät angefordert hast.'),
    overask: T('No shop or refund form ever needs your PIN or bank password. Call your bank if unsure.', 'Geen winkel of terugbetaling heeft je pincode of bankwachtwoord nodig. Bel je bank bij twijfel.', 'Aucune boutique ni remboursement n\'a besoin de votre PIN ou mot de passe bancaire. Appelez votre banque.', 'Kein Shop und kein Erstattungsformular braucht deine PIN oder dein Bankpasswort. Ruf im Zweifel deine Bank an.'),
    qr: T('Do not scan it. Open the app or type the address yourself to check your account.', 'Scan hem niet. Open de app of typ zelf het adres om je account na te kijken.', 'Ne le scannez pas. Ouvrez l\'appli ou tapez l\'adresse vous-même pour vérifier votre compte.', 'Scanne ihn nicht. Öffne die App oder tipp die Adresse selbst ein, um dein Konto zu prüfen.'),
    receive: T('Do not fill in your card. To receive money you only ever give an account number.', 'Vul je kaart niet in. Om geld te ontvangen geef je alleen een rekeningnummer.', 'Ne donnez pas votre carte. Pour recevoir de l\'argent, un numéro de compte suffit.', 'Gib deine Karte nicht ein. Um Geld zu bekommen, reicht immer eine Kontonummer.'),
    invest: T('Pay nothing and leave no phone number. Nobody can promise a profit.', 'Betaal niets en laat geen telefoonnummer achter. Niemand kan winst beloven.', 'Ne payez rien et ne laissez pas votre numéro. Personne ne peut promettre un gain.', 'Zahl nichts und gib keine Telefonnummer an. Niemand kann einen Gewinn versprechen.'),
    prize: T('You did not win anything. Give no card details.', 'Je hebt niets gewonnen. Geef geen kaartgegevens.', 'Vous n\'avez rien gagné. Ne donnez aucune donnée de carte.', 'Du hast nichts gewonnen. Gib keine Kartendaten an.')
  };
  const SCAM_AFTER = T('Already typed something? Change that password, block your card through your bank\'s stop line, and report the page to your country\'s cybersecurity centre.', 'Al iets getypt? Wijzig dat wachtwoord, blokkeer je kaart via de blokkeerlijn van je bank, en meld de pagina bij het cyberveiligheidscentrum van je land.', 'Déjà tapé quelque chose ? Changez ce mot de passe, bloquez votre carte via la ligne d\'opposition de votre banque, et signalez la page au centre de cybersécurité de votre pays.', 'Schon etwas eingegeben? Ändere dieses Passwort, sperre deine Karte über die Sperrhotline deiner Bank und melde die Seite der Meldestelle deines Landes.');

  const GAP_TEXT = {
    min_term: T('The page says you can leave freely. The small print ties you in for a minimum time.',
      'De pagina zegt dat je vrij weg kan. De kleine lettertjes binden je voor een minimumduur.',
      'La page dit que vous partez quand vous voulez. Les petits caractères imposent une durée minimale.',
      'Die Seite sagt, du kannst jederzeit gehen. Das Kleingedruckte bindet dich für eine Mindestzeit.'),
    cancel_fee: T('The page sounds free of cost. The small print charges you for leaving early.',
      'De pagina klinkt kosteloos. De kleine lettertjes rekenen kosten aan als je vroeger stopt.',
      'La page semble sans frais. Les petits caractères font payer un départ anticipé.',
      'Die Seite klingt kostenlos. Das Kleingedruckte verlangt Geld für einen vorzeitigen Ausstieg.'),
    auto_renew: T('The page sounds like a one-off. The small print renews it by itself.',
      'De pagina klinkt als iets eenmaligs. Volgens de kleine lettertjes wordt het vanzelf verlengd.',
      'La page évoque un achat ponctuel. Les petits caractères prévoient un renouvellement automatique.',
      'Die Seite klingt nach einem einmaligen Kauf. Laut Kleingedrucktem verlängert es sich von selbst.'),
    notice_period: T('The page says you can stop when you like. The small print makes you announce it well in advance.',
      'De pagina zegt dat je kan stoppen wanneer je wil. De kleine lettertjes eisen dat je het ruim vooraf meldt.',
      'La page dit qu\'on arrête quand on veut. Les petits caractères exigent de prévenir bien à l\'avance.',
      'Die Seite sagt, du kannst aufhören, wann du willst. Das Kleingedruckte verlangt, dass du es lange im Voraus ankündigst.'),
    hidden_fee: T('The page says there are no costs. The small print lists a fee.',
      'De pagina zegt dat er geen kosten zijn. In de kleine lettertjes staat toch een kost.',
      'La page annonce zéro frais. Les petits caractères en mentionnent.',
      'Die Seite sagt, es gibt keine Kosten. Im Kleingedruckten steht doch eine Gebühr.'),
    free_trial_converts: T('The page says free. The small print turns it into a paid plan unless you stop in time.',
      'De pagina zegt gratis. Volgens de kleine lettertjes wordt het betalend als je niet op tijd stopt.',
      'La page dit gratuit. Les petits caractères en font une formule payante si l\'on n\'arrête pas à temps.',
      'Die Seite sagt kostenlos. Laut Kleingedrucktem wird es kostenpflichtig, wenn du nicht rechtzeitig aufhörst.'),
    cancel_channel: T('The page says cancelling is easy. The small print only allows it by phone, letter or in person.',
      'De pagina zegt dat opzeggen makkelijk is. Volgens de kleine lettertjes kan het alleen per telefoon, brief of ter plaatse.',
      'La page dit que résilier est simple. Les petits caractères ne l\'autorisent que par téléphone, courrier ou sur place.',
      'Die Seite sagt, Kündigen ist einfach. Laut Kleingedrucktem geht es nur per Telefon, Brief oder vor Ort.'),
    billed_upfront: T('The page shows a price per month. The small print bills a longer period up front, in one go.',
      'De pagina toont een prijs per maand. De kleine lettertjes factureren een langere periode vooraf, in één keer.',
      'La page affiche un prix par mois. Les petits caractères facturent une période plus longue d\'avance, en une fois.',
      'Die Seite zeigt einen Preis pro Monat. Das Kleingedruckte rechnet einen längeren Zeitraum im Voraus auf einmal ab.'),
    price_change: T('The page promises a fixed price. The small print lets the price go up.',
      'De pagina belooft een vaste prijs. Volgens de kleine lettertjes mag de prijs stijgen.',
      'La page promet un prix fixe. Les petits caractères permettent de l\'augmenter.',
      'Die Seite verspricht einen festen Preis. Laut Kleingedrucktem darf der Preis steigen.')
  };

  const HELP = {
    childfocus: { id: 'childfocus', name: 'Child Focus', contact: '116 000', url: 'https://childfocus.be' },
    safeonweb: { id: 'safeonweb', name: 'Safeonweb', contact: 'suspicious@safeonweb.be', url: 'https://safeonweb.be' },
    consumer: { id: 'consumer', name: 'FOD Economie / SPF Economie: ConsumerConnect', contact: 'consumerconnect.be', url: 'https://consumerconnect.be' },
    // General youth helplines, free and anonymous (numbers checked on awel.be and 103ecoute.be, 2026-12-11)
    awel: { id: 'awel', name: 'Awel', contact: '102', url: 'https://www.awel.be', lang: 'nl' },
    ecoute103: { id: 'ecoute103', name: 'Écoute 103', contact: '103', url: 'https://www.103ecoute.be', lang: 'fr' },
    // German-speaking Belgium (Ostbelgien): the 24-hour listening line, number checked on telefonhilfe.be, 2026-12-13
    telefonhilfe: { id: 'telefonhilfe', name: 'Telefonhilfe Ostbelgien', contact: '108', url: 'https://www.telefonhilfe.be', lang: 'de' }
  };
  // ---- One table of help lines per country; core/veto-msg.js and the views read it too ---------------------------
  // Source: each service's own site or a government/EU page, read 2026-12-22. A row may hold `child` (children and
  // young people), `abuse` (a child in danger or being hurt: threats, sextortion, grooming) and `crisis` (self-harm,
  // suicide). `runs116111` records whether 116 111 is known to work there. "Free", "day and night" and hours are said
  // only where the service's own words or listed hours confirm them. What a row does not name falls back to the
  // neutral entry, which claims nothing about any number. Belgium has several lines by language (HELP above and
  // core/veto-msg.js) and keeps its own routing, so it has no row here.
  // Left neutral on purpose: Liechtenstein (147 only inferred); the crisis role in Bulgaria (general support, 2022),
  // Croatia (one hospital, hours not confirmed) and Romania (Friday to Sunday only); Norway's child role (the general
  // line is not confirmed, 116 111 there is the abuse line).
  const SAY = {
    child: T('A line for children and young people.', 'Een lijn voor kinderen en jongeren.', 'Une ligne pour les enfants et les jeunes.', 'Ein Telefon für Kinder und Jugendliche.'),
    young: T('A line for young people.', 'Een lijn voor jongeren.', 'Une ligne pour les jeunes.', 'Ein Telefon für junge Menschen.'),
    everyone: T('A helpline for children and adults.', 'Een hulplijn voor kinderen en volwassenen.', 'Une ligne d’écoute pour les enfants et les adultes.', 'Ein Hilfetelefon für Kinder und Erwachsene.'),
    general: T('A general helpline.', 'Een algemene hulplijn.', 'Une ligne d’écoute générale.', 'Ein allgemeines Hilfetelefon.'),
    abuse: T('For a child or young person who is in danger or being hurt.', 'Voor een kind of jongere die in gevaar is of pijn wordt gedaan.', 'Pour un enfant ou un jeune en danger ou maltraité.', 'Für Kinder und Jugendliche, die in Gefahr sind oder misshandelt werden.'),
    crisis: T('Someone to talk to when things are very hard.', 'Iemand om mee te praten als het heel moeilijk gaat.', 'Quelqu’un à qui parler quand ça va très mal.', 'Jemand zum Reden, wenn es sehr schwer ist.'),
    adults: T('For adults.', 'Voor volwassenen.', 'Pour les adultes.', 'Für Erwachsene.')
  };
  const FACT = {
    f: T('Free.', 'Gratis.', 'Gratuit.', 'Kostenlos.'),
    a: T('Day and night.', 'Dag en nacht.', 'Jour et nuit.', 'Tag und Nacht.'),
    s: T('Open at set hours only.', 'Alleen op vaste uren open.', 'Ouvert à certaines heures seulement.', 'Nur zu bestimmten Zeiten erreichbar.')
  };
  // facts: f = free, a = day and night, s = set hours only, x = adults only
  function hl(who, name, contact, url, facts) {
    const parts = [SAY[facts && facts.indexOf('x') >= 0 ? 'adults' : who]];
    if (facts && facts.indexOf('x') >= 0) parts.unshift(SAY.crisis);
    ['f', 'a', 's'].forEach(function (k) { if (facts && facts.indexOf(k) >= 0) parts.push(FACT[k]); });
    const join = function (l) { return parts.map(function (p) { return p[l]; }).join(' '); };
    const o = { id: '', role: who === 'crisis' ? 'crisis' : 'youth', name: name, contact: contact, url: url, note: T(join('en'), join('nl'), join('fr'), join('de')) };
    if (facts && facts.indexOf('f') >= 0) o.free = true;
    if (facts && facts.indexOf('x') >= 0) o.adultOnly = true;
    return o;
  }
  const HELPLINES = {
    AT: { runs116111: false,
      child: { id: 'ratauf-draht', role: 'youth', name: 'Rat auf Draht', contact: '147', url: 'https://www.rataufdraht.at', free: true,
        note: T('Free and anonymous for children and young people in Austria, day and night.', 'Gratis en anoniem voor kinderen en jongeren in Oostenrijk, dag en nacht.', 'Gratuit et anonyme pour les enfants et les jeunes en Autriche, jour et nuit.', 'Kostenlos und anonym für Kinder und Jugendliche in Österreich, Tag und Nacht.') },
      crisis: hl('crisis', 'Telefonseelsorge', '142', 'https://www.telefonseelsorge.at/', 'a') },
    BG: { runs116111: true, child: hl('child', 'National Telephone Line for Children', '116 111', 'https://sacp.government.bg/', 'fa') },
    CH: { runs116111: false,
      child: { id: 'pro-juventute-147', role: 'youth', name: '147 Pro Juventute', contact: '147', url: 'https://www.147.ch', free: true,
        note: T('Free and anonymous for children and young people in Switzerland, day and night, by phone, chat or text.', 'Gratis en anoniem voor kinderen en jongeren in Zwitserland, dag en nacht, per telefoon, chat of sms.', 'Gratuit et anonyme pour les enfants et les jeunes en Suisse, jour et nuit, par téléphone, chat ou SMS.', 'Kostenlos und anonym für Kinder und Jugendliche in der Schweiz, Tag und Nacht, per Telefon, Chat oder SMS.') },
      crisis: hl('crisis', 'Die Dargebotene Hand', '143', 'https://www.143.ch/', '') },
    CY: { runs116111: true, child: hl('child', 'European Child and Adolescent Support Line', '116 111', 'https://uncrcpc.org.cy/', ''),
      crisis: hl('crisis', 'Cyprus Samaritans', '8000 7773', 'https://cyprussamaritans.org/', 'sx') },
    CZ: { runs116111: true, child: hl('child', 'Linka bezpečí', '116 111', 'https://mpsv.gov.cz/dusevni-pohoda-a-vztahy', 'fa'),
      crisis: hl('crisis', 'Linka první psychické pomoci', '116 123', 'https://linkapsychickepomoci.cz/', 'fax') },
    DE: { runs116111: true, child: hl('child', 'Nummer gegen Kummer', '116 111', 'https://www.nummergegenkummer.de/', 's'),
      crisis: hl('crisis', 'TelefonSeelsorge', '116 123', 'https://www.telefonseelsorge.de/', 'a') },
    DK: { runs116111: true, child: hl('child', 'BørneTelefonen', '116 111', 'https://bornsvilkar.dk/det-goer-vi/boernetelefonen/', 'fa'),
      crisis: hl('crisis', 'Livslinien', '70 201 201', 'https://www.livslinien.dk/', 's') },
    EE: { runs116111: true, child: hl('child', 'Lasteabi', '116 111', 'https://www.lasteabi.ee/en', 'fa'),
      crisis: hl('crisis', 'Emotional support helpline', '116 123', 'https://www.sotsiaalkindlustusamet.ee/en/child-and-adult-need-help/mental-health-crisis', 's') },
    ES: { runs116111: true, child: hl('child', 'Teléfono ANAR', '900 20 20 10', 'https://www.anar.org/', ''),
      crisis: hl('crisis', 'Línea 024', '024', 'https://www.sanidad.gob.es/linea024/home.htm', 'fa') },
    FI: { runs116111: true, child: hl('child', 'Lasten ja nuorten puhelin (MLL)', '116 111', 'https://www.nuortennetti.fi/apua-ja-tukea/lasten-ja-nuorten-puhelin/', 's'),
      crisis: hl('crisis', 'MIELI Kriisipuhelin', '09 2525 0111', 'https://mieli.fi/tukea-ja-apua/kriisipuhelin/', 'a') },
    FR: { runs116111: false, child: hl('child', 'Fil Santé Jeunes', '0800 235 236', 'https://www.filsantejeunes.com/', 'fs'),
      abuse: hl('abuse', 'Allô Enfance en Danger', '119', 'https://www.allo119.gouv.fr/', ''),
      crisis: hl('crisis', '3114', '3114', 'https://3114.fr/', 'a') },
    GB: { runs116111: false, child: hl('child', 'Childline', '0800 1111', 'https://www.childline.org.uk/get-support/contacting-childline/', 'a'),
      crisis: hl('crisis', 'Samaritans', '116 123', 'https://www.samaritans.org/how-we-can-help/contact-samaritan/', 'fa') },
    GR: { runs116111: true, child: hl('child', 'The Smile of the Child', '116 111', 'https://www.hamogelo.gr/gr/en/116111/', 'a'),
      crisis: hl('crisis', 'Klimaka', '1018', 'https://www.klimaka.org.gr/ena-lepto-mporei-na-allaxei-mia-zwi/', '') },
    HR: { runs116111: true, child: hl('child', 'Hrabri telefon', '116 111', 'https://hrabritelefon.hr/', 's') },
    HU: { runs116111: true, child: hl('child', 'Kék Vonal', '116 111', 'https://kek-vonal.hu/', 'fa'),
      crisis: hl('crisis', 'Lelki Elsősegély', '116 123', 'https://sos116-123.hu/', 'fa') },
    IE: { runs116111: false, child: hl('child', 'Childline', '1800 66 66 66', 'https://www.childline.ie/', 'fa'),
      crisis: hl('crisis', 'Samaritans', '116 123', 'https://www2.hse.ie/mental-health/services-support/get-urgent-help/', 'fa') },
    IS: { runs116111: false, child: hl('everyone', 'Hjálparsíminn 1717', '1717', 'https://www.raudikrossinn.is/verkefni/innanlandsverkefni/heilbrigdi-og-velferd/hjalparsiminn-1717-og-netspjallid/', 'fa'),
      crisis: hl('crisis', 'Hjálparsíminn 1717', '1717', 'https://www.raudikrossinn.is/verkefni/innanlandsverkefni/heilbrigdi-og-velferd/hjalparsiminn-1717-og-netspjallid/', 'a') },
    IT: { runs116111: true, child: hl('child', 'Telefono Azzurro', '19696', 'https://azzurro.it/', 'a'),
      crisis: hl('crisis', 'Telefono Amico Italia', '02 2327 2327', 'https://www.telefonoamico.it/', 'a') },
    LT: { runs116111: true, child: hl('child', 'Vaikų linija', '116 111', 'https://www.vaikulinija.lt/', ''),
      crisis: hl('young', 'Jaunimo linija', '0 800 28888', 'https://jaunimolinija.lt/', 'fa') },
    LU: { runs116111: true, child: hl('child', 'Kanner-Jugendtelefon', '116 111', 'https://www.kjt.lu/en/', ''),
      crisis: hl('crisis', 'SOS Détresse', '45 45 45', 'https://454545.lu/en/our-offer/telephone/', '') },
    LV: { runs116111: true, child: hl('child', 'Bērnu un pusaudžu uzticības tālrunis', '116 111', 'https://www.bac.gov.lv/lv/bernu-un-pusaudzu-uzticibas-talrunis-116111', ''),
      crisis: hl('crisis', 'Skalbes', '116 123', 'https://www.skalbes.lv/', 'a') },
    MT: { runs116111: null, child: hl('general', 'Supportline 179', '179', 'https://better-internet-for-kids.europa.eu/en/sic/malta', 'a'),
      crisis: hl('crisis', 'Richmond Foundation', '1770', 'https://www.richmond.org.mt/', 'f') },
    NL: { runs116111: false, child: hl('child', 'De Kindertelefoon', '0800-0432', 'https://www.kindertelefoon.nl/', 'fs'),
      crisis: hl('crisis', '113 Zelfmoordpreventie', '113', 'https://www.113.nl/', 'fa') },
    NO: { runs116111: true, abuse: hl('abuse', 'Alarmtelefonen for barn og unge', '116 111', 'https://www.116111.no/', 'a'),
      crisis: hl('crisis', 'Mental Helse Hjelpetelefonen', '116 123', 'https://mentalhelse.no/fa-hjelp/hjelpetelefonen/', 'fa') },
    PL: { runs116111: true, child: hl('child', 'Telefon zaufania dla dzieci i młodzieży', '116 111', 'https://116111.pl/', 'a'),
      crisis: hl('crisis', '116sos', '116 123', 'https://116sos.pl/', 'ax') },
    PT: { runs116111: true, child: hl('child', 'Linha SOS Criança e Jovem', '116 111', 'https://iacrianca.pt/en/2026/04/nota-de-imprensa-pedidos-de-ajuda-a-linha-sos-crianca-e-jovem-do-iac-aumentam-e-revelam-persistencia-da-violencia-sobre-criancas-e-jovens/', 's'),
      crisis: hl('crisis', 'Linha 1411', '1411', 'https://portugal.gov.pt/gc25/comunicacao/noticias/nova-linha-de-prevencao-do-suicidio-entra-em-funcionamento', '') },
    RO: { runs116111: true, child: hl('child', 'Telefonul Copilului', '116 111', 'https://telefonulcopilului.ro/116111/intrebari-frecvente/', 's') },
    SE: { runs116111: true, child: hl('child', 'BRIS', '116 111', 'https://www.bris.se/', ''),
      crisis: hl('crisis', 'Självmordslinjen', '90101', 'https://www.chis.regionstockholm.se/nasp/information-och-stod/hjalplinjer-och-stod/', 'a') },
    SI: { runs116111: true, child: hl('child', 'TOM telefon', '116 111', 'https://www.e-tom.si/', 'fs'),
      crisis: hl('crisis', 'Zaupni telefon Samarijan', '116 123', 'https://www.telefon-samarijan.si/', 'fa') },
    SK: { runs116111: true, child: hl('child', 'Linka detskej istoty', '116 111', 'https://ldi.sk/', 'fa'),
      crisis: hl('crisis', 'IPčko', '0800 500 333', 'https://ipcko.sk/', 'a') }
  };
  Object.keys(HELPLINES).forEach(function (cc) {
    ['child', 'abuse', 'crisis'].forEach(function (role) {
      const h = HELPLINES[cc][role];
      if (h && !h.id) h.id = role === 'child' && h.contact === '116 111' ? 'child116111' : role + '-' + cc.toLowerCase();
    });
  });
  // The neutral entry (unknown country, or nothing confirmed): a finder, with no claim that any number works there.
  const FIND_NAME = T('Find a helpline', 'Zoek een hulplijn', 'Trouver une ligne d’écoute', 'Hilfetelefon finden');
  const FIND_NOTE = T('Lists helplines for your country.', 'Toont hulplijnen voor jouw land.', 'Liste les lignes d’aide de votre pays.', 'Listet Hilfetelefone für dein Land.');
  const ANY_CHILD = { id: 'findahelpline', role: 'youth', name: FIND_NAME, contact: 'findahelpline.com', url: 'https://childhelplineinternational.org/helplines/116-111-eu/', note: FIND_NOTE };
  const ANY_CRISIS = { id: 'findahelpline', role: 'crisis', name: FIND_NAME, contact: 'findahelpline.com', url: 'https://findahelpline.com/', note: FIND_NOTE };
  // role: 'child' | 'abuse' (falls back to child) | 'crisis'
  function helpline(country, role) {
    const row = HELPLINES[country] || {};
    if (role === 'crisis') return row.crisis || ANY_CRISIS;
    return (role === 'abuse' && row.abuse) || row.child || ANY_CHILD;
  }

  const REASONS = {
    scam: T('This page looks like a scam or a fake login. Do not type passwords, codes or commands here, and check with someone first.',
      'Deze pagina lijkt oplichting of een valse inlogpagina. Typ hier geen wachtwoord, codes of opdrachten, en vraag eerst iemand om raad.',
      'Cette page ressemble à une arnaque ou à une fausse connexion. Ne tapez ici ni mot de passe, ni code, ni commande, et demandez d\'abord conseil.',
      'Diese Seite sieht nach Betrug oder einer gefälschten Anmeldung aus. Gib hier keine Passwörter, Codes oder Befehle ein und frag zuerst jemanden um Rat.'),
    safety: T('This page asks for money or card details in a way scams often do. Take a minute and check with someone first.',
      'Deze pagina vraagt geld of kaartgegevens op een manier die oplichters vaak gebruiken. Neem een minuut en vraag het eerst aan iemand.',
      'Cette page demande de l\'argent ou une carte comme le font souvent les arnaques. Prenez une minute et demandez d\'abord à quelqu\'un.',
      'Diese Seite verlangt Geld oder Kartendaten so, wie es Betrüger oft tun. Nimm dir eine Minute und frag zuerst jemanden.'),
    secrecy: T('You are asked to keep this secret. That is a reason to tell someone you trust.',
      'Je wordt gevraagd dit geheim te houden. Dat is net een reden om het aan iemand te vertellen die je vertrouwt.',
      'On vous demande de garder le secret. C\'est justement une raison d\'en parler à quelqu\'un de confiance.',
      'Du sollst das geheim halten. Das ist ein Grund, es jemandem zu erzählen, dem du vertraust.'),
    stacked: T('Several pressure tricks are used at the moment you pay or agree. A short pause takes their power away.',
      'Er worden meerdere druktrucs gebruikt op het moment dat je betaalt of akkoord gaat. Een korte pauze haalt de kracht eruit.',
      'Plusieurs moyens de pression sont utilisés au moment de payer ou d\'accepter. Une courte pause leur enlève leur force.',
      'Mehrere Drucktricks werden in dem Moment eingesetzt, in dem du zahlst oder zustimmst. Eine kurze Pause nimmt ihnen die Kraft.'),
    minor: T('You said you are under 16. Veto pauses a little sooner when a page pushes you to pay.',
      'Je gaf aan dat je jonger bent dan 16. Veto pauzeert iets sneller als een pagina je duwt om te betalen.',
      'Tu as indiqué avoir moins de 16 ans. Veto fait une pause un peu plus tôt quand une page te pousse à payer.',
      'Du hast angegeben, dass du unter 16 bist. Veto macht etwas früher eine Pause, wenn dich eine Seite zum Zahlen drängt.'),
    gaps: T('The big promise on this page does not match its own small print.',
      'De grote belofte op deze pagina klopt niet met haar eigen kleine lettertjes.',
      'La grande promesse de cette page ne correspond pas à ses propres petits caractères.',
      'Das große Versprechen dieser Seite passt nicht zu ihrem eigenen Kleingedruckten.'),
    flag: T('Veto marked things worth a second look. The choice stays yours.',
      'Veto heeft dingen aangeduid die een tweede blik waard zijn. De keuze blijft van jou.',
      'Veto a marqué des points qui méritent un second regard. Le choix reste le vôtre.',
      'Veto hat Dinge markiert, die einen zweiten Blick wert sind. Die Entscheidung bleibt bei dir.')
  };

  const PRESSURE_CODES = { countdown: 1, fake_urgency: 1, false_scarcity: 1, social_pressure: 1, confirmshaming: 1, streak_pressure: 1, payment_pressure: 1 };
  const SEV_WEIGHT = [0, 10, 22, 34];

  // ------------------------------------------------------------------------------------------------------------
  // Text utilities
  // ------------------------------------------------------------------------------------------------------------
  const RE_LANG = {
    en: /\b(?:the|and|you|your|with|for|this|that|are|our)\b/gi,
    nl: /\b(?:de|het|een|en|je|van|voor|niet|met|ook|naar|bij|uw|wij)\b/gi,
    fr: /\b(?:le|la|les|des|et|vous|pour|une|est|avec|votre|sur|dans|nous)\b/gi,
    de: /\b(?:der|die|das|und|nicht|mit|für|sie|ein|ist|auf|wir|ich|dein|deine|auch|wird|oder|sind|bei|von)\b/gi
  };
  function detectLang(snap, text) {
    const given = String(snap.lang || '').slice(0, 2).toLowerCase();
    if (RE_LANG[given]) return given;
    const sample = text.length > 3000 ? text.slice(0, 3000) : text;
    let best = 'en', bestN = 0;
    for (const k in RE_LANG) {
      const m = sample.match(RE_LANG[k]);
      const n = m ? m.length : 0;
      if (n > bestN) { bestN = n; best = k; }
    }
    return best;
  }

  // Can Veto read this text at all? Its rules know four languages. In any other one, finding nothing means nothing, so nobody may
  // be told "nothing pushy found". The small words of a language give it away; a word two languages share counts for both.
  const SMALL_WORDS = {
    en: 'the and you your with for this that are our is of to in it on be have not will from or at we can if all no any more what now by an as do my me i',
    nl: 'de het een en je van voor niet met ook naar bij uw wij is dat die op te in zijn er aan om als dan maar of nog wel geen deze dit wordt kan meer jouw ik hij ze we al door over mijn nu heb',
    fr: 'le la les des et vous pour une est avec votre sur dans nous un du de que qui ne pas plus au aux ce cette ces il elle je tu en se sont par ou mais si vos nos mon ma son sa sans tout y à été',
    de: 'der die das und nicht mit für sie ein eine ist auf wir ich dein deine auch wird oder sind bei von zu den dem des im es sich als an nach wie aus noch nur mehr zum zur über du dir einen einer hat kein wenn ihr ihre',
    es: 'el los las una por para con que del su más como pero está es en y a lo al se si no ya sus mi tu te le ha son este esta sin sobre hoy muy qué puede usted o unos hola',
    it: 'il lo gli una per con che del della dei non più sono questo questa è di da nel al alla si se ma ha anche come tuo tua i un su le ti mi hai puoi entro oggi ho sua ci',
    pt: 'o os as uma um por para com que do da dos das não mais você seu sua é em no na se ao à mas foi está este meu minha hoje te pode já ou são ser lhe até',
    pl: 'i w na z do się nie to jest że dla od po jak o za co przez ale czy już tylko są lub oraz twoja twój masz ten ta tego jego będzie ze przed może być ci',
    ro: 'și în la cu de pe este nu pentru din sau să un o că mai sunt care ce au fost prin a se al ale dvs dumneavoastră te ai acum doar dacă ți',
    cs: 'a v na se je že pro do s od nebo z to jsou jako ale po za už si jen co podle při byl které který vás váš vaše můžete ve k by',
    sk: 'a v na sa je že pre do s od alebo z to sú ako ale po za už si len čo podľa pri bol ktoré ktorý vás váš vaše môžete vo k by',
    sv: 'och att det som en på är för med inte av du ditt din ett den till har om vi kan från eller ska så dig nu här var men bara de vid',
    da: 'og at det som en på er for med ikke af du dit din et den til har om vi kan fra eller skal så dig nu her var men kun de ved jeg blev',
    no: 'og at det som en på er for med ikke av du ditt din et den til har om vi kan fra eller skal så deg nå her var men bare de ved jeg ble',
    fi: 'ja on ei se että tai ovat voi kun niin myös mutta sinun jos nyt tämä oli vain hän olet ole joka mitä sen kuin voit',
    hu: 'a az és hogy nem egy van is meg ez azt vagy de csak már ha el ön kell lesz mint még volt minden után ki most',
    hr: 'i u na je se za da od su s ne što kao ili koji koja a iz po do ako vaš vaša biti može samo više o će te bi',
    sl: 'in v na je se za da od so s ne ki kot ali a iz po do če vaš vaša biti lahko samo več o bo ter bi to',
    et: 'ja on ei see et või kui ka oma teie sinu mis nii aga juba ainult pole kas saab veel siis ning',
    lv: 'un ir ar no uz par ka nav vai jūsu jūs tas pie kā bet lai tikai tiek pēc kas arī šis',
    lt: 'ir yra į su kad iš ne jūsų jūs tai prie kaip bet arba tik po už bus apie šis per nuo',
    ga: 'agus an na ar le do go is ní tá sé sí mar ach ag leis bhfuil nó atá den faoi seo',
    mt: 'u li ta ma fil għal hija huwa jew minn dan din mhux biex kif tal għandek aktar',
    tr: 've bir bu için ile de da ne çok daha olarak gibi var mı sizin en ya veya olan kadar şimdi',
    ca: 'el els les una per amb que del més com però és en i a al si no ja són aquest aquesta sense sobre avui molt pot'
  };
  const READS = { en: 1, nl: 1, fr: 1, de: 1 };
  let smallIndex = null;
  // Letters that English, Dutch, French and German do not use. In a message of one or two lines they tell more than words do.
  const ODD_LETTERS = /[ñ¿¡łąęśżźćńşğıřěůčšžőűășțşţãõåøæđðþ]/gi;
  /** A chat message is too short for the page rule: read it by its few small words and its letters. */
  function readableShort(text) {
    const r = readable(text, '');
    if (!r.ok && r.why === 'language') return r;
    const words = String(text || '').toLowerCase().replace(/https?:\S+|\S+\.\S+/g, ' ').replace(/[’`´]/g, "'").match(/\p{L}+/gu) || [];
    if (!smallIndex) readable('one two three four', '');
    const hits = {};
    let known = 0, other = 0, lang = '';
    words.filter(function (w, i) { return words.indexOf(w) === i; }).forEach(function (w) { (smallIndex[w] || []).forEach(function (l) { hits[l] = (hits[l] || 0) + 1; }); });
    Object.keys(hits).forEach(function (l) { if (READS[l]) known = Math.max(known, hits[l]); else if (hits[l] > other) { other = hits[l]; lang = l; } });
    const odd = new Set((words.join(' ').match(ODD_LETTERS) || [])).size;
    const lost = words.length >= 4 && ((other > known && other >= 3) || (other > known && other >= 1 && odd >= 1) || (known === 0 && odd >= 2) || (known === 0 && other >= 2));
    return lost ? { ok: false, why: 'language', lang: lang, words: words.length } : { ok: true, why: '', lang: r.lang, words: words.length };
  }
  const RE_LETTER = /\p{L}/u, RE_LATIN = /\p{Script=Latin}/u;
  function readable(text, declared) {
    const all = String(text || '');
    const sample = all.length > 8000 ? all.slice(0, 5000) + ' ' + all.slice(-3000) : all;
    const said = String(declared || '').slice(0, 2).toLowerCase();
    // every letter, and those of the Latin alphabet (counted by code: a pattern per letter is what made this slow)
    let letters = 0, latin = 0;
    for (let i = 0; i < sample.length; i++) {
      const c = sample.charCodeAt(i);
      if (c < 128) { if ((c > 96 && c < 123) || (c > 64 && c < 91)) { letters++; latin++; } }
      else if (c > 191 && c < 592) { if (c !== 215 && c !== 247) { letters++; latin++; } }
      else if (c > 591 && RE_LETTER.test(sample[i])) { letters++; if (RE_LATIN.test(sample[i])) latin++; }
      else if (c >= 0xD800 && c < 0xDC00) { if (RE_LETTER.test(sample.slice(i, i + 2))) letters++; i++; }
    }
    if (letters < 12) return { ok: false, why: 'empty', lang: said, words: 0 };
    // another alphabet: Greek, Cyrillic, Arabic, Hebrew, Chinese …
    if (latin < 0.5 * letters) return { ok: false, why: 'language', lang: READS[said] ? '' : said, words: 0 };
    if (!smallIndex) {
      smallIndex = Object.create(null);
      Object.keys(SMALL_WORDS).forEach(function (l) { SMALL_WORDS[l].split(' ').forEach(function (w) { (smallIndex[w] = smallIndex[w] || []).push(l); }); });
    }
    const words = sample.toLowerCase().replace(/[’`´]/g, "'").match(/\p{L}+/gu) || [];
    const hits = {}, kinds = {};
    words.forEach(function (w) { const ls = smallIndex[w]; if (ls) ls.forEach(function (l) { hits[l] = (hits[l] || 0) + 1; (kinds[l] = kinds[l] || {})[w] = 1; }); });
    // many different small words say more than one repeated often (a list of "de" or "a" is no language)
    const score = function (l) { return hits[l] ? Math.min(hits[l], 3 * Object.keys(kinds[l]).length) : 0; };
    let known = 0, other = 0, best = '', bestOther = '';
    Object.keys(SMALL_WORDS).forEach(function (l) { if (!hits[l]) return; const n = score(l); if (READS[l]) { if (n > known) { known = n; best = l; } } else if (n > other) { other = n; bestOther = l; } });
    // On a page Veto can read, one of its four languages wins, mostly twofold; words shared between languages never add up to more.
    const foreign = !!said && !READS[said];
    const lost = foreign ? other >= known && (other >= 2 || words.length >= 12) || known < 0.06 * words.length : other >= 4 && other > known && Object.keys(kinds[bestOther]).length >= 4;
    return lost ? { ok: false, why: 'language', lang: foreign ? said : bestOther, words: words.length } : { ok: true, why: '', lang: best || (READS[said] ? said : 'en'), words: words.length };
  }

  // What every tool says then: a title and one line, never "nothing found". `message` is for a text, chat or e-mail.
  const UNREAD = {
    language: {
      title: { en: 'Veto cannot read this language yet', nl: 'Veto kan deze taal nog niet lezen', fr: 'Veto ne lit pas encore cette langue', de: 'Veto kann diese Sprache noch nicht lesen' },
      page: {
        en: 'It reads English, Dutch, French and German. Here it only checked boxes, buttons and prices. Finding nothing does not mean the page is fair.',
        nl: 'Veto leest Nederlands, Frans, Engels en Duits. Hier keek het alleen naar vakjes, knoppen en prijzen. Niets gevonden betekent niet dat de pagina eerlijk is.',
        fr: 'Veto lit le français, le néerlandais, l’anglais et l’allemand. Ici, il n’a regardé que les cases, les boutons et les prix. Ne rien trouver ne veut pas dire que la page est honnête.',
        de: 'Veto liest Deutsch, Englisch, Französisch und Niederländisch. Hier hat es nur Kästchen, Knöpfe und Preise geprüft. Nichts gefunden heißt nicht, dass die Seite fair ist.'
      },
      message: {
        en: 'It reads English, Dutch, French and German. Here it only checked the links. This is not an all-clear: do not pay or log in through a message, and ask someone you trust.',
        nl: 'Veto leest Nederlands, Frans, Engels en Duits. Hier keek het alleen naar de links. Dit betekent niet dat het bericht veilig is: betaal of log niet in via een bericht en vraag raad aan iemand die je vertrouwt.',
        fr: 'Veto lit le français, le néerlandais, l’anglais et l’allemand. Ici, il n’a vérifié que les liens. Cela ne veut pas dire que le message est sûr\u00a0: ne payez pas et ne vous connectez pas depuis un message, et demandez conseil à une personne de confiance.',
        de: 'Veto liest Deutsch, Englisch, Französisch und Niederländisch. Hier hat es nur die Links geprüft. Das heißt nicht, dass die Nachricht sicher ist: Bezahle nie über eine Nachricht, logge dich nicht darüber ein und frag jemanden, dem du vertraust.'
      }
    },
    // under findings: a ticked box is found in any language, the wording around it is not read
    more: {
      en: 'Veto cannot read the language of this page yet, so there may be more than this.',
      nl: 'Veto kan de taal van deze pagina nog niet lezen, dus misschien is er meer dan dit.',
      fr: 'Veto ne lit pas encore la langue de cette page\u00a0: il y a peut-être autre chose.',
      de: 'Veto kann die Sprache dieser Seite noch nicht lesen, es gibt also vielleicht noch mehr.'
    },
    moreMessage: {
      en: 'Veto cannot read the language of this message yet, so there may be more than this.',
      nl: 'Veto kan de taal van dit bericht nog niet lezen, dus misschien is er meer dan dit.',
      fr: 'Veto ne lit pas encore la langue de ce message\u00a0: il y a peut-être autre chose.',
      de: 'Veto kann die Sprache dieser Nachricht noch nicht lesen, es gibt also vielleicht noch mehr.'
    },
    empty: {
      title: { en: 'Veto found almost no text to read', nl: 'Veto vond bijna geen tekst om te lezen', fr: 'Veto n’a presque pas trouvé de texte à lire', de: 'Veto hat kaum Text zum Lesen gefunden' },
      page: {
        en: 'It may be a picture, a PDF, or still loading. What Veto cannot read, it cannot judge.',
        nl: 'Misschien is het een afbeelding of een pdf, of laadt de pagina nog. Wat Veto niet kan lezen, kan het niet beoordelen.',
        fr: 'C’est peut-être une image, un PDF ou une page encore en chargement. Veto ne peut pas juger ce qu’il ne peut pas lire.',
        de: 'Vielleicht ist es ein Bild, ein PDF oder die Seite lädt noch. Was Veto nicht lesen kann, kann es nicht beurteilen.'
      },
      message: {
        en: 'There is too little text to judge.',
        nl: 'Er is te weinig tekst om te beoordelen.',
        fr: 'Il y a trop peu de texte pour juger.',
        de: 'Es gibt zu wenig Text für ein Urteil.'
      }
    }
  };

  const NEG = {
    en: 'no|not|never|without|waived?|free of',
    nl: 'geen|niet|nooit|zonder',
    fr: 'sans|aucune?s?|pas|ni|jamais',
    de: 'keine?[mnrs]?|ohne|nicht|kostenlos|kostenfrei|entfällt|entfallen'
  };
  const NEG_RE = {};
  ['en', 'nl', 'fr', 'de'].forEach(function (l) {
    const words = l === 'en' ? NEG.en : NEG.en + '|' + NEG[l];
    NEG_RE[l] = new RegExp('(?:^|[^a-zà-ÿ])(?:' + words + ')(?![a-zà-ÿ])|n[\'\u2019]t\\b', 'i');
  });
  const RE_CLAUSE_TURN = /\b(?:but|maar|mais|however|echter|sondern|only|enkel|alleen|uniquement|aber|jedoch|allerdings)\b/gi;

  /** True when the matched fact sits in a negated clause: "no cancellation fee", "geen opzegtermijn", "n'est pas renouvelé". */
  function negated(text, s, e, lang) {
    let left = text.slice(Math.max(0, s - 44), s);
    const cut = Math.max(left.lastIndexOf(','), left.lastIndexOf(';'), left.lastIndexOf(':'), left.lastIndexOf('.'), left.lastIndexOf('('), left.lastIndexOf(MASK), left.lastIndexOf('\n'), left.search(/[*†‡¹²³⁴-⁹][^*†‡¹²³⁴-⁹]*$/));
    if (cut >= 0) left = left.slice(cut + 1);
    RE_CLAUSE_TURN.lastIndex = 0;
    let turn, lastTurn = -1;
    while ((turn = RE_CLAUSE_TURN.exec(left))) lastTurn = turn.index + turn[0].length;
    if (lastTurn >= 0) left = left.slice(lastTurn);
    const re = NEG_RE[lang] || NEG_RE.en;
    if (re.test(left)) return true;
    let right = text.slice(e, e + 34);
    const rc = right.search(/[,;.!?)\n\u0001]/);
    if (rc >= 0) right = right.slice(0, rc);
    return /\b(?:does not|do not|doesn't|don't|is not|isn't|are not|won't|will not|never|not apply|waived|niet van toepassing|wordt niet|worden niet|geen sprake|ne s'applique pas|n'est pas|ne sont pas|offerts?|nicht anwendbar|entfällt|entfallen|erlassen|wird nicht|werden nicht|ist nicht|nicht an|fallen? keine?)\b/i.test(right) ||
      /^\s?(?:is|are|:|ist|sind)?\s?(?:€\s?0(?![.,]?\d)|0\s?€|free|gratis|gratuit|none|geen|aucun|kostenlos|kostenfrei|keine?[nr]?)/i.test(right);
  }

  /** An icon-font picture (private use area): a box to a reader, never part of a quote. */
  const isGlyph = function (c) { return c >= '\ue000' && c <= '\uf8ff'; };
  /** The sentence around [s,e) inside [lo,hi), as an exact slice, capped in length. */
  function sentenceAt(text, s, e, lo, hi, max) {
    let a = s, b = e;
    while (a > lo) {
      const c = text[a - 1];
      if (c === '\n' || c === MASK || isGlyph(c)) break;
      if ((c === ' ' || c === '\u00a0') && a - 2 >= lo && /[.!?]/.test(text[a - 2]) && !/\d/.test(text[a] || '')) break;
      a--;
    }
    while (b < hi) {
      const c = text[b];
      if (c === '\n' || c === MASK || isGlyph(c)) break;
      if (/[.!?]/.test(c) && (b + 1 >= hi || /\s/.test(text[b + 1]))) { b++; break; }
      b++;
    }
    if (b - a > max) {
      a = Math.max(a, s - 50); b = Math.min(b, e + (max - 50 - (e - s) > 20 ? max - 50 - (e - s) : 20));
      while (a < s && /\S/.test(text[a - 1] || ' ')) a++;
      while (b > e && /\S/.test(text[b] || ' ')) b--;
    }
    // Tidy the edges without leaving the source text: a footnote marker ("* Formule...") and a stray quote mark are
    // not part of the sentence. The quote stays an exact slice, so quotesVerified still holds.
    let starred = false;
    const count = function (str, re) { return (str.match(re) || []).length; };
    for (;;) {
      if (a >= s) break;
      const ch = text[a];
      if (/[\s*†‡¹²³]/.test(ch)) { if (!/\s/.test(ch)) starred = true; a++; continue; }
      const rest = text.slice(a + 1, b);
      if (/[“«„]/.test(ch) && count(rest, /[”»]/g) <= count(rest, /[“«„]/g)) { a++; continue; }   // an opening mark that never closes
      if (/[”»]/.test(ch) || (ch === '"' && count(rest, /"/g) % 2 === 0)) { a++; continue; }        // a closing mark left over from before
      break;
    }
    while (b > e && /\s/.test(text[b - 1])) b--;
    if (b > e) {
      const body = text.slice(a, b), last = text[b - 1];
      const extraClose = /[”»]/.test(last) && count(body, /[”»]/g) > count(body, /[“«„]/g);
      const extraStraight = last === '"' && count(body, /"/g) % 2 === 1;
      if (extraClose || extraStraight) { b--; while (b > e && /\s/.test(text[b - 1])) b--; }
    }
    return { quote: text.slice(a, b), start: a, end: b, starred: starred };
  }

  function buildCorpus(parts) {
    let text = '';
    const segs = [];
    for (let i = 0; i < parts.length; i++) {
      const t = parts[i].text;
      if (!t) continue;
      if (text) text += SEP;
      segs.push({ start: text.length, end: text.length + t.length, meta: parts[i] });
      text += t;
    }
    return { text: text, segs: segs };
  }
  function segAt(corpus, idx) {
    const segs = corpus.segs;
    let lo = 0, hi = segs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (idx < segs[mid].start) hi = mid - 1; else if (idx >= segs[mid].end) lo = mid + 1; else return segs[mid];
    }
    return null;
  }
  /** Run a global regex over a corpus; only matches that stay inside one segment and outside masked text count. */
  function scan(re, corpus, fn) {
    const text = corpus.text;
    if (!text) return;
    eachMatch(re, text, function (m) {
      const seg = segAt(corpus, m.index);
      if (!seg || m.index + m[0].length > seg.end || m[0].indexOf(MASK) >= 0) return m.index + 1;
      return fn(m, seg) === false ? false : m.index + m[0].length;
    });
  }

  const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, six: 6, twelve: 12, een: 1, 'één': 1, twee: 2, drie: 3, vier: 4, zes: 6, twaalf: 12, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, douze: 12,
    ein: 1, eine: 1, einen: 1, einem: 1, zwei: 2, drei: 3, sechs: 6, 'zwölf': 12, achtzehn: 18, vierundzwanzig: 24, 'sechsunddreißig': 36 };
  const RE_DURATION = /(\d{1,3}|one|two|three|four|six|twelve|een|één|twee|drie|vier|zes|twaalf|un|une|deux|trois|quatre|six|douze|\b(?:ein|eine|einen|einem|zwei|drei|sechs|zwölf|achtzehn|vierundzwanzig|sechsunddreißig)\b)[\s\u00a0-]?(months?|years?|weeks?|days?|hours?|maand(?:en)?|jaar|weken|week|dag(?:en)?|uur|mois|ans?|semaines?|jours?|heures?|monat\w*|jahr\w*|tag(?:e|en)?|werktag\w*|wochen?|stunden?)(?![a-zà-ÿ])/i;
  function durationIn(str) {
    const m = RE_DURATION.exec(str);
    if (!m) return null;
    const n = /^\d/.test(m[1]) ? Number(m[1]) : WORD_NUM[m[1].toLowerCase()];
    const u = m[2].toLowerCase();
    let hours;
    if (/^(?:hour|uur|heure|stunde)/.test(u)) hours = n;
    else if (/^(?:day|dag|jour|tag|werktag)/.test(u)) hours = n * 24;
    else if (/^(?:week|weken|semaine|woche)/.test(u)) hours = n * 168;
    else if (/^(?:month|maand|mois|monat)/.test(u)) hours = n * 730;
    else hours = n * 8760;
    return { n: n, unit: u, hours: hours, months: Math.round(hours / 730 * 10) / 10 };
  }

  // ------------------------------------------------------------------------------------------------------------
  // The analysis context: text corpora + a place to collect findings
  // ------------------------------------------------------------------------------------------------------------
  // A clock whose digits sit in separate elements arrives with spaces between them ("0 9 h : 1 1 m", "2 d 0 5 h", "0 9 : 1 1").
  // Join it back into the clock people see ("09h:11m", "2d 05h", "09:11") so the clock patterns can read it. Only digit-by-digit
  // shapes with a unit letter or a colon are touched; ordinary numbers in a sentence are left alone.
  const RE_SPLIT_CLOCK_UNITS = /(?<![\d:.,])(\d) ?(\d)? ?(d|j|t|h|u|std|m|min) ?: ?(\d) ?(\d)? ?(h|m|min|s|sec|u)(?![a-zà-ÿ\d])/gi;
  const RE_SPLIT_CLOCK_UNITS2 = /(?<![\d:.,])(\d) ?(\d)? ?(d|j|t) (\d) ?(\d)? ?(h|u|std)(?![a-zà-ÿ\d])/gi;
  const RE_SPLIT_CLOCK_COLON = /(?<![\d:.,])(\d) (\d) ?: ?(\d) (\d)(?: ?: ?(\d) (\d))?(?![\d:])/g;
  // A run of 40 or more digits, dots and commas is no price, phone number or date; it is the shape that makes every number pattern
  // rescan the whole run from each digit (quadratic). It is overwritten with same-length filler, so offsets stay valid.
  const RE_LONG_NUMBER = /[\d.,]{40,}/g;
  function capNumberRuns(str) {
    if (!str || str.length < 40) return str;
    return str.replace(RE_LONG_NUMBER, function (m) { return '#'.repeat(m.length); });
  }
  function normClock(str) {
    str = capNumberRuns(str);
    if (!str || str.length < 5 || !/\d \d|\d ?[a-z]+ ?: ?\d|\d [djth] \d/i.test(str)) return str;
    return str
      .replace(RE_SPLIT_CLOCK_COLON, function (m, a, b, c, d, e, f) { return a + b + ':' + c + d + (e ? ':' + e + f : ''); })
      .replace(RE_SPLIT_CLOCK_UNITS, function (m, a, b, u1, c, d, u2) { return a + (b || '') + u1 + ':' + c + (d || '') + u2; })
      .replace(RE_SPLIT_CLOCK_UNITS2, function (m, a, b, u1, c, d, u2) { return a + (b || '') + u1 + ' ' + c + (d || '') + u2; });
  }

  /** Where the text the person cannot see (snapshot.hidden: another tab's panel, a hidden block) lies in the page text, in page order. */
  function hiddenRangesOf(snap, text) {
    const out = [];
    const list = Array.isArray(snap.hidden) ? snap.hidden : [];
    let cursor = 0;
    for (let i = 0; i < list.length && i < 200; i++) {
      // An entry is the region's words, or { text, at } with the offset where the sensor found them: with an offset, a visible copy of the
      // same wording elsewhere is never mistaken for the hidden one.
      const item = list[i];
      const t = typeof item === 'string' ? normClock(item) : item && typeof item.text === 'string' ? normClock(item.text) : '';
      if (t.length < 8) continue;
      const given = item && typeof item === 'object' && Number.isInteger(item.at) && item.at >= 0 && text.substr(item.at, t.length) === t ? item.at : -1;
      const at = given >= 0 ? given : text.indexOf(t, cursor);      // without an offset, regions come in document order: an earlier copy of the same words is somewhere else
      if (at >= 0) { out.push({ at: at, end: at + t.length }); cursor = at + t.length; }
    }
    return out;
  }
  function inHiddenRange(ctx, a, b) {
    const r = ctx.hiddenRanges || [];
    for (let i = 0; i < r.length; i++) if (a < r[i].end && b > r[i].at) return true;
    return false;
  }

  function makeContext(snapshot, opts) {
    const snap = snapshot || {};
    const text = typeof snap.text === 'string' ? normClock(snap.text) : '';
    const els = [];
    const raw = Array.isArray(snap.elements) ? snap.elements : [];
    for (let i = 0; i < raw.length; i++) {
      const e = raw[i];
      if (!e) continue;
      els.push({
        id: e.id != null ? String(e.id) : 'el-' + i, role: e.role || 'text', text: typeof e.text === 'string' ? normClock(e.text) : '',
        checked: e.checked, prominence: typeof e.prominence === 'number' ? e.prominence : undefined,
        // part of the element's words is crossed out: its price (e.price) was read without them
        struck: e.struck === true ? true : undefined,
        layer: typeof e.layer === 'number' && e.layer >= 1 ? e.layer : 1, box: e.box && typeof e.box === 'object' ? e.box : undefined, group: e.group, price: e.price, preset: e.preset === false ? false : undefined,
        heading: typeof e.heading === 'string' && e.heading ? e.heading.slice(0, 80) : undefined,
        // sensor metadata, kept only in its validated shape: what kind of secret a field takes, and that a checkbox is a filter facet
        secret: e.secret === 'password' || e.secret === 'card' || e.secret === 'code' ? e.secret : undefined,
        facet: e.facet === true ? true : undefined,
        // a genuine form field (checkbox, radio, select), as the reader or the sensor saw it: the browser leaves a disabled one out of the submission
        native: e.native === true ? true : undefined,
        // availability: a control nobody can press (disabled, inert) or that is itself hidden for good; set only when true
        disabled: e.disabled === true ? true : undefined, inert: e.inert === true ? true : undefined, hidden: e.hidden === true ? true : undefined
      });
    }
    const terms = [];
    const rawTerms = Array.isArray(snap.terms) ? snap.terms : [];
    for (let i = 0; i < rawTerms.length; i++) {
      const t = rawTerms[i];
      if (t && typeof t.text === 'string' && t.text) terms.push({ source: t.source || 'terms', text: capNumberRuns(t.text), pseudo: false });
    }

    // Fine print that is also visible in the page text is masked out of `main`, so that a sentence in the terms is
    // never mistaken for a promise made by the page. Offsets stay identical to the original text.
    // Ranges are collected first and merged, so the page string is rebuilt once per pass, not once per occurrence.
    const maskRanges = [];
    const buildMain = function () {
      const r = maskRanges.slice().sort(function (x, y) { return x[0] - y[0]; });
      let out = '', pos = 0;
      for (let i = 0; i < r.length; i++) {
        const from = Math.max(r[i][0], pos), to = r[i][1];
        if (to <= from) continue;
        out += text.slice(pos, from) + MASK.repeat(to - from);
        pos = to;
      }
      return out + text.slice(pos);
    };
    const covered = function (a, b) { for (let i = 0; i < maskRanges.length; i++) if (a < maskRanges[i][1] && b > maskRanges[i][0]) return true; return false; };
    // Each piece of fine print masks the copy of its words that it came from (they arrive in page order), not every identical sentence:
    // the same wording shown elsewhere as a visible promise or disclosure stays part of the page text.
    let termCursor = 0;
    for (let i = 0; i < terms.length; i++) {
      const t = terms[i].text;
      if (t.length < 12) continue;
      let at = text.indexOf(t, termCursor);
      if (at < 0) { at = text.indexOf(t); while (at >= 0 && covered(at, at + t.length)) at = text.indexOf(t, at + 1); }
      if (at >= 0) { maskRanges.push([at, at + t.length]); termCursor = at + t.length; }
    }
    let main = maskRanges.length ? buildMain() : text;
    // Unmarked "* footnotes" in the page text count as fine print too, but only when something on the page
    // actually carries an asterisk ("Cancel any time*"). At most three sentences are taken.
    if (/[a-zà-ÿ0-9!)]\*/i.test(main)) {
      const reFoot = /(?:^|\s)(\*{1,2}\s?[^*\u0001]{20,320})/g;
      let fm, added = false;
      while ((fm = reFoot.exec(main))) {
        let body = fm[1];
        const a = fm.index + fm[0].length - body.length;
        const ends = /^(?:[^.!?]+[.!?](?=\s|$)){1,3}/.exec(body);
        if (ends) body = ends[0];
        terms.push({ source: 'footnote', text: body, pseudo: true });
        maskRanges.push([a, a + body.length]); added = true;
        reFoot.lastIndex = a + body.length;
      }
      if (added) main = buildMain();
    }

    const extraParts = [];
    // Where each visible element sits in the page text, found once, in page order (an element starts at or after the start of the one
    // before it, so a container and what it holds both get their own place). A repeated wording is then told apart by position.
    let spanCursor = 0;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      el.inPage = false;
      if (el.layer === 1 && el.text.length > 0) {
        let at = text.indexOf(el.text, spanCursor);
        if (at < 0 && spanCursor > 0) at = text.lastIndexOf(el.text, spanCursor);
        if (at >= 0) { el.inPage = true; el.at = at; el.end = at + el.text.length; spanCursor = at; }
      }
      if (el.inPage || !el.text) continue;
      // A block of fine print that a sensor also lists as an element stays fine print.
      let isTerms = false;
      if (el.text.length >= 12) for (let j = 0; j < terms.length && !isTerms; j++) isTerms = terms[j].text.indexOf(el.text) >= 0;
      if (!isTerms) extraParts.push({ text: el.text, el: el });
    }
    const ctx = {
      snap: snap, opts: opts || {}, text: text, main: main, els: els, terms: terms,
      lang: 'en',
      pageCorpus: { text: main, segs: main ? [{ start: 0, end: main.length, meta: {} }] : [] },
      extraCorpus: buildCorpus(extraParts),
      termsCorpus: buildCorpus(terms),
      findings: [], byCode: {}, gaps: [], facts: null
    };
    ctx.lang = detectLang(snap, text || ctx.termsCorpus.text);
    ctx.reading = readable(text || ctx.termsCorpus.text, snap.lang);
    ctx.hiddenRanges = hiddenRangesOf(snap, text);
    ctx.struck = struckRangesOf(snap, text);
    ctx.headings = (Array.isArray(snap.headings) ? snap.headings : []).filter(function (h) { return typeof h === 'string' && h && text.indexOf(h) >= 0; }).slice(0, 8);
    if (snap.krone) els.forEach(function (e) { if (e.price && e.price.currency === 'XKR' && /^(?:SEK|DKK|NOK|ISK)$/.test(snap.krone)) e.price = { amount: e.price.amount, currency: snap.krone }; });
    return ctx;
  }
  /** Where the page text is crossed out (snapshot.struck: [from, to] in snapshot.text). */
  function struckRangesOf(snap, text) {
    const out = [], raw = typeof snap.text === 'string' ? snap.text : '';
    const list = Array.isArray(snap.struck) ? snap.struck : [];
    let cursor = 0;
    for (let i = 0; i < list.length && i < 400; i++) {
      const r = list[i];
      if (!Array.isArray(r) || !(r[0] >= 0) || !(r[1] > r[0]) || r[1] > raw.length) continue;
      if (raw === text) { out.push([r[0], r[1]]); continue; }
      const words = raw.slice(r[0], r[1]), at = text.indexOf(words, cursor);   // the clock reader closed a gap somewhere: find the words again
      if (at >= 0) { out.push([at, at + words.length]); cursor = at + words.length; }
    }
    return out;
  }
  /** Is this piece of the page text (partly) crossed out? */
  function crossedOut(ctx, corpus, from, to) {
    if (corpus !== ctx.pageCorpus) return false;
    const r = ctx.struck || [];
    for (let i = 0; i < r.length; i++) if (from < r[i][1] && to > r[i][0]) return true;
    return false;
  }

  const SPAN_BLOCK = 256, SPAN_BIG = 4096;
  /** Index of element spans in the page text: blocks of SPAN_BLOCK characters -> the spans touching them; very long spans are kept apart. */
  function spanIndex(ctx) {
    if (ctx.spanIdx) return ctx.spanIdx;
    const blocks = [], big = [];
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (!el.inPage) continue;
      if (el.end - el.at > SPAN_BIG) { big.push(el); continue; }
      for (let b = Math.floor(el.at / SPAN_BLOCK), last = Math.floor(el.end / SPAN_BLOCK); b <= last; b++) (blocks[b] || (blocks[b] = [])).push(el);
    }
    return (ctx.spanIdx = { blocks: blocks, big: big, byQuote: new Map() });
  }
  /** The element a hit belongs to: the shortest element whose own place in the page text holds the hit (so a wording that is repeated
      in a visible and a deeper copy takes the layer of the copy it was found in). Without a place, the shortest element holding the words. */
  function refFor(ctx, quote, at) {
    const idx = spanIndex(ctx);
    if (typeof at === 'number') {
      const end = at + quote.length;
      let best = null;
      const consider = function (el) { if (el.at <= at && el.end >= end && (!best || el.text.length < best.text.length)) best = el; };
      (idx.blocks[Math.floor(at / SPAN_BLOCK)] || []).forEach(consider);
      idx.big.forEach(consider);
      if (best) return best;
    }
    if (idx.byQuote.has(quote)) return idx.byQuote.get(quote);
    let best = null;
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (el.text.length >= quote.length && el.text.indexOf(quote) >= 0 && (!best || el.text.length < best.text.length)) best = el;
    }
    idx.byQuote.set(quote, best);
    return best;
  }

  /** All hits of `re` in what the visitor can see: the page text (fine print masked) and element labels. */
  // Several checks read the same page with the same pattern (prices above all): it is read once per analysis, and each check gets its own copies.
  function ownCopies(list) { return list.map(function (h) { return Object.assign({}, h); }); }
  function pageHits(ctx, re) {
    const read = ctx.pageRead || (ctx.pageRead = new Map());
    if (!read.has(re)) read.set(re, readPage(ctx, re));
    return ownCopies(read.get(re));
  }
  function readPage(ctx, re) {
    const out = [];
    scan(re, ctx.pageCorpus, function (m) {
      const el = refFor(ctx, m[0], m.index);
      out.push({ quote: m[0], m: m, index: m.index, end: m.index + m[0].length, el: el, layer: el ? el.layer : 1, corpus: ctx.pageCorpus, lo: 0, hi: ctx.main.length });
    });
    scan(re, ctx.extraCorpus, function (m, seg) {
      out.push({ quote: m[0], m: m, index: m.index, end: m.index + m[0].length, el: seg.meta.el, layer: seg.meta.el.layer, corpus: ctx.extraCorpus, lo: seg.start, hi: seg.end });
    });
    return out;
  }
  function termHits(ctx, re) {
    const read = ctx.termsRead || (ctx.termsRead = new Map());
    if (!read.has(re)) read.set(re, readTerms(ctx, re));
    return ownCopies(read.get(re));
  }
  function readTerms(ctx, re) {
    const out = [];
    scan(re, ctx.termsCorpus, function (m, seg) {
      out.push({ quote: m[0], m: m, index: m.index, end: m.index + m[0].length, term: seg.meta, corpus: ctx.termsCorpus, lo: seg.start, hi: seg.end });
    });
    return out;
  }
  function around(hit, before, after) {
    return hit.corpus.text.slice(Math.max(hit.lo, hit.index - before), Math.min(hit.hi, hit.end + after));
  }
  function ev(hit) {
    return hit.term ? { quote: hit.quote, source: 'terms', ref: undefined } : { quote: hit.quote, source: 'page', ref: hit.el ? hit.el.id : undefined };
  }
  function evEl(el) { return { quote: el.text, source: 'page', ref: el.id }; }
  /** Prefer the whole label of a small control ("Travel insurance + €4.99"); for a big block quote only the match. */
  function evShort(hit) { return !hit.term && hit.el && hit.el.text.length <= 140 ? evEl(hit.el) : ev(hit); }

  function add(ctx, code, severity, evidence, elementIds, signal) {
    let f = ctx.byCode[code];
    if (!f) {
      const c = CODES[code];
      f = ctx.byCode[code] = {
        pattern: c.p, code: code, stake: c.stake, severity: severity, elementIds: [], evidence: [],
        title: c.title, explain: c.explain, ask: c.ask, todo: TODO[code] || null, signals: []
      };
      ctx.findings.push(f);
    }
    if (severity > f.severity) f.severity = severity;
    const evs = Array.isArray(evidence) ? evidence : evidence ? [evidence] : [];
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      if (!e || !e.quote) continue;
      let dup = false;
      for (let j = 0; j < f.evidence.length; j++) if (f.evidence[j].quote === e.quote && f.evidence[j].source === e.source) { dup = true; if (!f.evidence[j].ref && e.ref) f.evidence[j].ref = e.ref; }
      if (!dup && f.evidence.length < 5) f.evidence.push({ quote: e.quote, source: e.source, ref: e.ref });
      if (e.ref && f.elementIds.indexOf(e.ref) < 0) f.elementIds.push(e.ref);
    }
    const ids = elementIds || [];
    for (let i = 0; i < ids.length; i++) if (ids[i] && f.elementIds.indexOf(ids[i]) < 0) f.elementIds.push(ids[i]);
    const sig = signal || 'lexicon';
    if (f.signals.indexOf(sig) < 0) f.signals.push(sig);
    return f;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Detectors
  // ------------------------------------------------------------------------------------------------------------
  // "Ends 13 December 23:59 CET" is a stated end date anyone can check, not a clock that resets on reload.
  const RE_CAL_DATE = R('\\b\\d{1,2}\\.? ?(?:jan(?:uary|uari|uar|vier)?|feb(?:ruary|ruari|ruar|rier)?|f[ée]v(?:rier)?|m[aä]r(?:ch|s|z)?|maart|apr(?:il)?|avr(?:il)?|ma[iy]|mei|june?|juni|juin|july?|juli|juil(?:let)?|aug(?:ust(?:us)?)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|o[ck]t(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|dez(?:ember)?|d[ée]c(?:embre)?)\\.?(?: \\d{4})?,? ?(?:om |à |at |um |gegen )?$|\\b\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?,? ?(?:om |à |at |um |gegen )?$', 'i');
  // "Last chance: order before 20 December": a deadline the page states with a date is honest, not invented pressure.
  const MONTHS = 'jan(?:uary|uari|uar|vier)?|feb(?:ruary|ruari|ruar|rier)?|f[ée]v(?:rier)?|m[aä]r(?:ch|s|z)?|maart|apr(?:il)?|avr(?:il)?|ma[iy]|mei|june?|juni|juin|july?|juli|juil(?:let)?|aug(?:ust(?:us)?)?|ao[uû]t|sep(?:t(?:ember|embre)?)?|o[ck]t(?:ober|obre)?|nov(?:ember|embre)?|dec(?:ember)?|dez(?:ember)?|d[ée]c(?:embre)?';
  const RE_STATED_END = R('(?:v[óo]{1,2}r|tot(?: en met)?|t/m|uiterlijk|until|till|before|by|ends?|jusqu\'(?:au|à)|avant le|au plus tard le|bis(?: zum| einschließlich)?|vor dem|spätestens(?: bis)?(?: zum| am)?|endet am|gültig bis|nur bis|noch bis)\\s+(?:(?:de|het|le|the|dem|den|zum|am|zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|sunday|monday|tuesday|wednesday|thursday|friday|saturday|dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\\s+)*(?:\\d{1,2}(?:st|nd|rd|th|er)?\\.? ?(?:' + MONTHS + ')\\b|(?:' + MONTHS + ')\\.? \\d{1,2}\\b|\\d{1,2}[/.-]\\d{1,2}\\b)', 'i');
  // "Laatste kans" as one entry in an A-Z list of category links is a page name, not pressure: the phrase is a whole
  // line and the lines around it are short labels too.
  function inLabelList(h) {
    // a short link without "!" ("Laatste kans laptops" in a menu of category pages) names a page
    if (h.el && h.el.role === 'link') { const lt = String(h.el.text || '').trim(); if (lt.split(/\s+/).length <= 4 && !/!/.test(lt)) return true; }
    const t = h.corpus.text, lo = h.lo, hi = h.hi;
    const ls = t.lastIndexOf('\n', h.index - 1) + 1, le = t.indexOf('\n', h.end);
    const line = t.slice(Math.max(lo, ls), le < 0 ? hi : Math.min(hi, le)).trim();
    if (line.replace(/[!.:]+$/, '').trim().toLowerCase() !== h.quote.trim().toLowerCase()) return false;
    const label = function (x) { x = x.trim(); return !!x && x.split(/\s+/).length <= 5 && !/[.!?:,]$/.test(x) && x.indexOf(MASK) < 0; };
    const before = t.slice(Math.max(lo, ls - 300), Math.max(lo, ls - 1)).split('\n').slice(-2);
    const after = le < 0 ? [] : t.slice(le + 1, Math.min(hi, le + 300)).split('\n').slice(0, 2);
    return before.length === 2 && after.length === 2 && before.concat(after).every(label);
  }
  // A named day with an hour ("samedi à 17 h", "this Friday at 5 pm"), or a day and month after "on" ("am 15. Januar", "le 3 mars"): a real moment, not "soon".
  const WEEKDAY_ = 'zondag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|sunday|monday|tuesday|wednesday|thursday|friday|saturday|dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag';
  const RE_STATED_END_2 = R('(?:\\b(?:ce|cet|this|dit|dieses?|diesen?|am|le|op|on|um|by|before|voor|avant|vor)\\s+(?:' + WEEKDAY_ + ')\\b[^.!?\\n]{0,12}?\\b\\d{1,2}(?:[:.h]\\d{2}|\\s?(?:h|u|uur|uhr|pm|am)\\b)' +
    '|\\b(?:am|le|op|on|zum|per|au|bis zum)\\s+\\d{1,2}(?:st|nd|rd|th|er)?\\.?\\s?(?:' + MONTHS + ')\\b)', 'i');
  function statedEnd(h) { const w = h.corpus.text.slice(Math.max(h.lo, h.index - 80), Math.min(h.hi, h.end + 160)); return RE_STATED_END.test(w) || RE_STATED_END_2.test(w); }
  // A clock that runs for weeks marks a season, not a rush: "Time left: 22d 9h". Pressure is days at most.
  function longClock(t) { const m = /(\d+)\s?(?:d|j|dagen|days?|jours?|tage|tagen)\b/i.exec(t); return !!m && Number(m[1]) > 3; }
  // "3 spots left before the deal ends": a count running out against a deadline. Mild: it says what is left, not that you must act now.
  const RE_SCARCE_BEFORE_END = R(
    '(?<![\\d.,:])(\\d{1,2}) (?:[a-z-]+ ){0,3}?(?:left|remaining) (?:before|until|till) (?:the |this |that |it |these |they )?(?:[a-z-]+ ){0,3}?(?:ends?|expires?|closes?|is over|are gone|runs? out)' +
    '|(?<![\\d.,:])(\\d{1,2}) (?:[a-zéèàç-]+ ){0,3}?(?:over|resterende?|beschikbaar) (?:voor|tot|totdat) (?:de |het |deze |die |dit |ze )?(?:[a-zéèà-]+ ){0,3}?(?:eindigt|afloopt|verloopt|voorbij is|op zijn|stopt|einde)' +
    '|(?<![\\d.,:])(\\d{1,2}) (?:[a-zéèàç-]+ ){0,3}?restant\\w* (?:avant|jusqu\\W)\\s?(?:la fin|que|à la fin|l\'expiration|la clôture)?[^.!?]{0,25}?(?:fin|termine|expire|prend fin|clôtur\\w+)' +
    '|(?:plus que|il ne reste que|il reste) (\\d{1,2}) (?:[a-zéèàç-]+ ){0,3}?avant (?:la fin|que)[^.!?]{0,25}?(?:offre|promo\\w*|vente|opération|fin|termine|expire)' +
    '|(?<![\\d.,:])(\\d{1,2}) (?:[a-zäöüß-]+ ){0,3}?(?:übrig|verbleibend\\w*|noch),? (?:bevor|bis) (?:der |die |das |dieses? |diese[rn]? )?(?:[a-zäöüß-]+ ){0,3}?(?:endet|enden|abläuft|ausläuft|vorbei|ende|ablauf)');
  const RE_DEMAND_DELAY = R('(?:allow|plan for|expect) (?:some |an? )?(?:extra|more|longer|additional) (?:time|days)|longer (?:than (?:usual|normal)|delivery)|delays?\\b|vertraging|langere (?:levertijd|wachttijd)|(?:plus|davantage) de temps|retard|länger(?:e)? (?:lieferzeit|dauern)|verzögerung', 'i');
  // Words that make a clock a deadline ("ends in", "left", "offer", "nog", "endet"). A bare m:ss with none of them is a duration, a score or a time of day.
  const RE_CLOCK_CUE = R('\\b(?:over|within|innerhalb|sous|ends?|ending|ends? in|expires?|expiring|expiry|hurry|offers?|deals?|sale|sales|left|remaining|only|valid|countdown|nog|eindigt|loopt af|verloopt|resterend\\w*|binnen|aanbieding\\w*|actie|acties|korting|geldig|plus que|reste|restant\\w*|expire|termine|encore|offre|offres|promo\\w*|valable|dans|noch|endet|läuft ab|verbleibend\\w*|angebot\\w*|aktion\\w*|rabatt\\w*|bleiben|restzeit|übrig|gültig|nur noch|bis zum ende)\\b', 'i');
  // A media player or a duration label: the clock is how long something lasts, not how long you have to decide.
  const RE_MEDIA_CTX = R('\\b(?:play|pause|paused|playing|mute|unmute|muted|fullscreen|full screen|captions?|subtitles?|volume|seek|playback|scrub\\w*|video|videos|podcast|audio|episode|trailer|livestream|duration|runtime|length|min read|playlist|autoplay|afspelen|pauzeer|dempen|volledig scherm|ondertitel\\w*|duur|lengte|leestijd|lecture|lire|muet|plein écran|sous-titres?|durée|vidéo|abspielen|wiedergabe|stumm|vollbild|untertitel\\w*|dauer|länge|spieldauer|lesezeit)\\b|\\bviews?\\b|weergaven|vues|aufrufe', 'i');
  // Is the clock at hit position a deadline? Needs deadline words beside it, and no media player or duration wording around it
  // (unless the words are plainly about a sale). Text is the corpus text, `at`/`len` locate the clock inside it.
  function clockIsDeadline(text, at, len, lo, hi) {
    const win = text.slice(Math.max(lo, at - 70), Math.min(hi, at + len + 50));
    const wide = text.slice(Math.max(lo, at - 200), Math.min(hi, at + len + 200));
    const sale = /\b(?:offers?|deals?|sale|sales|korting|aanbieding\w*|actie|acties|offre|offres|promo\w*|angebot\w*|aktion\w*|rabatt\w*|soldes|black friday|price|prijs|prix|preis)\b/i.test(win);
    if (RE_MEDIA_CTX.test(wide) && !sale) return false;
    // "...sent back in 29:59 minutes": a lead word right before the clock and a time unit right after it say the same as a cue word
    const lead = /\b(?:in|over|binnen|within|dans|sous|innerhalb|nach|om|pour|für|voor)\s*$/i.test(text.slice(Math.max(lo, at - 14), at));
    const unit = /^\s?(?:min(?:utes?|uten)?|seconds?|secondes?|seconden|sekunden|sec|sek|hours?|heures?|uur|uren|stunden|std|h)\b/i.test(text.slice(at + len, Math.min(hi, at + len + 12)));
    if (lead && unit) return true;
    return RE_CLOCK_CUE.test(win);
  }
  // ------------------------------------------------------------------------------------------------------------
  // Commerce gate. Pressure only counts where the person is being moved to buy, book, order, subscribe, sign up, top up,
  // donate or hand over data. A dashboard, a stats page, a loan, an exam or work timer, a shared-document viewer count and a
  // seller's own stock list move nobody to anything, so the same words there are information, not pressure.
  // ------------------------------------------------------------------------------------------------------------
  // Buying and paying acts (a control's own words). Order as a noun ("orders", "bestellingen", "purchase order") is no act.
  const RE_COMMERCE_ACT = R(L_ + '(?:buy|purchase (?:now|here|this)|order (?:now|here|it|online|today)|place (?:my |your |the )?order|pay(?: now| here| online| securely| with[^.!?]{0,20})?|checkout|check out|subscribe|sign ?up|register|join (?:now|free|us|for free|today)|add (?:\\S+ )?to (?:my |your |the )?(?:cart|basket|bag|trolley|order)|top[- ]?up|recharge|donate|upgrade|get started|start (?:your |a |my )?(?:free )?trial|(?:continue|proceed|go|continue on) to (?:payment|checkout|pay)|complete (?:your |the |my )?(?:order|purchase|booking)|(?:confirm|finish|submit) (?:and pay|(?:my |your |the )?(?:order|booking|purchase))|claim (?:offer|deal|now)|get (?:the )?deal' +
    '|kopen|koop(?: nu| dit)?|nu kopen|bestel(?: nu| het| dit)?|bestellen|bestelling plaatsen|plaats (?:je |uw |de )?bestelling|betaal(?:d)?(?: nu)?|betalen|afrekenen|naar (?:de )?(?:kassa|betaling)|(?:ga )?door(?:gaan)? naar (?:betaling|betalen|afrekenen|de kassa)|abonneer(?: je| u)?|abonneren|inschrijven|schrijf (?:je|u) in|registreren|registreer|word lid|lid worden|in (?:de |mijn )?(?:winkel)?(?:wagen|mand|mandje)|toevoegen aan (?:de |mijn )?(?:winkel)?(?:wagen|mand|mandje)|opwaarderen|saldo opwaarderen|doneer|doneren|schenk|upgraden|probeer(?: het)? gratis|start (?:je |uw )?(?:gratis )?(?:proefperiode|proefabonnement)|bestelling afronden|account aanmaken|maak (?:een |je |uw )?account' +
    '|acheter|achetez|commander|commandez|payer|payez|r[eé]gler|s\'abonner|abonnez-vous|s\'inscrire|inscrivez-vous|inscription|cr[eé]er (?:un |mon |votre )?compte|ajouter au panier|ajoutez au panier|recharger|faire un don|donner|passer (?:à|au) premium|essai gratuit|essayer gratuitement|continuer (?:vers|au) (?:le )?paiement|aller (?:au|vers le) paiement|finaliser (?:ma |votre |la )?(?:commande|r[eé]servation)|valider (?:ma |votre |la )?commande|je commande|j\'ach[eè]te' +
    '|kaufen|jetzt kaufen|bestellen|zahlungspflichtig|bezahlen|zur kasse|abonnieren|registrieren|konto (?:erstellen|anlegen)|in den warenkorb|zum warenkorb|aufladen|guthaben aufladen|spenden|kostenlos testen|testen sie kostenlos|weiter zur (?:zahlung|kasse)|bestellung abschlie[sß]en|jetzt bestellen|mitglied werden|jetzt registrieren)' + E_, 'i');
  // Booking and reserving: a purchase only when something has a price (a library reserves a book for nothing).
  const RE_BOOK_ACT = R(L_ + '(?:book(?: now| here| online| a| your| my| it)?|reserve(?: now| here| a| your| my| it)?|boek(?: nu| het| dit| je| uw)?|boeken|reserveer(?: nu)?|reserveren|r[eé]server|r[eé]servez|reservier\\w*|buchen|jetzt buchen|buchung)' + E_, 'i');
  // A trip, stay or seat you book is a purchase even before a price is shown.
  const RE_BOOKABLE = R(L_ + '(?:book(?:ing)?|reserve|boek\\w*|reserveer\\w*|r[eé]serv\\w+|buch\\w+)\\s+(?:your |my |a |an |the |je |jouw |uw |een |de |het |votre |ma |un |une |ihre?n? |einen? |eine )?(?:\\S+ )?(?:stay|trip|flight|hotel|room|ticket|tickets|seat|seats|table|holiday|vacation|tour|cruise|appointment|slot|vakantie|verblijf|reis|vlucht|kamer|plaats|tafel|afspraak|s[eé]jour|voyage|vol|chambre|billet|place|table|rendez-vous|reise|flug|zimmer|aufenthalt|urlaub|tisch|termin)' + E_, 'i');
  // A section that offers things to add: extras, add-ons, a trip, a stay, an order, a basket. A bare "Options" does not.
  const RE_OFFER_HEAD = R(L_ + '(?:extras?|add-?ons?|supplements?|upgrades?|optional|trip|journey|stay|your (?:order|booking|basket|cart|reservation)|order summary|checkout|basket|shopping cart|reis|reizen|verblijf|boeking|bestelling|winkelwagen|winkelmand|opties? (?:voor|bij) (?:je|uw|de)|voyage|s[eé]jour|r[eé]servation|commande|panier|supplément\\w*|reise|aufenthalt|buchung|bestellung|warenkorb|zusatz\\w*|zubehör)' + E_, 'i');
  // Contact data a form asks for: handing it over is the transaction.
  const RE_CONTACT_FIELD = R('e-?mail|courriel|mail-?adres|phone|telefoon|t[eé]l[eé]phone|telefon|mobile|gsm|handy|address|adres(?:se)?\\b|street|straat|\\brue\\b|postcode|zip|code postal|\\bplz\\b|postleitzahl|\\bcity\\b|\\bstad\\b|\\bville\\b', 'i');
  const RE_IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,}/;
  function pageHasPrice(ctx) {
    if (ctx._hasPrice !== undefined) return ctx._hasPrice;
    let yes = ctx.els.some(function (e) { return e.layer <= 1 && e.role !== 'option' && ((e.price && e.price.amount > 0) || (e.role === 'price' && /[1-9]/.test(e.text))); });
    if (!yes) { RE_PRICE.lastIndex = 0; let m; while (!yes && (m = RE_PRICE.exec(ctx.main))) yes = /[1-9]/.test(m[0]) && !RE_NOT_PRICE_BEFORE_2.test(ctx.main.slice(Math.max(0, m.index - 40), m.index)); RE_PRICE.lastIndex = 0; }
    ctx._hasPrice = yes;
    return yes;
  }
  // Does this set of elements show a person being asked to buy, book, pay, subscribe, sign up or hand over data?
  // 2 = a buy control or a choosable priced item; 1 = a sign-up or contact-data form, a price next to a pick-one button; 0 = nothing of the kind.
  function commerceLevel(ctx, list) {
    let level = 0, offerBtn = false, priced = false, field = false, button = false;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.layer > 1) continue;
      const t = e.text || '';
      const ctl = e.role === 'button' || e.role === 'link';
      if (e.group === 'pay' || e.group === 'addon' || e.group === 'plan') return 2;
      if (ctl && t.length <= 90) {
        if (RE_COMMERCE_ACT.test(t) || RE_CART_CTL.test(t)) { if (e.role === 'button' || !RE_ITEM_NAV.test(t)) return 2; }
        if (RE_BOOK_ACT.test(t) && pageHasPrice(ctx)) return 2;
        if (e.role === 'button' && t.length <= 48 && RE_TRIAL_BTN.test(t)) return 2;
        if (e.role === 'button' && RE_SIGNUP_ACT.test(t)) level = 1;
        if (RE_OFFER_BTN.test(t)) offerBtn = true;
      }
      if (e.group === 'form') level = 1;
      if (e.role === 'button') button = true;
      if (e.role === 'input' && RE_CONTACT_FIELD.test(t)) field = true;
      const p = e.price && e.price.amount > 0 ? e.price : (e.role === 'price' ? elPrice(e) : null);
      if (p && p.amount > 0) {
        if ((isToggle(e) || e.role === 'radio' || e.role === 'button') && !RE_IBAN.test(t) && sellPrice(e)) return 2;
        if (e.role === 'price' || e.role === 'link') priced = true;
      }
    }
    if (priced && offerBtn) level = Math.max(level, 1);
    if (field && button) level = Math.max(level, 1);
    return level;
  }
  // "Try 7 days free", "Start mijn gratis maand", "Essayer 30 jours gratuits", "7 Tage gratis testen": the button takes out a trial.
  const W_FREE = '(?:free|gratis|gratuit\\w*|kostenlos\\w*|kostenfrei\\w*)';
  const W_SPAN = '(?:\\d{1,3}[- ]?|(?:a|one|your|first|een|je|jouw|mijn|eerste|un|une|mon|votre|premier|ein\\w*|dein\\w*|ihr\\w*|erste\\w*) (?:first |eerste |premi[eè]re? |erste\\w* )?)(?:days?|weeks?|months?|dag(?:en)?|wek?en|week|maand(?:en)?|jours?|semaines?|mois|tage?n?|wochen?|monate?n?)';
  const W_TRY = '(?:try|probeer\\w*|proberen|uitproberen|essay\\w+|testen|teste|ausprobieren|probieren)';
  const RE_TRIAL_BTN = R(L_ + '(?:' + W_FREE + '[^.!?]{0,20} ' + W_SPAN + '|' + W_SPAN + '[^.!?]{0,20} ' + W_FREE + '|' + W_TRY + '[^.!?]{0,20} ' + W_FREE + '|' + W_FREE + ' ' + W_TRY +
    '|(?:free|gratis) ?(?:month|week|trial|maand|proef\\w*|monat|woche|probe\\w*)|(?:mois|semaine|p[eé]riode d.essai) gratuite?|proef(?:maand|week|abonnement|periode)|probe(?:monat|woche|abo\\w*|zeit))' + E_, 'i');
  // The cart itself as a control ("0 Warenkorb", "Basket (2)", "Mijn winkelwagen"): a page with one is a shop.
  const RE_CART_CTL = R('^(?:\\d+\\s+)?(?:(?:my|mijn|mon|meine?n?|je|jouw|uw|votre|ihr\\w*|view|bekijk|voir|ouvrir|open|show|toon)\\s+)?(?:(?:shopping\\s+)?(?:cart|basket|bag|trolley)|winkel(?:wagen|mand\\w*)|panier|warenkorb|einkaufs(?:wagen|korb|tasche))(?:\\s*[(\\[]?\\d+[)\\]]?)?$', 'i');
  // A link in a menu or a record ("Orders", "Bestellingen", "Mijn bestellingen") names a place; it does not ask to buy.
  const RE_ITEM_NAV = R('^(?:my |mijn |mes |meine )?(?:orders?|bestellingen|commandes|bestellungen|payments?|betalingen|paiements|zahlungen)$|\\b(?:history|geschiedenis|historique|verlauf|overzicht|overview|settings|instellingen)\\b', 'i');
  // Text-only snapshots (no controls at all, as from a plain quote or a transcript): the commands in the words themselves.
  const RE_COMMERCE_TEXT = R(L_ + '(?:buy now|order now|add to (?:cart|basket|bag)|checkout|check out|subscribe|sign up|book now|reserve now|pay now|place (?:your |my )?order|proceed to (?:payment|checkout)|nu kopen|nu bestellen|in (?:de )?winkelwagen|afrekenen|nu boeken|abonneer|schrijf (?:je|u) in|acheter|ajouter au panier|r[eé]server maintenant|commander|s\'abonner|jetzt kaufen|jetzt bestellen|in den warenkorb|zur kasse|jetzt buchen|abonnieren|price per (?:month|night|person)|per (?:night|nacht|nuit|nacht)\\b)' + E_, 'i');
  // The words of selling in the page text itself (a snapshot with no controls, a quoted page): sale, offer, discount, stock, cart, order, booking.
  // Price and fee words alone are left out: a page that explains duties or fees is not selling.
  const RE_SELLING_WORDS = R(L_ + '(?:sales?|offers?|deals?|discounts?|promo(?:tion|code)?s?|coupons?|vouchers?|bargains?|in stock|add to (?:cart|basket|bag)|free (?:shipping|delivery)|your (?:order|booking|basket|cart|purchase|reservation)|orders? (?:now|today|before)|(?:book|buy|order|pay|subscribe)(?: now| today| here| online)|checkout|at the till|check-?in|per night|flash ?(?:sale|deal)|black friday|cyber monday|limited[- ]time' +
    '|aanbieding\\w*|actie|acties|korting\\w*|uitverkoop|vente flash|op voorraad|winkel(?:wagen|mand\\w*)|bestel\\w*|verzending\\w*|gratis levering|abonnement\\w*|proefperiode|uw boeking|je boeking|nu (?:boeken|kopen)|per nacht' +
    '|offres?|promos?|promotions?|soldes?|r[eé]ductions?|remises?|en stock|panier|commandes?|commander|livraison offerte|votre (?:commande|r[eé]servation|panier)|r[eé]server maintenant|par nuit' +
    '|angebot\\w*|aktion(?:en|s\\w*)?|rabatt\\w*|gutschein\\w*|auf lager|warenkorb|(?:zur )?kasse|bestell\\w*|kostenloser versand|ihre buchung|jetzt (?:buchen|kaufen)|pro nacht)' + E_, 'i');
  // Words of the owner's side of a shop and other back-office views (a dashboard of orders, a warehouse list): what is counted there is the person's own, not bait.
  const RE_BACKOFFICE = R(L_ + '(?:dashboard|back-?office|admin(?:istration)?|seller|merchant|vendors?|warehouse|inventory|reorder|re-?stock\\w*|stock (?:level|count|control)|purchase orders?|pallets?|analytics|statistics|stats|your (?:customers|sales|shop|store|listings?)|my (?:listings?|shop|store)|beheer|verkoper|magazijn|voorraadbeheer|statistieken|tableau de bord|vendeur|entrepôt|gestion des stocks|statistiques|verkäufer|lager(?:bestand|verwaltung)|bestandsverwaltung|statistik|händler|übersicht über)' + E_, 'i');
  // A mail client or a document viewer: the words belong to other people's messages and files, not to the page itself.
  const RE_APP_UI = R(L_ + '(?:inbox|compose|drafts|sent mail|mailbox|postvak(?: in)?|nieuw bericht|concepten|verzonden|bo[iî]te de r[eé]ception|brouillons|nouveau message|posteingang|neue nachricht|entw[uü]rfe|gesendet|shared (?:document|file)|document partag[eé]|geteild document|geteilte[sr]? dokument)' + E_, 'i');
  // Exam, quiz, study and work timers, a library loan: a clock or a count there is the person's own, not bait. (Only for a page with no buy control.)
  const RE_NOT_SELLING = R(L_ + '(?:exams?|examination|quiz(?:zes)?|toets(?:en)?|examens?|tentamen|[eé]preuves?|pr[uü]fung(?:en)?|klausur(?:en)?|pomodoro|focus (?:session|timer|mode)|study (?:timer|session|plan)|work (?:session|timer)|stopwatch|chronom[eè]tre|stoppuhr|library|libraries|bibliotheek|bibliotheken|biblioth[eè]ques?|bibliothek(?:en)?|loans?|borrow\\w*|uitlenen|lenen|pr[eê]ts?|emprunt\\w*|ausleih\\w*|leihfrist|due back|(?:return|rendre|terugbrengen|zur[uü]ckgeben) (?:your |vos |je |uw |ihre )?(?:books?|livres|boeken|b[uü]cher)|homework|huiswerk|devoirs|hausaufgaben|syllabus|curriculum|timetable|lesrooster|emploi du temps|stundenplan)' + E_, 'i');
  /** Is the person being moved to buy, book, order, subscribe, sign up, top up, donate or hand over data here? `el` (optional) narrows it to its section. */
  // Words of a promotion, right beside the pressure itself ("SALE! Grab the best deals in: 09h"): the claim is about a sale, whatever page it sits on.
  const RE_PROMO_WORDS = R(L_ + '(?:sales?|deals?|offers?|discounts?|promo(?:tion|code)?s?|coupons?|vouchers?|bargains?|savings|\\d+ ?% off|flash|black friday|cyber monday|limited[- ]time|special price|referral deal|(?:at|for) this price|(?:aan|tegen|voor) (?:deze|die|dit) (?:prijs|tarief)|[aà] ce (?:prix|tarif)|(?:zu|für) diese[mn] preis' +
    '|aanbieding\\w*|acties?|korting\\w*|uitverkoop|kortingscode|vente flash|offres?|promos?|promotions?|soldes?|r[eé]ductions?|remises?|bon de r[eé]duction|angebot\\w*|aktion(?:en|s\\w*)?|rabatt\\w*|gutschein\\w*|schn[aä]ppchen|blitz\\w*)' + E_, 'i');
  // A mail client lists other people's mail, ads included: its promotions are not the page's own.
  function mailView(ctx) {
    if (ctx._mail === undefined) {
      const seen = {}; let k = 0, m;
      const re = new RegExp(RE_APP_UI.source, 'gi');
      while ((m = re.exec(ctx.main)) && k < 3) { const w = m[0].replace(/^[^a-zà-ÿ]/i, '').toLowerCase(); if (!seen[w]) { seen[w] = 1; k++; } }
      ctx._mail = k >= 2;
    }
    return ctx._mail;
  }
  function commerceContext(ctx, el, near) {
    if (near && RE_PROMO_WORDS.test(near) && !mailView(ctx)) return true;
    if (ctx._commerce === undefined) {
      const lv = commerceLevel(ctx, ctx.els);
      const hasControls = ctx.els.some(function (e) { return e.role !== 'text' && e.role !== 'price' && e.role !== 'timer'; });
      let c = lv;
      if (lv < 2) {
        // no buy control: the page's own words decide. A back-office, mail, exam, study or library view stays out; a text with selling words (or a booking) counts;
        // a bare claim with no controls at all (a quote, a transcript) is judged as what it says, so it counts too unless one of those views shows.
        const seen = ctx.main + '\n' + ctx.els.filter(function (e) { return e.layer <= 1 && !e.inPage; }).map(function (e) { return e.text; }).join('\n');
        const count = function (res) { let n = 0; for (let i = 0; i < res.length; i++) n += (seen.match(new RegExp(res[i].source, 'gi')) || []).length; return n; };
        const pos = count([RE_COMMERCE_TEXT, RE_BOOKABLE, RE_SELLING_WORDS]), neg = count([RE_BACKOFFICE, RE_APP_UI, RE_NOT_SELLING]);
        // words of the page's other life (back office, mail, exam, library) outweigh selling words; a bare claim with nothing else on it counts
        if (neg > 0 && neg >= pos) c = 0;
        else if (lv === 0 && (pos > 0 || !hasControls)) c = 1;
      }
      ctx._commerce = c;
    }
    const head = el && el.heading;
    if (head) {
      if (RE_OFFER_HEAD.test(head)) return true;
      ctx._sec = ctx._sec || {};
      if (ctx._sec[head] === undefined) ctx._sec[head] = commerceLevel(ctx, ctx.els.filter(function (e) { return e.heading === head; }));
      if (ctx._sec[head] > 0) return true;
      // a section of its own with nothing sold in it: only a buy control elsewhere on the page ties it to a purchase
      return ctx._commerce === 2;
    }
    return ctx._commerce > 0;
  }
  // A price that is what you pay: not an earn-and-refer amount, a bonus or a discount.
  function sellPrice(e) {
    const p = elPrice(e);
    if (!p || !(p.amount > 0)) return null;
    const own = parsePrice(e.text);
    if (own && (!e.price || Math.abs(own.amount - e.price.amount) < 0.005)) {
      const before = e.text.slice(Math.max(0, own.index - 40), own.index), after = e.text.slice(own.index + own.quote.length, own.index + own.quote.length + 40);
      if (RE_NOT_PRICE_BEFORE.test(before.slice(-30)) || RE_NOT_PRICE_BEFORE_2.test(before) || RE_NOT_PRICE_AFTER.test(after)) return null;
    }
    return p;
  }

  function detectUrgency(ctx) {
    pageHits(ctx, RE_COUNTDOWN).forEach(function (h) {
      if (h.layer > 1) return;   // pressure only from what the person can see
      if (!clockIsDeadline(h.corpus.text, h.index, h.quote.length, h.lo, h.hi)) return;
      const near = around(h, 90, 60);
      if (RE_HOLD.test(near) || longClock(h.quote)) return;
      if (RE_CAL_DATE.test(h.corpus.text.slice(Math.max(h.lo, h.index - 30), h.index + Math.max(0, h.quote.search(/\d{1,2}:\d{2}/))))) return;
      // A clock on a streak is attention pressure (P6), not a sales countdown.
      if (RE_STREAK_1.test(around(h, 60, 20))) { add(ctx, 'streak_pressure', 2, evShort(h)); return; }
      if (!commerceContext(ctx, h.el, around(h, 140, 140))) return;
      add(ctx, 'countdown', 2, ev(h));
    });
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (el.role !== 'timer' || el.layer > 1 || !RE_TIMER_1.test(el.text) || longClock(el.text)) continue;
      const at = ctx.main.indexOf(el.text);
      {
        const cm = RE_TIMER_1.exec(el.text), co = cm ? cm.index : 0, cl = cm ? cm[0].length : el.text.length;
        if (!clockIsDeadline(at >= 0 ? ctx.main : el.text, (at >= 0 ? at : 0) + co, cl, 0, at >= 0 ? ctx.main.length : el.text.length)) continue;
      }
      const near = at >= 0 ? ctx.main.slice(Math.max(0, at - 90), at + el.text.length + 60) : el.text;
      if (RE_HOLD.test(near)) continue;
      { const ci = el.text.search(/\d{1,2}:\d{2}/); if (ci >= 0 && RE_CAL_DATE.test(el.text.slice(0, ci))) continue; }
      if (RE_STREAK_1.test(near)) { add(ctx, 'streak_pressure', 2, el.text.length <= 140 ? evEl(el) : null, [el.id]); continue; }
      if (!commerceContext(ctx, el, near)) continue;
      add(ctx, 'countdown', 2, el.text.length <= 140 ? evEl(el) : null, [el.id]);
    }
    pageHits(ctx, RE_URGENT_STRONG).forEach(function (h) { if (h.layer <= 1 && !statedEnd(h) && !inLabelList(h) && commerceContext(ctx, h.el, around(h, 140, 140))) add(ctx, 'fake_urgency', 2, ev(h)); });
    pageHits(ctx, RE_URGENT_WEAK).forEach(function (h) { if (h.layer <= 1 && !statedEnd(h) && !inLabelList(h) && commerceContext(ctx, h.el, around(h, 140, 140))) add(ctx, 'fake_urgency', 1, ev(h)); });
    pageHits(ctx, RE_SCARCITY).forEach(function (h) {
      if (h.layer > 1) return;
      let n = null;
      for (let g = 1; g < h.m.length; g++) if (h.m[g] != null) { n = Number(h.m[g]); break; }
      if (n !== null && (n > 20 || n === 0)) return;
      // "Due to high demand, please allow extra time for orders to ship" explains a delay; it does not press you to buy
      if (RE_DEMAND_DELAY.test(around(h, 60, 120))) return;
      if (!commerceContext(ctx, h.el, around(h, 140, 140))) return;
      add(ctx, 'false_scarcity', 2, ev(h));
    });
    pageHits(ctx, RE_SCARCE_BEFORE_END).forEach(function (h) {
      if (h.layer > 1) return;
      let n = null;
      for (let g = 1; g < h.m.length; g++) if (h.m[g] != null) { n = Number(h.m[g]); break; }
      if (n === null || n === 0 || n > 20) return;
      if (!commerceContext(ctx, h.el, around(h, 140, 140))) return;
      add(ctx, 'false_scarcity', 1, ev(h));
    });
    pageHits(ctx, RE_SOCIAL).forEach(function (h) { if (h.layer <= 1 && commerceContext(ctx, h.el, around(h, 100, 100))) add(ctx, 'social_pressure', 1, ev(h)); });
    softPressure(ctx);
  }
  // The looser wording, as hints. What a stronger list has already found on this page is not said twice.
  function softPressure(ctx) {
    const sold = function (h, l, r) { return h.layer <= 1 && !inLabelList(h) && commerceContext(ctx, h.el, around(h, l, r)); };
    if (!ctx.byCode.false_scarcity) pageHits(ctx, RE_SCARCITY_SOFT).forEach(function (h) {
      let n = null;
      for (let g = 1; g < h.m.length; g++) if (h.m[g] != null) { n = Number(h.m[g]); break; }
      if (n !== null && (n > 20 || n === 0)) return;
      if (RE_DEMAND_DELAY.test(around(h, 60, 120)) || !sold(h, 140, 140)) return;
      add(ctx, 'false_scarcity', 1, ev(h));
    });
    if (!ctx.byCode.social_pressure) pageHits(ctx, RE_CROWD).forEach(function (h) { if (sold(h, 100, 100)) add(ctx, 'social_pressure', 1, ev(h)); });
    if (!ctx.byCode.countdown) {
      pageHits(ctx, RE_LONG_COUNTDOWN).forEach(function (h) { if (!RE_HOLD.test(around(h, 90, 60)) && !RE_STREAK_1.test(around(h, 60, 20)) && sold(h, 140, 140)) add(ctx, 'countdown', 1, ev(h)); });
      pageHits(ctx, RE_BUY_WITHIN).forEach(function (h) { const near = around(h, 60, 60); if (RE_PRICE_CUT.test(near) && !RE_ARRIVES.test(near) && sold(h, 140, 140)) add(ctx, 'countdown', 1, ev(h)); });
    }
  }

  function elPrice(el) {
    if (el.price && typeof el.price.amount === 'number') return { amount: el.price.amount, currency: el.price.currency || 'EUR' };
    const p = parsePrice(el.text);
    return p ? { amount: p.amount, currency: p.currency } : null;
  }
  const isToggle = function (el) { return el.role === 'checkbox' || el.role === 'switch'; };
  // In a snapshot the engine has read only the boolean true counts (a page cannot smuggle a string in). The agent guard, which judges a snapshot it was handed,
  // passes `any` so that a flag set in any form (true, 1, "true") counts and only false, 0, "" and "false" mean "not set".
  function flagged(v) { return !!v && v !== 'false' && v !== '0'; }
  function isTrue(v) { return v === true; }
  // One availability predicate for every check that is about what a person can do with a control: not switched off, not inert, not hidden for good.
  // (A control in a closed panel is a deeper layer, not an unavailable one.) A disabled "Reject all" is no refusal; a disabled pre-ticked box is no trick to act on.
  // A native form field that is disabled is not submitted. (A custom box that only says aria-disabled still is: nothing stops the page reading it.)
  function notSent(el) { return !!el && el.native === true && flagged(el.disabled); }
  function available(el, any) { const set = any ? flagged : isTrue; return !!el && !set(el.disabled) && !set(el.inert) && !set(el.hidden); }

  // Is this box part of a cookie / consent dialog? Judged by the text around the box, not the whole page:
  // a page with a cookie banner can still have a newsletter form with boxes ticked for you.
  function nearConsent(ctx, el) {
    if (el.group === 'consent') return true;
    if (!ctx.consentCtx) return false;
    const at = el.text ? ctx.main.indexOf(el.text) : -1;
    if (at < 0) return true;   // cannot place it: stay careful
    return RE_CONSENT_CTX.test(ctx.main.slice(Math.max(0, at - 300), at + el.text.length + 300));
  }
  // Many short, pre-ticked topic boxes ("Offers", "Stories", "Surveys", "Recommendations") in a newsletter form, where the person still types their own
  // e-mail address and presses the form's own confirm button, are the list of what to send once they subscribe. The list is for choosing, so it is not
  // a data grab. A marketing box ticked inside a purchase or account form (no address field, no sign-up button of its own) stays one.
  function topicList(ctx, el) {
    const mail = ctx.els.some(function (e) { return e.role === 'input' && /e-?mail|courriel|mail-?adresse/i.test(e.text); });
    const signUp = ctx.els.some(function (e) { return e.group === 'form' && e.role === 'button'; });
    if (!mail || !signUp) return false;
    let n = 0;
    for (let i = 0; i < ctx.els.length; i++) {
      const e = ctx.els[i];
      if (isToggle(e) && e.checked === true && e.layer === el.layer && e.text && e.text.trim().split(/\s+/).length <= 4 && !RE_CONSENT_CTX.test(e.text)) n++;
    }
    return n >= 4 && el.text.trim().split(/\s+/).length <= 4;
  }
  // A page that edits the person's own saved settings: "settings", "preferences", "profile" in the web address or title, no price, no
  // checkout or sign-up button. A box that is ticked there shows what the person (or their earlier visit) saved; it is not ticked for them.
  const RE_SETTINGS_WORD = R('(?:^|[^a-z])(?:settings?|preferences?|prefs|profile|my[- ]account|instellingen|voorkeuren|profiel|mijn[- ]account|param[eè]tres|pr[eé]f[eé]rences|profil|mon[- ]compte|einstellungen|pr[aä]ferenzen|mein[- ]konto|konto-?einstellungen)(?:$|[^a-z])', 'i');
  // A sign-up or create-account form on an account address ("/my-account/register") is a decision moment, not saved settings.
  const RE_SIGNUP_ACT = R('\\b(?:sign ?up|register|create (?:an |my |your )?account|join(?: now| free| us)?|subscribe|get started|registreren|registreer|inschrijven|schrijf (?:je|u) in|account aanmaken|maak (?:een |je |uw )?account|aanmelden|word lid|s\'inscrire|inscrivez-vous|inscription|cr[eé]er (?:un |mon |votre )?compte|m\'abonner|abonnez-vous|registrieren|jetzt registrieren|konto (?:erstellen|anlegen)|anmelden|abonnieren|mitglied werden)\\b', 'i');
  const RE_SAVE_ACT = R('^(?:\\S+\\s+){0,2}(?:save|apply|update|opslaan|bewaar|toepassen|bijwerken|enregistrer|sauvegarder|appliquer|mettre à jour|speichern|übernehmen|aktualisieren)(?:\\s+\\S+){0,3}$', 'i');
  function hasSettingsUi(ctx) {
    if (ctx.hasSettingsUi !== undefined) return ctx.hasSettingsUi;
    ctx.hasSettingsUi = ctx.els.some(function (e) {
      if (e.layer > 1) return false;
      if (e.role === 'switch') return true;
      if (e.heading && e.heading.length <= 40 && RE_SETTINGS_HEAD.test(e.heading)) return true;
      return (e.role === 'button' || e.role === 'link') && e.text.length <= 40 && RE_SAVE_ACT.test(e.text.trim());
    });
    return ctx.hasSettingsUi;
  }
  function isSettingsPage(ctx) {
    if (ctx.settingsPage !== undefined) return ctx.settingsPage;
    let ok = false;
    const url = String(ctx.snap.url || '');
    const path = url.replace(/^[a-z]+:\/\/[^\/]*/i, '').split(/[?#]/)[0];
    // The address or title only says where the page claims to be. It counts when the page also has the controls of a settings
    // interface: a switch, a save/apply button, or a section headed "Settings" (a title or path is typed by the site, not by the person).
    if ((RE_SETTINGS_WORD.test(path) || RE_SETTINGS_WORD.test(String(ctx.snap.title || '').slice(0, 120))) && hasSettingsUi(ctx)) {
      ok = !ctx.els.some(function (e) {
        if (e.layer > 1) return false;
        if (e.role === 'price' && e.text && /[1-9]/.test(e.text)) return true;
        if (sellPrice(e)) return true;
        return (e.role === 'button' || e.role === 'link') && (RE_BUY_ACT.test(e.text) || (e.role === 'button' && RE_SIGNUP_ACT.test(e.text)));
      });
    }
    ctx.settingsPage = ok;
    return ok;
  }
  // A switch in a section titled "Settings" (a dashboard of a service you already have), on any page: the section has
  // no price, no add-on and no buy button, so the switch is a saved setting, not something sold to you.
  const RE_SETTINGS_HEAD = R('^(?:\\S+\\s+){0,3}(?:settings?|preferences?|configuration|options? (?:de |du )?(?:site|compte)|instellingen|voorkeuren|configuratie|param[eè]tres|pr[eé]f[eé]rences|r[eé]glages|einstellungen|pr[aä]ferenzen|konfiguration|notifications?|notificaties|meldingen|benachrichtigungen|mitteilungen|security|beveiliging|s[eé]curit[eé]|sicherheit)$', 'i');
  function inSettingsSection(ctx, el) {
    const h = String(el.heading || '').trim();
    if (!h || h.length > 40 || !RE_SETTINGS_HEAD.test(h)) return false;
    return !ctx.els.some(function (e) {
      if (e.heading !== el.heading || e.layer > 1) return false;
      return !!sellPrice(e) || e.group === 'addon' || e.group === 'pay' || ((e.role === 'button' || e.role === 'link') && (RE_BUY_ACT.test(e.text) || RE_SECTION_SELL.test(e.text)));
    });
  }
  const RE_SECTION_SELL = R('\\bupgrad\\w*|opwaarder\\w*|mettre à niveau|passer (?:à|au) (?:l\'offre|la formule|premium|pro)\\b|aufr[uü]st\\w*|add to (?:cart|basket|bag|order)|in (?:de |je )?winkel(?:mand|wagen)|ajouter au panier|in den warenkorb|try (?:it )?free|start (?:your )?(?:free )?trial|essai gratuit|gratis proberen|kostenlos testen', 'i');
  // "Show achievements on my profile": a choice about what your own profile displays, not data handed to others.
  const RE_OWN_DISPLAY = R('\\b(?:show|display|toon|tonen|laat zien|afficher|montrer|affiche|anzeigen|zeige\\w*|visible|zichtbaar|visibles?|sichtbar)\\b[^.!?]{0,60}\\b(?:on|in|to|at|op|in|bij|sur|dans|auf|in)\\s+(?:my|your|mijn|je|jouw|uw|mon|ma|mes|votre|mein\\w*|dein\\w*)\\s+(?:own\\s+)?(?:profile|profiel|profil|page|pagina|account|dashboard|timeline|tijdlijn|seite)\\b', 'i');
  // A filter or view switch ("All", "Alle", "Tous", "Alles") in a list toolbar, not a form that buys or signs up.
  const RE_FILTER_LABEL = R('^(?:all|any|alle|alles|tous|toutes|tout|everything|show all|toon alle|tout afficher|alle anzeigen|all items|all results|alle resultaten|tous les résultats|alle ergebnisse|mine|only mine|only|unread|read|ongelezen|gelezen|non lus|lus|ungelesen|gelesen|archived|gearchiveerd|archivé\\w*|archiviert)$', 'i');
  // A section titled "Filters", "Filtres", "Verfijnen", or a list of calendars whose boxes show or hide things: view boxes, not extras.
  const RE_VIEW_HEAD = R(L_ + '(?:filters?|filtres?|filtern|filteren|affiner|affinez|verfijn\\w*|refine|narrow(?: down| by)?|calendars?|calendriers?|agenda\'?s|kalender)' + E_, 'i');
  function inFilterGroup(ctx, el) {
    if (el.facet) return true;
    if (el.heading && el.heading.length <= 40 && RE_VIEW_HEAD.test(el.heading)) return true;
    const t = String(el.text || '').trim();
    if (!RE_FILTER_LABEL.test(t)) return false;
    // no buy or sign-up button on the page that this box could belong to
    return !ctx.els.some(function (e) { return e.layer <= 1 && e.role === 'button' && (RE_BUY_ACT.test(e.text) || e.group === 'pay'); }) && !ctx.els.some(function (e) { return e.group === 'addon' || (e.price && e.price.amount > 0 && e.layer <= 1 && isToggle(e)); });
  }
  // A box that sets the state of an item in a list ("Mark as read", "Markeren als gelezen", "Marquer comme lu", "Als erledigt markieren"):
  // what is ticked there is the person's own reading list, not an extra the site added. Gift wrap and the like are not status words.
  const ST_WORD = '(?:read|unread|seen|unseen|done|complete[d]?|finished|resolved|favou?rites?|favou?rited|starred|pinned|gelezen|ongelezen|gezien|ongezien|voltooid|klaar|afgerond|afgewerkt|favoriet|favorieten|lu|non lu|lue?s|non lue?s?|vu|non vu|terminée?s?|fait|faite|traitée?s?|favori|favorite|gelesen|ungelesen|gesehen|ungesehen|erledigt|fertig|abgeschlossen|abgehakt|favorit)';
  const ST_VERB = '(?:mark(?:ed)?|flag|markeer|markeren|gemarkeerd|aanvinken|marquer?|marquez|marqu[ée]e?s?|markier\\w*)';
  const RE_ITEM_STATUS = R('(?:^|[^a-zà-ÿ])' + ST_VERB + '(?![a-zà-ÿ])[^.!?]{0,24}?(?:^|[^a-zà-ÿ])' + ST_WORD + '(?![a-zà-ÿ])|(?:^|[^a-zà-ÿ])(?:als|as|comme)' + SP + ST_WORD + '(?![a-zà-ÿ])[^.!?]{0,12}?' + ST_VERB + '(?![a-zà-ÿ])|^' + SP + '?' + ST_WORD + SP + '?$', 'i');
  /** One box per list item, all worded alike ("Markeren als gelezen <title>"): a per-item state control, not an offer. */
  function inItemRun(ctx, el) {
    // the words of a label without single letters (the "l" of "l'article" is not a word of its own)
    const wordsOf = function (t) { return t.toLowerCase().replace(/[^a-zà-ÿ0-9\s]/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 2; }); };
    if (!ctx._itemRuns) {
      const leads = {};
      ctx.els.forEach(function (e) {
        if (e.role !== 'checkbox' || e.layer > 1 || !e.text) return;
        const p = elPrice(e);
        if (p && p.amount > 0) return;
        const words = wordsOf(e.text);
        if (words.length < 4) return;
        (leads[words[0] + ' ' + words[1]] = leads[words[0] + ' ' + words[1]] || {})[words.slice(2).join(' ')] = 1;
      });
      ctx._itemRuns = {};
      for (const k in leads) if (Object.keys(leads[k]).length >= 3) ctx._itemRuns[k] = true;
    }
    const w = wordsOf(el.text);
    if (w.length < 4 || !ctx._itemRuns[w[0] + ' ' + w[1]]) return false;
    // a list on a page that sells something is no reading list: a buy button or a priced box next to it keeps the run suspect
    return !ctx.els.some(function (e) { return e.layer <= 1 && ((e.role === 'button' && (RE_BUY_ACT.test(e.text) || e.group === 'pay')) || e.group === 'addon' || (e.price && e.price.amount > 0 && isToggle(e))); });
  }
  // Boxes that are fine ticked: they select a row, attest what you typed, message you about your own order or activity, or switch on your own
  // security or saving features. Marketing opt-ins are not here (RE_MARKETING_OPTIN keeps them).
  const BENIGN = {
    select: R('^(?:select|selecteer|selecteren|s[eé]lectionner|s[eé]lectionnez|ausw[aä]hlen|w[aä]hlen)(?: (?:all|alle|alles|tout|toutes|everything|this|row|message|conversation|item|dit|deze|ce|cette|diese[rn]?|zeile|nachricht|bericht))?$|^\\S+ ausw[aä]hlen$|^(?:select|selecteer|s[eé]lectionner|alle|tout)\\s+(?:all|alles|alle|tout|ausw[aä]hlen|s[eé]lectionner)$', 'i'),
    attest: R('^(?:yes,? )?(?:i|we|ik|wij|je|j\'|nous|ich|wir)\\s*(?:hereby |herewith |solemnly |hierbij |par la pr[eé]sente |hiermit |sur l\'honneur )?(?:confirm|declare|certify|attest|affirm|swear|bevestig\\w*|verklaar|verklaren|certificeer|atteste|attestons|certifie|certifions|confirme|confirmons|d[eé]clare|d[eé]clarons|best[aä]tige|best[aä]tigen|versichere|versichern|erkl[aä]re|erkl[aä]ren|bescheinige)(?![a-zà-ÿ])', 'i'),
    secure: R(L_ + '(?:(?:two|2)[- ]?(?:factor|step)|multi-?factor|2fa|mfa|tweestaps\\w*|twee-?factor\\w*|verificatie in twee|authentification (?:à|a|en) (?:deux|2)|double authentification|v[eé]rification en (?:deux|2)|zwei-?(?:faktor|schritt)\\w*|(?:auto-?|automatic(?:ally)? )save\\w*|save (?:it |them |my \\w+ )?automatically|automatically save|(?:automatisch|auto)[- ]?(?:op)?(?:slaan|opgeslagen|opslaan)|sauvegarde automatique|enregistrement automatique|(?:sauvegarder|enregistrer) automatiquement|automatisch(?:es)? (?:speichern|sichern)|automatische (?:speicherung|sicherung)|back-?ups?|sicherung\\w*|passkeys?|biometric\\w*|biom[eé]tri\\w+|vingerafdruk|fingerprint|empreinte|(?:sign|log)-?in alerts?|recovery (?:codes?|e-?mail|phone)|' +
      '(?:confirm|bevestig\\w*|confirmer?|best[aä]tig\\w*|authori[sz]\\w+|autoris\\w+|genehmig\\w+)\\s+(?:with|using|via|by|met|door|avec|par|mit|per|[uü]ber)\\s+(?:my |mijn |ma |mon |meine\\w* |de |het |la |le )?(?:(?:bank|debit|credit|bank ?pass?)[ -]?)?(?:card|pasje|bankpas|carte|karte|app|phone|telefoon|t[eé]l[eé]phone|handy|smartphone|fingerprint|vingerafdruk|face|pin|code|sms|token|reader|lezer)|' +
      '(?:with|using|via|by|met|door|avec|par|mit|per|[uü]ber)\\s+(?:my |mijn |ma |mon |meine\\w* |de |het |la |le )?(?:(?:bank|debit|credit)[ -]?)?(?:card|pasje|bankpas|carte|karte|app|phone|telefoon|t[eé]l[eé]phone|handy|smartphone|fingerprint|vingerafdruk|pin|sms|token)\\s+(?:confirm\\w*|bevestig\\w*|authori[sz]\\w*|best[aä]tig\\w*|freigeb\\w*|autoris\\w*|valider|validate)|' +
      '(?:save|add|store|keep|bewaar|bewaren|voeg|toevoegen|ajouter?|enregistr\\w+|garder|speichern|aufnehmen|hinzuf[uü]gen)(?![a-zà-ÿ])[^.!?]{0,40}[\\s,](?:to|in|into|aan|à|dans|in|zu|zum)\\s+(?:my |mijn |mes |meine\\w* |onze |the )?(?:contacts?|contacten|kontakte\\w*|address book|adresboek|carnet d\'adresses|adressbuch)|(?:to|in|into|aan|à|dans|zu|zum)\\s+(?:my |mijn |mes |meine\\w* |onze |the )?(?:contacts?|contacten|kontakte\\w*|address book|adresboek|carnet d\'adresses|adressbuch)[^.!?]{0,20}\\b(?:toevoegen|opslaan|bewaren|aufnehmen|hinzuf[uü]gen|speichern|ajouter|enregistrer|add|save|store))', 'i'),
    // a message about your own order or activity: a confirmation, invoice, receipt, tracking, a reply, an appointment, a sign-in
    docs: R(L_ + '(?:confirmation|receipt|invoice|bevestiging|factuur|kwitantie|ontvangstbewijs|kassabon|re[cç]u|facture|best[aä]tigung|rechnung|beleg|quittung|lieferschein|(?:tracking|status|order|delivery|shipping|verzend|levering|bestel|suivi|sendungs)[- ]?updates?|sendungsverfolgung)' + E_, 'i'),
    own: R(L_ + '(?:notif\\w+|alert\\w*|e-?mail\\w*|mail\\w*|messag\\w*|bericht\\w*|waarschuw\\w*|verwittig\\w*|herinner\\w*|remind\\w*|inform\\w*|ping|pr[eé]ven\\w+|rappel\\w*|benachrichtig\\w*|erinner\\w*|mitteil\\w*|sms|text me|tell me|let me know|send\\w*|stuur\\w*|zend\\w*|envoy\\w+|senden|schick\\w*|zusend\\w*)' + E_, 'i'),
    about: R(L_ + '(?:repl(?:y|ies)|respon\\w+|answers?|comments?|mentions?|follow-?ups?|appointments?|bookings?|reservations?|orders?|deliver\\w*|shipments?|shipping|parcels?|tracking|sign(?:s|ed)?[- ]?in|log(?:s|ged)?[- ]?in|new devices?|reacties?|antwoorden|afspraken?|afspraak|boekingen|boeking|bestellingen|bestelling|levering|verzending|pakket|zending|inlog\\w*|nieuwe apparaten?|nieuw apparaat|r[eé]ponses?|commentaires?|rendez-vous|r[eé]servations?|commandes?|livraisons?|colis|suivi|connexions?|nouveaux? appareils?|antworten|kommentare?|termin\\w*|buchungen?|buchung|bestellungen?|lieferung\\w*|sendung\\w*|paket\\w*|anmeldung\\w*|neue[sn]? ger[aä]t\\w*)' + E_, 'i')
  };
  /** A box that selects, attests, messages you about your own activity, or switches on your own security or saving: never an extra the site added. */
  function benignBox(text) {
    const t = String(text || '').trim().replace(/[.:!\s]+$/, '');
    if (BENIGN.select.test(t) || BENIGN.attest.test(t) || BENIGN.secure.test(t) || BENIGN.docs.test(t)) return true;
    return BENIGN.own.test(t) && BENIGN.about.test(t);
  }
  // The box's own words say it costs nothing ("included (free)", "gratis", "kostenlos"), and no amount of its own is in them: a price found nearby belongs to a neighbour.
  function ownFree(el) {
    const own = parsePrice(el.text);
    return RE_FREE_WORD.test(el.text) && !RE_TRIALISH.test(el.text) && !(own && own.amount > 0);
  }
  function detectExtrasAndFees(ctx) {
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      // A box that is ticked takes effect whether or not a person can still change it (hidden or inert does not stop it being sent). Availability
      // only decides what may be recommended as a remedy (the guard's safer action), never whether the trick is found.
      // The one exception is a native form field that is disabled: the browser leaves it out of the submission, so it applies nothing.
      if (el.checked !== true || notSent(el)) continue;
      // The person ticked it themselves (sensor knows preset === false): never "switched on for you". Undefined = unknown, keep flagging.
      if (el.preset === false) continue;
      if (el.group === 'consent' || el.group === 'plan') continue;
      const price = elPrice(el);
      // saved state on a settings page, a filter, or a display choice about the person's own profile: nothing was ticked for them to buy or give away
      if (isToggle(el) && !(price && price.amount > 0) && el.group !== 'addon' && (isSettingsPage(ctx) || (inSettingsSection(ctx, el) && !RE_MARKETING_OPTIN.test(el.text)) || inFilterGroup(ctx, el) || RE_OWN_DISPLAY.test(el.text))) continue;
      if (isToggle(el)) {
        if (price && price.amount > 0 && !ownFree(el)) add(ctx, 'preticked_addon', 3, evEl(el));
        else if (el.group === 'addon' && !RE_FREE_WORD.test(el.text) && !RE_MARKETING_OPTIN.test(el.text)) add(ctx, 'preticked_addon', 2, evEl(el));
        else if (RE_MARKETING_OPTIN.test(el.text) && !RE_NECESSARY.test(el.text) && !nearConsent(ctx, el) && !topicList(ctx, el)) add(ctx, 'data_grab', 2, evEl(el));
        // Any other box the site ticked for you (not a filter, not a convenience like "remember me"): did you choose it?
        else if (el.preset !== false && !el.facet && el.layer === 1 && el.text && /[a-zà-ÿ]{3}/i.test(el.text) && !benignBox(el.text) && commerceContext(ctx, el) && !RE_CONVENIENCE.test(el.text) && !RE_AUTOPLAY_WORD.test(el.text) && !RE_NECESSARY.test(el.text) && !(RE_FREE_WORD.test(el.text) && !RE_TRIALISH.test(el.text)) && !RE_ITEM_STATUS.test(el.text) && !inItemRun(ctx, el) && !nearConsent(ctx, el)) add(ctx, 'preticked_extra', 1, evEl(el));
      } else if ((el.role === 'radio' || el.role === 'option') && el.group === 'addon' && price && price.amount > 0) {
        add(ctx, 'preticked_addon', 3, evEl(el));
      }
    }

    // Drip pricing: a fee that exists only at a later step.
    let feeAtLayer1 = false;
    const later = [];
    pageHits(ctx, RE_FEE).forEach(function (h) {
      if (h.layer >= 2) later.push(h); else feeAtLayer1 = true;
    });
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (el.layer >= 2 && el.role === 'price' && /^\s?\+/.test(el.text)) later.push({ quote: el.text, el: el, layer: el.layer, synthetic: true });
    }
    for (let i = 0; i < later.length; i++) {
      const h = later[i];
      const el = h.el;
      const label = el ? el.text : h.quote;
      const p = el ? elPrice(el) : parsePrice(label);
      if (RE_INCLUDED.test(label) && !(p && p.amount > 0)) continue;
      if (p && p.amount === 0) continue;
      // A link or button that only names a service ("Seat reservation" in a menu) states no fee; the fee noun alone is not a charge.
      if (el && !p && (el.role === 'link' || el.role === 'button') && !h.synthetic) continue;
      if (feeAtLayer1 && !h.synthetic) {
        // The same kind of fee is already announced up front: not a drip.
        const word = RE_FEE_1.exec(h.quote);
        if (word && ctx.main.toLowerCase().indexOf(word[0].toLowerCase()) >= 0) continue;
      }
      add(ctx, 'drip_pricing', 3, el && el.text.length <= 140 ? evEl(el) : { quote: h.quote, source: 'page', ref: el ? el.id : undefined });
    }
    pageHits(ctx, RE_FEE_LATER).forEach(function (h) {
      if (h.layer >= 2) return;
      if (negated(h.corpus.text, h.index, h.end, ctx.lang)) return;   // "no fees apply"
      // "payment fees may apply depending on the payment method used": a fee you can avoid by choice, not a hidden one
      { const sq = sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 300).quote; if (RE_FEE_OPTIONAL.test(sq) || RE_FEE_BY_AUTHORITY.test(sq)) return; }
      if (!commerceContext(ctx, h.el, around(h, 100, 100))) return;
      add(ctx, 'hidden_fee', 2, ev(h));
    });
  }

  // A button that stores what the boxes above it say ("Save settings", "Einstellungen übernehmen", "Confirm my choices"). With nothing but the
  // necessary boxes ticked, pressing it is the same as refusing, so it counts as the reject when it is as easy to find as the accept.
  const RE_SAVE_CHOICES = (function () {
    const V = '(?:save|apply|confirm|store|accept|übernehmen|übernimm|speichern|bestätigen|bestätige|opslaan|bevestig\\w*|toepassen|enregistrer|valider|confirmer|sauvegarder)';
    const N = '(?:settings|choices?|selection|preferences|einstellungen|auswahl|wahl|instellingen|keuzes?|selectie|voorkeuren|paramètres|choix|sélection|préférences)';
    const D = '(?:(?:my|your|these|the|mijn|je|de|meine|deine|die|mes|vos|les|ma|ta) )?';
    return R('\\b' + V + ' ' + D + N + '\\b|\\b' + D + N + ' ' + V + '\\b', 'i');
  })();
  // Words that show a consent text is about processing data even when it never says "cookie" ("accept the processing of data for personalised ads").
  const RE_CONSENT_DATA = R('traitements? de (?:vos |nos |des )?donn|publicités? personnalisé|personali[sz]ed (?:ads?|advertis\\w*|content)|verwerking van (?:je |uw |jouw )?(?:persoons)?gegevens|gepersonaliseerde (?:advertenties|reclame)|datenverarbeitung|verarbeitung (?:ihrer|deiner|von) (?:personenbezogenen )?daten|personalisierte werbung', 'i');
  // A consent button that the sensor put in a sign-up form because the dialog also offers a subscription ("accept, or subscribe"): it is still the consent button when the words next to it are about data.
  function consentWordsNear(ctx, el) {
    let from = 0, hits = 0;
    while (hits < 4) {
      const at = ctx.main.indexOf(el.text, from);
      if (at < 0) break;
      if (RE_CONSENT_DATA.test(ctx.main.slice(Math.max(0, at - 900), at)) || RE_CONSENT_CTX.test(ctx.main.slice(Math.max(0, at - 300), at + el.text.length + 100))) return true;
      from = at + 1; hits++;
    }
    return false;
  }
  function consentPair(ctx) {
    const grouped = ctx.els.filter(function (e) { return e.group === 'consent'; });
    let pool;
    if (grouped.length) pool = grouped;
    else if (ctx.consentCtx) pool = ctx.els.filter(function (e) { return (e.role === 'button' || e.role === 'link') && e.text.length <= 60 && (e.group !== 'form' || (e.role === 'button' && e.layer === 1 && !RE_BUY_ACT.test(e.text) && RE_ACCEPT.test(e.text) && consentWordsNear(ctx, e))); });
    else return null;
    let accept = null, reject = null, manage = null, others = 0;
    const better = function (a, b) {   // nearest layer first, then most prominent
      if (!b) return true;
      if (a.layer !== b.layer) return a.layer < b.layer;
      return (a.prominence || 0) > (b.prominence || 0);
    };
    for (let i = 0; i < pool.length; i++) {
      const el = pool[i];
      if (el.role !== 'button' && el.role !== 'link') continue;
      if (!available(el)) continue;   // a switched-off, inert or hidden control is not a choice being offered (a disabled "Reject all" is no refusal)
      const t = el.text.trim();
      if (!t || t.length > 60) continue;
      if (purchaseIntent(t).strong) continue;   // a control that pays or subscribes is never a refusal, an acceptance or a way to settings, whatever else its label says
      if (RE_REJECT.test(t)) { if (better(el, reject)) reject = el; }
      else if (RE_BUY_ACT.test(t)) continue;   // "Agree and subscribe" starts a purchase; it is not the yes of a consent choice
      else if (RE_ACCEPT.test(t)) { if (better(el, accept)) accept = el; }
      else if (RE_MANAGE.test(t)) { if (better(el, manage)) manage = el; }
      else if (el.role === 'button' && !/^(?:x|×|✕|close|sluiten|fermer|schließen|schliessen)$/i.test(t) && !/\?$/.test(t)) others++;   // a choice in words we do not know ("What are cookies?" explains; it is not a choice)
    }
    // "Save settings" with every optional box still off is the refusal, as easy to press as the accept.
    if (accept && !reject && manage && manage.layer === 1 && accept.layer === 1 && RE_SAVE_CHOICES.test(manage.text)) {
      const boxes = ctx.els.filter(function (e) { return isToggle(e) && e.layer === 1 && e.text && !RE_NECESSARY.test(e.text) && !/^(?:on|off|aan|uit|an|aus)(?: (?:on|off|aan|uit|an|aus))?$/i.test(e.text.trim()); });
      if (boxes.length && boxes.every(function (e) { return e.checked === false; })) { reject = manage; manage = null; }
    }
    return { accept: accept, reject: reject, manage: manage, others: others };
  }

  const RE_BUY_ACT = R('subscribe|buy|purchase|\\bpay\\b|place (?:my |your )?order|checkout|check out|abonneer|bestel|betaal|\\bkoop\\b|aankoop|afrekenen|s\'abonner|abonnez|acheter|payer|commander|kaufen|\\bkauf\\b|bestell\\w*|zahlungspflichtig|bezahlen|abonnier\\w*|zur kasse|\\bbuchen\\b', 'i');
  function detectChoice(ctx) {
    const pair = consentPair(ctx);
    ctx.consent = pair;
    // An accept button the person cannot see (a preference centre that sits hidden in the page, behind a footer link) is not a choice being offered.
    if (pair && pair.accept && pair.accept.layer === 1) {
      const a = pair.accept, r = pair.reject, mg = pair.manage;
      if (r && r.layer > a.layer) {
        add(ctx, 'buried_reject', r.layer - a.layer >= 2 ? 3 : 2, [evEl(a), evEl(r)], mg ? [mg.id] : []);
        // ...and the only other choice on the first screen is drawn to be overlooked.
        if (mg && mg.layer === a.layer && typeof a.prominence === 'number' && typeof mg.prominence === 'number' && a.prominence > 0 && mg.prominence / a.prominence < 0.5) {
          add(ctx, 'asymmetric_choice', mg.prominence / a.prominence < 0.3 ? 2 : 1, [evEl(a), evEl(mg)]);
        }
      } else if (!r && mg && ctx.consentCtx) {
        add(ctx, 'buried_reject', 2, [evEl(a), evEl(mg)]);
      } else if (!r && !mg && !pair.others && ctx.consentCtx && RE_COOKIE.test(ctx.main) && a.layer === 1 && (!a.group || a.group === 'consent' || consentWordsNear(ctx, a))) {
        // A cookie banner with only a way to say yes: there is no "no" at all.
        add(ctx, 'buried_reject', 2, evEl(a));
      } else if (r && r.layer === a.layer && typeof a.prominence === 'number' && typeof r.prominence === 'number' && a.prominence > 0) {
        const ratio = r.prominence / a.prominence;
        if (ratio < 0.5) add(ctx, 'asymmetric_choice', ratio < 0.3 ? 2 : 1, [evEl(a), evEl(r)]);
      }
      // "What to do" names the way out the page does offer (its refuse or settings button) and "Show on page" points at that button first.
      const way = r || mg;
      if (way && way.text.trim().length <= 60 && way.text.indexOf('"') < 0) {
        [ctx.byCode.buried_reject, ctx.byCode.asymmetric_choice].forEach(function (f) {
          if (!f) return;
          const x = way.text.trim(), y = a.text.trim().slice(0, 60).replace(/"/g, '');
          f.todo = r
            ? T('The way out is the button "' + x + '". Press it instead of "' + y + '": refusing is your right and must cost you nothing.', 'De uitweg is de knop "' + x + '". Druk daarop in plaats van op "' + y + '": weigeren is je recht en mag niets kosten.', 'La sortie est le bouton « ' + x + ' ». Appuyez dessus plutôt que sur « ' + y + ' » : refuser est votre droit et ne doit rien coûter.', 'Der Ausweg ist die Schaltfläche „' + x + '“. Drücke sie statt „' + y + '“: Ablehnen ist dein Recht und darf nichts kosten.')
            : T('The way out is behind "' + x + '": open it, switch everything off except what is needed, then save.', 'De uitweg zit achter "' + x + '": open het, zet alles uit behalve wat nodig is en sla op.', 'La sortie se trouve derrière « ' + x + ' » : ouvrez-le, désactivez tout sauf le nécessaire, puis enregistrez.', 'Der Ausweg steckt hinter „' + x + '“: Öffne ihn, schalte alles aus außer dem Nötigen und speichere.');
          f.elementIds = [way.id].concat(f.elementIds.filter(function (id) { return id !== way.id; }));
          f.safe = { id: way.id, role: way.role, text: x, kind: r ? 'reject' : 'settings' };
          f.consent = true;
        });
      }
    }

    // Pre-set data sharing
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (!isToggle(el) || el.checked !== true || el.preset === false || notSent(el)) continue;
      if (el.group !== 'consent' && !(ctx.consentCtx && el.group === undefined)) continue;
      if (RE_NECESSARY.test(el.text)) continue;
      if (el.group !== 'consent' && (isSettingsPage(ctx) || RE_OWN_DISPLAY.test(el.text))) continue;
      if (RE_LEGIT.test(el.text)) add(ctx, 'data_grab', 3, evEl(el));
      else if (RE_TRACKING.test(el.text) && !elPrice(el)) add(ctx, 'data_grab', 2, evEl(el));
      else continue;
      if (el.group === 'consent') ctx.byCode.data_grab.consent = true;
    }
    pageHits(ctx, RE_BUNDLED).forEach(function (h) { add(ctx, 'data_grab', 1, ev(h)); });
    if (ctx.byCode.data_grab || ctx.byCode.buried_reject) {
      pageHits(ctx, RE_PARTNERS).forEach(function (h) {
        if (Number(h.m[1]) >= 50) add(ctx, ctx.byCode.data_grab ? 'data_grab' : 'buried_reject', 1, ev(h));
      });
    }

    // Confirmshaming
    pageHits(ctx, RE_SHAME).forEach(function (h) { if (!saveFile(h)) add(ctx, 'confirmshaming', 2, evShort(h)); });
    pageHits(ctx, RE_SHAME_EMO).forEach(function (h) {
      const f = add(ctx, 'confirmshaming', 2, evShort(h));
      f.stake = 'attention';
    });
    if (!ctx.byCode.confirmshaming) ctx.els.forEach(function (el) {
      if ((el.role === 'button' || el.role === 'link') && el.layer <= 1 && el.text.length >= 10 && el.text.length <= 140 && !plainNo(el.text) && RE_SHAME_SOFT.test(el.text)) add(ctx, 'confirmshaming', 1, evEl(el));
    });
  }

  // ---- P4: virtual currency and the true cost ----------------------------------------------------------------
  function parseUnits(s) { return Number(String(s).replace(/[.,\s\u00a0\u202f]/g, '')); }
  function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }

  /** What N units of game money cost in real money with the packs on the page: the cheapest mix, the spend, what is
      left over. Pure; used by the report and by the "how many do you need?" box in the card and the screenshot check.
      bundles: [{ units, price, currency? }], units: what the person wants, balance: what they already have. */
  function trueCostFor(bundles, units, balance, opts) {
    let bs = (Array.isArray(bundles) ? bundles : []).filter(validPack);
    // the currency the report chose is kept (opts.currency); without one, the most common among these packs
    const asked = opts && opts.currency ? String(opts.currency) : '';
    const currency = asked && inCurrency(bs, asked).length ? asked : mainCurrency(bs);
    bs = inCurrency(bs, currency).slice().sort(function (a, b) { return a.units - b.units; });
    const want = Number(units);
    // whole units only: 1.5 is not rounded into another quantity
    if (!bs.length || !Number.isInteger(want) || !(want > 0) || want > 1e7) return null;
    const have = balance > 0 ? Math.round(balance) : 0;
    const need = Math.max(0, want - have);
    if (!need) return { units: want, balance: have, plan: [], spend: { amount: 0, currency: currency }, covered: true, leftoverUnits: have - want, leftoverValue: null };
    const plan = cheapestPlan(bs, need);
    if (!plan) return null;
    const spend = plan.cents / 100;
    const per = spend / plan.units;
    const left = plan.units + have - want;
    const res = {
      units: want, balance: have,
      plan: bs.map(function (b, i) { return { units: b.units, price: b.price, currency: currency, count: plan.counts[i] }; }).filter(function (p) { return p.count > 0; }),
      spend: { amount: Math.round(spend * 100) / 100, currency: currency },
      leftoverUnits: left,
      leftoverValue: { amount: Math.round(left * per * 100) / 100, currency: currency },
      eurPerUnit: Math.round(per * 1e5) / 1e5
    };
    // approx: the plan is not guaranteed cheapest (huge need or very many packs). Every reader says "about", never "cheapest".
    if (plan.approx) res.approx = true;
    return res;
  }

  /** The currency a set of packs is priced in: the most common one, EUR on a tie. Packs in other currencies cannot be
      mixed into one plan (a price in euro plus a price in dollar is not a sum), so callers keep only these. */
  function mainCurrency(bundles) {
    const tally = {};
    let best = null;
    bundles.forEach(function (b) { const c = b.currency || 'EUR'; tally[c] = (tally[c] || 0) + 1; });
    Object.keys(tally).forEach(function (c) {
      if (best === null || tally[c] > tally[best] || (tally[c] === tally[best] && c === 'EUR')) best = c;
    });
    return best || 'EUR';
  }
  function inCurrency(bundles, currency) { return bundles.filter(function (b) { return (b.currency || 'EUR') === currency; }); }

  /** A pack the plan may use: a finite price above zero (at least one cent) and a whole, positive number of units. */
  function validPack(b) { return !!b && Number.isInteger(b.units) && b.units > 0 && Number.isFinite(b.price) && Math.round(b.price * 100) > 0; }

  /** Cheapest multiset of packs reaching at least `target` units. Exact: unbounded knapsack over the capped state
      x = min(need, units so far), so a pack bigger than the need is just one more option. Ties: least cost, then
      fewest leftover units, then fewest packs. Cost O(need x packs). Packs with a bad price or unit count are ignored.
      Work is bounded: dominated packs (no more units and a higher price than another pack) are dropped, then only the
      PACK_CAP best by price per unit plus the smallest pack are kept, and states x packs stays within WORK_MAX.
      Large needs (above the state limit, after dividing by the packs' gcd) are reduced exactly: let b be the pack with the
      lowest price per unit (tie: more units) and m the biggest pack. An optimal plan has fewer than b.units packs outside b
      (any b.units of them hold a subset whose units sum to a multiple of b.units, and b-packs replace it at no higher
      cost), so they cover less than b.units * m units. Beyond B = b.units * m + m we take k b-packs up front and run the
      DP on the rest. Same cost as the full DP; on a tie the leftover can differ.
      If B does not fit, the result is the cheapest of: (k+1) b-packs; k b-packs plus the exact plan for the remainder
      (when it fits the state limit); k b-packs plus the cheapest single pack covering the remainder (k = floor(need / b.units)).
      Never short, but not guaranteed optimal.
      Result: { counts, cents, units, approx? }. approx is true only when the plan is not guaranteed to be the optimum
      (the exact reduction was not used, or packs were dropped by the cap). The UI may ignore it for now. */
  const DP_MAX = 2e6;
  const WORK_MAX = 2e7;
  const PACK_CAP = 24;
  function cheapestPlan(bundles, target) {
    if (!Array.isArray(bundles) || !(target > 0)) return null;
    let idx = [];
    for (let i = 0; i < bundles.length; i++) if (validPack(bundles[i])) idx.push(i);
    if (!idx.length) return null;
    const cOf = function (i) { return Math.round(bundles[i].price * 100); };
    // drop dominated packs: another pack has at least the units for a strictly lower price (or the same units and price: keep the first).
    // Same price with more units is NOT dropped: the smaller pack can still win the leftover tie-break.
    idx = idx.filter(function (i, p) {
      for (let q = 0; q < idx.length; q++) {
        const j = idx[q];
        if (j === i) continue;
        const bu = bundles[j].units, au = bundles[i].units, bc = cOf(j), ac = cOf(i);
        if (bu >= au && (bc < ac || (bc === ac && bu === au && q < p))) return false;
      }
      return true;
    });
    let capped = false;
    if (idx.length > PACK_CAP + 1) {
      const smallest = idx.reduce(function (m, i) { return bundles[i].units < bundles[m].units ? i : m; }, idx[0]);
      const ranked = idx.slice().sort(function (x, y) {
        const l = cOf(x) * bundles[y].units, r = cOf(y) * bundles[x].units;
        return l - r || bundles[y].units - bundles[x].units;
      });
      const keep = ranked.slice(0, PACK_CAP);
      if (keep.indexOf(smallest) < 0) keep.push(smallest);
      idx = idx.filter(function (i) { return keep.indexOf(i) >= 0; });
      capped = true;
    }
    let g = 0;
    for (let i = 0; i < idx.length; i++) g = gcd(g, bundles[idx[i]].units);
    if (!(g > 0)) return null;
    const n = idx.length;
    const c = idx.map(cOf);
    const u = idx.map(function (i) { return bundles[i].units / g; });
    const total = Math.ceil(target / g);
    const limit = Math.min(DP_MAX, Math.floor(WORK_MAX / n));
    // b: lowest price per unit (cross-multiplied, exact), tie: more units
    let bi = 0, maxU = u[0];
    for (let i = 1; i < n; i++) {
      if (u[i] > maxU) maxU = u[i];
      const lhs = c[i] * u[bi], rhs = c[bi] * u[i];
      if (lhs < rhs || (lhs === rhs && u[i] > u[bi])) bi = i;
    }
    // exact DP over capped state for `need` units; returns { cnt, cost, units } or null
    function dp(need) {
      const cnt = new Array(n).fill(0);
      if (need <= 0) return { cnt: cnt, cost: 0, units: 0 };
      const cost = new Float64Array(need + 1).fill(Infinity);
      const packs = new Int32Array(need + 1);
      const from = new Int32Array(need + 1).fill(-1);
      cost[0] = 0;
      // best way to land on the capped state `need` (several x can reach it; units overshoot differs)
      let bCost = Infinity, bTot = Infinity, bPacks = Infinity, bFrom = -1, bPrev = -1;
      for (let x = 0; x < need; x++) {
        if (cost[x] === Infinity) continue;
        for (let i = 0; i < n; i++) {
          const nc = cost[x] + c[i], np = packs[x] + 1, nx = x + u[i];
          if (nx >= need) {
            if (nc < bCost || (nc === bCost && (nx < bTot || (nx === bTot && np < bPacks)))) { bCost = nc; bTot = nx; bPacks = np; bFrom = i; bPrev = x; }
          } else if (nc < cost[nx] || (nc === cost[nx] && np < packs[nx])) { cost[nx] = nc; packs[nx] = np; from[nx] = i; }
        }
      }
      if (bFrom < 0) return null;
      cnt[bFrom]++;
      let units = u[bFrom];
      for (let x = bPrev; x > 0; x -= u[from[x]]) { cnt[from[x]]++; units += u[from[x]]; }
      return { cnt: cnt, cost: bCost, units: units };
    }
    let cnt, approx = capped;
    const B = u[bi] * maxU + maxU;
    if (total <= limit) {
      const r = dp(total);
      if (!r) return null;
      cnt = r.cnt;
    } else if (B + u[bi] <= limit) {
      const k = Math.floor((total - B) / u[bi]);
      const r = dp(total - k * u[bi]);
      if (!r) return null;
      cnt = r.cnt;
      cnt[bi] += k;
    } else {
      approx = true;
      const k = Math.floor(total / u[bi]), rem = total - k * u[bi];
      const cands = [];
      const plain = new Array(n).fill(0); plain[bi] = k + 1;
      cands.push({ cnt: plain, cost: (k + 1) * c[bi], units: (k + 1) * u[bi] });
      if (rem === 0) {
        const exact = new Array(n).fill(0); exact[bi] = k;
        cands.push({ cnt: exact, cost: k * c[bi], units: k * u[bi] });
      } else {
        if (rem <= limit) {
          const r = dp(rem);
          if (r) { r.cnt[bi] += k; cands.push({ cnt: r.cnt, cost: r.cost + k * c[bi], units: r.units + k * u[bi] }); }
        }
        let sj = -1;
        for (let i = 0; i < n; i++) if (u[i] >= rem && (sj < 0 || c[i] < c[sj] || (c[i] === c[sj] && u[i] < u[sj]))) sj = i;
        if (sj >= 0) {
          const one = new Array(n).fill(0); one[bi] += k; one[sj]++;
          cands.push({ cnt: one, cost: k * c[bi] + c[sj], units: k * u[bi] + u[sj] });
        }
      }
      let best = cands[0];
      for (let i = 1; i < cands.length; i++) if (cands[i].cost < best.cost || (cands[i].cost === best.cost && cands[i].units < best.units)) best = cands[i];
      cnt = best.cnt;
    }
    const counts = bundles.map(function () { return 0; });
    let units = 0, cents = 0;
    for (let j = 0; j < n; j++) { counts[idx[j]] = cnt[j]; units += cnt[j] * bundles[idx[j]].units; cents += cnt[j] * c[j]; }
    const out = { counts: counts, cents: cents, units: units };
    if (approx) out.approx = true;
    return out;
  }

  const RE_BUY_UNITS_TAIL = /\b(?:buy|purchase|kopen|koop|acheter|ach[eè]te[sz]?|kaufen|kaufe|kauf)[:\s]{0,3}$/i;
  const RE_RECEIVE_TAIL = /(?:\byou(?:'ll| will| now)? (?:get|receive)|\byou(?:'ve)? got|\bje (?:krijgt|ontvangt)|\bkrijg je|\bontvang je|\bvous (?:recevez|obtenez)|\btu (?:re[cç]ois|obtiens)|\bdu (?:bekommst|erh[aä]ltst)|\bsie erhalten)[:\s]{0,3}$/i;

  // Does the element right after `el` (same row when boxes are known) carry a price?
  function priceBeside(ctx, el) {
    const i = ctx.els.indexOf(el);
    if (i < 0 || i + 1 >= ctx.els.length) return false;
    const nx = ctx.els[i + 1];
    if (!nx || nx.text.length > 40) return false;
    // The neighbour is just a price ("€19.99", "BUY €19.99"), not another offer with its own units.
    RE_UNITS.lastIndex = 0;
    if (RE_UNITS.test(nx.text)) return false;
    RE_PRICE.lastIndex = 0;
    const hasPrice = (nx.price && nx.price.amount > 0) || RE_PRICE.test(nx.text);
    RE_PRICE.lastIndex = 0; RE_UNITS.lastIndex = 0;
    if (!hasPrice) return false;
    const a = el.box, b = nx.box;
    if (a && b && typeof a.y === 'number' && typeof b.y === 'number') {
      const ov = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ov < 0.4 * Math.min(a.h, b.h)) return false;
    }
    return true;
  }

  function statedLinearRate(ctx, unit, bundles) {
    const stem = unit.replace(/s$/i, '').replace(/[-]/g, '\\-');
    if (!stem) return false;
    // "1 token = €0.50", "1 Credit = 1 Seite OCR = € 0,02", "€0.50 per token", "token costs €0.50"
    const reEq = R('(?:^|[^\\d.,])1\\s?' + stem + 's?(?![a-zà-ÿ])(?:\\s*=\\s*[^=\\n.!?;]{1,30}?)*\\s*=\\s*(' + PRICE + ')', 'i');
    const rePer = R('(' + PRICE + ')\\s*(?:per|pro|par|je|\\/|a|each|elk|chaque|jedes?)\\s+' + stem + '(?![a-zà-ÿ])', 'i');
    const m = reEq.exec(ctx.main) || rePer.exec(ctx.main);
    if (!m) return false;
    const rate = parsePrice(m[1]);
    if (!rate || !(rate.amount > 0)) return false;
    if (!bundles.every(function (b) { return (b.currency || 'EUR') === rate.currency; })) return false;
    const per = bundles.map(function (b) { return b.price / b.units; });
    const first = per[0];
    return per.every(function (x) { return Math.abs(x - first) <= first * 0.01 + 1e-9; }) && Math.abs(first - rate.amount) <= rate.amount * 0.02 + 1e-9;
  }
  // what may stand between two prices of one offer, and what makes the second one a unit price instead
  const RE_ONE_OFFER = /^[\s>→»]{0,4}$/;
  const RE_PER_AFTER = /^\s?(?:\/|per\b|pro\b|par\b|je\b|each\b|p\/)/i;
  function detectVirtualCurrency(ctx) {
    const found = [];   // { units, unit, price, currency, h, bonus? }
    const taken = [];   // spans of accepted pack matches: { corpus, a, b }; a later match overlapping one of them is the same text read twice
    const overlaps = function (h) {
      if (!h || h.index == null || h.index < 0) return false;
      for (let i = 0; i < taken.length; i++) if (taken[i].corpus === h.corpus && h.index < taken[i].b && h.end > taken[i].a) return true;
      return false;
    };
    const bonusIn = function (quote) { const m = /\+\s?(\d{1,3}(?:[.,\s\u00a0\u202f]\d{3})+|\d+)/.exec(quote); return m ? parseUnits(m[1]) : 0; };
    const push = function (h, unitsRaw, unitWord, priceStr, how) {
      const p = parsePrice(priceStr);
      let units = parseUnits(unitsRaw);
      if (!p || !(p.amount > 0) || !(units > 0)) return;
      if (RE_BILLING_WORD.test(unitWord)) return;
      if (overlaps(h)) return;
      // "500 gems €6.99 €4.99", crossed out or not: the pack costs the price that is not struck, and of two the later, lower one.
      let cost = p, end = h.end, gone = false;
      if (h.index >= 0 && h.corpus) {
        const t = h.corpus.text, at = how === undefined ? h.index : h.index + h.quote.lastIndexOf(priceStr);
        gone = crossedOut(ctx, h.corpus, at, at + priceStr.length);
        for (let k = 0, from = at + priceStr.length; k < 3; k++) {
          const rest = t.slice(from, Math.min(h.hi, from + 24)), next = parsePrice(rest);
          if (!next || next.currency !== p.currency || !RE_ONE_OFFER.test(rest.slice(0, next.index)) || RE_PER_AFTER.test(rest.slice(next.index + next.quote.length))) break;
          const a = from + next.index, b = a + next.quote.length;
          if (!crossedOut(ctx, h.corpus, a, b) && next.amount > 0 && (gone || next.amount < cost.amount)) { cost = next; gone = false; }
          from = b; if (b > end) end = b;
        }
        if (gone && how === undefined) {   // price first ("€4.99 €6.99 500 gems"): the one in front of the struck one
          const before = findPrices(t.slice(Math.max(h.lo, at - 24), at)).pop();
          if (before && before.currency === p.currency && !crossedOut(ctx, h.corpus, Math.max(h.lo, at - 24) + before.index, Math.max(h.lo, at - 24) + before.index + before.quote.length)) { cost = before; gone = false; }
        }
        if (end > h.end) h = { quote: t.slice(h.index, end), m: h.m, index: h.index, end: end, el: h.el, layer: h.layer, corpus: h.corpus, lo: h.lo, hi: h.hi };
      }
      if (gone) { taken.push({ corpus: h.corpus, a: h.index, b: h.end }); return; }
      const entry = { units: units, unit: unitWord.toLowerCase(), price: cost.amount, currency: cost.currency, h: h };
      // "960 + 60 Bonus! Coins": the plus sign sits between the number and the unit, so the pack holds both numbers.
      if (how === 'first') { const b = bonusIn(h.quote); if (b > 0) { entry.bonus = b; entry.bonusCounted = true; entry.units = units + b; } }
      // "500 coins + 100 bonus coins": counted only when the page itself states the total ("= 600 coins", "you get 600 coins").
      else if (how === 'trailing') { const b = bonusIn(h.quote); if (b > 0) { entry.bonus = b; entry.bonusPending = units + b; } }
      taken.push({ corpus: h.corpus, a: h.index, b: h.end });
      found.push(entry);
    };
    pageHits(ctx, RE_BUNDLE_BONUS_FIRST).forEach(function (h) { push(h, h.m[1], h.m[2], h.m[3], 'first'); });
    pageHits(ctx, RE_BUNDLE).forEach(function (h) { push(h, h.m[1], h.m[2], h.m[3], 'trailing'); });
    // The price before the units ("€4.99 for 500 coins") is read in the same pass as the units-first form; a span already read is not read twice.
    pageHits(ctx, RE_BUNDLE_REV).forEach(function (h) { push(h, h.m[2], h.m[3], h.m[1]); });
    found.forEach(function (b) {
      if (!b.bonusPending) return;
      const total = b.bonusPending;
      delete b.bonusPending;
      const forms = [String(total), String(total).replace(/\B(?=(\d{3})+(?!\d))/g, '.'), String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ','), String(total).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')];
      const esc = b.unit.replace(/[-\\^$*+?.()|[\]{}]/g, '\\$&');
      const re = new RegExp('(?:=|\\btotal|\\binsgesamt|\\bau total|\\bin totaal|\\byou(?:\'ll| will)? (?:get|receive)|\\bje krijgt|\\bvous recevez|\\bdu erh[aä]ltst)[^.!?\\n]{0,16}?(?<![\\d.,])(?:' + forms.join('|').replace(/\./g, '\\.') + ')\\s?' + esc + '(?![a-zà-ÿ])', 'i');
      if (re.test(ctx.main)) { b.units = total; b.bonusCounted = true; }
    });
    // Sensors may split the price off: "1,100 shards" as the label and the price in el.price.
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (!el.price || !(el.price.amount > 0) || el.text.length > 80) continue;
      RE_UNITS.lastIndex = 0;
      const m = RE_UNITS.exec(el.text);
      if (m && !((el.text.match(RE_PRICE) || []).length > 1) && !RE_BILLING_WORD.test(m[2]) && !(m.index > 0 && /[\d.,]/.test(el.text[m.index - 1])) && !/\+\s?$/.test(el.text.slice(0, m.index))) found.push({ units: parseUnits(m[1]), unit: m[2].toLowerCase(), price: el.price.amount, currency: el.price.currency || 'EUR', h: { quote: m[0], el: el, index: -1, end: -1 } });
    }
    if (found.length < 2) return null;

    // The currency is the unit word most bundles share; it must be a known currency word or the page must talk
    // about a balance or top-up. "6 croissants € 7,50 / 12 croissants € 14" is a price list, not a currency.
    const tally = {};
    found.forEach(function (b) { tally[b.unit] = (tally[b.unit] || 0) + 1; });
    let unit = null;
    for (const k in tally) if (tally[k] >= 2 && (!unit || tally[k] > tally[unit])) unit = k;
    if (!unit) return null;
    if (RE_NOT_CURRENCY.test(unit)) return null;
    if (!RE_CURRENCY_WORD.test(unit) && !RE_WALLET_CTX.test(ctx.main)) return null;

    // The cheapest pack per size is kept within each currency (a cheaper dollar pack never replaces a same-size euro pack);
    // the plan's currency is then chosen once, from the packs that are left. Packs in other currencies stay listed but are not planned with.
    const ofUnit = found.filter(function (b) { return b.unit === unit; });
    const byUnits = {};
    ofUnit.forEach(function (b) {
      const key = (b.currency || 'EUR') + '|' + b.units;
      if (!byUnits[key] || b.price < byUnits[key].price) byUnits[key] = b;
    });
    const bundles = Object.keys(byUnits).map(function (k) { return byUnits[k]; }).sort(function (a, b) { return a.units - b.units; });
    if (bundles.length < 2) return null;
    const packCurrency = mainCurrency(bundles);

    // "1 token = €0.50" said on the page, and every pack follows it (the same euro per unit): the money is plainly the unit's price, not a made-up currency.
    if (statedLinearRate(ctx, unit, bundles)) return null;
    const evidence = bundles.slice(0, 3).map(function (b) { return b.h.term ? null : { quote: b.h.quote, source: 'page', ref: b.h.el ? b.h.el.id : undefined }; });
    add(ctx, 'virtual_currency', 1, evidence);

    // What does the visitor want to buy? A number of units with no euro price attached.
    const esc = unit.replace(/[-]/g, '\\-');
    const reItem = R(UNITS_N + '\\s?' + esc + '(?![a-zà-ÿ])');
    const bundleSpans = found.map(function (b) { return b.h; });
    // The balance must be one number: two different "you have N" lines (another account, a later screen) are not guessed between.
    const seenBalance = [];
    pageHits(ctx, RE_BALANCE).concat(pageHits(ctx, RE_BALANCE2)).forEach(function (h) { if (h.m[2].toLowerCase() === unit) { const v = parseUnits(h.m[1]); if (seenBalance.indexOf(v) < 0) seenBalance.push(v); } });
    const balanceAmbiguous = seenBalance.length > 1;
    const balance = seenBalance.length === 1 ? seenBalance[0] : 0;
    const cands = [];
    pageHits(ctx, reItem).forEach(function (h) {
      const units = parseUnits(h.m[1]);
      if (!(units > 0)) return;
      for (let i = 0; i < bundleSpans.length; i++) {
        const b = bundleSpans[i];
        if (b.corpus === h.corpus && h.index >= b.index && h.index < b.end) return;       // part of a bundle offer
        if (b.el && h.el && b.el === h.el && b.index === -1) return;
      }
      const before = h.corpus.text.slice(Math.max(h.lo, h.index - 28), h.index);
      const after = h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 14));
      if (/[+]\s?$/.test(before) || /bonus|extra|gratis|free|offert/i.test(before.slice(-12)) || /^\s?(?:bonus|extra|gratis|free)/i.test(after)) return;
      if (/(?:you have|balance|saldo|je hebt|solde|vous avez|tu as|du hast|guthaben|kontostand)[:\s]{1,3}$/i.test(before) || RE_WALLET_TAIL_1.test(h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 26)))) return;
      if (R('^\\s?(?:(?:for|voor|pour|für|à|=|:|-|–|—|·|\\|)\\s?)?' + PRICE, 'i').test(after + h.corpus.text.slice(h.end + 14, Math.min(h.hi, h.end + 30)))) return;
      if (h.el && h.el.price && h.el.price.amount > 0) return;
      // "You get 2,400 shards": what a bundle gives, not what an item costs.
      if (RE_RECEIVE_TAIL.test(before)) return;
      // A bundle tile: its size matches a bundle and the bundle's price sits in the next element of the same row.
      const sized0 = bundles.some(function (b) { return b.units === units; });
      if (sized0 && h.el && priceBeside(ctx, h.el)) return;
      // "Buy 650 gems" names game money being bought (a pack), not the price of an item: kept only if nothing else is.
      const buyTail = RE_BUY_UNITS_TAIL.test(before);
      let score = 0;
      if (h.el && (h.el.group === 'cta' || h.el.group === 'pay')) score += 3;
      if (h.el && h.el.role === 'button') score += 2;
      if (h.el && isCommitText(h.el.text)) score += 2;
      if (RE_COST_CUE.test(before)) score += 1;
      if (h.el && h.el.role === 'price') score += 1;
      // The size of a pack is a weak hint (an item can cost exactly 500): it counts against a candidate only when nothing
      // else (a cost cue, a button, a pay group) speaks for it, and an explicit "Buy 650 gems" always reads as a pack.
      const weak = buyTail || (sized0 && score < 1);
      cands.push({ units: units, h: h, score: score, before: before, sized: sized0 || buyTail, weak: weak });
    });
    if (cands.some(function (c) { return !c.weak; })) {
      for (let i = cands.length - 1; i >= 0; i--) if (cands[i].weak) cands.splice(i, 1);
    }
    if (!cands.length) return { unit: unit, bundles: bundles, item: null, balance: balance, balanceAmbiguous: balanceAmbiguous, currency: packCurrency };
    cands.sort(function (a, b) { return b.score - a.score || a.h.index - b.h.index; });
    const item = cands[0];
    let name = '';
    if (item.h.el && item.h.el.text.length <= 80) name = item.h.el.text.replace(item.h.quote, '').replace(/^[\s:·|–—-]+|[\s:·|–—(-]+$/g, '').trim();
    if (!name) {
      const nm = /([A-ZÀ-Ý][^.!?:·|\u0001]{2,40}?)[\s:·|–—-]*$/.exec(item.before);
      name = nm ? nm[1].trim() : '';
    }

    const need = Math.max(0, item.units - balance);
    const currency = packCurrency;
    const pb = inCurrency(bundles, currency);   // one currency only: packs priced in another are left out of the plan
    // a "+100 bonus" next to a pack, which the page does not say adds to the number: shown, not counted (the pack is sold by its headline number)
    const bundleList = bundles.map(function (b) { const o = { units: b.units, price: b.price, currency: b.currency || 'EUR', elementId: b.h.el ? b.h.el.id : undefined }; if (b.bonus && !b.bonusCounted) o.bonusNotCounted = b.bonus; return o; });
    const itemInfo = { name: name, units: item.units, elementId: item.h.el ? item.h.el.id : undefined };
    // The balance already covers the item: nothing to buy. Said outright, not dropped.
    if (need === 0) {
      const covered = {
        unit: unit, item: itemInfo, bundles: bundleList, plan: [], spend: { amount: 0, currency: currency }, covered: true,
        leftoverUnits: balance - item.units, leftoverValue: null, eurPerUnit: null, itemValue: null, balance: balance
      };
      return { unit: unit, bundles: bundles, item: item, trueCost: covered, balance: balance, balanceAmbiguous: balanceAmbiguous, currency: currency };
    }
    const plan = pb.length ? cheapestPlan(pb, need) : null;
    if (!plan) return { unit: unit, bundles: bundles, item: null, balance: balance, balanceAmbiguous: balanceAmbiguous, currency: packCurrency };
    const spend = plan.cents / 100;
    const leftover = plan.units - need;
    const eurPerUnit = spend / plan.units;
    const trueCost = {
      unit: unit,
      item: itemInfo,
      bundles: bundleList,
      plan: pb.map(function (b, i) { return { units: b.units, price: b.price, currency: currency, count: plan.counts[i], elementId: b.h.el ? b.h.el.id : undefined }; }).filter(function (p) { return p.count > 0; }),
      spend: { amount: round2(spend), currency: currency },
      leftoverUnits: leftover,
      leftoverValue: { amount: round2(leftover * eurPerUnit), currency: currency },
      eurPerUnit: Math.round(eurPerUnit * 1e5) / 1e5,
      // what the units the item takes from this purchase are worth at this rate (units already in the wallet are not bought, so they are not priced)
      itemValue: { amount: round2(need * eurPerUnit), currency: currency },
      acquiredUnits: plan.units,
      balance: balance
    };
    // The plan is not guaranteed cheapest (huge need or very many packs): every reader of the report must say "about", not "cheapest".
    if (plan.approx) trueCost.approx = true;
    // The pack the page has picked for the visitor (a ticked bundle), against the cheapest plan.
    for (let i = 0; i < bundles.length; i++) {
      const el = bundles[i].h.el;
      if (!el || el.checked !== true || (bundles[i].currency || 'EUR') !== currency) continue;
      const covers = bundles[i].units + balance >= item.units;
      // "Cheapest" means the same money, not the same packs: a tied alternative is as cheap; one that leaves more unused is said apart.
      const cheapest = covers && bundles[i].price <= round2(spend) + 0.004;
      trueCost.picked = {
        units: bundles[i].units, price: bundles[i].price, currency: currency, elementId: el.id, cheapest: cheapest, covers: covers,
        leftoverUnits: covers ? bundles[i].units + balance - item.units : null,
        overpay: covers ? { amount: Math.max(0, round2(bundles[i].price - spend)), currency: currency } : null
      };
      if (covers && cheapest && trueCost.picked.leftoverUnits > leftover) trueCost.picked.moreLeftover = true;
      break;
    }
    if (leftover > 0) {
      add(ctx, 'odd_bundles', 3, [{ quote: item.h.quote, source: 'page', ref: item.h.el ? item.h.el.id : undefined }].concat(evidence));
    }
    return { unit: unit, bundles: bundles, item: item, trueCost: trueCost, balance: balance, balanceAmbiguous: balanceAmbiguous, currency: currency };
  }

  // ---- Facts in the fine print (shared by P5, the truth gaps and the commitment X-ray) ----------------------------
  // A note that opens with a mark: "* ...", "† ...", "¹ ...". A number, "(1)" or "1)", is a note only when the same mark hangs
  // on a word elsewhere on the page; otherwise it is just an item in a list.
  const RE_FOOT_BEFORE = /(?:^|[\s.!?:;)])(\*{1,3}|[†‡¹²³⁴-⁹]|\(\d{1,2}\)|\d{1,2}\))\s?(?:[^\s*†‡¹²³⁴-⁹][^*†‡¹²³⁴-⁹]{0,140})?$/;
  function noteMark(ctx, text, lo, at) {
    const m = RE_FOOT_BEFORE.exec(text.slice(Math.max(lo, at - 160), at));
    if (!m) return '';
    if (!/\d/.test(m[1])) return m[1];
    const own = Math.max(lo, at - 160) + m.index + m[0].indexOf(m[1]);
    for (let i = text.indexOf(m[1]); i >= 0; i = text.indexOf(m[1], i + 1)) {
      if (i !== own && /[\p{L}\d%€$£.!]$/u.test(text.slice(Math.max(0, i - 1), i))) return m[1];
    }
    if (ctx.els.some(function (e) { return e.text.length > m[1].length + 2 && e.text.slice(-m[1].length) === m[1]; })) return m[1];
    return '';
  }
  function collectFacts(ctx) {
    const lang = ctx.lang;
    const facts = { min_term: [], cancel_fee: [], auto_renew: [], notice_period: [], free_trial_converts: [], cancel_channel: [], hidden_fee: [], price_change: [] };
    const disclosed = {};   // fact kinds the page itself states in plain view

    const take = function (kind, re, filter) {
      const each = function (h, inTerms) {
        const text = h.corpus.text;
        if (negated(text, h.index, h.end, lang)) return;
        const sent = sentenceAt(text, h.index, h.end, h.lo, h.hi, 220);
        const fact = { kind: kind, quote: sent.quote, match: h.quote, starred: !!sent.starred, inTerms: inTerms, source: inTerms ? h.term.source : 'page', el: h.el, layer: inTerms ? 0 : h.layer, value: null };
        // An asterisk note on the page itself ("Cancel whenever you want.* ... *Based on a six-month minimum term"):
        // the fact sits after a footnote marker, so it is fine print even though it is on the page.
        const mark = inTerms ? '' : noteMark(ctx, text, h.lo, h.index);
        if (mark) {
          fact.starred = true; fact.pageFoot = true;
          const pre = text.slice(sent.start, h.index), at = pre.lastIndexOf(mark);
          if (at >= 0) { let q0 = sent.start + at + mark.length; while (q0 < h.index && /\s/.test(text[q0])) q0++; fact.quote = text.slice(q0, sent.end); }
        }
        if (filter && filter(fact, h) === false) return;
        if (inTerms || h.layer >= 2 || fact.pageFoot) facts[kind].push(fact);
        else { disclosed[kind] = disclosed[kind] || fact; }
      };
      termHits(ctx, re).forEach(function (h) { each(h, true); });
      pageHits(ctx, re).forEach(function (h) { each(h, false); });
    };

    take('min_term', RE_MIN_TERM, function (f) {
      const d = durationIn(f.match);
      const adj = /(\d{1,2}|een|twee|drie)-?(jarig|maands)/i.exec(f.match);   // "2-jarig contract", "24-maands abonnement"
      const k = adj ? (/^\d/.test(adj[1]) ? Number(adj[1]) : WORD_NUM[adj[1].toLowerCase()]) * (/jarig/i.test(adj[2]) ? 12 : 1) : 0;
      f.value = k || (d ? d.months : /annu|jaar|jahres|jährl/i.test(f.match) ? 12 : null);
      return f.value === null || f.value >= 1;
    });
    take('cancel_fee', RE_CANCEL_FEE);
    take('auto_renew', RE_AUTO_RENEW, function (f) { f.long = RE_LONG_PERIOD.test(f.quote); });
    take('notice_period', RE_NOTICE, function (f) {
      const d = durationIn(f.match);
      if (!d) return false;
      f.value = d.hours;
      if (RE_PROVIDER_NOTICE.test(f.quote) || RE_PROVIDER_CHANGE.test(f.quote)) return false;
      if (!RE_NOTICE_NOUN.test(f.match) && !RE_CANCEL_WORD.test(f.quote)) return false;
      return d.hours >= 48;
    });
    take('free_trial_converts', RE_TRIAL_CONVERTS, function (f) { return !RE_NOTHING_TAKEN.test(f.quote) && !(RE_TRIAL_STOPS.test(f.quote) && !RE_PAYS.test(f.quote)); });
    take('cancel_channel', RE_CHANNEL, function (f, h) {
      if (RE_ONLINE_OK.test(f.quote) && !RE_ONLINE_DENIED.test(f.quote)) return false;
      // a lease, a tenancy or an employment contract ends by written or registered notice: the law says so, it is not a hurdle
      { const t = h.corpus.text; if (RE_LEGAL_NOTICE.test(f.quote + ' ' + t.slice(Math.max(h.lo, h.index - 200), h.index))) return false; }
      // "you can also cancel by phone or letter if you prefer", or the page offers a cancel button or an online way: the offline channel is one more choice, not the only one
      if (!RE_CHANNEL_ONLY.test(f.quote) && (RE_CHANNEL_ALSO.test(f.quote) || pageCancelsOnline(ctx))) return false;
      // "...end it at any time by deleting the account, unless agreed otherwise in writing" names an exception, not the way to cancel
      if (RE_WRITTEN_EXCEPTION.test(f.quote)) return false;
      if (!RE_CANCEL_WORD.test(f.quote)) return false;
      f.value = /phone|telephone|call|telefon|téléphone|appelant/i.test(f.quote) ? 'phone' : /person|winkel|agence|magasin|boutique/i.test(f.quote) ? 'in person' : 'post';
    });
    take('hidden_fee', RE_FEE_FACT, function (f) {
      const p = parsePrice(f.match);
      if (!p || !(p.amount > 0)) return false;
      f.value = p.amount;
      // The page already shows this fee (same word or same amount): nothing hidden.
      const word = RE_FEE2_1.exec(f.match);
      if (word && ctx.main.toLowerCase().indexOf(word[0].toLowerCase()) >= 0) return false;
      RE_PRICE.lastIndex = 0;
      let pm;
      while ((pm = RE_PRICE.exec(ctx.main))) { const q = parsePrice(pm[0]); if (q && q.amount === p.amount) return false; }
    });
    take('price_change', RE_PRICE_CHANGE);
    if (!disclosed.free_trial_converts && RE_THEN_PRICE.test(ctx.main)) disclosed.free_trial_converts = { kind: 'free_trial_converts', quote: '' };
    ctx.facts = facts;
    ctx.disclosed = disclosed;
  }

  // A how-to-cancel text that takes five or more steps ("Click Manage. Click Deactivate. Click Continue to cancel...").
  const RE_STEP_START = R('^(?:\\d+[.)] ?)?(?:go to|open|click|tap|press|select|choose|enter|confirm|sign in|log in|log into|scroll|give|provide|submit|klik|tik|druk|selecteer|kies|ga naar|open|bevestig|meld (?:u |je )?aan|log in|geef|vul|scrol|cliquez|appuyez|sélectionnez|choisissez|allez|ouvrez|confirmez|connectez|indiquez|saisissez|klicke|tippe|wähle|gehe|öffne|bestätige|melde dich|gib)\\b', 'i');
  const RE_CANCEL_STEP = R('cancel|deactivat|terminat|unsubscri|annul|opzeg|beëindig|stopzet|résili|désactiv|kündig|beend', 'i');
  function detectCancelSteps(ctx) {
    const text = ctx.main, re = /[^.!?\n]+[.!?]?/g, sents = [];
    let m;
    while ((m = re.exec(text))) { const t = m[0].trim(); if (t) sents.push({ start: m.index + m[0].indexOf(t), t: t, step: RE_STEP_START.test(t), cancel: RE_CANCEL_STEP.test(t) }); }
    for (let i = 0; i < sents.length; i++) {
      if (!sents[i].step) continue;
      let j = i, steps = 0, cancels = 0, last = i;
      while (j < sents.length && (sents[j].step || (j + 1 < sents.length && sents[j + 1].step && j > i))) {
        if (sents[j].step) { steps++; if (sents[j].cancel) cancels++; last = j; }
        j++;
      }
      if (steps >= 5 && cancels >= 2) {
        const first = sents[i].start, end = sents[last].start + sents[last].t.length;
        add(ctx, 'cancel_friction', 2, { quote: text.slice(first, Math.min(end, first + 300)), source: 'page' });
        return;
      }
      i = Math.max(i, j - 1);
    }
  }

  function detectCancelFriction(ctx) {
    const f = ctx.facts, d = ctx.disclosed;
    const evOf = function (fact) { return { quote: fact.quote, source: fact.inTerms ? 'terms' : 'page', ref: fact.el ? fact.el.id : undefined }; };
    f.cancel_channel.forEach(function (x) { add(ctx, 'cancel_friction', 3, evOf(x)); });
    if (d.cancel_channel) add(ctx, 'cancel_friction', 3, evOf(d.cancel_channel));
    f.cancel_fee.forEach(function (x) { add(ctx, 'cancel_friction', 3, evOf(x)); });
    if (!d.min_term) f.min_term.forEach(function (x) { if (x.value === null || x.value >= 3) add(ctx, 'cancel_friction', 2, evOf(x)); });
    f.notice_period.forEach(function (x) { if (x.value >= 720) add(ctx, 'cancel_friction', 2, evOf(x)); });
    if (!d.auto_renew && ctx.byCode.cancel_friction) f.auto_renew.forEach(function (x) { if (x.long) add(ctx, 'cancel_friction', 2, evOf(x)); });
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (el.group === 'cancel' && el.layer >= 4 && (el.role === 'button' || el.role === 'link')) add(ctx, 'cancel_friction', 2, evEl(el));
    }
    // A fee that only the fine print knows about
    if (!d.hidden_fee) f.hidden_fee.forEach(function (x) { add(ctx, 'hidden_fee', 2, evOf(x)); });
  }

  const RE_CAN_STILL = R('^,? (?:you (?:can|still|get|keep)|(?:kan|kun|krijg|blijf|houd) (?:je|u)|(?:vous|tu) (?:pouvez|peux|gardez|gardes|avez|as)|(?:kannst|bekommst|hast|behältst) du|(?:können|bekommen|haben|behalten) sie)(?![a-zà-ÿ])', 'i');
  const RE_WAY_PAST = R('(?<![a-zà-ÿ])(?:continue|carry on|proceed|go on|skip|stay|weiter|fortfahren|überspringen|bleiben|doorgaan|verdergaan|verder|ga door|overslaan|blijven|continuer|poursuivre|passer|rester)(?![a-zà-ÿ])', 'i');
  // ---- Truth gaps ---------------------------------------------------------------------------------------------
  function detectTruthGaps(ctx) {
    const facts = ctx.facts, disclosed = ctx.disclosed;
    let anyFact = false;
    for (const k in facts) if (facts[k].length) { anyFact = true; break; }
    if (!anyFact) return;

    RE_PRICE_PERIOD.lastIndex = 0;
    const recurringShown = RE_PRICE_PERIOD.test(ctx.main);
    const claims = [];
    for (let ci = 0; ci < CLAIMS.length; ci++) {
      const def = CLAIMS[ci];
      pageHits(ctx, def.re).forEach(function (h) {
        if (h.layer >= 2) return;
        const text = h.corpus.text;
        if (negated(text, h.index, h.end, ctx.lang) && def.type !== 'no_fees' && def.type !== 'no_commitment' && def.type !== 'one_time') return;
        // The qualifier may open a long sentence: "Na afloop van de kortingstermijn is het abonnement maandelijks opzegbaar".
        const before = text.slice(Math.max(h.lo, h.index - 110), h.index);
        const sentStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '));
        const ctxStr = (sentStart >= 0 ? before.slice(sentStart + 2) : before.slice(-60)) + text.slice(h.index, Math.min(h.hi, h.end + 70));
        if (def.type !== 'free' && RE_QUALIFIED.test(ctxStr)) return;
        // Take the asterisk with the quote: "Résiliable à tout moment*"
        let end = h.end;
        const tail = /^\.?\s?(?:\*{1,3}|[†‡¹²³⁴-⁹]|\(\d{1,2}\)|\d{1,2}\))/.exec(text.slice(end, Math.min(h.hi, end + 5)));
        if (tail) end += tail[0].length;
        const starred = !!tail;
        if (def.type === 'free' && !starred && !RE_TRIALISH.test(around(h, 40, 40))) return;
        // "One-time €19 joining fee" next to an openly shown monthly price promises nothing false.
        if (def.type === 'one_time' && !starred && recurringShown) return;
        // "Continue without a subscription" on a button is a way past the offer, not a promise about it.
        // The same for "Without a subscription you can still ...": it tells what is left when you do not take the offer.
        const cel = h.el || elementOfHit(ctx, h);
        // (read from a picture, that button may come back as plain text: then the line must hold nothing but those words)
        if (cel && !starred && RE_WAY_PAST.test(cel.text) && (cel.role === 'button' || cel.role === 'link' || (cel.text.length <= 40 && !/[\d.,:;!?]/.test(cel.text)))) return;
        if ((def.type === 'one_time' || def.type === 'no_commitment') && !starred && RE_CAN_STILL.test(text.slice(h.end, Math.min(h.hi, h.end + 24)))) return;
        // "free" alone says little: quote the whole short label it stands on ("7 Tage gratis testen*")
        let from = h.index, mark = starred;
        if (def.type === 'free' && cel && cel.text.length <= 48) {
          const at = text.lastIndexOf(cel.text, h.index);
          if (at >= h.lo && at + cel.text.length >= end) { from = at; end = at + cel.text.length; mark = mark || /(?:\*{1,3}|[†‡¹²³⁴-⁹]|\(\d{1,2}\))$/.test(cel.text); }
        }
        claims.push({ type: def.type, quote: text.slice(from, end), starred: mark, el: h.el, index: h.index });
      });
    }
    if (!claims.length) return;

    const seen = {};
    const pushGap = function (claim, fact) {
      if (seen[fact.kind] || seen['q:' + fact.quote]) return;   // one gap per kind, and per fine-print sentence
      seen[fact.kind] = true; seen['q:' + fact.quote] = true;
      ctx.gaps.push({
        kind: fact.kind,
        claim: { quote: claim.quote, source: 'page', ref: claim.el ? claim.el.id : undefined },
        fact: { quote: fact.quote, source: fact.inTerms ? fact.source : 'footnote' },
        explain: GAP_TEXT[fact.kind]
      });
    };
    const isFootnote = function (f) { return f.pageFoot || (f.inTerms && (f.source === 'footnote' || f.starred || /^\s?\*/.test(f.quote))); };

    // 1. Starred claims own their footnote.
    claims.forEach(function (c) {
      if (!c.starred) return;
      const first = c.type === 'free' ? ['free_trial_converts'] : [];   // one sentence can hold two facts: "free" is about the trial that turns into a paid year, not about the year
      first.concat(Object.keys(facts).filter(function (k) { return first.indexOf(k) < 0; })).forEach(function (kind) { facts[kind].forEach(function (f) { if (isFootnote(f) && contradicts(c, f, !f.pageFoot)) pushGap(c, f); }); });   // a note found on the page must really contradict the claim
    });
    // 2. Any claim against any contradicting fact the page does not itself state openly.
    claims.forEach(function (c) {
      const kinds = CONTRADICTS[c.type] || [];
      kinds.forEach(function (kind) {
        if (disclosed[kind]) return;
        facts[kind].forEach(function (f) { if (contradicts(c, f, false)) pushGap(c, f); });
      });
    });
  }
  function contradicts(claim, fact, starred) {
    if (!starred && (CONTRADICTS[claim.type] || []).indexOf(fact.kind) < 0) return false;
    if (fact.kind === 'auto_renew' && claim.type !== 'one_time' && !fact.long) return false;
    if (fact.kind === 'notice_period' && claim.type === 'no_fees' && !/cancel|opzeg|résili|annul|stop/i.test(claim.quote)) return false;
    if (fact.kind === 'price_change' && claim.type !== 'fixed_price') return false;
    if (starred && fact.kind === 'hidden_fee' && claim.type === 'cancel_anytime') return false;
    return true;
  }

  // ---- Billed upfront: a headline price per month while the small print bills a longer period in one go -------------
  // "€3.99 /month" on the plan, "Billed at €47.88 for the first 12 months" below it. The headline is real, but what leaves the account is a year.
  // Wording shapes only (EN/NL/FR/DE); nothing is keyed to a site. Quiet when: the billed-upfront line stands in the same sentence as the headline
  // (said openly), the headline is only a derived figure ("works out at €3.99/month") or the yearly total is shown as a price too, or the page
  // offers monthly billing and the line gives no total that fits the headline (the headline is then the monthly option).
  const BU_DUR = '(?:(?:first|next|eerste|ersten?|erste)\\s)?(?:\\d{1,2}|one|two|three|six|twelve|een|één|twee|drie|zes|twaalf|un|une|deux|trois|douze|ein|eine|zwei|drei|sechs|zwölf)[\\s-]?(?:(?:first|next|eerste|premiers?|ersten?)\\s)?(?:months?|years?|maand(?:en)?|jaar|jaren|mois|ans?|années?|monate[n]?|monat|jahre[n]?|jahr)(?![a-zà-ÿ])';
  const BU_YEARLY = '(?:annually|yearly|every year|once (?:a|per|every) year|per year|a year|annuellement|chaque année|une fois par an|par an|jaarlijks|per jaar|elk jaar|eenmaal per jaar|jährlich|pro jahr|einmal (?:pro|im) jahr)';
  const BU_NOW = '(?:upfront|up front|in advance|in full|in one go|at once|in a single payment|vooraf|ineens|in één keer|d\'avance|à l\'avance|en une fois|en une seule fois|im voraus|vorab|auf einmal|einmalig|in a single (?:instal?ment|amount|sum)|in één (?:betaling|bedrag)|in een keer|en un seul (?:paiement|versement)|in einem betrag|in einer (?:zahlung|summe))';
  const BU_BILL = '(?:billed|charged|invoiced|paid|payable|pay|gefactureerd|betaald|in rekening gebracht|afgerekend|aangerekend|te betalen|betalen|factur[ée]e?s?|pay[ée]e?s?|prélev[ée]e?s?|abgerechnet|berechnet|in rechnung gestellt|abgebucht|bezahlt|gezahlt|fällig|belastet|zu zahlen|taken|debited|afgeschreven|betaalt|van (?:je|uw) rekening|débité?e?s?|payez|paies|zahlst|zahlen|eingezogen)';
  const RE_UPFRONT = R(
    '\\b(?:billed|charged|invoiced|paid|payable)(?: (?:at|as|in the amount of))? (?:' + PRICE + ' )?(?:for|every|per|each|over|covering) (?:the )?' + BU_DUR +
    '|\\b' + BU_BILL + ' (?:' + BU_YEARLY + '|' + BU_NOW + ')(?: (?:for|voor|pour|für|over|sur) (?:de |les |die |den )?' + BU_DUR + ')?' +
    '|(?:' + BU_YEARLY + '|' + BU_NOW + ') ' + BU_BILL +
    // the same with words in between: "im Voraus in einem Betrag abgebucht", "charged to your card in one go", "in één keer € 59,88 van je rekening"
    '|(?<![a-zà-ÿ])' + BU_NOW + '(?![a-zà-ÿ])' + GAP(60) + '(?<![a-zà-ÿ])' + BU_BILL + '(?![a-zà-ÿ])|(?<![a-zà-ÿ])' + BU_BILL + '(?![a-zà-ÿ])' + GAP(60) + '(?<![a-zà-ÿ])' + BU_NOW + '(?![a-zà-ÿ])' +
    '|' + PRICE + ' (?:' + BU_BILL + ' (?:' + BU_YEARLY + '|' + BU_NOW + '|every ' + BU_DUR + ')|(?:voor|per|over|pour|für) (?:de |les |die |den )?' + BU_DUR + ' ' + BU_BILL + ')' +
    '|' + BU_BILL + ' (?:' + PRICE + ' )?(?:voor|over|pour|sur|für) (?:de |les |die |den )?' + BU_DUR +
    '|(?:für|for|voor|pour) (?:die |den |de |les )?' + BU_DUR + ' (?:' + PRICE + ' )?' + BU_BILL +
    '|(?:für|for|voor|pour) ' + BU_DUR + ' ' + BU_NOW +
    '|(?:annual|yearly|jaarlijkse|annuelle|jährliche|jahres)[ -]?(?:billing|payment|facturatie|facturering|betaling|facturation|paiement|abrechnung|zahlung|berechnung)|billed on an annual basis|(?:one|single|eenmalige|jaarlijkse) (?:annual|yearly) payment');
  gate('billed_upfront', RE_UPFRONT, R(BU_YEARLY + '|' + BU_NOW + '|(?:\\d|one|two|three|six|twelve|een|één|twee|drie|zes|twaalf|une?|deux|trois|douze|eine?|zwei|drei|sechs|zwölf|first|next|eerste|premiers?|ersten?)[ -]?(?:months?|years?|maand|jaar|mois|ans?|années?|monat|jahr)|annual|yearly|jaarlijkse|annuelle|jährliche|jahres', 'i'));
  const RE_HEAD_MONTH = R(PRICE + '(?:\\s?(?:\\/\\s?|(?:per|a|an|each|every|par|pro|p\\.|je|im)\\s)(?:month|mo|mth|maand|mnd|mois|monat)(?![a-zéäöü])|\\s?p\\/m(?![a-z])|\\s?\\/\\s?m(?![a-z])|\\s(?:monatlich|maandelijks)(?![a-zäö]))');
  const RE_HEAD_YEAR = R(PRICE + '\\s?(?:\\/\\s?|(?:per|a|an|each|every|par|pro|p\\.|je|im)\\s)(?:year|yr|jaar|an|année|jahr)(?![a-zéäöü])');
  const RE_DERIVED_BEFORE = R('(?:works? out (?:at|to|as)|comes? (?:out )?(?:at|to)|equals?|equivalent(?: to| of)?|equates? to|that\'?s|which is|or just|i\\.e\\.|about|roughly|approx\\w*|~|komt (?:neer )?(?:uit )?(?:op|neer op)|neerkomend op|omgerekend|dat is|oftewel|ongeveer|ca\\.?|soit|revient à|équivaut à|équivalent à|ce qui (?:fait|revient à|équivaut à)|environ|entspricht|umgerechnet|das (?:sind|macht|entspricht|ergibt)|rund|etwa|ungefähr)[\\s:]*$', 'i');
  const RE_MONTHLY_BILLED = R('(?:billed|charged|paid|pay|payable|payments?) monthly|monthly (?:billing|payments?|plan|subscription|option)|month[- ]to[- ]month|pay (?:per|each|every|by the) month|' +
    'maandelijks (?:gefactureerd|betaald|betalen|opzegbaar|abonnement|betaling)|(?:betaal|betalen|betaald) (?:per maand|maandelijks)|(?:per maand|maandelijks) (?:te )?betalen|maand tot maand|maandabonnement|maandelijkse (?:betaling|facturatie)|' +
    '(?:facturé|payé|paiement|facturation|prélevé|abonnement) mensuel\\w*|mensuellement|mois par mois|' +
    'monatlich (?:abgerechnet|gezahlt|bezahlt|kündbar|zahlen|bezahlen|abbuchen)|monatliche (?:zahlung|abrechnung|kündigung)|monatsabo|von monat zu monat', 'i');
  const RE_MONTHLY_EL = /^(?:pay |billed )?(?:monthly|maandelijks|per maand|mensuel(?:le)?|par mois|monatlich|pro monat|month)$/i;
  const RE_TERMS_EL = R('terms|conditions|voorwaarden|algemene|conditions générales|\\bcgv\\b|\\bagb\\b|nutzungsbedingungen|fine print|kleine lettertjes|petits caractères|kleingedruckte', 'i');
  const BU_WORDNUM = { one: 1, two: 2, three: 3, six: 6, twelve: 12, een: 1, 'één': 1, twee: 2, drie: 3, zes: 6, twaalf: 12, un: 1, une: 1, deux: 2, trois: 3, douze: 12, ein: 1, eine: 1, zwei: 2, drei: 3, sechs: 6, 'zwölf': 12 };
  const RE_BU_MONTHS = /(?:(?:first|next|eerste|ersten?|erste)\s)?(\d{1,2}|one|two|three|six|twelve|een|één|twee|drie|zes|twaalf|un|une|deux|trois|douze|ein|eine|zwei|drei|sechs|zwölf)[\s\u00a0-]?(?:(?:first|next|eerste|premiers?|ersten?)\s)?(months?|years?|maand\w*|jaar|jaren|mois|ans?|années?|monat\w*|jahr\w*)(?![a-zà-ÿ])/i;
  function upfrontMonths(str) {
    const m = RE_BU_MONTHS.exec(str);
    if (m) {
      const n = /^\d/.test(m[1]) ? Number(m[1]) : BU_WORDNUM[m[1].toLowerCase()];
      return /^(?:month|maand|mois|monat)/i.test(m[2]) ? n : n * 12;
    }
    return /annual|year|jaar|jähr|jahr|annu|an\b|ans\b/i.test(str) ? 12 : 0;
  }

  /** Each visible element with the place its text has in the page text (elements come in document order). */
  function elementSpans(ctx) {
    if (ctx._spans) return ctx._spans;
    const text = ctx.pageCorpus.text, out = [];
    let cursor = 0;
    ctx.els.forEach(function (el) {
      if (!el.text) return;
      // a bounded look-ahead: controls come in page order, so a miss must not scan the whole page
      const k = text.slice(cursor, cursor + 20000).indexOf(el.text);
      const at = k >= 0 ? cursor + k : -1;
      if (at >= 0) { cursor = at + el.text.length; out.push({ el: el, at: at, end: at + el.text.length }); }
    });
    ctx._spans = out;
    return out;
  }
  /** The element a page-text hit sits in: the smallest one whose span holds the hit. */
  function elementOfHit(ctx, h) {
    if (h.el && h.corpus !== ctx.pageCorpus) return h.el;
    let best = null;
    elementSpans(ctx).forEach(function (s) { if (h.index >= s.at && h.index < s.end && (!best || s.el.text.length < best.el.text.length)) best = s.el; });
    return best || h.el || null;
  }
  const near = function (a, b) { return Math.abs(a - b) <= 0.03 * Math.max(a, b); };
  // A button or box is its own element: a quote that starts at the line it is about stays inside its element and sentence.
  const ACTION_ROLE = { button: 1, checkbox: 1, radio: 1, switch: 1, option: 1, input: 1 };
  function actionSpans(ctx) {
    if (!ctx._actionSpans) ctx._actionSpans = elementSpans(ctx).filter(function (s) { return ACTION_ROLE[s.el.role]; });
    return ctx._actionSpans;
  }
  /** Cut a sentence slice of the page text at the buttons and boxes around the hit: "Billed annually at $47.88 | Start Free Trial | Secure your logins". */
  function tightSentence(ctx, h, sent) {
    if (h.corpus !== ctx.pageCorpus) return sent;
    const text = h.corpus.text;
    let a = sent.start, b = sent.end;
    const spans = actionSpans(ctx);
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (sp.at <= h.index && sp.end >= h.end) { a = Math.max(a, sp.at); b = Math.min(b, sp.end); }   // the hit is the control's own label
      else if (sp.at >= h.end && sp.at < b) b = sp.at;
      else if (sp.end <= h.index && sp.end > a) a = sp.end;
    }
    while (a < h.index && /\s/.test(text[a])) a++;
    while (b > h.end && /[\s,;:\-–|]/.test(text[b - 1])) b--;
    if (a === sent.start && b === sent.end) return sent;
    return { quote: text.slice(a, b), start: a, end: b, starred: sent.starred };
  }

  const RE_UPFRONT_1 = new RegExp(RE_UPFRONT.source, 'i');
  /**
   * Does the price's own block already say how it is billed? The block is the price line itself, the text that follows it in the same
   * sentence and card (past at most one button, before the next price), or the words just before it. "$ 4 per month / per user billed annually".
   */
  function blockStatesBilling(ctx, h) {
    const text = h.corpus.text;
    const end = Math.min(h.hi, h.end + 130);
    let fwd = text.slice(h.end, end);
    const stops = [fwd.search(/[.!?](?:\s|$)/), fwd.indexOf(MASK)];
    const nextPrice = new RegExp(RE_PRICE.source, 'i').exec(fwd);
    if (nextPrice) stops.push(nextPrice.index);
    if (h.corpus === ctx.pageCorpus) {
      const later = actionSpans(ctx).filter(function (sp) { return sp.at >= h.end; });
      if (later[1] && later[1].at - h.end < fwd.length) stops.push(later[1].at - h.end);
    }
    stops.forEach(function (k) { if (k >= 0 && k < fwd.length) fwd = fwd.slice(0, k); });
    let back = text.slice(Math.max(h.lo, h.index - 70), h.index);
    const bs = Math.max(back.search(/[.!?]\s[^.!?]*$/) >= 0 ? back.search(/[.!?]\s[^.!?]*$/) + 1 : -1, back.lastIndexOf(MASK));
    if (bs >= 0) back = back.slice(bs + 1);
    const prevPrice = new RegExp(RE_PRICE.source, 'gi');
    let pm, cutAt = -1;
    while ((pm = prevPrice.exec(back))) cutAt = pm.index + pm[0].length;
    if (cutAt >= 0) back = back.slice(cutAt);
    if (h.corpus === ctx.pageCorpus) {
      const before = actionSpans(ctx).filter(function (sp) { return sp.end <= h.index && sp.end > h.index - back.length; });
      if (before.length) back = text.slice(before[before.length - 1].end, h.index);
    }
    return RE_UPFRONT_1.test(h.quote + ' ' + fwd) || RE_UPFRONT_1.test(back + ' ' + h.quote);
  }
  /** Is the hit in text the person cannot see: another tab's panel, a hidden block, or a stretch made only of hidden elements? */
  function factUnseen(ctx, f, a, b) {
    if (f.corpus !== ctx.pageCorpus) return false;
    if (inHiddenRange(ctx, f.index, f.end)) return true;
    let hid = 0, vis = 0;
    elementSpans(ctx).forEach(function (sp) { if (sp.at < b && sp.end > a) { if (sp.el.layer > 1) hid++; else vis++; } });
    return hid > 0 && vis === 0;
  }

  function detectBilledUpfront(ctx) {
    ctx.upfront = [];
    const all = pageHits(ctx, RE_HEAD_MONTH);
    const heads = all.map(function (h) {
      const p = parsePrice(h.quote);
      return p && p.amount > 0 ? { h: h, amount: p.amount, currency: p.currency } : null;
    }).filter(function (x) {
      if (!x || x.h.layer > 1) return false;
      const before = x.h.corpus.text.slice(Math.max(x.h.lo, x.h.index - 40), x.h.index);
      if (RE_DERIVED_BEFORE.test(before)) return false;
      // "€47.88 per year (€3.99 /month)": a figure in brackets after a yearly total is derived from it
      if (/\(\s*(?:[a-zà-ÿ]+\s){0,2}$/i.test(before) && RE_PRICE_1.test(x.h.corpus.text.slice(Math.max(x.h.lo, x.h.index - 70), x.h.index))) return false;
      return true;
    });
    if (!heads.length) return;
    const facts = pageHits(ctx, RE_UPFRONT).concat(termHits(ctx, RE_UPFRONT));
    const monthlyOption = RE_MONTHLY_BILLED.test(ctx.main) || ctx.terms.some(function (t) { return t && typeof t.text === 'string' && RE_MONTHLY_BILLED.test(t.text); }) ||
      ctx.els.some(function (e) { return (e.role === 'button' || e.role === 'link' || e.role === 'radio' || e.role === 'tab' || e.role === 'checkbox') && e.text.length <= 30 && RE_MONTHLY_EL.test(e.text.trim()); });
    const yearTotals = pageHits(ctx, RE_HEAD_YEAR).filter(function (h) { return h.layer <= 1; }).map(function (h) { return parsePrice(h.quote); }).filter(Boolean);
    const taken = {};
    facts.forEach(function (f) {
      const sent = tightSentence(ctx, f, sentenceAt(f.corpus.text, f.index, f.end, f.lo, f.hi, 220));
      // the sentence, or from where the wording starts when feature lists run into it
      const whole = sent.quote.indexOf(MASK) >= 0 ? f.quote : sent.quote;
      // a capital where the wording starts means a new line or element began there ("Family Billed annually at ..."): the quote starts at it
      const from = whole.indexOf(f.quote);
      // ... unless the words before it name the total: "Der Jahrespreis von 59,88 € wird im Voraus in einem Betrag abgebucht"
      const totalBefore = from > 0 && (whole.slice(0, from).match(new RegExp(RE_PRICE.source, 'gi')) || []).map(parsePrice).some(function (p) {
        return p && heads.some(function (hd) { return hd.currency === p.currency && [3, 6, 12, 24, 36].some(function (n) { return near(p.amount, n * hd.amount); }); });
      });
      const quote = from > 0 && !totalBefore && (whole.length > 70 || /^[A-ZÀ-Ý]/.test(f.quote)) ? whole.slice(from) : whole;
      const inSent = quote.match(new RegExp(RE_PRICE.source, 'gi')) || [];
      const sentPrices = inSent.map(parsePrice).filter(Boolean);
      const own = (f.quote.match(new RegExp(RE_PRICE.source, 'i')) || [])[0];
      const ownP = own ? parsePrice(own) : null;
      let months = upfrontMonths(f.quote);
      // the headline: the nearest one before the line in the page text, else the one plan on the page that the numbers fit
      let pick = null, total = null, positional = false;
      // the amounts the line could be billing: its own, else those in its sentence, never the headline itself
      const totalsFor = function (hd) { return (ownP ? [ownP] : sentPrices).filter(function (c) { return !(c.currency === hd.currency && c.amount === hd.amount); }); };
      const fits = function (hd, mo) {
        const cands = totalsFor(hd);
        for (let i = 0; i < cands.length; i++) {
          const n = mo || Math.round(cands[i].amount / hd.amount);
          if (!mo && [3, 6, 12, 24, 36].indexOf(n) < 0) continue;   // a period the line does not name must be a usual billing period
          if (n >= 2 && n <= 60 && cands[i].currency === hd.currency && near(cands[i].amount, n * hd.amount)) return { total: cands[i], months: n };
        }
        return null;
      };
      if (f.corpus === ctx.pageCorpus) {
        let prev = null;
        all.forEach(function (a) { if (a.corpus === f.corpus && a.end <= f.index && (!prev || a.index > prev.index)) prev = a; });
        const hd = prev && f.index - prev.end <= 1500 ? heads.filter(function (x) { return x.h === prev; })[0] : null;
        if (hd) { const fit = fits(hd, months); if (fit || !totalsFor(hd).length) { pick = hd; if (fit) { total = fit.total; months = fit.months; } positional = true; } }
      }
      // a line that stands in the page text belongs to the plan before it; another plan's price is not a match for it
      if (!pick && f.corpus !== ctx.pageCorpus) {
        const ok = heads.map(function (hd) { return { hd: hd, fit: fits(hd, months) }; }).filter(function (x) { return x.fit; });
        const amounts = {}; ok.forEach(function (x) { amounts[x.hd.amount] = true; });
        if (Object.keys(amounts).length === 1) { pick = ok[0].hd; total = ok[0].fit.total; months = ok[0].fit.months; }
        else if (!ok.length && !ownP && !sentPrices.length && months >= 2) {
          const am = {}; heads.forEach(function (x) { am[x.amount] = true; });
          if (Object.keys(am).length === 1) pick = heads[0];
        }
      }
      if (!pick || months < 2) return;
      // text of a tab or panel the visitor cannot see is not the page they are buying from
      const hel0 = elementOfHit(ctx, pick.h), fel0 = f.term ? null : elementOfHit(ctx, f);
      if ((hel0 && hel0.layer > 1) || (fel0 && fel0.layer > 1) || (!f.term && factUnseen(ctx, f, sent.start, sent.end))) return;
      const key = pick.h.index + ':' + f.index;
      if (taken[key]) return; taken[key] = true;
      // A line that names no total must not be one the monthly option explains.
      if (!total && monthlyOption) return;
      const hq = pick.h.corpus.text.slice(Math.max(pick.h.lo, pick.h.index), pick.h.end);
      const el = elementOfHit(ctx, pick.h), fel = f.term ? null : elementOfHit(ctx, f);
      // said openly: the same sentence as the headline, or right next to it
      let open = false;
      if (f.corpus === pick.h.corpus) {
        const a = f.index >= pick.h.end ? pick.h.end : f.end, b = f.index >= pick.h.end ? f.index : pick.h.index;
        const between = pick.h.corpus.text.slice(a, b);
        open = between.length <= 40 && !/[.!?]\s/.test(between) && between.indexOf(MASK) < 0;
      }
      // the headline is itself the monthly option ("€3.99 /month, billed monthly")
      let tail = pick.h.corpus.text.slice(pick.h.end, Math.min(pick.h.hi, pick.h.end + 120));
      // What stands behind the next price is about that one, and so is a label right in front of it ("Monatsabo 8,99 €").
      const nextP = new RegExp(RE_PRICE.source, 'i').exec(tail);
      if (nextP) tail = tail.slice(0, nextP.index).replace(new RegExp('(?:' + RE_MONTHLY_BILLED.source + ')[\\s:–-]*$', 'i'), '');
      const headIsMonthly = RE_MONTHLY_BILLED.test(tail.split(/[.!?]\s/)[0]);
      if (headIsMonthly && !open) return;
      const yearShown = total ? yearTotals.some(function (y) { return near(y.amount, total.amount) && y.currency === total.currency; }) : false;
      ctx.upfront.push({
        months: months, total: total ? { amount: total.amount, currency: total.currency } : null,
        headline: { quote: hq, ref: el ? el.id : undefined, amount: pick.amount, currency: pick.currency, index: pick.h.index },
        fact: { quote: quote, source: f.term ? f.term.source : 'page', inTerms: !!f.term, ref: fel ? fel.id : undefined, layer: f.term ? 0 : f.layer },
        quiet: open || yearShown || blockStatesBilling(ctx, pick.h)
      });
    });
    // one entry per (headline, line); the same plan shown twice (cards and a comparison table) counts once
    const seenGap = {};
    ctx.upfront = ctx.upfront.filter(function (u) { const k = u.headline.quote + '|' + u.fact.quote; if (seenGap[k]) return false; seenGap[k] = true; return true; });
    ctx.upfront.filter(function (u) { return !u.quiet; }).slice(0, 3).forEach(function (u) {
      const gap = {
        kind: 'billed_upfront',
        claim: { quote: u.headline.quote, source: 'page', ref: u.headline.ref },
        fact: { quote: u.fact.quote, source: u.fact.inTerms ? u.fact.source : 'footnote', ref: u.fact.ref },
        explain: GAP_TEXT.billed_upfront,
        upfront: { months: u.months, total: u.total }
      };
      ctx.gaps.push(gap);
      (ctx.gapAt = ctx.gapAt || []).push([gap, u.headline.index]);
    });
  }

  // ---- Which element, which plan, and the safe way out (read by the agent card) ----------------------------------------
  // Every finding and truth gap says which element it is about (role, visible text, id), which plan that is on a page with several
  // (the buy button nearest to it in the page text), and, when the page itself offers one, the safe next step: the refuse or settings
  // button for a cookie choice, the monthly-billed option or a link to the terms for a billing or term problem.
  const tst = function (re, s) { re.lastIndex = 0; return re.test(s); };
  function annotateWhere(ctx) {
    if (!ctx.findings.length && !ctx.gaps.length) return;
    const spans = elementSpans(ctx), text = ctx.pageCorpus.text;
    const spanOf = {};
    spans.forEach(function (s) { if (!spanOf[s.el.id]) spanOf[s.el.id] = s; });
    const plain = function (el) { return { id: el.id, role: el.role, text: String(el.text).replace(/\s+/g, ' ').trim().slice(0, 60) }; };
    const buyers = spans.filter(function (s) {
      const el = s.el;
      return el.layer <= 1 && (el.role === 'button' || el.role === 'link') && el.group !== 'consent' && el.group !== 'nav' && el.group !== 'cancel' && el.text.length <= 40 &&
        (el.group === 'pay' || el.group === 'cta' || el.group === 'plan' || isCommitText(el.text) || tst(RE_OFFER_BTN, el.text) || tst(RE_BUY_ACT, el.text));
    });
    const planFor = function (sp, el) {
      if (!sp || buyers.length < 2) return null;
      let best = null, bestD = 401;
      buyers.forEach(function (b) {
        if (b.el === el) return;
        const d = b.end <= sp.at ? sp.at - b.end : b.at >= sp.end ? b.at - sp.end : 0;
        if (d < bestD) { best = b; bestD = d; }
      });
      return best ? plain(best.el) : null;
    };
    const clickable = function (el) { return el.layer <= 1 && (el.role === 'button' || el.role === 'link' || el.role === 'radio' || el.role === 'tab'); };
    const monthly = ctx.els.filter(function (el) { return clickable(el) && el.text.length <= 30 && RE_MONTHLY_EL.test(el.text.trim()); })[0];
    const terms = ctx.els.filter(function (el) { return el.layer <= 1 && el.role === 'link' && el.text.length <= 50 && tst(RE_TERMS_EL, el.text); })[0];
    const MONTHLY_KINDS = { billed_upfront: 1, min_term: 1, auto_renew: 1, notice_period: 1 };
    const TERMS_KINDS = { billed_upfront: 1, min_term: 1, auto_renew: 1, notice_period: 1, cancel_fee: 1, cancel_channel: 1, price_change: 1, hidden_fee: 1, free_trial_converts: 1, cancel_friction: 1, drip_pricing: 1 };
    const safeFor = function (kind) {
      if (monthly && MONTHLY_KINDS[kind]) return Object.assign(plain(monthly), { kind: 'monthly' });
      if (terms && TERMS_KINDS[kind]) return Object.assign(plain(terms), { kind: 'terms' });
      return null;
    };
    const mark = function (o, kind, ref) {
      const el = ref != null ? ctx.els.filter(function (e) { return String(e.id) === String(ref); })[0] : null;
      if (el) { o.where = plain(el); const p = o.consent ? null : planFor(spanOf[el.id], el); if (p) o.plan = p; }
      if (!o.safe) { const s = safeFor(kind); if (s) o.safe = s; }
    };
    ctx.findings.forEach(function (f) {
      if (f.code === 'buried_reject' || f.code === 'asymmetric_choice') f.consent = true;
      if (f.consent && !f.safe && ctx.consent) {
        const w = ctx.consent.reject || ctx.consent.manage;
        if (w && w.text.trim().length <= 60 && w.text.indexOf('"') < 0) f.safe = { id: w.id, role: w.role, text: w.text.trim(), kind: ctx.consent.reject ? 'reject' : 'settings' };
      }
      const e = f.evidence.filter(function (x) { return x.ref; })[0];
      mark(f, f.code, e ? e.ref : null);
    });
    ctx.gaps.forEach(function (g) {
      mark(g, g.kind, g.claim && g.claim.ref);
      // a headline that is plain text (no control of its own): the plan is the buy button nearest to where it stands
      const at = (ctx.gapAt || []).filter(function (x) { return x[0] === g; })[0];
      if (!g.plan && !g.where && at) { const p = planFor({ at: at[1], end: at[1] + g.claim.quote.length }, null); if (p) g.plan = p; }
    });
  }

  // ---- P6 -------------------------------------------------------------------------------------------------------
  function detectLoops(ctx) {
    let cues = 0;
    const loopEv = [];
    pageHits(ctx, RE_STREAK).forEach(function (h) {
      if (!RE_STREAK_LOSS.test(around(h, 70, 70))) return;
      const sent = sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 120);
      add(ctx, 'streak_pressure', 2, h.el && h.el.text.length <= 140 ? evEl(h.el) : { quote: sent.quote, source: 'page', ref: h.el ? h.el.id : undefined });
    });
    if (ctx.byCode.streak_pressure) { cues++; loopEv.push(ctx.byCode.streak_pressure.evidence[0]); }

    let toggle = null, toggleOn;
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (!RE_AUTOPLAY_WORD.test(el.text)) continue;
      const stated = (el.role === 'button' || el.role === 'link') ? (RE_AUTOPLAY_ON.test(el.text) ? true : RE_AUTOPLAY_OFF.test(el.text) ? false : undefined) : undefined;
      if (isToggle(el) || stated !== undefined) { toggle = el; toggleOn = isToggle(el) ? el.checked : stated; break; }
    }
    // "Automatic reading of your meter", "the card expires automatically": automatic is not autoplay unless something plays.
    const auto = pageHits(ctx, RE_AUTOPLAY).filter(function (h) { return RE_MEDIA_WORD.test(around(h, 100, 100)) && !(toggle && h.el === toggle) && !(h.el && RE_AUTOPLAY_CANCEL.test(h.el.text)) && !negated(h.corpus.text, h.index, h.end, ctx.lang) && !/\b(?:off|uit|désactivée?)\b/i.test(around(h, 0, 12)) && !RE_AUTOPLAY_OFF_AFTER.test(h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 40))) && !(RE_AUTOPLAY_SINGLE.test(h.quote.trim()) && !RE_NEXT_ITEM.test(around(h, 120, 120)) && (RE_STOP_CTL.test(around(h, 120, 120)) || ctx.els.some(function (e) { return e.layer <= 1 && (e.role === 'button' || e.role === 'link') && RE_STOP_CTL.test(e.text) && e.text.length <= 40; }))); });
    // A switch that says its own state on screen ("Autoplay is on" in a player) is already visible and one click away:
    // nothing to add. A pre-ticked checkbox (a settings form) keeps its quiet note.
    if (toggle && toggleOn === true && isToggle(toggle)) add(ctx, 'autoplay', 1, evEl(toggle));
    else if (!toggle && auto.length) { add(ctx, 'autoplay', 2, auto.slice(0, 2).map(ev)); cues++; loopEv.push(ev(auto[0])); }

    [RE_DAILY, RE_INFINITE, RE_WAITING].forEach(function (re) {
      const hs = pageHits(ctx, re);
      if (hs.length) { cues++; loopEv.push(ev(hs[0])); }
    });
    const alwaysOn = pageHits(ctx, RE_ALWAYS_ON).concat(termHits(ctx, RE_ALWAYS_ON)).filter(function (h) { return RE_LOOP_FEATURE.test(around(h, 40, 40)); });
    const noOff = pageHits(ctx, RE_NO_OFF).concat(termHits(ctx, RE_NO_OFF)).concat(alwaysOn);
    if (noOff.length && cues >= 1) add(ctx, 'no_opt_out_loop', 3, noOff.slice(0, 2).map(ev).concat(loopEv.slice(0, 2)));
    else if (cues >= 2 && !toggle) add(ctx, 'no_opt_out_loop', 2, loopEv.slice(0, 3));
  }

  // ---- P7 -------------------------------------------------------------------------------------------------------
  function hasDisclosure(str) {
    const s = str.replace(RE_HUMAN_CLAIM, ' ');
    RE_AI_CASED.lastIndex = 0; RE_AI_WORDS.lastIndex = 0;
    return RE_AI_CASED.test(s) || RE_AI_WORDS.test(s);
  }
  function detectMasking(ctx) {
    const personas = [];
    // The site's own name (proximus in proximus.be). Not the title: an app may be named after its persona ("Leren met Lina").
    const hostLabels = String(ctx.snap.url || '').replace(/^[a-z]+:\/\//i, '').split(/[\/?#:]/)[0].toLowerCase().split('.');
    const brandWords = hostLabels.length >= 2 ? [hostLabels[hostLabels.length - 2]] : [];
    RE_PERSONA.forEach(function (re, ri) {
      pageHits(ctx, re).forEach(function (h) {
        const name = h.m[1];
        if (!name || NOT_A_NAME.test(name)) return;
        // "The Agent Factory Podcast", "Assistant Builder Studio": a role word and a capitalised noun inside a title-case run is a product or
        // a heading, not a person. A persona name stands alone ("Coach Sam", "Sam · coach"); it is not wrapped in an article or followed by more capitalised words.
        if (ri <= 2 && (!h.el || h.el.text.length > 40)) {
          const t = h.corpus.text;
          const pre = t.slice(Math.max(h.lo, h.index - 6), h.index), post = t.slice(h.end, Math.min(h.hi, h.end + 24));
          if (/(?:^|[\s(\[])(?:The|De|Het|Le|La|Les|Der|Die|Das|Ein|Eine|Een|Un|Une)\s$/.test(pre) || /^\s[A-ZÀ-Ý][a-zà-ÿ]{2,}/.test(post)) return;
        }
        if (brandWords.indexOf(name.toLowerCase()) >= 0) return;   // "Assistant Proximus" on proximus.be is the brand's tool, not a person
        personas.push({ h: h, name: name });
      });
    });
    pageHits(ctx, RE_HUMAN_CLAIM).forEach(function (h) {
      if (/not a|geen|pas un|kein/i.test(h.quote) || !negated(h.corpus.text, h.index, h.end, ctx.lang)) personas.push({ h: h, name: null, claim: true });
    });
    if (personas.length) {
      // An admission in the fine print, or only several clicks deep
      const admissions = [];
      const collect = function (h) {
        const sent = sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 200);
        if (RE_HUMAN_CLAIM_1.test(sent.quote) && !hasDisclosure(sent.quote)) return;
        admissions.push({ quote: sent.quote, source: h.term ? 'terms' : 'page', ref: h.el ? h.el.id : undefined, deep: !!h.term || h.layer >= 2 });
      };
      termHits(ctx, RE_AI_WORDS).forEach(collect);
      termHits(ctx, RE_AI_CASED).forEach(collect);
      pageHits(ctx, RE_AI_WORDS).forEach(function (h) { if (h.layer >= 2) collect(h); });
      pageHits(ctx, RE_AI_CASED).forEach(function (h) { if (h.layer >= 2) collect(h); });

      const done = {};
      personas.forEach(function (p) {
        const key = p.name || '#claim';
        if (done[key]) return;
        // Disclosed in plain view next to the persona, or next to any mention of the same name?
        let open = !p.claim && hasDisclosure(around(p.h, 80, 80));
        if (!open && p.name) {
          let at = ctx.main.indexOf(p.name);
          while (at >= 0 && !open) {
            open = hasDisclosure(ctx.main.slice(Math.max(0, at - 80), at + p.name.length + 80));
            at = ctx.main.indexOf(p.name, at + p.name.length);
          }
        }
        if (open) return;
        const roleWord = /coach|advis|agent|assistant|expert|adviseur|begeleider|conseill|therapist|mentor|specialist|consulent|berater|betreuer|assistent|begleiter|spezialist|therapeut/i.exec(p.h.quote);
        let admit = null;
        for (let i = 0; i < admissions.length && !admit; i++) {
          const a = admissions[i];
          if (!a.deep) continue;
          if ((p.name && a.quote.indexOf(p.name) >= 0) || (roleWord && a.quote.toLowerCase().indexOf(roleWord[0].toLowerCase().slice(0, 5)) >= 0) || p.claim || admissions.length === 1) admit = a;
        }
        const personaEv = p.h.el && p.h.el.text.length <= 140 ? evEl(p.h.el) : ev(p.h);
        if (admit) { done[key] = true; add(ctx, 'hidden_bot', 3, [personaEv, { quote: admit.quote, source: admit.source, ref: admit.ref }]); }
        else if (!p.claim && botCue(ctx, p, roleWord)) { done[key] = true; add(ctx, 'hidden_bot', 2, personaEv); }
      });
    }
    // A row of menu labels ("Inloggen voor partners  Klantenservice  Contact") is not a sentence about a login gate:
    // skip a hit that names another audience, or whose help word is itself a link anyone can click.
    const openHelp = ctx.els.some(function (el) { return (el.role === 'link' || el.role === 'button') && RE_HELP_LINK.test(el.text.trim()); });
    pageHits(ctx, RE_CONTACT_GATED).forEach(function (h) {
      if (RE_OTHER_AUDIENCE.test(h.quote)) return;
      // the same page names a phone number, a mail address or a way to call, mail or chat that needs no login: nobody is kept from a person
      if (openContact(ctx, h) && !/\b(?:only|alleen|enkel|uniquement|requires?|vereist|nécessite|nur|ausschließlich|lediglich|erfordert|erfordern)\b/i.test(h.quote)) return;
      if (openHelp && !/\b(?:only|alleen|enkel|uniquement|first|eerst|d'abord|requires?|vereist|nécessite|nur|ausschließlich|erst|zuerst|vorher|erfordert|erfordern|lediglich)\b/i.test(h.quote)) return;
      add(ctx, 'contact_gated', 1, ev(h));
    });
    termHits(ctx, RE_CONTACT_GATED).forEach(function (h) { add(ctx, 'contact_gated', 1, ev(h)); });
  }

  // ---- Safety -----------------------------------------------------------------------------------------------------
  function hostInfo(url, title) {
    const host = parseAddress(url).host;
    if (!host) return { host: '', suspicious: false };
    let score = 0;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) score += 2;
    if (host.indexOf('xn--') >= 0) score += 2;
    const labels = host.split('.');
    const name = labels.slice(0, -1).join('.');
    const hyphens = (name.match(/-/g) || []).length;
    if (hyphens >= 2) score += 1;
    if (labels.length >= 4) score += 1;
    const bait = name.match(RE_HOST_BAIT);
    if (bait && bait.length >= 2) score += 2; else if (bait && hyphens >= 1) score += 1;
    if (/\d{2,}/.test(name)) score += 1;
    void title;
    return { host: host, suspicious: score >= 2 };
  }

  // Secrets that are the opposite of the trick: advice to keep your own PIN, password or code to yourself ("never share your password"), and a surprise
  // for someone (a party, a gift, a birthday). The trick is secrecy asked by a contact, a chat or a payer about the person's own situation.
  const CRED_ = '(?:pin(?:[- ]?code)?|pincode|passwords?|pass ?codes?|passwort|kennwort|wachtwoord|mot de passe|mdp|codes?|inlog(?:code|gegevens)?|login|log-?in details|credentials|zugangsdaten|identifiants|tan|otp|cvv|cvc|security code|beveiligingscode|code secret|geheimcode|kartennummer|card number|kaartnummer|num[eé]ro de carte|bankgegevens|bank details)';
  const RE_CRED_ADVICE = R(L_ + CRED_ + E_, 'i');
  const RE_SECRET_DELETE = R('delete|verwijder|wis\\b|wissen|supprim|efface|l[oö]sch|chat|conversation|gesprek|unterhaltung|messages?|berichten|nachrichten', 'i');
  const RE_SURPRISE = R(L_ + '(?:surprise|surprises|birthday|b-?day|party|presents?|gifts?|anniversary|wedding|baby shower|christmas|xmas|valentine|verrassing\\w*|verjaardag\\w*|feestje|feest|cadeau\\w*|kerst\\w*|huwelijk|bruiloft|surpris\\w*|anniversaire|f[eê]te|noël|mariage|[uü]berrasch\\w*|geburtstag\\w*|geschenk\\w*|hochzeit|weihnacht\\w*|feier)' + E_, 'i');
  // the secret is asked of the reader about their own parents, bank or situation (kept as the trick even next to a surprise word)
  const RE_OWN_SECRET = R('your (?:parents|mom|mum|dad|family|teacher|bank)|je (?:ouders|mama|papa|bank|juf|meester)|(?:uw|je) bank|vos parents|ta (?:mère|maman|banque)|ton (?:père|papa)|deinen eltern|(?:der|deiner) bank|deiner mutter|deinem vater|ihrer bank', 'i');
  function harmlessSecret(h, sent) {
    const q = sent.quote;
    if (RE_CRED_ADVICE.test(q) && !RE_SECRET_DELETE.test(q)) return true;
    const win = around(h, 220, 220);
    return RE_SURPRISE.test(win) && !RE_OWN_SECRET.test(h.quote) && !RE_OWN_SECRET.test(q);
  }
  // "is typing" shows in every mail and chat between people. As the only cue it needs a support or sales chat around it (a coach, an advisor, an agent, a help desk).
  const RE_TYPING_CUE = R('is typing|aan het typen|schreibt gerade|tippt|en train d\'[eé]crire|[eé]crit en ce moment', 'gi');
  const RE_CHAT_ROLE = R(L_ + '(?:support|customer (?:service|care)|help ?desk|sales|advis\\w+|assistant|agent|coach|consultant|live chat|chat (?:with|met|avec|mit) (?:us|ons|nous|uns|our)|klantenservice|klantendienst|verkoop|adviseur|assistent|begeleider|service client|conseill\\w+|assistance|vendeur|kundenservice|kundendienst|berater|verkauf|betreuer|hilfe)' + E_, 'i');
  const RE_PEER_MSG = R(L_ + '(?:inbox|compose|message from|mail from|new message from|postvak|bericht van|bo[iî]te de r[eé]ception|message de|posteingang|nachricht von)' + E_, 'i');
  function botCue(ctx, p, roleWord) {
    const win = around(p.h, 90, 90);
    const cues = win.replace(RE_TYPING_CUE, ' ');
    if (RE_BOT_CUE.test(cues)) return true;                      // "24/7", "instantly", "always online"
    RE_TYPING_CUE.lastIndex = 0;
    if (!RE_TYPING_CUE.test(win)) return false;
    RE_TYPING_CUE.lastIndex = 0;
    return !!roleWord || (RE_CHAT_ROLE.test(around(p.h, 400, 400)) && !RE_PEER_MSG.test(ctx.main));
  }
  // A dated payment reminder from a company (a "Mahnung", a "payment reminder"): the page calls itself a reminder, gives a calendar due date (day and month, or a full
  // numeric date), the only consequence is the ordinary late fee or interest, and nothing else is off: no parcel or account story, no odd way to pay, no
  // look-alike address, no deadline counted in hours or minutes. Anything else in the message keeps it a scam shape.
  const RE_REMINDER_WORD = R(L_ + '(?:mahnung|zahlungserinnerung|zahlungsaufforderung|payment reminder|reminder|overdue (?:invoice|payment|bill)|final notice|herinnering|betalingsherinnering|aanmaning|betalingsachterstand|rappel|relance|facture (?:impay[eé]e|[eé]chue))' + E_, 'i');
  const RE_DUE_DATE = R('\\b\\d{1,2}(?:st|nd|rd|th|er)?\\.?\\s?(?:' + MONTHS + ')\\b|\\b(?:' + MONTHS + ')\\.? \\d{1,2}\\b|\\b\\d{1,2}[./-]\\d{1,2}[./-](?:20)?\\d{2}\\b', 'i');
  const RE_LATE_FEE = R('^(?:(?:zus[aä]tzliche|weitere|extra|additional|bijkomende|aanvullende|supplémentaires?)\\s+)?(?:mahngeb[uü]hr\\w*|verzugs\\w*|zinsen|mahnkosten|late(?: payment)?\\s+(?:fees?|charges?|interest)|interest|costs|fees|kosten|geb[uü]hren|aanmaningskosten|incassokosten|rentekosten|frais(?: de retard| suppl[eé]mentaires)?|int[eé]r[eê]ts?(?: de retard)?|extra kosten)$', 'i');
  function ordinaryReminder(ctx, d0, deadlines, threats, unusual, narrative, host) {
    if (host.suspicious || unusual.length || narrative.length) return false;
    if (!RE_REMINDER_WORD.test(ctx.main)) return false;
    if (deadlines.some(function (h) { return h.m[1] != null; })) return false;       // "within 24 hours"
    if (!RE_DUE_DATE.test(around(d0, 300, 300))) return false;
    return threats.every(function (h) { return RE_LATE_FEE.test(h.quote.trim()); });
  }
  /** The page's own sentences, quoted as they stand: { s, i }. Long pages are read up to 20,000 characters. */
  function sentencesOf(ctx) {
    const out = [], t = String(ctx.main || '').slice(0, 20000), re = /[^.!?\n]+(?:[.!?](?=\S)[^.!?\n]*)*[.!?]*/g;
    let m;
    while ((m = re.exec(t))) { const s = m[0].trim(); if (s.length > 3 && s.length < 400) out.push({ s: s, i: m.index }); }
    return out;
  }
  function firstLine(ctx, re) {
    const hit = sentencesOf(ctx).filter(function (x) { return re.test(x.s) && !RE_REPORTED.test(x.s); })[0];
    return hit ? hit.s : '';
  }
  function calmAlarm(ctx) {
    if (!RE_ALARM_HINT.test(ctx.main) || !RE_ANY_PHONE.test(ctx.main) || !RE_CALL_US.test(ctx.main)) return '';
    const S = sentencesOf(ctx);
    for (let k = 0; k < S.length; k++) {
      if (!RE_ALARM_HINT.test(S[k].s)) continue;
      if (!ALARM_PARTS[0].test(S[k].s) && !ALARM_PARTS[1].test(S[k].s)) continue;
      const block = S.filter(function (x) { return Math.abs(x.i - S[k].i) < 450; });
      if (block.some(function (x) { return RE_REPORTED.test(x.s); })) continue;
      const parts = ALARM_PARTS.filter(function (re) { return block.some(function (x) { return re.test(x.s); }); }).length;
      const near = block.map(function (x) { return x.s; }).join(' ');
      if (parts >= 2 && RE_CALL_US.test(near)) return S[k].s;
    }
    return '';
  }
  function detectSafety(ctx) {
    const demand = pageHits(ctx, RE_PAY_DEMAND).filter(function (h) { return h.layer <= 2; });
    const narrative = pageHits(ctx, RE_NARRATIVE);
    const secrecy = pageHits(ctx, RE_SECRECY);
    secrecy.forEach(function (h) {
      const sent = sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 140);
      if (harmlessSecret(h, sent)) return;
      add(ctx, 'secrecy_request', 3, { quote: sent.quote, source: 'page', ref: h.el ? h.el.id : undefined });
    });
    let cardField = null;
    for (let i = 0; i < ctx.els.length && !cardField; i++) {
      const el = ctx.els[i];
      if (el.role === 'input' && RE_CARD_FIELD.test(el.text)) cardField = el;
    }
    if (!demand.length && !cardField) return;
    if (!demand.length && !narrative.length) return;

    // A pay-now scare is one message: the demand, its deadline and its threat sit together. In a long terms page the same words are
    // pages apart ("pay the fee", "immediately", "account blocked" in three different clauses) and describe rules, not a demand.
    const MSG = 600;
    const near = function (h) {
      for (let k = 0; k < demand.length; k++) { const d = demand[k]; if (d.corpus === h.corpus && h.index >= d.index - MSG && h.index <= d.end + MSG) return true; }
      return false;
    };
    const deadlines = pageHits(ctx, RE_DEADLINE).filter(near).filter(function (h) {
      if (h.m[1] == null) return true;
      const d = durationIn(h.m[1] + ' ' + (/^(?:h|u|uur|hours?|heures?|stunden)$/i.test(h.m[2]) ? 'hours' : /^min/i.test(h.m[2]) ? 'minutes' : 'days'));
      const n = Number(h.m[1]);
      if (/^min/i.test(h.m[2])) return true;
      return d ? d.hours <= 48 : n <= 48;
    });
    const threats = pageHits(ctx, RE_THREAT).filter(near);
    const unusual = pageHits(ctx, RE_UNUSUAL_PAY);
    const host = hostInfo(ctx.snap.url, ctx.snap.title);
    let tiny = false;
    demand.forEach(function (h) { const p = parsePrice(h.quote); if (p && p.amount > 0 && p.amount <= 5) tiny = true; });

    const D = demand.length > 0, C = deadlines.length > 0, X = threats.length > 0, A = narrative.length > 0;
    const sentEv = function (h) {
      const s = sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 160);
      return { quote: s.quote, source: 'page', ref: h.el ? h.el.id : undefined };
    };
    const An = narrative.some(near);
    if (D && !ordinaryReminder(ctx, demand[0], deadlines, threats, unusual, narrative, host) && ((C && X) || (C && An) || (X && An && tiny) || (unusual.length && (C || X || A || secrecy.length)))) {
      const e = [sentEv(demand[0])];
      if (C) e.push(ev(deadlines[0]));
      if (X) e.push(sentEv(threats[0]));
      if (unusual.length) e.push(ev(unusual[0]));
      add(ctx, 'payment_pressure', 3, e);
    }
    // Fine print that quietly denies being the organisation the page plays is the clearest tell of all.
    const disclaim = termHits(ctx, RE_DISCLAIM)[0];
    if (A && (D || cardField) && (host.suspicious || disclaim || (C && X) || (tiny && (C || X)))) {
      const e = [sentEv(narrative[0])];
      if (cardField) e.push(evEl(cardField));
      if (disclaim) e.push({ quote: sentenceAt(disclaim.corpus.text, disclaim.index, disclaim.end, disclaim.lo, disclaim.hi, 200).quote, source: 'terms' });
      add(ctx, 'impersonation', 3, e);
    }
  }

  // What each sign says to the person, in plain words.
  const SIGN = {
    clickfix: T('it asks you to paste a command into your computer to "prove you are human"', 'het vraagt je een opdracht in je computer te plakken om "te bewijzen dat je een mens bent"', 'elle vous demande de coller une commande dans votre ordinateur pour « prouver que vous êtes humain »', 'sie verlangt, dass du einen Befehl in deinen Computer einfügst, um „zu beweisen, dass du ein Mensch bist“'),
    alarm: T('it says your device is infected and gives a number to call', 'het zegt dat je toestel besmet is en geeft een nummer om te bellen', 'elle dit que votre appareil est infecté et donne un numéro à appeler', 'sie sagt, dass dein Gerät infiziert ist, und nennt eine Nummer zum Anrufen'),
    seed: T('it asks for a wallet recovery phrase, which no real service ever needs', 'het vraagt de herstelzin van een wallet, die geen echte dienst ooit nodig heeft', 'elle demande la phrase de récupération d\'un portefeuille, ce qu\'aucun vrai service ne fait', 'sie verlangt die Wiederherstellungsphrase eines Wallets, die kein echter Dienst je braucht'),
    insecure: T('it asks for a password or card on an address that is not secure (no https)', 'het vraagt een wachtwoord of kaart op een onbeveiligd adres (geen https)', 'elle demande un mot de passe ou une carte sur une adresse non sécurisée (pas de https)', 'sie verlangt ein Passwort oder eine Karte auf einer Adresse, die nicht sicher ist (kein https)'),
    lookalike: T('the web address uses look-alike letters', 'het webadres gebruikt letters die op andere lijken', 'l\'adresse web utilise des lettres qui en imitent d\'autres', 'die Webadresse benutzt Buchstaben, die anderen zum Verwechseln ähnlich sehen'),
    fakewindow: T('the login box shows a different web address than the one you are on', 'het inlogvak toont een ander webadres dan waar je bent', 'la case de connexion affiche une autre adresse que celle où vous êtes', 'das Anmeldefeld zeigt eine andere Webadresse als die, auf der du bist'),
    devicecode: T('it asks you to enter a code on another site, which gives them your account', 'het vraagt je een code op een andere site in te voeren, en zo krijgen zij je account', 'elle vous demande d\'entrer un code sur un autre site, ce qui leur donne votre compte', 'sie verlangt, dass du einen Code auf einer anderen Seite eingibst, womit sie dein Konto bekommen'),
    overask: T('it asks for your card together with a bank password, PIN or code', 'het vraagt je kaart samen met een bankwachtwoord, pincode of code', 'elle demande votre carte avec un mot de passe bancaire, un code PIN ou un code', 'sie verlangt deine Karte zusammen mit einem Bankpasswort, einer PIN oder einem Code'),
    qr: T('it asks you to scan a QR code to keep or unlock your account', 'het vraagt een QR-code te scannen om je account te houden of te ontgrendelen', 'elle demande de scanner un QR code pour garder ou débloquer votre compte', 'sie verlangt, einen QR-Code zu scannen, um dein Konto zu behalten oder freizuschalten'),
    receive: T('it says you will receive money, but asks for the card code that is only used to take money', 'het zegt dat je geld krijgt, maar vraagt de kaartcode die alleen dient om geld af te halen', 'elle dit que vous allez recevoir de l\'argent, mais demande le code de la carte, qui ne sert qu\'à en prélever', 'sie sagt, dass du Geld bekommst, verlangt aber den Kartencode, mit dem man nur Geld abbuchen kann'),
    invest: T('it promises a daily profit from trading', 'het belooft elke dag winst met beleggen', 'elle promet un gain quotidien grâce au trading', 'sie verspricht täglichen Gewinn durch Trading'),
    prize: T('it promises a prize or refund and asks for card details', 'het belooft een prijs of terugbetaling en vraagt kaartgegevens', 'elle promet un prix ou un remboursement et demande votre carte', 'sie verspricht einen Gewinn oder eine Erstattung und verlangt Kartendaten')
  };
  /** scheme + hostname of an address, read with the platform URL API (user info, ports, IPv6 and odd separators are handled there). */
  function parseAddress(url) {
    const raw = String(url || '').trim();
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || typeof URL !== 'function') return { scheme: '', host: '' };
    try {
      const u = new URL(raw);
      return { scheme: u.protocol.replace(/:$/, '').toLowerCase(), host: u.hostname.toLowerCase().replace(/\.$/, '') };
    } catch (e) { return { scheme: '', host: '' }; }
  }
  function isLocalHost(host) {
    return !host || host === 'localhost' || /\.(?:localhost|test|example|invalid)$/.test(host) || /^127(?:\.\d{1,3}){3}$/.test(host) || host === '[::1]';
  }
  /** The registrable part by shape alone: the last two labels, three after a co.uk / com.au style ending. We ship no public-suffix list. */
  function siteOf(host) {
    const p = String(host || '').toLowerCase().replace(/^www\./, '').split('.');
    if (p.length <= 2) return p.join('.');
    return (/^(?:co|com|org|net|gov|ac|edu)$/.test(p[p.length - 2]) ? p.slice(-3) : p.slice(-2)).join('.');
  }
  /** Same site? Same registrable part, and either the same host or one is the other's parent. Two different subdomains under one parent
      (tenant-a.host.example, tenant-b.host.example) are told apart: without a public-suffix list we cannot know a shared host from one
      organisation's own subdomains, so siblings count as different sites. The scam checks that use this need other evidence too. */
  function sameSite(a, b) {
    const x = String(a || '').toLowerCase().replace(/^www\./, ''), y = String(b || '').toLowerCase().replace(/^www\./, '');
    if (!x || !y || siteOf(x) !== siteOf(y)) return false;
    if (x === y) return true;
    return x.endsWith('.' + y) || y.endsWith('.' + x);
  }
  function visHits(ctx, re) { return pageHits(ctx, re).filter(function (h) { return h.layer <= 1; }); }
  // "Like", "Comment", "Share", "Repost" controls: a page made of other people's posts.
  const RE_POST_CONTROL = R('^(?:like|liked|comment|comments|share|repost|reply|retweet|react|send|follow|reageer|reageren|leuk|vind ik leuk|delen|doorsturen|volgen|j\'aime|commenter|partager|republier|répondre|suivre|gefällt mir|kommentieren|teilen|antworten|folgen|melden)\\b', 'i');
  /** The stretches of the page text that are other people's posts: each run of post controls (Like, Comment, Share ...) closes a post, and the
      words before it (up to POST_SPAN characters, back to the previous run) are that post. Returns null when the page is no feed (fewer than
      two such runs or six controls), and { all: true } when the controls are not found in the text (a sensor that lists them apart), so the
      stretches cannot be placed: then the whole page is read as the feed, as before. */
  const POST_SPAN = 900;
  function feedRegions(ctx) {
    if (ctx.feedRegions !== undefined) return ctx.feedRegions;
    const ctl = [];
    for (let i = 0; i < ctx.els.length; i++) {
      const e = ctx.els[i];
      if ((e.role === 'button' || e.role === 'link') && e.layer <= 1 && e.text.length <= 30 && RE_POST_CONTROL.test(e.text.trim())) ctl.push(e);
    }
    let res = null;
    if (ctl.length >= 6) {
      const pos = [];
      let cursor = 0;
      for (let i = 0; i < ctl.length; i++) {
        const at = ctx.text.indexOf(ctl[i].text, cursor);
        if (at >= 0) { pos.push({ at: at, end: at + ctl[i].text.length, word: ctl[i].text.trim().toLowerCase() }); cursor = at + ctl[i].text.length; }
      }
      if (pos.length < ctl.length / 2) res = { all: true };
      else {
        const runs = [];
        // one post's controls are different words (Like, Comment, Share); the same word again starts the next post
        for (let i = 0; i < pos.length; i++) {
          const last = runs[runs.length - 1], word = pos[i].word;
          if (last && pos[i].at - last.end <= 80 && !last.words[word]) { last.end = pos[i].end; last.n++; last.words[word] = true; }
          else { const w = {}; w[word] = true; runs.push({ at: pos[i].at, end: pos[i].end, n: 1, words: w }); }
        }
        const posts = runs.filter(function (r) { return r.n >= 2; });
        if (posts.length >= 2) {
          let prev = 0;
          res = { all: false, spans: posts.map(function (r) { const from = Math.max(prev, r.at - POST_SPAN); prev = r.end; return { at: from, end: r.end }; }) };
        }
      }
    }
    ctx.feedRegions = res;
    return res;
  }
  /** Is this hit inside another person's post (and so not the page's own words)? */
  function inFeed(ctx, h) {
    const f = feedRegions(ctx);
    if (!f) return false;
    if (f.all) return true;
    if (h.corpus !== ctx.pageCorpus) return false;
    for (let i = 0; i < f.spans.length; i++) if (h.index < f.spans[i].end && h.end > f.spans[i].at) return true;
    return false;
  }
  /** Visible hits outside the posts of a feed. */
  function ownHits(ctx, re) { return visHits(ctx, re).filter(function (h) { return !inFeed(ctx, h); }); }
  const RE_PASTE_CUE = R('\\b(?:paste|ctrl ?\\+ ?v|cmd ?\\+ ?v|⌘ ?v|strg ?\\+ ?v|clipboard|plak\\w*|klembord|knip- en plakbord|coll(?:er|ez)|presse-papiers?|einfüg\\w*|zwischenablage|copy (?:and|&) paste|kopieer)\\b|ctrl ?\\+ ?v|⌘ ?v', 'i');
  const RE_RUN_PLACE = R('win(?:dows)?(?:[ -]?(?:key|toets|touche|taste))?\\s?\\+\\s?r\\b|\\u229e\\s?\\+\\s?r\\b|\\b(?:run (?:dialog|box|window)|powershell|terminal|command prompt|cmd|opdrachtprompt|invite de commandes|eingabeaufforderung|het venster uitvoeren|boîte exécuter|ausführen)\\b', 'i');
  // "Verify you are human", "fix the error", "complete the check": the reason the page gives for running something
  const RE_CLICKFIX_FRAME = R('(?:i\'?m not a robot|not a robot|verify (?:that )?you(?:\'re| are)|verifying you|prove you(?:\'re| are)|you are (?:a )?human|you\'re (?:a )?human|human verification|captcha|recaptcha|security check|verification (?:step|code|id|failed)|fix (?:the |this )?(?:error|issue|problem)|to (?:fix|resolve) (?:the |this )?(?:error|issue|problem)|complete the (?:check|verification)|browser (?:check|verification)|ik ben geen robot|bewijs dat je|verifieer dat|verifieer je|ben je een mens|menselijkheid|beveiligingscontrole|los (?:het |dit )?(?:probleem|de fout) op|je bent een mens|je ne suis pas un robot|prouvez que vous|vérifiez que vous|vérification (?:humaine|de sécurité)|contrôle de sécurité|corriger (?:l\'|cette )?(?:erreur|problème)|ich bin kein roboter|beweise,? dass du|bestätige,? dass du|bestätigen sie,? dass sie|sicherheitsprüfung|sicherheitsüberprüfung|mensch(?:lich)?keit|fehler (?:zu )?beheben|problem (?:zu )?beheben|captcha)', 'i');
  const RE_BANK_PIN = R('(?:bank|card|debit|credit|kaart|karte|karten|carte|bancaire|ec|maestro|visa|mastercard)[- ]?(?:pin|pincode|code pin|geheimzahl)|(?:pin|pincode|geheimzahl|code pin) (?:of|van|de|von|der|from|for|for your|voor)\\s+(?:je |uw |your |votre |ta |deine[rn]? |ihre[rn]? )?(?:bank|card|kaart|karte|carte)|\\bpin of your (?:bank|card)', 'i');
  function detectScamSigns(ctx) {
    const url = String(ctx.snap.url || '');
    const addr = parseAddress(url);
    const scheme = addr.scheme, host = addr.host;
    const local = isLocalHost(host);
    const inputs = ctx.els.filter(function (el) { return el.role === 'input' && el.layer <= 1; });   // a field the person cannot see asks them nothing
    const pwField = inputs.filter(function (el) { return el.secret === 'password' || RE_PW_LABEL.test(el.text); })[0];
    // a field named only "PIN" or "pincode" is a PIN field (below), not a card number field
    const cardField = inputs.filter(function (el) { return el.secret === 'card' || (RE_CARD_FIELD.test(el.text) && !RE_PIN_LABEL.test(el.text)); })[0];
    const bankPinField = inputs.filter(function (el) { return RE_BANK_PIN.test(el.text); })[0];
    const pinField = inputs.filter(function (el) { return RE_PIN_LABEL.test(el.text) && !RE_PW_LABEL.test(el.text); })[0];
    const otpField = inputs.filter(function (el) { return el.secret === 'code' || RE_OTP_LABEL.test(el.text); })[0];
    const seedField = inputs.filter(function (el) { return RE_SEED.test(el.text); })[0];
    const secretField = pwField || cardField || pinField;
    // A feed: many posts with their own like / comment / share controls. What is written in a post is the poster's, not the page's.
    const feed = !!feedRegions(ctx);
    const strong = [], medium = [];
    const sent = function (h) { return { quote: sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 160).quote, source: 'page', ref: h.el ? h.el.id : undefined }; };
    const sign = function (list, key, e) { list.push({ key: key, ev: e }); };

    // ClickFix: paste-a-command instructions dressed up as a human check or an error fix
    // The three parts must sit together: a paste step, a place to run it (Win+R, a run box, a terminal) and a human-check or fix-the-error
    // frame within a few lines. "Open PowerShell in the folder" in install notes, or a user's post about a terminal, has no such frame.
    // On a feed of other people's posts the text is theirs, not the page's: it says nothing about the page.
    const run = ownHits(ctx, RE_RUN_CMD).filter(function (h) {
      const w = h.corpus.text.slice(Math.max(h.lo, h.index - 350), Math.min(h.hi, h.end + 350));
      return RE_PASTE_CUE.test(w) && RE_CLICKFIX_FRAME.test(w) && RE_RUN_PLACE.test(w);
    })[0];
    if (run) sign(strong, 'clickfix', sent(run));
    // fake virus alarm with a number to call (tech support scam)
    // An alarm, not a help article: "do not close this window", or a claim with "!"; "if your computer is infected" is advice.
    const alarms = ownHits(ctx, RE_TECH_ALARM).filter(function (h) {
      const q = sent(h).quote;
      return !/^\s*(?:if|when|als|wanneer|si|lorsque|wenn|falls)\b/i.test(q) && (/!/.test(q) || /close|restart|shut|sluit|herstart|fermez|redémarrez|éteignez|schließen|neu starten|ausschalten/i.test(q));
    });
    // said without "!": two different parts of the alarm close together, and a number to call
    const calm = alarms.length ? null : calmAlarm(ctx);
    if (calm) sign(strong, 'alarm', { quote: calm, source: 'page' });
    if (alarms.length) { if (RE_ANY_PHONE.test(ctx.main)) sign(strong, 'alarm', sent(alarms[0])); else sign(medium, 'alarm', sent(alarms[0])); }
    // a recovery phrase asked in a form
    if (seedField) sign(strong, 'seed', evEl(seedField));
    else { const sh = ownHits(ctx, RE_SEED_G)[0]; if (sh && inputs.length >= 6) sign(strong, 'seed', sent(sh)); }
    // secrets on an insecure or look-alike address
    if (secretField && scheme === 'http' && !local) sign(strong, 'insecure', evEl(secretField));
    if (secretField && (host.indexOf('xn--') >= 0 || /[^\x00-\x7f]/.test(host))) sign(strong, 'lookalike', evEl(secretField));
    // a drawn browser window: the login box shows a sign-in address of another site
    if (pwField && host) {
      const re = new RegExp(RE_SHOWN_URL.source, 'gi');
      let m;
      while ((m = re.exec(ctx.main))) {
        const shown = m[1].toLowerCase();
        if (RE_LOGIN_HOST.test(shown) && !sameSite(shown, host)) { sign(strong, 'fakewindow', { quote: m[0], source: 'page' }); break; }
      }
    }
    // device code phishing: "go to <other site> and enter code ABCD-1234"
    const dc = ownHits(ctx, RE_DEVICE_CODE)[0];
    if (dc && host) {
      const target = (dc.m[1] || dc.m[2] || '').toLowerCase().split('/')[0];
      if (target && !sameSite(target, host) && RE_CODE_TOKEN.test(ctx.main)) sign(strong, 'devicecode', sent(dc));
    }
    // a card together with a password, a PIN or a one-time code on the same page
    if (cardField && (pwField || pinField)) sign(strong, 'overask', evEl(pwField || pinField));
    else if (cardField && otpField) sign(medium, 'overask', evEl(otpField));
    // a PIN field worded as the bank's or the card's PIN counts as one sign; a bare "PIN" / "pincode" box (a chat or app lock) is none
    else if (bankPinField) sign(medium, 'overask', evEl(bankPinField));
    // QR code to keep or unlock an account
    const qr = ownHits(ctx, RE_QR_LURE)[0];
    if (qr) sign(medium, 'qr', sent(qr));
    // prize or refund that needs a card
    // money promised to you, on a form that takes a card and its code; a page with something to pay for is a checkout
    const payBtn = ctx.els.some(function (e) { return /^(?:button|link|submit)$/.test(e.role) && RE_PAY_BTN.test(e.text || ''); });
    const codeField = cardField && ctx.els.some(function (e) { return e.role === 'input' && RE_CARD_CODE.test((e.text || '') + ' ' + (e.name || '') + ' ' + (e.autocomplete || '')); });
    if (codeField && !payBtn) {
      const btn = ctx.els.filter(function (e) { return e.role === 'button' && RE_RECEIVE_BTN.test((e.text || '').trim()); })[0];
      const line = firstLine(ctx, RE_CARD_TO_RECEIVE);
      if (line || btn) sign(strong, 'receive', line ? { quote: line, source: 'page' } : evEl(btn));
    }
    // "€1,200 a day with our trading robot", with a sure profit or a deposit to start
    const daily = firstLine(ctx, RE_DAILY_GAIN);
    if (daily && RE_TRADE_W.test(ctx.main) && RE_SURE_GAIN.test(ctx.main)) sign(strong, 'invest', { quote: daily, source: 'page' });
    const prize = ownHits(ctx, RE_PRIZE)[0];
    if (prize && (cardField || pwField)) sign(strong, 'prize', sent(prize)); else if (prize) sign(medium, 'prize', sent(prize));

    // A medium sign counts with a second sign, a deadline or a threat.
    const pushy = ownHits(ctx, RE_DEADLINE).length > 0 || ownHits(ctx, RE_THREAT).length > 0;
    const signs = strong.slice();
    if (medium.length >= 2 || (medium.length && (strong.length || pushy))) medium.forEach(function (s) { signs.push(s); });
    if (!signs.length) return;
    const seen = {};
    const keys = signs.filter(function (s) { if (seen[s.key]) return false; seen[s.key] = 1; return true; });
    const f = add(ctx, 'scam_signs', 3, keys.map(function (s) { return s.ev; }));
    const say = function (l) { return keys.slice(0, 3).map(function (s) { return SIGN[s.key][l]; }).join('; '); };
    f.explain = T('Signs of a fake page: ' + say('en') + '.', 'Tekenen van een valse pagina: ' + say('nl') + '.', 'Signes d\'une fausse page : ' + say('fr') + '.', 'Anzeichen einer gefälschten Seite: ' + say('de') + '.');
    f.signs = keys.map(function (s) { return s.key; });
    const steps = function (l) { return keys.slice(0, 2).map(function (s) { return SIGN_DO[s.key][l]; }).concat([SCAM_AFTER[l]]).join(' '); };
    f.todo = T(steps('en'), steps('nl'), steps('fr'), steps('de'));
  }

  // ---- Secondary signal: the tiny on-device classifier ----------------------------------------------------------
  let tinyApi;   // resolved on first use once it is there in the browser (load order does not matter), at load time in Node
  function getTiny() {
    if (tinyApi !== undefined) return tinyApi;
    tinyApi = null;
    try {
      if (root && root.Veto && root.Veto.tiny && typeof root.Veto.tiny.score === 'function') tinyApi = root.Veto.tiny;
      else if (typeof module === 'object' && module.exports && typeof require === 'function') {
        const mod = require('./veto-tiny.js');
        const t = mod && (mod.tiny || mod);
        if (t && typeof t.score === 'function') tinyApi = t;
      }
    } catch (e) { tinyApi = null; }
    // a page that loads the classifier later: ask again next time instead of doing without it for good
    if (!tinyApi && !(typeof module === 'object' && module.exports)) { tinyApi = undefined; return null; }
    return tinyApi;
  }
  if (typeof module === 'object' && module.exports) getTiny();
  const RE_NOTICE_SHAPE = R('\\b\\d{1,3} ?(?:hours?|hrs?|days?|uur|uren|dagen|heures?|jours?) (?:before|in advance|prior|vóór|voor(?:af|aleer)?|op voorhand|avant|à l\'avance)\\b', 'i');
  function nearCancel(ctx, t) {
    const i = ctx.main.indexOf(t);
    return i >= 0 && RE_CANCEL_WORD.test(ctx.main.slice(Math.max(0, i - 60), i));
  }
  // A plain no is no finding, whatever the model thinks of its words: "Nein, danke", "Non, merci beaucoup", "Not now, thanks" hold
  // nothing but no, thanks and later; "Nee, ik ben geen klant", "No, continue as a guest" state a fact or a next step. Only when no
  // good thing is named that the person would be giving up ("No, I don't need to save money").
  const W_NO = "(?:no|nah|nope|not|now|nee|neen|nu|niet|non|pas|maintenant|nein|nö|nicht|jetzt|thanks?|thx|you|very|much|so|a|lot|many|bedankt|dank|je|jij|u|wel|hoor|heel|erg|merci|beaucoup|bien|danke|dankeschön|vielen|schön|sehr|later|maybe|perhaps|another|time|again|misschien|straks|andere|keer|liever|plus|tard|peut-être|une|autre|fois|vielleicht|später|lieber|ein|anderes|mal|skip|this|step|for|overslaan|deze|stap|passer|cette|étape|überspringen|diesen|schritt|close|sluiten|fermer|schließen)";
  const RE_ONLY_NO = R('^(?:' + W_NO + '(?:[\\s,.!;:–-]+|$))+$', 'i');
  const RE_FACT_NO = R('^(?:no|nah|nope|nee|neen|non|nein|nö)(?: ?(?:thanks|thank you|bedankt|dank je|merci|danke))?[,.!;:\\s–-]+(?:i\'m not|i am not|i don\'t (?:have|need|use|own)|i do not (?:have|need|use|own)|i have no|we don\'t|ik ben (?:nog )?(?:geen|niet)|ik heb (?:nog )?(?:geen|niet)|ik gebruik geen|wij hebben geen|je ne suis pas|je n\'ai (?:pas|aucune?)|je n\'utilise pas|ich bin (?:noch )?(?:kein\\w*|nicht)|ich habe (?:noch )?kein\\w*|ich brauche (?:kein\\w*|nicht)|ich nutze kein\\w*|(?:continue|proceed|go on|go back|delete|remove|verder|doorgaan|ga (?:verder|door|terug)|wis|verwijder|continuer|poursuivre|retour|supprimer|effacer|weiter|zurück|fortfahren|lösch\\w*|meine daten)(?![a-zà-ÿ]))', 'i');
  const RE_GOOD_THING = R('(?<![a-zà-ÿ])(?:money|cash|sav(?:e|ing|ings)|discounts?|deals?|offers?|bargains?|cheap\\w*|price|better|smart\\w*|safe\\w*|protect\\w*|secur\\w*|health\\w*|free|fun|success\\w*|win|miss|care|geld|bespar\\w*|korting\\w*|voordeel|voordelen|aanbieding\\w*|goedkop\\w*|prijs|beter|slim\\w*|veilig\\w*|bescherm\\w*|gezond\\w*|gratis|plezier|winnen|missen|mis|argent|économis\\w*|réductions?|remises?|promos?|offres?|affaires?|cher|prix|mieux|malin\\w*|sécurité|protég\\w*|protection|santé|gratuit\\w*|avantages?|gagner|rater|spar\\w*|rabatt\\w*|angebote?\\w*|günstig\\w*|preis\\w*|besser\\w*|klug\\w*|schlau\\w*|sicher\\w*|schutz|schütz\\w*|gesund\\w*|kostenlos\\w*|vorteil\\w*|gewinn\\w*|verpass\\w*)(?![a-zà-ÿ])', 'i');
  function plainNo(t) { return RE_ONLY_NO.test(t) || (RE_FACT_NO.test(t) && !RE_GOOD_THING.test(t)); }
  const TINY_MAP = { urgency: 'fake_urgency', scarcity: 'false_scarcity', confirmshaming: 'confirmshaming' };
  function tinyPass(ctx) {
    const tiny = getTiny();
    if (!tiny) return;
    if (root && root.Veto && root.Veto.tiny && root.Veto.tiny !== tiny && typeof root.Veto.tiny.score === 'function') tinyApi = root.Veto.tiny;
    const flagged = {};
    ctx.findings.forEach(function (f) { f.elementIds.forEach(function (id) { flagged[id] = true; }); });
    let calls = 0;
    for (let i = 0; i < ctx.els.length && calls < 24; i++) {
      const el = ctx.els[i];
      if (flagged[el.id] || el.layer > 2) continue;
      const t = el.text;
      if (t.length < 10 || t.length > 140) continue;
      // Only wording that already has the shape of pressure is worth a model call:
      // a decline option, or a short line with a number or an exclamation mark.
      const declineShaped = (el.role === 'button' || el.role === 'link') && RE_DECLINE_START.test(t);
      const loud = (el.role === 'text' || el.role === 'timer') && /\d|!/.test(t) && !RE_PRICE_1.test(t) && t.length <= 90;
      if (!declineShaped && !loud) continue;
      if (declineShaped && plainNo(t)) continue;
      // A notice period ("cancel anytime 24 hours before", split over two lines by a screenshot reader) is a rule
      // about leaving, not pressure to buy.
      if (!declineShaped && (RE_NOTICE_SHAPE.test(t) || nearCancel(ctx, t))) continue;
      calls++;
      let r;
      try { r = tiny.score(t); } catch (e) { return; }
      if (!r || !(r.p >= 0.9)) continue;
      const code = TINY_MAP[r.label];
      if (!code) continue;
      if (code === 'confirmshaming' && !declineShaped) continue;
      if (code !== 'confirmshaming' && !loud) continue;
      if (code !== 'confirmshaming' && !commerceContext(ctx, el, t)) continue;   // pressure only where something is being sold
      // A plain stock count ("131 available") is information. Scarcity needs a small number or a word like "only".
      if (code === 'false_scarcity') {
        const n = /\d+/.exec(t);
        if (!(n && Number(n[0]) <= 20) && !/only|just|last|almost|nog maar|slechts|laatste|bijna|plus que|seulement|derni|presque|nur noch|fast/i.test(t)) continue;
      }
      const f = add(ctx, code, 1, evEl(el), null, 'tiny');
      f.tiny = { label: r.label, p: Math.round(r.p * 1000) / 1000 };
    }
  }

  // ---- P8, score, decision ------------------------------------------------------------------------------------
  function findCommit(ctx) {
    let best = null;
    for (let i = 0; i < ctx.els.length; i++) {
      const el = ctx.els[i];
      if (el.layer > 1 || (el.role !== 'button' && el.role !== 'link')) continue;
      if (el.group === 'consent' || el.group === 'nav' || el.group === 'cancel') continue;
      const hit = el.group === 'pay' || el.group === 'cta' || (el.text.length <= 60 && isCommitText(el.text));
      if (hit && (!best || (el.prominence || 0) > (best.prominence || 0))) best = el;
    }
    return best;
  }

  const MINOR_PAUSE_SECONDS = 20;
  function stackAndDecide(ctx, trueCost) {
    const minor = !!(ctx.opts.context && ctx.opts.context.minor);
    const commit = findCommit(ctx);
    RE_PRICE.lastIndex = 0;
    const moneyMoment = !!commit || RE_PRICE.test(ctx.main) || ctx.els.some(function (e) { return e.role === 'input' && RE_CARD_FIELD.test(e.text); });
    const members = ctx.findings.filter(function (f) { return PRESSURE_CODES[f.code]; });

    // Several tricks at once is a summary of the page, not one more trick: it has no quote of its own and is not
    // counted. It points at the commit control it surrounds and names the tricks it is made of.
    let stacked = null;
    if (members.length >= 2 && moneyMoment) {
      const stakes = {};
      members.forEach(function (m) { stakes[m.stake] = true; });
      const c = CODES.stacked_pressure;
      stacked = {
        pattern: 'P8', codes: members.map(function (m) { return m.code; }),
        stake: stakes.safety ? 'safety' : stakes.money || Object.keys(stakes).length > 1 ? 'money' : members[0].stake,
        elementIds: commit ? [commit.id] : [],
        title: c.title, explain: c.explain, ask: c.ask
      };
    }

    // Pressure points: severity weight per finding (safety findings count one and a half times), a weight per truth
    // gap, and a bonus when tricks are stacked at the commit moment. The score is those points on a 0..100 scale that
    // only approaches 100, so pages stay distinguishable: 50 points ~ 28, 100 ~ 49, 150 ~ 63, 200 ~ 74.
    let points = 0;
    const stakeSet = {};
    let safety = false, secrecy = false;
    ctx.findings.forEach(function (f) {
      points += SEV_WEIGHT[f.severity] * (f.stake === 'safety' ? 1.5 : 1);
      stakeSet[f.stake] = true;
      if (f.stake === 'safety' && f.severity >= 2) safety = true;
      if (f.code === 'secrecy_request') secrecy = true;
    });
    points += ctx.gaps.length * 14;
    if (stacked) points += 20;
    if (ctx.gaps.length) stakeSet.money = true;
    points = Math.round(points);
    const score = Math.round(100 * (1 - Math.exp(-points / 150)));
    const any = ctx.findings.length + ctx.gaps.length > 0;
    const level = !any ? 'clear' : (safety || stacked || points >= 40) ? 'high' : 'caution';
    const order = ['money', 'data', 'safety', 'attention'];
    const stakes = order.filter(function (s) { return stakeSet[s]; });

    const decision = { action: 'allow', pauseSeconds: 0, reasons: [], help: [] };
    if (any) {
      decision.action = 'flag';
      if (safety) {
        decision.action = 'pause'; decision.pauseSeconds = 60;
        decision.reasons.push(secrecy && !ctx.byCode.payment_pressure && !ctx.byCode.impersonation && !ctx.byCode.scam_signs ? REASONS.secrecy
          : ctx.byCode.scam_signs && !ctx.byCode.payment_pressure && !ctx.byCode.impersonation ? REASONS.scam : REASONS.safety);
        if (secrecy && decision.reasons[0] !== REASONS.secrecy) decision.reasons.push(REASONS.secrecy);
      }
      if (stacked) {
        const memberStakes = {};
        members.forEach(function (f) { memberStakes[f.stake] = true; });
        const moneyOnly = Object.keys(memberStakes).length === 1 && memberStakes.money;
        const secs = moneyOnly && !minor ? 30 : 60;
        decision.action = 'pause';
        decision.pauseSeconds = Math.max(decision.pauseSeconds, secs);
        decision.reasons.push(REASONS.stacked);
      }
      // Under 16: one pressure trick at a paying moment, or game money that leaves a remainder, is enough to pause.
      if (minor && decision.action !== 'pause' && moneyMoment) {
        const pressured = ctx.findings.some(function (f) { return PRESSURE_CODES[f.code] && f.severity >= 2; });
        if (pressured || ctx.byCode.odd_bundles || ctx.byCode.preticked_addon) { decision.action = 'pause'; decision.pauseSeconds = 30; }
      }
      if (minor && decision.action === 'pause') {
        decision.reasons.push(REASONS.minor);
        decision.pauseSeconds = Math.min(decision.pauseSeconds, MINOR_PAUSE_SECONDS);   // under 16: a short pause (the sensor and pages read this number)
      }
      if (ctx.gaps.length) decision.reasons.push(REASONS.gaps);
      if (!decision.reasons.length) decision.reasons.push(REASONS.flag);
      decision.help = helpFor(ctx, { minor: minor, safety: safety, secrecy: secrecy, money: !!stakeSet.money, attention: !!stakeSet.attention, data: !!stakeSet.data });
      decision.report = reportFor(ctx);
      decision.country = countryOf(ctx) || null;
    }
    void trueCost;
    return { pressure: { score: score, outOf: 100, points: points, level: level, stacked: !!stacked, stakes: stakes }, decision: decision, stacked: stacked };
  }

  // Which country's help to show. Read on the device only: the time zone the device is set to, then the region of
  // the browser language. No location permission, no GPS, nothing sent. The person can override it (context.country).
  const TZ_COUNTRY = {
    'Europe/Vienna': 'AT', 'Europe/Brussels': 'BE', 'Europe/Sofia': 'BG', 'Europe/Zagreb': 'HR', 'Asia/Nicosia': 'CY', 'Asia/Famagusta': 'CY', 'Europe/Nicosia': 'CY',
    'Europe/Prague': 'CZ', 'Europe/Copenhagen': 'DK', 'Europe/Tallinn': 'EE', 'Europe/Helsinki': 'FI', 'Europe/Mariehamn': 'FI', 'Europe/Paris': 'FR',
    'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE', 'Europe/Athens': 'GR', 'Europe/Budapest': 'HU', 'Europe/Dublin': 'IE', 'Europe/Rome': 'IT',
    'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT', 'Europe/Luxembourg': 'LU', 'Europe/Malta': 'MT', 'Europe/Amsterdam': 'NL', 'Europe/Warsaw': 'PL',
    'Europe/Lisbon': 'PT', 'Atlantic/Azores': 'PT', 'Atlantic/Madeira': 'PT', 'Europe/Bucharest': 'RO', 'Europe/Bratislava': 'SK', 'Europe/Ljubljana': 'SI',
    'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Africa/Ceuta': 'ES', 'Europe/Stockholm': 'SE', 'Europe/London': 'GB', 'Europe/Zurich': 'CH',
    'Europe/Oslo': 'NO', 'Atlantic/Reykjavik': 'IS', 'Europe/Vaduz': 'LI'
  };
  // Winter offset from UTC per country: a language region is only believed when the clock fits it.
  const STD_OFFSET = { GB: 0, IE: 0, PT: 0, IS: 0, FI: 2, EE: 2, LV: 2, LT: 2, BG: 2, RO: 2, GR: 2, CY: 2 };
  // Windows names one city for a whole zone when it does not know the country. Per such name, the countries that share it
  // (Windows' own zone list); there the browser language decides. Any other zone name ("Europe/Brussels") names one country.
  const WIN_ZONE = { 'Europe/Paris': 'FR BE ES DK', 'Europe/Berlin': 'DE NL AT CH IT SE NO LU LI MT', 'Europe/Warsaw': 'PL HR', 'Europe/Budapest': 'HU CZ SK SI',
    'Europe/Kiev': 'FI EE LV LT BG', 'Europe/Kyiv': 'FI EE LV LT BG', 'Europe/London': 'GB IE PT', 'Europe/Bucharest': 'RO GR CY' };
  const LANG_HOME = { da: 'DK', sv: 'SE', nb: 'NO', nn: 'NO', no: 'NO', fi: 'FI', et: 'EE', lv: 'LV', lt: 'LT', pl: 'PL', cs: 'CZ', sk: 'SK', sl: 'SI', hr: 'HR', hu: 'HU',
    ro: 'RO', bg: 'BG', el: 'GR', pt: 'PT', it: 'IT', es: 'ES', ca: 'ES', eu: 'ES', gl: 'ES', is: 'IS', mt: 'MT', ga: 'IE', lb: 'LU', de: 'DE', fr: 'FR' };
  function stdOffset(c) { return c in STD_OFFSET ? STD_OFFSET[c] : 1; }
  function deviceCountry() {
    try {
      const known = {};
      Object.keys(TZ_COUNTRY).forEach(function (k) { known[TZ_COUNTRY[k]] = 1; });
      const nav = root && root.navigator;
      const langs = nav ? (nav.languages && nav.languages.length ? nav.languages : [nav.language || '']) : [];
      const region = function (l) { const m = /^[a-z]{2,3}-([A-Z]{2})\b/.exec(String(l)); return m && known[m[1]] ? m[1] : ''; };
      const tz = root && root.Intl && root.Intl.DateTimeFormat ? root.Intl.DateTimeFormat().resolvedOptions().timeZone : '';
      // 1. A zone that names one country. A French Chrome in Brussels says "fr-FR" by default: the clock knows better.
      if (tz && TZ_COUNTRY[tz] && !WIN_ZONE[tz]) return TZ_COUNTRY[tz];
      // 2. A zone several countries share: the first browser language whose region, or whose home country, is one of them.
      if (WIN_ZONE[tz]) {
        const group = WIN_ZONE[tz].split(' ');
        for (let i = 0; i < langs.length; i++) { const r = region(langs[i]); if (r && group.indexOf(r) >= 0) return r; }
        for (let i = 0; i < langs.length; i++) {
          const b = String(langs[i]).slice(0, 2).toLowerCase();
          const home = b === 'nl' ? (tz === 'Europe/Paris' ? 'BE' : 'NL') : LANG_HOME[b];
          if (home && group.indexOf(home) >= 0) return home;
        }
        return TZ_COUNTRY[tz] || '';
      }
      // 3. No usable zone: a language region that fits the clock.
      const winter = -new Date(2026, 0, 15).getTimezoneOffset() / 60;
      if (!tz) for (let i = 0; i < langs.length; i++) { const r = region(langs[i]); if (r && stdOffset(r) === winter) return r; }
    } catch (e) { /* no Intl or navigator: fall through */ }
    return '';
  }
  let hostCountry = '';
  function setCountry(c) { hostCountry = typeof c === 'string' && /^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : ''; }
  function countryOf(ctx) {
    const c = ctx.opts.context && ctx.opts.context.country;
    if (typeof c === 'string' && /^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
    if (hostCountry) return hostCountry;
    return root && root.document ? deviceCountry() : '';
  }

  // Where to report a scam, per country: the national service, checked on official pages on 13 December 2026.
  // contact is the quickest way in (an address, a number or the site); note says what to send or call.
  const SCAM_NOTE = {
    mail: T('Forward the suspicious message or link to this address.', 'Stuur het verdachte bericht of de link door naar dit adres.', 'Transférez le message ou le lien suspect à cette adresse.', 'Leite die verdächtige Nachricht oder den Link an diese Adresse weiter.'),
    form: T('Report the page or message with the form on this site.', 'Meld de pagina of het bericht via het formulier op deze site.', 'Signalez la page ou le message avec le formulaire de ce site.', 'Melde die Seite oder Nachricht mit dem Formular auf dieser Seite.'),
    call: T('Call this number to report it or get advice.', 'Bel dit nummer om het te melden of advies te krijgen.', 'Appelez ce numéro pour le signaler ou demander conseil.', 'Ruf diese Nummer an, um es zu melden oder Rat zu holen.'),
    police: T('Report it to the police here, above all if you lost money.', 'Doe hier aangifte bij de politie, zeker als je geld kwijt bent.', 'Portez plainte ici auprès de la police, surtout si vous avez perdu de l’argent.', 'Erstatte hier Anzeige bei der Polizei, vor allem wenn du Geld verloren hast.')
  };
  function scamDesk(c, name, contact, url, how) { return { id: 'report_' + c.toLowerCase(), role: 'report', country: c, name: name, contact: contact, url: url, note: SCAM_NOTE[how] }; }
  const SCAM_DESK = {
    AT: scamDesk('AT', 'Bundeskriminalamt: Meldestelle Cybercrime', 'against-cybercrime@bmi.gv.at', 'https://www.bundeskriminalamt.at/602/', 'mail'),
    BE: scamDesk('BE', 'Safeonweb', 'suspicious@safeonweb.be', 'https://safeonweb.be', 'mail'),
    BG: scamDesk('BG', 'ГДБОП: Киберпрестъпност', 'report.gdbop.bg', 'https://report.gdbop.bg', 'form'),
    HR: scamDesk('HR', 'Nacionalni CERT', 'incident@cert.hr', 'https://www.cert.hr/prijava-incidenta/', 'mail'),
    CY: scamDesk('CY', 'CyberAlert.CY (Αστυνομία Κύπρου)', 'cybercrime@police.gov.cy', 'https://www.cyberalert.cy/', 'mail'),
    CZ: scamDesk('CZ', 'Policie ČR: Kyberkriminalita', 'policie.gov.cz', 'https://policie.gov.cz/kyberkriminalita/podvodne-sms-zpravy', 'police'),
    DK: scamDesk('DK', 'Politi: Anmeld svindel på nettet', 'politi.dk', 'https://politi.dk/digital-kriminalitet/anmeld-oekonomisk-svindel-paa-nettet-og-digital-kriminalitet', 'police'),
    EE: scamDesk('EE', 'CERT-EE', 'cert@cert.ee', 'https://raport.cert.ee/', 'mail'),
    FI: scamDesk('FI', 'Kyberturvallisuuskeskus', 'kyberturvallisuuskeskus.fi', 'https://www.kyberturvallisuuskeskus.fi/fi/ilmoita', 'form'),
    FR: scamDesk('FR', 'Cybermalveillance.gouv.fr', 'cybermalveillance.gouv.fr', 'https://www.cybermalveillance.gouv.fr/', 'form'),
    DE: scamDesk('DE', 'Onlinewache der Polizei', 'onlinewache.polizei.de', 'https://portal.onlinewache.polizei.de/de/', 'police'),
    GR: scamDesk('GR', 'Δίωξη Ηλεκτρονικού Εγκλήματος', '11188', 'https://www.cyberalert.gr/', 'call'),
    HU: scamDesk('HU', 'Nemzeti Kibervédelmi Intézet', 'csirt@nki.gov.hu', 'https://incidens.nki.gov.hu', 'mail'),
    IE: scamDesk('IE', 'An Garda Síochána: Fraud', 'garda.ie', 'https://www.garda.ie/en/crime/fraud/', 'police'),
    IT: scamDesk('IT', 'Polizia Postale', 'commissariatodips.it', 'https://www.commissariatodips.it/segnalazioni/segnala-online/index.html', 'form'),
    LV: scamDesk('LV', 'CERT.LV', 'cert@cert.lv', 'https://cert.lv/en/incidents', 'mail'),
    LT: scamDesk('LT', 'NKSC', 'cert@nksc.lt', 'https://www.nksc.lt/pranesti.html', 'mail'),
    LU: scamDesk('LU', 'CIRCL', 'circl.lu', 'https://www.circl.lu/report/', 'form'),
    MT: scamDesk('MT', 'Malta Police: Cyber Crime Unit', 'computer.crime@gov.mt', 'https://pulizija.gov.mt/', 'mail'),
    NL: scamDesk('NL', 'Politie', '0900 8844', 'https://www.politie.nl/informatie/ik-wil-aangifte-doen-van-phishing.html', 'police'),
    PL: scamDesk('PL', 'CERT Polska', 'incydent.cert.pl', 'https://incydent.cert.pl/', 'form'),
    PT: scamDesk('PT', 'CERT.PT', 'cert@cert.pt', 'https://www.cncs.gov.pt/', 'mail'),
    RO: scamDesk('RO', 'DNSC', '1911', 'https://pnrisc.dnsc.ro/', 'call'),
    SK: scamDesk('SK', 'SK-CERT', 'sk-cert.sk', 'https://www.sk-cert.sk/en/tips-and-tricks/report-an-incident/index.html', 'form'),
    SI: scamDesk('SI', 'SI-CERT', 'cert@cert.si', 'https://www.cert.si/prijava-incidenta/', 'mail'),
    ES: scamDesk('ES', 'INCIBE', '017', 'https://www.incibe.es/linea-de-ayuda-en-ciberseguridad', 'call'),
    SE: scamDesk('SE', 'Polisen', '114 14', 'https://polisen.se/utsatt-for-brott/polisanmalan/bedragerier/bedragerier/natfiske-phishing/', 'call'),
    GB: scamDesk('GB', 'NCSC', 'report@phishing.gov.uk', 'https://www.ncsc.gov.uk/collection/phishing-scams', 'mail'),
    CH: scamDesk('CH', 'BACS / antiphishing.ch', 'reports@antiphishing.ch', 'https://www.report.ncsc.admin.ch/de/', 'mail'),
    NO: scamDesk('NO', 'Politiet', '02800', 'https://anmeldelse.politiet.no/', 'police'),
    IS: scamDesk('IS', 'CERT-IS', 'cert@cert.is', 'https://island.is/tilkynna-oryggisatvik-til-cert-is', 'mail')
  };
  // Europe-wide lines for every country, and the fallback when the country is not known.
  const EU_HELP = {
    csirt: { id: 'csirt', role: 'report', name: T('Your national cybersecurity centre', 'Het nationale cyberveiligheidscentrum', 'Votre centre national de cybersécurité', 'Das nationale Cybersicherheitszentrum deines Landes'), contact: 'csirtsnetwork.eu', url: 'https://csirtsnetwork.eu/',
      note: T('Find your country’s team on this EU list and report the page there.', 'Zoek het team van je land op deze EU-lijst en meld de pagina daar.', 'Trouvez l’équipe de votre pays sur cette liste de l’UE et signalez-y la page.', 'Such das Team deines Landes auf dieser EU-Liste und melde die Seite dort.') },
    ecc: { id: 'ecc', role: 'consumer', name: T('European Consumer Centre', 'Europees Consumentencentrum', 'Centre européen des consommateurs', 'Europäisches Verbraucherzentrum'), contact: 'eccnet.eu', url: 'https://www.eccnet.eu',
      note: T('Free help with a shop that misled you, also when it is in another EU country.', 'Gratis hulp bij een winkel die je misleidde, ook als die in een ander EU-land zit.', 'Aide gratuite face à un vendeur trompeur, même dans un autre pays de l’UE.', 'Kostenlose Hilfe bei einem Shop, der dich getäuscht hat, auch wenn er in einem anderen EU-Land sitzt.') },
    emergency: { id: 'emergency', role: 'emergency', name: T('Emergency number', 'Noodnummer', 'Numéro d’urgence', 'Notruf'), contact: '112', url: 'https://digital-strategy.ec.europa.eu/en/policies/112',
      note: T('In danger right now? Call 112, free everywhere in Europe.', 'Nu in gevaar? Bel 112, gratis overal in Europa.', 'En danger maintenant ? Appelez le 112, gratuit partout en Europe.', 'Jetzt in Gefahr? Ruf die 112 an, in ganz Europa kostenlos.') }
  };
  // EU and EEA countries the European Consumer Centres cover
  const ECC_COUNTRIES = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS NO'.split(' ');
  function withRole(h, role) { const o = {}; Object.keys(h).forEach(function (k) { o[k] = h[k]; }); o.role = role; return o; }
  // Where to report an unfair practice (the card's "Report it" link): Belgium's ConsumerConnect, elsewhere in the EU
  // the European Consumer Centres; none when Veto does not know a fitting service.
  /** The language help resources are named in: the person's chosen language when the caller passes it (context.lang, 'en' | 'nl' | 'fr' | 'de'),
      only then the page's language. A page in one language must not choose which national helplines a person in another sees. */
  function helpLang(ctx) {
    const given = String((ctx.opts.context && ctx.opts.context.lang) || '').slice(0, 2).toLowerCase();
    return given === 'en' || given === 'nl' || given === 'fr' || given === 'de' ? given : ctx.lang || 'en';
  }
  function reportFor(ctx) {
    const c = countryOf(ctx);
    if (c === 'BE') return { name: 'ConsumerConnect', url: HELP.consumer.url };
    const lang = helpLang(ctx);
    if (!c || ECC_COUNTRIES.indexOf(c) >= 0) return { name: EU_HELP.ecc.name[lang] || EU_HELP.ecc.name.en, url: EU_HELP.ecc.url };
    return null;
  }

  // Help routed by what is at stake, for the person's country (read on the device, or chosen in the settings).
  // A scam goes to the country's scam-report service (or the EU list of national teams). Secrecy, threats and
  // pictures go to Child Focus in Belgium; elsewhere to the country's child line (table above) and 112. A young person also gets
  // a general youth line: Awel / Écoute 103 in Belgium, the country's child line elsewhere. Money tricks go to the consumer service.
  function helpFor(ctx, s) {
    const out = [];
    const c = countryOf(ctx);
    const lang = helpLang(ctx);
    const be = c === 'BE';
    // names come out as plain text in the person's language; notes stay {en, nl, fr} for the cards
    const loc = function (h) { if (!h || typeof h.name !== 'object') return h; const o = withRole(h, h.role); o.name = h.name[lang] || h.name.en; return o; };
    const youth = be ? (lang === 'nl' ? [HELP.awel] : lang === 'fr' ? [HELP.ecoute103] : lang === 'de' ? [HELP.telefonhilfe, HELP.awel, HELP.ecoute103] : [HELP.awel, HELP.ecoute103]).map(function (h) { return withRole(h, 'youth'); }) : [helpline(c, 'child')];
    if (s.secrecy) { if (be) out.push(withRole(HELP.childfocus, 'child')); else { out.push(helpline(c, 'abuse')); out.push(EU_HELP.emergency); } }
    if (s.safety) out.push(be ? withRole(HELP.safeonweb, 'report') : (SCAM_DESK[c] || EU_HELP.csirt));
    if (s.minor) youth.forEach(function (h) { if (out.indexOf(h) < 0) out.push(h); });
    if (s.safety || (s.minor && (s.money || s.attention || s.data))) {
      if (be) out.push(withRole(HELP.consumer, 'consumer'));
      else if (!c || ECC_COUNTRIES.indexOf(c) >= 0) out.push(EU_HELP.ecc);
    }
    return out.map(loc);
  }

  // ---- The fine-print X-ray ---------------------------------------------------------------------------------------
  const PERIOD_NAME = [[/^(?:month|mo|maand|mnd|mois|monat|mensuel)/i, 'month'], [/^(?:year|yr|jaar|an|année|jahr|jährlich)/i, 'year'], [/^(?:4|vier) |^(?:four-?week|vierw)/i, '4 weeks'], [/^(?:week|wekelijks|semaine|woche|wöchentlich|hebdomadaire)/i, 'week'], [/^(?:quarter|kwartaal|trimestre|trimestriel|quartal|vierteljährlich|driemaandelijks)/i, 'quarter'], [/^(?:day|dag|jour|tag|täglich|daily|quotid)/i, 'day']];
  const RE_PHONE = R('(?:(?:par )?t[ée]l[ée]phone|tel(?:efoon|ephone)?\\.?|phone|call(?: us)?(?: on| at)?|bel(?: ons)?(?: op)?|appelez(?:-nous)?(?: au)?|nummer|numéro|helpline|klantendienst|klantenservice|service client|telefon(?:nummer)?|tel(?:efon)?\\.|hotline|rufen sie uns an|ruf uns an|rufnummer|servicenummer|servicehotline|kundenservice|kundendienst|anrufen)[:\\s]{1,3}(?:[a-zéäöüß]+\\s){0,3}?((?:\\+\\d{2}[\\s.]?|0)\\d(?:[\\s./-]?\\d){4,18})');
  const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
  gate('email', RE_EMAIL, /[a-z0-9._%+-]@[a-z0-9]/i);
  const RE_FORM = R('contact ?form|contactformulier|formulaire de contact|kontaktformular');

  // Words around an amount that, on a page with nothing to buy, mean it is not an offer's price.
  const RE_LEAD_NOT = R('(?:^|[^a-zà-ÿ])(?:up to|save[sd]?|saving|from|as (?:low|little) as|starting at|under|below|less than|max(?:imum|imaal)?|at most|limited to|not exceed|worth|win|tot|vanaf|bespaar|onder|minder dan|hoogstens|hooguit|jusqu[\'’]?à|dès|à partir de|économisez|moins de|sous|bis zu|ab|sparen?|unter|höchstens|maximal|weniger als|gewinne)\\s*(?:of\\s+|de\\s+)?(?:only\\s+|just\\s+|maar\\s+|seulement\\s+|nur\\s+)?$', 'i');
  const RE_ABOUT_NOT = R('(?:deliver|shipping|postage|verzend|bezorg|lever(?:ing|kosten)|livraison|frais de port|expédition|versand|liefer|salar|salaire|wages?\\b|(?:^|[^a-z])loon|gehalt|(?:^|[^a-z])lohn|rémunération|vacature|gesucht|hiring|liabilit|liable|aansprakelijk|responsabilité|haftung|haftet|damages|boete|\\bfines?\\b|penalt|amende|bußgeld)', 'i');
  const RE_RATE_AFTER = R('^\\s?(?:\\/|per |a |par |pro |je |la )\\s?(?:min(?:ute|uut)?|sms|text)(?![a-zà-ÿ])', 'i');
  const RE_OFFER_CUE = R('(?:^|[^a-zà-ÿ])(?:price|priced|costs?|fare|total|now|only|just|for|buy|order|plan|subscription|membership|ticket|pass|offer|deal|in stock|vat|pay|fee|betaal|betalen|bijdrage|payez|payer|frais|zahle|zahlen|bezahlen|gebühr|prijs|kost|totaal|nu|slechts|voor|koop|bestel|abonnement|lidmaatschap|aanbieding|aanbod|op voorraad|btw|prix|tarif|coûte|maintenant|seulement|pour|achat|acheter|formule|offre|en stock|tva|ttc|preis|kostet|gesamt|jetzt|nur|für|kaufen|bestellen|abo|mitgliedschaft|angebot|auf lager|mwst)(?![a-zà-ÿ])', 'i');
  const RE_PLACEHOLDER_MAIL = /^(?:(?:your|you|jouw|uw|votre|ihre?|deine?)[._-]?(?:name|email|e-mail|mail|naam|nom)?|name|naam|nom|vorname[._-]nachname|voornaam[._-]achternaam|prenom[._-]nom|first[._-]?name(?:[._-]last[._-]?name)?|john[._-]doe|jane[._-]doe|max[._-]mustermann|erika[._-]mustermann|jan[._-]janssens?|user|username)@|@(?:example\.[a-z]+|domain\.[a-z]+|yourdomain\.[a-z]+|(?:uw|jouw)domein\.[a-z]+|votredomaine\.[a-z]+|ihredomain\.[a-z]+)$/i;
  // A heading or a button that is the act of cancelling. A bare "Cancel" / "Annuleren" closes a dialog and "Cancel anytime" is a promise: neither.
  const RE_CANCEL_PAGE = R('^\\s*(?:(?:how (?:do i |to )|hoe (?:kan ik )?|comment |wie (?:kann ich )?)?' +
    '(?:cancel(?:ling)? (?:your |my |the |this )?(?:[\\w-]+ ){0,2}?(?:subscription|membership|contract|plan|account|order|booking|trial)|unsubscribe' +
    '|(?:(?:uw|je|jouw|mijn|het|de|een) )?(?:[\\w-]+ )?(?:abonnement|lidmaatschap|contract|bestelling|account|boeking) (?:opzeggen|annuleren|stopzetten|beëindigen)|opzeggen' +
    '|résili(?:er|ation)(?: (?:mon|votre|l[\'’]|ma|la|le|de) ?[\\wà-ÿ-]+){0,2}|(?:annuler|arrêter) (?:mon |votre |l[\'’]|ma |la )?(?:abonnement|commande|contrat|adhésion|réservation)|se désabonner' +
    '|(?:(?:mein|dein|ihr|den|das|die) )?(?:[a-zäöüß-]+ )?(?:abo|abonnement|vertrag|mitgliedschaft|bestellung|konto) (?:jetzt |online )?(?:kündigen|stornieren|beenden)|(?:jetzt |online )?kündigen|kündigung))' +
    '(?: (?:now|online|nu|maintenant|en ligne|jetzt))?\\s*[?.!]?\\s*$', 'i');

  // ---- introductory prices: what the price becomes, and from when --------------------------------------------------------------
  const RE_STEP_FROM = R('(?:^|[^a-zà-ÿ])(?:from|as of|starting(?: from| in| with)?|vanaf|à partir d[eu]|dès|ab)\\s+(?:the |de |het |le |la |dem |der )?(?:(\\d{1,2})(?:st|nd|rd|th|ère|ème|er|e|de|ste|\\.)?[\\s-]*(?:month|maand|mois|monat)(?![a-zà-ÿ])|(?:month|maand|mois|monat) (\\d{1,2})(?!\\d))', 'i');
  const RE_STEP_FROM_YEAR = R('(?:^|[^a-zà-ÿ])(?:from|as of|vanaf|à partir d[eu]|dès|ab)\\s+(?:the |de |het |la |dem )?(?:(second|2nd|2e|2de|tweede|deuxième|2ème|zweiten|2\\.)|(third|3rd|3e|3de|derde|troisième|3ème|dritten|3\\.)) ?(?:year|jaar|année|jahr)(?![a-zà-ÿ])', 'i');
  const RE_STEP_AFTER = R('(?:^|[^a-zà-ÿ])(?:after|na|après|au bout de|nach)\\s+(?:the |de |les |den |die )?(?:(?:first|eerste|premiers|ersten) )?(\\d{1,2})\\s*(?:(?:first|eerste|premiers|ersten) )?(?:(months?|maand(?:en)?|mois|monat(?:en|e)?)|(years?|jaar|jaren|ans?|jahren?|jahre))(?![a-zà-ÿ])', 'i');
  const RE_STEP_FIRST = R('(?:^|[^a-zà-ÿ])(?:(?:first|eerste|erste[nr]?) (?:(\\d{1,2}) )?(?:(months?|maand(?:en)?|monat(?:e|en)?)|(year|jaar|jahr))|(?:(\\d{1,2}) )?premi(?:er|ers|ère|ères) (?:(mois)|(an|année))|(\\d{1,2}) premiers (mois)|(?:for|voor|pendant|pour|für|during|gedurende) (\\d{1,2}) ?(months?|maand(?:en)?|mois|monat(?:e|en)?))(?![a-zà-ÿ])', 'i');
  const RE_STEP_WORD = R('(?:^|[^a-zà-ÿ])(?:then|afterwards|after that|thereafter|from then on|daarna|vervolgens|nadien|hierna|ensuite|puis|après|danach|anschließend|dann|später|(?:goes up|rises|increases|renews) (?:to|at)|wordt|stijgt naar|passe à|augmente à|steigt auf|(?:regular|normal) price|reguliere prijs|normale prijs|prix (?:normal|habituel)|regulärer preis)(?![a-zà-ÿ])', 'i');
  // the words right in front of (or behind) an amount that say what it is for: a fee or a discount is no later price
  const RE_STEP_NOT = R('(?:fee|set-?up|activation|activatie|deposit|joining|kosten|frais|gebühr|borg|inschrijf|aansluit|delivery|shipping|verzend|livraison|versand|save|bespaar|korting|discount|rabatt|remise|réduction|extra|add-?on|option|upgrade|donat|you (?:can|may)|kun(?:t)? (?:je|u)|je kunt|u kunt|vous pouvez|du kannst|sie können)', 'i');
  const RE_CHANGE_CUE = R('(?:^|[^a-zà-ÿ])(?:later|promo[a-zà-ÿ]*|actie[a-zà-ÿ]*|korting[a-z]*|introdu[a-zà-ÿ]*|temporar[a-z]*|tijdelijk[a-z]*|temporair[a-z]*|vorübergehend|first|eerste|premi(?:er|ère)s?|erste[nr]?|after|na|après|nach|from|vanaf|à partir|dès|ab|until|t/m|tot|jusqu[\'’]?[a-zà-ÿ]*|bis|normally|normaal|normalement|normalerweise|regular|regulär[a-z]*|rises?|increases?|changes?|stijgt|verandert|augmente|change|steigt|ändert)(?![a-zà-ÿ])', 'i');
  const RE_SENTENCE_END = /[.!?]\s+(?!Monat|Jahr)(?=\p{Lu}|[€$£])/u;   // "ab dem 10. Monat" is one sentence

  /** Months the words say pass before the next price: -> a number, or 0 when they do not say. */
  function monthsSaid(s) {
    let m = RE_STEP_FROM.exec(s);
    if (m) return Math.max(0, Number(m[1] || m[2]) - 1);
    m = RE_STEP_FROM_YEAR.exec(s);
    if (m) return m[1] ? 12 : 24;
    m = RE_STEP_AFTER.exec(s);
    if (m) return Number(m[1]) * (m[3] ? 12 : 1);
    m = RE_STEP_FIRST.exec(s);
    if (!m) return 0;
    const n = Number(m[1] || m[4] || m[7] || m[9] || 1);
    return m[3] || m[6] ? n * 12 : n;
  }
  /** The price that follows `main` in the same offer. -> { price, months, after } when the words say it follows, { other: true } when a second
      price of the same period stands there and nothing says what it is, else null. */
  function laterPrice(ctx, main, price, period) {
    const t = main.corpus.text, base = main.end, window = t.slice(base, Math.min(main.hi, base + 260));
    const found = findPrices(window).map(function (p) { return { p: p, at: p.index, end: p.index + p.quote.length }; });
    const bare = /(?:month|maand|mois|monat) \d{1,2} ?[:=] ?(\d{1,4}[.,]\d{2})(?!\d|[.,]\d|\s?[€$£%])/i.exec(window);
    if (bare) { const at = bare.index + bare[0].length - bare[1].length; if (!found.some(function (x) { return at >= x.at && at < x.end; })) found.push({ p: { amount: parseAmount(bare[1]), currency: price.currency }, at: at, end: at + bare[1].length }); }
    found.sort(function (a, b) { return a.at - b.at; });
    const before = t.slice(Math.max(main.lo, main.index - 48), main.index).split(RE_SENTENCE_END).pop();
    const lead = /(?:first|eerste|erste[nr]?|premi(?:er|ers|ère|ères))[^.!?€$£]{0,16}$/i.test(before) ? monthsSaid(before) : 0;
    let from = 0;
    for (let i = 0; i < found.length && i < 4; i++) {
      const x = found[i], gap = window.slice(from, x.at), whole = window.slice(0, x.at);
      if (whole.length > 170) break;
      from = x.end;
      const after = window.slice(x.end, x.end + 48);
      if (x.p.currency !== price.currency || !(x.p.amount > 0) || x.p.negative || crossedOut(ctx, main.corpus, base + x.at, base + x.end)) continue;
      if (RE_STEP_NOT.test(gap.slice(-30)) || RE_STEP_NOT.test(after.slice(0, 14))) continue;
      if (x.p.amount === price.amount) continue;
      const word = RE_STEP_WORD.test(whole.split(RE_SENTENCE_END).pop()) || RE_STEP_WORD.test(gap);
      // "after 12 months you can cancel. ... €25" is no price step: a period said in an earlier sentence counts only with a "then"
      const tailFrom = /^(?:\s?(?:per|a|\/|par|pro)\s?[a-zé]+)?[\s,(]{0,3}(?=(?:from|as of|vanaf|à partir|dès|ab|after|na|après|nach)(?![a-z]))/i.exec(after);
      let months = tailFrom ? monthsSaid(' ' + after.slice(tailFrom[0].length)) : 0;
      if (!months) months = monthsSaid(word ? whole : whole.split(RE_SENTENCE_END).pop()) || lead;
      if (months || word) return { price: x.p, months: months, after: after };
      // a second price of the same period is only "the price changes" when its own sentence speaks of a change: two plans and an add-on do not
      if (period && laterPeriodOf(after) === period && RE_CHANGE_CUE.test(whole.split(RE_SENTENCE_END).pop() + ' ' + after.split(RE_SENTENCE_END)[0])) return { other: true };
    }
    return null;
  }
  /** Fills c.price.value with the steps of an introductory price: what comes first, what follows and after how many months. */
  function priceSteps(ctx, c, firstPeriodHit, notValue) {
    if (!c.price || !c.price.value || c.price.value.atLastStep || c.price.shown) return;
    let v = c.price.value;
    if (v.period === 'firstYear' || (v.then && v.introMonths > 0)) return;
    const hits = pageHits(ctx, RE_PRICE).filter(function (h) { return h.layer <= 1 && notValue(h) && parsePrice(h.quote); });
    const same = function (h, p) { const q = parsePrice(h.quote); return q.amount === p.amount && q.currency === p.currency; };
    let main = firstPeriodHit && same(firstPeriodHit, v) ? firstPeriodHit : hits.filter(function (h) { return same(h, v); })[0];
    // "€1 for the first month, then €12.99 per month" starts at €1: an earlier price with such words is the one you pay first
    for (let i = 0; i < hits.length && i < 12 && main; i++) {
      const h = hits[i];
      if (h.corpus !== main.corpus || h.index >= main.index || main.index - h.end > 120) continue;
      const lead = h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 60)), p = parsePrice(h.quote);
      if (p.amount > 0 && p.currency === v.currency && (RE_INTRO_FIRST.test(lead) || RE_INTRO_BOUNDED.test(lead))) {
        const next = laterPrice(ctx, h, p, null);
        if (next && next.price) {
          main = h;
          c.price = { value: { amount: p.amount, currency: p.currency }, quote: h.quote, source: 'page' };
          v = c.price.value;
          c.recurring = null;
        }
        break;
      }
    }
    if (!main) return;
    const res = laterPrice(ctx, main, { amount: v.amount, currency: v.currency }, v.period);
    if (!res) return;
    if (res.other) { if (!v.then) v.otherPrice = true; return; }
    const said = laterPeriodOf(res.after), unknown = !said && laterPeriodStated(res.after);
    // a price counted in months is paid by the month, even when the page writes the period in front of it or not at all
    if (!v.period && (res.months > 0 || said === 'month')) { v.period = 'month'; c.recurring = { value: 'month', quote: c.price.quote, source: 'page' }; }
    const period = said || (unknown ? null : v.period || null);
    if (!v.period && !period) return;
    if (v.then && !(res.months > 0)) return;
    v.then = { amount: res.price.amount, currency: res.price.currency, period: period };
    if (res.months > 0) v.introMonths = res.months;
  }

  function xray(ctx) {
    const c = { price: null, recurring: null, minTerm: null, cancelPath: null, humanContact: null, notFound: [] };
    const first = function (hits) { for (let i = 0; i < hits.length; i++) if (hits[i].layer === undefined || hits[i].layer <= 1) return hits[i]; return null; };

    // Amounts that are no price (bonus, discount, voucher, saving, shipping threshold, "estimated value"; and, when
    // `old` is set, a crossed-out earlier price), judged from the words just before and just after the amount.
    const noPrice = function (h, old) {
      if (crossedOut(ctx, h.corpus, h.index, h.end)) return true;
      const t = h.corpus.text;
      const before = t.slice(Math.max(h.lo, h.index - 40), h.index), after = t.slice(h.end, Math.min(h.hi, h.end + 40));
      if (RE_NOT_PRICE_BEFORE.test(before.slice(-30)) || RE_NOT_PRICE_BEFORE_2.test(before) || RE_NOT_PRICE_AFTER.test(after)) return true;
      if (RE_THRESHOLD_BEFORE.test(before) && RE_SHIP_THRESHOLD_AFTER.test(after)) return true;
      return !!old && RE_OLD_PRICE_BEFORE.test(before);
    };
    const notValue = function (h) { return !noPrice(h, true); };
    const visible = function (hits) { return hits.filter(function (h) { return h.layer === undefined || h.layer <= 1; }); };
    // Two prices side by side with nothing between ("€49 €39": the old one crossed out) are one offer: keep the lower.
    const collapse = function (hits) {
      const sorted = hits.slice().sort(function (x, y) { return x.corpus === y.corpus ? x.index - y.index : (x.corpus === ctx.pageCorpus ? -1 : 1); });
      const out = [];
      sorted.forEach(function (h) {
        const prev = out[out.length - 1];
        if (prev && prev.corpus === h.corpus && h.index - prev.end <= 6 && /^[\s,;|/·()\-–>→»]*$/.test(h.corpus.text.slice(prev.end, h.index))) {
          const a = parsePrice(prev.quote), b = parsePrice(h.quote);
          if (a && b && b.amount < a.amount) out[out.length - 1] = h;
          return;
        }
        out.push(h);
      });
      return out;
    };
    const priceOf = function (h) { const p = parsePrice(h.quote); return p ? { amount: p.amount, currency: p.currency } : null; };
    let varies = null;   // set when the page sells several things at different prices

    const tot = first(pageHits(ctx, RE_TOTAL).filter(function (h) { return !/[a-z-]$/i.test(h.corpus.text.slice(Math.max(0, h.index - 1), h.index)) && !crossedOut(ctx, h.corpus, h.index, h.end); }));
    // The price a label asks: without what is crossed out in it, and the lower of two side by side.
    const ownPrice = function (el) {
      if (!el.struck) return offerPrice(el.text);
      if (!el.price) return null;
      return findPrices(el.text).filter(function (p) { return Math.abs(p.amount - el.price.amount) < 0.005; }).pop() || null;
    };
    // Is there anything to buy here? A button or link that picks or pays and says so, a total, or a card field.
    const buying = !!tot || ctx.els.some(function (el) {
      if (el.layer > 1) return false;
      if (el.secret === 'card') return true;
      if (el.role === 'input') return RE_CARD_FIELD.test(el.text);
      if ((el.role !== 'button' && el.role !== 'link') || el.group === 'consent' || el.group === 'nav' || el.group === 'cancel' || !el.text || el.text.length > 60) return false;
      return el.group === 'pay' || isCommitText(el.text) || RE_OFFER_BTN.test(el.text) || !!parsePrice(el.text);
    });
    // Without one, an amount is a price only when it is offered: never a delivery fee, "save up to", "from", a rate per minute, a salary or a limit.
    const sentenceBefore = function (h) { return h.corpus.text.slice(Math.max(h.lo, h.index - 90), h.index).split(/[.!?]\s+(?=\S)/).pop(); };
    const sentenceAfter = function (h) { return h.corpus.text.slice(h.end, Math.min(h.hi, h.end + 60)).split(/[.!?](?:\s|$)/)[0]; };
    const offered = function (h) {
      if (buying) return true;
      const before = sentenceBefore(h), after = sentenceAfter(h);
      return !RE_LEAD_NOT.test(before) && !RE_ABOUT_NOT.test(before) && !RE_ABOUT_NOT.test(after) && !RE_RATE_AFTER.test(after);
    };
    // ...and a price with no period also has to sit in an offer: an offer word beside it, or a line of its own under a heading.
    const inOffer = function (h) {
      if (buying) return true;
      const t = h.corpus.text;
      if (RE_OFFER_CUE.test(t.slice(Math.max(h.lo, h.index - 40), h.index)) || RE_OFFER_CUE.test(t.slice(h.end, Math.min(h.hi, h.end + 30)))) return true;
      const lead = t.slice(Math.max(h.lo, h.index - 160), h.index).trim(), rest = t.slice(h.end, Math.min(h.hi, h.end + 40)).trim();
      return (lead === '' || /[.!?:]$/.test(lead) || (ctx.headings || []).some(function (x) { return lead.slice(-x.length) === x; })) && (rest === '' || /^(?:[.!?]|\p{Lu})/u.test(rest));
    };
    const ppHits = collapse(visible(pageHits(ctx, RE_PRICE_PERIOD).filter(notValue))).filter(offered);
    const periodOf = function (h) {
      const raw = h.m[1] || h.m[2] || '';
      let period = raw.toLowerCase();
      for (let i = 0; i < PERIOD_NAME.length; i++) if (PERIOD_NAME[i][0].test(raw)) { period = PERIOD_NAME[i][1]; break; }
      return period;
    };
    // a plan grid: the same period with different amounts. One amount per period (a month and a year price of one plan) is one offer.
    // Prices are compared as money (amount AND currency): €10 and $10 a month are two prices.
    // Two prices of one offer in successive phases ("€3 a month for the first 3 months, then €19 a month") are one offer, not a grid:
    // the later price follows a "then" word in the same sentence.
    const RE_THEN_WORD = R('^[^.!?]{0,60}?\\b(?:then|afterwards|after that|thereafter|from then on|daarna|vervolgens|nadien|hierna|ensuite|puis|après|danach|anschließend|dann|später)\\b', 'i');
    const RE_PHASE_LEN = R('(?:\\bfor\\b|\\bvoor\\b|\\bpendant\\b|\\bpour\\b|\\bfür\\b|\\bgedurende\\b|\\bduring\\b|\\bover\\b)?\\s*(?:the |de |les |die )?(?:first|eerste|premi(?:er|ers|ère|ères)|erste[nr]?)\\s+(?:(\\d{1,2})\\s*)?(months?|maand(?:en)?|mois|monat(?:e|en)?)(?![a-zéäöü])|\\b(?:for|voor|pendant|pour|für|gedurende|during)\\s+(\\d{1,2})\\s*(months?|maand(?:en)?|mois|monat(?:e|en)?)(?![a-zéäöü])|\\b(\\d{1,2})\\s+premi(?:ers|ères?)\\s+(mois)(?![a-zéäöü])', 'i');
    const seen = {};
    let gridVaries = false;
    let phase = null;
    ppHits.forEach(function (h, i) {
      const p = parsePrice(h.quote); if (!p) return;
      const k = periodOf(h);
      if (seen[k] !== undefined && !sameMoney(seen[k], p)) {
        const prevHit = ppHits[i - 1];
        const gap = prevHit && prevHit.corpus === h.corpus ? h.corpus.text.slice(prevHit.end, h.index) : '';
        const earlier = parsePrice(prevHit ? prevHit.quote : '');
        if (!phase && gap && gap.length <= 120 && RE_THEN_WORD.test(gap + ' ') && earlier && earlier.currency === p.currency && periodOf(prevHit) === k) {
          const lm = RE_PHASE_LEN.exec(gap);
          const nStr = lm ? (lm[1] || lm[3] || lm[5]) : null;
          const unitWord = lm ? (lm[2] || lm[4] || lm[6] || '') : '';
          phase = { first: earlier, then: p, period: k, months: lm ? (nStr ? Number(nStr) : (/month|maand|mois|monat/i.test(unitWord) ? 1 : null)) : null, quote: prevHit.quote };
        } else gridVaries = true;
      }
      if (seen[k] === undefined) seen[k] = { amount: p.amount, currency: p.currency };
    });
    // the buttons that pick something to buy, each with the price in its label or the nearest one on the page
    const text = ctx.pageCorpus.text;
    const btns = [];
    let cursor = 0;
    ctx.els.forEach(function (el) {
      if (el.layer > 1 || (el.role !== 'button' && el.role !== 'link') || el.group === 'consent' || el.group === 'nav' || el.group === 'cancel') return;
      if (!el.text || el.text.length > 60 || !(el.group === 'pay' || el.group === 'cta' || isCommitText(el.text) || RE_OFFER_BTN.test(el.text))) return;
      const at = text.indexOf(el.text, cursor);
      if (at >= 0) cursor = at + el.text.length;
      btns.push({ el: el, at: at, end: at + el.text.length, own: ownPrice(el), hit: null });
    });
    // The main call-to-action names its price ("Subscribe for €9.99/month") and no other button names a different one:
    // that is the offer, even when a plan grid sits below it.
    const cta = findCommit(ctx);
    const ctaPrice = cta ? ownPrice(cta) : null;
    const ctaStands = !!ctaPrice && !ctx.els.some(function (el) {
      if (el === cta || el.layer > 1 || (el.role !== 'button' && el.role !== 'link') || el.group === 'consent' || el.group === 'nav' || el.group === 'cancel') return false;
      const p = el.text.length <= 60 ? ownPrice(el) : null;
      return !!p && (p.amount !== ctaPrice.amount || p.currency !== ctaPrice.currency);
    });
    // one button to press is one flow (the tier is picked on the way): the first price stands
    if (ctaStands || btns.length === 1) gridVaries = false;
    const ppFirst = ppHits[0] && parsePrice(ppHits[0].quote) ? ppHits[0] : null;
    if (ppFirst && gridVaries && !tot) {
      varies = { quote: ppFirst.quote, source: 'page' };
      const periods = ppHits.map(periodOf).filter(function (v, i, a) { return a.indexOf(v) === i; });
      if (periods.length === 1) c.recurring = { value: periods[0], quote: ppFirst.quote, source: 'page' };
    } else if (ppFirst && !gridVaries) {
      const p = parsePrice(ppFirst.quote), period = periodOf(ppFirst);
      c.price = { value: { amount: p.amount, currency: p.currency, period: period }, quote: ppFirst.quote, source: 'page' };
      c.recurring = { value: period, quote: ppFirst.quote, source: 'page' };
      // the price you pay now, and the one that follows it (with how long the first lasts, when the page says)
      if (phase && phase.first.amount === p.amount && phase.first.currency === p.currency && phase.period === period) {
        c.price.value.then = { amount: phase.then.amount, currency: phase.then.currency, period: period };
        if (phase.months > 0) c.price.value.introMonths = phase.months;
      } else if (period === 'month') {
        // "€5 a month for the first 6 months" (optionally "then €100 per year"): an introductory phase; the later price keeps its own period.
        // Without a later price the rest of the term is unknown, and the minimum cost says nothing rather than 24 x the intro price.
        const lead = ppFirst.corpus.text.slice(ppFirst.end, Math.min(ppFirst.hi, ppFirst.end + 200));
        const im = RE_INTRO_FIRST.exec(lead) || RE_INTRO_BOUNDED.exec(lead);
        if (im) {
          const bounded = im.length === 4;   // RE_INTRO_BOUNDED: (count)(months)(years)
          const n = bounded ? Number(im[1]) * (im[3] ? 12 : 1) : im[1] || im[4] ? Number(im[1] || im[4]) : 1;
          if (n > 0) {
            c.price.value.introMonths = n;
            const rest = lead.slice(im[0].length), tm2 = RE_THEN_PRICE.exec(rest);
            const later = tm2 ? parsePrice(tm2[0]) : null;
            if (later && later.amount > 0 && later.currency === p.currency) {
              const after = rest.slice(tm2.index + tm2[0].length), lp = laterPeriodOf(after);
              // a later price with a frequency the engine cannot name has no known period; it never takes the introductory one
              c.price.value.then = { amount: later.amount, currency: later.currency, period: lp || (laterPeriodStated(after) ? null : period) };
            }
          }
        }
      }
    }
    const ppSet = !!c.price || !!varies;
    let pageHasPrice = false;
    if (!ppSet) {
      const amounts = collapse(visible(pageHits(ctx, RE_PRICE).filter(notValue)).filter(function (h) { return parsePrice(h.quote); }));
      pageHasPrice = amounts.length > 0;
      const prices = amounts.filter(function (h) { return offered(h) && inOffer(h); });
      btns.forEach(function (b, i) {
        if (b.own || b.at < 0) return;
        const lo = i > 0 && btns[i - 1].at >= 0 ? btns[i - 1].end : 0, hi = i + 1 < btns.length && btns[i + 1].at >= 0 ? btns[i + 1].at : text.length;
        let best = null, bestGap = 121;
        prices.forEach(function (h) {
          if (h.corpus !== ctx.pageCorpus || h.index < lo || h.end > hi) return;
          const gap = h.end <= b.at ? b.at - h.end : h.index >= b.end ? h.index - b.end : 0;
          if (gap < bestGap) { best = h; bestGap = gap; }
        });
        b.hit = best;
      });
      prices.forEach(function (h) { h.p0 = priceOf(h); });
      const priced = btns.filter(function (b) { return b.own || b.hit; }).map(function (b) {
        return { p: b.own ? { amount: b.own.amount, currency: b.own.currency } : priceOf(b.hit), quote: b.own ? b.own.quote : b.hit.quote };
      }).filter(function (x) { return x.p; });
      const distinct = function (list) { return list.filter(function (x, i) { return list.findIndex(function (y) { return y.p.amount === x.p.amount && y.p.currency === x.p.currency; }) === i; }); };
      const dist = distinct(priced);
      const pageDist = distinct(prices.map(function (h) { return { p: priceOf(h), quote: h.quote }; }).filter(function (x) { return x.p; }));
      if (tot) { const p = parsePrice(tot.quote); if (p) c.price = { value: { amount: p.amount, currency: p.currency }, quote: tot.quote, source: 'page' }; }
      // one button to press: the first price on the page is the thing it buys (a cart line, the fare, the product), as long as the button sits among prices
      else if (btns.length === 1 && !ctaPrice && dist.length === 1) c.price = { value: { amount: prices[0].p0.amount, currency: prices[0].p0.currency }, quote: prices[0].quote, source: 'page' };
      else if (dist.length >= 2) varies = { quote: dist[0].quote, source: 'page' };
      else if (ctaPrice) c.price = { value: { amount: ctaPrice.amount, currency: ctaPrice.currency }, quote: ctaPrice.quote, source: 'page' };
      else if (dist.length === 1) c.price = { value: { amount: dist[0].p.amount, currency: dist[0].p.currency }, quote: dist[0].quote, source: 'page' };
      else if (pageDist.length === 1) c.price = { value: { amount: pageDist[0].p.amount, currency: pageDist[0].p.currency }, quote: pageDist[0].quote, source: 'page' };
      else if (pageDist.length >= 2 && btns.length >= 2) varies = { quote: pageDist[0].quote, source: 'page' };
    }
    if (!ppSet) {
      // The price a person really pays is the total at the last step, with the fees that only appear there. When the
      // page has a deeper total ("Te betalen €27,44" behind "Doorgaan"), that is the price; the first total is kept as
      // `shown` so a card can say "shown €23,49, you pay €27,44".
      const deeper = pageHits(ctx, RE_TOTAL).filter(function (h) { return h.layer >= 2 && !/[a-z-]$/i.test(h.corpus.text.slice(Math.max(h.lo, h.index - 1), h.index)); })
        .sort(function (x, y) { return y.layer - x.layer; })[0];
      const dp = deeper ? parsePrice(deeper.quote) : null;
      if (dp && dp.amount > 0 && (!c.price || dp.amount !== c.price.value.amount)) {
        const shown = c.price ? { amount: c.price.value.amount, currency: c.price.value.currency, quote: c.price.quote } : null;
        c.price = { value: { amount: dp.amount, currency: dp.currency, atLastStep: true }, quote: deeper.quote, source: 'page', ref: deeper.el ? deeper.el.id : undefined };
        if (shown) c.price.shown = shown;
        varies = null;
      }
    }
    // An intro price beats a plain price: the low first-year amount, the regular price beside it, the term it needs,
    // and what you really pay today.
    const fy = first(pageHits(ctx, RE_FIRST_YEAR));
    let intro = null;
    // quotes stay verbatim (the self-check drops any that are not): trimmed, never re-spaced
    const clean = function (x) { x = String(x).trim(); return x.indexOf(MASK) >= 0 ? '' : x; };
    if (fy) {
      const t = fy.corpus.text, lo = Math.max(fy.lo, fy.index - 90), hi = Math.min(fy.hi, fy.end + 160);
      const before = t.slice(lo, fy.index), after = t.slice(fy.index, hi);
      const re = new RegExp(RE_PRICE.source, 'gi');
      const found = [];
      // only prices of the same sentence as the "first year" words belong to the offer
      const cut = Math.max(before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '), before.lastIndexOf('\n'));
      let m;
      while ((m = re.exec(before))) {
        if (m.index < cut) continue;
        if (RE_NOT_PRICE_BEFORE.test(before.slice(Math.max(0, m.index - 30), m.index)) || RE_NOT_PRICE_BEFORE_2.test(before.slice(Math.max(0, m.index - 40), m.index))) continue;
        const p = parsePrice(m[0]);
        if (p && p.amount > 0) found.push({ p: p, at: lo + m.index, end: lo + m.index + m[0].length });
      }
      let near = found.slice(-2);
      // two nearby prices in different currencies are not an offer and its regular price: the one next to the words stands alone
      if (near.length === 2 && near[0].p.currency !== near[1].p.currency) near = near.slice(1);
      if (near.length) {
        const low = near.reduce(function (a, b) { return b.p.amount < a.p.amount ? b : a; });
        const high = near.reduce(function (a, b) { return b.p.amount > a.p.amount ? b : a; });
        const tm = RE_INTRO_TERM.exec(after);
        const pt = RE_PAY_TODAY.exec(after);
        const qEnd = Math.min(hi, Math.max(fy.end, tm ? fy.index + tm.index + tm[0].length : 0));
        // "€2.99/month for the first year" is a monthly price for a year, not a first-year total
        const pm = RE_PERIOD_AT.exec(before.slice(low.end - lo));
        const periodRaw = pm ? (pm[1] || pm[2] || '') : '';
        let introPeriod = null;
        for (let i = 0; i < PERIOD_NAME.length && periodRaw; i++) if (PERIOD_NAME[i][0].test(periodRaw)) { introPeriod = PERIOD_NAME[i][1]; break; }
        const todayP = pt ? parsePrice(pt[1] || pt[2]) : null;
        // the regular price said after the words ("... for the first year, then €9.99/month")
        const tpm = RE_THEN_PRICE.exec(after);
        const laterP = tpm ? parsePrice(tpm[0]) : null;
        const laterPeriod = tpm ? laterPeriodOf(after.slice(tpm.index + tpm[0].length)) : null;
        const laterUnknown = !!tpm && !laterPeriod && laterPeriodStated(after.slice(tpm.index + tpm[0].length));
        intro = { later: laterP && laterP.currency === low.p.currency && laterP.amount > 0 ? laterP : null, low: low.p, high: high !== low && high.p.amount > low.p.amount && high.p.currency === low.p.currency ? high.p : null,
          quote: clean(t.slice(near[0].at, qEnd)) || clean(fy.quote), years: tm ? Number(tm[1] || tm[2]) : 0, termQuote: tm ? clean(tm[0]) : '',
          period: introPeriod, laterPeriod: laterPeriod,
          laterUnknown: laterUnknown, today: todayP && todayP.currency === low.p.currency ? todayP : null, todayQuote: pt ? clean(pt[0]) : '' };
      }
    }
    if (intro) {
      varies = null;
      // the billing period stays what the amount is written with: a monthly intro price is billed monthly for the first year
      c.price = { value: { amount: intro.low.amount, currency: intro.low.currency, period: intro.period || 'firstYear' }, quote: intro.quote, source: 'page' };
      if (intro.period) {
        c.price.value.introMonths = 12;
        const thenP = intro.high || intro.later;
        if (thenP) c.price.value.then = { amount: thenP.amount, currency: thenP.currency, period: thenP === intro.later ? (intro.laterPeriod || (intro.laterUnknown ? null : intro.period)) : intro.period };
        c.recurring = { value: intro.period, quote: intro.quote, source: 'page' };
      } else if (!c.recurring || c.recurring.value !== 'month') c.recurring = { value: 'year', quote: intro.quote, source: 'page' };
      // what leaves your account today rides on the price line: "€0.01 for the first year (€45.99 today)"
      if (intro.today && intro.today.amount > intro.low.amount) c.price.value.today = { amount: intro.today.amount, currency: intro.today.currency };
    }
    priceSteps(ctx, c, ppHits[0], notValue);
    const f = ctx.facts, d = ctx.disclosed;
    const src = function (fact) { return fact.inTerms ? 'terms' : 'page'; };
    if (!c.recurring) {
      const ar = (d.auto_renew && d.auto_renew.quote ? d.auto_renew : null) || f.auto_renew[0];
      if (ar) c.recurring = { value: 'auto-renew', quote: ar.quote, source: src(ar) };
    }
    const mt = f.min_term[0] || d.min_term;
    if (mt && mt.value !== null) c.minTerm = { value: mt.value, unit: 'months', quote: mt.quote, source: src(mt) };
    else if (intro && intro.years >= 2) c.minTerm = { value: intro.years * 12, unit: 'months', quote: intro.termQuote, source: 'page' };
    // A per-month headline whose small print bills a longer period in one go: that period is paid for up front.
    const up = (ctx.upfront || [])[0];
    if (up) {
      if (!c.minTerm) c.minTerm = { value: up.months, unit: 'months', quote: up.fact.quote, source: up.fact.inTerms ? 'terms' : 'page', prepaid: true };
      else if (c.minTerm.value === up.months) c.minTerm.prepaid = true;
      if (c.minTerm.prepaid && up.total) c.minTerm.billed = { amount: up.total.amount, currency: up.total.currency };
      // The money leaves the account once per billed period, not every month: "Every month" would contradict "billed upfront for 12 months".
      // A period with no word of its own is left unstated rather than guessed.
      const rec = c.recurring && c.recurring.value;
      if (!rec || rec === 'month' || rec === 'week' || rec === 'day' || rec === '4 weeks' || rec === 'auto-renew') {
        const per = up.months === 12 ? 'year' : up.months === 3 ? 'quarter' : null;
        c.recurring = per ? { value: per, quote: up.fact.quote, source: up.fact.inTerms ? 'terms' : 'page', upfront: true } : null;
      }
    }
    const ch = f.cancel_channel[0] || d.cancel_channel;
    if (ch) c.cancelPath = { value: ch.value, quote: ch.quote, source: src(ch) };
    else {
      const on = pageHits(ctx, RE_ONLINE_CANCEL).concat(termHits(ctx, RE_ONLINE_CANCEL)).filter(function (h) { return !negated(h.corpus.text, h.index, h.end, ctx.lang) && !RE_ONLINE_DENIED.test(h.quote); })[0];
      if (on) c.cancelPath = { value: /e-?mail/i.test(on.quote) ? 'email' : 'online', quote: on.quote, source: on.term ? 'terms' : 'page' };
    }
    // A page headed by a cancel verb, or whose button is one, is itself the way to cancel.
    if (!c.cancelPath && !RE_ONLINE_DENIED.test(ctx.main)) {
      const head = (ctx.headings || []).filter(function (h) { return h.length <= 90 && RE_CANCEL_PAGE.test(h); })[0];
      const btn = head ? null : ctx.els.filter(function (el) { return el.layer <= 1 && el.role === 'button' && el.text.length <= 60 && RE_CANCEL_PAGE.test(el.text); })[0];
      if (head || btn) c.cancelPath = { value: 'online', quote: head || btn.text, source: 'page' };
    }
    const phone = pageHits(ctx, RE_PHONE).concat(termHits(ctx, RE_PHONE))[0];
    if (phone) c.humanContact = { value: 'phone', quote: phone.quote, source: phone.term ? 'terms' : 'page' };
    else {
      const mail = pageHits(ctx, RE_EMAIL).concat(termHits(ctx, RE_EMAIL)).filter(function (h) { return !RE_PLACEHOLDER_MAIL.test(h.quote); })[0];
      const form = mail ? null : pageHits(ctx, RE_FORM)[0];
      if (mail) c.humanContact = { value: 'email', quote: mail.quote, source: mail.term ? 'terms' : 'page' };
      else if (form) c.humanContact = { value: 'form', quote: form.quote, source: 'page' };
      else if (ctx.byCode.contact_gated) { const e = ctx.byCode.contact_gated.evidence[0]; c.humanContact = { value: 'login required', quote: e.quote, source: e.source }; }
    }
    // Several things at different prices: no single price, and that is not "missing". A page with prices but nothing
    // to buy (a home or category page) has no price either, and "not stated" would be wrong there too.
    if (varies) c.priceVaries = varies;
    ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].forEach(function (k) { if (!c[k] && !(k === 'price' && (varies || pageHasPrice))) c.notFound.push(k); });
    // Two more lines a person should see before paying, set only when the page or its terms say them:
    // when a free trial turns paid, and the fee for leaving (with the date it starts, when one is given).
    const withQuote = function (list) { return list.filter(function (x) { return x && x.quote; }); };
    let trials = withQuote([d.free_trial_converts].concat(f.free_trial_converts));
    // "Je proefperiode eindigt op 12 januari 2027" or "30 dagen gratis, daarna € 9,99" on a page that sells a trial
    if (!trials.length && RE_TRIAL_WORD.test(ctx.main)) {
      // the trial word must be in the same sentence: "daarna betaal je € 15,99" after a promo price is not a trial
      const hit = pageHits(ctx, RE_TRIAL_END).concat(pageHits(ctx, RE_THEN_PRICE_G)).map(function (h) {
        return sentenceAt(h.corpus.text, h.index, h.end, h.lo, h.hi, 220).quote;
      }).filter(function (q) { return RE_TRIAL_WORD.test(q); })[0];
      if (hit) trials = [{ quote: hit, inTerms: false }];
    }
    if (trials.length) {
      const dated = trials.filter(function (x) { return dateIn(x.quote); })[0];
      const t = dated || trials[0];
      const when = dated ? dateIn(t.quote) : '';
      // no date: the price that follows ("then €15.99"), so an intro offer and a free trial both read right
      const after = when ? null : parsePrice(String(t.quote).replace(/^[\s\S]*?(?:then|daarna|nadien|vervolgens|ensuite|puis|after(?:wards)?|na afloop|danach|anschließend|im anschluss)/i, ''));
      const then = after && after.amount > 0 ? fmtMoney(after.amount, after.currency, 'en') : '';
      c.trialEnds = {
        value: when ? when : then ? T('then ' + then, 'daarna ' + fmtMoney(after.amount, after.currency, 'nl'), 'ensuite ' + fmtMoney(after.amount, after.currency, 'fr'), 'danach ' + fmtMoney(after.amount, after.currency, 'de'))
          : T('then you pay', 'daarna betaal je', 'ensuite vous payez', 'danach zahlst du'),
        quote: t.quote, source: src(t)
      };
    }
    if (intro && intro.high && !c.trialEnds) {
      const hp = intro.high;
      const mo = intro.period === 'month';
      c.trialEnds = { value: T('then ' + fmtMoney(hp.amount, hp.currency, 'en') + (mo ? ' a month' : ' a year'), 'daarna ' + fmtMoney(hp.amount, hp.currency, 'nl') + (mo ? ' per maand' : ' per jaar'), 'ensuite ' + fmtMoney(hp.amount, hp.currency, 'fr') + (mo ? ' par mois' : ' par an'), 'danach ' + fmtMoney(hp.amount, hp.currency, 'de') + (mo ? ' pro Monat' : ' pro Jahr')),
        quote: intro.quote, source: 'page' };
    }
    const fees = withQuote([d.cancel_fee].concat(f.cancel_fee));
    if (fees.length) {
      const dated = fees.filter(function (x) { return dateIn(x.quote) && RE_BEFORE_WORD.test(x.quote); })[0];
      const e = dated || fees[0];
      const when = dated ? dateIn(e.quote) : '';
      const amt = when ? null : RE_FEE_AMOUNT.exec(e.quote);
      c.exitFee = {
        value: when ? T('if you cancel after ' + when, 'als je na ' + when + ' opzegt', 'si vous résiliez après le ' + when, 'wenn du nach dem ' + when + ' kündigst')
          : amt ? amt[0].trim() : T('yes', 'ja', 'oui', 'ja'),
        quote: e.quote, source: src(e)
      };
    }
    return c;
  }
  const RE_DATE_IN = R('\\b(?:\\d{1,2}(?:st|nd|rd|th|er)?\\.? ?(?:' + MONTHS + ')\\b\\.?(?: \\d{4}\\b)?|(?:' + MONTHS + ')\\b\\.? \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? \\d{4}\\b)?|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b)', 'i');
  const RE_TRIAL_WORD = R('\\b(?:free trial|trial|proef\\w*|gratis (?:proberen|uitproberen)|essai|try (?:it )?free|probeer|testphase|testzeitraum|probe\\w*|test(?:abo|monat|woche)|(?:kostenlos|gratis) (?:testen|ausprobieren)|jetzt testen|schnupper\\w*)', 'i');
  const RE_TRIAL_END = R('(?:trial|proef\\w*|essai|testphase|testzeitraum|probe\\w*|test\\w*)[^.!?]{0,40}(?:ends?|expires?|eindigt|stopt|loopt af|afloopt|se termine|prend fin|expire|endet|läuft ab|ist vorbei)[^.!?]{0,12}?(?:\\d{1,2}[ ./-]|(?:' + MONTHS + ')\\b)', 'gi');
  const RE_THEN_PRICE_G = new RegExp(RE_THEN_PRICE.source, 'gi');
  const RE_BEFORE_WORD = R('\\b(?:before|by|until|v[óo]{1,2}r|uiterlijk|tot|avant|jusqu|vor|bis|spätestens)', 'i');
  const RE_FEE_AMOUNT = R('\\d{1,3} ?%|(?:(?:€|chf) ?\\d+(?:[.,]\\d{2})?|\\d+(?:[.,]\\d{2})? ?(?:€|eur\\b|chf\\b))', 'i');
  function dateIn(q) { const m = RE_DATE_IN.exec(String(q || '')); return m ? m[0] : ''; }

  // The true cost of a commitment: a price per period and a minimum term make a minimum total.
  // "9,99 €/mois" + "engagement de 12 mois" -> 12 × €9.99 = €119.88. Null when either part has no quote.
  // The billing period written right after a price ("... then €100 per year" -> 'year'), or null when the price names none.
  function laterPeriodOf(after) {
    const pm = RE_PERIOD_AT.exec(String(after).slice(0, 40));
    const raw = pm ? (pm[1] || pm[2] || '') : '';
    for (let i = 0; i < PERIOD_NAME.length && raw; i++) if (PERIOD_NAME[i][0].test(raw)) return PERIOD_NAME[i][1];
    return null;
  }
  // A frequency is written right behind a later price ("per fortnight", "every 2 weeks", "weekly", "bi-weekly") but is not one the engine can add up:
  // the later price then has no known period, and the minimum cost says nothing instead of reading it at the earlier price's period.
  const RE_FREQ_LEAD = R('^\\s?(?:\\/|(?:per|a|an|each|every|elke|alle|toutes les|tous les|chaque|jede[nr]?|pro|par|je|pr)\\s)', 'i');
  // ...and so is any other way of saying how often a later price comes ("twice a month", "half-yearly", "semi-annually", "halfjaarlijks", "bimestriel",
  // "zweimal im Monat", "alle zwei Monate", "every other month"): a count of times, a half / bi / semi frequency word, or "every / per / alle ..." in front of a unit of time.
  // A duration ("for 12 months", "term 12 months") is none of these. Read inside the sentence the later price stands in.
  const FREQ_UNIT = '(?:months?|years?|weeks?|days?|quarters?|fortnights?|monat(?:e|en)?|jahr(?:e|en)?|woch(?:e|en)|tag(?:e|en)?|maand(?:en)?|jaar|jaren|we(?:ek|ken)|dag(?:en)?|kwartalen|kwartaal|mois|ans?|ann[ée]es?|semaines?|jours?|trimestres?|quartal(?:e|en)?|semestres?|halbjahr|halfjaar)(?![a-zà-ÿ])';
  const RE_FREQ_COUNT = R('\\b(?:once|twice|thrice|zweimal|dreimal|viermal|einmal|tweemaal|driemaal|eenmaal|(?:twee|drie|vier|een|2|3|4) keer|(?:deux|trois|quatre|une|2|3|4) fois|(?:two|three|four|2|3|4) times)\\b', 'i');
  const RE_FREQ_ADJ = R('\\b(?:(?:bi|semi|half|halb|halve|demi|zwei|drei|twee|drie)[- ]?(?:monthly|monatlich|maandelijks|mensuel\\w*|annual\\w*|annuel\\w*|yearly|jährlich|jaarlijks|weekly|wöchentlich|wekelijks|hebdo\\w*)|(?:bimestri|semestri|trimestri|bimensu|halfjaar|halbjähr|zweimonat|dreimonat|vierteljähr|tweemaand|driemaand|zweiwöchent|tweewekel|zweijähr|tweejaar|semiannu|biannu)\\w*)', 'i');
  const RE_FREQ_WORD = R('\\b(?:monthly|yearly|annually|weekly|daily|quarterly|fortnightly|maandelijks|jaarlijks|wekelijks|dagelijks|driemaandelijks|vierwekelijks|mensuel(?:le)?|annuel(?:le)?|hebdomadaire|quotidien(?:ne)?|trimestriel(?:le)?|monatlich|jährlich|wöchentlich|vierteljährlich|täglich|vierwöchentlich)\\b', 'i');
  // Any count word (a number, "two", "zwei", "other", "second") may stand between "every" and the unit: the later price has a stated frequency, so no known period.
  const RE_FREQ_EVERY = R('\\b(?:every|each|alle|elke|toutes les|tous les|chaque|jede[rnms]?|per|par|pro|je|im)\\s+(?:(?:[a-zà-ÿ]{2,10}|\\d{1,2})\\s+)?' + FREQ_UNIT, 'i');
  function sentenceOf(after) {
    const a = String(after).slice(0, 40);
    const cut = /[!?;\n]|\.\s+(?=[A-ZÀ-Þ])/.exec(a);
    // "incl. VAT" and the like do not end the sentence
    if (cut && cut[0].charAt(0) === '.' && /(?:^|[^a-zà-ÿ])(?:incl|excl|inkl|zzgl|vat|btw|tva|ttc|ca|approx|etc)$/i.test(a.slice(0, cut.index))) { const more = /[!?;\n]/.exec(a.slice(cut.index + cut[0].length)); return a.slice(0, more ? cut.index + cut[0].length + more.index : a.length); }
    return cut ? a.slice(0, cut.index) : a;
  }
  function laterPeriodStated(after) {
    const a = String(after).slice(0, 40);
    if (RE_PERIOD_AT.test(a) || RE_FREQ_LEAD.test(a)) return true;
    const sent = sentenceOf(after);
    return RE_FREQ_COUNT.test(sent) || RE_FREQ_ADJ.test(sent) || RE_FREQ_WORD.test(sent) || RE_FREQ_EVERY.test(sent);
  }
  const PER_PERIOD = { month: function (m) { return Math.round(m); }, year: function (m) { return Math.ceil(m / 12 - 1e-9); }, quarter: function (m) { return Math.ceil(m / 3 - 1e-9); } };
  // Periods that do not fit whole into a month (a day, a week, four weeks) are counted over a 365.25-day year: the number of
  // charges inside the term can be one more or less depending on the billing dates, so it is an estimate and is said as one.
  const PERIOD_DAYS = { day: 1, week: 7, '4 weeks': 28 };
  function fmtMoney(amount, currency, lang) {
    const n = amount.toFixed(2);
    const cur = currency || 'EUR';
    if (cur === 'XKR') return (lang === 'en' ? n.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : n.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d),)/g, lang === 'fr' ? ' ' : '.')) + ' kr';
    if (lang === 'en') return (cur === 'EUR' ? '€' : cur + ' ') + n.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const loc = n.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d),)/g, lang === 'fr' ? ' ' : '.');
    return lang === 'fr' || lang === 'de' ? loc + (cur === 'EUR' ? ' €' : ' ' + cur) : (cur === 'EUR' ? '€ ' : cur + ' ') + loc;
  }
  function minimumCost(c) {
    const p = c.price, mt = c.minTerm;
    if (!p || !p.value || !p.value.period || !mt || typeof mt.value !== 'number' || !(mt.value >= 1)) return null;
    const v = p.value, period = v.period, months = mt.value;
    if (v.otherPrice) return null;   // a second price stands there and what it is was not understood
    const amount = v.amount, currency = v.currency || 'EUR';
    const quotes = { price: p.quote, term: mt.quote };
    const make = function (o) { o.kind = 'min_term'; o.months = months; o.quotes = quotes; return o; };
    // 1. The page's own small print says what is billed for the whole term in one go: that amount is the minimum, not a multiplication.
    if (mt.prepaid && mt.billed && typeof mt.billed.amount === 'number' && mt.billed.amount > 0) {
      const bc = mt.billed.currency || currency, total = round2(mt.billed.amount);
      return make({
        count: 1, period: period, per: { amount: total, currency: bc }, total: { amount: total, currency: bc }, prepaid: true,
        line: T(
          'Minimum you will pay: ' + fmtMoney(total, bc, 'en') + ', billed up front for ' + months + ' months',
          'Minimum dat je betaalt: ' + fmtMoney(total, bc, 'nl') + ', vooraf aangerekend voor ' + months + ' maanden',
          'Vous paierez au minimum : ' + fmtMoney(total, bc, 'fr') + ', facturé d’avance pour ' + months + ' mois',
          'Mindestens zahlst du: ' + fmtMoney(total, bc, 'de') + ', im Voraus berechnet für ' + months + ' Monate')
      });
    }
    // 2. A first price and a later one ("€3 a month for 3 months, then €19 a month"): each phase counts at its own price. Without
    // the length of the first phase nothing can be added up, and nothing is claimed.
    if (!v.then && v.introMonths > 0 && months > v.introMonths) return null;   // the price changes inside the term and the later price is not known
    if (v.then) {
      const th = v.then;
      // the first phase is counted in months; the later price may be monthly, quarterly or yearly (a period that does not fit whole into the
      // rest of the term is rounded up to the next charge). Anything else is not added up.
      if (period !== 'month' || !PER_PERIOD[th.period] || (th.currency || 'EUR') !== currency || !(v.introMonths > 0)) return null;
      const n1 = Math.min(Math.round(v.introMonths), Math.round(months)), rest = Math.round(months) - n1;
      const n2 = rest > 0 ? PER_PERIOD[th.period](rest) : 0;
      const total = round2(n1 * amount + n2 * th.amount);
      const sum = function (l) { return n1 + ' × ' + fmtMoney(amount, currency, l) + (n2 > 0 ? ' + ' + n2 + ' × ' + fmtMoney(th.amount, currency, l) : '') + ' = ' + fmtMoney(total, currency, l); };
      return make({
        count: n1 + n2, period: period, per: { amount: amount, currency: currency }, total: { amount: total, currency: currency },
        phases: [{ count: n1, amount: amount }].concat(n2 > 0 ? [{ count: n2, amount: th.amount, period: th.period }] : []).map(function (x) { const o = { count: x.count, amount: x.amount, currency: currency }; if (x.period && x.period !== 'month') o.period = x.period; return o; }),
        line: T('Minimum you will pay: ' + sum('en'), 'Minimum dat je betaalt: ' + sum('nl'), 'Vous paierez au minimum : ' + sum('fr'), 'Mindestens zahlst du: ' + sum('de'))
      });
    }
    // 3. A price per period times the number of periods in the term.
    let count, estimate = false;
    if (PER_PERIOD[period]) count = PER_PERIOD[period](months);
    else if (PERIOD_DAYS[period]) { count = Math.max(1, Math.floor(months * 365.25 / 12 / PERIOD_DAYS[period])); estimate = true; }
    else return null;
    // one monthly bill is no commitment worth a line; one bill for a longer period (a yearly price, a 12-month term) is a binding amount
    if (!(count >= 2) && !(count === 1 && period !== 'month' && months >= 2)) return null;
    const total = round2(count * amount);
    const ab = function (l) { return estimate ? { en: 'about ', nl: 'ongeveer ', fr: 'environ ', de: 'etwa ' }[l] : ''; };
    const body = function (l) { return count === 1 ? fmtMoney(total, currency, l) : ab(l) + count + ' × ' + fmtMoney(amount, currency, l) + ' = ' + ab(l) + fmtMoney(total, currency, l); };
    const one = function (l) { return count === 1 ? ' (' + { en: 'one payment', nl: 'één betaling', fr: 'un seul paiement', de: 'eine Zahlung' }[l] + ')' : ''; };
    const out = make({
      count: count, period: period,
      per: { amount: amount, currency: currency }, total: { amount: total, currency: currency },
      line: T('Minimum you will pay: ' + body('en') + one('en'), 'Minimum dat je betaalt: ' + body('nl') + one('nl'), 'Vous paierez au minimum : ' + body('fr') + one('fr'), 'Mindestens zahlst du: ' + body('de') + one('de'))
    });
    if (estimate) out.estimate = true;
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Quote verification
  // ------------------------------------------------------------------------------------------------------------
  function verifyQuotes(report, snapshot) {
    const snap = snapshot || {};
    const text = typeof snap.text === 'string' ? snap.text : '';
    const els = Array.isArray(snap.elements) ? snap.elements : [];
    const terms = Array.isArray(snap.terms) ? snap.terms : [];
    const bad = [];
    const inPage = function (q, ref) {
      if (text.indexOf(q) >= 0) return true;
      for (let i = 0; i < els.length; i++) if (els[i] && typeof els[i].text === 'string' && (ref == null || String(els[i].id) === String(ref)) && els[i].text.indexOf(q) >= 0) return true;
      if (ref != null) for (let i = 0; i < els.length; i++) if (els[i] && typeof els[i].text === 'string' && els[i].text.indexOf(q) >= 0) return true;
      return false;
    };
    const inTerms = function (q) {
      for (let i = 0; i < terms.length; i++) if (terms[i] && typeof terms[i].text === 'string' && terms[i].text.indexOf(q) >= 0) return true;
      return false;
    };
    const check = function (q, source, ref) {
      if (typeof q !== 'string' || !q) { bad.push(String(q)); return; }
      const ok = source === 'page' ? inPage(q, ref) : (inTerms(q) || (source === 'footnote' && text.indexOf(q) >= 0));
      if (!ok) bad.push(q);
    };
    if (report) {
      (report.findings || []).forEach(function (f) { (f.evidence || []).forEach(function (e) { check(e.quote, e.source === 'page' ? 'page' : 'terms', e.ref); }); });
      (report.truthGaps || []).forEach(function (g) {
        check(g.claim && g.claim.quote, 'page', g.claim && g.claim.ref);
        check(g.fact && g.fact.quote, g.fact && g.fact.source === 'footnote' ? 'footnote' : 'terms');
      });
      const c = report.commitment || {};
      ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact', 'trialEnds', 'exitFee', 'priceVaries'].forEach(function (k) {
        if (c[k]) check(c[k].quote, c[k].source === 'terms' ? 'terms' : 'page');
      });
    }
    return { ok: bad.length === 0, bad: bad };
  }

  // ------------------------------------------------------------------------------------------------------------
  // analyze()
  // ------------------------------------------------------------------------------------------------------------
  const now = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
    ? function () { return performance.now(); } : function () { return Date.now(); };

  function analyzeOne(snapshot, opts) {
    return inKrone(snapshot && snapshot.krone, function () { return analyzeRead(snapshot, opts); });
  }
  function analyzeRead(snapshot, opts) {
    const t0 = now();
    const o = opts || {};
    const ctx = makeContext(snapshot, o);
    ctx.consentCtx = ctx.els.some(function (e) { return e.group === 'consent'; }) || RE_CONSENT_CTX.test(ctx.main);

    detectUrgency(ctx);
    detectExtrasAndFees(ctx);
    detectChoice(ctx);
    const vc = detectVirtualCurrency(ctx);
    collectFacts(ctx);
    detectCancelFriction(ctx);
    detectCancelSteps(ctx);
    detectTruthGaps(ctx);
    detectBilledUpfront(ctx);
    detectLoops(ctx);
    detectMasking(ctx);
    detectSafety(ctx);
    detectScamSigns(ctx);
    if (o.useTiny !== false) tinyPass(ctx);

    const trueCost = vc && vc.trueCost ? vc.trueCost : null;
    const verdict = stackAndDecide(ctx, trueCost);
    const commitment = xray(ctx);
    annotateWhere(ctx);

    const patternOrder = { P1: 1, P2: 2, P3: 3, P4: 4, P5: 5, P6: 6, P7: 7, P8: 8 };
    ctx.findings.sort(function (a, b) { return b.severity - a.severity || patternOrder[a.pattern] - patternOrder[b.pattern]; });

    const report = {
      engine: ENGINE, ms: 0, lang: ctx.lang,
      // null: Veto could read the page. Otherwise { why: 'language' | 'empty', lang }: finding nothing says nothing here.
      unread: ctx.reading.ok ? null : { why: ctx.reading.why, lang: ctx.reading.lang },
      findings: ctx.findings,
      truthGaps: ctx.gaps,
      trueCost: trueCost,
      // The packs of game money found on the page, so a person can ask "what do N of them cost?" (trueCostFor).
      gameMoney: vc && vc.bundles && vc.bundles.length >= 2 ? {
        unit: vc.unit,
        currency: vc.currency || mainCurrency(vc.bundles),
        balanceAmbiguous: vc.balanceAmbiguous ? true : undefined,
        bundles: vc.bundles.map(function (b) { const o = { units: b.units, price: b.price, currency: b.currency || 'EUR' }; if (b.bonus && !b.bonusCounted) o.bonusNotCounted = b.bonus; return o; }),
        balance: vc && vc.balance > 0 ? vc.balance : (trueCost && trueCost.balance ? trueCost.balance : 0)
      } : null,
      commitment: commitment,
      minimumCost: null,
      pressure: verdict.pressure,
      decision: verdict.decision,
      stacked: verdict.stacked,
      counts: null,
      quotesVerified: false
    };
    // Self-check. A quote that is not verbatim is dropped rather than shown.
    const v = verifyQuotes(report, { text: ctx.text, elements: ctx.els, terms: ctx.terms });
    if (!v.ok) {
      report.findings.forEach(function (f) { f.evidence = f.evidence.filter(function (e) { return v.bad.indexOf(e.quote) < 0; }); });
      report.truthGaps = report.truthGaps.filter(function (g) { return v.bad.indexOf(g.claim.quote) < 0 && v.bad.indexOf(g.fact.quote) < 0; });
      ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].forEach(function (k) {
        if (commitment[k] && v.bad.indexOf(commitment[k].quote) >= 0) { commitment[k] = null; commitment.notFound.push(k); }
      });
      if (commitment.priceVaries && v.bad.indexOf(commitment.priceVaries.quote) >= 0) delete commitment.priceVaries;
      // optional fields (not "missing" when absent): drop a quote that is not verbatim
      ['trialEnds', 'exitFee'].forEach(function (k) {
        if (commitment[k] && v.bad.indexOf(commitment[k].quote) >= 0) delete commitment[k];
      });
    }
    report.quotesVerified = v.ok;
    report.minimumCost = minimumCost(commitment);
    // One count everywhere: each trick, plus each promise its own fine print takes back ("1 trick and 4 gaps: 5 things").
    // Stacking is not counted; it is a summary of the tricks it is made of (report.stacked).
    report.counts = { tricks: report.findings.length, gaps: report.truthGaps.length, total: report.findings.length + report.truthGaps.length };
    report.ms = Math.round((now() - t0) * 1000) / 1000;
    return report;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Examples. A page that TEACHES about tricks quotes them: a scam SMS in a quote block, a mock-up of a countdown in a
  // figure, a lesson about pre-ticked boxes. The sensor marks what sits in such a region (elements carry `example`, the
  // region texts are in snapshot.examples, and snapshot.text no longer holds them). What a page says about a trick is not
  // the page doing it, so findings whose only evidence is in an example are not page findings: they are counted in
  // report.examples. Anything that ASKS the person for money or data (a card, password or IBAN field, a form, a pay button)
  // voids its region in the sensor, so it never gets here as an example. Nothing outside the regions is changed.
  // ------------------------------------------------------------------------------------------------------------
  const EXAMPLE_BUDGET_CHARS = 60000, EXAMPLE_BUDGET_ELS = 600;
  function splitExamples(snapshot) {
    const snap = snapshot || {};
    const raw = Array.isArray(snap.elements) ? snap.elements : [];
    const regions = Array.isArray(snap.examples) ? snap.examples : [];
    let any = regions.some(function (r) { return r && typeof r.text === 'string' && r.text; });
    if (!any) for (let i = 0; i < raw.length && !any; i++) any = !!(raw[i] && raw[i].example);
    if (!any) return { outer: snap, regions: [] };
    const outer = {}, byId = {}, order = [];
    Object.keys(snap).forEach(function (k) { if (k !== 'examples') outer[k] = snap[k]; });
    outer.elements = raw.filter(function (e) { return !(e && e.example); });
    const region = function (id) {
      const k = String(id);
      if (!byId[k]) { byId[k] = { text: [], elements: [] }; order.push(k); }
      return byId[k];
    };
    regions.forEach(function (r) { if (r && typeof r.text === 'string' && r.text) region(r.id).text.push(r.text); });
    raw.forEach(function (e) {
      if (!e || !e.example) return;
      const c = {};
      Object.keys(e).forEach(function (k) { if (k !== 'example') c[k] = e[k]; });
      region(e.example).elements.push(c);
    });
    // at most 12 regions are read one by one; the rest share the last
    const list = order.map(function (k) { return byId[k]; });
    while (list.length > 12) { const x = list.pop(); const l = list[list.length - 1]; l.text = l.text.concat(x.text); l.elements = l.elements.concat(x.elements); }
    return { outer: outer, regions: list };
  }

  // Does the page itself, outside its examples, ask the person for money or data? A card, password, PIN, IBAN, code or recovery
  // phrase field, or a button to pay / buy / order / subscribe. Then nothing is exempt: a scam page cannot put its pressure text in a
  // quote and keep its form outside it.
  // A control that starts with a pay word ("Pay now", "Buy 3", "Bestel nu", "Payer", "Jetzt kaufen" reads "kaufen" last, so the verb may also end it)
  // or names the step ("Proceed to checkout", "Place order", "Zur Kasse"). "Try a sample checkout" is a link about a checkout, not the step.
  const RE_PAY_ASK = R('^\\W*(?:buy|pay|purchase|order|checkout|subscribe|top ?up|koop|kopen|betaal|betalen|bestel|bestellen|afrekenen|abonneer|acheter|achetez|payer|payez|commander|commandez|abonnez|kaufen|kaufe|bezahlen|bezahle|bestelle|abonniere[n]?|aufladen|jetzt (?:kaufen|bezahlen|bestellen)|nu (?:betalen|kopen|bestellen))\\b|\\b(?:(?:proceed|continue|go) to (?:checkout|payment|pay)|place (?:your |my )?order|complete (?:your |my )?(?:order|purchase)|doorgaan naar betal\\w+|naar (?:de )?kassa|zur kasse|zahlungspflichtig\\w*|passer (?:la |ma )?commande|passer à la caisse)\\b|s\'abonner|je m\'abonne', 'i');
  function outsideAsks(els) {
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (!e || e.example || (typeof e.layer === 'number' && e.layer > 1)) continue;
      const t = typeof e.text === 'string' ? e.text : '';
      if (e.role === 'input') {
        if (e.secret || RE_CARD_FIELD.test(t) || RE_PW_LABEL.test(t) || RE_PIN_LABEL.test(t) || RE_OTP_LABEL.test(t) || RE_SEED.test(t)) return true;
      } else if ((e.role === 'button' || (e.role === 'link' && e.prominence >= 0.6)) && t.length <= 40 && (RE_PAY_ASK.test(t) || e.group === 'pay')) return true;
    }
    // A loud "Continue" / "Confirm" / "Send" button on a page that shows a price is the next step of a transaction, whatever it is worded.
    let priced = false, step = false;
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (!e || e.example || (typeof e.layer === 'number' && e.layer > 1)) continue;
      if (e.price && e.price.amount > 0) priced = true;
      if ((e.role === 'button') && e.prominence >= 0.6 && typeof e.text === 'string' && e.text.length <= 40 && RE_STEP_ASK.test(e.text)) step = true;
    }
    return priced && step;
  }
  const RE_STEP_ASK = R('^\\W*(?:continue|confirm|next|proceed|submit|send|place|verder|doorgaan|bevestig\\w*|volgende|verzend\\w*|continuer|confirmer|suivant|valider|envoyer|weiter|bestätig\\w*|absenden|senden)\\b', 'i');

  function analyze(snapshot, opts) {
    const sp = splitExamples(snapshot);
    if (sp.regions.length && outsideAsks(sp.outer.elements)) {
      // the page asks for money or data: its examples do not exempt anything, it is read whole
      const all = {};
      Object.keys(sp.outer).forEach(function (k) { all[k] = sp.outer[k]; });
      all.text = [sp.outer.text].concat(sp.regions.map(function (r) { return r.text.join(' \n\n '); })).filter(Boolean).join(' \n\n ');
      all.elements = (snapshot.elements || []).map(function (e) { if (!e || !e.example) return e; const c = {}; Object.keys(e).forEach(function (k) { if (k !== 'example') c[k] = e[k]; }); return c; });
      return analyzeOne(all, opts);
    }
    const report = analyzeOne(sp.outer, opts);
    if (!sp.regions.length) return report;
    const o = Object.assign({}, opts || {}, { useTiny: false });
    const codes = [];
    let count = 0, skipped = 0;
    // One total work budget for all regions together: a page cannot make each example another full read of a huge text.
    let budgetChars = EXAMPLE_BUDGET_CHARS, budgetEls = EXAMPLE_BUDGET_ELS;
    sp.regions.forEach(function (rg) {
      if (budgetChars <= 0 || budgetEls <= 0) { skipped++; return; }
      const text = rg.text.join(' \n\n ').slice(0, budgetChars);
      const els = rg.elements.slice(0, budgetEls);
      budgetChars -= text.length + 1000; budgetEls -= els.length + 10;   // a fixed cost per region too
      const inner = { url: sp.outer.url, title: sp.outer.title, lang: sp.outer.lang || report.lang, krone: sp.outer.krone, text: text, elements: els, terms: [] };
      let r;
      try { r = analyzeOne(inner, o); } catch (e) { return; }
      count += r.counts.total;
      r.findings.forEach(function (f) { if (codes.indexOf(f.code) < 0) codes.push(f.code); });
      r.truthGaps.forEach(function (g) { const c = 'gap:' + (g.kind || 'gap'); if (codes.indexOf(c) < 0) codes.push(c); });
    });
    if (!count && !skipped) return report;
    report.examples = { count: count, codes: codes, regions: sp.regions.length };
    if (skipped) { report.examples.skipped = skipped; return report; }   // unread regions: the page is not called "teaches" on what was not read
    // nothing outside the examples is a trick: the page teaches about them
    if (report.counts.total === 0) report.kind = 'teaches';
    return report;
  }

  return {
    analyze: analyze,
    splitExamples: splitExamples,
    verifyQuotes: verifyQuotes,
    deviceCountry: deviceCountry,
    setCountry: setCountry,
    SCAM_DESK: SCAM_DESK,
    HELPLINES: HELPLINES,
    helpline: helpline,
    PATTERNS: PATTERNS,
    CODES: CODES,
    HELP: HELP,
    UNREAD: UNREAD,
    version: ENGINE,
    // Small pure helpers, exported for the guard, the scanner and the tests.
    util: { gated: GATED, eachMatch: eachMatch, liftStruck: liftStruck, boxGap: boxGap, raisedText: raisedText, offerPrice: offerPrice, kroneFor: kroneFor, BOX_MARK: BOX_MARK, readable: readable, readableShort: readableShort, parsePrice: parsePrice, parseAmount: parseAmount, findPrices: findPrices, payablePrices: payablePrices, sameMoney: sameMoney, cheapestPlan: cheapestPlan, trueCostFor: trueCostFor, isAccept: function (t) { return !RE_REJECT.test(t) && RE_ACCEPT.test(t); }, isReject: function (t) { return RE_REJECT.test(t); }, isCommit: isCommitText, purchaseIntent: purchaseIntent, isDecline: function (t) { return RE_DECLINE_START.test(t) || RE_GO_WITHOUT.test(t); }, available: available, isCardField: isCardFieldText, cardFieldAttrs: cardFieldAttrs, looksLikeCardNumber: looksLikeCardNumber }
  };
});
