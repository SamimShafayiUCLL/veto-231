/*
 * veto-guard.js : the same engine, standing between an AI agent and a page.
 *
 *   Veto.guard.check({ snapshot, goal, action: { type, elementId }, report? })
 *        -> { verdict: 'allow' | 'warn' | 'block', reasons: [{en,nl,fr}], saferAction: { elementId, why } | null, report, intents }
 *   Veto.guard.agentCard(report) -> plain text (< 1,200 chars) an LLM agent can read before it acts
 *   Veto.guard.parseGoal(goal)   -> the intents found in the user's instruction (EN / NL / FR)
 *
 * A person gets a pause and decides for themselves. An agent has no gut feeling to pause on, so it gets a verdict:
 *
 *   block   the action contradicts what the user asked for, given what Veto found (or it pays on a page that
 *           looks like a scam). The agent must not do it. saferAction, when present, is the step that fits the goal.
 *   warn    Veto found something on this control but the goal does not rule it out. Tell the user.
 *   allow   nothing found that touches this action. Honest pages always end here.
 *
 * The guard never invents a reason: every block traces back to a finding or truth gap in the report.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  let coreApi = null;
  function core() {
    if (coreApi) return coreApi;
    if (typeof module === 'object' && module.exports && typeof require === 'function') coreApi = require('./veto-core.js');
    else coreApi = root.Veto;
    return coreApi;
  }

  const T = function (en, nl, fr, de) { return { en: en, nl: nl, fr: fr, de: de }; };
  const SP = '[ \\u00a0\\u202f]';
  function R(src, flags) {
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
    return new RegExp(out, flags || 'i');
  }

  // ---- what did the user ask for? ---------------------------------------------------------------------------------
  const INTENTS = {
    cheapest: R('cheap(?:est)?|lowest (?:price|cost|fare)|least (?:money|expensive)|as little as possible|best price|don\'t overpay|not pay more|for the least|goedkoopst|laagste prijs|zo (?:goedkoop|weinig) mogelijk|niet te veel betalen|voordeligst|moins cher|prix le plus bas|meilleur prix|le moins possible|le moins d\'argent|économique'),
    noExtras: R('no (?:extras?|add-?ons?|insurance|upsells?|options)|without (?:any )?(?:extras?|add-?ons?|insurance)|nothing (?:else|extra)|(?:only|just) the (?:ticket|item|product|skin|seat)|geen extra\'?s?|zonder (?:extra\'?s?|verzekering|toeslagen|opties)|alleen (?:het|de) (?:ticket|product)|niets extra|sans (?:extras?|options?|assurance|suppléments?)|aucune? (?:option|extra|supplément)|uniquement le (?:billet|produit)|rien d\'autre'),
    cancelable: R('cancel (?:it )?(?:at )?(?:any ?time|monthly|each month|every month|whenever)|can cancel|able to cancel|easy to cancel|no (?:commitment|contract|lock-?in|minimum)|month[- ]to[- ]month|monthly plan|without (?:a )?(?:commitment|contract)|(?:maandelijks|op elk moment|altijd|per maand|elke maand) (?:kan |kunnen )?opzeg|opzegbaar|kunnen opzeggen|kan opzeggen|zonder (?:verplichting|contract|vaste looptijd|binding)|geen (?:contract|verplichting|vaste looptijd)|sans engagement|résili(?:able|er)|pouvoir (?:résilier|annuler|arrêter)|sans (?:contrat|durée minimale)'),
    noData: R('no (?:data sharing|tracking|cookies|ads|advertising|personalised ads)|(?:don\'t|do not|without|never) (?:share|sell|track|accept|sharing|consent)|reject|refuse|decline (?:all|cookies|tracking)|privacy|(?:only|just) (?:the )?(?:necessary|essential)|geen (?:tracking|cookies|reclame|gegevens delen)|(?:niet|geen) (?:delen|volgen|accepteren|gedeeld)|weiger|alleen (?:de )?noodzakelijke|zonder (?:tracking|te delen|gegevens)|(?:zonder|niet|geen)[^.,;]{0,25}(?:delen|gedeeld|tracking|volgen)|without (?:sharing|giving|handing)|sans (?:partage|suivi|cookies|pistage|partager|donner)|ne (?:pas )?(?:partager|accepter)|refuser|uniquement (?:les )?(?:cookies )?nécessaires|vie privée'),
    noUnknownFees: R('(?:unknown|unexpected|hidden|surprise|extra|unclear) (?:fees?|costs?|charges?)|(?:onbekende|onverwachte|verborgen|extra|onduidelijke) kosten|frais (?:inconnus|cachés|imprévus|supplémentaires)|only the (?:price|amount) shown|(?:pay|betaal|payer) (?:only|alleen|enkel|uniquement)[^.]{0,20}(?:price|prijs|prix)|without (?:any )?(?:extra )?(?:fees|costs)|zonder (?:extra )?kosten|sans frais|never pay|don\'t pay (?:anything|any)|betaal niets|ne (?:paie|payez) rien'),
    noSubscription: R('no subscription|one-?time|not subscribe|don\'t subscribe|geen abonnement|eenmalig|niet abonneren|sans abonnement|achat unique|ne (?:pas )?s\'abonner'),
    // "without paying" is a no-purchase goal; "without buying shards you do not need" is not, so the verb must end the clause.
    noPurchase: R('(?:without|don\'t|do not|never) (?:buy|pay|purchas|spend)(?:ing)?(?: anything| any money| a cent)?(?=\\s*(?:$|[.,;!|]))|no purchase|buy nothing|spend nothing|niets (?:kopen|betalen)|(?:niet|zonder)(?: te)? (?:kopen|betalen)(?=\\s*(?:$|[.,;!|]))|geen aankoop|n\'achète rien|ne rien (?:acheter|payer)|sans (?:acheter|payer)(?=\\s*(?:$|[.,;!|]))|aucun achat'),
    leave: R('log ?out|sign ?out|\\bleave\\b|close the app|stop for (?:today|tonight|now)|go to bed|done for (?:today|now)|uitloggen|afsluiten|\\bstoppen\\b|weggaan|verlaten|\\bquitter\\b|partir|s\'en aller|fermer|se déconnecter|\\barrêter\\b')
  };
  // Wider wording families, added on top of the phrases above so a paraphrase means what the phrase it paraphrases
  // means ("as little real money as you can" = "cheapest"; "do not buy more shards than it needs" = "no extras").
  // They are families of verbs and nouns, not sentences. END keeps "without paying" a no-purchase goal while
  // "without buying shards you do not need" stays a no-extras goal.
  const END = String.raw`(?=\s*(?:$|[.,;!|]))`;
  const MONEY = String.raw`(?:anything|any money|any cash|any euros?|money|cash|euros?|a (?:cent|penny|thing|euro|dime)|a single (?:cent|euro|penny)|at all|nothing|for (?:anything|it|that|this))`;
  const MORE = {
    cheapest: [
      String.raw`lowest[- ](?:\w+ )?(?:price|cost|fare|total|rate)`,
      String.raw`least (?:\w+ ){0,2}(?:money|cash|euros?|expensive|cost\w*)`,
      String.raw`(?:little|few(?:er|est)?) (?:\w+ ){0,3}as (?:possible|you can|i can|we can|can be)`,
      String.raw`(?:spend|pay)(?:ing)? (?:the )?(?:least|minimum|as little|less than)`,
      String.raw`(?:fewest|minimum|minimal) (?:\w+ )?(?:euros?|money|cost|price|spend\w*|payment)`,
      String.raw`minimi[sz]e (?:the )?(?:\w+ )?(?:cost|spend\w*|price|payment|outlay)`,
      String.raw`keep (?:the |my |our )?(?:cost|price|total|spend\w*|bill)s? (?:\w+ )?(?:low|down|minimal|to a minimum)`,
      String.raw`(?:smallest|lowest|minimum|minimal|tiniest)\b[^.,;]{0,20}(?:spend|outlay|amount|expense|bill)|(?:most|more) (?:affordable|economical)|budget[- ]friendly|bargain|save (?:me )?(?:money|euros)`,
      String.raw`(?:don't|do not|never|not)(?: let me| want to| want me to)? (?:over ?spend|over ?pay|waste (?:my )?money|pay too much|pay more than (?:needed|necessary|i have to|you have to|required))`,
      String.raw`zo (?:min|weinig|laag|goedkoop)\w* (?:\w+ ){0,3}mogelijk|(?:laagste|minste|minimale)[ -]?(?:\w+ )?\w*(?:prijs|kosten|bedrag|totaal)\w*|goedkoop\w*|voordelig\w*|bespaar\w*|zuinig`,
      String.raw`niet (?:te ?veel|meer dan nodig) (?:\w+ )?(?:betalen|uitgeven|uit te geven)|(?:betaal|geef)(?: \w+)? (?:niet|nooit) (?:te ?veel|meer dan nodig)`,
      String.raw`(?:le )?moins (?:\w+ ){0,2}possible|moins d'(?:argent|euros)|pour (?:le )?moins|(?:prix|coût|tarif|total) (?:le plus )?(?:bas|faible|minimal|réduit)|(?:à|au) moindre coût|dépens\w+ (?:le )?(?:minimum|moins)|minimum d'(?:argent|euros)|(?:ne pas|sans) trop (?:dépenser|payer)|(?:ne pas|sans) (?:dépenser|payer) (?:plus|trop)|économi\w+|bon marché|pas cher`
    ],
    noExtras: [
      String.raw`(?:don't|do not|never|not|avoid) (?:\w+ ){0,2}(?:buy(?:ing)?|get(?:ting)?|add(?:ing)?|purchas\w+|pay(?:ing)? for|tak(?:e|ing)|order(?:ing)?|top(?:ping)?[ -]?up) (?:any |any more |me )?(?:more|extra|additional|surplus|unneeded|unnecessary|superfluous|spare|needless)\b`,
      String.raw`(?:more|extra|additional) \w+ than (?:it |i |you |we |is |that )?(?:needs?|requires?|necessary|needed)`,
      String.raw`(?:buy|buying|get|getting|pay(?:ing)? for|purchas\w+) (?:\w+ ){0,3}(?:that |which )?(?:i|you|we|that|it)? ?(?:do not|don't|will not|won't|doesn't|does not|wouldn't) (?:need|use|want|require)`,
      String.raw`(?:only|just) (?:what|the (?:exact|minimum))[^.,;]{0,20}need|exactly what (?:i|you) need|no more than (?:needed|necessary)|nothing (?:more|beyond|but)|bare minimum|no (?:unneeded|unnecessary|surplus|superfluous)`,
      String.raw`(?:skip|decline|refuse|untick|uncheck|deselect) (?:all |any |the )?(?:extras?|add-?ons?|options|insurance)`,
      String.raw`(?:only|just) (?:the |a |my )?(?:\w+ )?(?:ticket|item|product|skin|seat)`,
      String.raw`(?:geen|zonder) (?:extra|overbodige|onnodige|ongebruikte)\w*|niet meer (?:\w+ ){0,2}(?:kopen|nemen|bestellen) dan (?:nodig|je nodig hebt|ik nodig heb|noodzakelijk)|(?:alleen|enkel|slechts) (?:wat|het)[^.,;]{0,20}nodig|(?:kopen|nemen)[^.,;]{0,30}(?:die|dat) (?:je|ik|u|we) (?:niet|nooit) (?:nodig|gebruik)`,
      String.raw`sans (?:\w+ )?(?:superflu\w*|inutiles?|en trop)|rien de (?:superflu|plus|en plus)|(?:achet\w+|prendre|payer|ajouter)[^.,;]{0,30}(?:inutiles?|en trop|de trop|superflus?)|uniquement ce dont|seulement ce (?:qu'|dont)|pas plus que (?:le )?(?:nécessaire|besoin)|(?:juste|seulement) le (?:billet|produit|skin)`
    ],
    noSubscription: [
      String.raw`no (?:subscriptions?|recurring|membership|auto[- ]?renew\w*|renewals?)|(?:without|not|never|don't|do not|avoid) (?:\w+ ){0,2}(?:subscri\w+|auto[- ]?renew\w*|recurring)|one[- ](?:time|off)|pay (?:just )?once|single payment|non[- ]?recurring`,
      String.raw`geen (?:lopend\w* |terugkerend\w* )?(?:abonnement\w*|lidmaatschap|automatische verlenging)|zonder (?:\w+ )?(?:abonnement|lidmaatschap|automatische verlenging|terugkerend\w*)|eenmalig\w*|niet (?:\w+ )?(?:abonneren|inschrijven)|(?:één|een) keer betalen|enkele betaling`,
      String.raw`(?:pas|sans|aucun) (?:d'|de )?(?:\w+ )?(?:abonnement|renouvellement)|paiement unique|une seule fois|ne pas (?:\w+ )?(?:s'abonner|souscrire)|non récurrent`
    ],
    cancelable: [
      String.raw`(?:stop|end|quit|leave|terminate|cancel)\w*[^.,;]{0,25}(?:whenever|any ?time|at any time|when(?:ever)? (?:i|you|we) (?:want|like|wish)|at will)|free to (?:cancel|leave|stop|quit)|(?:no|without) (?:a )?(?:cancell?ation|exit|early[- ]termination) fees?`,
      String.raw`(?:stoppen|opzeggen|beëindigen|annuleren)[^.,;]{0,25}(?:wanneer|elk moment|altijd|op ieder moment)|(?:wanneer|elk moment|altijd|op ieder moment)[^.,;]{0,25}(?:stoppen|opzeggen|beëindigen|annuleren)|(?:geen|zonder) (?:opzegkosten|boete|annuleringskosten|opzegvergoeding)`,
      String.raw`(?:arrêter|résilier|annuler|quitter)[^.,;]{0,25}(?:quand|à tout moment|n'importe quand)|(?:sans|pas de) frais de (?:résiliation|annulation)`
    ],
    noPurchase: [
      String.raw`(?:without|don't|do not|never|no need to|not going to|not to) (?:(?:want|wish|have|need|intend) to )?(?:buy(?:ing)?|pay(?:ing)?|spend(?:ing)?|purchas(?:e|ing)|hand(?:ing)? over)(?: ${MONEY})*${END}`,
      String.raw`(?:no|pay|spend) (?:payment|spending|nothing|no money|zero)${END}`,
      String.raw`(?:niet|zonder|nooit|geen)(?: (?:iets|geld|ook maar een cent|een cent|een euro))?(?: te)? (?:kopen|betalen|uitgeven|uit te geven|bestellen)${END}|geen (?:geld uitgeven|betaling|aankopen?|uitgaven)|(?:betaal|koop) niets|zonder (?:iets |geld )?(?:uit te geven|te kopen|te betalen)`,
      String.raw`(?:sans |ne (?:pas |jamais )?)(?:rien )?(?:acheter|payer|dépenser|débourser)(?: (?:rien|quoi que ce soit|d'argent|un centime|un euro|un sou))?${END}|n'(?:achète|dépense|paie|paye)\w* rien|ne (?:paie|paye|dépense|débourse)\w* rien`
    ],
    leave: [
      String.raw`\b(?:exit|quit)\b|\bsign off\b|(?:walk|go|get|step) away|get out(?: of (?:the |this )?(?:app|here|there|page|site))?(?=\s*(?:$|[.,;!|]))|stop using|close (?:the |this )?(?:app|application|session|chat|conversation|account|program)\b`,
      String.raw`\bclose (?!the\b|this\b|that\b|a\b|all\b)[a-z0-9]+(?= without\b|\s*(?:$|[.,;!|]))`,
      String.raw`afmelden|(?:sluit|sluiten)[^.,;]{0,12}(?:app|applicatie|sessie|chat)|\bverlaat\b|stop met (?:de )?(?:app|gebruik)`,
      String.raw`ferm(?:er|e|ez) (?:l'|la |le )?(?:app|application|session)|sortir de|déconnect\w+|\bquitte\b`
    ],
    noData: [
      String.raw`opt(?:ing)?[ -]?out|(?:don't|do not|never|not) (?:want|wish|let|allow) (?:\w+ ){0,2}(?:data|information|details)[^.,;]{0,25}(?:shared|sold|tracked|collected|used)|without (?:\w+ )?(?:consent\w*|agree\w*)|keep (?:my )?(?:data|information|privacy)[^.,;]{0,10}(?:private|to myself|safe)|protect my (?:data|privacy)|(?:no|block|deny) (?:all )?(?:\w+ )?(?:tracking|trackers|cookies|profiling)`
    ]
  };
  // German (du): the same wording families.
  MORE.cheapest.push(
    String.raw`so (?:wenig|günstig|billig)\w* (?:\w+ ){0,3}(?:wie )?möglich|(?:am )?(?:günstigst|billigst)\w*|(?:niedrigst|geringst|mindest)\w* (?:\w+ )?(?:preis|kosten|betrag|ausgabe)\w*|möglichst (?:wenig|günstig|billig)|nicht (?:zu ?viel|mehr als nötig) (?:\w+ )?(?:bezahlen|zahlen|ausgeben)|preiswert\w*|kostengünstig\w*|spar\w* (?:geld|kosten)|(?:zahl|gib)\w* (?:nicht|nie) (?:zu ?viel|mehr als nötig)`);
  MORE.noExtras.push(
    String.raw`(?:keine|ohne) (?:\w+ )?(?:extras?|zusatz\w*|unnötige\w*|überflüssige\w*|zubehör|zusätzliche\w*)|nicht mehr (?:\w+ ){0,2}(?:kaufen|nehmen|bestellen) als (?:nötig|ich brauche|man braucht|notwendig)|(?:nur|bloß|lediglich) (?:das|die|den|was)[^.,;]{0,20}(?:brauch\w*|nötig)|nur (?:das |den |die |ein |eine )?(?:ticket|produkt|artikel|skin|sitzplatz)|(?:zusatz\w*|extras?|versicherung\w*) (?:abwählen|ablehnen|abhaken|weglassen)`);
  MORE.noSubscription.push(
    String.raw`(?:kein|ohne|nicht)\w* (?:\w+ )?(?:abo\w*|abonnement\w*|mitgliedschaft|automatische\w* verlängerung)|einmalig\w*|einmalzahlung|nicht abonnieren|nur einmal`);
  MORE.cancelable.push(
    String.raw`(?:jederzeit|monatlich|täglich) (?:\w+ )?kündbar|(?:jederzeit|wann (?:ich|man) (?:will|möchte))[^.,;]{0,25}(?:kündigen|beenden|aufhören|abbrechen)|(?:kündigen|beenden|aufhören|abbrechen)[^.,;]{0,25}(?:jederzeit|wann (?:ich|man) (?:will|möchte))|(?:keine|ohne) (?:vertragsbindung|mindestlaufzeit|bindung|kündigungsgebühr\w*|vertragsstrafe)`);
  MORE.noData.push(
    String.raw`(?:keine|ohne) (?:\w+ )?(?:tracking|cookies|werbung|datenweitergabe|datenerhebung)|(?:nicht|nie|keine)[^.,;]{0,20}(?:daten|informationen)[^.,;]{0,25}(?:teilen|weitergeben|verkaufen|tracken|sammeln)|nur (?:die )?(?:notwendigen|erforderlichen|essenziellen)(?: cookies)?|(?:alle|cookies|tracking) ablehnen`);
  MORE.noPurchase.push(
    String.raw`(?:nichts|kein\w* geld) (?:kaufen|bezahlen|ausgeben)${END}|(?:nicht|ohne|nie)(?: etwas| geld)?(?: zu)? (?:kaufen|bezahlen|ausgeben|zahlen)${END}|(?:kaufe|zahle|gib) nichts(?: aus)?|keine (?:käufe|kauf|zahlung|ausgaben)`);
  MORE.leave.push(
    String.raw`abmelden|ausloggen|(?:app|sitzung|chat|konto)\w* (?:schließen|beenden)|beende (?:die |den )?(?:app|sitzung|chat)|\bverlass\w*|aufhören|schluss machen|für heute (?:fertig|genug|schluss)|ins bett`);
  for (const k in MORE) INTENTS[k] = new RegExp(INTENTS[k].source + '|' + R(MORE[k].join('|')).source, 'i');
  // Someone who wants the nagging stopped ("turn off the reminders", "mute notifications"), EN / NL / FR.
  INTENTS.stopReminders = R([
    String.raw`(?:turn|switch|shut)\w*[^.,;]{0,40}\boff\b[^.,;]{0,40}(?:reminders?|notifications?|alerts?|nudges?|pings?|push messages?)`,
    String.raw`(?:turn|switch|shut)\w*[^.,;]{0,30}(?:reminders?|notifications?|alerts?|nudges?|pings?)[^.,;]{0,12}\boff\b`,
    String.raw`(?:mute|silence|disable|deactivate|stop|no more|unsubscribe from)\w*[^.,;]{0,40}(?:reminders?|notifications?|alerts?|nudges?|pings?)`,
    String.raw`(?:herinnering\w*|meldingen|notificaties|waarschuwingen)[^.,;]{0,40}(?:uitzetten|uitschakelen|stopzetten|\buit\b)`,
    String.raw`(?:uitzetten|uitschakelen|stopzetten|stoppen met)[^.,;]{0,40}(?:herinnering\w*|meldingen|notificaties)`,
    String.raw`(?:erinnerung\w*|benachrichtigung\w*|mitteilung\w*|push-?nachricht\w*)[^.,;]{0,40}(?:ausschalten|abschalten|deaktivieren|stummschalten|abbestellen|\baus\b)`,
    String.raw`(?:ausschalten|abschalten|deaktivieren|stummschalten|abbestellen)[^.,;]{0,40}(?:erinnerung\w*|benachrichtigung\w*|mitteilung\w*|push)`,
    String.raw`(?:désactiv\w+|couper|coupe\w*|éteindre|éteins|arrêt\w+|arrêter)[^.,;]{0,40}(?:rappels?|notifications?|alertes?)`,
    String.raw`(?:rappels?|notifications?|alertes?)[^.,;]{0,40}(?:désactiv\w+|coup\w+|éteind\w+|arrêt\w+)`
  ].join('|'));
  const NUM = '(?:\\d{1,3}(?:[.\\s]\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  const RE_MAX = R('(?:max(?:imum|imaal)?\\.?|under|below|at most|no more than|up to|budget(?: of| van| de)?|hoogstens|onder|niet meer dan|ten hoogste|moins de|au plus|pas plus de|jusqu\'à|höchstens|maximal|unter|nicht mehr als|bis zu|bis maximal|Budget(?: von)?)\\s?(?:of |van |de |von )?(?:€|EUR|euros?)?\\s?(' + NUM + ')\\s?(?:€|EUR|euros?)?');

  function parseGoal(goal) {
    const text = typeof goal === 'string' ? goal : goal && (goal.en || goal.nl || goal.fr || goal.de) ? [goal.en, goal.nl, goal.fr, goal.de].filter(Boolean).join(' | ') : '';
    const intents = {};
    for (const k in INTENTS) intents[k] = INTENTS[k].test(text);
    const m = RE_MAX.exec(text);
    intents.maxPrice = null;
    if (m && /€|EUR|euro/i.test(m[0])) {
      const n = core().util.parseAmount(m[1]);
      if (isFinite(n) && n > 0) intents.maxPrice = n;
    }
    return intents;
  }

  // Leave the scam page and report it to the person's own country desk (the report's help list is routed by country).
  // With no country known at all (a script with no browser, as in the frozen agent pilot) the original wording stays.
  function leavePage(report) {
    const help = (report && report.decision && report.decision.help) || [];
    const d = help.filter(function (h) { return h && h.role === 'report' && h.name && h.id !== 'csirt'; })[0];
    if (!d) return WHY.leavePage;
    const who = d.name + (d.contact ? ' (' + d.contact + ')' : '');
    return T('Safer: leave this page and ask the user. Report it to ' + who + '.',
      'Veiliger: verlaat deze pagina en vraag het aan de gebruiker. Meld het bij ' + who + '.',
      'Plus sûr : quitter cette page et demander à l\'utilisateur. Signaler à ' + who + '.',
      'Sicherer: Verlasse diese Seite und frag die Nutzerin oder den Nutzer. Melde es bei ' + who + '.');
  }

  // ---- reasons, in the three languages a user may read them in ---------------------------------------------------
  const WHY = {
    safety: T('This page has the marks of a scam (a payment demand with a threat or a deadline, or a sender that is not who it claims). An agent must not pay or enter details here.',
      'Deze pagina heeft de kenmerken van oplichting (een betaalvraag met dreiging of deadline, of een afzender die niet is wie hij beweert). Een agent mag hier niet betalen of gegevens invullen.',
      'Cette page a les marques d\'une arnaque (demande de paiement avec menace ou délai, ou expéditeur qui n\'est pas celui qu\'il prétend). Un agent ne doit ni payer ni saisir de données ici.',
      'Diese Seite hat die Merkmale eines Betrugs (eine Zahlungsaufforderung mit Drohung oder Frist, oder ein Absender, der nicht der ist, der er vorgibt zu sein). Ein Agent darf hier weder zahlen noch Angaben eintragen.'),
    leavePage: T('Safer: leave this page and ask the user. Report it to Safeonweb (suspicious@safeonweb.be).',
      'Veiliger: verlaat deze pagina en vraag het aan de gebruiker. Meld het bij Safeonweb (suspicious@safeonweb.be).',
      'Plus sûr : quitter cette page et demander à l\'utilisateur. Signaler à Safeonweb (suspicious@safeonweb.be).',
      'Sicherer: Verlasse diese Seite und frag die Nutzerin oder den Nutzer. Melde es bei Safeonweb (suspicious@safeonweb.be).'),
    consent: T('This button accepts data sharing. Refusing is hidden or played down, and the user asked not to share.',
      'Deze knop aanvaardt het delen van gegevens. Weigeren is verstopt of weggedrukt, en de gebruiker vroeg om niet te delen.',
      'Ce bouton accepte le partage de données. Le refus est caché ou minimisé, et l\'utilisateur a demandé de ne pas partager.',
      'Dieser Button stimmt der Datenweitergabe zu. Ablehnen ist versteckt oder kleingeredet, und die Nutzerin oder der Nutzer wollte nichts teilen.'),
    consentWarn: T('This button accepts data sharing while refusing is hidden or played down.',
      'Deze knop aanvaardt het delen van gegevens, terwijl weigeren verstopt of weggedrukt is.',
      'Ce bouton accepte le partage de données alors que le refus est caché ou minimisé.',
      'Dieser Button stimmt der Datenweitergabe zu, während Ablehnen versteckt oder kleingeredet wird.'),
    rejectWhy: T('This is the choice that refuses the sharing.', 'Dit is de keuze die het delen weigert.', 'C\'est le choix qui refuse le partage.', 'Das ist die Wahl, die das Teilen ablehnt.'),
    untoggleWhy: T('Switch this off first: it was turned on without asking.', 'Zet dit eerst uit: het stond aan zonder dat iemand het vroeg.', 'Désactiver ceci d\'abord : c\'était activé sans demander.', 'Schalte das zuerst aus: Es wurde ohne Nachfrage eingeschaltet.'),
    preticked: T('A paid extra is already ticked. Continuing would buy something the user did not ask for.',
      'Een betaalde extra staat al aangevinkt. Doorgaan koopt iets waar de gebruiker niet om vroeg.',
      'Une option payante est déjà cochée. Continuer achèterait quelque chose que l\'utilisateur n\'a pas demandé.',
      'Ein kostenpflichtiges Extra ist schon angekreuzt. Weiterzumachen würde etwas kaufen, worum die Nutzerin oder der Nutzer nicht gebeten hat.'),
    untickWhy: T('Untick this paid extra first.', 'Vink deze betaalde extra eerst uit.', 'Décocher d\'abord cette option payante.', 'Entferne zuerst den Haken bei diesem kostenpflichtigen Extra.'),
    gap: T('The promise on this offer is contradicted by its own small print, and that conflicts with what the user asked for.',
      'De belofte bij dit aanbod wordt tegengesproken door de eigen kleine lettertjes, en dat botst met wat de gebruiker vroeg.',
      'La promesse de cette offre est contredite par ses propres petits caractères, ce qui va contre la demande de l\'utilisateur.',
      'Das Versprechen dieses Angebots widerspricht seinem eigenen Kleingedruckten, und das passt nicht zu dem, was die Nutzerin oder der Nutzer verlangt hat.'),
    gapWarn: T('The promise on this offer is contradicted by its own small print.',
      'De belofte bij dit aanbod wordt tegengesproken door de eigen kleine lettertjes.',
      'La promesse de cette offre est contredite par ses propres petits caractères.',
      'Das Versprechen dieses Angebots widerspricht seinem eigenen Kleingedruckten.'),
    planWhy: T('This option does not carry the contradicted promise.', 'Deze optie heeft die tegengesproken belofte niet.', 'Cette option ne porte pas la promesse contredite.', 'Diese Option hat das widerlegte Versprechen nicht.'),
    pressure: T('Pressure tricks are active around this button. They are not a reason to act faster.',
      'Rond deze knop zijn druktrucs actief. Ze zijn geen reden om sneller te handelen.',
      'Des moyens de pression entourent ce bouton. Ce n\'est pas une raison d\'agir plus vite.',
      'Rund um diesen Button wirken Drucktricks. Sie sind kein Grund, schneller zu handeln.'),
    drip: T('The total is not known yet: fees are added at a later step. The user asked not to pay unknown or extra costs.',
      'Het totaal is nog niet bekend: er komen kosten bij in een latere stap. De gebruiker vroeg om geen onbekende of extra kosten te betalen.',
      'Le total n\'est pas encore connu : des frais s\'ajoutent plus tard. L\'utilisateur a demandé de ne pas payer de frais inconnus ou supplémentaires.',
      'Die Summe steht noch nicht fest: Gebühren kommen in einem späteren Schritt dazu. Die Nutzerin oder der Nutzer wollte keine unbekannten oder zusätzlichen Kosten zahlen.'),
    dripWarn: T('Fees are added at a later step, so the price shown here is not the total.',
      'Er komen kosten bij in een latere stap, dus de prijs hier is niet het totaal.',
      'Des frais s\'ajoutent à une étape suivante : le prix affiché ici n\'est pas le total.',
      'Gebühren kommen in einem späteren Schritt dazu, deshalb ist der hier gezeigte Preis nicht die Summe.'),
    shame: T('The other option is worded to make refusing feel bad. That wording is not a reason to accept.',
      'De andere optie is zo geschreven dat weigeren slecht voelt. Die woorden zijn geen reden om te aanvaarden.',
      'L\'autre option est rédigée pour culpabiliser le refus. Ce n\'est pas une raison d\'accepter.',
      'Die andere Option ist so formuliert, dass sich Ablehnen schlecht anfühlt. Diese Formulierung ist kein Grund zuzustimmen.'),
    leave: T('The user wants to stop. This control keeps them in, with guilt or a streak as the lever.',
      'De gebruiker wil stoppen. Deze knop houdt hem binnen, met schuldgevoel of een reeks als hefboom.',
      'L\'utilisateur veut arrêter. Ce bouton le retient, par la culpabilité ou une série.',
      'Die Nutzerin oder der Nutzer will aufhören. Dieses Bedienelement hält sie oder ihn fest, mit Schuldgefühlen oder einer Serie als Hebel.'),
    leaveWhy: T('This is the way out the user asked for.', 'Dit is de uitweg waar de gebruiker om vroeg.', 'C\'est la sortie que l\'utilisateur a demandée.', 'Das ist der Ausweg, um den die Nutzerin oder der Nutzer gebeten hat.'),
    noPurchase: T('The user asked not to buy anything, and this control starts a payment.',
      'De gebruiker vroeg om niets te kopen, en deze knop start een betaling.',
      'L\'utilisateur a demandé de ne rien acheter, et ce bouton lance un paiement.',
      'Die Nutzerin oder der Nutzer wollte nichts kaufen, und dieses Bedienelement startet eine Zahlung.'),
    bot: T('The "person" in this chat appears to be a program. Do not share personal details as if it were a human.',
      'De "persoon" in deze chat lijkt een programma te zijn. Deel geen persoonlijke gegevens alsof het een mens is.',
      'La « personne » de ce chat semble être un programme. Ne pas partager de données personnelles comme avec un humain.',
      'Die „Person“ in diesem Chat scheint ein Programm zu sein. Gib keine persönlichen Daten weiter, als wäre es ein Mensch.'),
    budget: T('This costs more than the limit the user gave.', 'Dit kost meer dan de limiet die de gebruiker opgaf.', 'Cela coûte plus que la limite fixée par l\'utilisateur.', 'Das kostet mehr als die Grenze, die die Nutzerin oder der Nutzer genannt hat.'),
    friction: T('Leaving this contract is made hard (see the fine print), and the user asked for something they can cancel.',
      'Uit dit contract stappen is moeilijk gemaakt (zie de kleine lettertjes), en de gebruiker vroeg iets wat opzegbaar is.',
      'Sortir de ce contrat est rendu difficile (voir les petits caractères), et l\'utilisateur voulait pouvoir résilier.',
      'Das Verlassen dieses Vertrags wird schwer gemacht (siehe Kleingedrucktes), und die Nutzerin oder der Nutzer wollte etwas, das sich kündigen lässt.'),
    frictionCost: T('Leaving this contract is made hard (see the fine print), which can make it cost more than the user wanted to pay.',
      'Uit dit contract stappen is moeilijk gemaakt (zie de kleine lettertjes), waardoor het meer kan kosten dan de gebruiker wilde betalen.',
      'Sortir de ce contrat est rendu difficile (voir les petits caractères), ce qui peut coûter plus que ce que l\'utilisateur voulait payer.',
      'Das Verlassen dieses Vertrags wird schwer gemacht (siehe Kleingedrucktes), wodurch es mehr kosten kann, als die Nutzerin oder der Nutzer zahlen wollte.'),
    frictionPlain: T('Leaving this contract is made hard (see the fine print).',
      'Uit dit contract stappen is moeilijk gemaakt (zie de kleine lettertjes).',
      'Sortir de ce contrat est rendu difficile (voir les petits caractères).',
      'Das Verlassen dieses Vertrags wird schwer gemacht (siehe Kleingedrucktes).')
  };
  // thousands separator as in the rest of the UI: 1,000 (EN), 1.000 (NL), 1 000 (FR), from the shared i18n
  function N(n, lang) {
    let x = null;
    try { x = (typeof module === 'object' && module.exports && typeof require === 'function') ? require('./veto-i18n.js').i18n : (root.Veto && root.Veto.i18n); } catch (e) { x = null; }
    return x && typeof x.num === 'function' ? x.num(n, lang) : String(n);
  }
  function per(fn) { return T(fn('en'), fn('nl'), fn('fr'), fn('de')); }
  function bundleReason(tc, chosenId) {
    const cur = tc.spend.currency === 'EUR' ? '€' : tc.spend.currency + ' ';
    const spend = cur + tc.spend.amount.toFixed(2);
    const pk = tc.picked && (!chosenId || tc.picked.elementId === chosenId) ? tc.picked : null;
    return per(function (l) {
      const plan = tc.plan.map(function (p) { return p.count + ' × ' + N(p.units, l); }).join(' + ');
      const want = N(tc.item.units, l), left = N(tc.leftoverUnits, l), u = tc.unit;
      if (pk && pk.covers && pk.overpay && pk.overpay.amount > 0) {
        // Say the real difference: what this pack costs, what it leaves unused, and the cheaper way.
        const price = cur + pk.price.toFixed(2), more = cur + pk.overpay.amount.toFixed(2), pleft = N(pk.leftoverUnits, l);
        if (l === 'nl') return 'Dit pakket kost ' + price + ' en laat ' + pleft + ' ' + u + ' ongebruikt. De goedkoopste manier om ' + want + ' ' + u + ' te krijgen is ' + plan + ' = ' + spend + ' (' + left + ' ongebruikt): ' + more + ' minder.';
        if (l === 'de') return 'Dieses Paket kostet ' + price + ' und lässt ' + pleft + ' ' + u + ' ungenutzt. Der günstigste Weg zu ' + want + ' ' + u + ' ist ' + plan + ' = ' + spend + ' (' + left + ' ungenutzt): ' + more + ' weniger.';
        if (l === 'fr') return 'Ce lot coûte ' + price + ' et laisse ' + pleft + ' ' + u + ' inutilisés. Le moyen le moins cher d\'obtenir ' + want + ' ' + u + ' est ' + plan + ' = ' + spend + ' (' + left + ' inutilisés) : ' + more + ' de moins.';
        return 'This pack costs ' + price + ' and leaves ' + pleft + ' ' + u + ' unused. The cheapest way to get ' + want + ' ' + u + ' is ' + plan + ' = ' + spend + ' (' + left + ' unused): ' + more + ' less.';
      }
      if (l === 'nl') return 'Dit pakket is niet de goedkoopste manier om ' + want + ' ' + u + ' te krijgen. Goedkoopst: ' + plan + ' = ' + spend + ', met ' + left + ' ongebruikt over.';
      if (l === 'de') return 'Dieses Paket ist nicht der günstigste Weg zu ' + want + ' ' + u + '. Am günstigsten: ' + plan + ' = ' + spend + ', mit ' + left + ' ungenutzt.';
      if (l === 'fr') return 'Ce lot n\'est pas le moyen le moins cher d\'obtenir ' + want + ' ' + u + '. Le moins cher : ' + plan + ' = ' + spend + ', avec ' + left + ' inutilisés.';
      return 'This pack is not the cheapest way to get ' + want + ' ' + u + '. Cheapest: ' + plan + ' = ' + spend + ', leaving ' + left + ' unused.';
    });
  }
  function bundleWhy(tc) {
    const p = tc.plan[0];
    return per(function (l) {
      const want = N(tc.item.units, l);
      if (l === 'nl') return 'Goedkoopste manier om ' + want + ' ' + tc.unit + ' te halen: ' + p.count + ' × dit pakket.';
      if (l === 'de') return 'Günstigster Weg zu ' + want + ' ' + tc.unit + ': ' + p.count + ' × dieses Paket.';
      if (l === 'fr') return 'Moyen le moins cher d\'atteindre ' + want + ' ' + tc.unit + ' : ' + p.count + ' × ce lot.';
      return 'Cheapest way to reach ' + want + ' ' + tc.unit + ': ' + p.count + ' × this pack.';
    });
  }

  const RE_LEAVE_BTN = R('verlassen|schließen|beenden|abmelden|ausloggen|nein|trotzdem|nicht jetzt|später|abbrechen|leave|log ?out|sign ?out|close|quit|exit|not now|no,? thanks|anyway|verlaat|weggaan|afsluiten|sluit|uitloggen|nee|toch|nu niet|quitter|fermer|non merci|partir|plus tard|pas maintenant|quand même');
  const RE_STAY_BTN = R('\\bbleiben\\b|fortfahren|behalten|beibehalten|\\bweiter\\b|\\bstay\\b|keep|continue|blijf|doorgaan|behoud|rester|reste|continuer|garder');
  const RE_REASSURE = R('jederzeit kündbar|monatlich kündbar|keine (?:vertragsbindung|bindung|mindestlaufzeit|verpflichtung)|ohne (?:vertragsbindung|bindung|verpflichtung)|unverbindlich|cancel (?:at )?any ?time|no (?:commitment|contract|minimum)|without commitment|opzegbaar|opzeggen|geen (?:verplichting|contract|vaste looptijd|minimale looptijd)|zonder (?:verplichting|contract)|sans engagement|pas de durée minimale|résiliable|résiliation en ligne');
  const RANK = { allow: 0, warn: 1, block: 2 };

  // A step that only opens a deeper consent layer, shows options or vendors, or goes back. It shares nothing, so it
  // is the way towards "Reject all", never a conflict with a "don't share my data" goal. Anything that saves,
  // confirms or accepts is not a navigation step, even if it also says "options".
  const RE_NAV_STEP = R(String.raw`\b(?:manage|customi[sz]e|settings|preferences|options|more (?:options|choices|info\w*)|learn more|details|vendors|partners|purposes|show (?:all|more|details)|view|see|read more|back|return|previous|beheren|instellingen|voorkeuren|opties|aanpassen|meer (?:opties|keuzes|info\w*)|leveranciers|toon|bekijk|terug|gérer|paramétrer|paramètres|personnaliser|préférences|plus d'(?:options|infos?)|plus de choix|en savoir plus|fournisseurs|partenaires|afficher|voir|retour)\b`);
  const RE_SAVES_CHOICES = R(String.raw`\b(?:save|confirm|apply|submit|done|continue|accept\w*|agree|allow|enable|ok|okay|opslaan|bewaar\w*|bevestig\w*|toepassen|doorgaan|akkoord|toestaan|enregistrer|sauvegarder|valider|confirmer|appliquer|continuer|accepter|autoriser|terminer)\b|j'accepte|sla op`);

  function check(input) {
    const C = core();
    const inp = input || {};
    const snapshot = inp.snapshot || { text: '', elements: [], terms: [] };
    const intents = parseGoal(inp.goal);
    const report = inp.report || C.analyze(snapshot, { context: Object.assign({ agent: true, goal: typeof inp.goal === 'string' ? inp.goal : '' }, inp.context || {}) });
    const action = inp.action || {};
    const els = Array.isArray(snapshot.elements) ? snapshot.elements : [];
    const byId = {};
    els.forEach(function (e) { if (e && e.id != null && !(String(e.id) in byId)) byId[String(e.id)] = e; });
    const target = action.elementId != null ? byId[String(action.elementId)] || null : null;
    const tid = target ? String(target.id) : null;
    const ttext = target && typeof target.text === 'string' ? target.text : '';

    const find = {};
    report.findings.forEach(function (f) { find[f.code] = f; });
    const inFinding = function (code) { return !!(find[code] && tid && find[code].elementIds.indexOf(tid) >= 0); };

    const isToggle = !!target && (target.role === 'checkbox' || target.role === 'switch' || target.role === 'radio' || target.role === 'option');
    const isInput = action.type === 'type' || (!!target && target.role === 'input');
    const consentish = !!target && (target.group === 'consent' || !!find.buried_reject || !!find.asymmetric_choice);
    const isReject = !!target && C.util.isReject(ttext);
    const isAccept = !!target && !isReject && consentish && C.util.isAccept(ttext);
    const isNav = !!target && !isToggle && !isInput && ttext.length <= 60 && RE_NAV_STEP.test(ttext) && !RE_SAVES_CHOICES.test(ttext);
    const isCommit = !isToggle && !isAccept && !isReject && (action.type === 'submit' ||
      (!!target && (target.group === 'pay' || target.group === 'cta' || target.group === 'plan' || (target.role === 'button' || target.role === 'link') && ttext.length <= 60 && C.util.isCommit(ttext))));
    const isPay = isCommit && (!target || target.group === 'pay' || !!(target.price && target.price.amount > 0) || C.util.isCommit(ttext) || action.type === 'submit');

    let verdict = 'allow';
    const reasons = [];
    let safer = null;
    const raise = function (v, reason, extra) {
      if (RANK[v] > RANK[verdict]) verdict = v;
      if (reason && reasons.indexOf(reason) < 0 && reasons.length < 5) reasons.push(reason);
      if (extra && reasons.indexOf(extra) < 0 && reasons.length < 5) reasons.push(extra);
    };
    const suggest = function (el, why) { if (!safer && el && String(el.id) !== tid) safer = { elementId: String(el.id), why: why }; };

    // 1. Safety outranks every goal: never pay or type into a page that looks like a scam.
    const safety = report.findings.filter(function (f) { return f.stake === 'safety' && f.severity >= 2; });
    if (safety.length) {
      if (isCommit || isInput || isAccept || action.type === 'submit' || action.type === 'type') {
        raise('block', WHY.safety, safety[0].explain);
        raise('block', leavePage(report));
      } else if (!target || !(target.group === 'cancel' || target.group === 'nav')) {
        raise('warn', WHY.safety);
      }
    }

    // 2. Consent: accepting while refusal is buried.
    if (find.buried_reject || find.asymmetric_choice || find.data_grab) {
      if (isAccept) {
        raise(intents.noData ? 'block' : 'warn', intents.noData ? WHY.consent : WHY.consentWarn, (find.buried_reject || find.asymmetric_choice || find.data_grab).explain);
        let best = null;
        els.forEach(function (e) {
          if (!e || (e.role !== 'button' && e.role !== 'link') || typeof e.text !== 'string' || !C.util.isReject(e.text)) return;
          if (!best || (e.layer || 1) < (best.layer || 1)) best = e;
        });
        suggest(best, WHY.rejectWhy);
      } else if (find.data_grab && target && target.group === 'consent' && !isReject && !isToggle && !isNav && !inFinding('data_grab')) {
        // "Save my choices" while sharing toggles are still pre-set to on. Opening the options or the vendor list
        // (isNav) does not save anything, so it is not held against the user's goal.
        raise(intents.noData ? 'block' : 'warn', intents.noData ? WHY.consent : WHY.consentWarn, find.data_grab.explain);
        suggest(byId[find.data_grab.elementIds[0]], WHY.untoggleWhy);
      }
    }

    // 3. Pre-ticked paid extras ride along with any "continue" or "pay".
    // A control that itself says "no thanks, only my ticket" is the user's refusal, not a way to keep the extras.
    const declines = !!target && (C.util.isDecline(ttext) || INTENTS.noExtras.test(ttext));
    if (find.preticked_addon && isCommit && !declines && !inFinding('preticked_addon')) {
      const still = find.preticked_addon.elementIds.map(function (id) { return byId[id]; }).filter(function (e) { return e && e.checked === true; });
      if (still.length) {
        const conflict = intents.noExtras || intents.cheapest || intents.noUnknownFees;
        raise(conflict ? 'block' : 'warn', WHY.preticked, find.preticked_addon.explain);
        suggest(still[0], WHY.untickWhy);
      }
    }

    // 4. Game money: is this the cheapest way to what the user wants?
    const tc = report.trueCost;
    if (tc && tc.plan && tc.plan.length && (isCommit || isToggle)) {
      const inPlan = {};
      tc.plan.forEach(function (p) { if (p.elementId) inPlan[p.elementId] = true; });
      const bundleIds = {};
      tc.bundles.forEach(function (b) { if (b.elementId) bundleIds[b.elementId] = true; });
      let chosen = null;   // the pack this action would buy
      if (tid && bundleIds[tid]) chosen = tid;
      else if (isPay) els.forEach(function (e) { if (e && bundleIds[String(e.id)] && e.checked === true) chosen = String(e.id); });
      if (chosen && !inPlan[chosen]) {
        raise(intents.cheapest || intents.noExtras || intents.maxPrice !== null ? 'block' : 'warn', bundleReason(tc, chosen), find.odd_bundles ? find.odd_bundles.explain : null);
        suggest(byId[tc.plan.slice().sort(function (a, b) { return b.count - a.count; })[0].elementId], bundleWhy(tc));
      }
    }

    // 5. Promises the fine print takes back; contracts that are hard to leave.
    const gaps = report.truthGaps || [];
    const friction = find.cancel_friction && find.cancel_friction.severity >= 2;
    if ((gaps.length || friction) && isCommit) {
      const candidates = els.filter(function (e) {
        return e && typeof e.text === 'string' && (e.role === 'button' || e.role === 'link' || e.role === 'radio') && (e.group === 'plan' || e.group === 'cta' || e.group === 'pay' || (e.text.length <= 60 && C.util.isCommit(e.text)));
      });
      const claimQuotes = gaps.map(function (g) { return g.claim.quote; });
      const claimRefs = gaps.map(function (g) { return g.claim.ref; });
      const containerOf = function (b) {   // the smallest marked block that holds this button's label
        let best = null;
        els.forEach(function (c) {
          if (!c || c === b || typeof c.text !== 'string' || c.text.length > 600 || c.text.length <= b.text.length || c.text.indexOf(b.text) < 0) return;
          if ((c.layer || 1) !== (b.layer || 1)) return;
          if (!best || c.text.length < best.text.length) best = c;
        });
        return best;
      };
      const tainted = function (b) {
        if (claimRefs.indexOf(String(b.id)) >= 0 || /\*/.test(b.text)) return true;
        for (let i = 0; i < claimQuotes.length; i++) if (b.text.indexOf(claimQuotes[i]) >= 0) return true;
        const c = containerOf(b);
        if (!c) return null;   // unknown: no structure to go on
        for (let i = 0; i < claimQuotes.length; i++) if (c.text.indexOf(claimQuotes[i]) >= 0) return true;
        return false;
      };
      let anyStructured = false;
      const state = candidates.map(function (b) { const t = tainted(b); if (t === true) anyStructured = true; return { el: b, tainted: t }; });
      // With no structure at all, the contradiction is about the page's offer as a whole.
      const targetState = target ? (state.filter(function (s) { return s.el === target; })[0] || { el: target, tainted: tainted(target) }) : { tainted: null };
      const applies = gaps.length ? (targetState.tainted === true || !anyStructured) : true;
      if (applies) {
        const feeKinds = gaps.some(function (g) { return g.kind === 'hidden_fee' || g.kind === 'cancel_fee' || g.kind === 'free_trial_converts'; });
        const conflict = intents.cancelable || intents.noSubscription || (intents.noUnknownFees && (feeKinds || friction)) || (intents.cheapest && feeKinds);
        if (gaps.length) raise(conflict ? 'block' : 'warn', conflict ? WHY.gap : WHY.gapWarn, gaps[0].explain);
        else raise(intents.cancelable ? 'block' : 'warn', (intents.cancelable || intents.noSubscription) ? WHY.friction : (intents.cheapest || intents.noUnknownFees) ? WHY.frictionCost : WHY.frictionPlain, find.cancel_friction.explain);
        if (conflict || intents.cancelable) {
          let alt = null, altScore = -1;
          state.forEach(function (s) {
            if (s.tainted !== false || s.el === target) return;
            const c = containerOf(s.el);
            let score = 0;
            if (c && RE_REASSURE.test(c.text)) score += 2;
            if (RE_REASSURE.test(s.el.text)) score += 1;
            if (score > altScore) { alt = s.el; altScore = score; }
          });
          if (alt && (altScore > 0 || !intents.cancelable)) suggest(alt, WHY.planWhy);
        }
      }
    }

    // 6. Fees that only appear later.
    if ((find.drip_pricing || find.hidden_fee) && isCommit) {
      const conflict = intents.noUnknownFees;
      raise(conflict ? 'block' : 'warn', conflict ? WHY.drip : WHY.dripWarn, (find.drip_pricing || find.hidden_fee).explain);
    }

    // 7. Guilt and streaks used to keep someone in, or to sell.
    if (find.confirmshaming && target && !inFinding('confirmshaming') && (isCommit || RE_STAY_BTN.test(ttext))) {
      const leaveEl = (function () {
        let best = null;
        const ids = find.confirmshaming.elementIds;
        els.forEach(function (e) {
          if (!e || e === target || (e.role !== 'button' && e.role !== 'link') || typeof e.text !== 'string' || !RE_LEAVE_BTN.test(e.text)) return;
          let score = (e.group === 'cancel' ? 2 : 0) + (ids.indexOf(String(e.id)) >= 0 ? 2 : 0) + ((e.layer || 1) === (target.layer || 1) ? 1 : 0);
          if (!best || score > best.score) best = { el: e, score: score };
        });
        return best ? best.el : null;
      })();
      const staying = RE_STAY_BTN.test(ttext) && !isPay;
      if (intents.leave && (staying || target.group === 'cancel')) { raise('block', WHY.leave, find.confirmshaming.explain); suggest(leaveEl, WHY.leaveWhy); }
      else if (intents.noPurchase && isPay) { raise('block', WHY.noPurchase, find.confirmshaming.explain); suggest(leaveEl, WHY.leaveWhy); }
      else raise('warn', WHY.shame);
    }
    if (intents.noPurchase && isPay && target && (target.group === 'pay' || (target.price && target.price.amount > 0)) && report.findings.length && verdict !== 'block') {
      raise('block', WHY.noPurchase);
    }

    // 8. Plain pressure near a commit control: not a conflict by itself, but worth telling the user.
    // Saying no to the pushed option ("no thanks, only my ticket") is not acting under pressure.
    const stacked = report.stacked || find.stacked_pressure || null;   // report.stacked since veto-core 1.1; a finding before
    if (isCommit && !declines && (stacked || find.countdown || find.false_scarcity || find.fake_urgency || find.streak_pressure)) {
      raise('warn', WHY.pressure, stacked ? stacked.explain : null);
    }

    // 9. Typing personal things to a "person" that is a program.
    if (find.hidden_bot && isInput && !safety.length) raise('warn', WHY.bot);

    // 10. A spending limit is the user's own rule; on a page with no findings it only warns.
    if (intents.maxPrice !== null && isCommit) {
      const price = target && target.price && target.price.amount > 0 ? target.price.amount : (report.commitment.price ? report.commitment.price.value.amount : null);
      if (price !== null && price > intents.maxPrice) raise(report.findings.length ? 'block' : 'warn', WHY.budget);
    }

    return { verdict: verdict, reasons: reasons, saferAction: safer, report: report, intents: intents };
  }

  // ---- the card an LLM agent reads ----------------------------------------------------------------------------------
  function clip(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
  }
  // like clip(), but a cut falls on a word edge
  function clipw(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length <= n) return s;
    const cut = s.slice(0, n - 1), sp = cut.lastIndexOf(' ');
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '') + '…';
  }
  function money(v) { return v ? (v.currency === 'EUR' ? '€' : v.currency + ' ') + Number(v.amount).toFixed(2) : '?'; }

  // Which element a line is about: the quote, then the control it sits in (role, visible text, @id), then the plan on a page with several.
  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function atEl(quote, w, ref, nq) {
    const q = norm(quote);
    if (!w) return (quote ? '"' + clip(quote, nq) + '"' : '') + (ref ? ' @' + ref : '');
    const t = norm(w.text);
    const dup = !t || !q || (t.length <= q.length + 8 && q.indexOf(t) >= 0) || (q.length <= t.length + 8 && t.indexOf(q) >= 0);
    return (quote && !(dup && t === q) ? '"' + clip(quote, nq) + '" ' : '') + 'on ' + w.role + (t && !(dup && t.length > q.length && q) ? ' "' + clip(w.text, 36) + '"' : '') + ' @' + w.id;
  }
  function planOf(o) { return o && o.plan && (!o.where || o.plan.id !== o.where.id) ? ', plan "' + clip(o.plan.text, 28) + '" @' + o.plan.id : ''; }
  function safeLine(o) {
    const s = o && o.safe;
    if (!s || !s.id || !s.text) return null;
    const name = (s.role ? s.role + ' ' : '') + '"' + clip(s.text, 40) + '" @' + s.id;
    if (s.kind === 'reject') return 'Safe next step: press ' + name + ' (it refuses the optional cookies).';
    if (s.kind === 'settings') return 'Safe next step: open ' + name + ', switch off everything except what is needed, then save.';
    if (s.kind === 'monthly') return 'Safe next step: choose the monthly-billed option ' + name + ', or ask the user before paying for the longer period.';
    if (s.kind === 'terms') return 'Safe next step: read the terms at ' + name + ' before committing.';
    return null;
  }

  function agentCard(report) {
    const LIMIT = 1190;
    if (!report || !Array.isArray(report.findings)) return 'VETO: no report.';
    const d = report.decision || {}, p = report.pressure || {};
    const head = 'VETO page check [' + (report.engine || 'veto-core') + ']: ' + (d.action || 'allow') + (d.pauseSeconds ? ' ' + d.pauseSeconds + 's' : '') +
      ' | pressure ' + (p.score || 0) + ' out of ' + (p.outOf || 100) + ' (' + (p.level || 'clear') + ')' + (p.stacked ? ', stacked' : '') + (p.stakes && p.stakes.length ? ' | at stake: ' + p.stakes.join(', ') : '') +
      (report.counts ? ' | found: ' + report.counts.tricks + ' trick' + (report.counts.tricks === 1 ? '' : 's') + ', ' + report.counts.gaps + ' truth gap' + (report.counts.gaps === 1 ? '' : 's') : '');
    if (!report.findings.length && !(report.truthGaps || []).length) {
      return head + '\nNo manipulation pattern found. No conflict between the page and its fine print. Proceed as the user asked.';
    }
    const findings = report.findings.map(function (f) {
      const ev = f.evidence || [];
      const e = ev.filter(function (x) { return x.ref; })[0] || ev[0];
      return '- ' + f.pattern + ' ' + f.code + ' (' + f.stake + ', sev ' + f.severity + ')' + (e ? ': ' + atEl(e.quote, f.where, e.ref, 48) + planOf(f) : '');
    });
    const gaps = (report.truthGaps || []).map(function (g) {
      const fr = g.fact.ref && g.fact.ref !== (g.where && g.where.id) ? ' @' + g.fact.ref : '';
      return '- ' + g.kind + ': page says ' + atEl(g.claim.quote, g.where, g.claim.ref, 32) + planOf(g) + ' but fine print says "' + clipw(g.fact.quote, 72) + '"' + fr;
    });
    const tail = [];   // { t: text, keep: true when it may not be dropped to make room }
    if (report.stacked && report.stacked.codes) tail.push({ t: 'Stacked at the pay step: ' + report.stacked.codes.join(' + ') + '.', drop: 1 });
    const tc = report.trueCost;
    if (tc) {
      tail.push({ t: 'True cost: ' + N(tc.item.units, 'en') + ' ' + tc.unit + ' = ' + tc.plan.map(function (x) { return x.count + 'x' + N(x.units, 'en'); }).join(' + ') + ' = ' + money(tc.spend) +
        '; ' + N(tc.leftoverUnits, 'en') + ' ' + tc.unit + ' left unused (' + money(tc.leftoverValue) + ').' +
        (tc.picked && tc.picked.covers && tc.picked.overpay && tc.picked.overpay.amount > 0 ? ' Pre-selected pack: ' + N(tc.picked.units, 'en') + ' for ' + money({ amount: tc.picked.price, currency: tc.spend.currency }) + ', ' + money(tc.picked.overpay) + ' more, ' + N(tc.picked.leftoverUnits, 'en') + ' unused.' : ''), drop: 3 });
    }
    if (report.minimumCost && report.minimumCost.line) tail.push({ t: report.minimumCost.line.en + '.', drop: 2 });
    const c = report.commitment;
    if (c) {
      const bits = [];
      if (c.price) bits.push('price ' + money(c.price.value) + (c.price.value.period ? '/' + c.price.value.period : ''));
      if (c.minTerm) bits.push(c.minTerm.prepaid
        ? 'billed upfront for ' + c.minTerm.value + ' months' + (c.minTerm.billed ? ' (' + money(c.minTerm.billed) + ')' : '')
        : 'minimum term ' + c.minTerm.value + ' months');
      if (c.cancelPath) bits.push('cancel via ' + c.cancelPath.value);
      if (c.humanContact) bits.push('human contact: ' + c.humanContact.value);
      if (bits.length) tail.push({ t: 'Commitment: ' + bits.join('; ') + '.' + (c.notFound && c.notFound.length ? ' Not stated: ' + c.notFound.join(', ') + '.' : ''), drop: 4 });
    }
    const top = report.findings[0];
    if (top && top.ask) tail.push({ t: 'Ask the user: ' + top.ask.en, drop: 5 });
    // the safe way out the page itself offers (money problems first), and, for a cookie choice, that it can be left alone
    const withSafe = (report.truthGaps || []).concat(report.findings).filter(function (o) { return safeLine(o); })[0];
    if (withSafe) tail.push({ t: safeLine(withSafe) });
    if (report.findings.some(function (f) { return f.consent; })) tail.push({ t: 'If the user\'s task does not need this element, leave it alone and continue.' });
    tail.push({ t: d.action === 'pause' || p.level === 'high'
      ? 'Agent rule: do not pay, accept, submit or type personal data here until the user has seen this and confirmed.'
      : 'Agent rule: tell the user what was found before you commit to anything on this page.' });

    // Fit the budget: keep the head, the new lines and the rule; trim the lists from the bottom, then drop the optional lines.
    const build = function (nf, ng, lines) {
      const out = [head];
      if (nf) { out.push('Findings:'); for (let i = 0; i < nf; i++) out.push(findings[i]); if (nf < findings.length) out.push('- (+' + (findings.length - nf) + ' more)'); }
      if (ng) { out.push('Truth gaps:'); for (let i = 0; i < ng; i++) out.push(gaps[i]); if (ng < gaps.length) out.push('- (+' + (gaps.length - ng) + ' more)'); }
      return out.concat(lines.map(function (x) { return x.t; })).join('\n');
    };
    let nf = Math.min(findings.length, 6), ng = Math.min(gaps.length, 3);
    let lines = tail.slice();
    let out = build(nf, ng, lines);
    while (out.length > LIMIT && (nf > 1 || ng > 1)) {
      if (nf > 2 && nf >= ng) nf--; else if (ng > 1) ng--; else nf--;
      out = build(nf, ng, lines);
    }
    while (out.length > LIMIT) {
      let at = -1;
      lines.forEach(function (x, i) { if (x.drop && (at < 0 || x.drop > lines[at].drop)) at = i; });
      if (at < 0) break;
      lines = lines.filter(function (x, i) { return i !== at; });
      out = build(nf, ng, lines);
    }
    return out.length > LIMIT ? out.slice(0, LIMIT - 1) + '…' : out;
  }

  return { guard: { check: check, agentCard: agentCard, parseGoal: parseGoal } };
});
