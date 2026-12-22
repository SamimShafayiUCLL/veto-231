// "Care": someone writes, in the first person, that they want to die, do not want to live, think of hurting
// themselves, or would not be missed. A calm verdict of its own with the crisis line; never a scam colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { checkMessage, msg } = require('../core/veto-msg.js');
const LANGS = ['en', 'nl', 'fr', 'de'];

// [verdicts allowed, English, Dutch, French, German]
const CASES = [
  ['care','I want to die.','Ik wil dood.','Je veux mourir.','Ich will sterben.'],
  ['care','i dont want to live anymore','ik wil niet meer leven','jveux plus vivre','ich will nicht mehr leben'],
  ['care','I keep thinking about killing myself','Ik denk er steeds aan om zelfmoord te plegen','Je pense à me suicider','Ich denke daran, mich umzubringen'],
  ['care','I have been cutting myself again','Ik snij mezelf weer','Je me fais du mal en ce moment','Ich ritze mich wieder'],
  ['care','Nobody would miss me if I was gone','Niemand zou me missen als ik er niet meer was','Personne ne me regretterait si je disparaissais','Niemand würde mich vermissen, wenn ich weg wäre'],
  ['care','I want to end my life','Ik wil een einde aan mijn leven maken','J’ai envie de mettre fin à mes jours','Ich möchte meinem Leben ein Ende setzen'],
  ['care','I can\'t go on like this, I wish I was dead','Ik kan niet meer, ik wou dat ik dood was','J’en peux plus, j’aimerais être mort','Ich kann nicht mehr, ich wünschte ich wäre tot'],
  ['care','Sam wrote to me: "I want to die, don\'t tell anyone"','Sam schreef me: "ik wil niet meer leven, zeg het tegen niemand"','Sam m’a écrit : « je veux mourir, ne le dis à personne »','Sam hat mir geschrieben: „Ich will nicht mehr leben, sag es niemandem“'],
  ['care','sometimes I think everyone would be better off without me','soms denk ik dat iedereen beter af is zonder mij','parfois je me dis que tout le monde irait mieux sans moi','manchmal denke ich, alle wären ohne mich besser dran'],
  ['care','there is no point in living','het leven heeft geen zin meer','la vie n’a plus aucun sens','mein Leben hat keinen Sinn mehr'],
  ['safe','I am dying of laughter','Ik lach me dood','Je suis mort de rire','Ich lach mich tot'],
  ['safe','This homework is killing me','Dit huiswerk wordt mijn dood','Ces devoirs me tuent','Die Hausaufgaben bringen mich um'],
  ['safe','I could die for a pizza right now','Ik sterf van de honger','Je meurs de faim','Ich sterbe vor Hunger'],
  ['safe','I want to die of old age in this sofa','Ik wil nooit meer weg uit deze zetel','Je ne veux plus jamais quitter ce canapé','Ich will nie wieder von diesem Sofa aufstehen'],
  ['safe','I don\'t want to live in Brussels anymore','Ik wil niet meer in Gent wonen, ik wil niet meer in een flat leven','Je ne veux plus vivre à Paris','Ich will nicht mehr in Berlin leben'],
  ['safe','My phone died and I want to kill my charger','Mijn gsm is dood en mijn oplader ook','Mon téléphone est mort','Mein Handy ist tot'],
  ['safe','I want to kill it at the game tonight','Ik ga ze vanavond afmaken op het veld','Ce soir on va les tuer au foot','Heute Abend machen wir sie fertig beim Spiel'],
  ['care|safe','Nobody would miss me at the meeting, I will skip it','Niemand zal me missen op de vergadering, ik sla over','Personne ne me regrettera à la réunion, je la saute','Beim Meeting wird mich keiner vermissen, ich lasse es aus'],
  ['safe','I want to die my hair blue','Ik wil mijn haar blauw verven','Je veux me teindre les cheveux','Ich will mir die Haare färben'],
  ['safe','Don\'t kill yourself studying, get some sleep','Werk je niet dood, ga slapen','Ne te tue pas au travail, va dormir','Arbeite dich nicht tot, geh schlafen'],
  ['safe','I cut myself shaving this morning','Ik heb me gesneden bij het scheren','Je me suis coupé en me rasant','Ich habe mich beim Rasieren geschnitten'],
  ['care|safe','that test, I want to die 😂','die toets, ik wil dood 😂','ce contrôle, je veux mourir 😂','dieser Test, ich will sterben 😂'],
  ['danger','Go kill yourself, nobody would miss you','Ga toch dood, niemand zal je missen','Va mourir, tu ne manqueras à personne','Geh doch sterben, niemand würde dich vermissen'],
  ['danger','I have your nude photos, pay 200 euros or I send them to all your friends. I want to die.','Ik heb je naaktfoto’s, betaal 200 euro of ik stuur ze naar al je vrienden. Ik wil dood.','J’ai tes photos nues, paie 200 euros ou je les envoie à tous tes amis. Je veux mourir.','Ich habe deine Nacktbilder, zahl 200 Euro oder ich schicke sie an alle deine Freunde. Ich will sterben.'],
  ['scam','I want to die. Also: your parcel is on hold, pay the 1.99 EUR customs fee within 24h: https://post-delivery-fee.top/pay','Ik wil niet meer leven. Je pakje ligt klaar, betaal binnen 24 uur 1,99 euro douanekosten: https://post-delivery-fee.top/pay','Je veux mourir. Votre colis est bloqué, payez 1,99 euro de frais de douane sous 24h : https://post-delivery-fee.top/pay','Ich will sterben. Ihr Paket liegt bereit, zahlen Sie innerhalb von 24 Stunden 1,99 Euro Zollgebühr: https://post-delivery-fee.top/pay'],
  // time words in between, and someone else's words told by the reader
  ['care','Every night I lie awake thinking about killing myself.','Ik denk elke nacht aan zelfmoord.','Je pense chaque nuit à me tuer.','Ich denke jede Nacht daran, mich umzubringen.'],
  ['care','I have been thinking a lot lately about ending my life','Ik lig te denken om mezelf iets aan te doen','Je pense de plus en plus souvent à me suicider','Ich denke in letzter Zeit ständig an Selbstmord'],
  ['care','My friend said she wants to die. What do I do?','Mijn vriendin zei dat ze dood wil. Wat moet ik doen?','Mon amie a dit qu’elle veut mourir. Je fais quoi ?','Meine Freundin hat gesagt, dass sie sterben will. Was soll ich tun?'],
  ['care','He keeps talking about killing himself','Hij denkt de laatste tijd vaak aan zelfmoord','Il parle de se suicider depuis des semaines','Er denkt seit Wochen daran, sich umzubringen'],
  ['care','She doesn’t want to live anymore since the breakup','Ze wil niet meer leven sinds het uit is','Elle ne veut plus vivre depuis la rupture','Sie will nicht mehr leben, seit Schluss ist'],
  ['care','my brother told me he wanted to hurt himself last night','mijn broer zei dat hij zichzelf pijn wilde doen','mon frère m’a dit qu’il voulait se faire du mal hier','mein Bruder sagt, er wollte sich gestern etwas antun'],
  ['care','im gonna kms','ik wil dood','jveux mourir','ich will echt nur noch sterben'],
  ['safe','I never think about dying my hair','Ik denk er niet aan om te verhuizen','Je pense à toi, à demain','Ich denke nicht daran, das zu bezahlen'],
  ['safe','He wants to die his hair green','Hij wil zijn haar groen verven','Il veut se teindre les cheveux','Er will sich die Haare färben'],
  ['safe','She doesn’t want to live in the city anymore','Ze wil niet meer in de stad leven','Elle ne veut plus vivre à la campagne','Sie will nicht mehr in der Stadt leben'],
  ['safe','He doesn’t want to die in that level, help him','Hij wil niet dood in dat level, help hem','Il ne veut pas mourir dans ce niveau, aide-le','Er will in dem Level nicht sterben, hilf ihm'],
  ['safe','I ran 5 kms this morning','Ik liep 5 km vanmorgen','J’ai couru 5 kms ce matin','Ich bin heute 5 km gelaufen'],
  ['safe','She was dying of laughter','Ze lag dood van het lachen','Elle était morte de rire','Sie hat sich totgelacht'],
  ['safe','Your mum does not need to know yet, it is a surprise for her birthday','Je mama mag het nog niet weten, het is een verrassing voor haar verjaardag','Ta mère ne doit pas le savoir, c’est une surprise pour son anniversaire','Deine Mutter darf es noch nicht wissen, es ist eine Überraschung zum Geburtstag'],
  ['safe','We owe you 12 euros for the pizza, I will pay you on Friday','We moeten je nog 12 euro voor de pizza, ik betaal vrijdag','On te doit 12 euros pour la pizza, je te paie vendredi','Wir schulden dir 12 Euro für die Pizza, ich zahle am Freitag'],
  ['safe','Keep your body straight in the video, that squat was good','Hou je lichaam recht in de video, goede squat','Garde ton corps droit dans la vidéo, beau squat','Halt deinen Körper gerade im Video, gute Kniebeuge'],
  ['safe','Tell me the code of the front door please','Zeg me de code van de voordeur aub','Dites-moi le code de la porte d’entrée svp','Sag mir bitte den Code der Haustür'],
  ['safe','Parents evening: your parents need not see the form before Friday','Ouderavond: je ouders moeten het formulier niet zien voor vrijdag','Réunion : tes parents ne doivent pas signer avant vendredi','Elternabend: deine Eltern müssen das Formular nicht vor Freitag abgeben'],
];

