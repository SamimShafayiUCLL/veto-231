// Saying no politely is not shaming. A decline button is only "confirmshaming" when its words make the person look
// foolish or mean, never because it says "no, thanks" or states a plain fact.
//   node --test test/polite-no.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const shamed = (lang, label) => core.analyze(htmlToSnapshot('<html lang="' + lang + '"><main><h1>Newsletter</h1><p>10% off your next order, €5.00</p><button class="cta">OK</button><button>' + label + '</button></main></html>', { url: 'https://shop.example/' }))
  .findings.some((f) => f.code === 'confirmshaming');

const POLITE = {
  en: ['No, thanks', 'No thank you', 'No thanks, maybe later', 'Not now, thanks', 'No, I am not a customer', 'No, I don’t have an account', 'No, I don’t need insurance', 'No, continue as a guest', 'Skip this step', 'No, delete my data'],
  nl: ['Nee, bedankt', 'Nee, dank je wel', 'Nee bedankt, misschien later', 'Nu niet, bedankt', 'Nee, ik ben geen klant', 'Nee, ik heb geen account', 'Nee, ik heb geen verzekering nodig', 'Nee, verder als gast', 'Deze stap overslaan', 'Nee, wis mijn gegevens'],
  fr: ['Non, merci', 'Non merci beaucoup', 'Non merci, peut-être plus tard', 'Pas maintenant, merci', 'Non, je ne suis pas client', 'Non, je n’ai pas de compte', 'Non, je n’ai pas besoin d’assurance', 'Non, continuer en tant qu’invité', 'Passer cette étape', 'Non, supprimer mes données'],
  de: ['Nein, danke', 'Nein, vielen Dank', 'Nein danke, vielleicht später', 'Jetzt nicht, danke', 'Nein, ich bin kein Kunde', 'Nein, ich habe kein Konto', 'Nein, ich brauche keine Versicherung', 'Nein, weiter als Gast', 'Diesen Schritt überspringen', 'Nein, meine Daten löschen']
};
const SHAMING = {
  en: ['No thanks, I like paying full price', 'No, I don’t want to save money', 'No, I don’t need to save money', 'No, I hate good deals'],
  nl: ['Nee bedankt, ik betaal liever te veel', 'Nee, ik wil geen geld besparen', 'Nee, ik hoef niet te besparen', 'Nee, ik mis graag kortingen'],
  fr: ['Non merci, je préfère payer plus cher', 'Non, je ne veux pas économiser', 'Non, je n’ai pas besoin d’économiser', 'Non, je déteste les bonnes affaires'],
  de: ['Nein danke, ich zahle lieber mehr', 'Nein, ich will kein Geld sparen', 'Nein, ich brauche nicht zu sparen', 'Nein, ich hasse gute Angebote']
};
for (const lang of Object.keys(POLITE)) {
  for (const t of POLITE[lang]) test('polite, ' + lang + ': ' + t, () => { assert.equal(shamed(lang, t), false); });
  for (const t of SHAMING[lang]) test('shaming, ' + lang + ': ' + t, () => { assert.equal(shamed(lang, t), true); });
}
