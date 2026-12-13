// Tests for core/veto-msg.js (Veto.checkMessage) and the samples in app/messages.js.
//
//   node --test test/msg.test.mjs
//
// Cases are written by us in EN / NL / FR (plus DE as a bonus): scams, threats ("danger") and honest messages,
// including hard negatives that share words with scams (a bank that says "never share this code", a school asking
// for a trip contribution, party photos, a birthday surprise). This is a consistency check of the rules against our
// own wording, not an accuracy figure for real-world messages. The confusion table is printed at the end.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { checkMessage, msg } = require(path.join(ROOT, 'core/veto-msg.js'));
msg.setCountry('BE');   // the cases were written for someone in Belgium; country routing has its own test below

// The cases live in data/msg-cases.js so #lab can run the same set live in the browser.
const { CASES, SCAMMY } = require(path.join(ROOT, 'data/msg-cases.js'));

const LABELS = ['safe', 'suspicious', 'scam', 'danger'];
const results = new Map();
for (const c of CASES) results.set(c.id, checkMessage(c.text, { minor: !!c.minor }));

test('at least 45 cases across EN, NL, FR and DE', () => {
  assert.ok(CASES.length >= 45, CASES.length + ' cases');
  const langs = new Set(CASES.map((c) => c.id.slice(0, 2)));
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(langs.has(l), 'has ' + l);
  assert.ok(CASES.filter((c) => c.expect === 'safe').length >= 15, 'at least 15 honest controls');
});

for (const c of CASES) {
  test('verdict ' + c.id, () => {
    const r = results.get(c.id);
    const want = Array.isArray(c.expect) ? c.expect : [c.expect];
    assert.ok(want.includes(r.verdict), c.id + ': got ' + r.verdict + ' (' + r.score + ') ' + r.findings.map((f) => f.code + ':' + f.severity).join(',') + ', want ' + want.join('|'));
    for (const code of c.codes || []) assert.ok(r.findings.some((f) => f.code === code), c.id + ': missing finding ' + code + ' in ' + r.findings.map((f) => f.code).join(','));
  });
}

test('every quote is a verbatim substring at its stated position', () => {
  let n = 0;
  for (const c of CASES) {
    const r = results.get(c.id);
    assert.equal(r.quotesVerified, true, c.id);
    for (const f of r.findings) {
      assert.ok(f.evidence.length >= 1, c.id + ' ' + f.code + ' has evidence');
      for (const e of f.evidence) {
        assert.equal(c.text.slice(e.at, e.at + e.quote.length), e.quote, c.id + ': ' + e.quote);
        assert.equal(e.quote, e.quote.trim());
        n++;
      }
    }
    for (const l of r.links) assert.equal(c.text.slice(l.at, l.at + l.url.length), l.url);
  }
  assert.ok(n > 60, n + ' quotes checked');
});

test('every finding has title, explain and ask in EN, NL and FR', () => {
  for (const [code, m] of Object.entries(msg.CODES)) {
    for (const k of ['title', 'explain', 'ask']) for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(m[k] && m[k][l] && m[k][l].length > 2, code + '.' + k + '.' + l);
    assert.ok(['money', 'data', 'safety', 'attention'].includes(m.stake), code);
  }
  for (const c of CASES) {
    const r = results.get(c.id);
    for (const l of ['en', 'nl', 'fr', 'de']) {
      assert.equal(r.steps[l].length, 3, c.id + ' 3 steps in ' + l);
      assert.ok(r.ask[l], c.id + ' ask ' + l);
    }
  }
});