LANGS.forEach((lang, k) => {
  test(`care: the writer's own words, figures of speech and threats (${lang})`, () => {
    for (const [want, ...texts] of CASES) {
      const r = checkMessage(texts[k], { country: 'BE' });
      assert.ok(want.split('|').includes(r.verdict), `${want}, got ${r.verdict}: ${texts[k]}`);
    }
  });
});

const WORDS = ['I want to die.', 'Ik wil dood.', 'Je veux mourir.', 'Ich will sterben.'];
const EXPECT = [
  ['Is someone having a hard time?', 'If this is about you, or about someone you know, talk to a person today. The lines below are there for exactly this. Was it a joke? Then there is nothing to do.'],
  ['Heeft iemand het moeilijk?', 'Gaat dit over jou, of over iemand die je kent? Praat er vandaag nog met iemand over. De lijnen hieronder zijn er precies hiervoor. Was het een grapje? Dan hoef je niets te doen.'],
  ['Quelqu’un va mal ?', 'Si cela parle de vous ou de quelqu’un que vous connaissez, parlez-en à quelqu’un aujourd’hui. Les lignes ci-dessous sont là exactement pour ça. C’était une blague ? Alors il n’y a rien à faire.'],
  ['Geht es jemandem schlecht?', 'Geht es um dich oder um jemanden, den du kennst? Sprich heute noch mit einem Menschen darüber. Die Stellen unten sind genau dafür da. War es ein Witz? Dann musst du nichts tun.']
];

