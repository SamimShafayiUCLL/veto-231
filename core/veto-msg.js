/* Veto message check: "forward it to Veto before you answer".
   Reads one text message (SMS, WhatsApp, DM, e-mail body) and says how it pressures you, in EN/NL/FR/DE.

   Veto.checkMessage(text, { lang?, minor?, useTiny?, omitted? }) -> {   (omitted: characters the caller left out; they count as unread)
     engine, ms, lang (detected language of the message), verdict: 'safe'|'unread'|'care'|'suspicious'|'scam'|'danger', score 0..100,
     unread: null | { why: 'language', lang } (the words are in a language Veto does not read; verdict 'unread' when nothing else was found),
     care: the writer spoke of wanting to die or of hurting themselves (verdict 'care', or a scam/danger that keeps the crisis line),
     title: {en,nl,fr,de} | null (care only),
     findings: [{ code, stake, severity 1..3, evidence: [{ quote, at }], title, explain, ask: {en,nl,fr} }],
     links: [{ url, host, at, risk: 'low'|'medium'|'high', why: [{en,nl,fr}] }],
     help: [{ id, name, contact, url, note: {en,nl,fr} }],
     ask: {en,nl,fr}            the one question worth asking now
     lead: {en,nl,fr} | null    said first (danger: "It is not your fault.")
     steps: { en:[3], nl:[3], fr:[3], de:[3] }  what to do now
     stakes: ['money', ...], tiny: { label, p, quote } | null, quotesVerified: bool,
     truncated: bool, incomplete: bool   text or links were left unchecked: the verdict is never "safe" then
   }
   Veto.msg = { check, trustMessage(result, text, lang, opts), redact(text), extractLinks(text), hostRisk(host, ctx), verifyQuotes(result, text), CODES, HELP, version }

   General rules, not keyed to any sample: families of wording (delivery fees, bank and government impersonation,
   code requests, "new number" family scams, sure-profit investments, prizes, pay-to-start jobs, money mules,
   threats to share pictures, secrecy, gift-card and crypto payments) plus link checks on the host name.
   Every quote is a verbatim substring of the input. Links are read as text and never opened or fetched.
   Pure, synchronous, no DOM. UMD: classic browser script and require() in Node. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const ENGINE = 'veto-msg@1.2.0';
  const MAX_CHARS = 8000;
  const isNode = typeof module === 'object' && module.exports;
  function tinyApi() {
    try {
      if (isNode) { const t = require('./veto-tiny.js'); return t && t.tiny ? t.tiny : null; }
      return root.Veto && root.Veto.tiny ? root.Veto.tiny : null;
    } catch (e) { return null; }
  }
  const now = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };
  // French has two registers: fr is "vous" (adults), frTu is "tu" (used when the person is under 16). German is always "du".
  // T(en, nl, fr, de) or T(en, nl, fr, frTu, de): the last argument is German.
  const T = function (en, nl, fr, a, b) {
    const o = { en: en, nl: nl, fr: fr };
    if (b !== undefined) { if (a) o.frTu = a; o.de = b; } else if (a !== undefined) o.de = a;
    return o;
  };
  const joinT = function (a, b) { return T(a.en + ' ' + b.en, a.nl + ' ' + b.nl, a.fr + ' ' + b.fr, (a.frTu || a.fr) + ' ' + (b.frTu || b.fr), (a.de || a.en) + ' ' + (b.de || b.en)); };
  // the words for one person: { en, nl, fr, de } with French in "tu" for under-16 and "vous" otherwise
  function loc(o, minor) { return o ? { en: o.en, nl: o.nl, fr: (minor && o.frTu) ? o.frTu : o.fr, de: o.de || o.en } : o; }

  // ------------------------------------------------------------------------------------------------------------
  // Folding: lower case, no accents, straight quotes, collapsed spaces, zero-width characters dropped.
  // map[k] is the index in the original text of folded character k, so every quote is cut from the original.
  // ------------------------------------------------------------------------------------------------------------
  const FOLD = Object.create(null);
  function foldChar(c) {
    let m = FOLD[c];
    if (m !== undefined) return m;
    const code = c.charCodeAt(0);
    if (/[‘’‚‛ʼ`´′]/.test(c)) m = "'";
    else if (/[“”„«»″]/.test(c)) m = '"';
    else if (/[‐-―−]/.test(c)) m = '-';
    else if (/[​-‍⁠﻿­]/.test(c)) m = '';
    else if (c === 'ß') m = 'ss';
    else if (/\s/.test(c)) m = ' ';
    else if (code >= 0xD800 && code <= 0xDFFF) m = c;
    else { const d = c.normalize('NFD').charAt(0).toLowerCase().charAt(0); m = d || c; }
    FOLD[c] = m;
    return m;
  }
  function fold(text) {
    let out = '';
    const map = [];
    let lastSpace = true, lastNl = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\n' || c === '\r') {
        if (lastSpace && out.length && !lastNl) { out = out.slice(0, -1) + '\n'; map[map.length - 1] = i; lastNl = true; }
        else if (!lastSpace) { out += '\n'; map.push(i); lastSpace = true; lastNl = true; }
        continue;
      }
      const code = c.charCodeAt(0);
      let m;
      if (code < 128) m = (code >= 65 && code <= 90) ? String.fromCharCode(code + 32) : (c === '\t' ? ' ' : c);
      else m = foldChar(c);
      if (m === '') continue;
      if (m === ' ') { if (lastSpace) continue; lastSpace = true; lastNl = false; out += ' '; map.push(i); continue; }
      lastSpace = false; lastNl = false;
      out += m; for (let q = 0; q < m.length; q++) map.push(i);
    }
    return { s: out, map: map };
  }

  // ------------------------------------------------------------------------------------------------------------
  // Lexicons (folded: lower case, no accents; ß is ss). EN / NL / FR / DE.
  // ------------------------------------------------------------------------------------------------------------
  const W = function (n) { return '[^\\n!?]{0,' + n + '}?'; };
  const WS = '(?:\\S+ ){0,'; // + n + '}?'
  const ws = function (n) { return WS + n + '}?'; };
  const re = function (src, flags) { return new RegExp(src, flags || 'g'); };

  const POSS = '(?:your|you|ur|uw|je|jouw|votre|vos|ton|ta|tes|ihr|ihre|ihren|dein|deine|deinen)';
  const AMOUNT = '(?:[€$£] ?\\d[\\d.,]*|\\b\\d[\\d.,]* ?(?:€|eur\\b|euros?\\b|\\$|£))';
  const RX_AMOUNT = re(AMOUNT);

  // delivery
  const PARCEL = '\\b(?:parcels?|packages?|shipments?|delivery|courier|pakket\\w*|pakje\\w*|zending\\w*|levering|bezorging|koerier|colis|envoi|livraison|livreur|paket\\w*|sendung|zustellung|lieferung)\\b';
  const FEE = '\\b(?:fees?|charges?|customs|duty|duties|postage|shipping (?:costs?|fees?)|redelivery|kosten|verzendkosten|portkosten|leveringskosten|douane\\w*|invoerrecht\\w*|inklaring\\w*|frais|taxes?|affranchissement|dedouanement|\\w*gebuhr\\w*|zustellkosten|versandkosten|zollkosten|nachnahme|zoll\\w*|porto)\\b';
  const PAYV = '\\b(?:pay|betaal|betalen|voldoe|voldoen|payer|payez|paie|paye|reglez|regler|bezahlen|zahlen|begleichen|begleiche|settle)\\b';
  const HOLD = '(?:on hold|\\bheld\\b|is waiting|awaiting|could ?n.?t be delivered|not be delivered|undeliverable|failed delivery|delivery attempt|wacht|in afwachting|niet (?:kunnen |kon |konden )?(?:worden )?(?:bezorgd|geleverd|afgeleverd)|tegengehouden|geblokkeerd|en attente|n.a pas pu etre (?:livre|distribue|remis)|retenu|bloque|wartet|nicht zugestellt|zustellversuch|adresse (?:unvollstandig|fehlerhaft|ungultig|nicht korrekt)|zustellung (?:fehlgeschlagen|nicht moglich|gescheitert)|lagergebuhr|neuer zustelltermin|sendung (?:wartet|festgehalten|angehalten)|paket (?:wartet|liegt)|reschedule|new delivery (?:date|time|slot)|nieuw (?:leverings|bezorg)\\w*moment|confirm (?:your|the) (?:address|delivery)|bevestig (?:je|uw) (?:adres|levering)|confirmez votre adresse|confirme ton adresse)';
  const RECEIPT = re('(?:thank you|thanks|bedankt|dank u|dank je|merci|danke)[^\\n]{0,40}(?:payment|paying|order|purchase|betaling|bestelling|aankoop|paiement|commande|achat|zahlung|bestellung)');
  const NO_ACTION = re('no action (?:is )?(?:needed|required)|you (?:do not|don.t) (?:need|have) to do anything|geen actie (?:nodig|vereist)|(?:je|u) hoeft niets te doen|aucune action (?:n.est )?(?:requise|necessaire)|(?:vous n.avez|tu n.as) rien a faire|keine aktion erforderlich|sie mussen nichts tun');

  // bank / ID / government
  const ACCT = '(?:bank ?account|account|bank ?card|debit card|credit card|card|bankrekening|rekening|bankkaart|betaalkaart|kaart|compte bancaire|compte|carte bancaire|carte|bankkonto|konto|bankkarte|karte)';
  const BLOCK = '(?:blocked|suspended|locked|frozen|deactivated|closed|disabled|restricted|gesloten|opgezegd|fermee?|geschlossen|geblokkeerd|opgeschort|vergrendeld|bevroren|gedeactiveerd|afgesloten|stopgezet|bloque\\w*|suspendu\\w*|verrouille\\w*|desactive\\w*|cloture\\w*|gesperrt|deaktiviert|eingeschrankt|gekundigt)';
  const RX_ACCT_THREAT = re('\\b' + POSS + ' ' + ws(2) + ACCT + '\\b' + W(50) + BLOCK + '|\\b(?:will be|has been|is|wordt|werd|is|zal|sera|a ete|est|wird|wurde) (?:\\S+ )?' + BLOCK + W(40) + '\\b' + ACCT + '\\b');
  const VERIFY = '(?:verify|confirm|update|validate|re-?activate|reactivate|verifieer|bevestig|valideer|activeer|heractiveer|verifiez|verifier|verifie|confirmez|confirmer|confirme|mettez a jour|mettre a jour|mets a jour|validez|valider|valide|reactivez|bestatigen|bestatige|verifizieren|aktualisieren|aktualisiere|uberprufen|uberprufe|freischalten|entsperren|reaktivieren|verifiziere|validieren)';
  const DETAILS = '(?:payment method|betaalmethode|betaalwijze|moyen de paiement|mode de paiement|zahlungsmethode|zahlungsart|identity|id|details|account|personal data|data|information|info|payment details|card|card details|login|identiteit|gegevens|rekening|account|betaalgegevens|kaart|kaartgegevens|identite|donnees|informations|coordonnees|compte|carte|identitat|daten|konto|angaben|kartendaten|kundendaten|zugangsdaten|anmeldedaten|bankdaten|zahlungsdaten|sicherheitsverfahren|tan-?verfahren|pushtan|login|profil|zugang)';
  const RX_VERIFY = re('\\b' + VERIFY + ' ' + ws(2) + DETAILS + '\\b|\\bwerk ' + ws(2) + DETAILS + ' bij\\b');
  const RX_REFUND = re('\\b(?:tax refund|tax rebate|refund of|you are entitled to|you have a refund|belastingteruggave|terugbetaling van|teruggave|recht op een terugbetaling|remboursement d.impots?|remboursement de|vous avez droit|tu as droit|steuerruckerstattung|ruckerstattung|erstattung|ruckzahlung|steuerruckzahlung|erstattungsbetrag)\\b');
  const RX_AUTH = re('\\b(?:tax|taxes|tax office|government|belasting\\w*|fod|spf|overheid|financien|impots?|finances|gouvernement|finanzamt|steuer\\w*|police|politie|polizei|court|rechtbank|tribunal|gericht|mutualiteit|ziekenfonds|mutuelle|krankenkasse|social security|sociale zekerheid|securite sociale|banks?|banque|fraud department|fraudedienst|service (?:de )?fraude|security team|veiligheidsdienst|bundeskriminalamt|europol|interpol|staatsanwaltschaft|sozialversicherung|rentenversicherung|arbeitsagentur|jobcenter|bundespolizei|kriminalpolizei|ordnungsamt|bussgeldstelle|behorde|amt|kundenservice|sicherheitsabteilung|betrugsabteilung)\\b');
  // a request to act on a link: a refund notice that only points to a help page asks for nothing
  const RX_LINK_ACT = re('\\b(?:click|tap|follow|open|visit|log ?in|sign in|claim|collect|receive|enter|verify|confirm|klik\\w*|ga naar|meld je aan|log in|inloggen|bevestig\\w*|vul\\w*|reclam\\w*|ontvang\\w*|cliquez|cliquer|connectez|connecte[rz]?|rendez-vous|reclamez|recuperez|percevoir|verifiez|confirmez|klicke\\w*|folge\\w*|offne\\w*|melde dich an|anmelden|einloggen|besuche\\w*|beantrag\\w*|fordere\\w*|erhalte\\w*|abholen|einlosen|bestatige\\w*|verifizier\\w*|eingeben|gib\\w*)\\b');
  const RX_FINE = re('\\b(?:unpaid fine|traffic fine|speeding fine|fine of|penalty|boete|verkeersboete|snelheidsboete|unpaid toll|toll charge|openstaande tol\\w*|onbetaalde tol\\w*|peage (?:impaye|non paye)|mautgebuhr\\w*|maut|amende|contravention|bussgeld|strafzettel|haftbefehl|strafanzeige|ermittlungsverfahren|festnahme|vorladung|mahnbescheid|mahngebuhr\\w*|verwarnungsgeld)\\b');
  const RX_POSE = re('\\b(?:this is|it.s|we are|dit is|hier is|wij zijn|ici|c.est|nous sommes|hier ist|wir sind) (?:the |de |la |le |l.|die |uw |your |votre )?(?:police|politie|polizei|bank|banque|fraud department|fraudedienst|service (?:de )?fraude|security (?:department|team)|veiligheidsdienst|helpdesk|tax office|belastingdienst)\\b');

  // codes and identity-app approvals
  const SENDV = '(?:send|give|forward|tell|share|read out|read|text|type|pass|stuur|geef|zeg|deel|bezorg|typ|lees|envoie|envoies|envoyez|envoyer|donne|donnes|donnez|donner|transmets|transmettez|dis|dites|communique|communiquez|partage|partagez|schick|schicke|schicken|schickst|sende|senden|sendest|gib|gibst|geben|nenn|nenne|nennen|nennt|nennst|sag|sage|sagen|teile|teilen|durchgeben|weitergeben|mitteilen|diktieren|ubermittel\\w*)';
  const CODEQ = '(?:(?:verification|login|log-in|security|confirmation|activation|access|one-time|sms|text|bank|app|otp|bevestigings|verificatie|inlog|beveiligings|toegangs|activatie|eenmalige|sms-|whatsapp|bestatigungs|sicherheits)\\s?-?codes?|codes? (?:de )?(?:verification|confirmation|securite|connexion|activation|acces|validation)|codes? (?:sms|otp|pin|par sms|per sms|by sms|by text)|\\botp\\b|\\bpin ?-?code\\b|\\bpin\\b|code pin|\\b(?:6|six|zes|sechs)[- ]?(?:digit|cijferige|chiffres|stellige?n?)? ?codes?\\b|codes? (?:a|van|de|mit|of) (?:6|six|zes|sechs) (?:chiffres|cijfers|ziffern|digits)|\\btan\\b|digipass|response ?code|responscode|code de reponse)';
  const RX_CODE_REQ = re('\\b' + SENDV + '\\b ' + ws(4) + CODEQ);
  const RX_GOT_CODE = re('\\bcodes? (?:that |which |die |dat |que |qu.|den |die )?(?:you|je|u|tu|vous|on|du|sie)\\b ' + ws(3) + '(?:got|get|just got|received|will (?:get|receive)|receive|kreeg|krijgt|gaat krijgen|gekregen|ontving|ontvangen|ontvangt|recu|recois|recevez|vas recevoir|allez recevoir|bekommen|erhalten|kriegst|bekommst)\\b');
  const RX_CODE_MISTAKE = re('\\bcodes?\\b' + W(60) + '\\b(?:by mistake|by accident|accidentally|per ongeluk|per vergissing|par erreur|par accident|aus versehen)\\b|\\b(?:by mistake|by accident|accidentally|per ongeluk|per vergissing|par erreur|par accident|aus versehen)\\b' + W(60) + '\\bcodes?\\b');
  const RX_READER = re('\\bcodes? (?:van|de|from|of|on|op|du|von) (?:je |uw |your |votre |ton |deinem |ihrem )?(?:kaartlezer|card ?reader|lecteur(?: de carte)?|digipass|kartenleser)\\b|\\b(?:kaartlezer|card ?reader|digipass|kartenleser)[- ]?codes?\\b');
  const RX_CODE_INCOMING = re('\\b(?:sms|text|message|berichtje|bericht|texto|nachricht)\\b' + W(30) + '\\bcodes?\\b|\\bcodes?\\b' + W(30) + '\\b(?:sms|text message|by text|par texto)\\b|\\b(?:you|je|u|tu|vous|du) (?:will |gaat |zal |vas |allez |wirst )?(?:get|receive|krijgt|krijgen|ontvangt|ontvangen|recevoir|recois|recevez|bekommst|erhaltst)\\b' + W(30) + '\\bcodes?\\b');
  const RX_TO_ME = re('\\b(?:send|forward|give|pass|share|stuur|geef|deel)\\b ' + ws(3) + '(?:to me|me|mij|naar mij|aan mij)\\b|\\b(?:naar|aan) mij ' + ws(1) + '(?:doorsturen|sturen|geven|doorgeven)\\b|\\b(?:envoie|envoyer|renvoie|renvoyer|transmets|transmettre|donne|donner|partage)[- ](?:moi|le-moi|la-moi)\\b|\\b(?:me|m.) (?:le |la |les )?(?:envoyer|renvoyer|transmettre|donner|envoies|renvoies|donnes)\\b|\\b(?:schick|gib|sende) (?:\\S+ )?mir\\b');
  const RX_WHAT_CODE = re('\\b(?:what.?s the code|what is the code|wat is de code|welke code|quel est le code|c.est quoi le code|wie lautet der code|welcher code)\\b');
  const RX_APP_APPROVE = re('\\b(?:confirm|approve|accept|sign|bevestig|keur|aanvaard|onderteken|confirmez|confirme|validez|valide|approuvez|acceptez|accepte|signez|bestatige|genehmige)\\b ' + ws(5) + '(?:in|via|with|met|dans|avec|mit|on|op) ' + ws(2) + '(?:id|identity|identiteits|itsme|bank|banking|bank-|d.identite|identitats)[- ]?(?:app|application|applicatie)\\b');
  const RX_SENDV_ANY = re('\\b' + SENDV + '\\b');

  // family "new number"
  const RX_NEWNUM = re('\\b(?:new (?:phone )?number|new phone|nieuw (?:gsm-?)?nummer|nieuwe (?:gsm-?)?nummer|nouveau (?:numero|num|portable|tel)|neue (?:handy)?nummer|neues handy|(?:my|mijn|mon|mein) (?:old |oude |ancien |altes )?(?:phone|gsm|telefoon|telephone|tel|portable|handy|smartphone) ' + ws(2) + '(?:broke|broken|is broken|fell|died|stopped working|is kapot|kapot|stuk|gevallen|is stuk|est casse|casse|tombe|ne marche plus|ist kaputt|kaputt|runtergefallen)|lost my phone|(?:gsm|telefoon) kwijt|perdu mon (?:tel|telephone|portable)|handy verloren|save (?:this|my) (?:new )?number|sla (?:dit|mijn) (?:nieuw |nieuwe )?nummer op|enregistre[zs]? (?:ce|mon) (?:nouveau )?numero|speicher (?:diese|meine) (?:neue )?nummer)');
  const RX_PARENT = re('\\b(?:mum|mom|mam|mama|mammy|mommy|mummy|mother|dad|daddy|papa|pap|vader|moeder|mams|maman|mere|pere|mutti|mutter|vati|vater|mami|papi|grandma|grandpa|oma|opa|mamie|papy|papie|granny)\\b|\\b(?:hi|hey|hello|hallo|hoi|dag|hee|salut|coucou|bonjour) (?:ma|pa|m\'man)\\b');
  const MONEYASK = '(?:\\bpay\\b|\\btransfer\\b|\\bwire\\b|send (?:me )?(?:some )?(?:money|cash|€|\\d)|\\blend\\b|\\bborrow\\b|\\bbill\\b|invoice|\\bbetaal|\\bbetalen\\b|overschrijv\\w*|overschrijving|\\bstorten\\b|\\blenen\\b|\\bleen\\b|factuur|\\bpayer\\b|\\bpaie\\b|\\bpaies\\b|\\bpayes\\b|virement|\\bvirer\\b|\\bvire\\b|\\bpreter\\b|\\bprete\\b|facture|bezahlen|uberweis\\w*|leihen|rechnung|' + AMOUNT + ')';
  const RX_MONEYASK = re(MONEYASK);

  // investment and romance
  const GUAR = '(?:guaranteed|guarantee|risk-?free|no risk|without risk|gegarandeerd\\w*|garantie|zonder risico|risicoloos|geen risico|garanti\\w*|sans risque|aucun risque|garantiert\\w*|risikolos|ohne risiko)';
  const RET = '(?:returns?|profits?|income|gains?|earnings|yield|interest|winst\\w*|rendement\\w*|opbrengst\\w*|inkomen|benefices?|revenus?|interets|gewinn\\w*|rendite|ertrag|zinsen)';
  const RX_GUAR = re('\\b' + GUAR + '\\b' + W(40) + '\\b' + RET + '\\b|\\b' + RET + '\\b' + W(25) + '\\b' + GUAR + '\\b');
  const RX_MULT = re('\\b(?:double|triple|multiply|10x|x10|verdubbel\\w*|verdrievoudig\\w*|vermenigvuldig\\w*|doubler|doublez|double[zr]?|tripler|multiplier|multipliez|verdoppel\\w*|verdopple\\w*|verdopp\\w*|verdreifach\\w*) ' + ws(2) + '(?:money|investment|deposit|savings|crypto|bitcoin|geld|inleg|inzet|investering|spaargeld|argent|mise|placement|investissement|economies|einsatz|investition|ersparnisse)\\b');
  const RX_PCT = re('\\b\\d+(?:[.,]\\d+)? ?% ' + ws(2) + '(?:per|a|an|each|every|par|pro|elke|chaque|jede[nr]?|/) ?(?:day|week|month|dag|week|maand|jour|semaine|mois|tag|woche|monat)\\b');
  const RX_CRYPTO = re('\\b(?:crypto\\w*|bitcoin|btc|usdt|tether|ethereum|forex|trading|trader|nft)\\b');
  const RX_INVEST = re('\\b(?:invest\\w*|beleg\\w*|deposit|storting|inleg|investir|investissez|investis|placement|depose[rz]?|investier\\w*|einzahl\\w*|anleg\\w*|platform|platforme|plateforme|plattform|mentor|signals?|signalen|signaux)\\b');
  const RX_START_WITH = re('\\b(?:start with|starting from|minimum|begin met|vanaf|commence[rz]? (?:avec|par)|a partir de|ab|mindestens)\\b ' + ws(1) + AMOUNT);
  const RX_ENDEAR = re('\\b(?:my love|my darling|darling|sweetheart|my dear|honey|babe|my queen|my king|schat|schatje|lieverd|liefje|mijn lief|mon amour|mon coeur|ma cherie|mon cheri|ma belle|mein schatz|liebling)\\b');
  const RX_STORY = re('\\b(?:customs|hospital|surgery|visa|plane ticket|flight|ticket|stuck|stranded|frozen|inheritance|army|military|oil rig|ziekenhuis|operatie|vliegticket|douane|vastzit\\w*|vast|erfenis|leger|hopital|operation|billet d.avion|billet|coince\\w*|heritage|armee|krankenhaus|flugticket|zoll|erbschaft|festsitz\\w*)\\b');

  // prizes
  const RX_WIN = re("(?:\\byou(?:'ve| have)? (?:just )?won\\b(?!'t| ?t\\b)|\\byou are (?:our|the|a) (?:lucky )?winner|\\byou(?:'ve| have) been (?:selected|chosen|picked)|\\b(?:je|u) (?:hebt|heeft|bent) " + ws(3) + "(?:gewonnen|geselecteerd|uitgekozen|uitgeloot|de winnaar)\\b|\\bvous avez " + ws(2) + "(?:gagne|ete selectionnee?s?|ete choisie?s?|ete tiree?s? au sort)\\b|\\btu as " + ws(2) + "(?:gagne|ete selectionnee?|ete choisie?|ete tiree? au sort)\\b|\\bgagnante?s?\\b|\\bsie haben " + ws(4) + "gewonnen\\b|\\bdu hast " + ws(4) + "gewonnen\\b|\\b(?:sie|du) (?:wurden|wurdest|bist|sind) (?:\\S+ ){0,3}?(?:ausgewahlt|ausgelost|gezogen|der gewinner)\\b|\\bgewinner\\b|\\bgiveaway\\b|\\bwinactie\\b|\\btirage au sort\\b|\\blottery\\b|\\bloterij\\b|\\bloterie\\b|\\bverlosung\\b|\\bgewinnspiel\\b|\\bclaim (?:your|ur) (?:prize|reward|gift|winnings)|\\bhaal (?:je|uw) (?:prijs|cadeau|beloning)|\\breclame[zr]? (?:votre|ton) (?:prix|cadeau|lot|gain)|\\brecupere[zr]? (?:votre|ton) (?:prix|cadeau|lot|gain))");
  const RX_PRIZE_N = re('\\b(?:prize|gift|reward|voucher|gift ?card|iphone|smartphone|phone|laptop|console|cash|money|euro|prijs|cadeau|bon|waardebon|beloning|geld|prix|lot|bon d.achat|recompense|gain|argent|preis|gutschein|geschenk)\\b|€');
  const RX_SHIP = re('\\b(?:shipping|postage|delivery (?:fee|costs?)|verzendkosten|leveringskosten|portkosten|frais de (?:port|livraison|dossier|traitement)|versandkosten|handling fee|small fee|kleine (?:bijdrage|vergoeding)|petite participation)\\b');

  // jobs and money mules
  const RX_PERLIKE = re('\\b(?:earn|make|get paid|verdien\\w*|gagne[rz]?|gagnes|verdienen)\\b ' + ws(5) + '(?:per|a|for each|for every|voor elke|voor iedere|par|pour chaque|pro|fur jede[ns]?) (?:like|likes|review|reviews|video|videos|task|tasks|opdracht|taak|taken|tache|taches|avis|bewertung|aufgabe|click|klik|clic|post|follow)\\b|\\bverdien\\w* ' + ws(6) + '(?:mit|fur|durch|per) (?:\\S+ )?(?:likes?|bewertungen|rezensionen|videos?|aufgaben|klicks|liken|bewerten)\\b');
  const RX_LIKEJOB = re('\\b(?:like|liken|liker|likant|liking|rate|rating|review|reviewing|beoordel\\w*|noter|notant|bewerten)\\b ' + ws(2) + '(?:videos?|products?|hotels?|posts?|apps?|filmpjes|producten|produits|videos|produkte)\\b');
  const RX_PAID = re('\\b(?:earn|paid|pay|verdien\\w*|betaald|gagne[rz]?|gagnez|paye|payee?s?|remuneree?s?|bezahlt|verdienen)\\b|' + AMOUNT);
  const RX_PAYSTART = re('\\b(?:pay|deposit|betaal|stort|payer|payez|paie|verser|versez|zahl\\w*)\\b ' + ws(4) + '(?:to start|to begin|to activate|first|om te starten|om te beginnen|eerst|pour commencer|pour demarrer|pour activer|d.abord|um zu starten|zuerst)\\b|\\b(?:registration|starter|start-?up|activation|training|membership) (?:fee|kit|package|deposit)\\b|\\b(?:inschrijvings|start|activatie|opleidings|lidmaatschaps)(?:geld|kosten|pakket)\\b|\\bfrais d.(?:inscription|activation|formation|adhesion)\\b|\\b(?:anmelde|start|aktivierungs)gebuhr\\b|\\b(?:zahl|uberweis)\\w* ' + ws(4) + '(?:erst|zuerst|vorab|im voraus|vorher)\\b');
  const RX_JOBW = re('\\b(?:jobs?|work|working|werk|werken|bijverdienste|bijbaan|bijjob|vacature|travail|travailler|emploi|boulot|arbeit|tasks?|opdrachten|taches|recruiter|rekruteerder|recruteur|hr|salary|salaris|loon|salaire|gehalt|part-?time|deeltijds|temps partiel|nebenjob)\\b');
  const RX_WFH = re('\\b(?:work from home|from home|remote|part-?time|side job|side hustle|thuiswerk\\w*|van thuis uit|vanuit je kot|bijverdienste|bijbaan|bijjob|studentenjob|deeltijds|teletravail|depuis chez (?:vous|toi|soi)|temps partiel|job d.appoint|petit boulot|von zu hause|nebenjob|teilzeit|heimarbeit)\\b');
  const RX_DAYPAY = re(AMOUNT + ' ' + ws(2) + '(?:per|a|an|/|par|pro|in|by|de|am|je) ?(?:day|hour|week|dag|uur|week|jour|heure|semaine|tag|stunde|woche)\\b');
  const RX_MULE = re('\\b(?:(?:use|lend|rent|borrow|sell|buy) ' + ws(2) + POSS + ' (?:bank ?account|bank ?card|debit card|card)|(?:leen|verhuur|verkoop|gebruik|lenen|verhuren|verkopen) ' + ws(2) + '(?:bankrekening|rekening|bankkaart|betaalkaart)|(?:je|jouw|uw) (?:bankkaart|bankrekening|rekening|betaalkaart) ' + ws(3) + '(?:lenen|uitlenen|verhuren|gebruiken|verkopen)|(?:prete|preter|pretes|louer|loue|loues|vends|vendre|utiliser) ' + ws(2) + '(?:ton|votre) (?:compte|carte bancaire|carte)|receive (?:money|payments?|cash) ' + ws(3) + '(?:and |then )?(?:send|forward|transfer|withdraw)|geld ' + ws(3) + '(?:ontvangen|krijgen|binnenkrijgen) ' + ws(4) + '(?:doorstorten|doorsturen|overschrijven|afhalen)|recevoir de l.argent ' + ws(3) + '(?:renvoyer|transferer|virer|retirer)|katvanger|geldkurier|finanzagent\\w*|kontovermietung' +
    '|(?:stell\\w*|leih\\w*|vermiet\\w*|verleih\\w*|nutz\\w*|benutz\\w*) ' + ws(3) + '(?:dein|ihr)\\w* (?:bank|giro)?konto\\w* ' + ws(4) + '(?:zur verfugung|vermiet\\w*|verleih\\w*|ausleih\\w*|nutz\\w*|bereit\\w*)' +
    '|(?:dein|ihr)\\w* (?:bank|giro)?konto ' + ws(3) + '(?:zur verfugung|vermieten|verleihen|ausleihen)' +
    '|geld ' + ws(3) + '(?:empfangen|erhalten|annehmen|bekommen) ' + ws(4) + '(?:weiterleiten|weiterschicken|weitersenden|uberweisen|abheben|weitergeben))\\b');

  // threats, pictures, secrecy
  // teen spelling included: pics, snaps, nudez, naaktjes, fotoos
  const IMG = "(?:photos?|photo'?s|pics?|pix|pictures?|images?|videos?|vids?|vidz|nudes?|nudez|noodz|nudies|snaps|selfies?|screenshots?|recordings?|clips?|foto'?s|fotos?|fotoos|fotootjes|beelden|filmpjes?|video'?s|opnames?|naaktfoto'?s|naaktbeelden|naaktjes|captures?|enregistrements?|bild|bilder|bildern|nacktbild|nacktbilder|\\w+naaktfoto\\w*|videogesprek\\w*|videoanruf\\w*|videocalls?|nacktfotos|aufnahmen?)";
  const INTIMATE = "(?:nudes?|nudez|noodz|nudies|naked|nude|intimate|sexy|spicy|nsfw|private|explicit|naakt\\w*|intiem\\w*|bloot|nue?s?|intimes?|denude\\w*|nackt\\w*|intim\\w*|(?:(?:in|en) (?:(?:your|ur|je|jouw|ton|ta|tes|deiner?|ihrer?) )?(?:underwear|bra|ondergoed|bh|sous-vetements|culotte|unterwasche))|(?:without|with no|zonder|sans|ohne) (?:(?:a|your|een|je|ton|dein|deine) )?(?:shirt|t-shirt|clothes|kleren|vetements|klamotten))";
  const RX_IMG = re('\\b' + IMG + '\\b');
  // "I have your pictures": the sender says they hold pictures of the reader
  const HAVEV = "(?:i have|i've got|ive got|i got|i still have|i saved|i kept|i screenshotted|i recorded|i filmed|got|still got|ik heb|ik hb|kheb|k'heb|k heb|ik bewaar|ik hou|j'ai|jai|j ai|ich hab|ich habe)";
  const YOURS = '(?:your|ur|yr|ya|je|jouw|uw|ta|tes|ton|vos|deine?[nm]?)';
  const OFYOU = '(?:of you|of u|of ya|van jou|van je|van u|de toi|von dir)';
  const RX_POSS_WEAK = re('\\b' + HAVEV + ' ' + ws(1) + YOURS + ' ' + ws(2) + IMG + '\\b|\\b' + IMG + ' ' + OFYOU + '\\b');
  const RX_POSS_INTIMATE = re('\\b' + HAVEV + ' ' + ws(3) + INTIMATE + '\\b|\\b' + INTIMATE + ' ' + IMG + '\\b|\\b' + IMG + ' ' + INTIMATE + '\\b');
  const RX_THREAT_1P = re("\\b(?:i(?:'ll| will| am going to|'m going to|'m gonna| gonna| shall)?|we(?:'ll| will)?) " + ws(2) + "(?:send|share|post|leak|publish|show|spread|upload|forward|expose|release)\\b" +
    '|\\bik (?:ga |zal )?' + ws(3) + '(?:stuur|deel|post|zet|verspreid|publiceer|toon|lek|sturen|delen|posten|zetten|verspreiden|publiceren|tonen|lekken|doorsturen)\\b' +
    "|\\b(?:je|j') ?(?:vais |vai |)" + ws(3) + "(?:l'|t')?" + '(?:envoyer|envoie|enverrai|partager|partage|partagerai|publier|publie|publierai|poster|poste|posterai|diffuser|diffuse|diffuserai|montrer|montre|montrerai|balancer|balance|mets|mettre|mettrai)\\b' +
    '|\\bich (?:werde )?' + ws(3) + '(?:schicke|sende|teile|poste|zeige|veroffentliche|verbreite|schicken|senden|teilen|posten|zeigen|veroffentlichen|verbreiten)\\b' +
    '|\\b(?:stuur|deel|post|zet|verspreid|publiceer|toon|lek|gaan|zullen) (?:ik|we|wij)\\b|\\b(?:schicke|sende|teile|poste|zeige|veroffentliche|verbreite) ich\\b');
  const AUD_SUBJ = "(?:everyone|everybody|every1|all (?:your|ur) (?:friends|followers|contacts|classmates)|(?:your|ur|the) (?:whole |entire )?(?:school|class|friends|family|parents|followers|mum|mom|dad|insta|snap|story)|(?:heel|heel de|heel je|de hele|je hele|jouw hele|al je|gans de|gans je) (?:school|klas|insta|snap|familie|vrienden|volgers|tiktok|story)|iedereen|je (?:vrienden|ouders|klas|school|familie|volgers|mama|papa)|tout le monde|toute (?:ta|la) (?:classe|famille|ecole)|tout (?:le|ton) (?:lycee|college|insta|snap)|tous tes (?:amis|potes|abonnes|contacts)|tes (?:amis|potes|parents|abonnes)|(?:deine?[nm]?|eure?[nm]?|die|alle (?:deine?|eure?)) (?:ganze[nm]? |gesamte[nm]? |halbe )?(?:klasse|schule|eltern|freunde|familie|follower|mitschuler|lehrer|kontakte|nachbarn|verwandten)|alle (?:deine?[nm]? |eure?[nm]? )?(?:freunde|follower|kontakte|mitschuler|leute)|\\balle\\b|jeder|jede[rn]?)";
  const SEEV = "(?:sees?|gets?|knows?|will (?:see|get|know|receive)|(?:is |are )?(?:gonna|going to) (?:see|get|know)|ziet|zien|krijgt|krijgen|weet|weten|(?:gaat|gaan|zal|zullen) (?:ze |het |die )?(?:zien|krijgen|weten)|verra|verront|(?:va|vont) (?:les |la |le )?(?:voir|recevoir)|les aura|les auront|recevra|recevront|saura|sauront|sieht|sehen|bekommt|bekommen|kriegt|kriegen|erfahrt|erfahren|weiss|wissen|(?:wird|werden) (?:sie |es |die |das |diese |alle )?(?:\\S+ )?(?:sehen|bekommen|erfahren|kriegen|wissen))";
  // the audience will see them: "everyone in ur class gets them", "anders ziet heel de school ze", "toute ta classe les verra", "they go on tiktok"
  const RX_EXPOSE = re('\\b' + AUD_SUBJ + ' ' + ws(3) + SEEV + '\\b|\\b(?:ziet|zien|krijgt|krijgen|weet|weten|verra|verront) ' + ws(1) + AUD_SUBJ + '\\b' +
    '|\\b(?:sieht|sehen|bekommt|bekommen|kriegt|kriegen|erfahrt|erfahren|weiss|wissen) ' + ws(1) + AUD_SUBJ + '\\b|\\b(?:they|them|it|these|those|ze|die|ils|elles|tout|(?:your|ur|je|jouw|tes|vos) (?:\\S+ )?' + IMG + ') (?:go|goes|will go|gonna go|end up|are going|gaan|komen|staan|belanden|vont (?:aller|finir|etre)|finiront|seront|iront) (?:straight |direct |meteen )?(?:on|online|op|en ligne|sur|viral)\\b');
  const RX_THREAT_PASSIVE = re("\\b(?:everyone|everybody|all (?:your|ur) (?:friends|followers|contacts)|(?:your|ur) (?:friends|family|parents|school|followers)) " + ws(3) + "(?:will|is going to|are going to|gonna) (?:see|get|know|receive)\\b|\\biedereen (?:gaat|zal|krijgt) " + ws(3) + '(?:zien|weten|krijgen)\\b|\\bje (?:vrienden|ouders|school|familie|volgers) (?:gaan|zullen|krijgen) ' + ws(3) + '(?:zien|weten|krijgen)\\b|\\btout le monde (?:va|verra|saura)\\b|\\btes (?:amis|parents|potes|abonnes) (?:vont|verront|sauront|recevront)\\b|\\balle (?:werden|sehen|bekommen|erfahren|kriegen)\\b|\\b(?:will be|wordt|worden|zullen|sera|seront|wird|werden) (?:\\S+ )?(?:shared|posted|sent|leaked|published|gedeeld|gepost|verspreid|doorgestuurd|gepubliceerd|online gezet|partagee?s?|publiee?s?|envoyee?s?|diffusee?s?|geteilt|gepostet|verschickt|veroffentlicht)\\b');
  const RX_AUD = re('\\b(?:friends|family|followers|school|parents|mum|mom|dad|classmates|class|everyone|everybody|contacts|teachers|instagram|insta|snap(?:chat)?|tiktok|story|internet|online|vrienden|familie|volgers|ouders|mama|papa|klas|klasgenoten|iedereen|contacten|leerkrachten|amis|potes|famille|abonnes|ecole|lycee|college|maman|classe|tout le monde|profs|freunde|eltern|schule|alle|klasse|mitschuler|lehrer|follower|familie|kontakte)\\b');
  const RX_COND = re("\\b(?:unless|if you don'?t|if u don'?t|if you do not|if you won'?t|if you refuse|or (?:else )?(?:i|we|everyone|everybody|they|it|ur|your|the whole)\\b|otherwise|you have \\d+ (?:hours?|minutes?|days?)|tenzij|als je " + ws(4) + "(?:niet|geen)\\b|anders|of (?:ik|iedereen|je hele|heel|de hele|al je|gans)\\b|zo niet|sinon|si tu (?:ne|n')|si vous (?:ne|n')|si t.(?:\\S+ ){0,2}pas\\b|si tu (?:\\S+ ){0,2}pas\\b|ou (?:je|tout le monde|toute|tes|ta)\\b|sauf si|tu as \\d+ ?(?:h|heures?|minutes?|jours?)\\b|je hebt \\d+ (?:uur|minuten|dagen)|sonst|wenn du " + ws(3) + 'nicht|oder (?:ich|alle|jeder|jede[rn]?|deine?[nm]?|eure?[nm]?|die (?:ganze|gesamte|halbe)|dann)\\b|wenn du nicht|du hast \\d+ (?:stunden|minuten|tage))');
  const GIFTCARD = '(?:gift ?cards?|giftcards?|cadeaukaart\\w*|cadeaubon\\w*|cartes? ?-?cadeaux?|geschenkkarte\\w*|gutschein\\w*|paysafe\\w*|steam ?(?:cards?|kaart\\w*|cartes?|wallet)|google ?play ?(?:cards?|kaart\\w*|cartes?|codes?)|itunes|apple ?(?:gift ?)?cards?|amazon ?(?:cards?|bons?|gutschein\\w*)|prepaid ?(?:cards?|kaart\\w*|codes?)|cartes? prepayees?|neosurf|transcash)';
  // payment apps and transfers, by their everyday names (read in the message only, never shown as a brand)
  const PAYAPP = '(?:paypal|tikkie|payconiq|revolut|lydia|wero|venmo|cash ?app|btc|usdt|bitcoin|crypto|virement|overschrijving|overschrijven|storten|betaalverzoek|payment request|demande de paiement|bank transfer)';
  const RX_PAYAPP = re('\\b' + PAYAPP + '\\b|\\b' + GIFTCARD);
  const RX_DEM = re('\\b(?:pay|betaal|betalen|paie|paies|payer|payes|zahl\\w*|money|geld|argent|fric|thune|cash|' + PAYAPP + ')\\b|' + AMOUNT +
    '|\\b\\d+ ?(?:euro|eur|balles|ballen|piek|eurootjes|bucks|quid)\\b|\\b' + GIFTCARD +
    '|\\b(?:send|stuur|envoie|envoies|envoyez) (?:me |mij |moi |-moi |er )?(?:\\d+|some|a few|a couple|nog|encore|d.autres)(?: more| meer| de plus| extra| bij)?\\b' +
    '|\\b(?:more|another|new|meer|nog|nieuwe|plus de|d.autres|encore|mehr|weitere|neue) ' + ws(1) + IMG + '\\b');
  // the narrower demand words used outside sextortion (gift cards themselves do not count as a demand there)
  const RX_DEM_CORE = re('\\b(?:pay|betaal|betalen|paie|paies|payer|payes|zahl\\w*|money|geld|argent|fric|thune|cash|bitcoin|crypto)\\b|' + AMOUNT +
    '|\\b(?:more|another|new|meer|nog|nieuwe|plus de|d.autres|encore|mehr|weitere|neue) ' + ws(1) + IMG + '\\b');
  const RX_HURT = re("\\b(?:i know where you live|i know where u live|we know where you live|i will (?:hurt|find|get) you|i'll (?:hurt|find|get) you|ik weet waar je woont|ik (?:kom|ga) je (?:pakken|vinden|halen)|je sais ou tu (?:habites|vis)|je vais te (?:retrouver|frapper|trouver)|ich weiss,? wo du wohnst|ich finde dich)\\b");
  const RX_IMGREQ = re("\\b(?:send|show|stuur|toon|envoie|envoies|montre|schick|zeig)(?:\\b |-moi )(?:me |mij |moi |mir )?" + ws(3) + '(?:' + INTIMATE + '\\b|' + IMG + ' ' + ws(2) + INTIMATE + '\\b)|\\b(?:me|mij|mir) (?:een |ein |eine )?' + IMG + ' ' + ws(1) + INTIMATE + ' (?:stuurt|schickst)\\b');
  const RX_SECRET = re("\\b(?:(?:don'?t|do not|never) tell (?:anyone|anybody|your|ur|ya)|keep (?:this|it) (?:a )?(?:secret|between us|to yourself)|(?:nobody|no one) (?:can|may|must|should) (?:ever )?know|our (?:little )?secret|(?:just )?between (?:us|you and me)\\b|delete (?:this|these|our|the) (?:chat|messages?|conversation)" +
    '|vertel (?:dit |het )?(?:aan )?niemand|niemand mag (?:dit|het|ervan) (?:\\S+ )?weten|vertel (?:dit |het )?niet aan|zeg (?:dit |het |niets |niks )?(?:tegen|aan) (?:niemand|je ouders|je mama|je papa)|zeg niks|ons (?:kleine )?geheim\\w*|blijft tussen ons|(?:hou|houd) (?:dit|het) (?:geheim|voor jezelf|tussen ons)|verwijder (?:dit|deze|ons|het) (?:gesprek|chat|berichten?)' +
    "|n.en parle[zs]? (?:a|avec) personne|personne ne doit (?:le |rien )?savoir|ne (?:le |leur )?(?:dis|dites) (?:rien )?a personne|ne dis rien a (?:tes|vos) parents|ne (?:le |leur )?dis pas a|notre (?:petit )?secret|(?:reste|restera|ca reste|garde ca) entre nous|garde[zs]? (?:le|ca|cela) (?:secret|pour (?:toi|vous))|supprime[zs]? (?:cette|ce|nos|la) (?:conversation|chat|discussion|messages?)" +
    '|sag (?:es |das |dies |davon )?(?:\\S+ )?niemand(?:em|en)?|sag niemand(?:em|en)? (?:was|etwas|davon|nichts|ein wort)|erzahl(?:e|t)? (?:es |das |davon )?(?:\\S+ )?niemand(?:em|en)?|kein wort (?:zu|an|gegenuber) (?:niemand\\w*|anderen|dritten)|unser (?:kleines )?geheimnis|(?:das |es |dies )?bleibt (?:ganz )?(?:unter uns|zwischen uns|unser geheimnis)|(?:halt|halte|behalt|behalte) (?:das|es|dies) (?:geheim|fur dich|unter uns)|losch (?:den|diesen) chat)\\b');
  const RX_SURPRISE = re('\\b(?:secret santa|geheime kerstman|pere noel secret|wichteln|wichtel\\w*|lootjes?|(?:who you (?:drew|got)|wie je (?:getrokken|hebt)|qui (?:tu as|vous avez) (?:tire|pioche)|wen du gezogen)|surprise|verrassing\\w*|uberraschung\\w*|birthday|verjaardag\\w*|anniversaire|geburtstag\\w*|cadeau voor|present for)\\b');

  // grooming-style secrecy: hide it from the parents, "our secret", delete the chat
  const PARENTS = '(?:parents|mum|mom|mommy|mummy|dad|daddy|mother|father|family|teacher|ouders|mama|papa|mam|pap|moeder|vader|familie|juf|meester|leerkracht|mere|pere|maman|famille|prof|eltern|mutter|vater)';
  const RX_PARENT_SECRET = re("\\b(?:not even (?:your|ur) " + PARENTS + "|ook (?:je|jouw) " + PARENTS + " niet|(?:meme|pas meme) (?:pas )?(?:tes|ta|ton|vos|votre) " + PARENTS + "|(?:don'?t|dont|do not|never|better not|you (?:should|must|can)(?: ?n.?t| not)) (?:tell|show|say (?:anything |nothing )?to) (?:your|ur|ya|yr) " + PARENTS + "|(?:zeg|vertel|toon) (?:dit |het |niks |niets |het niet |dit niet |niks hiervan )?(?:\\S+ )?(?:tegen|aan) (?:je|jouw|uw) " + PARENTS +
    "|ne (?:le |leur |lui )?(?:dis|dites|montre|parle) (?:rien |pas |ca |de ca )?(?:a|avec) (?:tes|ta|ton|vos|votre) " + PARENTS + "|n.en parle[zs]? pas (?:a|avec) (?:tes|ta|ton|vos|votre) " + PARENTS + "|(?:sag|sage|sagt|erzahl|erzahle|erzahlt|zeig|zeige|zeigt|verrat|verrate|schreib|schreibe) (?:(?:es|das|davon|dies|ihnen|bitte|ja|bloss|nur|niemals|nie|nichts) )*(?:deine?[nmr]?|eure?[nmr]?|ihre?[nmr]?) " + PARENTS + '(?: (?:bitte|ja|bloss|davon|etwas|was|je))*,? ?(?:nichts|nicht|nie|kein wort)|(?:deine?[nmr]?|eure?[nmr]?) ' + PARENTS + ' (?:durfen|sollen|mussen) (?:davon |das |es )?(?:nichts |nie |nicht )?(?:wissen|erfahren|merken|sehen))\\b');
  const RX_NEED_NOT_KNOW = re("\\b(?:(?:your|ur|yr) " + PARENTS + " (?:(?:does|do|did) ?n.?t (?:need|have) to|(?:does|do) not (?:need|have) to|need ?n.?t|must ?n.?t|must not|should ?n.?t|should not|can ?n.?t|cannot|may not) (?:ever )?(?:know|find out|(?:see|hear)(?= (?:this|it|that|any\\w*|about)\\b|[^a-z ]|$))" +
    '|(?:je|jouw|uw) ' + PARENTS + ' (?:hoeft|hoeven|moet|moeten|mag|mogen) (?:(?:dit|dat|het|hier|hiervan|daarvan|er) )?(?:niet|niets|niks)(?: van)?(?: te)? (?:weten|zien|horen)' +
    "|(?:tes|ta|ton|vos|votre) " + PARENTS + " (?:(?:n'a|n'ont|a|ont) pas besoin de|(?:ne )?(?:doit|doivent|peut|peuvent) (?:pas|rien)) (?:le |la |les |tout )?(?:savoir|voir|apprendre)" +
    '|(?:deine?[nmr]?|eure?[nmr]?|ihre?[nmr]?) ' + PARENTS + ' (?:muss|mussen|darf|durfen|soll|sollen|braucht|brauchen) (?:(?:davon|das|es|hiervon) )?(?:nichts|nicht|nie)(?: davon| zu)* (?:wissen|erfahren|merken|sehen|mitbekommen))\\b');
  const RX_OUR_SECRET = re('\\b(?:our (?:little |lil |tiny )?secret|ons (?:klein |kleine )?geheim(?:pje|je)?|notre (?:petit )?secret|unser (?:kleines )?geheimnis)\\b');
  const RX_DEL_CHAT = re("\\b(?:delete|erase|clear|remove|wipe) (?:this|the|our|these|those|ur|your|all|all the|all our) ?(?:\\S+ )?(?:chats?|messages?|msgs?|conversation|convo|dms?|snaps|texts?)\\b" +
    '|\\b(?:wis|verwijder|delete) (?:dit|deze|het|de|ons|onze|die|al|alle|je) ?(?:\\S+ )?(?:gesprek|chats?|berichten|bericht|convo|sms\\w*)\\b' +
    '|\\b(?:efface|supprime|effacez|supprimez|effaces|supprimes) (?:cette|ce|la|les|nos|notre|tous les|toute la|tes|ta) ?(?:\\S+ )?(?:conversation|discussion|chat|messages?|convo|sms)\\b|\\b(?:losch|losche|loschen|loscht|entferne|entfernt|vernichte|leere|beseitige) (?:(?:bitte|sofort|gleich|schnell|alle|einfach|am besten|danach) )*(?:den|diesen|unseren|die|diese|unsere|deine|alle|das|dieses|unser)? ?(?:\\S+ )?(?:chats?|nachrichten|nachricht|unterhaltung|gesprach|chatverlauf|verlauf|konversation|bilder|fotos|videos)\\b|\\b(?:losch|losche|loschen|loscht) (?:das|es|sie|alles)(?: (?:bitte|ja|bloss|einfach|dann))* (?:danach|sofort|gleich|wieder|direkt|nachher|anschliessend|hinterher)\\b');
  const RX_ABOUT_US = re('\\b(?:about us|about me|about this chat|about our chats?|over ons|over mij|over deze chat|sur nous|de nous|sur moi|uber uns)\\b');

  // bullying, threats, pushing someone to hurt themselves
  const RX_SELFHARM = re("\\b(?:kill|hang|off|end) (?:yourself|urself|ur ?self|your ?self|yoself)\\b|\\bkys\\b|\\b(?:go|just|pls|plz|please|then|now) (?:go )?(?:die|jump off (?:a|the) (?:bridge|roof|building|cliff))\\b|\\bend (?:your|ur) (?:own )?life\\b" +
    "|\\b(?:nobody|no one|noone|no1) (?:would|will|is gonna|gonna|is going to) (?:miss|care about|cry for) (?:you|u)\\b|\\b(?:the world|everyone|every1|we|everybody) (?:would|will|'d) be better (?:off )?without (?:you|u)\\b|\\bdo (?:us|everyone|the world) a favou?r and (?:die|disappear)\\b|\\b(?:u|you|ya) should (?:just |go )?(?:end it|die|disappear)\\b|\\b(?:nobody|no one) (?:would|will) (?:care|notice) if (?:you|u) (?:died|were gone|disappeared)\\b" +
    '|\\bga (?:toch |maar |gewoon |eens )?dood\\b|\\bmaak (?:jezelf|je) (?:toch |maar |gewoon )?(?:van kant|dood)\\b|\\bpleeg (?:toch |maar |gewoon )?zelfmoord\\b|\\bhang (?:jezelf|je) (?:toch |maar )?op\\b|\\bspring (?:toch |maar )?(?:van|voor|onder) (?:een|de|het) (?:brug|trein|dak|flat)\\b|\\bniemand (?:zou|zal|gaat) je (?:missen|missen)\\b|\\b(?:de wereld|iedereen) (?:is|zou|zal) (?:\\S+ )?beter (?:af )?(?:zijn )?zonder jou\\b' +
    "|\\bva (?:donc |plutot )?te (?:tuer|pendre|suicider|jeter)\\b|\\bva (?:donc )?(?:crever|mourir)\\b|\\b(?:tue|pends|suicide)[- ]toi\\b|\\bpersonne ne (?:te |vous )?regrett\\w*|\\b(?:le monde|tout le monde) (?:serait|sera|irait) mieux sans (?:toi|vous)\\b|\\bt.as qu.a (?:crever|mourir|te tuer)\\b" +
    '|\\bgeh (?:doch |mal |einfach |bitte |endlich )?sterben\\b|\\bbring dich (?:doch |mal |einfach |endlich )?um\\b|\\bnimm dir (?:doch |mal )?das leben\\b|\\bhang dich (?:doch |mal )?auf\\b|\\bspring (?:doch |mal )?(?:von|vor|aus) (?:der|dem|einer|einem|den|dem) (?:brucke|dach|zug|fenster|hochhaus)\\b|\\bniemand (?:wurde|wird) dich (?:vermissen|vermisst)\\b|\\b(?:die welt|alle|jeder) (?:ware|wurde|ist|waren) (?:\\S+ )?besser ohne dich\\b|\\bstirb\\b|\\btote dich\\b|\\bmach dich (?:doch |mal |endlich )?(?:kalt|alle)\\b');
  const RX_BULLY = re("\\b(?:tell|show|send|post|leak|expose|spread|say)\\b " + ws(4) + "(?:your|ur|yr) (?:secrets?|address|diary)\\b|\\b(?:everyone|everybody|every1|the whole (?:school|class)) (?:will|is gonna|gonna|is going to) (?:know|find out|hear) (?:what (?:you|u) did|(?:your|ur) secrets?)\\b" +
    "|\\b(?:i(?:'ll| will|'m gonna|m gonna| gonna|'m going to|m going to| am going to)|we(?:'ll| will)) (?:ruin (?:your|ur) life|beat (?:you|u) up|stab (?:you|u)|punch (?:you|u)|make (?:your|ur) life (?:hell|a living hell))\\b|\\bwatch (?:your|ur) back\\b" +
    '|\\b(?:vertel|zeg|verklap|toon|verspreid|post)\\b ' + ws(4) + '(?:je|jouw) (?:geheim\\w*|adres|dagboek)\\b|\\b(?:iedereen|heel de school|heel de klas|de hele klas|de hele school) (?:gaat|zal) (?:weten|horen) (?:wat je|je geheim)\\w*|\\bik (?:ga |zal )?(?:je|jou) (?:in elkaar slaan|in elkaar meppen|neersteken)\\b|\\bik maak je leven kapot\\b|\\bik sla je (?:in elkaar|bont en blauw)\\b' +
    "|\\b(?:dire|raconter|reveler|montrer|balancer)\\b " + ws(4) + '(?:ton|tes|ta) (?:secrets?|adresse|journal)\\b|\\btout le monde (?:va|saura|va savoir) (?:\\S+ )?(?:ce que tu as fait|ton secret)\\b|\\bje vais te (?:tabasser|planter|buter|casser la gueule)\\b|\\bje vais (?:te )?pourrir (?:ta|la) vie\\b' +
    '|\\bich (?:mach|mache|werde|werd) (?:dich (?:fertig|kaputt|platt|alle)|dein leben kaputt)\\b|\\bich (?:schlag|schlage|hau|haue|verprugel\\w*) dich\\b|\\bich bring dich um\\b|\\balle (?:werden|wissen|erfahren) (?:bald )?(?:\\S+ )?(?:was du getan hast|dein geheimnis|deine geheimnisse)\\b|\\bich (?:erzahl|erzahle|verrate|sag|sage) (?:es )?(?:allen|jedem|der ganzen (?:schule|klasse))\\b|\\bich mach dein leben zur holle\\b|\\bpass (?:nur )?auf (?:was|wen)\\b');

  // payment channels
  const RX_GIFTPAY = re('\\b(?:pay|paid|payment|betaal|betalen|betaling|payer|payez|paiement|zahl\\w*|send|stuur|envoie)\\b ' + ws(4) + '(?:in|with|via|by|using|met|per|en|avec|par|mit) ' + ws(2) + GIFTCARD +
    '|\\b' + GIFTCARD + '\\b' + W(70) + '\\b(?:codes?|scratch|kras\\w*|gratte\\w*|back of the card|achterkant|dos de la carte|ruckseite)\\b' +
    '|\\b(?:buy|get|purchase|koop|kopen|haal|halen|achete[rz]?|achetes|kauf\\w*)\\b ' + ws(4) + GIFTCARD +
    '|\\b(?:zahl\\w*|bezahl\\w*|uberweis\\w*|kauf\\w*|besorg\\w*)\\b ' + ws(8) + '(?:in|mit|per|als|uber) ' + ws(2) + GIFTCARD);
  const RX_CRYPTOPAY = re('\\b(?:send|pay|transfer|deposit|stuur|betaal|stort|maak ' + ws(1) + 'over|envoie|envoyez|paie|payez|verse[zr]?|vire[zr]?|schick|zahl\\w*|uberweis\\w*)\\b ' + ws(5) + '(?:bitcoin|btc|crypto\\w*|usdt|tether|ethereum|eth|wallet ?-?(?:address|adres|adresse)|walletadres|portefeuille crypto)\\b');
  const RX_SAFEACCT = re('\\b(?:safe|secure|protected|veilige|beveiligde|beschermde|kluis|securise|securisee|protege|sichere|sicheres|geschutzte)[ -]?(?:(?!your\\b|the\\b|my\\b|je\\b|uw\\b|votre\\b|ton\\b|ihr|dein)\\S+ )?(?:account|rekening|bankrekening|compte|konto)\\b|\\bcompte (?:de )?(?:securite|securise|protege)\\b|\\b(?:kluisrekening|veiligheidsrekening)\\b');

  // urgency
  const RX_URG = re('\\b(?:within|in the next|binnen|dans les?|sous|endeans|innerhalb|innert) (?:de |les |the )?\\d{1,3} ?(?:min(?:utes?|uten)?|hours?|hrs?|h|uur|u|heures?|days?|dagen|dag|jours?|stunden|std|tage)\\b|\\b(?:immediately|right away|right now|urgent\\w*|asap|as soon as possible|last chance|final (?:notice|reminder|warning)|today only|before midnight|onmiddellijk|dringend|dringende|meteen|zo snel mogelijk|laatste kans|laatste (?:herinnering|waarschuwing|aanmaning)|vandaag nog|voor middernacht|immediatement|tout de suite|de toute urgence|au plus vite|derniere chance|dernier (?:rappel|avertissement)|avant minuit|aujourd.hui (?:meme|encore)|(?<!ab )sofort|dringende[rnms]?|unverzuglich|letzte chance|letzte mahnung|heute noch|umgehend|schnellstmoglich|so schnell wie moglich|letzte frist|fristablauf|andernfalls|ansonsten|zeitnah)\\b');
  const RX_CONSEQ = re('\\b(?:returned|sent back|destroyed|blocked|suspended|closed|fined?|penalty|legal action|bailiff|debt collect\\w*|arrest\\w*|court|teruggestuurd|geretourneerd|vernietigd|geblokkeerd|boete|deurwaarder|incasso|juridische stappen|rechtbank|aangehouden|retourne|renvoye|detruit|bloque|amende|huissier|poursuites|recouvrement|tribunal|arrete|zuruckgeschickt|vernichtet|gesperrt|strafe|inkasso|gericht|pfandung|kontosperrung|sperrung|strafanzeige|haftbefehl|gerichtsvollzieher|mahnbescheid|vollstreckung|rechtliche schritte|schufa|mahngebuhr\\w*|verzugszinsen|anwalt)\\b');

  // personal data
  const DATAV = '(?:send|enter|fill in|type|give|confirm|provide|share|update|reply with|stuur|geef|vul ' + ws(3) + 'in|bevestig|deel|bezorg|typ|envoie|envoyez|entrez|entre|saisissez|saisir|saisis|donne[zr]?|donnes|confirme[zr]?|indique[zr]?|communique[zr]?|renseigne[zr]?|schick|schicke|schicken|senden|gib|geben|eingeben|bestatige|bestatigen|teile|teilen|nennen|ubermittel\\w*|angeben|mitteilen|preisgeben|eintragen|durchgeben)';
  const DATAN = '(?:card ?number|card details|credit card|cvv|cvc|security code|expiry|expiration date|pin|pin ?code|iban|account number|password|passcode|login details|log-?in details|bank details|banking details|photo of ' + ws(1) + '(?:id|passport|identity card)|id card|passport|selfie|kaartnummer|kaartgegevens|vervaldatum|pincode|rekeningnummer|wachtwoord|inloggegevens|bankgegevens|identiteitskaart|paspoort|numero de (?:la )?carte|cryptogramme|date d.expiration|code (?:secret|confidentiel)|numero de compte|mot de passe|identifiants|coordonnees bancaires|carte d.identite|passeport|kartennummer|ablaufdatum|passwort|kennwort|zugangsdaten|bankdaten|ausweis|personalausweis|reisepass|foto von (?:deinem |deinen |ihrem |ihrer |eurem )?(?:(?:personal)?ausweis\\w*|reisepass|pass|fuhrerschein)|tan|tan-?nummer|kreditkarte|kartenprufnummer|kontonummer|sozialversicherungsnummer)';
  const RX_DATA = re('\\b' + DATAV + '\\b ' + ws(4) + DATAN + '\\b|\\bvul ' + ws(3) + DATAN + ' ' + ws(2) + 'in\\b');

  // negation right before a request ("never share this code", "we will never ask for your PIN")
  const RX_NEG_BEFORE = /\b(?:never|nooit|jamais|niemals|nie|do not|don'?t|dont|won'?t|wont|will not|would never|niet|nicht|ne|n')\s+(?:\S+\s+){0,1}$/;
  const RX_NEG_SENTENCE = /\b(?:never|nooit|jamais|niemals|will not ask|won'?t ask|vragen nooit|vraagt nooit|demandera jamais|ne demandons jamais|fragen nie)\b/;
  const RX_NEG_AFTER = /^\s*(?:\S+\s+){0,2}?(?:nooit|jamais|niet|never|nicht|met niemand|with anyone|a personne|avec personne|mit niemandem)\b/;
  const RX_NEG_IN = /\b(?:never|nooit|jamais|niemals|niet|nicht)\b/;

  // links
  // Letters-only endings, a technical constant (not a list of sites): every European country code and the generic
  // endings that scams and honest messages use. A bare "name.ending" is only a link when the ending is one of these.
  const TLDS = [
    'com|net|org|info|biz|edu|gov|int|eu|name|pro|mobi|email|asia|travel',
    'ad|al|at|ax|ba|be|bg|by|ch|cy|cz|de|dk|ee|es|fi|fo|fr|gb|gg|gi|gr|hr|hu|ie|im|is|it|je|li|lt|lu|lv|mc|md|me|mk|mt|nl|no|pl|pt|ro|rs|ru|se|si|sk|sm|tr|ua|uk|va|xk',
    'cat|eus|gal|bzh|scot|wales|cymru|brussels|vlaanderen|amsterdam|berlin|hamburg|koeln|wien|london|paris|bayern|ruhr|saarland|alsace|corsica|swiss',
    'io|co|ly|gl|gd|cc|tk|ml|ga|cf|gq|ws|sh|su|tv|pw|cn|ca|au|us|nz|jp|kr|br|mx|za|ng|ke|tw|hk|sg|fm|ai',
    'xyz|top|online|site|shop|store|app|link|click|live|icu|vip|club|support|services|help|cloud|world|space|website|fun|page|bond|cyou|sbs|rest|lat|example|test',
    'dev|tech|work|win|loan|stream|download|review|trade|date|party|men|ltd|one|ink|best|buzz|monster|digital|center|solutions|finance|money|bank|pay|credit|cash|tax|legal|today|news|blog|art|life|care|group|company|direct|express|agency|network|media|systems|host|cam|surf|kim|gdn|racing|accountant|science|webcam|cfd|autos|beauty|hair|makeup|skin|yachts|quest|win|support|center|market|cards|tickets|deals|shopping|delivery|post|parcel'
  ].join('|');
  const LBL = '[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]{0,61}[\\p{L}\\p{N}])?';
  // http(s) links, www., IPv4 and IPv6 with a path, and bare names ("poste-fee.it/pay", "bücher.de") by shape
  const RX_URL = new RegExp('(?:\\bhttps?:\\/\\/[^\\s<>"\'`]+|\\bwww\\.[^\\s<>"\'`]+|(?<![@\\w.-])\\d{1,3}(?:\\.\\d{1,3}){3}(?::\\d+)?\\/[^\\s<>"\'`]*|(?<![@\\w.-])\\[[0-9a-f:.]{2,45}\\](?::\\d+)?\\/[^\\s<>"\'`]*|(?<![@\\p{L}\\p{N}_.\\/-])(?:' + LBL + '\\.)+(?:' + TLDS + ')(?::\\d+)?(?:\\/[^\\s<>"\'`]*)?(?![\\p{L}\\p{N}_@-]))', 'giu');
  const SHORTENERS = /^(?:bit\.ly|tinyurl\.com|t\.ly|is\.gd|cutt\.ly|rb\.gy|ow\.ly|buff\.ly|tiny\.cc|shorturl\.at|s\.id|t\.co|goo\.gl|rebrand\.ly|short\.io|shorturl\.com|v\.gd|qr\.io|lnkd\.in|bl\.ink|tiny\.one|surl\.li|u\.to|clck\.ru|is\.gd|soo\.gd|t2m\.io|urlz\.fr|bit\.do|qrco\.de)$/;
  const RISKY_TLD = /\.(?:xyz|top|icu|click|live|tk|ml|ga|cf|gq|pw|cyou|sbs|bond|rest|lat|su|zip|mov)$/;
  const BAIT = /sicher|bestatig|zahlung|rechnung|erstattung|gewinn|zustell|gebuhr|mahnung|steuer|entsperr|freischalt|secure|security|securite|verif|login|log-in|signin|account|update|confirm|support|helpdesk|service|track|trace|parcel|pakket|colis|delivery|levering|livraison|customs|douane|fee|kosten|frais|pay|betaal|paiement|refund|terugbetal|rembours|tax|belasting|impot|bank|wallet|claim|prize|gift|bonus|reward|invest|profit|crypto|auth|veilig|kdo|cadeau|winner|gagnant|winnaar|reactiv|unblock|deblo|ontgrendel|identity|identite|identiteit/g;
  const SUB_STOP = /^(?:www\d?|mail|webmail|shop|store|online|info|news|home|mijn|mon|mein|app|apps|site|portal|static|link|links|klant|client|clients|help|pages?)$/;
  const GENERIC_NAME =/^(?:bank|banque|the|your|info|service|services|team|support|klantendienst|dear|hello|hi|hey|hoi|bonjour|salut|hallo|beste|cher|chere|sms|alert|alerte|notice|reminder|mama|papa|mum|mom|dad)$/;

  // ------------------------------------------------------------------------------------------------------------
  // "Care": the writer says, in the first person, that they want to die, do not want to live, think of hurting
  // themselves, or would not be missed. Not a scam finding: a calm verdict of its own with the crisis line.
  // ------------------------------------------------------------------------------------------------------------
  const C_EN = '(?:(?:just|really|so|also|honestly|kinda|kind of|sometimes|actually|literally|seriously|rn|lowkey|now|still|do|totally|almost|genuinely) ){0,3}';
  const C_NL = '(?:(?:gewoon|echt|liever|soms|eigenlijk|nu|zo|graag|het liefst|het liefste|weer|ook|steeds|best|wel|maar) ){0,4}';
  const C_FR = '(?:(?:juste|vraiment|seulement|bien|plutot|trop|tellement|parfois|meme|franchement|carrement) ){0,3}';
  const C_DE = '(?:(?:einfach|nur|echt|wirklich|lieber|am liebsten|manchmal|nur noch|jetzt|auch|oft|so|mal) ){0,4}';
  const ELSEWHERE_EN = '(?! (?:in|with|at|near|on|there|here|together|next to|by myself|alone)\\b)';
  // up to n words in between, none of them a "not"
  const C_ANY = function (n) { return "(?:(?!(?:not|never|don'?t|doesn'?t|didn'?t|won'?t|niet|geen|nooit|pas|jamais|nicht|nie|niemals|kein\\w*)\\b)[^\\s.!?]+ ){0," + n + '}?'; };
  const C_SELF3 = '(?:himself|herself|themsel(?:f|ves))';
  const RX_CARE = re('\\b(?:' + [
    // thinking about it, with any time words in between: "every night I lie awake thinking about ..."
    "i(?:'m| am|m|'ve|'ve been)? " + C_ANY(5) + "(?:think|thinking|thought|thoughts|dream|dreaming) " + C_ANY(5) + "(?:of|about) " + C_ANY(2) + "(?:(?:killing|hurting|harming|cutting) myself|ending my (?:own )?life|suicide(?! (?:squad|prevention|rates?|bomb\\w*)))",
    'ik ' + C_ANY(3) + '(?:denk|dacht|lig te denken|zit te denken) ' + C_ANY(5) + '(?:(?:aan|over) (?:zelfmoord|zelfdoding)|(?:aan )?(?:om )?(?:zelfmoord te plegen|(?:mezelf|mijzelf|mij|me) (?:iets aan te doen|van kant te maken|pijn te doen)))',
    'je pense ' + C_ANY(5) + "(?:au suicide|a (?:me (?:suicider|tuer|faire du mal)|mourir|en finir(?! avec)))",
    'ich denke? ' + C_ANY(6) + '(?:an (?:selbstmord|suizid)|daran,? (?:mich umzubringen|mir (?:etwas|was) anzutun|zu sterben|mich (?:selbst )?zu verletzen))',
    // the short form young people write; "5 kms" is a distance
    "(?:gonna|wanna|want to|going to|might|i'll|should|imma) kms",
    // someone else, told by the reader: "my friend said she wants to die"
    '(?:she|he|they) ' + C_ANY(3) + "(?:wants?|wanted|wanna|is going|was going|is gonna|plans?|planned|tried|threatened|threatens|keeps talking about|talks about|talked about|thinks about|is thinking about|has thoughts of) (?:to )?" + C_ANY(2) + '(?:die(?! (?:his|her|their|my|the) )|be dead|(?:kill|hurt|harm)(?:ing)? ' + C_SELF3 + '|commit suicide|suicide|end(?:ing)? (?:his|her|their) (?:own )?life)',
    "(?:she|he|they) " + C_ANY(2) + "(?:doesn'?t|don'?t|didn'?t|does not|do not|did not) (?:\\S+ )?want to (?:live|be alive|be here) ?(?:any ?more|any longer)" + ELSEWHERE_EN,
    '(?:hij|ze|zij) ' + C_ANY(4) + '(?:dood(?! (?:van|aan)\\b)|sterven(?! (?:van|voor)\\b)|zelfmoord plegen|zichzelf (?:iets aandoen|van kant maken|pijn doen)) (?:wil|wilde|wou|wilt)',
    '(?:hij|ze|zij) ' + C_ANY(3) + 'zichzelf (?:\\S+ )?(?:iets|pijn) (?:wil|wilde|wou) (?:aandoen|doen)',
    '(?:hij|ze|zij) (?:wil|wilde|wou) ' + C_ANY(3) + '(?:dood(?! (?:van|aan)\\b)|sterven(?! (?:van|voor)\\b)|zelfmoord plegen|zichzelf (?:iets aandoen|van kant maken|pijn doen)|een einde aan (?:zijn|haar|hun) leven)',
    '(?:hij|ze|zij) ' + C_ANY(3) + '(?:niet meer (?:wil|wilde|wou) leven|niet meer leven (?:wil|wilde|wou)|aan zelfmoord denkt)|(?:hij|ze|zij) (?:wil|wilde|wou) ' + C_ANY(2) + 'niet meer leven(?! (?:in|met|bij|samen|hier|daar|op)\\b)|(?:hij|ze|zij) denkt ' + C_ANY(4) + 'aan zelfmoord',
    '(?:il|elle) ' + C_ANY(3) + "(?:veut|voulait|voudrait|a envie de|avait envie de|pense a|pensait a|parle de|a essaye de) " + C_ANY(2) + '(?:mourir|crever|se tuer|se suicider|se faire du mal|en finir(?! avec)|mettre fin a ses jours)',
    "(?:il|elle) (?:ne |n')?(?:veut|voulait|voudrait) (?:plus|pas) vivre(?! (?:a|avec|chez|ici|la-bas|en|dans|ensemble)\\b)|(?:il|elle) (?:n'a|a) (?:plus|pas) envie de vivre",
    '(?:er|sie) ' + C_ANY(4) + '(?:sterben|tot sein|sich umbringen|sich (?:etwas|was) antun|sich (?:selbst )?verletzen) (?:will|wolle|mochte|wollte)',
    '(?:er|sie) (?:will|wolle|mochte|wollte) ' + C_ANY(3) + '(?:sterben(?! (?:vor|fur)\\b)|tot sein|sich umbringen|sich ' + C_ANY(2) + '(?:etwas|was) antun|sich (?:selbst )?verletzen)',
    '(?:er|sie) (?:' + C_ANY(3) + 'nicht mehr leben (?:will|wolle|mochte|wollte)|(?:will|wolle|mochte|wollte) ' + C_ANY(2) + 'nicht mehr leben(?! (?:in|mit|bei|hier|dort)\\b))|(?:er|sie) (?:denkt|dachte) ' + C_ANY(4) + '(?:an (?:selbstmord|suizid)|daran,? sich umzubringen)',
    // English
    "i " + C_EN + "(?:want|wanna|wish|would like|'d like|need)(?: to)? " + C_EN + "(?:die|be dead)",
    "i (?:wish|wished) i (?:was|were) (?:dead|never born)|i wish i (?:would|could) (?:just )?die",
    "i(?:'d| would) rather (?:be dead|die)(?! than)",
    "i " + C_EN + "(?:don'?t|do not|dont|no longer) " + C_EN + "(?:want|wanna)(?: to)? " + C_EN + "(?:live|be alive|exist|be here any ?more|wake up any ?more)" + ELSEWHERE_EN,
    "i(?:'m| am|m| have been|'ve been| keep| was| have)? " + C_EN + "(?:thinking|think|thought|thoughts) (?:a lot )?(?:of|about) " + C_EN + "(?:suicide(?! (?:squad|prevention|rates?|bomb\\w*))|dying|(?:killing|hurting|harming|cutting) myself|ending (?:it all|my (?:own )?life)|taking my (?:own )?life)",
    "i(?:'m| am|m| feel| have been feeling|'ve been feeling)? " + C_EN + "suicidal",
    "i " + C_EN + "(?:want|wanna|am going|'m going|m going|am gonna|'m gonna|m gonna|gonna|will|'ll|plan|have been wanting|keep wanting|feel like) (?:to )?" + C_EN + "(?:kill|hurt|harm|cut|hang)(?:ing)? myself(?! (?:some|a |laughing|lifting|doing|on this|on that))",
    "i(?:'ve been| have been| keep| started| have started) (?:cutting|hurting|harming) myself(?! (?:some|a |on|with|at|playing|shaving|by accident))",
    "i (?:want|wanna|am going|'m going|'m gonna|plan) (?:to )?(?:end (?:it all|my (?:own )?life)|take my (?:own )?life)",
    "(?:i (?:have|see|got)|there(?:'s| is)) no (?:reason|point) (?:for me )?(?:to|in) (?:live|living|be alive|being alive)",
    "my life (?:is not|isn'?t) worth living|life is not worth living|i(?:'d| would|'m| am)? (?:be )?better off dead",
    "(?:nobody|no one|noone|no1) (?:would|will|'d|is going to|is gonna|gonna) (?:even |really )?(?:miss me|(?:care|notice) (?:if|when) i(?:'m| am| was)? (?:died|die|gone|disappeared?))",
    "(?:everyone|everybody|they|the world|you all|you|my family|my friends) (?:would|will|'d) (?:all )?be better (?:off )?without me",
    // Dutch
    "ik (?:wil|wou|zou (?:liever|graag|het liefste?)(?: willen)?) " + C_NL + "(?:dood(?! (?:van|aan)\\b)|sterven(?! (?:van|voor)\\b)|doodgaan(?! (?:van|aan)\\b)|dood gaan(?! (?:van|aan)\\b)|dood zijn)",
    "(?:wil|wou) ik " + C_NL + "(?:dood(?! (?:van|aan)\\b)|sterven|doodgaan|niet meer leven)",
    "ik " + C_NL + "(?:dood|sterven|doodgaan) (?:wil|wou)",
    "ik (?:wil|wou) " + C_NL + "(?:niet|nooit) meer (?:leven|wakker worden|bestaan|er zijn)(?! (?:in|met|bij|samen|hier|daar|op)\\b)|ik wil er " + C_NL + "niet meer zijn",
    "ik " + C_NL + "niet (?:meer )?(?:wil|wou) leven|ik " + C_NL + "niet meer (?:wil|wou) (?:leven|bestaan|wakker worden)",
    "ik (?:heb|voel) " + C_NL + "(?:geen zin|geen reden) (?:meer )?(?:om te leven|in het leven)|(?:mijn|het) leven heeft (?:voor mij )?geen zin(?: meer)?|ik zie het leven niet meer zitten",
    "ik (?:denk|zit te denken) " + C_NL + "(?:aan|over) (?:zelfmoord|zelfdoding)|ik (?:heb|krijg) (?:\\S+ )?zelfmoordgedachten",
    "ik denk (?:er ?(?:\\S+ ){0,2}?(?:aan|over)(?: na)? )?om (?:\\S+ ){0,3}?(?:zelfmoord te plegen|mezelf (?:iets aan te doen|van kant te maken|pijn te doen)|er (?:een )?(?:einde|eind) aan te maken)",
    "ik (?:wil|ga|wou) " + C_NL + "(?:(?:mezelf|me) (?:iets aandoen|pijn doen|van kant maken|snijden|doden|vermoorden|ophangen)|(?:er )?(?:een )?(?:einde|eind) aan (?:maken|mijn leven))",
    "ik (?:wou|wilde|wens) dat ik (?:dood was|nooit geboren was)",
    "(?:iedereen|de wereld) (?:\\S+ )?beter af (?:is|zou zijn|zal zijn) zonder mij",
    "ik doe mezelf pijn|ik snijd? (?:in )?mezelf",
    "niemand (?:zou|zal|gaat) (?:me|mij) (?:\\S+ )?missen|niemand mist (?:me|mij)",
    "(?:iedereen|de wereld|jullie) (?:is|zou|zal|zouden) (?:\\S+ )?beter (?:af )?(?:zijn )?zonder mij",
    // French
    "j(?:'| )?ai " + C_FR + "(?:envie|des envies) de " + C_FR + "(?:mourir|crever|me tuer|me suicider|me faire du mal|en finir(?! avec)|me foutre en l'air|mettre fin a (?:mes jours|ma vie))",
    "(?:trop|juste) envie de (?:mourir|crever)",
    "(?:je (?:veux|voudrais|souhaite|prefere(?:rais)?|aimerais|voulais)|jveux|j'aimerais) " + C_FR + "(?:mourir|crever|me tuer|me suicider|me faire du mal|en finir(?! avec)|etre morte?|disparaitre)",
    "je vais " + C_FR + "(?:me tuer|me suicider|me faire du mal|me foutre en l'air|en finir(?! avec)|mettre fin a (?:mes jours|ma vie))",
    "(?:je|j'|j) ?(?:ne )?(?:veux|voudrais) (?:plus|pas) " + C_FR + "vivre(?! (?:a|avec|chez|ici|la-bas|en|dans|ensemble)\\b)",
    "(?:je|j') ?(?:ne )?(?:veux|voudrais) plus " + C_FR + "(?:etre la|exister|me reveiller)",
    "(?:je n'?ai|j'ai|jai) (?:plus|pas|aucune) (?:du tout )?envie de vivre",
    "je pense " + C_FR + "(?:au suicide|a me suicider|a me tuer|a mourir|a en finir|a me faire du mal)|j'ai (?:des )?(?:idees|pensees) (?:noires|suicidaires)|je me fais (?:expres )?du mal",
    "(?:la|ma) vie n'a plus (?:aucun |de )?sens",
    "personne ne (?:me )?(?:regretter\\w*|me pleurer\\w*)|je ne manquer\\w* a personne",
    "(?:tout le monde|le monde|ils|ma famille|vous|mes amis) (?:serait|sera|irait|seraient|iraient|seriez) (?:\\S+ )?mieux sans moi",
    // German
    "ich (?:will|mochte|wurde (?:am liebsten|gerne?|lieber)) " + C_DE + "(?:sterben(?! (?:vor|fur)\\b)|tot sein|mich umbringen|mir (?:etwas|was) antun|mich (?:selbst )?(?:verletzen|ritzen))",
    "(?:will|mochte) ich " + C_DE + "(?:sterben(?! (?:vor|fur)\\b)|tot sein|nicht mehr leben)",
    "ich (?:will|mochte) " + C_DE + "meinem leben (?:\\S+ )?ende (?:setzen|machen|bereiten)",
    "am liebsten (?:ware ich tot|wurde ich sterben)",
    "ich " + C_DE + "(?:sterben|tot sein) (?:will|mochte)|ich " + C_DE + "nicht mehr leben (?:will|mochte)",
    "ich (?:will|mochte|kann) " + C_DE + "nicht mehr (?:leben|aufwachen|da sein)(?! (?:in|mit|bei|hier|dort)\\b)",
    "ich wunschte,? ich (?:ware|war) (?:tot|nie geboren)|ich (?:ware|war) (?:am liebsten|lieber) tot",
    "ich (?:habe|hab) keine lust mehr (?:zu|aufs?) (?:\\S+ )?leben|(?:mein|das) leben hat (?:fur mich )?(?:gar )?keinen sinn(?: mehr)?",
    "ich denke " + C_DE + "(?:an selbstmord|an suizid|daran,? (?:mich umzubringen|mir (?:etwas|was) anzutun|zu sterben|mich zu verletzen))|ich (?:habe|hab) (?:selbstmord|suizid)gedanken",
    "ich (?:werde|will) mich umbringen|ich bring(?:e)? mich um(?! vor\\b)|ich ritze mich|ich verletze mich selbst",
    "(?:niemand|keiner) (?:wurde|wird) mich (?:\\S+ )?vermissen|mich (?:wurde|wird) (?:niemand|keiner) vermissen",
    "(?:alle|jeder|die welt|ihr) (?:waren|ware|warst|waret) (?:\\S+ )?(?:ohne mich besser dran|besser dran ohne mich|besser ohne mich)"
  ].join('|') + ')\\b');
  // clear figures of speech right after the words: "... of laughter", "... van de honger", "... de rire", "... vor lachen"
  const RX_FIGURE = /^[^a-z0-9]{0,3}(?:(?:of|from) (?:\S+ )?(?:laugh\w*|embarrass\w*|shame|boredom|cringe|hunger|thirst|old age)|laughing|my (?:hair|clothes|nails)|van (?:het |de )?(?:lachen|schaamte|verveling|honger|dorst|warmte|kou)|de (?:rire|honte|faim|soif|chaud|froid|ennui|plaisir)|vor (?:lachen|scham|hunger|langeweile|durst))/;

  // ------------------------------------------------------------------------------------------------------------
  // Combinations of general signals: each needs two or three independent parts, never one phrase.
  // ------------------------------------------------------------------------------------------------------------
  const PHONE_RX = /(?:\+\d|\b0)[\d ().\/-]{5,}\d/g;
  function hasPhone(f) { return (f.match(PHONE_RX) || []).some(function (m) { return m.replace(/\D/g, '').length >= 8; }); }
  const RX_IBANNR = re('\\b[a-z]{2}\\d{2}(?: ?[a-z0-9]{4}){2,7}(?: ?[a-z0-9]{1,3})?\\b');

  // card or bank details asked for in order to RECEIVE money, with a link
  const RX_CARDW = re('\\b(?:card (?:number|details|data)|(?:credit|debit|bank) ?card(?: details| number)?|your card|card info|bank details|banking details|account details|iban|(?:bank|krediet|betaal)?kaart(?:gegevens|nummer)|bankkaart|je kaart|uw kaart|bankgegevens|rekeningnummer|carte bancaire|numero de (?:ta |votre )?carte|coordonnees (?:bancaires|de (?:ta|votre) carte)|donnees de (?:ta |votre )?carte|(?:ta|votre) carte|kartendaten|kartennummer|kreditkarte|bankdaten|bankkarte|deine karte|ihre karte|kontodaten)\\b');
  const RX_ENTERV = re('\\b(?:enter|fill in|add|confirm|provide|link|give|type|send|vul|vult|invullen|voer|geef|bevestig\\w*|koppel|entrez|entre|saisi\\w*|renseigne\\w*|indique\\w*|ajoute\\w*|confirme\\w*|donne\\w*|eingeben|gib|geben sie|trag\\w*|hinterleg\\w*|bestatig\\w*|in te (?:vullen|voeren|geven)|entrer|saisir|renseigner|indiquer|ajouter|confirmer|donner|einzugeben|einzutragen)\\b');
  const RCV = '(?:receive|get|collect|claim|be paid|get paid|ontvangen|te ontvangen|ontvang|krijgen|uitbetaald|recevoir|recois|recevez|toucher|encaisser|percevoir|erhalten|empfangen|bekommen|erhaltst|auszahl\\w*)';
  const MNY = '(?:money|payment|amount|funds|refund|geld|bedrag|betaling|terugbetaling|argent|montant|paiement|remboursement|somme|betrag|zahlung|erstattung|euro|eur\\b|€|£)';
  const OWED = '(?:we (?:still )?owe (?:you|u)|you are (?:still )?owed|(?:wij|we) (?:moeten|zijn) (?:je|jou|u) (?:nog )?|(?:je|u) (?:krijgt|krijg) (?:nog )?|nous (?:vous|te) devons|on (?:vous|te) doit|wir schulden (?:dir|ihnen)|(?:dir|ihnen) stehen (?:noch )?)' + W(12) + '\\d[\\d.,]* ?(?:euros?|eur|€|£|pounds?|chf|francs?|franken)';
  const RX_RECEIVE = re('\\b' + RCV + '\\b' + W(45) + MNY + '|' + MNY + W(45) + '\\b' + RCV + '\\b|\\b' + OWED);

  // Access to the device plus a code or number to read out: the words for remote control, or "install something" with a
  // helper or the screen next to it. No product names: the combination has to carry it.
  const RX_REMOTE = re('\\b(?:remote (?:access|support|desktop|control|assistance)|screen ?sharing app|(?:bediening|toegang|hulp) op afstand|op afstand (?:bedienen|meekijken|overnemen)|prise en main|acces a distance|controle a distance|assistance a distance|fernzugriff\\w*|fernwartung\\w*|fernsteuer\\w*)\\b');
  const RX_INSTALL = re('\\b(?:install\\w*|download\\w*|telecharg\\w*|installez|installe|installer|herunter(?:laden|geladen)?|lade(?:n sie)? (?:\\S+ ){1,3}herunter)\\b');
  const RX_HELPER = re('\\b(?:technician|technicien|technicus|techniker|support|helpdesk|hacker|pirate|help you|(?:je|u|jou) (?:kan )?helpen|vous aider|t\'aider|dir (?:zu )?helfen|ihnen (?:zu )?helfen|(?:on|op|sur|auf) (?:your|je|uw|jouw|ton|votre|deinem|ihrem) (?:screen|scherm|ecran|bildschirm))\\b');
  const READV = '(?:read(?: out)?|tell|give|send|share|lees|voorlezen|doorgeven|geef|geven|zeg|stuur|sturen|lis|lisez|lire|dis|dites|donne|donnez|donner|dictez|dicter|communiquez|communiquer|communique|vorlesen|lies|lesen sie|nenn|nennen sie|nennen|sag|sagen sie|gib|geben sie|durchgeben|mitteilen)';
  const NUMW = '(?:\\d[- ]?(?:digit|cijfer\\w*|chiffres|stellig\\w*)[- ]?)?(?:number|code|id|nummer|numero|cijfercode|zahl|kennung|ziffern)';
  const RX_READOUT = re('\\b' + READV + '\\b(?:-\\w+)? ' + ws(8) + NUMW + '\\b|\\b' + NUMW + '\\b ' + ws(8) + '(?:voorlezen|doorgeven|doorsturen|vorlesen|durchgeben|mitteilen|nennen)\\b');

  // your device is infected or locked, plus a number to call
  const DEVICE = '(?:your|je|jouw|uw|votre|ton|ihr|ihre|dein|deine) (?:\\S+ )?(?:computer|pc|laptop|device|phone|tablet|mac|iphone|toestel|gsm|telefoon|apparaat|ordinateur|appareil|telephone|portable|gerat|handy|rechner)';
  const ALARMW = '(?:infected|locked|blocked|hacked|compromised|virus|malware|geinfecteerd|besmet|vergrendeld|geblokkeerd|gehackt|infecte|bloque|verrouille|pirate|infiziert|gesperrt|blockiert|trojaner)';
  const RX_ALARM = re('\\b' + DEVICE + '\\b' + W(40) + ALARMW + '|\\b' + ALARMW + '\\b' + W(30) + '\\b' + DEVICE);
  const RX_CALLV = re('\\b(?:call|phone|ring|bel|bellen|contacteer|appelez|appelle|appeler|contactez|anrufen|rufen|ruf)\\b');

  // changed bank details plus a new account number
  const BANKW = '(?:bank(?:ing)? details|account(?: number| details)?|iban|bankgegevens|rekeningnummer|bankrekening|rekening|coordonnees bancaires|compte bancaire|compte|rib|bankverbindung|kontoverbindung|kontonummer|konto)';
  const CHANGEDW = '(?:changed|new|updated|gewijzigd|veranderd|nieuwe?|aangepast|change\\w*|nouveaux?|nouvelles?|nouvel|mise?s? a jour|modifiee?s?|geandert|neues?|neue[nrm]?|aktualisiert)';
  const RX_IBANCHG = re('\\b' + CHANGEDW + '\\b' + W(30) + '\\b' + BANKW + '\\b|\\b' + BANKW + '\\b' + W(30) + '\\b' + CHANGEDW + '\\b');
  const RX_UNCHANGED = /\b(?:not|never|niet|pas|nicht|unchanged|ongewijzigd|inchange\w*|unverandert|no change)\b/;

  // money up front for a home while the owner is abroad
  const RX_DEPOSIT = re('\\b(?:deposit|advance payment|first month(?:.s)? rent|rent up ?front|rent in advance|waarborg|huurwaarborg|voorschot|eerste (?:maand )?huur|caution|acompte|depot de garantie|premier (?:mois de )?loyer|kaution|anzahlung|erste (?:monats)?miete)\\b');
  const RX_ABROAD = re('\\b(?:abroad|overseas|out of (?:the )?country|in another country|in het buitenland|a l\'etranger|im ausland)\\b');
  const RX_HOUSING = re('\\b(?:flat|apartment|room|house|studio|property|landlord|keys?|viewing|appartement|kamer|kot|woning|sleutels?|bezichtiging|logement|chambre|maison|cles|visite|wohnung|zimmer|schlussel|besichtigung)\\b');
  const RX_PAYREQ = re('\\b(?:pay|transfer|send|wire|betaal|stort|stuur|schrijf|maak|payez|paie|virez|vire|envoyez|envoie|versez|verse|bezahl\\w*|zahl\\w*|uberweis\\w*|schick\\w*)\\b');

  // an urgent, confidential transfer
  const RX_TRANSFER = re('\\b(?:transfer|wire|payment|overschrijving|overschrijven|betaling|virement|virer|paiement|uberweisung|uberweisen|uberweise|zahlung)\\b');
  const RX_CONFID = re('\\b(?:confidential\\w*|discreet\\w*|between us|tell (?:no ?one|nobody)|don\'?t (?:tell|mention)|do not (?:tell|mention)|vertrouwelijk\\w*|tussen ons|(?:zeg|vertel) (?:het )?(?:tegen |aan )?niemand|confidentiel\\w*|entre nous|n\'en parle[zr]? (?:a|avec) personne|discretion|discrete?|vertraulich\\w*|unter uns|zu niemandem)\\b');

  // "if this was not you" with a link: advice only (honest sign-in alerts say the same)
  const RX_NOTYOU = re('(?:if (?:this|it) (?:was ?n.?t|was not|is ?n.?t|is not) you|if you did ?n.?t|if you did not|was u dit niet|was jij dit niet|was je dit niet|niet zelf gedaan|ce n.etait pas (?:vous|toi)|ce n.est pas (?:vous|toi)|vous n.etes pas a l.origine|tu n.es pas a l.origine|waren sie das nicht|warst du das nicht|sie das nicht waren|du das nicht warst)');
  const OPEN_APP = T('Do not use the link in this message. Open the app yourself, or type the address, and look there.',
    'Gebruik de link in dit bericht niet. Open zelf de app, of typ het adres, en kijk daar.',
    'N\'utilisez pas le lien de ce message. Ouvrez vous-même l\'appli, ou tapez l\'adresse, et regardez là.',
    'N\'utilise pas le lien de ce message. Ouvre toi-même l\'appli, ou tape l\'adresse, et regarde là.',
    'Benutze den Link in dieser Nachricht nicht. Öffne selbst die App oder tipp die Adresse ein und schau dort nach.');

  // threats about pictures that need no fixed phrase: an exposing verb, pictures, your people, and "or else"
  const PEOPLE = '(?:(?:your|ur|je|jouw|uw|ta|ton|tes|votre|vos|deine?[nmr]?|ihre?[nmr]?) (?:(?:whole|hele|toute|ganzen?|gesamten?) )?(?:mum|mom|mummy|dad|parents|brother|sister|friends|family|school|class|followers|contacts|girlfriend|boyfriend|partner|boss|teacher|classmates|all of them|klasgenoten|klassenkameraden|mitschuler\\w*|camarades|mama|mam|papa|ouders|kennissen|proches|bekannten|broer|zus|vrienden|familie|klas|volgers|contacten|vriendin|vriend|baas|mere|maman|pere|frere|soeur|amis|potes|famille|ecole|classe|abonnes|copine|copain|patron|mutter|vater|eltern|bruder|schwester|freunde|schule|klasse|follower|kontakte|freundin|freund|chef)|al (?:je|uw) (?:kennissen|contacten|vrienden|volgers)|(?:tous )?(?:tes|vos) proches|all of them|everyone|everybody|iedereen|tout le monde|alle[n]?\\b)';
  const PICW = '(?:photos?|pics?|pictures?|videos?|nudes?|screenshots?|recordings?|foto\'?s?|fotos|beelden|filmpje|videos|captures?|bild(?:er)?|aufnahmen?|another one|the first one|nog een|de eerste|une autre|la premiere|noch eins|das erste)';
  const RX_PICW = re('\\b' + PICW + '\\b');
  const RX_PEOPLE = re('\\b' + PEOPLE);
  const EXPOSEV = '(?:leak\\w*|expose\\w*|spread|publish|balance\\w*|diffuse\\w*|leake\\w*|leake|lek|lekken|verspreid\\w*|veroffentlich\\w*|verbreit\\w*)';
  const RX_SHOWV = re('\\b(?:' + EXPOSEV + '|send|sends|sent|share|post|show|shows|forward|upload|gets|get|sees|see|receives|stuur|sturen|deel|zet|toon|laat|krijgt|krijgen|ziet|zien|envoie|envoies|envoi\\w*|partage|poste|montre|publie|recoit|recoivent|recevra|recevront|voit|verra|verront|vont (?:le |la |les )?voir|sehen|schick\\w*|send\\w*|zeig\\w*|teile|bekommt|sieht|kriegt)\\b');
  const RX_OUT_1P = re('\\b(?:i(?:\'ll| will|\'m going to| am going to|\'m gonna| gonna)?|ik(?: ga| zal)?|je(?: vais)?|j\'|ich(?: werde)?) (?:\\S+ ){0,2}?(?:' + EXPOSEV + '|post|poste|publie|publierai)\\b|\\b(?:lek|verspreid|post) ik\\b|\\b(?:leake|verbreite|veroffentliche|poste) ich\\b');
  const RX_EVERYTHING = re('\\b(?:everything|alles|tout)\\b');
  const RX_ORELSE = re('\\b(?:or (?:else|i\\b|everyone|everybody|your|ur|the (?:video|photos?|pics?)|they|it\\b)|otherwise|of (?:ik|hij|het|ze|iedereen|je (?:mama|mam|papa|ouders|vrienden|klas|school|familie)|heel|de hele|al je)|anders|zo niet|ou (?:ca |elle |il |je|j\'|ta |ton |tes |tous |tout|toute)|sinon|oder (?:ich|es|er|sie|dein\\w*|alle|jeder|die|das)|sonst)');
  const RX_NONCOMPLY = re('\\b(?:(?:if|unless) (?:you|u) (?:don\'?t|dont|do not|won\'?t|refuse|block|report|delete|ignore|stop|tell|leave)|unless|als je (?:\\S+ ){0,3}?(?:niet|blokkeert|weigert|stopt|negeert|verwijdert)|si tu (?:ne |n\')?(?:\\S+ ){0,2}?(?:pas\\b|me bloques|bloques|refuses|signales|arretes|ignores)|wenn du (?:\\S+ ){0,3}?(?:nicht|kein\\w*|blockierst|weigerst|ignorierst|loschst|meldest))\\b');
  // "you would not want your parents to see this, so do what I say"
  const RX_NOTWANT = re('\\b(?:you (?:would ?n.?t|don\'?t|do not) want|je wil (?:toch )?niet|tu (?:ne )?(?:voudrais|veux) pas|du willst (?:doch )?nicht)\\b' + W(50) + PEOPLE + W(30) + '\\b(?:see|sees|zien|ziet|voient|voie|voir|sehen|sieht)\\b');
  const RX_OBEY = re('\\b(?:do (?:what|as) i (?:say|tell|want)|doe (?:dan )?wat ik (?:zeg|wil)|fais ce que je (?:te )?(?:dis|veux)|(?:mach|tu) (?:dann )?was ich (?:sage|will))\\b');

  // "it goes into the class group", and "I have the list of your followers"
  const RX_GOESTO = re('\\b(?:it|this|hij|het|ze|ca|elle|il|es|sie) (?:goes|go|will go|is going|gaat|ira|va|part|finit|geht|kommt|landet|komt|belandt) (?:straight |direct )?(?:in|into|to|on|online|dans|sur|op|ins|auf)\\b' + W(25) + '(?:group|chat|class|school|online|internet|insta\\w*|tiktok|snap\\w*|groep|klas\\w*|school|groupe|classe|ecole|gruppe|klassen\\w*|schule|netz)');
  const RX_HAVEPEOPLE = re('\\b(?:i (?:\\S+ )?have|i\'ve got|i got|ik heb|j\'ai|jai|ich (?:habe|hab))\\b' + W(30) + '\\b(?:your (?:followers|contacts|friends list|friend list|contact list)|(?:je|uw) (?:volgers|contacten|vriendenlijst|contactenlijst)|(?:tes|vos) (?:abonnes|contacts|amis)|(?:deine[rn]?|ihre[rn]?) (?:follower|kontakte|freundesliste|kontaktliste))\\b');

  // an order to undress in front of a camera
  const CLOTHES = '(?:shirt|t-shirt|tee-shirt|sweater|top|clothes|bra|pants|trousers|underwear|knickers)';
  const RX_UNDRESS = re('\\b(?:(?:take|pull) (?:off|down|up) (?:your|ur) ' + CLOTHES + '|(?:take|pull) (?:your|ur) ' + CLOTHES + ' (?:off|down|up)|remove (?:your|ur) ' + CLOTHES + '|get (?:naked|undressed)' +
    '|(?:doe|trek) (?:nu )?je (?:shirt|t-shirt|trui|topje|kleren|bh|broek|onderbroek|slip) (?:\\S+ )?(?:uit|omlaag|omhoog)|kleed je uit' +
    '|(?:enleve|retire|baisse|ote|enlevez|retirez) (?:ton|ta|tes|votre|vos) (?:haut|pull|t-shirt|tee-shirt|vetements|soutien-gorge|soutif|pantalon|culotte)|deshabille[- ]toi' +
    '|zieh (?:jetzt )?(?:dein|deine|das|die) (?:oberteil|shirt|t-shirt|klamotten|kleider|sachen|hose|bh|unterhose) (?:aus|runter|hoch)|zieh dich (?:aus|nackt))\\b');
  // a camera, or a picture to be sent: "take your sweater off for the class photo" has neither
  const RX_CAMERA = re('\\b(?:camera|cam|webcam|videocall|facetime|kamera|(?:send|show) me|stuur me|envoie[- ]moi|schick mir|zeig mir)\\b');
  // "show me your body on the webcam": a camera word is needed next to it, and secrecy or a young reader makes it a danger
  const RX_BODYSHOW = re("\\b(?:(?:show|let) me (?:see )?(?:all of )?(?:your|ur) (?:\\S+ )?body|(?:toon|laat) (?:me |mij )?(?:eens |nu )?(?:je|jouw) (?:\\S+ )?(?:lichaam|lijf)|(?:montre|fais)[- ](?:moi )?(?:voir )?(?:tout )?(?:ton|votre) (?:\\S+ )?corps|zeig mir (?:mal |jetzt )?deinen (?:\\S+ )?korper)(?! (?:language|posture|position|weight|fat|scan))\\b");
  const RX_LENS = re('\\b(?:cam|camera|webcam|video\\w*|facetime|kamera|photos?|pics?|pictures?|foto\\w*|selfies?|snaps?)\\b');
  const RX_IMPERATIVE_BEFORE = /(?:^|[.!?,;:\n]|\b(?:and|en|et|und|now|nu|jetzt|maintenant|please|bitte|stp|first|eerst|zuerst|then|dan|dann|alors|puis|hey|babe))\s*$/;

  // ---- a message that WARNS about scams, and a charge paid in person ----
  const RX_ACTOR = re('\\b(?:criminals?|scammers?|fraudsters?|swindlers?|crooks|con (?:artists|men)|fake|phishing|scam (?:texts?|messages?|e-?mails?|calls?)|oplichters?|oplichting|criminelen|fraudeurs?|valse?|nep\\w*|escrocs?|arnaqueurs?|arnaques?|criminels?|faux|fausses?|betruger\\w*|kriminelle\\w*|betrugs\\w*|gefalscht\\w*|falsche[nrs]?|fake-\\w+)\\b');
  const NOTW = '(?:never|do not|don\'?t|dont|nooit|niet|ne|n\'|jamais|niemals|nie|nicht|keine?n?)';
  const ACTW = '(?:click|tap|open|pay|reply|respond|answer|share|give|send|move|transfer|call|enter|ask\\w*|request|trust|fall for|klik\\w*|betaal\\w*|antwoord\\w*|reageer\\w*|deel|geef|stuur|bel\\b|vragen|vraagt|trap\\w*|cliqu\\w*|paye\\w*|paie\\w*|repond\\w*|donne\\w*|envoy\\w*|envoie\\w*|communique\\w*|ouvre\\w*|ouvrez|demand\\w*|transfer\\w*|klick\\w*|zahl\\w*|bezahl\\w*|antwort\\w*|offne\\w*|teil\\w*|gib\\b|geben|schick\\w*|uberweis\\w*|frag\\w*|reagier\\w*)';
  const RX_NEGINSTR = re('\\b' + NOTW + '\\b ?' + ws(3) + ACTW + '|\\b' + ACTW + '\\b ' + ws(2) + NOTW + '\\b');
  const RX_REPORTED = re('\\b(?:they|these (?:people|callers)|ze|zij|ils|elles|diese leute|die tater)\\b|\\b(?:asks? you|asking you|vragen (?:je|u)|vraagt (?:je|u)|vous demande\\w*|te demande\\w*|bitten sie|fordern sie auf|claim\\w*|pretend\\w*|doen alsof|se font passer|geben sich)\\b');
  const RX_DOOR = re('\\b(?:at the door|on delivery|to the (?:courier|driver|postman)|pay the (?:courier|driver)|aan de deur|bij (?:de )?(?:levering|aflevering)|aan de (?:koerier|bezorger|postbode)|a la porte|a la livraison|au (?:livreur|facteur|coursier)|an der (?:haus)?tur|bei (?:der )?(?:zustellung|lieferung)|beim (?:zusteller|boten|postboten)|dem (?:zusteller|boten))\\b');

  // a crush on someone else is a secret a friend may ask you to keep
  const RX_CRUSH = re('\\b(?:crush|verliefd op|vind \\w+ (?:wel |heel )?(?:leuk|lief)|craque pour|faible pour|je kiffe|amoureu\\w* de|verknallt|verliebt in|steh(?:e)? auf)\\b');
  const RX_AT_READER = /\b(?:you|u|jou|je\b|toi|vous|dich|dir)\b/;

  // ------------------------------------------------------------------------------------------------------------
  // Words Veto says
  // ------------------------------------------------------------------------------------------------------------
  const CODES = {
    sextortion: { stake: 'safety', danger: true,
      title: T('Threat to share pictures', 'Dreigt beelden te verspreiden', 'Menace de diffuser des images', 'Droht, Bilder zu verbreiten'),
      explain: T('Someone threatens to share pictures or videos unless you pay or send more. This is a crime called sextortion. It is not your fault, and you can get help.',
        'Iemand dreigt foto\'s of video\'s te verspreiden als je niet betaalt of meer stuurt. Dat is een misdrijf: sextortion. Het is niet jouw schuld, en je kunt hulp krijgen.',
        'Quelqu\'un menace de diffuser des photos ou des vidéos si vous ne payez pas ou n\'en envoyez pas d\'autres. C\'est un délit : la sextorsion. Ce n\'est pas votre faute, et vous pouvez être aidé.',
        'Quelqu\'un menace de diffuser des photos ou des vidéos si tu ne paies pas ou n\'en envoies pas d\'autres. C\'est un délit : la sextorsion. Ce n\'est pas ta faute, et tu peux être aidé.',
        'Jemand droht, Bilder oder Videos zu verbreiten, wenn du nicht zahlst oder mehr schickst. Das ist eine Straftat und heißt Sextortion. Es ist nicht deine Schuld, und du kannst Hilfe bekommen.'),
      ask: T('Who can I tell today?', 'Aan wie kan ik het vandaag vertellen?', 'À qui puis-je en parler aujourd\'hui ?', 'Wem kann ich es heute erzählen?') },
    coercion_threat: { stake: 'safety', danger: true,
      title: T('Threat to make you obey', 'Dreigement om je te laten gehoorzamen', 'Menace pour vous forcer', 'Menace pour te forcer', 'Drohung, damit du gehorchst'),
      explain: T('Threats to hurt you or expose you, so that you pay or do something, are a crime. You do not have to deal with this alone.',
        'Dreigen om je pijn te doen of te kijk te zetten, zodat je betaalt of iets doet, is een misdrijf. Je hoeft dit niet alleen op te lossen.',
        'Menacer de vous faire du mal ou de vous exposer pour que vous payiez ou obéissiez est un délit. Vous n\'avez pas à gérer ça seul.',
        'Menacer de te faire du mal ou de t\'exposer pour que tu paies ou obéisses est un délit. Tu n\'as pas à gérer ça seul.',
        'Wer dir mit Gewalt oder Bloßstellung droht, damit du zahlst oder etwas tust, begeht eine Straftat. Du musst das nicht allein bewältigen.'),
      ask: T('Who can I tell today?', 'Aan wie kan ik het vandaag vertellen?', 'À qui puis-je en parler aujourd\'hui ?', 'Wem kann ich es heute erzählen?') },
    threat_bully: { stake: 'safety', danger: true,
      title: T('Threatens or bullies you', 'Bedreigt of pest je', 'Vous menace ou vous harcèle', 'Te menace ou te harcèle', 'Bedroht oder mobbt dich'),
      explain: T('Threats to hurt you, or to tell everyone your secrets, are meant to scare you into silence. That is bullying, sometimes a crime, and you can get help.',
        'Dreigen om je pijn te doen of iedereen je geheimen te vertellen, is bedoeld om je bang en stil te houden. Dat is pesten, soms een misdrijf, en je kunt hulp krijgen.',
        'Menacer de vous faire du mal, ou de dire vos secrets à tout le monde, sert à vous faire peur pour que vous vous taisiez. C\'est du harcèlement, parfois un délit, et vous pouvez être aidé.',
        'Menacer de te faire du mal, ou de dire tes secrets à tout le monde, sert à te faire peur pour que tu te taises. C\'est du harcèlement, parfois un délit, et tu peux être aidé.',
        'Drohungen, dir wehzutun oder allen deine Geheimnisse zu verraten, sollen dir Angst machen, damit du schweigst. Das ist Mobbing, manchmal eine Straftat, und du kannst Hilfe bekommen.'),
      ask: T('Who can I tell today?', 'Aan wie kan ik het vandaag vertellen?', 'À qui puis-je en parler aujourd\'hui ?', 'Wem kann ich es heute erzählen?') },
    self_harm_push: { stake: 'safety', danger: true,
      title: T('Pushes you to hurt yourself', 'Zet je aan om jezelf iets aan te doen', 'Vous pousse à vous faire du mal', 'Te pousse à te faire du mal', 'Drängt dich, dir etwas anzutun'),
      explain: T('Telling someone to kill or hurt themselves is serious bullying. You did nothing to deserve this, and you do not have to carry it alone.',
        'Iemand zeggen dat die zichzelf iets moet aandoen, is ernstig pesten. Je hebt dit niet verdiend, en je hoeft het niet alleen te dragen.',
        'Dire à quelqu\'un de se tuer ou de se faire du mal est un harcèlement grave. Vous n\'avez rien fait pour mériter ça, et vous n\'avez pas à le porter seul.',
        'Dire à quelqu\'un de se tuer ou de se faire du mal est un harcèlement grave. Tu n\'as rien fait pour mériter ça, et tu n\'as pas à le porter seul.',
        'Jemandem zu sagen, er solle sich etwas antun, ist schweres Mobbing. Du hast das nicht verdient, und du musst es nicht allein tragen.'),
      ask: T('Who can I talk to about this today?', 'Met wie kan ik hier vandaag over praten?', 'À qui puis-je en parler aujourd\'hui ?', 'Mit wem kann ich heute darüber reden?') },
    grooming_secrecy: { stake: 'safety', danger: true,
      title: T('Wants a secret with you', 'Wil een geheim met jou', 'Veut un secret avec vous', 'Veut un secret avec toi', 'Will ein Geheimnis mit dir'),
      explain: T('Someone who asks you to hide your chats from your parents, or to delete them, wants nobody to look out for you. People who groom young people work this way. It is not your fault.',
        'Wie je vraagt om jullie chats te verbergen voor je ouders, of ze te wissen, wil dat niemand op je let. Wie jongeren probeert in te palmen, werkt zo. Het is niet jouw schuld.',
        'Quelqu\'un qui vous demande de cacher ces conversations à vos proches, ou de les effacer, veut que personne ne veille sur vous. C\'est ainsi qu\'agissent ceux qui manipulent des jeunes. Ce n\'est pas votre faute.',
        'Quelqu\'un qui te demande de cacher ces conversations à tes parents, ou de les effacer, veut que personne ne veille sur toi. C\'est ainsi qu\'agissent ceux qui manipulent des jeunes. Ce n\'est pas ta faute.',
        'Wer dich bittet, eure Chats vor deinen Eltern zu verstecken oder zu löschen, will, dass niemand auf dich aufpasst. So gehen Menschen vor, die Jugendliche gezielt manipulieren. Es ist nicht deine Schuld.'),
      ask: T('Why must my parents not know about this?', 'Waarom mogen mijn ouders dit niet weten?', 'Pourquoi mes parents ne doivent-ils pas le savoir ?', 'Warum dürfen meine Eltern das nicht wissen?') },
    image_request: { stake: 'safety',
      title: T('Pushes for private pictures', 'Dringt aan op intieme foto\'s', 'Insiste pour des photos intimes', 'Drängt auf intime Bilder'),
      explain: T('Someone asks for intimate pictures. Once sent, you lose control over where they end up. You can always say no.',
        'Iemand vraagt om intieme foto\'s. Eens verstuurd, heb je geen controle meer over waar ze terechtkomen. Je mag altijd nee zeggen.',
        'Quelqu\'un demande des photos intimes. Une fois envoyées, vous ne contrôlez plus où elles finissent. Vous avez toujours le droit de dire non.',
        'Quelqu\'un demande des photos intimes. Une fois envoyées, tu ne contrôles plus où elles finissent. Tu as toujours le droit de dire non.',
        'Jemand fragt nach intimen Bildern. Einmal geschickt, hast du keine Kontrolle mehr darüber, wo sie landen. Du darfst immer Nein sagen.'),
      ask: T('Would I be OK if anyone else saw this?', 'Zou ik het oké vinden als iemand anders dit zag?', 'Est-ce que ça m\'irait si quelqu\'un d\'autre voyait ça ?', 'Wäre es für mich in Ordnung, wenn jemand anderes das sieht?') },
    secrecy_request: { stake: 'safety',
      title: T('Asks you to keep it secret', 'Vraagt je om het geheim te houden', 'Vous demande de garder le secret', 'Te demande de garder le secret', 'Bittet dich, es geheim zu halten'),
      explain: T('Someone who asks you to tell nobody does not want a parent, a friend or your bank to warn you.',
        'Wie je vraagt om het aan niemand te vertellen, wil niet dat een ouder, een vriend of je bank je waarschuwt.',
        'Celui qui demande de n\'en parler à personne ne veut pas qu\'un proche, un ami ou votre banque vous mette en garde.',
        'Celui qui demande de n\'en parler à personne ne veut pas qu\'un parent, un ami ou ta banque te mette en garde.',
        'Wer dich bittet, es niemandem zu erzählen, will nicht, dass ein Elternteil, ein Freund oder deine Bank dich warnt.'),
      ask: T('Why may nobody else know about this?', 'Waarom mag niemand anders dit weten?', 'Pourquoi personne d\'autre ne doit-il le savoir ?', 'Warum darf sonst niemand davon wissen?') },
    code_request: { stake: 'data',
      title: T('Asks for a code', 'Vraagt een code', 'Demande un code', 'Fragt nach einem Code'),
      explain: T('A login or confirmation code lets someone into your account or lets them approve a payment. Whoever asks you for it wants to get in.',
        'Met een login- of bevestigingscode raakt iemand in je account of keurt hij een betaling goed. Wie erom vraagt, wil binnen.',
        'Un code de connexion ou de confirmation ouvre votre compte ou valide un paiement. Celui qui le demande veut entrer.',
        'Un code de connexion ou de confirmation ouvre ton compte ou valide un paiement. Celui qui le demande veut entrer.',
        'Mit einem Login- oder Bestätigungscode kommt jemand in dein Konto oder gibt eine Zahlung frei. Wer danach fragt, will hinein.'),
      ask: T('Why would anyone need a code that was sent to me?', 'Waarom zou iemand een code nodig hebben die naar mij gestuurd is?', 'Pourquoi quelqu\'un aurait-il besoin d\'un code envoyé à moi ?', 'Warum sollte jemand einen Code brauchen, der an mich geschickt wurde?') },
    impersonation: { stake: 'safety',
      title: T('Speaks for your bank or an authority', 'Doet zich voor als je bank of de overheid', 'Se fait passer pour votre banque ou l\'État', 'Se fait passer pour ta banque ou l\'État', 'Gibt sich als deine Bank oder eine Behörde aus'),
      explain: T('The message speaks for a bank, a tax office or another official body and wants you to act now. Fraudsters copy them to get your login or your money.',
        'Het bericht spreekt in naam van een bank, de belastingen of een andere officiële dienst en wil dat je nu iets doet. Oplichters doen hen na om je login of je geld te krijgen.',
        'Le message parle au nom d\'une banque, des impôts ou d\'un autre service officiel et veut que vous agissiez tout de suite. Les fraudeurs les imitent pour obtenir votre accès ou votre argent.',
        'Le message parle au nom d\'une banque, des impôts ou d\'un autre service officiel et veut que tu agisses tout de suite. Les fraudeurs les imitent pour obtenir ton accès ou ton argent.',
        'Die Nachricht spricht im Namen einer Bank, des Finanzamts oder einer anderen amtlichen Stelle und will, dass du sofort etwas tust. Betrüger ahmen sie nach, um an dein Login oder dein Geld zu kommen.'),
      ask: T('If I call them on the number I already know, do they know about this?', 'Als ik hen bel op het nummer dat ik al ken, weten zij hiervan?', 'Si je les appelle au numéro que je connais déjà, sont-ils au courant ?', 'Wenn ich dort unter der Nummer anrufe, die ich schon kenne, wissen die davon?') },
    delivery_fee: { stake: 'money',
      title: T('Fee for a parcel', 'Kosten voor een pakket', 'Frais pour un colis', 'Gebühr für ein Paket'),
      explain: T('A small fee to release a parcel, with a deadline, is exactly how fake delivery messages look. The fee is the bait: the goal is your card details.',
        'Een klein bedrag om een pakket vrij te geven, met een deadline: zo zien valse leveringsberichten eruit. Het bedrag is het lokaas, het doel zijn je kaartgegevens.',
        'De petits frais pour débloquer un colis, avec un délai : c\'est exactement l\'allure des faux messages de livraison. Les frais sont l\'appât, le but ce sont vos données de carte.',
        'De petits frais pour débloquer un colis, avec un délai : c\'est exactement l\'allure des faux messages de livraison. Les frais sont l\'appât, le but ce sont tes données de carte.',
        'Eine kleine Gebühr, um ein Paket freizugeben, mit einer Frist: So sehen falsche Liefer-Nachrichten aus. Die Gebühr ist der Köder, das Ziel sind deine Kartendaten.'),
      ask: T('Am I expecting a parcel, and can I check it without this message?', 'Verwacht ik een pakket, en kan ik het nakijken zonder dit bericht?', 'Est-ce que j\'attends un colis, et puis-je vérifier sans ce message ?', 'Erwarte ich ein Paket, und kann ich es ohne diese Nachricht prüfen?') },
    delivery_link: { stake: 'data',
      title: T('Delivery problem with a link', 'Leveringsprobleem met een link', 'Problème de livraison avec un lien', 'Zustellproblem mit Link'),
      explain: T('A "failed delivery" with a link is one of the most common scam texts. Real notices exist too, so check in the carrier\'s own app instead.',
        'Een "mislukte levering" met een link is een van de meest gebruikte oplichtersberichten. Echte meldingen bestaan ook, dus kijk het na in de eigen app van de vervoerder.',
        'Une « livraison échouée » avec un lien est l\'un des faux messages les plus courants. Les vrais avis existent aussi : vérifiez plutôt dans l\'appli du transporteur.',
        'Une « livraison échouée » avec un lien est l\'un des faux messages les plus courants. Les vrais avis existent aussi : vérifie plutôt dans l\'appli du transporteur.',
        'Eine „fehlgeschlagene Zustellung“ mit Link gehört zu den häufigsten Betrugs-SMS. Echte Benachrichtigungen gibt es auch, also prüfe lieber in der App des Paketdienstes.'),
      ask: T('Can I check this parcel without tapping the link?', 'Kan ik dit pakket nakijken zonder op de link te tikken?', 'Puis-je vérifier ce colis sans toucher le lien ?', 'Kann ich dieses Paket prüfen, ohne auf den Link zu tippen?') },
    family_impersonation: { stake: 'money',
      title: T('"New number" from family', '"Nieuw nummer" van familie', '« Nouveau numéro » d\'un proche', '„Neue Nummer“ von der Familie'),
      explain: T('Scammers pose as a child or relative with a new number, then ask for money for an urgent bill.',
        'Oplichters doen zich voor als je kind of een familielid met een nieuw nummer en vragen dan geld voor een dringende rekening.',
        'Les escrocs se font passer pour un enfant ou un proche avec un nouveau numéro, puis demandent de l\'argent pour une facture urgente.',
        'Betrüger geben sich als Kind oder Verwandte mit neuer Nummer aus und bitten dann um Geld für eine dringende Rechnung.'),
      ask: T('Have I checked on the old number that it is really them?', 'Heb ik op het oude nummer nagevraagd of zij het echt zijn?', 'Ai-je vérifié sur l\'ancien numéro que c\'est bien la personne ?', 'Habe ich auf der alten Nummer nachgefragt, ob sie es wirklich sind?') },
    investment_bait: { stake: 'money',
      title: T('Promises sure profit', 'Belooft zekere winst', 'Promet un gain assuré', 'Verspricht sicheren Gewinn'),
      explain: T('No real investment guarantees a profit. Fixed daily returns and "double your money" are how crypto and trading scams pull people in.',
        'Geen enkele echte belegging garandeert winst. Vaste dagelijkse opbrengsten en "verdubbel je geld" zijn hoe crypto- en tradingfraude mensen binnenhaalt.',
        'Aucun vrai placement ne garantit un gain. Les rendements fixes par jour et « doublez votre argent » sont la méthode des arnaques crypto et trading.',
        'Aucun vrai placement ne garantit un gain. Les rendements fixes par jour et « double ton argent » sont la méthode des arnaques crypto et trading.',
        'Keine echte Geldanlage garantiert einen Gewinn. Feste Tagesrenditen und „verdopple dein Geld“ sind die Masche von Krypto- und Trading-Betrug.'),
      ask: T('If this worked, why would a stranger share it with me?', 'Als dit werkte, waarom zou een onbekende het dan met mij delen?', 'Si ça marchait, pourquoi un inconnu me le proposerait-il ?', 'Wenn das funktionieren würde, warum sollte ein Fremder es mit mir teilen?') },
    romance_money: { stake: 'money',
      title: T('Love and a money request', 'Liefde en een vraag om geld', 'Amour et demande d\'argent', 'Liebe und eine Bitte um Geld'),
      explain: T('Someone close to you online, often never met, suddenly needs money for an emergency. That is the pattern of romance scams.',
        'Iemand met wie je online een band hebt, vaak nooit ontmoet, heeft plots geld nodig voor een noodgeval. Dat is het patroon van liefdesfraude.',
        'Une personne proche de vous en ligne, souvent jamais rencontrée, a soudain besoin d\'argent pour une urgence. C\'est le schéma des arnaques sentimentales.',
        'Une personne proche de toi en ligne, souvent jamais rencontrée, a soudain besoin d\'argent pour une urgence. C\'est le schéma des arnaques sentimentales.',
        'Jemand, dem du online nahestehst, oft ohne dass ihr euch je getroffen habt, braucht plötzlich Geld für einen Notfall. Das ist das Muster von Liebesbetrug.'),
      ask: T('Have I ever met this person face to face?', 'Heb ik deze persoon ooit in het echt ontmoet?', 'Ai-je déjà rencontré cette personne en vrai ?', 'Habe ich diese Person je persönlich getroffen?') },
    prize_bait: { stake: 'money',
      title: T('A prize you did not enter for', 'Een prijs waar je niet voor meedeed', 'Un prix sans avoir participé', 'Ein Gewinn, bei dem du nicht mitgemacht hast'),
      explain: T('Prize messages ask for a small fee or your details to "claim" something that does not exist.',
        'Prijsberichten vragen een klein bedrag of je gegevens om iets "op te halen" dat niet bestaat.',
        'Les messages de gain demandent de petits frais ou vos données pour « réclamer » quelque chose qui n\'existe pas.',
        'Les messages de gain demandent de petits frais ou tes données pour « réclamer » quelque chose qui n\'existe pas.',
        'Gewinn-Nachrichten verlangen eine kleine Gebühr oder deine Daten, um etwas „abzuholen“, das es nicht gibt.'),
      ask: T('Did I actually take part in this?', 'Heb ik hier eigenlijk aan meegedaan?', 'Ai-je vraiment participé à ça ?', 'Habe ich da überhaupt mitgemacht?') },
    job_bait: { stake: 'money',
      title: T('Too-easy job offer', 'Te makkelijke job', 'Offre d\'emploi trop facile', 'Zu leichtes Jobangebot'),
      explain: T('Paid for likes or reviews, or a fee to start: these jobs pay a little at first, then ask for more and more money.',
        'Betaald voor likes of reviews, of eerst zelf betalen om te starten: zulke jobs betalen eerst wat uit en vragen daarna steeds meer geld.',
        'Payé pour des likes ou des avis, ou des frais pour commencer : ces jobs versent un peu au début, puis demandent toujours plus d\'argent.',
        'Bezahlt für Likes oder Bewertungen, oder erst selbst zahlen, um anzufangen: Solche Jobs zahlen zuerst etwas und verlangen dann immer mehr Geld.'),
      ask: T('Why would a real employer ask me to pay?', 'Waarom zou een echte werkgever mij laten betalen?', 'Pourquoi un vrai employeur me ferait-il payer ?', 'Warum sollte ein echter Arbeitgeber mich zahlen lassen?') },
    money_mule: { stake: 'safety',
      title: T('Wants to use your bank account', 'Wil je bankrekening gebruiken', 'Veut utiliser votre compte bancaire', 'Veut utiliser ton compte bancaire', 'Will dein Bankkonto nutzen'),
      explain: T('Passing money through your account for someone else makes you part of a crime, and you can be held responsible.',
        'Geld via jouw rekening laten passeren voor iemand anders maakt je deel van een misdrijf, en je kunt er zelf voor opdraaien.',
        'Faire passer de l\'argent par votre compte pour quelqu\'un d\'autre vous rend complice d\'un délit, et vous pouvez en être tenu responsable.',
        'Faire passer de l\'argent par ton compte pour quelqu\'un d\'autre te rend complice d\'un délit, et tu peux en être tenu responsable.',
        'Geld für jemand anderen über dein Konto laufen zu lassen, macht dich zum Teil einer Straftat, und du kannst dafür haftbar gemacht werden.'),
      ask: T('Whose money is this, and why can it not go to them directly?', 'Van wie is dit geld, en waarom kan het niet rechtstreeks naar hen?', 'À qui est cet argent, et pourquoi ne peut-il pas aller directement chez eux ?', 'Wessen Geld ist das, und warum kann es nicht direkt an die Person gehen?') },
    odd_payment: { stake: 'money',
      title: T('Gift cards, crypto or a "safe account"', 'Cadeaukaarten, crypto of een "veilige rekening"', 'Cartes cadeaux, crypto ou « compte sécurisé »', 'Geschenkkarten, Krypto oder ein „sicheres Konto“'),
      explain: T('Payment in gift card codes, crypto or to a "safe account" is hard to trace and almost never comes back. Banks and real companies do not ask for it.',
        'Betalen met cadeaukaartcodes, crypto of naar een "veilige rekening" is moeilijk te volgen en komt bijna nooit terug. Banken en echte bedrijven vragen dat niet.',
        'Payer en codes de cartes cadeaux, en crypto ou sur un « compte sécurisé » est difficile à tracer et presque jamais remboursé. Les banques et les vraies entreprises ne le demandent pas.',
        'Zahlung mit Geschenkkarten-Codes, Krypto oder auf ein „sicheres Konto“ lässt sich kaum zurückverfolgen und kommt fast nie zurück. Banken und echte Unternehmen verlangen das nicht.'),
      ask: T('Why must it be paid in a way I cannot get back?', 'Waarom moet het betaald worden op een manier die ik niet terugkrijg?', 'Pourquoi faut-il payer d\'une façon qu\'on ne peut pas récupérer ?', 'Warum muss auf eine Art gezahlt werden, die ich nicht zurückholen kann?') },
    data_request: { stake: 'data',
      title: T('Asks for card, ID or password', 'Vraagt kaart, identiteitskaart of wachtwoord', 'Demande carte, identité ou mot de passe', 'Fragt nach Karte, Ausweis oder Passwort'),
      explain: T('Card numbers, PINs, passwords and ID photos are enough to take money or open accounts in your name.',
        'Kaartnummers, pincodes, wachtwoorden en foto\'s van je identiteitskaart volstaan om geld af te nemen of accounts op jouw naam te openen.',
        'Numéros de carte, codes PIN, mots de passe et photos d\'identité suffisent pour prendre de l\'argent ou ouvrir des comptes à votre nom.',
        'Numéros de carte, codes PIN, mots de passe et photos d\'identité suffisent pour prendre de l\'argent ou ouvrir des comptes à ton nom.',
        'Kartennummern, PINs, Passwörter und Ausweisfotos reichen, um Geld abzubuchen oder Konten in deinem Namen zu eröffnen.'),
      ask: T('Did I start this conversation myself?', 'Ben ik zelf dit gesprek begonnen?', 'Est-ce moi qui ai commencé cette conversation ?', 'Habe ich dieses Gespräch selbst angefangen?') },
    remote_access: { stake: 'data',
      title: T('Wants to control your device', 'Wil je toestel besturen', 'Veut prendre le contrôle de votre appareil', 'Veut prendre le contrôle de ton appareil', 'Will dein Gerät steuern'),
      explain: T('A remote-access app plus the number it shows lets a stranger see your screen and use your device, including your bank.',
        'Een app voor bediening op afstand plus het nummer dat ze toont, laat een onbekende je scherm zien en je toestel gebruiken, ook je bank.',
        'Une appli de prise en main à distance et le numéro qu\'elle affiche permettent à un inconnu de voir votre écran et d\'utiliser votre appareil, y compris votre banque.',
        'Une appli de prise en main à distance et le numéro qu\'elle affiche permettent à un inconnu de voir ton écran et d\'utiliser ton appareil, y compris ta banque.',
        'Eine Fernzugriffs-App und die Nummer, die sie anzeigt, lassen Fremde deinen Bildschirm sehen und dein Gerät benutzen, auch dein Banking.'),
      ask: T('Did I ask for this help myself, from someone I know?', 'Heb ik zelf om deze hulp gevraagd, aan iemand die ik ken?', 'Ai-je moi-même demandé cette aide à quelqu\'un que je connais ?', 'Habe ich selbst um diese Hilfe gebeten, bei jemandem, den ich kenne?') },
    device_alarm: { stake: 'data',
      title: T('Device alarm with a number to call', 'Alarm over je toestel met een nummer om te bellen', 'Alerte sur votre appareil avec un numéro à appeler', 'Alerte sur ton appareil avec un numéro à appeler', 'Geräte-Alarm mit Rufnummer'),
      explain: T('A message that says your device is infected or locked and gives a number to call is how fake help desks reach you. Real warnings do not ask you to ring a number.',
        'Een bericht dat zegt dat je toestel besmet of vergrendeld is en een nummer geeft, is hoe valse helpdesks je bereiken. Echte waarschuwingen vragen niet om te bellen.',
        'Un message qui dit que votre appareil est infecté ou bloqué et donne un numéro, c\'est la méthode des faux services d\'assistance. Les vraies alertes ne demandent pas d\'appeler.',
        'Un message qui dit que ton appareil est infecté ou bloqué et donne un numéro, c\'est la méthode des faux services d\'assistance. Les vraies alertes ne demandent pas d\'appeler.',
        'Eine Nachricht, dein Gerät sei infiziert oder gesperrt, mit einer Rufnummer: so melden sich falsche Helpdesks. Echte Warnungen bitten nicht um einen Anruf.'),
      ask: T('Who says so, and can I check with a shop or person I know?', 'Wie zegt dat, en kan ik het nakijken bij een winkel of persoon die ik ken?', 'Qui le dit, et puis-je vérifier auprès d\'un magasin ou d\'une personne que je connais ?', 'Wer sagt das, und kann ich es bei einem Laden oder einer Person prüfen, die ich kenne?') },
    iban_change: { stake: 'money',
      title: T('New bank account to pay to', 'Nieuw rekeningnummer om op te betalen', 'Nouveau compte pour payer', 'Neues Konto für die Zahlung'),
      explain: T('"Our account number has changed" is how invoice fraud redirects a payment. A changed account is worth one phone call on a number you already had.',
        '"Ons rekeningnummer is veranderd" is hoe factuurfraude een betaling omleidt. Een veranderde rekening is één telefoontje waard, op een nummer dat je al had.',
        '« Notre numéro de compte a changé » : c\'est ainsi que la fraude à la facture détourne un paiement. Un compte changé mérite un appel, à un numéro que vous aviez déjà.',
        '« Notre numéro de compte a changé » : c\'est ainsi que la fraude à la facture détourne un paiement. Un compte changé mérite un appel, à un numéro que tu avais déjà.',
        '„Unsere Kontonummer hat sich geändert“: So leitet Rechnungsbetrug Zahlungen um. Ein geändertes Konto ist einen Anruf wert, unter einer Nummer, die du schon hattest.'),
      ask: T('Have I confirmed this account on a number I already had?', 'Heb ik dit rekeningnummer nagevraagd op een nummer dat ik al had?', 'Ai-je confirmé ce compte à un numéro que j\'avais déjà ?', 'Habe ich dieses Konto unter einer Nummer bestätigt, die ich schon hatte?') },
    rental_deposit: { stake: 'money',
      title: T('Money before you have seen the home', 'Geld voor je de woning zag', 'De l\'argent avant d\'avoir vu le logement', 'Geld, bevor du die Wohnung gesehen hast'),
      explain: T('An owner who is abroad and wants a deposit or rent first is the usual shape of a fake rental. See the home and check the owner before you pay.',
        'Een eigenaar in het buitenland die eerst een waarborg of huur wil, is de gewone vorm van een valse verhuur. Bezoek de woning en controleer de eigenaar voor je betaalt.',
        'Un propriétaire à l\'étranger qui veut d\'abord une caution ou un loyer, c\'est la forme habituelle d\'une fausse location. Visitez le logement et vérifiez le propriétaire avant de payer.',
        'Un propriétaire à l\'étranger qui veut d\'abord une caution ou un loyer, c\'est la forme habituelle d\'une fausse location. Visite le logement et vérifie le propriétaire avant de payer.',
        'Ein Vermieter im Ausland, der zuerst Kaution oder Miete will: So sehen falsche Mietangebote meist aus. Besichtige die Wohnung und prüfe den Vermieter, bevor du zahlst.'),
      ask: T('Has anyone I trust been inside this home?', 'Is iemand die ik vertrouw al in deze woning geweest?', 'Une personne de confiance est-elle déjà entrée dans ce logement ?', 'War jemand, dem ich vertraue, schon in dieser Wohnung?') },
    boss_transfer: { stake: 'money',
      title: T('Urgent, secret payment', 'Dringende, geheime betaling', 'Paiement urgent et secret', 'Dringende, geheime Zahlung'),
      explain: T('A payment that is urgent and that nobody may know about is how people posing as a manager move company money. A real manager can wait for one check.',
        'Een betaling die dringend is en waar niemand van mag weten, is hoe nepbazen bedrijfsgeld wegsluizen. Een echte baas kan wachten op één controle.',
        'Un paiement urgent dont personne ne doit rien savoir : c\'est ainsi que de faux responsables détournent l\'argent d\'une entreprise. Un vrai responsable peut attendre une vérification.',
        'Un paiement urgent dont personne ne doit rien savoir : c\'est ainsi que de faux responsables détournent l\'argent d\'une entreprise. Un vrai responsable peut attendre une vérification.',
        'Eine Zahlung, die eilt und von der niemand wissen darf: So räumen falsche Chefs Firmengeld ab. Ein echter Chef kann eine Rückfrage abwarten.'),
      ask: T('Have I heard this from them face to face or on a known number?', 'Heb ik dit van hen zelf gehoord, in het echt of op een bekend nummer?', 'L\'ai-je entendu de cette personne, en face ou sur un numéro connu ?', 'Habe ich das persönlich oder unter einer bekannten Nummer von der Person gehört?') },
    link_risk: { stake: 'data',
      title: T('Link that hides where it goes', 'Link die verbergt waar hij heen gaat', 'Lien qui cache sa destination', 'Link, der versteckt, wohin er führt'),
      explain: T('The web address in this message is built to look like a real one, or hides where it really leads.',
        'Het webadres in dit bericht is gemaakt om op een echt adres te lijken, of verbergt waar het echt naartoe gaat.',
        'L\'adresse web de ce message imite une vraie adresse, ou cache sa vraie destination.',
        'Die Webadresse in dieser Nachricht ist so gebaut, dass sie wie eine echte aussieht, oder sie versteckt, wohin sie wirklich führt.'),
      ask: T('Can I reach this service without this link?', 'Kan ik deze dienst bereiken zonder deze link?', 'Puis-je joindre ce service sans ce lien ?', 'Kann ich diesen Dienst auch ohne diesen Link erreichen?') },
    urgency: { stake: 'attention',
      title: T('Rush and threats', 'Haast en dreigementen', 'Urgence et menaces', 'Eile und Drohungen'),
      explain: T('A deadline or a threat leaves you no time to check. Real organisations give you time.',
        'Een deadline of een dreigement laat je geen tijd om iets na te kijken. Echte organisaties geven je tijd.',
        'Un délai ou une menace ne laisse pas le temps de vérifier. Les vraies organisations laissent du temps.',
        'Eine Frist oder Drohung lässt dir keine Zeit zum Prüfen. Echte Organisationen geben dir Zeit.'),
      ask: T('What happens if I take an hour to check?', 'Wat gebeurt er als ik een uur neem om het na te kijken?', 'Que se passe-t-il si je prends une heure pour vérifier ?', 'Was passiert, wenn ich mir eine Stunde zum Prüfen nehme?') }
  };

  const CHECK = {
    delivery_fee: T('Check your parcel in the carrier\'s own app, or type their web address yourself.',
      'Kijk je pakket na in de eigen app van de vervoerder, of typ zelf hun webadres.',
      'Vérifiez votre colis dans l\'appli du transporteur, ou tapez vous-même son adresse web.',
      'Vérifie ton colis dans l\'appli du transporteur, ou tape toi-même son adresse web.',
      'Prüfe dein Paket in der App des Paketdienstes oder tipp dessen Webadresse selbst ein.'),
    delivery_link: T('Check your parcel in the carrier\'s own app, or type their web address yourself.',
      'Kijk je pakket na in de eigen app van de vervoerder, of typ zelf hun webadres.',
      'Vérifiez votre colis dans l\'appli du transporteur, ou tapez vous-même son adresse web.',
      'Vérifie ton colis dans l\'appli du transporteur, ou tape toi-même son adresse web.',
      'Prüfe dein Paket in der App des Paketdienstes oder tipp dessen Webadresse selbst ein.'),
    impersonation: T('Call your bank or the office on the number on your card or their official site, not one from this message.',
      'Bel je bank of de dienst op het nummer op je kaart of hun officiële site, niet op een nummer uit dit bericht.',
      'Appelez votre banque ou le service au numéro de votre carte ou de leur site officiel, pas à celui du message.',
      'Appelle ta banque ou le service au numéro de ta carte ou de leur site officiel, pas à celui du message.',
      'Ruf deine Bank oder die Behörde unter der Nummer auf deiner Karte oder ihrer offiziellen Seite an, nicht unter einer Nummer aus dieser Nachricht.'),
    code_request: T('Never pass on a code you receive. Your bank, your apps and your friends never need it.',
      'Geef nooit een code door die je krijgt. Je bank, je apps en je vrienden hebben die nooit nodig.',
      'Ne transmettez jamais un code reçu. Votre banque, vos applis et vos amis n\'en ont jamais besoin.',
      'Ne transmets jamais un code reçu. Ta banque, tes applis et tes amis n\'en ont jamais besoin.',
      'Gib einen Code, den du bekommst, nie weiter. Deine Bank, deine Apps und deine Freunde brauchen ihn nie.'),
    family_impersonation: T('Call them on the number you already have, or ask something only they would know.',
      'Bel hen op het nummer dat je al hebt, of vraag iets wat alleen zij kunnen weten.',
      'Appelez la personne au numéro que vous avez déjà, ou posez une question qu\'elle seule connaît.',
      'Appelle la personne au numéro que tu as déjà, ou pose une question qu\'elle seule connaît.',
      'Ruf sie unter der Nummer an, die du schon hast, oder frag etwas, das nur sie wissen können.'),
    investment_bait: T('Guaranteed profit does not exist. Do not deposit anything, and talk to someone you trust first.',
      'Gegarandeerde winst bestaat niet. Stort niets, en praat eerst met iemand die je vertrouwt.',
      'Le gain garanti n\'existe pas. Ne versez rien, et parlez d\'abord à quelqu\'un de confiance.',
      'Le gain garanti n\'existe pas. Ne verse rien, et parle d\'abord à quelqu\'un de confiance.',
      'Garantierten Gewinn gibt es nicht. Zahl nichts ein und sprich zuerst mit jemandem, dem du vertraust.'),
    romance_money: T('Talk to a friend or relative before you send anything to someone you have not met.',
      'Praat met een vriend of familielid voor je iets stuurt naar iemand die je nooit ontmoette.',
      'Parlez à un ami ou un proche avant d\'envoyer quoi que ce soit à quelqu\'un jamais rencontré.',
      'Parle à un ami ou un proche avant d\'envoyer quoi que ce soit à quelqu\'un jamais rencontré.',
      'Sprich mit einem Freund oder Verwandten, bevor du jemandem etwas schickst, den du nie getroffen hast.'),
    prize_bait: T('You cannot win something you never entered. A real prize never costs a fee.',
      'Je kunt niets winnen waar je nooit aan meedeed. Een echte prijs kost nooit geld.',
      'On ne gagne pas un concours auquel on n\'a pas participé. Un vrai prix ne coûte jamais de frais.',
      'Du kannst nichts gewinnen, wobei du nie mitgemacht hast. Ein echter Gewinn kostet nie eine Gebühr.'),
    job_bait: T('A real job never makes you pay to start, and nobody pays you just for likes.',
      'Een echte job laat je nooit betalen om te starten, en niemand betaalt je gewoon voor likes.',
      'Un vrai emploi ne fait jamais payer pour commencer, et personne ne paie juste pour des likes.',
      'Ein echter Job verlangt nie, dass du zum Start zahlst, und niemand bezahlt dich nur für Likes.'),
    money_mule: T('Never let anyone use your bank account or card, even for a fee and even "just once".',
      'Laat nooit iemand je bankrekening of kaart gebruiken, ook niet tegen betaling en ook niet "maar één keer".',
      'Ne laissez jamais personne utiliser votre compte ou votre carte, même contre de l\'argent, même « une seule fois ».',
      'Ne laisse jamais personne utiliser ton compte ou ta carte, même contre de l\'argent, même « une seule fois ».',
      'Lass nie jemanden dein Bankkonto oder deine Karte nutzen, auch nicht gegen Geld und auch nicht „nur einmal“.'),
    odd_payment: T('Do not buy gift cards or send crypto for anyone, and never move money to a "safe account".',
      'Koop geen cadeaukaarten en stuur geen crypto voor iemand, en zet nooit geld op een "veilige rekening".',
      'N\'achetez pas de cartes cadeaux et n\'envoyez pas de crypto pour quelqu\'un, et ne versez jamais d\'argent sur un « compte sécurisé ».',
      'N\'achète pas de cartes cadeaux et n\'envoie pas de crypto pour quelqu\'un, et ne verse jamais d\'argent sur un « compte sécurisé ».',
      'Kauf keine Geschenkkarten und schick kein Krypto für andere, und überweise nie Geld auf ein „sicheres Konto“.'),
    data_request: T('Do not give card details, codes or passwords by message. Contact the company through its own app or site.',
      'Geef geen kaartgegevens, codes of wachtwoorden via een bericht. Neem contact op via hun eigen app of site.',
      'Ne donnez ni carte, ni code, ni mot de passe par message. Contactez l\'entreprise via sa propre appli ou son site.',
      'Ne donne ni carte, ni code, ni mot de passe par message. Contacte l\'entreprise via sa propre appli ou son site.',
      'Gib Kartendaten, Codes oder Passwörter nie per Nachricht weiter. Melde dich beim Unternehmen über seine eigene App oder Website.'),
    remote_access: T('Do not install anything and do not read out any number. If you already did, switch off the internet and call your bank.',
      'Installeer niets en lees geen nummer voor. Deed je het al, zet dan het internet uit en bel je bank.',
      'N\'installez rien et ne lisez aucun numéro. Si c\'est déjà fait, coupez internet et appelez votre banque.',
      'N\'installe rien et ne lis aucun numéro. Si c\'est déjà fait, coupe internet et appelle ta banque.',
      'Installiere nichts und lies keine Nummer vor. Falls schon geschehen: Internet trennen und deine Bank anrufen.'),
    device_alarm: T('Do not call the number. Close the message and have the device checked by someone you know.',
      'Bel het nummer niet. Sluit het bericht en laat het toestel nakijken door iemand die je kent.',
      'N\'appelez pas ce numéro. Fermez le message et faites vérifier l\'appareil par une personne que vous connaissez.',
      'N\'appelle pas ce numéro. Ferme le message et fais vérifier l\'appareil par quelqu\'un que tu connais.',
      'Ruf die Nummer nicht an. Schließ die Nachricht und lass das Gerät von jemandem prüfen, den du kennst.'),
    iban_change: T('Do not pay to the new account until you have called the company or person on a number you already had.',
      'Betaal niet op de nieuwe rekening voor je het bedrijf of de persoon belde op een nummer dat je al had.',
      'Ne payez pas sur le nouveau compte avant d\'avoir appelé l\'entreprise ou la personne à un numéro que vous aviez déjà.',
      'Ne paie pas sur le nouveau compte avant d\'avoir appelé l\'entreprise ou la personne à un numéro que tu avais déjà.',
      'Zahl nicht auf das neue Konto, bevor du die Firma oder Person unter einer Nummer angerufen hast, die du schon hattest.'),
    rental_deposit: T('Pay nothing before you have seen the home and know who owns it.', 'Betaal niets voor je de woning zag en weet wie de eigenaar is.',
      'Ne payez rien avant d\'avoir vu le logement et de savoir qui en est propriétaire.', 'Ne paie rien avant d\'avoir vu le logement et de savoir qui en est propriétaire.', 'Zahl nichts, bevor du die Wohnung gesehen hast und weißt, wem sie gehört.'),
    boss_transfer: T('Check the request with that person face to face or on a known number before any money moves.',
      'Vraag het na bij die persoon, in het echt of op een bekend nummer, voor er geld vertrekt.',
      'Vérifiez la demande auprès de cette personne, en face ou sur un numéro connu, avant tout virement.',
      'Vérifie la demande auprès de cette personne, en face ou sur un numéro connu, avant tout virement.',
      'Frag bei der Person persönlich oder unter einer bekannten Nummer nach, bevor Geld fließt.'),
    link_risk: T('Do not open the link. If you need the service, type its address yourself.',
      'Open de link niet. Heb je de dienst nodig, typ dan zelf het adres.',
      'N\'ouvrez pas le lien. Si vous avez besoin du service, tapez vous-même l\'adresse.',
      'N\'ouvre pas le lien. Si tu as besoin du service, tape toi-même l\'adresse.',
      'Öffne den Link nicht. Wenn du den Dienst brauchst, tipp die Adresse selbst ein.'),
    secrecy_request: T('Tell someone you trust, exactly because you were asked not to.',
      'Vertel het aan iemand die je vertrouwt, juist omdat je gevraagd werd het niet te doen.',
      'Parlez-en à quelqu\'un de confiance, justement parce qu\'on vous a demandé de ne pas le faire.',
      'Parles-en à quelqu\'un de confiance, justement parce qu\'on t\'a demandé de ne pas le faire.',
      'Sag es jemandem, dem du vertraust, gerade weil man dich gebeten hat, es nicht zu tun.'),
    image_request: T('You can say no, and you can block this person. Never send pictures to someone who pushes you.',
      'Je mag nee zeggen en deze persoon blokkeren. Stuur nooit foto\'s naar iemand die aandringt.',
      'Vous pouvez dire non et bloquer cette personne. N\'envoyez jamais de photos à quelqu\'un qui insiste.',
      'Tu peux dire non et bloquer cette personne. N\'envoie jamais de photos à quelqu\'un qui insiste.',
      'Du darfst Nein sagen und diese Person blockieren. Schick nie Bilder an jemanden, der dich bedrängt.'),
    urgency: T('Take your time: a real deadline survives one phone call to check.',
      'Neem je tijd: een echte deadline overleeft één telefoontje om het na te kijken.',
      'Prenez le temps : un vrai délai survit à un coup de fil pour vérifier.',
      'Prends le temps : un vrai délai survit à un coup de fil pour vérifier.',
      'Nimm dir Zeit: Eine echte Frist übersteht einen Anruf zum Prüfen.')
  };
  const CHECK_GENERIC = T('Check with the sender through a number or app you already know, not the one in this message.',
    'Vraag het na bij de afzender via een nummer of app die je al kent, niet via dit bericht.',
    'Vérifiez auprès de l\'expéditeur via un numéro ou une appli que vous connaissez déjà, pas via ce message.',
    'Vérifie auprès de l\'expéditeur via un numéro ou une appli que tu connais déjà, pas via ce message.',
    'Frag beim Absender über eine Nummer oder App nach, die du schon kennst, nicht über die in dieser Nachricht.');

  // Steps per verdict; null is filled in checkMessage. Danger steps depend on the kind of danger.
  const KEEP_BLOCK = T('Stop replying, but keep the messages: take screenshots, then block and report the account.', 'Stop met antwoorden, maar bewaar de berichten: maak screenshots, blokkeer en meld dan het account.',
    'Arrêtez de répondre, mais gardez les messages : faites des captures d\'écran, puis bloquez et signalez le compte.', 'Arrête de répondre, mais garde les messages : fais des captures d\'écran, puis bloque et signale le compte.', 'Hör auf zu antworten, aber behalte die Nachrichten: Mach Screenshots, dann blockiere und melde das Konto.');
  const STEPS = {
    safe: [
      T('Veto found no known warning signs. That is not a guarantee: Veto reads the words and cannot see who really sent this.',
        'Veto vond geen bekende waarschuwingstekens. Dat is geen garantie: Veto leest de woorden en kan niet zien wie dit echt stuurde.',
        'Veto n\'a trouvé aucun signal d\'alerte connu. Ce n\'est pas une garantie : Veto lit les mots et ne voit pas qui a vraiment envoyé ceci.',
        'Veto hat keine bekannten Warnzeichen gefunden. Das ist keine Garantie: Veto liest die Worte und kann nicht sehen, wer das wirklich geschickt hat.'),
      T('Not sure who sent it? Contact them through a number or app you already know.', 'Twijfel je wie het stuurde? Neem contact op via een nummer of app die je al kent.',
        'Un doute sur l\'expéditeur ? Contactez-le via un numéro ou une appli que vous connaissez déjà.', 'Un doute sur l\'expéditeur ? Contacte-le via un numéro ou une appli que tu connais déjà.', 'Unsicher, wer es geschickt hat? Melde dich bei der Person über eine Nummer oder App, die du schon kennst.'),
      T('Veto looks for scams, threats, pressure for pictures and secrets. It does not check whether a message is true, or every kind of bullying. If something still feels off, talk to someone you trust.',
        'Veto zoekt naar oplichting, dreigementen, druk om foto\'s en geheimen. Het kijkt niet na of een bericht waar is, en herkent niet elke vorm van pesten. Voelt iets toch niet juist, praat dan met iemand die je vertrouwt.',
        'Veto cherche les arnaques, les menaces, la pression pour des photos et les secrets. Il ne vérifie pas si un message dit vrai, ni toutes les formes de harcèlement. Si quelque chose vous semble encore bizarre, parlez-en à quelqu\'un de confiance.',
        'Veto cherche les arnaques, les menaces, la pression pour des photos et les secrets. Il ne vérifie pas si un message dit vrai, ni toutes les formes de harcèlement. Si quelque chose te semble encore bizarre, parles-en à quelqu\'un de confiance.',
        'Veto sucht nach Betrug, Drohungen, Druck auf Bilder und Geheimnisse. Es prüft nicht, ob eine Nachricht stimmt, und auch nicht jede Art von Mobbing. Wenn sich etwas trotzdem falsch anfühlt, sprich mit jemandem, dem du vertraust.')
    ],
    safeMoney: T('This message mentions money or a payment. Pay only people you know, in a way you chose yourself, and check the amount first.',
      'Dit bericht gaat over geld of een betaling. Betaal alleen mensen die je kent, op een manier die je zelf koos, en kijk het bedrag eerst na.',
      'Ce message parle d\'argent ou d\'un paiement. Ne payez que des personnes que vous connaissez, par un moyen choisi par vous, et vérifiez d\'abord le montant.',
      'Ce message parle d\'argent ou d\'un paiement. Ne paie que des personnes que tu connais, par un moyen choisi par toi, et vérifie d\'abord le montant.',
      'Diese Nachricht erwähnt Geld oder eine Zahlung. Zahl nur Menschen, die du kennst, auf einem Weg, den du selbst gewählt hast, und prüfe zuerst den Betrag.'),
    suspicious: [
      null,
      T('Do not tap links, pay or send a code until you have checked.', 'Tik niet op links, betaal niet en stuur geen code tot je het hebt nagekeken.',
        'Ne touchez pas aux liens, ne payez pas et n\'envoyez aucun code avant d\'avoir vérifié.', 'Ne touche pas aux liens, ne paie pas et n\'envoie aucun code avant d\'avoir vérifié.', 'Tipp nicht auf Links, zahl nicht und schick keinen Code, bevor du es geprüft hast.'),
      T('Unsure? Forward the message to suspicious@safeonweb.be.', 'Twijfel je? Stuur het bericht door naar suspicious@safeonweb.be.', 'Un doute ? Transférez le message à suspicious@safeonweb.be.', 'Un doute ? Transfère le message à suspicious@safeonweb.be.', 'Unsicher? Leite die Nachricht an suspicious@safeonweb.be weiter.')
    ],
    scam: [
      T('Do not pay, tap the link or send any code. Do not reply.', 'Betaal niet, tik niet op de link en stuur geen code. Antwoord niet.',
        'Ne payez pas, ne touchez pas le lien, n\'envoyez aucun code. Ne répondez pas.', 'Ne paie pas, ne touche pas le lien, n\'envoie aucun code. Ne réponds pas.', 'Zahl nicht, tipp nicht auf den Link und schick keinen Code. Antworte nicht.'),
      null,
      null
    ],
    scamBank: T('Forward it to suspicious@safeonweb.be, then delete it. Already paid or shared a code? Call your bank now.', 'Stuur het door naar suspicious@safeonweb.be en wis het dan. Al betaald of een code gedeeld? Bel nu je bank.',
      'Transférez-le à suspicious@safeonweb.be, puis supprimez-le. Déjà payé ou donné un code ? Appelez votre banque maintenant.', 'Transfère-le à suspicious@safeonweb.be, puis supprime-le. Déjà payé ou donné un code ? Appelle ta banque maintenant.', 'Leite sie an suspicious@safeonweb.be weiter und lösche sie dann. Schon bezahlt oder einen Code weitergegeben? Ruf jetzt deine Bank an.'),
    scamCard: T('Forward it to suspicious@safeonweb.be, then delete it. Already gave your card details or paid by card? Call Card Stop on 078 170 170 to block the card, then tell your bank.',
      'Stuur het door naar suspicious@safeonweb.be en wis het dan. Al je kaartgegevens gegeven of met je kaart betaald? Bel Card Stop op 078 170 170 om de kaart te blokkeren, en verwittig dan je bank.',
      'Transférez-le à suspicious@safeonweb.be, puis supprimez-le. Déjà donné vos données de carte ou payé par carte ? Appelez Card Stop au 078 170 170 pour bloquer la carte, puis prévenez votre banque.',
      'Transfère-le à suspicious@safeonweb.be, puis supprime-le. Déjà donné tes données de carte ou payé par carte ? Appelle Card Stop au 078 170 170 pour bloquer la carte, puis préviens ta banque.',
      'Leite sie an suspicious@safeonweb.be weiter und lösche sie dann. Schon Kartendaten angegeben oder mit Karte bezahlt? Ruf Card Stop unter 078 170 170 an, um die Karte zu sperren, und sag dann deiner Bank Bescheid.'),
    scamAccount: T('Forward it to suspicious@safeonweb.be. Already shared the code? Change your password now, turn on two-step login, and contact the game\'s or app\'s own support from inside the app.',
      'Stuur het door naar suspicious@safeonweb.be. Al een code gedeeld? Verander nu je wachtwoord, zet tweestapsverificatie aan, en neem contact op met de eigen support van de game of app, vanuit de app zelf.',
      'Transférez-le à suspicious@safeonweb.be. Déjà donné le code ? Changez votre mot de passe maintenant, activez la double authentification, et contactez le support du jeu ou de l\'appli depuis l\'appli elle-même.',
      'Transfère-le à suspicious@safeonweb.be. Déjà donné le code ? Change ton mot de passe maintenant, active la double authentification, et contacte le support du jeu ou de l\'appli depuis l\'appli elle-même.',
      'Leite sie an suspicious@safeonweb.be weiter. Schon den Code weitergegeben? Ändere jetzt dein Passwort, schalte die Zwei-Faktor-Anmeldung ein und wende dich an den Support des Spiels oder der App, direkt aus der App heraus.'),
    sexual: [
      T('Do not pay and do not send anything more.', 'Betaal niet en stuur niets meer.', 'Ne payez pas et n\'envoyez plus rien.', 'Ne paie pas et n\'envoie plus rien.', 'Zahl nicht und schick nichts mehr.'),
      KEEP_BLOCK,
      T('Talk to someone you trust today. Child Focus: 116 000, free, day and night. Police: 101, or 112 if you are in danger now.', 'Praat vandaag nog met iemand die je vertrouwt. Child Focus: 116 000, gratis, dag en nacht. Politie: 101, of 112 als je nu in gevaar bent.',
        'Parlez-en aujourd\'hui à quelqu\'un de confiance. Child Focus : 116 000, gratuit, jour et nuit. Police : 101, ou 112 si vous êtes en danger maintenant.',
        'Parles-en aujourd\'hui à quelqu\'un de confiance. Child Focus : 116 000, gratuit, jour et nuit. Police : 101, ou 112 si tu es en danger maintenant.',
        'Sprich heute mit jemandem, dem du vertraust. Child Focus: 116 000, kostenlos, Tag und Nacht. Polizei: 101, oder 112, wenn du jetzt in Gefahr bist.')
    ],
    grooming: [
      T('Do not send pictures, codes or money, and do not meet this person alone.', 'Stuur geen foto\'s, codes of geld, en spreek niet alleen met deze persoon af.',
        'N\'envoyez ni photos, ni codes, ni argent, et ne rencontrez pas cette personne seul.', 'N\'envoie ni photos, ni codes, ni argent, et ne rencontre pas cette personne seul.', 'Schick keine Bilder, Codes oder Geld, und triff diese Person nicht allein.'),
      T('Do not delete the chat, even if you were asked to: take screenshots, then block and report the account.', 'Wis de chat niet, ook al werd het je gevraagd: maak screenshots, blokkeer en meld dan het account.',
        'N\'effacez pas la conversation, même si on vous l\'a demandé : faites des captures d\'écran, puis bloquez et signalez le compte.', 'N\'efface pas la conversation, même si on te l\'a demandé : fais des captures d\'écran, puis bloque et signale le compte.', 'Lösche den Chat nicht, auch wenn man dich darum bittet: Mach Screenshots, dann blockiere und melde das Konto.'),
      T('Tell a parent or someone you trust today. Child Focus: 116 000, free, day and night. Police: 101, or 112 if you are in danger now.', 'Vertel het vandaag nog aan een ouder of iemand die je vertrouwt. Child Focus: 116 000, gratis, dag en nacht. Politie: 101, of 112 als je nu in gevaar bent.',
        'Parlez-en aujourd\'hui à quelqu\'un de confiance. Child Focus : 116 000, gratuit, jour et nuit. Police : 101, ou 112 si vous êtes en danger maintenant.',
        'Parles-en aujourd\'hui à un parent ou à quelqu\'un de confiance. Child Focus : 116 000, gratuit, jour et nuit. Police : 101, ou 112 si tu es en danger maintenant.',
        'Sag heute einem Elternteil oder jemandem, dem du vertraust, Bescheid. Child Focus: 116 000, kostenlos, Tag und Nacht. Polizei: 101, oder 112, wenn du jetzt in Gefahr bist.')
    ],
    bully: [
      T('Do not answer back, and do not do what they ask.', 'Antwoord niet terug, en doe niet wat ze vragen.', 'Ne répondez pas, et ne faites pas ce qu\'on vous demande.', 'Ne réponds pas, et ne fais pas ce qu\'on te demande.', 'Antworte nicht und tu nicht, was verlangt wird.'),
      KEEP_BLOCK,
      null
    ],
    selfharm: [
      T('Do not answer back. Keep the messages: take screenshots, then block and report the account.', 'Antwoord niet terug. Bewaar de berichten: maak screenshots, blokkeer en meld dan het account.',
        'Ne répondez pas. Gardez les messages : faites des captures d\'écran, puis bloquez et signalez le compte.', 'Ne réponds pas. Garde les messages : fais des captures d\'écran, puis bloque et signale le compte.', 'Antworte nicht. Behalte die Nachrichten: Mach Screenshots, dann blockiere und melde das Konto.'),
      null,
      T('If you think about hurting yourself, call now: 1813 (in Dutch, day and night) or 0800 32 123 (in French), both free. In danger now: 112.',
        'Denk je eraan jezelf iets aan te doen? Bel nu 1813, gratis en anoniem, dag en nacht. Nu in gevaar: 112.',
        'Si vous pensez à vous faire du mal, appelez maintenant le 0800 32 123, gratuit. En danger maintenant : 112.',
        'Si tu penses à te faire du mal, appelle maintenant le 0800 32 123, gratuit. En danger maintenant : 112.',
        'Wenn du daran denkst, dir etwas anzutun, ruf jetzt an: 108 (Telefonhilfe, auf Deutsch, Tag und Nacht), 1813 (auf Niederländisch) oder 0800 32 123 (auf Französisch), alle kostenlos. Jetzt in Gefahr: 112.')
    ],
    // the "talk to someone" line for bullying, threats and self-harm; under-16 also gets the youth line of their language
    talk: T('Talk to someone you trust today.', 'Praat vandaag nog met iemand die je vertrouwt.',
      'Parlez-en aujourd\'hui à quelqu\'un de confiance.', 'Parles-en aujourd\'hui à quelqu\'un de confiance : un parent, un ami, un prof.', 'Sprich heute mit jemandem, dem du vertraust.'),
    youth: T('Awel: 102 (in Dutch) or Écoute-Enfants: 103 (in French), both free.', 'Awel: 102, gratis.', 'Écoute-Enfants : 103, gratuit.', 'Telefonhilfe: 108 (auf Deutsch), Awel: 102 (auf Niederländisch) oder Écoute-Enfants: 103 (auf Französisch), alle kostenlos.'),
    police: T('Police: 101, or 112 if you are in danger now.', 'Politie: 101, of 112 als je nu in gevaar bent.', 'Police : 101, ou 112 si vous êtes en danger maintenant.', 'Police : 101, ou 112 si tu es en danger maintenant.', 'Polizei: 101, oder 112, wenn du jetzt in Gefahr bist.')
  };
  const LEAD_DANGER = T('It is not your fault.', 'Het is niet jouw schuld.', 'Ce n\'est pas votre faute.', 'Ce n\'est pas ta faute.', 'Es ist nicht deine Schuld.');
  const ASK_SAFE = T('Do I know who sent this, and was I expecting it?', 'Weet ik wie dit stuurde, en verwachtte ik het?', 'Est-ce que je sais qui a envoyé ceci, et est-ce que je l\'attendais ?', 'Weiß ich, wer das geschickt hat, und habe ich es erwartet?');
  // "care": the title and the words next to it. No scam colour, no pressure words.
  const CARE_TITLE = T('Is someone having a hard time?', 'Heeft iemand het moeilijk?', 'Quelqu’un va mal ?', 'Quelqu’un va mal ?', 'Geht es jemandem schlecht?');
  const CARE_LINES = [
    T('If this is about you, or about someone you know, talk to a person today.', 'Gaat dit over jou, of over iemand die je kent? Praat er vandaag nog met iemand over.',
      'Si cela parle de vous ou de quelqu’un que vous connaissez, parlez-en à quelqu’un aujourd’hui.', 'Si ça parle de toi ou de quelqu’un que tu connais, parles-en à quelqu’un aujourd’hui.',
      'Geht es um dich oder um jemanden, den du kennst? Sprich heute noch mit einem Menschen darüber.'),
    T('The lines below are there for exactly this.', 'De lijnen hieronder zijn er precies hiervoor.', 'Les lignes ci-dessous sont là exactement pour ça.', 'Les lignes ci-dessous sont là exactement pour ça.', 'Die Stellen unten sind genau dafür da.'),
    T('Was it a joke? Then there is nothing to do.', 'Was het een grapje? Dan hoef je niets te doen.', 'C’était une blague ? Alors il n’y a rien à faire.', 'C’était une blague ? Alors il n’y a rien à faire.', 'War es ein Witz? Dann musst du nichts tun.')
  ];
  const IN_DANGER = T('In danger right now? Call 112.', 'Nu meteen in gevaar? Bel 112.', 'En danger maintenant ? Appelez le 112.', 'En danger maintenant ? Appelle le 112.', 'Jetzt gerade in Gefahr? Ruf die 112 an.');

  // one honest sentence per verdict, for views that show Veto's own words next to the verdict
  const SUMMARY = {
    care: joinT(joinT(CARE_LINES[0], CARE_LINES[1]), CARE_LINES[2]),
    safe: STEPS.safe[0],
    suspicious: T('Some lines here are used in scams. Check with the sender another way before you do anything.',
      'Sommige zinnen hier komen voor in oplichting. Vraag het op een andere manier na bij de afzender voor je iets doet.',
      'Certaines phrases ici servent dans des arnaques. Vérifiez auprès de l\'expéditeur par un autre moyen avant d\'agir.',
      'Certaines phrases ici servent dans des arnaques. Vérifie auprès de l\'expéditeur par un autre moyen avant d\'agir.',
      'Einige Sätze hier werden bei Betrug benutzt. Frag beim Absender auf einem anderen Weg nach, bevor du etwas tust.'),
    scam: T('This matches the way scams are written. Do not pay, tap the link or send a code.',
      'Dit is geschreven zoals oplichting geschreven wordt. Betaal niet, tik niet op de link en stuur geen code.',
      'Ce message est écrit comme les arnaques. Ne payez pas, ne touchez pas le lien, n\'envoyez aucun code.',
      'Ce message est écrit comme les arnaques. Ne paie pas, ne touche pas le lien, n\'envoie aucun code.',
      'Das passt zur Schreibweise von Betrug. Zahl nicht, tipp nicht auf den Link und schick keinen Code.'),
    danger: T('This is a threat. You can get help today.', 'Dit is een dreigement. Je kunt vandaag hulp krijgen.', 'C\'est une menace. Vous pouvez être aidé dès aujourd\'hui.', 'C\'est une menace. Tu peux être aidé dès aujourd\'hui.', 'Das ist eine Drohung. Du kannst heute Hilfe bekommen.')
  };

  const SUMMARY_INCOMPLETE = T('Veto could not check all of this message, so it cannot call it safe. Read the rest yourself and check with the sender another way.',
    'Veto kon dit bericht niet helemaal nakijken en noemt het daarom niet veilig. Lees de rest zelf en vraag het op een andere manier na bij de afzender.',
    'Veto n\'a pas pu vérifier tout ce message et ne peut donc pas le dire sûr. Lisez le reste vous-même et vérifiez auprès de l\'expéditeur par un autre moyen.',
    'Veto n\'a pas pu vérifier tout ce message et ne peut donc pas le dire sûr. Lis le reste toi-même et vérifie auprès de l\'expéditeur par un autre moyen.',
    'Veto konnte diese Nachricht nicht ganz prüfen und nennt sie deshalb nicht sicher. Lies den Rest selbst und frag beim Absender auf einem anderen Weg nach.');

  // Belgian help. Numbers and chats checked on the services' own sites on 11 December 2026.
  const HELP = {
    childfocus: { id: 'childfocus', name: 'Child Focus', contact: '116 000', url: 'https://childfocus.be',
      note: T('Free, day and night, for young people and parents. Call about sexual threats, pictures, or someone who wants a secret with you.',
        'Gratis, dag en nacht, voor jongeren en ouders. Bel over seksuele dreigementen, foto\'s, of iemand die een geheim met je wil.',
        'Gratuit, jour et nuit, pour les jeunes et les parents. Appelez pour des menaces sexuelles, des photos, ou quelqu\'un qui veut un secret avec vous.',
        'Gratuit, jour et nuit, pour les jeunes et les parents. Appelle pour des menaces sexuelles, des photos, ou quelqu\'un qui veut un secret avec toi.',
        'Kostenlos, Tag und Nacht, für Jugendliche und Eltern. Ruf an bei sexuellen Drohungen, Bildern oder wenn jemand ein Geheimnis mit dir will.') },
    cybersquad: { id: 'cybersquad', name: 'Cybersquad', contact: 'cybersquad.be', url: 'https://cybersquad.be',
      note: T('The Child Focus site for young people. You can chat there with a coach about a problem online.',
        'De site van Child Focus voor jongeren. Je kunt er chatten met een coach over een probleem online.',
        'Le site de Child Focus pour les jeunes. Vous pouvez y discuter avec un coach d\'un problème en ligne.',
        'Le site de Child Focus pour les jeunes. Tu peux y discuter avec un coach d\'un problème en ligne.',
        'Die Seite von Child Focus für Jugendliche. Dort kannst du mit einem Coach über ein Problem im Netz chatten.') },
    takeitdown: { id: 'takeitdown', name: 'Take It Down', contact: 'takeitdown.ncmec.org', url: 'https://takeitdown.ncmec.org',
      note: T('Free. For nude pictures or videos taken before you were 18: helps remove them or stop them being shared online. The picture stays on your phone.',
        'Gratis. Voor naaktbeelden van toen je jonger was dan 18: helpt ze te verwijderen of verspreiding online te stoppen. Het beeld blijft op je gsm.',
        'Gratuit. Pour des images nues prises avant vos 18 ans : aide à les retirer ou à empêcher leur diffusion en ligne. L\'image reste sur votre téléphone.',
        'Gratuit. Pour des images nues prises avant tes 18 ans : aide à les retirer ou à empêcher leur diffusion en ligne. L\'image reste sur ton téléphone.',
        'Kostenlos. Für Nacktbilder oder -videos aus der Zeit vor deinem 18. Geburtstag: hilft, sie zu entfernen oder ihre Verbreitung im Netz zu stoppen. Das Bild bleibt auf deinem Handy.') },
    awel: { id: 'awel', name: 'Awel', contact: '102', url: 'https://www.awel.be',
      note: T('Free line for young people, in Dutch. Call 102 or chat on awel.be. You do not have to say who you are.',
        'Gratis lijn voor jongeren. Bel 102 of chat op awel.be. Je hoeft niet te zeggen wie je bent.',
        'Ligne gratuite pour les jeunes, en néerlandais. Appelez le 102 ou utilisez le chat sur awel.be. Inutile de dire qui vous êtes.',
        'Ligne gratuite pour les jeunes, en néerlandais. Appelle le 102 ou utilise le chat sur awel.be. Pas besoin de dire qui tu es.',
        'Kostenlose Leitung für Jugendliche, auf Niederländisch. Ruf 102 an oder chatte auf awel.be. Du musst nicht sagen, wer du bist.') },
    ecoute: { id: 'ecoute', name: 'Écoute-Enfants', contact: '103', url: 'https://www.103ecoute.be',
      note: T('Free line for young people, in French, every day from 10:00 to midnight. Call 103 or use the chat on 103ecoute.be.',
        'Gratis lijn voor jongeren, in het Frans, elke dag van 10 tot 24 uur. Bel 103 of chat via 103ecoute.be.',
        'Ligne gratuite pour les jeunes, tous les jours de 10h à minuit. Appelez le 103 ou utilisez le chat sur 103ecoute.be.',
        'Ligne gratuite pour les jeunes, tous les jours de 10h à minuit. Appelle le 103 ou utilise le chat sur 103ecoute.be.',
        'Kostenlose Leitung für Jugendliche, auf Französisch, täglich von 10:00 bis Mitternacht. Ruf 103 an oder nutze den Chat auf 103ecoute.be.') },
    zelfmoordlijn: { id: 'zelfmoordlijn', name: 'Zelfmoordlijn', contact: '1813', url: 'https://www.zelfmoord1813.be',
      note: T('Free and anonymous, day and night, in Dutch. There is also a chat on zelfmoord1813.be.',
        'Gratis en anoniem, dag en nacht. Er is ook een chat op zelfmoord1813.be.',
        'Gratuit et anonyme, jour et nuit, en néerlandais. Il y a aussi un chat sur zelfmoord1813.be.',
        'Kostenlos und anonym, Tag und Nacht, auf Niederländisch. Es gibt auch einen Chat auf zelfmoord1813.be.') },
    cps: { id: 'cps', name: 'Centre de Prévention du Suicide', contact: '0800 32 123', url: 'https://www.preventionsuicide.be',
      note: T('Free listening line, in French.', 'Gratis luisterlijn, in het Frans.', 'Ligne d\'écoute gratuite.', 'Kostenlose Zuhörleitung, auf Französisch.') },
    police: { id: 'police', name: 'Police', label: T('Police', 'Politie', 'Police', 'Polizei'), contact: '101', url: 'https://www.police.be',
      note: T('Report threats and extortion to the police: call 101. In danger right now: 112.',
        'Meld dreigementen en afpersing bij de politie: bel 101. Nu in gevaar: 112.',
        'Signalez les menaces et l\'extorsion à la police : appelez le 101. En danger maintenant : 112.',
        'Signale les menaces et l\'extorsion à la police : appelle le 101. En danger maintenant : 112.',
        'Melde Drohungen und Erpressung bei der Polizei: Ruf die 101 an. Jetzt in Gefahr: 112.') },
    safeonweb: { id: 'safeonweb', name: 'Safeonweb', contact: 'suspicious@safeonweb.be', url: 'https://safeonweb.be',
      note: T('Forward suspicious messages to this address. Belgian service against phishing and online fraud.',
        'Stuur verdachte berichten door naar dit adres. Belgische dienst tegen phishing en onlinefraude.',
        'Transférez les messages suspects à cette adresse. Service belge contre le phishing et la fraude en ligne.',
        'Transfère les messages suspects à cette adresse. Service belge contre le phishing et la fraude en ligne.',
        'Leite verdächtige Nachrichten an diese Adresse weiter. Belgischer Dienst gegen Phishing und Online-Betrug.') },
    telefonhilfe: { id: 'telefonhilfe', name: 'Telefonhilfe Ostbelgien', contact: '108', url: 'https://www.telefonhilfe.be',
      note: T('Free listening line in German, day and night, for anyone in Belgium\'s German-speaking community.',
        'Gratis luisterlijn in het Duits, dag en nacht, voor iedereen in de Duitstalige Gemeenschap van België.',
        'Ligne d\'écoute gratuite en allemand, jour et nuit, pour tous dans la Communauté germanophone de Belgique.',
        'Kostenlose Zuhörleitung auf Deutsch, Tag und Nacht, für alle in der Deutschsprachigen Gemeinschaft Belgiens. Ruf die 108 an.') },
    cardstop: { id: 'cardstop', name: 'Card Stop', contact: '078 170 170', url: 'https://www.cardstop.be',
      note: T('Already gave your card details or paid by card? Call to block the card, then tell your bank.',
        'Al je kaartgegevens gegeven of met je kaart betaald? Bel om de kaart te blokkeren, en verwittig dan je bank.',
        'Déjà donné vos données de carte ou payé par carte ? Appelez pour bloquer la carte, puis prévenez votre banque.',
        'Déjà donné tes données de carte ou payé par carte ? Appelle pour bloquer la carte, puis préviens ta banque.',
        'Schon Kartendaten angegeben oder mit Karte bezahlt? Ruf an, um die Karte zu sperren, und sag dann deiner Bank Bescheid.') }
  };

  // Outside Belgium: the country's lines (the table in core/veto-core.js), 112, Take It Down and the country's
  // scam-report service, which comes from the page engine's table (core/veto-core.js SCAM_DESK, checked on official pages 13 Dec 2026).
  const EU = {
    emergency: { id: 'emergency', name: T('Police and emergency', 'Politie en noodhulp', 'Police et urgences', 'Polizei und Notruf'), contact: '112', url: 'https://digital-strategy.ec.europa.eu/en/policies/112',
      note: T('Free everywhere in Europe. In danger right now, or threatened? Call 112. You can also report threats and extortion at a police station.',
        'Gratis overal in Europa. Nu in gevaar, of bedreigd? Bel 112. Je kunt dreigementen en afpersing ook melden bij de politie.',
        'Gratuit partout en Europe. En danger maintenant, ou menacé ? Appelez le 112. Vous pouvez aussi signaler les menaces et l\'extorsion à la police.',
        'Gratuit partout en Europe. En danger maintenant, ou menacé ? Appelle le 112. Tu peux aussi signaler les menaces et l\'extorsion à la police.',
        'In ganz Europa kostenlos. Jetzt in Gefahr oder bedroht? Ruf die 112 an. Drohungen und Erpressung kannst du auch bei der Polizei anzeigen.') },
    csirt: { id: 'csirt', name: T('Your national cybersecurity centre', 'Het nationale cyberveiligheidscentrum', 'Votre centre national de cybersécurité', 'Das nationale Cybersicherheitszentrum deines Landes'), contact: 'csirtsnetwork.eu', url: 'https://csirtsnetwork.eu/',
      note: T('Find your country\'s team on this EU list and report the message there.', 'Zoek het team van je land op deze EU-lijst en meld het bericht daar.',
        'Trouvez l\'équipe de votre pays sur cette liste de l\'UE et signalez-y le message.', 'Trouve l\'équipe de ton pays sur cette liste de l\'UE et signales-y le message.', 'Such das Team deines Landes auf dieser EU-Liste und melde die Nachricht dort.') }
  };
  const EU_STEPS = {
    report: function (d) {
      const n = deskName(d);
      return T('Report it to ' + n.en + ', then delete it.', 'Meld het bij ' + n.nl + ' en wis het dan.', 'Signalez-le à ' + n.fr + ', puis supprimez-le.', 'Signale-le à ' + n.fr + ', puis supprime-le.', 'Melde es bei ' + n.de + ' und lösche es dann.');
    },
    bank: T('Already paid or shared a code? Call your bank now.', 'Al betaald of een code gedeeld? Bel nu je bank.', 'Déjà payé ou donné un code ? Appelez votre banque maintenant.', 'Déjà payé ou donné un code ? Appelle ta banque maintenant.', 'Schon bezahlt oder einen Code weitergegeben? Ruf jetzt deine Bank an.'),
    card: T('Already gave your card details or paid by card? Call your bank now to block the card.', 'Al je kaartgegevens gegeven of met je kaart betaald? Bel nu je bank om de kaart te blokkeren.',
      'Déjà donné vos données de carte ou payé par carte ? Appelez votre banque maintenant pour bloquer la carte.', 'Déjà donné tes données de carte ou payé par carte ? Appelle ta banque maintenant pour bloquer la carte.', 'Schon Kartendaten angegeben oder mit Karte bezahlt? Ruf jetzt deine Bank an, um die Karte zu sperren.'),
    account: T('Already shared the code? Change your password now, turn on two-step login, and contact the app\'s own support from inside the app.',
      'Al een code gedeeld? Verander nu je wachtwoord, zet tweestapsverificatie aan, en neem contact op met de support van de app, vanuit de app zelf.',
      'Déjà donné le code ? Changez votre mot de passe, activez la double authentification, et contactez le support depuis l\'appli elle-même.',
      'Déjà donné le code ? Change ton mot de passe, active la double authentification, et contacte le support depuis l\'appli elle-même.',
      'Schon den Code weitergegeben? Ändere jetzt dein Passwort, schalte die Zwei-Faktor-Anmeldung ein und wende dich an den Support der App, direkt aus der App heraus.'),
    unsure: function (d) {
      const n = deskName(d);
      return T('Unsure? Report it to ' + n.en + '.', 'Twijfel je? Meld het bij ' + n.nl + '.', 'Un doute ? Signalez-le à ' + n.fr + '.', 'Un doute ? Signale-le à ' + n.fr + '.', 'Unsicher? Melde es bei ' + n.de + '.');
    },
    childLine: function (line) {
      const y = EU_STEPS.youth(line);
      return joinT(joinT(STEPS.talk, y), T('In danger now: 112.', 'Nu in gevaar: 112.', 'En danger maintenant : 112.', 'Jetzt in Gefahr: 112.'));
    },
    selfharm: function (line) {
      if (line.id === 'findahelpline') return T('If you think about hurting yourself, call a crisis line now (findahelpline.com lists the ones in your country). In danger now: 112.',
        'Denk je eraan jezelf iets aan te doen? Bel nu een crisislijn (findahelpline.com toont de lijnen in jouw land). Nu in gevaar: 112.',
        'Si vous pensez à vous faire du mal, appelez maintenant une ligne de crise (findahelpline.com liste celles de votre pays). En danger maintenant : 112.',
        'Si tu penses à te faire du mal, appelle maintenant une ligne de crise (findahelpline.com liste celles de ton pays). En danger maintenant : 112.',
        'Wenn du daran denkst, dir etwas anzutun, ruf jetzt eine Krisenlinie an (findahelpline.com listet die in deinem Land). Jetzt in Gefahr: 112.');
      const n = lineName(line), c = line.contact;
      return T('If you think about hurting yourself, call ' + n.en + ' now: ' + c + '. In danger now: 112.', 'Denk je eraan jezelf iets aan te doen? Bel nu ' + n.nl + ': ' + c + '. Nu in gevaar: 112.',
        'Si vous pensez à vous faire du mal, appelez maintenant ' + n.fr + ' : ' + c + '. En danger maintenant : 112.', 'Si tu penses à te faire du mal, appelle maintenant ' + n.fr + ' : ' + c + '. En danger maintenant : 112.',
        'Wenn du daran denkst, dir etwas anzutun, ruf jetzt an: ' + n.de + ', ' + c + '. Jetzt in Gefahr: 112.');
    },
    youth: function (line) {
      if (line.id === 'findahelpline') return T('Helplines for your country: findahelpline.com.', 'Hulplijnen voor jouw land: findahelpline.com.',
        'Lignes d\'aide pour votre pays : findahelpline.com.', 'Lignes d\'aide pour ton pays : findahelpline.com.', 'Hilfetelefone für dein Land: findahelpline.com.');
      const n = lineName(line), c = line.contact, f = !!line.free;
      return T(n.en + ': ' + c + (f ? ', free.' : '.'), n.nl + ': ' + c + (f ? ', gratis.' : '.'), n.fr + ' : ' + c + (f ? ', gratuit.' : '.'), n.de + ': ' + c + (f ? ', kostenlos.' : '.'));
    },
    police: T('In danger now, or threatened: 112.', 'Nu in gevaar, of bedreigd: 112.', 'En danger maintenant, ou menacé : 112.', 'En danger maintenant, ou menacé : 112.', 'Jetzt in Gefahr oder bedroht: 112.')
  };
  function pageEngine() {
    if (root.Veto && root.Veto.UNREAD) return root.Veto;
    if (isNode) { try { const c = require('./veto-core.js'); return c.UNREAD ? c : null; } catch (e) { /* page engine missing */ } }
    return null;
  }
  // The country's child, abuse and crisis lines come from one table in core/veto-core.js. Without the page engine: a finder.
  const NO_TABLE = { id: 'findahelpline', name: T('Find a helpline', 'Zoek een hulplijn', 'Trouver une ligne d\'écoute', 'Hilfetelefon finden'), contact: 'findahelpline.com', url: 'https://findahelpline.com/',
    note: T('Lists helplines for your country.', 'Toont hulplijnen voor jouw land.', 'Liste les lignes d\'aide de votre pays.', 'Listet Hilfetelefone für dein Land.') };
  function helpline(c, role) {
    let fn = root.Veto && root.Veto.helpline;
    if (!fn && isNode) { try { fn = require('./veto-core.js').helpline; } catch (e) { fn = null; } }
    return fn ? fn(c, role) : NO_TABLE;
  }
  function lineName(line) { return typeof line.name === 'object' ? line.name : { en: line.name, nl: line.name, fr: line.name, de: line.name }; }
  // "CERT Polska (incydent.cert.pl)": the name plus how to reach it, unless the contact only repeats the name
  function deskName(d) {
    const one = function (l) {
      let n = typeof d.name === 'object' ? (d.name[l] || d.name.en) : d.name;
      if (d.id === 'csirt') n = n.charAt(0).toLowerCase() + n.slice(1);   // "report it to your national cybersecurity centre"
      if (d.id === 'csirt' && l === 'de') n = n.replace(/^das nationale /, 'dem nationalen ');   // after "bei": dative
      return d.contact && n.toLowerCase().indexOf(String(d.contact).toLowerCase()) < 0 ? n + ' (' + d.contact + ')' : n;
    };
    return { en: one('en'), nl: one('nl'), fr: one('fr'), de: one('de') };
  }
  // Whose help: opts.country, else what a host set (setCountry), else this device (browser only; via the page engine).
  let hostCountry = '';
  function setCountry(c) { hostCountry = typeof c === 'string' && /^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : ''; }
  function countryFor(opts) {
    const c = opts && opts.country;
    if (typeof c === 'string' && /^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
    if (hostCountry) return hostCountry;
    try { if (root.document && root.Veto && typeof root.Veto.deviceCountry === 'function') return root.Veto.deviceCountry() || ''; } catch (e) { /* none */ }
    return '';
  }
  function scamDesk(c) {
    let table = root.Veto && root.Veto.SCAM_DESK;
    if (!table && isNode) { try { table = require('./veto-core.js').SCAM_DESK; } catch (e) { table = null; } }
    return (table && table[c]) || EU.csirt;
  }

  const WHY = {
    ip: T('A bare number (IP address) instead of a name', 'Een kaal nummer (IP-adres) in plaats van een naam', 'Un simple numéro (adresse IP) au lieu d\'un nom', 'Eine nackte Nummer (IP-Adresse) statt eines Namens'),
    puny: T('Uses look-alike letters from other alphabets (xn--)', 'Gebruikt letters uit andere alfabetten die op gewone letters lijken (xn--)', 'Utilise des lettres d\'autres alphabets qui imitent les nôtres (xn--)', 'Benutzt ähnlich aussehende Buchstaben aus anderen Alphabeten (xn--)'),
    short: T('A shortened link hides where it really goes', 'Een verkorte link verbergt waar hij echt naartoe gaat', 'Un lien raccourci cache sa vraie destination', 'Ein gekürzter Link versteckt, wohin er wirklich führt'),
    digits: T('A digit stands in for a letter', 'Een cijfer vervangt een letter', 'Un chiffre remplace une lettre', 'Eine Ziffer steht für einen Buchstaben'),
    bait: T('Words like "secure", "verify" or "fee" in the address', 'Woorden als "secure", "verify" of "kosten" in het adres', 'Des mots comme « secure », « verif » ou « frais » dans l\'adresse', 'Wörter wie „secure“, „verify“ oder „Gebühr“ in der Adresse'),
    hyphens: T('Many hyphens glue words into a fake name', 'Veel streepjes plakken woorden aan elkaar tot een nepnaam', 'Plusieurs tirets collent des mots en un faux nom', 'Viele Bindestriche kleben Wörter zu einem falschen Namen zusammen'),
    deep: T('Extra parts in front of the real domain', 'Extra stukken voor het echte domein', 'Des parties en trop devant le vrai domaine', 'Zusätzliche Teile vor der echten Domain'),
    brandSub: T('The brand name sits in front of someone else\'s domain', 'De merknaam staat vóór het domein van iemand anders', 'Le nom de la marque est placé devant le domaine de quelqu\'un d\'autre', 'Der Markenname steht vor der Domain von jemand anderem'),
    sender: T('The address does not carry the name of the sender in the message', 'Het adres bevat de naam van de afzender uit het bericht niet', 'L\'adresse ne contient pas le nom de l\'expéditeur du message', 'Die Adresse enthält nicht den Namen des Absenders aus der Nachricht'),
    tld: T('An ending often used for throwaway sites', 'Een extensie die vaak gebruikt wordt voor wegwerpsites', 'Une extension souvent utilisée pour des sites jetables', 'Eine Endung, die oft für Wegwerfseiten benutzt wird'),
    idn: T('Accented or international letters in the address: check it letter by letter', 'Letters met accenten of van andere talen in het adres: kijk het letter voor letter na', 'Des lettres accentuées ou d\'autres langues dans l\'adresse : vérifiez-la lettre par lettre', 'Akzentbuchstaben oder Buchstaben anderer Sprachen in der Adresse: prüfe sie Buchstabe für Buchstabe'),
    odd: T('Written in a way that browsers and people read differently', 'Zo geschreven dat browsers en mensen het anders lezen', 'Écrite d\'une façon que les navigateurs et les gens lisent différemment', 'So geschrieben, dass Browser und Menschen sie unterschiedlich lesen'),
    userinfo: T('The real address is hidden after an @', 'Het echte adres staat verstopt na een @', 'La vraie adresse est cachée après un @', 'Die echte Adresse ist hinter einem @ versteckt'),
    none: T('Nothing unusual in the address itself. Veto did not open it.', 'Niets ongewoons aan het adres zelf. Veto opende het niet.', 'Rien d\'inhabituel dans l\'adresse elle-même. Veto ne l\'a pas ouverte.', 'Nichts Ungewöhnliches an der Adresse selbst. Veto hat sie nicht geöffnet.')
  };

  // ------------------------------------------------------------------------------------------------------------
  // helpers
  // ------------------------------------------------------------------------------------------------------------
  function allMatches(rx, s) {
    rx.lastIndex = 0;
    const out = [];
    let m;
    while ((m = rx.exec(s))) {
      if (m[0] === '') { rx.lastIndex++; continue; }
      out.push({ i: m.index, j: m.index + m[0].length, t: m[0] });
      if (out.length > 20) break;
    }
    return out;
  }
  function first(rx, s) { rx.lastIndex = 0; const m = rx.exec(s); rx.lastIndex = 0; return m ? { i: m.index, j: m.index + m[0].length, t: m[0] } : null; }
  function has(rx, s) { return !!first(rx, s); }
  function near(a, b, dist) { return a && b && Math.abs((a.i + a.j) / 2 - (b.i + b.j) / 2) <= dist; }
  function anyNear(list, h, dist) { for (let k = 0; k < list.length; k++) if (near(list[k], h, dist)) return list[k]; return null; }

  function sentenceStart(f, i) {
    let k = i;
    while (k > 0) {
      const c = f[k - 1];
      if (c === '\n') break;
      if (c === ' ' && k >= 2 && /[.!?]/.test(f[k - 2])) break;
      if (i - k > 140) { const sp = f.indexOf(' ', k); return sp > 0 && sp < i ? sp + 1 : k; }
      k--;
    }
    return k;
  }
  function sentenceEnd(f, j) {
    let k = j;
    while (k < f.length) {
      const c = f[k];
      if (c === '\n') break;
      if (/[.!?]/.test(c) && (k + 1 >= f.length || f[k + 1] === ' ' || f[k + 1] === '\n')) { k++; break; }
      if (k - j > 160) { const sp = f.lastIndexOf(' ', k); return sp > j ? sp : k; }
      k++;
    }
    return k;
  }
  function negated(f, h) {
    const s = sentenceStart(f, h.i);
    const before = f.slice(Math.max(s, h.i - 40), h.i);
    if (RX_NEG_BEFORE.test(before)) return true;
    if (RX_NEG_SENTENCE.test(f.slice(s, h.i))) return true;
    if (RX_NEG_IN.test(h.t)) return true;
    if (RX_NEG_AFTER.test(f.slice(h.j, h.j + 40))) return true;
    return false;
  }

  // Several function words are counted before a language is chosen. Words two languages share (de, je, en, me ...)
  // count half for each, and French elisions (j', l', qu') count for French.
  const LANG_WORDS = {
    en: 'the you your is are to and this it my me please have will we for of i am im not can do be with if so was what dont yourself',
    nl: 'de het een je jij uw van en niet dit mijn ik wat ook maar nog is op met voor zijn wordt hebt heeft kan we naar bij aan geen als wel er dat jullie hoi ben bent mij jou om tot ga toch niemand',
    fr: 'le la les vous tu est et des pas ce mon je un une pour votre ton sur avec du au que qui nous de ne toi moi ta tes ma mes il elle suis vais veux peux ai dans si ou mais en me on pas plus bonjour salut merci ces cette son sa ses leur meurs dois fais sais crois',
    de: 'der die das und ist nicht du sie ich mein dein ihr mit zu den dem ein eine bitte wir sind dich doch mir mich dir wurde hast bist habe auch aber wenn jetzt nur sehr heute morgen kannst geh niemand gerade hallo ihre ihren ihrem haben werden wird konto uber fur will es von vor bis um nie diesem dieser kommt'
  };
  const LANG_SET = {}, LANG_SHARE = Object.create(null);
  Object.keys(LANG_WORDS).forEach(function (l) {
    LANG_SET[l] = Object.create(null);
    LANG_WORDS[l].split(' ').forEach(function (w) { if (LANG_SET[l][w]) return; LANG_SET[l][w] = 1; LANG_SHARE[w] = (LANG_SHARE[w] || 0) + 1; });
  });
  function detectLang(f) {
    const sc = { en: 0, nl: 0, fr: 0, de: 0 };
    (f.match(/[a-z]+/g) || []).forEach(function (w) {
      Object.keys(sc).forEach(function (l) { if (LANG_SET[l][w]) sc[l] += LANG_SHARE[w] > 1 ? 0.5 : 1; });
    });
    sc.fr += (f.match(/\b(?:qu|[jlcdnmst])'(?=[a-z])/g) || []).filter(function (m) { return m !== "s'" && m !== "t'"; }).length;
    let best = 'en', bv = 0;
    Object.keys(sc).forEach(function (k) { if (sc[k] > bv) { bv = sc[k]; best = k; } });
    return bv ? best : undefined;
  }

  // ------------------------------------------------------------------------------------------------------------
  // links
  // ------------------------------------------------------------------------------------------------------------
  const MAX_LINKS = 500;   // every link of a message at the input bound; past this the analysis says it is incomplete
  const RX_IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
  const RX_IPV6 = /^\[[0-9a-f:.]+\]$/;
  const WORDY_TLD = /^(?:it|is|at|by|no|me|be|de|es|se|us|my|do|as|one|today|page|best|work|life|date|win|men|care|help|test|live|post|direct|news|art|fun|top|pay|bank|cash|tax|market)$/i;
  function isIpHost(h) { return RX_IPV4.test(h) || RX_IPV6.test(h); }
  // The host the way a browser reads it: the URL API lower-cases it, maps look-alike dots, turns international letters
  // into xn-- and writes 2130706433, 0x7f.1 or [::1] in their canonical form. Backslashes and credentials are read the
  // browser's way too. Returns null when the browser would refuse it.
  function canonHost(raw) {
    if (typeof URL !== 'function') return null;
    try {
      const u = new URL(/^https?:\/\//i.test(raw) ? raw : 'http://' + raw);
      return { host: u.hostname.toLowerCase().replace(/\.$/, ''), userinfo: !!(u.username || u.password) };
    } catch (e) { return null; }
  }
  function scanLinks(text) {
    const out = [];
    const s = String(text || '');
    let capped = false;
    RX_URL.lastIndex = 0;
    let m;
    while ((m = RX_URL.exec(s))) {
      if (out.length >= MAX_LINKS) { capped = true; break; }
      let url = m[0];
      const at = m.index;
      url = url.replace(/[.,;:!?)\]}'"»”’…]+$/, '');
      if (url.length < 4) continue;
      const scheme = /^https?:\/\//i.test(url);
      // "thanks.No", "done.Today": a capitalised ending after a sentence is a missing space, not an address
      if (!scheme && !/^www\./i.test(url)) {
        const tm = /^([^\/?#:]*?)\.([A-Z][a-z]+)(?=[:\/?#]|$)/.exec(url);
        if (tm && (/^[a-z]/.test(tm[1]) || WORDY_TLD.test(tm[2]))) continue;
      }
      const lex = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\/?#\s]*@)?(\[[^\]\s]*\]|[^\/?#:\s\\]+)/i.exec(url);
      const lexHost = lex ? lex[1].toLowerCase().replace(/\.$/, '') : '';
      const c = canonHost(url);
      if (!c) {
        // the browser would refuse this address: shown, and called odd, when it still looks like an address
        if (lexHost && /[\p{L}\p{N}]/u.test(lexHost) && (lexHost.indexOf('.') >= 0 || /^(?:0x[0-9a-f]+|\d+)$/i.test(lexHost))) out.push({ url: url, host: lexHost, at: at, userinfo: false, ambiguous: true });
        continue;
      }
      if (!isIpHost(c.host) && c.host.indexOf('.') < 0) continue;
      // international letters of one alphabet (müller.de) are a weaker sign than a mix that imitates another name
      const latinIdn = c.host.indexOf('xn--') >= 0 && /[^\x00-\x7f]/.test(lexHost) && /^[\p{Script=Latin}\p{N}.-]+$/u.test(lexHost);
      out.push({ url: url, host: c.host, at: at, userinfo: c.userinfo, latinIdn: latinIdn });
    }
    return { list: out, capped: capped };
  }
  function extractLinks(text) { return scanLinks(text).list; }

  function registrable(host) {
    const labels = host.split('.');
    if (labels.length <= 2) return host;
    const two = labels.slice(-2).join('.');
    if (/^(?:co|com|org|net|ac|gov|edu)\.[a-z]{2}$/.test(two) && labels.length >= 3) return labels.slice(-3).join('.');
    return two;
  }

  // ctx: { senders: ['parcelo', ...] } brand words named in the message
  function hostRisk(host, ctx, extra) {
    host = String(host || '').toLowerCase();
    const canon = canonHost(host);
    if (canon && canon.host && !/[\/?#@\s]/.test(host)) host = canon.host;
    ctx = ctx || {};
    const why = [];
    let score = 0;
    const add = function (n, key) { score += n; if (why.indexOf(WHY[key]) < 0) why.push(WHY[key]); };
    if (extra && extra.userinfo) add(3, 'userinfo');
    if (extra && extra.ambiguous) { add(3, 'odd'); return finish(); }
    if (isIpHost(host)) { add(3, 'ip'); return finish(); }
    if (host.indexOf('xn--') >= 0) { if (extra && extra.latinIdn) add(1, 'idn'); else add(3, 'puny'); }
    if (SHORTENERS.test(host)) add(2, 'short');
    const reg = registrable(host);
    const labels = host.split('.');
    const tldLen = reg.split('.').length - 1;
    const nameLabels = labels.slice(0, labels.length - tldLen);   // everything except the public suffix
    const regName = reg.split('.')[0];
    if (nameLabels.some(function (l) { return /[a-z][0-9]+[a-z]/.test(l.replace(/-/g, '')) && l.replace(/[^a-z]/g, '').length >= 4 && !/^[a-z]+\d{2,}$/.test(l); }) ||
        nameLabels.some(function (l) { return /^[a-z]{3,}[01]$/.test(l); })) add(2, 'digits');
    const baitHits = {};
    nameLabels.join('.').replace(BAIT, function (w) { baitHits[w] = 1; return w; });
    const nBait = Object.keys(baitHits).length;
    const hyph = (regName.match(/-/g) || []).length;
    if (nBait >= 2) add(2, 'bait'); else if (nBait === 1 && (hyph >= 1 || labels.length >= 3)) add(1, 'bait');
    if (hyph >= 2) add(1, 'hyphens');
    if (labels.length >= 4) add(1, 'deep');
    if (RISKY_TLD.test(host)) add(1, 'tld');
    // A name from the message (the sender, or a word the message itself uses, such as the carrier it names) placed in
    // front of someone else's domain: "parcelo-be.levering-info.example". Said plainly, with the name and the real domain.
    const senders = (ctx.senders || []).filter(function (w) { return w && w.length >= 4; });
    const sub = labels.slice(0, Math.max(0, labels.length - reg.split('.').length)).join('.');
    const subFlat = sub.replace(/[^a-z0-9]/g, ''), regFlat = reg.replace(/[^a-z0-9]/g, '');
    let brand = null;
    if (!SHORTENERS.test(host)) {
      senders.forEach(function (w) { if (!brand && subFlat.indexOf(w) >= 0 && regFlat.indexOf(w) < 0) brand = w; });
      if (!brand && ctx.words && sub) {
        sub.split(/[.-]/).forEach(function (p) {
          if (!brand && p.length >= 4 && !SUB_STOP.test(p) && p.replace(BAIT, '') === p && ctx.words[p] && regFlat.indexOf(p) < 0) brand = p;
        });
      }
      if (brand) {
        score += 2;
        // the specific reason replaces the generic ones it explains better
        for (let k = why.length - 1; k >= 0; k--) if (why[k] === WHY.bait || why[k] === WHY.deep) why.splice(k, 1);
        why.unshift(T('"' + brand + '" sits in front of ' + reg + ', which is someone else\'s address',
          '"' + brand + '" staat vóór ' + reg + ', het adres van iemand anders',
          '« ' + brand + ' » est placé devant ' + reg + ', l\'adresse de quelqu\'un d\'autre',
          '„' + brand + '“ steht vor ' + reg + ', der Adresse von jemand anderem'));
      } else if (senders.length) {
        const inReg = senders.some(function (w) { return regFlat.indexOf(w) >= 0; });
        if (!inReg && !senders.some(function (w) { return subFlat.indexOf(w) >= 0; })) add(1, 'sender');
        // the sender's name glued to other words ("parcelo-levering-kosten.example"): explained, not scored again
        const glued = senders.filter(function (w) { return regName.indexOf('-') >= 0 && regName.replace(/[^a-z0-9]/g, '').indexOf(w) >= 0 && regName.replace(/[^a-z0-9]/g, '') !== w; })[0];
        if (glued && score >= 1) {
          for (let k = why.length - 1; k >= 0; k--) if (why[k] === WHY.bait || why[k] === WHY.hyphens) why.splice(k, 1);
          why.unshift(T('"' + glued + '" is glued to other words in ' + reg + '. Anyone can register a name like that',
            '"' + glued + '" is aan andere woorden geplakt in ' + reg + '. Zo\'n naam kan iedereen registreren',
            '« ' + glued + ' » est collé à d\'autres mots dans ' + reg + '. N\'importe qui peut enregistrer un tel nom',
            '„' + glued + '“ ist in ' + reg + ' an andere Wörter geklebt. Einen solchen Namen kann jeder registrieren'));
        }
      }
    }
    return finish();
    function finish() {
      const risk = score >= 3 ? 'high' : score >= 1 ? 'medium' : 'low';
      return { host: host, risk: risk, score: score, why: why.length ? why : [WHY.none] };
    }
  }

  function sendersOf(text) {
    const out = [];
    const push = function (w) {
      w = String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
      if (w.length >= 4 && !GENERIC_NAME.test(w) && out.indexOf(w) < 0) out.push(w);
    };
    const head = /^\s*\[?([A-Z][A-Za-z0-9&'.\- ]{1,30}?)\]?\s*[:|]/.exec(text);
    if (head) { push(head[1]); head[1].split(/\s+/).forEach(push); }
    const rxBank = /\b([A-Z][a-z]{2,}(?:[A-Z][a-z]+)?)\s+(?:Bank|Banque|Bankieren|Pay|Post|Express|Delivery|Parcel|Colis|Pakket)\b|\b(?:Bank|Banque)\s+([A-Z][a-z]{2,})\b/g;
    let m;
    while ((m = rxBank.exec(text))) push(m[1] || m[2]);
    return out;
  }

  // ------------------------------------------------------------------------------------------------------------
  // the check
  // ------------------------------------------------------------------------------------------------------------
  function checkMessage(text, opts) {
    const t0 = now();
    opts = opts || {};
    const minor = !!opts.minor;
    const raw = String(text == null ? '' : text);
    const src = raw.length > MAX_CHARS ? raw.slice(0, MAX_CHARS) : raw;
    const F = fold(src);
    const f = F.s, map = F.map;
    const findings = {};
    const order = [];

    function quoteOf(h) {
      if (!h) return null;
      const a = sentenceStart(f, h.i), b = sentenceEnd(f, h.j);
      let oa = map[a], ob = b > 0 ? map[Math.min(b, map.length) - 1] + 1 : 0;
      if (oa == null || ob == null || ob <= oa) return null;
      // never cut a surrogate pair
      if (ob < src.length && /[\uDC00-\uDFFF]/.test(src[ob])) ob++;
      let q = src.slice(oa, ob);
      const lead = q.length - q.replace(/^\s+/, '').length;
      q = q.trim();
      if (!q) return null;
      return { quote: q, at: oa + lead };
    }
    function add(code, sev, hits) {
      const meta = CODES[code];
      let fd = findings[code];
      if (!fd) { fd = findings[code] = { code: code, stake: meta.stake, severity: 0, evidence: [], title: loc(meta.title, minor), explain: loc(meta.explain, minor), ask: loc(meta.ask, minor) }; order.push(code); }
      fd.severity = Math.max(fd.severity, sev);
      (Array.isArray(hits) ? hits : [hits]).forEach(function (h) {
        const q = quoteOf(h);
        if (!q || fd.evidence.length >= 3) return;
        if (fd.evidence.some(function (e) { return e.at === q.at; })) return;
        fd.evidence.push(q);
      });
    }
    function bump(code, sev, hit) { if (findings[code]) { findings[code].severity = Math.max(findings[code].severity, sev); if (hit) add(code, sev, hit); } }

    // ---- links ----
    const senders = sendersOf(src);
    // the words of the message outside its links, to spot a name the message uses placed in front of another domain
    const words = Object.create(null);
    fold(src.replace(RX_URL, ' ')).s.split(/[^a-z0-9]+/).forEach(function (w) { if (w.length >= 4) words[w] = 1; });
    const scan = scanLinks(src);
    const links = scan.list.map(function (l) {
      const r = hostRisk(l.host, { senders: senders, words: words }, l);
      return { url: l.url, host: l.host, at: l.at, risk: r.risk, score: r.score, why: r.why };
    });
    // Text or links beyond what was looked at: the verdict can never be "safe" then
    const incomplete = raw.length > MAX_CHARS || scan.capped || Number(opts.omitted) > 0;   // opts.omitted: the caller left text out
    const hasLink = links.length > 0;
    const highLinks = links.filter(function (l) { return l.risk === 'high'; });
    const linkHit = function (l) {
      // find the folded position of an original index
      let k = 0; while (k < map.length && map[k] < l.at) k++;
      return { i: k, j: Math.min(map.length, k + 1), t: '' };
    };

    // ---- money and amounts ----
    const amounts = allMatches(RX_AMOUNT, f);
    const urg = allMatches(RX_URG, f);
    const conseq = allMatches(RX_CONSEQ, f);

    // ---- threats around pictures (danger) ----
    const imgs = allMatches(RX_IMG, f);
    const expose = allMatches(RX_EXPOSE, f);
    const threats = allMatches(RX_THREAT_1P, f).concat(allMatches(RX_THREAT_PASSIVE, f), expose);
    const auds = allMatches(RX_AUD, f);
    const conds = allMatches(RX_COND, f);
    const dems = allMatches(RX_DEM, f);
    const possIntimate = allMatches(RX_POSS_INTIMATE, f);
    const possWeak = allMatches(RX_POSS_WEAK, f);
    const possAny = possIntimate.concat(possWeak);
    const imgThreats = threats.filter(function (h) { return anyNear(imgs, h, 90) || (anyNear(auds, h, 70) && (imgs.length || possAny.length)); });
    const noSurprise = !has(RX_SURPRISE, f);
    const secrets = noSurprise ? allMatches(RX_SECRET, f) : [];
    // Sextortion: a threat to show pictures with an "or else", or the sender says they hold the reader's pictures and
    // demands money or more pictures with an "or else" or an audience that will see them. "I have your photos from the
    // trip, I'll send them tonight" has no demand and no condition, so it stays an ordinary message.
    if ((imgThreats.length && (conds.length || possIntimate.length)) ||
        (possAny.length && dems.length && (conds.length || expose.length)) ||
        (possIntimate.length && dems.length && threats.length)) {
      add('sextortion', 3, (imgThreats.length ? [imgThreats[0]] : []).concat(possAny.slice(0, 1), conds.slice(0, 1), dems.slice(0, 1)));
    }
    // The same threat without a fixed phrase. (1) "if you block me I will leak everything". (2) "or else" + an exposing
    // or showing verb + pictures + your people ("pay or your mum gets the video"). (3) "you would not want your parents
    // to see this, so do what I say". "If you want I can send the photos to your mum" has no refusal and no "or else".
    if (!findings.sextortion) {
      const pics = allMatches(RX_PICW, f), people = allMatches(RX_PEOPLE, f), shows = allMatches(RX_SHOWV, f);
      const orElse = allMatches(RX_ORELSE, f), refusal = allMatches(RX_NONCOMPLY, f);
      const out1p = allMatches(RX_OUT_1P, f).filter(function (h) { return !negated(f, h); });
      const notWant = allMatches(RX_NOTWANT, f), obey = allMatches(RX_OBEY, f);
      const money = allMatches(RX_DEM_CORE, f), goes = allMatches(RX_GOESTO, f), held = allMatches(RX_HAVEPEOPLE, f);
      let hit = null;
      if (money.length && orElse.length && goes.length && (pics.length || possAny.length || imgs.length)) hit = [money[0], goes[0]];
      else if (held.length && money.length && (pics.length || imgs.length)) hit = [held[0], money[0]];
      else if (out1p.length && refusal.length && (pics.length || people.length || has(RX_EVERYTHING, f))) hit = [refusal[0], out1p[0]];
      else if (notWant.length && obey.length) hit = [notWant[0], obey[0]];
      else if (pics.length && people.length) {
        for (let k = 0; k < orElse.length && !hit; k++) {
          const o = orElse[k];
          const sh = shows.filter(function (h) { return h.i >= o.i - 4 && h.i - o.j < 90; })[0];
          if (sh && !negated(f, sh)) hit = [o, sh];
        }
      }
      if (hit) add('sextortion', 3, hit);
    }
    // ---- threats, bullying, pushing someone to hurt themselves (danger) ----
    const hurt = allMatches(RX_HURT, f).filter(function (h) { return !negated(f, h); });
    if (hurt.length && (conds.length || dems.length)) add('coercion_threat', 3, hurt.concat(conds.slice(0, 1)));
    const bully = allMatches(RX_BULLY, f).filter(function (h) { return !negated(f, h); });
    if (!findings.coercion_threat && !findings.sextortion && (bully.length || hurt.length)) add('threat_bully', 3, bully.concat(hurt));
    const careHits = allMatches(RX_CARE, f).filter(function (h) { return !RX_FIGURE.test(f.slice(h.j, h.j + 40)); });
    const selfHarm = allMatches(RX_SELFHARM, f).filter(function (h) {
      if (negated(f, h)) return false;
      if (careHits.some(function (c) { return h.i < c.j && c.i < h.j; })) return false;   // "I should just die": the writer about themselves
      // "you'll kill yourself on that bike", "ik ga dood van de honger", "il va crever de chaud": not aimed at the reader
      const before = f.slice(Math.max(0, h.i - 16), h.i);
      if (/^(?:kill|hang|off|end|ga|va)\b/.test(h.t) && /(?:'ll|\bwill|\bgonna|\bgoing to|\bcould|\bmight|\bmay|\bcan|\bnot to|\bik|\bwe|\bil|\belle|\bon|\bca|\bje|\btu|\bhij|\bzij) $/.test(before)) return false;
      if (/^\s*(?:laughing|studying|working|trying|doing|over|for|with|van het lachen|de rire)\b/.test(f.slice(h.j, h.j + 16))) return false;
      return true;
    });
    if (selfHarm.length) add('self_harm_push', 3, selfHarm);
    // ---- secrecy; grooming-style secrecy is danger ----
    const parentSecret = noSurprise ? allMatches(RX_PARENT_SECRET, f).concat(allMatches(RX_NEED_NOT_KNOW, f)) : [];
    const ourSecret = noSurprise ? allMatches(RX_OUR_SECRET, f) : [];
    const delChat = noSurprise ? allMatches(RX_DEL_CHAT, f).filter(function (h) { return !negated(f, h); }) : [];
    const overlaps = function (a, list) { return list.some(function (b) { return a.i < b.j && b.i < a.j; }); };
    let otherSecret = secrets.filter(function (h) { return !overlaps(h, parentSecret.concat(ourSecret, delChat)); });
    const crush = first(RX_CRUSH, f);
    if (crush && !parentSecret.length && !ourSecret.length && !delChat.length && !/^vind (?:je|jou|u) /.test(crush.t) && !RX_AT_READER.test(f.slice(crush.j, sentenceEnd(f, crush.j)))) otherSecret = [];
    // two secrecy cues together ("ons geheimpje, wis de chat"), or parents named with "about us"; for under-16, "our secret" alone
    const aboutUs = has(RX_ABOUT_US, f);
    const grooming = (ourSecret.length > 0 && (minor || aboutUs || parentSecret.length > 0 || delChat.length > 0 || otherSecret.length > 0)) ||
      (parentSecret.length > 0 && (aboutUs || delChat.length > 0 || otherSecret.length > 0)) ||
      (delChat.length > 0 && otherSecret.length > 0);
    const secretHits = ourSecret.concat(parentSecret, delChat, otherSecret);
    const imgReq = allMatches(RX_IMGREQ, f).filter(function (h) { return !negated(f, h); });
    // an order to undress, with a camera or a picture: "take off your shirt and turn on your camera"
    const undress = allMatches(RX_CAMERA, f).some(function (c) { return !/\b(?:no|geen|pas de|sans|kein\w*|zonder|without|ohne) $/.test(f.slice(Math.max(0, c.i - 9), c.i)); }) ? allMatches(RX_UNDRESS, f).filter(function (h) { return !negated(f, h) && RX_IMPERATIVE_BEFORE.test(f.slice(sentenceStart(f, h.i), h.i)); }) : [];
    if (has(RX_LENS, f)) allMatches(RX_BODYSHOW, f).forEach(function (h) { if (!negated(f, h)) imgReq.push(h); });
    if (imgReq.length || undress.length) add('image_request', (minor || secretHits.length || undress.length) ? 3 : 2, imgReq.concat(undress));
    if (grooming) add('grooming_secrecy', 3, secretHits);
    else if (secretHits.length) add('secrecy_request', 2, secretHits);

    // ---- delivery ----
    const parcels = allMatches(re(PARCEL), f);
    if (parcels.length) {
      const pays = allMatches(re(PAYV), f);
      const fees = allMatches(re(FEE), f);
      const holds = allMatches(re(HOLD), f);
      // "customs charges are due, pay the courier at the door": nothing to tap, call or send, so not the fee scam
      const receipt = has(RECEIPT, f) || (has(RX_DOOR, f) && !hasLink && !hasPhone(f) && !has(RX_IBANNR, f));
      if (pays.length && (fees.length || holds.length || amounts.length) && !receipt) {
        add('delivery_fee', 3, [pays[0]].concat(fees.slice(0, 1), holds.slice(0, 1)));
      } else if (fees.length && amounts.length && hasLink && !receipt) {
        add('delivery_fee', 3, [fees[0]]);
      } else if ((holds.length || fees.length) && hasLink) {
        add('delivery_link', 2, holds.length ? holds[0] : fees[0]);
      }
    }

    // ---- bank, ID, government ----
    const acctThreat = allMatches(RX_ACCT_THREAT, f);
    const verify = allMatches(RX_VERIFY, f).filter(function (h) { return !negated(f, h) && !/ (?:que|that|dat|dass|if|whether|si|of|ob) /.test(h.t); });   // "check THAT your account has money" asks for no details
    const refund = allMatches(RX_REFUND, f);
    const auth = allMatches(RX_AUTH, f);
    const fine = allMatches(RX_FINE, f);
    const pose = allMatches(RX_POSE, f);
    // "I will send you my new account number": the writer's own details are not being asked for
    const dataReq = allMatches(RX_DATA, f).filter(function (h) { return !negated(f, h) && !/ (?:my|mijn|mon|ma|mes|mein\w*) /.test(h.t); });
    const codeReq = allMatches(RX_CODE_REQ, f).filter(function (h) { return !negated(f, h); })
      .concat(allMatches(RX_GOT_CODE, f).filter(function (h) { return !negated(f, h) && (has(RX_SENDV_ANY, f.slice(sentenceStart(f, h.i), sentenceEnd(f, h.j))) || f.slice(h.j, sentenceEnd(f, h.j)).indexOf('?') >= 0 || /\?/.test(f.slice(h.j, h.j + 30))); }))
      .concat(allMatches(RX_WHAT_CODE, f), allMatches(RX_CODE_MISTAKE, f), allMatches(RX_READER, f).filter(function (h) { return !negated(f, h); }));
    const incoming = allMatches(RX_CODE_INCOMING, f);
    if (incoming.length) {
      const codeWords = allMatches(/\bcodes?\b/g, f);
      allMatches(RX_TO_ME, f).forEach(function (h) { if (!negated(f, h) && anyNear(codeWords, h, 90)) codeReq.push(h); });
    }
    const appApprove = allMatches(RX_APP_APPROVE, f).filter(function (h) { return !negated(f, h); });
    if (acctThreat.length) add('impersonation', (hasLink || verify.length || dataReq.length || codeReq.length || urg.length) ? 3 : 2, acctThreat);
    if (verify.length) add('impersonation', (hasLink && (auth.length || acctThreat.length || urg.length)) || dataReq.length || codeReq.length ? 3 : 2, verify);
    if (refund.length && (auth.length || hasLink)) {
      const linkAsk = hasLink && (dataReq.length > 0 || highLinks.length > 0 || has(RX_LINK_ACT, f));
      if (linkAsk || dataReq.length) add('impersonation', 3, refund);
      else if (auth.length) add('impersonation', 1, refund);   // an honest refund notice with a help link asks for nothing
    }
    if (fine.length && (hasLink || (allMatches(re(PAYV), f).length && (auth.length || urg.length || has(RX_IBANNR, f))))) add('impersonation', hasLink || urg.length ? 3 : 2, fine);
    if (pose.length && (codeReq.length || dataReq.length || appApprove.length || has(RX_SAFEACCT, f) || has(re('\\b(?:transfer|overschrijv\\w*|virement|uberweis\\w*)\\b'), f))) add('impersonation', 3, pose);
    if (codeReq.length) add('code_request', 3, codeReq);
    if (appApprove.length) add('code_request', (pose.length || acctThreat.length || urg.length) ? 3 : 2, appApprove);
    if (dataReq.length) add('data_request', (findings.impersonation || highLinks.length || urg.length || findings.delivery_fee) ? 3 : 2, dataReq);

    // ---- card details to "receive" money, remote control, device alarm, changed account, rental, secret payment ----
    const unneg = function (rx) { return allMatches(rx, f).filter(function (h) { return !negated(f, h); }); };
    const cardW = unneg(RX_CARDW), receive = allMatches(RX_RECEIVE, f);
    if (hasLink && cardW.length && receive.length && unneg(RX_ENTERV).length) add('data_request', 3, [cardW[0], receive[0]]);
    const remote = unneg(RX_REMOTE).concat(has(RX_HELPER, f) ? unneg(RX_INSTALL) : []);
    if (remote.length) { const readOut = unneg(RX_READOUT); if (readOut.length) add('remote_access', 3, [remote[0], readOut[0]]); }
    const alarm = unneg(RX_ALARM);
    if (alarm.length && hasPhone(f)) { const call = unneg(RX_CALLV); if (call.length) add('device_alarm', 3, [alarm[0], call[0]]); }
    if (has(RX_IBANNR, f)) {
      const chg = allMatches(RX_IBANCHG, f).filter(function (h) { return !RX_UNCHANGED.test(f.slice(sentenceStart(f, h.i), sentenceEnd(f, h.j))); });
      if (chg.length) add('iban_change', (urg.length || has(RX_CONFID, f)) ? 3 : 2, chg);
    }
    const deposit = unneg(RX_DEPOSIT);
    if (deposit.length) {
      const abroad = allMatches(RX_ABROAD, f);
      if (abroad.length && has(RX_HOUSING, f) && unneg(RX_PAYREQ).length) add('rental_deposit', 3, [deposit[0], abroad[0]]);
    }
    const transfer = unneg(RX_TRANSFER);
    if (transfer.length && urg.length && noSurprise) {
      const conf = allMatches(RX_CONFID, f);
      if (conf.length) add('boss_transfer', 3, [transfer[0], conf[0]]);
    }

    // ---- family "new number" ----
    const newNum = allMatches(RX_NEWNUM, f);
    if (newNum.length) {
      const parent = allMatches(RX_PARENT, f);
      const ask = allMatches(RX_MONEYASK, f).filter(function (h) { return h.i > newNum[0].i - 200; });
      if (ask.length) add('family_impersonation', 3, [newNum[0], ask[0]]);
      else if (parent.length) add('family_impersonation', 2, newNum[0]);
    }

    // ---- investment, romance ----
    const guar = allMatches(RX_GUAR, f), mult = allMatches(RX_MULT, f), pct = allMatches(RX_PCT, f);
    if (guar.length || mult.length || pct.length) add('investment_bait', 3, guar.concat(mult, pct));
    const crypto = allMatches(RX_CRYPTO, f), invest = allMatches(RX_INVEST, f);
    if (crypto.length && invest.length && (hasLink || has(RX_START_WITH, f) || amounts.length)) add('investment_bait', 2, [anyNear(invest, crypto[0], 120) || invest[0], crypto[0]]);
    const endear = allMatches(RX_ENDEAR, f);
    if (endear.length) {
      const ask = allMatches(RX_MONEYASK, f);
      const story = allMatches(RX_STORY, f);
      if (ask.length && (story.length || crypto.length || has(re(GIFTCARD), f))) add('romance_money', 3, [ask[0]].concat(story.slice(0, 1)));
    }

    // ---- prizes ----
    const wins = allMatches(RX_WIN, f);
    if (wins.length) {
      const prize = has(RX_PRIZE_N, f);
      const ship = allMatches(RX_SHIP, f);
      const payish = allMatches(re(PAYV), f).concat(ship);
      if ((payish.length || dataReq.length) && (prize || hasLink)) add('prize_bait', 3, [wins[0]].concat(payish.slice(0, 1)));
      else if (hasLink && prize) add('prize_bait', 2, wins[0]);
      else if (prize) add('prize_bait', 1, wins[0]);
    }

    // ---- jobs, money mules ----
    const perLike = allMatches(RX_PERLIKE, f);
    const likeJob = allMatches(RX_LIKEJOB, f).filter(function () { return has(RX_PAID, f); });
    const payStart = allMatches(RX_PAYSTART, f);
    const jobW = has(RX_JOBW, f);
    const wfhPay = has(RX_WFH, f) ? allMatches(RX_DAYPAY, f) : [];
    if (perLike.length || (payStart.length && jobW)) add('job_bait', 3, perLike.concat(payStart));
    else if (likeJob.length && (jobW || wfhPay.length)) add('job_bait', 3, likeJob);
    else if (wfhPay.length) add('job_bait', 2, wfhPay);
    const mule = allMatches(RX_MULE, f);
    if (mule.length) add('money_mule', 3, mule);

    // ---- odd payment channels ----
    const gift = allMatches(RX_GIFTPAY, f).filter(function (h) { return !negated(f, h); });
    const cryptoPay = allMatches(RX_CRYPTOPAY, f).filter(function (h) { return !negated(f, h); });
    const safeAcct = allMatches(RX_SAFEACCT, f).filter(function (h) { return !negated(f, h); });
    if (gift.length && (has(RX_DEM_CORE, f) || amounts.length || /code/.test(f) || urg.length || secretHits.length || findings.sextortion)) add('odd_payment', 3, gift);
    if (cryptoPay.length && (findings.investment_bait || findings.romance_money || findings.sextortion || findings.impersonation || urg.length || conds.length || secretHits.length)) add('odd_payment', 3, cryptoPay);
    if (safeAcct.length) add('odd_payment', 3, safeAcct);

    // ---- urgency ----
    const anyScam = function () { return order.some(function (c) { return c !== 'urgency' && c !== 'link_risk'; }); };
    if (urg.length) {
      // the consequence counts only when it stands close to a time pressure, and that pair is what is quoted
      let pair = null;
      for (let k = 0; k < urg.length && !pair; k++) { const c = anyNear(conseq, urg[k], 160); if (c) pair = { u: urg[k], c: c }; }
      add('urgency', pair && (amounts.length || hasLink || anyScam()) ? 2 : 1, pair ? [pair.u, pair.c] : [urg[0]]);
    } else if (conseq.length && (amounts.length || hasLink) && anyScam()) {
      add('urgency', 1, conseq[0]);
    }

    // ---- links ----
    if (highLinks.length) add('link_risk', 2, highLinks.slice(0, 2).map(linkHit));
    else if (links.some(function (l) { return l.risk === 'medium'; }) && anyScam()) add('link_risk', 1, links.filter(function (l) { return l.risk === 'medium'; }).slice(0, 2).map(linkHit));

    // ---- combinations ----
    if (findings.impersonation && (highLinks.length || dataReq.length)) bump('impersonation', 3);
    if (findings.secrecy_request && (findings.odd_payment || findings.code_request || findings.money_mule)) bump('secrecy_request', 3);
    if (minor && findings.secrecy_request && (findings.image_request || findings.odd_payment)) bump('image_request', 3);

    // ---- tiny model as a second opinion (never the only reason) ----
    let tinyHit = null;
    const tiny = opts.useTiny === false ? null : tinyApi();
    if (tiny && typeof tiny.score === 'function' && order.length) {
      try {
        const parts = src.split(/(?<=[.!?])\s+|\n+/).filter(function (p) { return p && /\p{L}/u.test(p); }).slice(0, 12);
        parts.forEach(function (p) {
          const r = tiny.score(p);
          if (r && (r.label === 'coercion' || r.label === 'urgency') && r.p >= 0.85 && (!tinyHit || r.p > tinyHit.p)) tinyHit = { label: r.label, p: r.p, quote: p.trim() };
        });
      } catch (e) { tinyHit = null; }
    }

    // ---- a message that warns about scams ----
    // A third-person actor (or "fake") plus "never do that", nothing to tap, call or pay to, and every line that looked
    // like a request is itself about that actor or negated. "Beware of fraud" followed by a link stays what it is.
    if (order.length && !hasLink && !hasPhone(f) && !has(RX_IBANNR, f) && has(RX_ACTOR, f) && has(RX_NEGINSTR, f)) {
      const reported = function (q) { const x = fold(q).s; return has(RX_ACTOR, x) || has(RX_REPORTED, x) || has(RX_NEGINSTR, x); };
      const scamCodes = order.filter(function (c) { return !CODES[c].danger && c !== 'image_request'; });
      if (scamCodes.every(function (c) { return c === 'urgency' || findings[c].evidence.every(function (e) { return reported(e.quote); }); })) {
        scamCodes.forEach(function (c) { delete findings[c]; order.splice(order.indexOf(c), 1); });
      }
    }

    // ---- score and verdict ----
    let list = order.map(function (c) { return findings[c]; }).filter(function (fd) { return fd.severity > 0; });
    const SEVW = { 1: 8, 2: 24, 3: 48 };
    let score = 0;
    list.forEach(function (fd) { score += SEVW[fd.severity]; });
    const families = list.filter(function (fd) { return fd.code !== 'urgency' && fd.code !== 'link_risk'; });
    if (findings.urgency && families.length) score += 10;
    if (highLinks.length && families.length) score += 10;
    if (findings.secrecy_request && families.length > 1) score += 10;
    if (tinyHit && list.length) score += 5;
    if (has(NO_ACTION, f) && !list.some(function (fd) { return fd.severity >= 3; })) score -= 10;
    score = Math.max(0, Math.min(100, score));

    const danger = list.some(function (fd) { return CODES[fd.code].danger; }) || (findings.image_request && findings.image_request.severity >= 3);
    // "care" outranks everything but a real scam or danger verdict, which then keeps the crisis line too
    const care = careHits.length > 0;
    let verdict = danger ? 'danger' : score >= 48 ? 'scam' : care ? 'care' : score >= 20 ? 'suspicious' : 'safe';
    if (danger) score = Math.max(score, 90);
    // A language Veto does not read: never "safe". What it did find (a link, an amount) stays, with the same warning next to it.
    const page = pageEngine();
    const read = page && page.util && page.util.readableShort ? page.util.readableShort(raw.slice(0, 8000)) : null;
    const unread = read && !read.ok && read.why === 'language' ? { why: 'language', lang: read.lang } : null;
    if (verdict === 'safe' && unread) verdict = 'unread';
    if (verdict === 'safe' && incomplete) { verdict = 'suspicious'; score = Math.max(score, 20); }

    const rank = function (fd) { return (CODES[fd.code].danger ? 100 : 0) + fd.severity * 10 + (fd.code === 'urgency' ? -5 : 0) + (fd.code === 'link_risk' ? -3 : 0) + (fd.code === 'secrecy_request' ? -1 : 0); };
    list.sort(function (a, b) { return rank(b) - rank(a); });
    if (verdict === 'care') list = [];   // nothing is underlined and no pressure word stands next to these words
    const top = list[0];

    // ---- what to do ----
    // French is "tu" for under-16 and "vous" otherwise; English and Dutch use one register.
    const L = function (o) { return loc(o, minor); };
    const kind = !danger ? null
      : (findings.sextortion || findings.image_request) ? 'sexual'
      : findings.grooming_secrecy ? 'grooming'
      : findings.self_harm_push ? 'selfharm'
      : findings.coercion_threat ? 'coercion' : 'bully';
    // a code for an account (game, chat app), not for a bank: changing the password helps, calling the bank does not
    const bankCtx = has(RX_AUTH, f) || has(RX_READER, f) || appApprove.length > 0 || has(/\b(?:bank\w*|banque|card|kaart|carte|itsme|iban|rekening|compte bancaire|konto)\b/g, f);
    const cardCtx = !!(findings.delivery_fee || findings.data_request || findings.prize_bait || (findings.impersonation && bankCtx));
    const country = countryFor(opts);
    const be = country === 'BE';
    const desk = be ? null : scamDesk(country);
    const childLine = be ? null : helpline(country, 'child');
    const dangerLine = be ? null : helpline(country, 'abuse');   // threats, sextortion, grooming
    const crisisLine = be ? null : helpline(country, 'crisis');
    const crisisMine = crisisLine && !(minor && crisisLine.adultOnly) ? crisisLine : null;   // never an adults-only line for a minor
    const talkLine = function () {
      const t = STEPS.talk, y = be ? STEPS.youth : EU_STEPS.youth(kind === 'selfharm' ? childLine : dangerLine), p = be ? STEPS.police : EU_STEPS.police;
      const join = function (a, b, c) { return [a, b, c].filter(Boolean).join(' '); };
      return T(join(t.en, minor ? y.en : '', kind === 'selfharm' ? '' : p.en), join(t.nl, minor ? y.nl : '', kind === 'selfharm' ? '' : p.nl),
        join(t.fr, minor ? y.fr : '', kind === 'selfharm' ? '' : p.fr), join(t.frTu, minor ? y.fr : '', kind === 'selfharm' ? '' : p.frTu),
        join(t.de, minor ? y.de : '', kind === 'selfharm' ? '' : p.de));
    };
    let plan;
    if (verdict === 'danger') {
      plan = kind === 'sexual' ? STEPS.sexual : kind === 'grooming' ? STEPS.grooming : kind === 'selfharm' ? STEPS.selfharm
        : kind === 'coercion' ? [STEPS.sexual[0], KEEP_BLOCK, null] : STEPS.bully;
      // the last line names Belgian numbers; elsewhere it gives 116 111 / 112 / a crisis-line finder
      if (!be && (kind === 'sexual' || kind === 'grooming')) plan = [plan[0], plan[1], EU_STEPS.childLine(dangerLine)];
      else if (!be && kind === 'selfharm') plan = [plan[0], plan[1], EU_STEPS.selfharm(crisisMine || childLine)];
      plan = plan.map(function (s) { return s || talkLine(); });
    } else if (verdict === 'scam') {
      const acct = findings.code_request && !bankCtx;
      const last = be ? (acct ? STEPS.scamAccount : cardCtx ? STEPS.scamCard : STEPS.scamBank)
        : joinT(EU_STEPS.report(desk), acct ? EU_STEPS.account : cardCtx ? EU_STEPS.card : EU_STEPS.bank);
      plan = [STEPS.scam[0], null, last];
    } else if (verdict === 'care') {
      plan = CARE_LINES;
    } else if (verdict === 'suspicious' || verdict === 'unread') {
      plan = be ? STEPS.suspicious : [STEPS.suspicious[0], STEPS.suspicious[1], EU_STEPS.unsure(desk)];
    } else {
      // no finding: never say "nothing asks you to pay" when the message names an amount or a way to pay
      const money = amounts.length > 0 || has(RX_PAYAPP, f) || has(re(PAYV), f);
      plan = [STEPS.safe[0], money ? STEPS.safeMoney : STEPS.safe[1], STEPS.safe[2]];
      if (hasLink && has(RX_NOTYOU, f)) plan[1] = OPEN_APP;   // honest sign-in alerts say the same: advice only, no finding
    }
    const check = top && CHECK[top.code] ? CHECK[top.code] : CHECK_GENERIC;
    const steps = { en: [], nl: [], fr: [], de: [] };
    plan.forEach(function (s) {
      const x = L(s || check);
      steps.en.push(x.en); steps.nl.push(x.nl); steps.fr.push(x.fr); steps.de.push(x.de);
    });

    // ---- who can help, by what is at stake ----
    const uiLang = ['en', 'nl', 'fr', 'de'].indexOf(opts.lang) >= 0 ? opts.lang : detectLang(f);
    // German in Belgium (Ostbelgien): its own line first, then the two community lines
    const youth = uiLang === 'fr' ? [HELP.ecoute, HELP.awel] : uiLang === 'de' ? [HELP.telefonhilfe, HELP.awel, HELP.ecoute] : [HELP.awel, HELP.ecoute];
    const suicideLines = uiLang === 'fr' ? [HELP.cps, HELP.zelfmoordlijn] : uiLang === 'de' ? [HELP.telefonhilfe, HELP.zelfmoordlijn, HELP.cps] : [HELP.zelfmoordlijn, HELP.cps];
    let help = [];
    // where a country's only crisis row is a line for young people, an adult also gets the finder
    const crisisList = !crisisMine ? [] : crisisMine.role === 'youth' && !minor ? [crisisMine, NO_TABLE] : [crisisMine];
    const adultsAlsoChild = !be && crisisLine.adultOnly ? [childLine] : [];   // where the crisis line is for adults only, everyone also sees the child line
    if (!be) {
      // outside Belgium: the country's lines (table) or the finder, 112, and its scam-report service
      if (verdict === 'danger') {
        if (kind === 'sexual') help = minor ? [dangerLine, HELP.takeitdown, EU.emergency] : [EU.emergency, HELP.takeitdown];
        else if (kind === 'grooming') help = minor ? [dangerLine, EU.emergency] : [EU.emergency, dangerLine];
        else if (kind === 'selfharm') help = (minor ? [childLine] : []).concat(crisisList, adultsAlsoChild, [EU.emergency]);
        else help = minor ? [dangerLine, EU.emergency] : [EU.emergency];
      } else if (verdict === 'scam' || verdict === 'suspicious' || verdict === 'unread') {
        help = (minor ? [childLine] : []).concat([desk]);
      }
    } else if (verdict === 'danger') {
      if (kind === 'sexual') help = minor ? [HELP.childfocus, HELP.cybersquad, HELP.takeitdown, HELP.police] : [HELP.police, HELP.childfocus];
      else if (kind === 'grooming') help = minor ? [HELP.childfocus, HELP.cybersquad, HELP.police] : [HELP.childfocus, HELP.police];
      else if (kind === 'selfharm') help = (minor ? youth : []).concat(suicideLines);
      else help = minor ? youth.concat([HELP.police]) : [HELP.police];
    } else if (verdict === 'scam' || verdict === 'suspicious' || verdict === 'unread') {
      // young people: a youth line for money and account trouble; Child Focus where someone wants a secret or pictures
      if (minor) help = ((findings.image_request || parentSecret.length) ? [HELP.childfocus] : []).concat(youth);
      help.push(HELP.safeonweb);
      if (cardCtx) help.push(HELP.cardstop);
    }
    // the writer's own words about wanting to die: young people's line first for a minor, the crisis line, 112
    if (care) {
      const lines = be ? (minor ? youth.concat(suicideLines) : suicideLines)
        : (minor ? [childLine] : []).concat(crisisList, adultsAlsoChild);
      const now112 = { id: 'emergency', name: EU.emergency.name, contact: '112', url: EU.emergency.url, note: IN_DANGER };
      if (verdict === 'care') help = lines.concat([now112]);
      else {
        help = minor ? lines.concat(help) : help.concat(lines);
        if (!help.some(function (h) { return h.id === 'emergency' || h.id === 'police'; })) help.push(now112);
      }
    }
    // the same line once, even where two lists name it or one number serves two roles
    help = help.filter(function (h, k) { return help.findIndex(function (o) { return o.id === h.id || o.contact === h.contact; }) === k; });
    help = help.map(function (h) {
      const o = { id: h.id, name: typeof h.name === 'object' ? (h.name[uiLang] || h.name.en) : h.name, contact: h.contact, url: h.url, note: L(h.note) };
      if (h.label) o.label = h.label;
      return o;
    });
    const lead = verdict === 'danger' ? L(LEAD_DANGER) : null;

    const stakes = [];
    list.forEach(function (fd) { if (stakes.indexOf(fd.stake) < 0) stakes.push(fd.stake); });

    const result = {
      engine: ENGINE,
      ms: 0,
      lang: detectLang(f),
      verdict: verdict,
      kind: kind,                       // danger only: 'sexual' | 'grooming' | 'selfharm' | 'coercion' | 'bully'
      summary: L(incomplete && !list.length ? SUMMARY_INCOMPLETE : verdict === 'unread' ? page.UNREAD.language.message : SUMMARY[verdict]),   // one honest sentence for the verdict, in the person's register
      score: score,
      findings: list,
      links: links,
      help: help,
      country: country || null,
      ask: top ? top.ask : verdict === 'care' ? L(CARE_TITLE) : ASK_SAFE,
      title: verdict === 'care' ? L(CARE_TITLE) : verdict === 'unread' ? L(page.UNREAD.language.title) : null,   // these two bring their own heading
      unread: unread,                   // { why: 'language', lang } when the words could not be read; links were still checked
      care: care,                       // the writer spoke of wanting to die or of hurting themselves
      lead: lead,
      steps: steps,
      stakes: stakes,
      tiny: tinyHit,
      signals: tinyHit ? ['rules', 'tiny'] : ['rules'],
      truncated: raw.length > MAX_CHARS,
      incomplete: incomplete,           // true when text or links were left unchecked: never "safe" then
      quotesVerified: false
    };
    result.quotesVerified = verifyQuotes(result, raw).ok;
    result.ms = Math.round((now() - t0) * 1000) / 1000;
    return result;
  }

  function verifyQuotes(result, text) {
    const s = String(text == null ? '' : text);
    const bad = [];
    (result && result.findings || []).forEach(function (fd) {
      (fd.evidence || []).forEach(function (e) {
        const okAt = typeof e.at === 'number' ? s.slice(e.at, e.at + e.quote.length) === e.quote : s.indexOf(e.quote) >= 0;
        if (!e.quote || !okAt) bad.push(e.quote);
      });
    });
    (result && result.links || []).forEach(function (l) { if (s.slice(l.at, l.at + l.url.length) !== l.url) bad.push(l.url); });
    return { ok: bad.length === 0, bad: bad };
  }

  // Links made harmless for pasting: hxxp, [.] (a common way to share a suspicious link without it being clickable).
  function defang(text) {
    return String(text || '').replace(RX_URL, function (u) {
      return u.replace(/^http/i, 'hxxp').replace(/\./g, '[.]');
    });
  }

  const VERDICT_WORD = {
    care: T('someone may be having a hard time', 'iemand heeft het misschien moeilijk', 'quelqu\'un va peut-être mal', 'vielleicht geht es jemandem schlecht'),
    safe: T('no known warning signs', 'geen bekende waarschuwingstekens', 'aucun signal d\'alerte connu', 'keine bekannten Warnzeichen'),
    suspicious: T('suspicious', 'verdacht', 'suspect', 'verdächtig'),
    unread: T('I cannot read this language, so I cannot say it is safe', 'ik kan deze taal niet lezen, dus ik kan niet zeggen dat het veilig is', 'je ne lis pas cette langue, je ne peux donc pas dire que c\'est sûr', 'ich kann diese Sprache nicht lesen, also kann ich nicht sagen, dass sie sicher ist'),
    scam: T('looks like a scam', 'lijkt oplichting', 'ressemble à une arnaque', 'sieht nach Betrug aus'),
    danger: T('a threat', 'een dreigement', 'une menace', 'eine Drohung')
  };

  // Secrets never leave this device inside a draft: login codes, one-time codes, PINs, passwords, card numbers, IBANs and
  // other long account numbers are replaced by a marker. Shapes only: a code is a short digit or letter-digit group next
  // to a word that names it, a card or account number is a long run of digits, an IBAN is two letters, two digits and
  // the rest of the account.
  const REDACTED = '[removed]';
  const CODEWORD = '(?:[\\p{L}]*code|(?<![\\p{L}])(?:otp|pin|tan|cvv|cvc|csc|token|2fa|mfa)|pass ?(?:word|wort|phrase)|passcode|wachtwoord|kennwort|mot de passe|mdp|geheim\\w*|secret\\w*|kode)s?';
  const RX_SECRET_AFTER = new RegExp('(' + CODEWORD + ')(?![\\p{L}])([^\\n\\d]{0,40}?)((?:\\d[ .-]?){3,}\\d|[\\p{L}\\p{N}]*\\d[\\p{L}\\p{N}-]*\\p{N}[\\p{L}\\p{N}-]*)', 'giu');
  const RX_SECRET_BEFORE = new RegExp('((?:\\d[ .-]?){3,}\\d|\\b[\\p{L}\\p{N}]*\\d[\\p{L}\\p{N}-]*\\p{N}\\b)([^\\n\\d]{0,24}?\\b(?:is|are|est|ist|zijn|is uw|is je|is your|is dein|is votre|is ton)\\b[^\\n\\d]{0,16}?' + CODEWORD + ')', 'giu');
  const RX_SECRET_WORD = new RegExp('(' + CODEWORD + ')(\\s*(?::|=|\\bis\\b|\\best\\b|\\bist\\b|\\blautet\\b|\\bis\\b)\\s*)([^\\s,;]{3,})', 'giu');
  const RX_IBAN = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){2,7}(?:[ -]?\d{1,4})?\b/gi;
  const NOT_A_SECRET = /^(?:never|nooit|jamais|niemals|nie|not|niet|nicht|pas|required|needed|nodig|requis|noetig|here|hier|ici|below|expired)$/i;
  const RX_LONGNUM = /(?<![\p{L}\p{N}])\+?(?:\d[ .\/-]?){8,}\d(?![\p{L}\p{N}])/gu;
  function redactSecrets(text) {
    let t = String(text == null ? '' : text);
    t = t.replace(RX_IBAN, function (m) { return m.replace(/[ -]/g, '').length >= 15 ? REDACTED : m; });
    t = t.replace(RX_LONGNUM, REDACTED);
    t = t.replace(RX_SECRET_AFTER, function (m, k, mid) { return k + mid + REDACTED; });
    t = t.replace(RX_SECRET_BEFORE, function (m, d, rest) { return REDACTED + rest; });
    t = t.replace(RX_SECRET_WORD, function (m, k, sep, v) {
      const tail = /[.!?)]+$/.exec(v);
      const core = tail ? v.slice(0, tail.index) : v;
      return core.indexOf(REDACTED) >= 0 || core.length < 3 || NOT_A_SECRET.test(core) ? m : k + sep + REDACTED + (tail ? tail[0] : '');
    });
    return t;
  }
  // The links of a message for a draft: unclickable, and without the path or query, which can carry a code
  function defangedHosts(text) {
    const seen = {};
    return extractLinks(text).slice(0, 6).map(function (l) {
      const m = /^(?:https?:\/\/)?[^\/?#]*/i.exec(l.url);
      return defang(m ? m[0] : l.host);
    }).filter(function (u) { if (seen[u]) return false; seen[u] = 1; return true; });
  }

  // A message the person can send to someone they trust, in their language. It says only what Veto found: no claim that
  // the person did or did not do something. For a threat the original is left out (it may hold private things and the
  // helper does not need it). Otherwise it is a summary: the verdict, what Veto noticed and the addresses made
  // unclickable. The text itself is added only when opts.excerpt is true, and then with secrets removed.
  function trustMessage(result, text, lang, opts) {
    lang = ['en', 'nl', 'fr', 'de'].indexOf(lang) >= 0 ? lang : 'en';
    opts = opts || {};
    const pick = function (o) { return o ? (o[lang] || o.en) : ''; };
    const v = result ? result.verdict : 'safe';
    if (v === 'danger') {
      const k = result && result.kind;
      if (k === 'grooming') return {
        en: 'Hi, I need your help. Someone online asks me to keep our chats secret or to delete them. Please help me keep the messages as proof. Can we talk today?',
        nl: 'Hoi, ik heb je hulp nodig. Iemand online vraagt me om onze chats geheim te houden of te wissen. Help me alsjeblieft de berichten als bewijs te bewaren. Kunnen we vandaag praten?',
        fr: 'Salut, j\'ai besoin de ton aide. Quelqu\'un en ligne me demande de garder nos conversations secrètes ou de les effacer. Aide-moi à garder les messages comme preuve. On peut en parler aujourd\'hui ?',
        de: 'Hallo, ich brauche deine Hilfe. Jemand im Netz bittet mich, unsere Chats geheim zu halten oder zu löschen. Hilf mir bitte, die Nachrichten als Beweis aufzubewahren. Können wir heute reden?'
      }[lang];
      if (k === 'bully' || k === 'selfharm' || k === 'coercion') return {
        en: 'Hi, I need your help. Someone is sending me messages that threaten or hurt me. Please help me keep the messages as proof. Can we talk today?',
        nl: 'Hoi, ik heb je hulp nodig. Iemand stuurt me berichten die me bedreigen of pijn doen. Help me alsjeblieft de berichten als bewijs te bewaren. Kunnen we vandaag praten?',
        fr: 'Salut, j\'ai besoin de ton aide. Quelqu\'un m\'envoie des messages qui me menacent ou me font du mal. Aide-moi à garder les messages comme preuve. On peut en parler aujourd\'hui ?',
        de: 'Hallo, ich brauche deine Hilfe. Jemand schickt mir Nachrichten, die mich bedrohen oder verletzen. Hilf mir bitte, die Nachrichten als Beweis aufzubewahren. Können wir heute reden?'
      }[lang];
      return {
        en: 'Hi, I need your help. Someone is sending me messages that threaten me, and they may want money or pictures. Please help me decide what to do before anything is paid or sent, and help me keep the messages as proof. Can we talk today?',
        nl: 'Hoi, ik heb je hulp nodig. Iemand stuurt me berichten die me bedreigen, en misschien willen ze geld of foto\'s. Help me alsjeblieft beslissen wat te doen voor er iets betaald of verstuurd wordt, en de berichten als bewijs te bewaren. Kunnen we vandaag praten?',
        fr: 'Salut, j\'ai besoin de ton aide. Quelqu\'un m\'envoie des messages qui me menacent, et ils veulent peut-être de l\'argent ou des photos. Aide-moi à décider quoi faire avant que quoi que ce soit soit payé ou envoyé, et à garder les messages comme preuve. On peut en parler aujourd\'hui ?',
        de: 'Hallo, ich brauche deine Hilfe. Jemand schickt mir Nachrichten, die mich bedrohen, und vielleicht wollen sie Geld oder Bilder. Hilf mir bitte zu entscheiden, was ich tun soll, bevor etwas bezahlt oder geschickt wird, und die Nachrichten als Beweis aufzubewahren. Können wir heute reden?'
      }[lang];
    }
    if (v === 'care') return {
      en: 'Hi, can we talk today? Someone may be having a hard time, maybe me, and I would rather not handle it alone.',
      nl: 'Hoi, kunnen we vandaag praten? Iemand heeft het misschien moeilijk, misschien ik, en ik wil daar niet alleen mee zitten.',
      fr: 'Salut, on peut parler aujourd\'hui ? Quelqu\'un va peut-être mal, peut-être moi, et je préfère ne pas rester seul avec ça.',
      de: 'Hallo, können wir heute reden? Vielleicht geht es jemandem schlecht, vielleicht mir, und ich möchte damit nicht allein bleiben.'
    }[lang];
    const titles = (result && result.findings || []).slice(0, 3).map(function (fd) { return lang === 'de' ? pick(fd.title) : pick(fd.title).toLowerCase(); });
    const what = pick(VERDICT_WORD[v]);
    const part = result && result.incomplete;
    const lines = {
      en: [v === 'safe'
        ? 'Hi, I got this message. Veto found no known warning signs, but could you have a look with me?'
        : 'Hi, I got this message and I am not sure it is real. Veto says: ' + what + (titles.length ? ' (' + titles.join(', ') + ')' : '') + '. Before I click, pay or reply, could you look at it with me?',
        'The links are made unclickable on purpose.', 'Veto could not check all of it.', 'Addresses in it:', 'The message, with codes and account numbers removed:'],
      nl: [v === 'safe'
        ? 'Hoi, ik kreeg dit bericht. Veto vond geen bekende waarschuwingstekens, maar wil je even mee kijken?'
        : 'Hoi, ik kreeg dit bericht en ik weet niet zeker of het echt is. Veto zegt: ' + what + (titles.length ? ' (' + titles.join(', ') + ')' : '') + '. Voor ik klik, betaal of antwoord, wil je even mee kijken?',
        'De links zijn bewust onklikbaar gemaakt.', 'Veto kon het niet helemaal nakijken.', 'Adressen erin:', 'Het bericht, zonder codes en rekeningnummers:'],
      fr: [v === 'safe'
        ? 'Salut, j\'ai reçu ce message. Veto n\'a trouvé aucun signal d\'alerte connu, mais tu peux y jeter un œil avec moi ?'
        : 'Salut, j\'ai reçu ce message et je ne suis pas sûr qu\'il soit vrai. Veto dit : ' + what + (titles.length ? ' (' + titles.join(', ') + ')' : '') + '. Avant de cliquer, de payer ou de répondre, tu peux le regarder avec moi ?',
        'Les liens ont été rendus non cliquables exprès.', 'Veto n\'a pas pu tout vérifier.', 'Adresses dedans :', 'Le message, sans codes ni numéros de compte :'],
      de: [v === 'safe'
        ? 'Hallo, ich habe diese Nachricht bekommen. Veto hat keine bekannten Warnzeichen gefunden, aber kannst du mit mir draufschauen?'
        : 'Hallo, ich habe diese Nachricht bekommen und bin nicht sicher, ob sie echt ist. Veto sagt: ' + what + (titles.length ? ' (' + titles.join(', ') + ')' : '') + '. Bevor ich klicke, bezahle oder antworte, kannst du mit mir draufschauen?',
        'Die Links sind mit Absicht nicht anklickbar gemacht.', 'Veto konnte nicht alles prüfen.', 'Adressen darin:', 'Die Nachricht, ohne Codes und Kontonummern:']
    }[lang];
    const hosts = defangedHosts(text);
    let out = lines[0] + (part ? ' ' + lines[2] : '');
    if (hosts.length) out += '\n\n' + lines[3] + '\n' + hosts.join('\n') + '\n' + lines[1];
    if (opts.excerpt) {
      // the query and fragment of a link can carry a code: cut them, then remove secrets, then make links unclickable
      const body = defang(redactSecrets(String(text || '').trim().slice(0, 600).replace(RX_URL, function (u) { return u.replace(/[?#].*$/, '…'); })));
      if (body) out += '\n\n' + lines[4] + '\n---\n' + body + '\n---';
    }
    return out;
  }

  const msg = {
    version: ENGINE,
    check: checkMessage,
    setCountry: setCountry,
    trustMessage: trustMessage,
    extractLinks: function (t) { return extractLinks(t).map(function (l) { return { url: l.url, host: l.host, at: l.at }; }); },
    hostRisk: function (host, ctx) { return hostRisk(host, ctx); },
    verifyQuotes: verifyQuotes,
    defang: defang,
    redact: redactSecrets,
    CODES: CODES,
    HELP: HELP,
    CARE_TITLE: CARE_TITLE,
    VERDICT_WORD: VERDICT_WORD,
    SUMMARY: SUMMARY,
    _internal: { fold: fold, detectLang: detectLang, sendersOf: sendersOf }
  };

  return { checkMessage: checkMessage, msg: msg };
});