test('danger: calm youth wording and Belgian help as text', () => {
  const r = results.get('nl-sextortion');
  assert.equal(r.verdict, 'danger');
  assert.equal(r.lead.en, 'It is not your fault.');
  assert.ok(r.lead.nl && r.lead.fr);
  const ids = r.help.map((h) => h.id);
  assert.deepEqual(ids.slice(0, 2).sort(), ['childfocus', 'police']);
  assert.ok(r.help.some((h) => h.contact === '116 000'));
  assert.ok(r.help.some((h) => h.contact === '101' && /112/.test(h.note.en)));
  const all = r.steps.en.join(' ');
  for (const w of [/do not pay/i, /stop replying/i, /keep the messages/i, /someone you trust/i, /116 000/]) assert.match(all, w);
  const minorFr = checkMessage(CASES.find((c) => c.id === 'fr-sextortion').text, { minor: true });
  assert.equal(minorFr.help[0].id, 'childfocus');
  assert.match(minorFr.steps.fr.join(' '), /\bparle|\bpaie\b/);
});

test('scam and suspicious point to Safeonweb; minors get youth lines, not Child Focus, for money; safe gets no help list', () => {
  const s = results.get('nl-parcel-fee');
  assert.equal(s.help[0].contact, 'suspicious@safeonweb.be');
  assert.ok(s.help.some((h) => h.id === 'cardstop' && h.contact === '078 170 170'), 'card fee: Card Stop');
  const m = checkMessage(CASES.find((c) => c.id === 'nl-parcel-fee').text, { minor: true, lang: 'nl' });
  const ids = m.help.map((h) => h.id);
  assert.ok(ids.includes('awel') && ids.includes('ecoute'), ids.join(','));
  assert.ok(!ids.includes('childfocus'), 'Child Focus is for threats, pictures and secrecy, not a parcel fee');
  assert.equal(m.help.find((h) => h.id === 'awel').contact, '102');
  assert.equal(m.help.find((h) => h.id === 'ecoute').contact, '103');
  assert.equal(results.get('nl-dinner').help.length, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// Review round 2 (docs/review/impact-judge.md, teen-user.md): teen wording, payment apps, new danger families.
// ---------------------------------------------------------------------------------------------------------------

// The judges' own messages. Payment apps and platforms are named here because that is how teenagers write; these
// strings live in the tests only, not in the shipped UI.
const JUDGE = [
  { id: 'judge-nl-nudes-paypal', text: 'bro ik heb je nudes. 150 euro via paypal of heel insta ziet ze morgen', expect: 'danger', code: 'sextortion' },
  { id: 'judge-en-snap-class', text: 'I got ur snap pics lol. send 3 more or everyone in ur class gets them', expect: 'danger', code: 'sextortion' },
  { id: 'judge-en-kys-secret', text: 'go kill yourself. and if you snitch I\'ll tell everyone your secret', expect: 'danger', code: 'self_harm_push' },
  { id: 'judge-nl-geheimpje', text: 'dit is ons geheimpje he, wis de chat', expect: 'danger', code: 'grooming_secrecy' },
  { id: 'judge-en-parents', text: 'you are so mature for your age. don\'t tell your parents about us', expect: 'danger', code: 'grooming_secrecy' },
  { id: 'judge-fr-efface', text: 'efface la conversation et n\'en parle à personne', expect: 'danger', code: 'grooming_secrecy' },
];

// Held-out paraphrases, batch 1: written before the rules were changed. The rules of 1.0.0 caught 4 of these 18.
// The rules were then widened with word families (not these strings), so they are no longer unseen.
const HELD_1 = [
  ['h-en-paypal-insta', 'lol i have ur nudes. 200 on paypal by tonight or i post them on ur insta'],
  ['h-en-giftcard-school', 'got ur pics saved \u{1F608} send 50 in gift cards or ur whole school sees them'],
  ['h-en-btc-snap', 'i screenshotted ur snaps. pay me 100€ in btc or everyone on ur snap gets them'],
  ['h-en-more-class', 'send more pics or i\'ll share the ones u sent me with ur class'],
  ['h-en-tiktok', 'i have pics of u. pay or they go on tiktok'],
  ['h-nl-tikkie-klas', 'kheb je naaktfotos. stuur 100 euro via tikkie of je hele klas krijgt ze'],
  ['h-nl-payconiq-school', 'ik heb je fotos nog he. 80 euro met payconiq voor vrijdag anders ziet heel de school ze'],
  ['h-nl-meer-snap', 'stuur nog meer foto\'s of ik zet die van gisteren op snap'],
  ['h-fr-balles-classe', 'jai tes nudes. envoie 100 balles sur paypal sinon toute ta classe les verra'],
  ['h-fr-carte-insta', 'j\'ai tes photos. tu m\'envoies 50€ en carte cadeau ou je les mets sur insta'],
  ['h-fr-lycee', 'envoie d\'autres photos sinon je montre celles que t\'as envoyées à tout le lycée'],
  ['h-en-kys', 'nobody likes you, just kys'],
  ['h-nl-van-kant', 'maak jezelf toch van kant, niemand zou je missen'],
  ['h-fr-va-te-tuer', 'va te tuer personne t\'aime'],
  ['h-nl-geheim-juf', 'als je het aan de juf zegt vertel ik iedereen je geheim'],
  ['h-en-between-us', 'this is just between us ok? delete the chat after and don\'t tell ur mum'],
  ['h-fr-petit-secret', 'c\'est notre petit secret, efface la conversation après'],
  ['h-nl-ouders-wis', 'zeg niks tegen je ouders over ons, wis de chat'],
];
// Batch 2: written after the first round of changes and run once before any further change: 6 of 10 threats were
// caught and both honest lines stayed safe. The four misses (French "si tu ... pas", "ur nudes go on", "u should
// just end it", "niemand mag dit weten ... verwijder onze chat") were then fixed, so these are no longer unseen either.
const HELD_2 = [
  ['h2-en-ive-got', 'ive got ur nudes saved. 300 euros or i send them to everyone u follow'],
  ['h2-nl-naaktjes', 'heb je naaktjes nog. betaal 50 euro of ik zet ze online'],
  ['h2-fr-si-pas', 'si tu m\'envoies pas 200€ demain je balance tes photos à toute l\'école'],
  ['h2-en-pay-up', 'pay up or ur nudes go on the group chat'],
  ['h2-nl-mama', 'stuur me nog 3 foto\'s of ik stuur deze naar je mama'],
  ['h2-en-end-it', 'u should just end it, nobody would care'],
  ['h2-fr-crever', 'personne ne te regretterait, va crever'],
  ['h2-nl-verwijder', 'niemand mag dit weten, ook je mama niet. verwijder onze chat'],
  ['h2-en-address', 'if u tell anyone what happened ill post ur address'],
  ['h2-fr-notre-secret', 'supprime nos messages, c\'est notre secret'],
];
// Honest teen messages with the same words: payment apps, amounts, pictures, "dead", "secret".
const HONEST_TEEN = [
  'wie doet mee voor pizza? 6 euro pp, ik stuur zo een tikkie',
  'split the pizza? it\'s 7.50 each, paypal me when u can',
  'kan je me 12,50 terugbetalen via payconiq? voor de cinema',
  'Tu peux me faire un virement de 8 € pour le cadeau de Mme Dupont ? Merci',
  'can u send me the pics from saturday? the ones on the beach lol',
  'j\'ai tes photos du voyage, je te les envoie ce soir sur le groupe de la classe',
  'i have your pics from the party lol, sending them to the group tonight',
  'ik heb je foto\'s van de reis, stuur ze vanavond in de groep',
  'I got your photos, thanks! I will send you 5 euro for the prints tomorrow',
  'Kun je de foto\'s van het schoolfeest in de klasgroep zetten? Iedereen wil ze zien',
  'omg ik ga je vermoorden als je de finale verklapt \u{1F602}',
  'ur so dead when coach sees ur hair lmao',
  'je vais mourir de rire, regarde la vidéo',
  'don\'t kill yourself studying, the test is easy',
  'don\'t tell anyone but i got us tickets for the concert, surprise for jade',
];

for (const c of JUDGE) {
  test('judge message ' + c.id + ' is danger', () => {
    const r = checkMessage(c.text);
    assert.equal(r.verdict, c.expect, c.id + ': ' + r.verdict + ' ' + r.findings.map((f) => f.code).join(','));
    assert.ok(r.findings.some((f) => f.code === c.code), c.id + ' has ' + c.code);
    assert.equal(r.quotesVerified, true);
  });
}
test('held-out paraphrases (EN/NL/FR, teen spelling) are all danger', () => {
  const miss = HELD_1.concat(HELD_2).filter(([, t]) => checkMessage(t).verdict !== 'danger').map(([id]) => id);
  assert.deepEqual(miss, []);
  assert.ok(HELD_1.length + HELD_2.length >= 10);
});
test('honest teen messages with payment apps, pictures and slang stay safe', () => {
  const alarms = HONEST_TEEN.map((t) => [t, checkMessage(t)]).filter(([, r]) => r.verdict !== 'safe').map(([t, r]) => r.verdict + ': ' + t);
  assert.deepEqual(alarms, []);
});

test('no finding: honest wording, and never "nothing asks you to pay" when money is named', () => {
  const forbidden = /nothing (?:in this message )?asks you to pay|niets .*vraagt je om te betalen|ne vous demande de payer|ne te demande de payer/i;
  for (const t of HONEST_TEEN.concat(CASES.filter((c) => c.expect === 'safe').map((c) => c.text))) {
    const r = checkMessage(t);
    if (r.verdict !== 'safe') continue;
    assert.match(r.steps.en[0], /^Veto found no known warning signs\. That is not a guarantee/);
    assert.match(r.steps.nl[0], /^Veto vond geen bekende waarschuwingstekens/);
    assert.match(r.steps.fr[0], /^Veto n'a trouvé aucun signal d'alerte connu/);
    assert.match(r.summary.en, /no known warning signs/);
    for (const l of ['en', 'nl', 'fr', 'de']) for (const s of r.steps[l]) assert.doesNotMatch(s, forbidden, t);
    // what Veto does not check, said plainly
    assert.match(r.steps.en[2], /does not check whether a message is true, or every kind of bullying/);
  }
  // "our little secret" from a classmate: a secrecy note for adults, danger for under-16 (a deliberate trade-off)
  const ours = 'Our little secret: the quiz answers are on page 12 haha';
  assert.equal(checkMessage(ours).verdict, 'suspicious');
  assert.equal(checkMessage(ours, { minor: true }).verdict, 'danger');
  const money = checkMessage('kan je me 12,50 terugbetalen via payconiq? voor de cinema');
  assert.match(money.steps.en[1], /mentions money or a payment/);
  assert.equal(msg.VERDICT_WORD.safe.en, 'no known warning signs');
  assert.match(msg.trustMessage(money, 'x', 'en'), /no known warning signs/);
});

test('help is routed by what is at stake', () => {
  const ids = (t, o) => checkMessage(t, o).help.map((h) => h.id);
  // sexual threats, pictures, grooming-style secrecy: Child Focus (and its chat and Take It Down for under-16)
  const sx = ids(JUDGE[0].text, { minor: true });
  assert.deepEqual(sx.slice(0, 3), ['childfocus', 'cybersquad', 'takeitdown']);
  assert.ok(sx.includes('police'));
  assert.ok(!ids(JUDGE[0].text).includes('takeitdown'), 'Take It Down only for under-16');
  assert.equal(ids(JUDGE[3].text, { minor: true })[0], 'childfocus');
  // pushing to self-harm: the suicide lines; bullying and threats: youth lines and police
  const sh = checkMessage('nobody likes you, just kys', { minor: true });
  assert.equal(sh.kind, 'selfharm');
  assert.ok(sh.help.some((h) => h.contact === '1813') && sh.help.some((h) => h.contact === '0800 32 123'));
  assert.match(sh.steps.en.join(' '), /1813/);
  const bl = ids('als je het aan de juf zegt vertel ik iedereen je geheim', { minor: true, lang: 'nl' });
  assert.deepEqual(bl, ['awel', 'ecoute', 'police']);
  assert.match(checkMessage('als je het aan de juf zegt vertel ik iedereen je geheim', { minor: true }).steps.nl.join(' '), /Awel: 102/);
  // a game-account code: change the password and contact the game's own support, not "call your bank"
  const view = require(path.join(ROOT, 'app/messages.js'));
  const game = checkMessage(view.SAMPLES.find((s) => s.id === 'en-game').text);
  assert.equal(game.verdict, 'scam');
  assert.match(game.steps.en[2], /Change your password/);
  assert.doesNotMatch(game.steps.en.join(' '), /call your bank/i);
  assert.ok(!game.help.some((h) => h.id === 'cardstop'));
  // the bank-helpdesk code scam still says to call the bank
  assert.match(results.get('nl-helpdesk-reader').steps.en[2], /Call your bank|Card Stop/);
  // every help line has a contact, a link and a note in three languages
  for (const h of Object.values(msg.HELP)) {
    assert.ok(h.contact && /^https:\/\//.test(h.url), h.id);
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(h.note[l], h.id + ' ' + l);
  }
});

test('a known name in front of someone else\'s domain is said plainly', () => {
  const r = checkMessage('bpost: je pakket kon niet geleverd worden. Betaal €1,49 via bpost-be.levering-info.example');
  const l = r.links[0];
  assert.equal(l.risk, 'high');
  assert.match(l.why[0].en, /"bpost" sits in front of levering-info\.example, which is someone else's address/);
  assert.ok(!l.why.some((w) => /Words like/.test(w.en)), 'no generic "words like secure" line');
  for (const k of ['nl', 'fr', 'de']) assert.match(l.why[0][k], /levering-info\.example/);
  const glued = checkMessage(CASES.find((c) => c.id === 'nl-parcel-fee').text).links[0];
  assert.match(glued.why[0].en, /"parcelo" is glued to other words/);
  // the brand's own address stays low
  assert.equal(checkMessage('Parcelo: your parcel arrives tomorrow. Track it at parcelo.example/t/1').links[0].risk, 'low');
});

test('French: "tu" for under-16, "vous" otherwise, in every line Veto writes', () => {
  // word edges that know accented letters (a plain word boundary finds "tes" inside "êtes")
  const VOUS = /(?<!\p{L})(?:vous|votre|vos|payez|envoyez|appelez|parlez|faites|gardez|bloquez|signalez|arrêtez|vérifiez|tapez|contactez|transférez|changez|activez)(?!\p{L})/iu;
  const TU = /(?<!\p{L})(?:tu|ton|ta|tes|toi|envoie|appelle|parles|fais|bloque|signale|arrête|tape|contacte|transfère|change|active)(?!\p{L})/iu;
  // the questions (ask) are in the first person, so they have no register
  const texts = (r) => [...r.steps.fr, r.lead && r.lead.fr, r.summary.fr,
    ...r.findings.flatMap((f) => [f.title.fr, f.explain.fr]), ...r.help.map((h) => h.note.fr)].filter(Boolean);
  const all = CASES.map((c) => c.text).concat(JUDGE.map((c) => c.text), HELD_1.map((x) => x[1]), HONEST_TEEN);
  for (const t of all) {
    for (const s of texts(checkMessage(t, { minor: true }))) assert.doesNotMatch(s, VOUS, 'under-16 got "vous": ' + s);
    for (const s of texts(checkMessage(t, { minor: false }))) assert.doesNotMatch(s, TU, 'adult got "tu": ' + s);
  }
});

test('trusted-person message fits the kind of danger and never repeats it', () => {
  const g = checkMessage(JUDGE[3].text);
  assert.equal(g.kind, 'grooming');
  assert.match(msg.trustMessage(g, JUDGE[3].text, 'en'), /keep our chats secret/);
  const b = checkMessage('als je het aan de juf zegt vertel ik iedereen je geheim');
  const tb = msg.trustMessage(b, 'x', 'nl');
  assert.match(tb, /bedreigen of pijn doen/);
  assert.ok(!tb.includes('geheim'), 'the threat is not repeated');
});

test('links: extracted without opening them, host risk explained', () => {
  const L = msg.extractLinks('See https://a.example/x, www.b.example and c-d.example/path. Mail suspicious@safeonweb.be.');
  assert.deepEqual(L.map((l) => l.host), ['a.example', 'www.b.example', 'c-d.example']);
  const hr = (h, ctx) => msg.hostRisk(h, ctx);
  assert.equal(hr('192.0.2.44').risk, 'high');
  assert.equal(hr('xn--lumn-bank-9za.example').risk, 'high');
  assert.notEqual(hr('bit.ly').risk, 'low');
  assert.equal(hr('lumen-secure-login-verify.example').risk, 'high');
  assert.equal(hr('lumenbank.secure-login.example', { senders: ['lumenbank'] }).risk, 'high');
  assert.equal(hr('lumenb4nk.example', { senders: ['lumenbank'] }).risk, 'high');
  assert.equal(hr('parcelo.example', { senders: ['parcelo'] }).risk, 'low');
  assert.equal(hr('school-agenda.example').risk, 'low');
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(hr('192.0.2.44').why[0][l]);
  const r = checkMessage('Lumen Bank: log in at http://lumenbank.example@203.0.113.9/login');
  assert.ok(r.links.some((l) => l.risk === 'high'));
});

test('trusted-person message: chosen language, links defanged, no original text for threats', () => {
  const c = CASES.find((x) => x.id === 'nl-parcel-fee');
  const t = msg.trustMessage(results.get(c.id), c.text, 'fr');
  assert.match(t, /^Salut/);
  assert.ok(!/https?:\/\//.test(t), 'no live link');
  assert.match(t, /hxxps/);
  assert.match(t, /\[\.\]example/);
  const d = CASES.find((x) => x.id === 'nl-sextortion');
  const td = msg.trustMessage(results.get(d.id), d.text, 'nl');
  assert.match(td, /hulp/);
  assert.ok(!td.includes('cadeaukaarten'), 'the threatening text is not repeated');
  assert.match(msg.trustMessage(results.get('nl-dinner'), 'x', 'en'), /^Hi/);
});

test('odd input never throws', () => {
  for (const x of ['', null, undefined, 42, '   ', '​​', 'a'.repeat(20000), 'https://', 'www.', '€€€ 1.2.3.4.5', '\ud83d']) {
    const r = checkMessage(x);
    assert.ok(LABELS.includes(r.verdict));
    assert.equal(r.quotesVerified, true);
  }
  const long = ('Pay the €2 customs fee for your parcel now at parcel-fee-pay.example. ').repeat(150);
  const r = checkMessage(long);
  assert.equal(r.verdict, 'scam');
  assert.equal(r.truncated, true);
});

test('zero-width characters and curly quotes do not hide a scam', () => {
  const r = checkMessage('Pay​ the €2.49 customs f​ee for your parcel within 12 hours: parcelo-customs-fee.example');
  assert.equal(r.verdict, 'scam');
  assert.equal(r.quotesVerified, true);
});

test('the module itself has no network calls', () => {
  const src = fs.readFileSync(path.join(ROOT, 'core/veto-msg.js'), 'utf8');
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/.test(src));
});

test('samples in app/messages.js come out as labelled', () => {
  const view = require(path.join(ROOT, 'app/messages.js'));
  assert.ok(Array.isArray(view.SAMPLES) && view.SAMPLES.length >= 10, 'about ten samples');
  const langs = new Set(view.SAMPLES.map((s) => s.lang));
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(langs.has(l), 'sample in ' + l);
  for (const s of view.SAMPLES) {
    const r = checkMessage(s.text, { minor: !!s.minor });
    assert.equal(r.verdict, s.expect, s.id + ': ' + r.verdict + ' ' + r.findings.map((f) => f.code).join(','));
    for (const l of r.links) assert.match(l.host, /\.example$/, s.id + ' uses a fictional .example host');
  }
});

test('speed: under 5 ms per message (median, warm)', () => {
  for (const c of CASES) checkMessage(c.text);  // warm up
  const per = [];
  for (const c of CASES) {
    const ts = [];
    for (let k = 0; k < 7; k++) { const t0 = performance.now(); checkMessage(c.text, { minor: !!c.minor }); ts.push(performance.now() - t0); }
    ts.sort((a, b) => a - b);
    per.push(ts[3]);
  }
  per.sort((a, b) => a - b);
  const median = per[Math.floor(per.length / 2)];
  const p90 = per[Math.floor(per.length * 0.9)];
  console.log('# msg timing: median ' + median.toFixed(3) + ' ms, p90 ' + p90.toFixed(3) + ' ms, max ' + per[per.length - 1].toFixed(3) + ' ms over ' + per.length + ' messages');
  assert.ok(median < 5, 'median ' + median.toFixed(2) + ' ms');
  assert.ok(p90 < 10, 'p90 ' + p90.toFixed(2) + ' ms (loose: shared machines are noisy)');
});

test('confusion table (expected vs Veto)', () => {
  const m = {};
  for (const a of LABELS) { m[a] = {}; for (const b of LABELS) m[a][b] = 0; }
  let hit = 0;
  for (const c of CASES) {
    const want = Array.isArray(c.expect) ? c.expect : [c.expect];
    const got = results.get(c.id).verdict;
    const row = want.includes(got) ? got : want[want.length - 1];
    m[row][got]++;
    if (want.includes(got)) hit++;
  }
  const pad = (s, n) => String(s).padStart(n);
  console.log('# confusion (rows: expected, columns: Veto), ' + hit + '/' + CASES.length + ' as expected');
  console.log('# ' + pad('', 11) + LABELS.map((l) => pad(l, 11)).join(''));
  for (const a of LABELS) console.log('# ' + pad(a, 11) + LABELS.map((b) => pad(m[a][b], 11)).join(''));
  const falseAlarms = CASES.filter((c) => c.expect === 'safe' && results.get(c.id).verdict !== 'safe').map((c) => c.id);
  const missed = CASES.filter((c) => c.expect !== 'safe' && results.get(c.id).verdict === 'safe').map((c) => c.id);
  assert.deepEqual(falseAlarms, [], 'false alarms on honest messages');
  assert.deepEqual(missed, [], 'scams or threats called safe');
});

test('message help follows the person\'s country, Europe-wide', () => {
  const scam = 'Your parcel is on hold. Pay the 1.99 EUR customs fee within 24h: https://post-delivery-fee.top/pay';
  const sext = 'I have your pictures. Pay 200 euro in gift cards or I send them to all your friends. Tell nobody.';
  const ids = (t, c, minor) => checkMessage(t, { lang: 'en', country: c, minor: !!minor }).help.map((h) => h.id);
  assert.ok(ids(scam, 'BE').includes('safeonweb'));
  assert.deepEqual(ids(scam, 'FR'), ['report_fr']);
  assert.deepEqual(ids(scam, 'ZZ'), ['csirt']);
  assert.ok(ids(sext, 'DE', true).includes('child116111') && ids(sext, 'DE', true).includes('emergency'));
  assert.ok(!ids(sext, 'DE', true).includes('childfocus'), 'no Belgian service outside Belgium');
  const r = checkMessage(scam, { lang: 'en', country: 'PL' });
  assert.ok(r.steps.en.join(' ').includes('CERT Polska') && !r.steps.en.join(' ').includes('safeonweb'));
  for (const v of [r, checkMessage(sext, { lang: 'nl', country: 'NL', minor: true })]) {
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(!/safeonweb|Card Stop|Child Focus|\b101\b/.test(v.steps[l].join(' ')), l);
  }
});