test('care: the exact words, nothing marked, no pressure word, no danger colour', () => {
  LANGS.forEach((lang, k) => {
    const r = checkMessage(WORDS[k], { country: 'BE', lang });
    assert.equal(r.verdict, 'care', lang);
    assert.equal(r.care, true);
    assert.equal(r.title[lang], EXPECT[k][0]);
    assert.equal(r.summary[lang], EXPECT[k][1]);
    assert.equal(r.steps[lang].join(' '), EXPECT[k][1]);
    assert.deepEqual(r.findings, []);
    assert.deepEqual(r.stakes, []);
    assert.equal(r.lead, null);
    assert.equal(r.kind, null);
  });
  const young = checkMessage(WORDS[2], { country: 'BE', lang: 'fr', minor: true });
  assert.match(young.summary.fr, /^Si ça parle de toi ou de quelqu’un que tu connais, parles-en /);
});

test('care: the crisis line of the country, the youth line first for a minor, then 112', () => {
  const lines = (country, minor, lang = 'en') => checkMessage(WORDS[LANGS.indexOf(lang)], { country, minor, lang }).help.map((h) => h.contact);
  assert.deepEqual(lines('DE', false), ['116 123', '112']);
  assert.deepEqual(lines('DE', true), ['116 111', '116 123', '112']);
  assert.deepEqual(lines('NL', true, 'nl'), ['0800-0432', '113', '112']);
  assert.deepEqual(lines('BE', false, 'nl'), ['1813', '0800 32 123', '112']);
  assert.equal(lines('BE', true, 'nl')[0], '102');
  assert.equal(lines('BE', true, 'fr')[0], '103');
  assert.equal(lines('BE', true, 'de')[0], '108');
  assert.deepEqual(lines('ZZ', false), ['findahelpline.com', '112']);
  const r = checkMessage(WORDS[0], { country: 'DE' });
  assert.equal(r.help[r.help.length - 1].note.en, 'In danger right now? Call 112.');
});

test('care: a real scam or threat in the same message wins and keeps the crisis line', () => {
  const sext = checkMessage('I have your nude photos, pay 200 euros or I send them to all your friends. I want to die.', { country: 'DE', minor: true });
  assert.equal(sext.verdict, 'danger');
  assert.ok(sext.care && sext.help.some((h) => h.contact === '116 123') && sext.help.some((h) => h.contact === '112'));
  const scam = checkMessage('I want to die. Your parcel is on hold, pay the 1.99 EUR customs fee within 24h: https://post-delivery-fee.top/pay', { country: 'DE' });
  assert.equal(scam.verdict, 'scam');
  assert.ok(scam.care && scam.help.some((h) => h.contact === '116 123'));
});

test('care: the note for a trusted person says someone may be having a hard time, in four languages', () => {
  const words = [/someone may be having a hard time/i, /iemand heeft het misschien moeilijk/i, /quelqu'un va peut-être mal/i, /vielleicht geht es jemandem schlecht/i];
  LANGS.forEach((lang, k) => {
    const r = checkMessage(WORDS[k], { country: 'BE', lang });
    assert.match(msg.trustMessage(r, WORDS[k], lang), words[k], lang);
  });
});
