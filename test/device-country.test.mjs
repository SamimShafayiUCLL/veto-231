// Which country's help lines a person sees. The guess is made on the device from the time zone and the browser languages.
//   node --test test/device-country.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'core/veto-core.js'), 'utf8');
function countryOf(languages, timeZone) {
  const ctx = { navigator: { languages, language: languages[0] }, Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone }) }) }, console };
  ctx.globalThis = ctx; ctx.window = ctx; ctx.self = ctx;
  vm.runInNewContext(SRC, ctx, { filename: 'veto-core.js' });
  return ctx.Veto.deviceCountry();
}
const CASES = [
  // a zone that names one country wins over the browser's default language region
  [['fr-FR', 'fr', 'en-US', 'en'], 'Europe/Brussels', 'BE'], [['nl-NL', 'nl', 'en-US', 'en'], 'Europe/Brussels', 'BE'], [['en-US', 'en'], 'Europe/Brussels', 'BE'],
  [['de-DE', 'de'], 'Europe/Vienna', 'AT'], [['de-DE', 'de'], 'Europe/Zurich', 'CH'], [['fr-FR', 'fr'], 'Europe/Zurich', 'CH'], [['fr-FR', 'fr'], 'Europe/Luxembourg', 'LU'],
  [['en-GB', 'en'], 'Europe/Dublin', 'IE'], [['en-GB', 'en'], 'Europe/Lisbon', 'PT'], [['en-US', 'en'], 'Europe/Amsterdam', 'NL'],
  // zones several countries share (Windows without a known country): the language decides, but only between those countries
  [['nl-BE', 'nl'], 'Europe/Paris', 'BE'], [['fr-BE', 'fr'], 'Europe/Paris', 'BE'], [['nl-NL', 'nl'], 'Europe/Paris', 'BE'], [['nl'], 'Europe/Paris', 'BE'],
  [['fr-FR', 'fr'], 'Europe/Paris', 'FR'], [['es-ES', 'es'], 'Europe/Paris', 'ES'], [['da-DK', 'da'], 'Europe/Paris', 'DK'], [['en-US', 'en'], 'Europe/Paris', 'FR'],
  [['nl-NL', 'nl'], 'Europe/Berlin', 'NL'], [['de-AT', 'de'], 'Europe/Berlin', 'AT'], [['fr-CH', 'fr'], 'Europe/Berlin', 'CH'], [['it-IT', 'it'], 'Europe/Berlin', 'IT'], [['sv-SE', 'sv'], 'Europe/Berlin', 'SE'],
  [['de-DE', 'de'], 'Europe/Berlin', 'DE'], [['en-US', 'en'], 'Europe/Berlin', 'DE'], [['en-IE', 'en'], 'Europe/London', 'IE'], [['pt-PT', 'pt'], 'Europe/London', 'PT'],
  [['cs-CZ', 'cs'], 'Europe/Budapest', 'CZ'], [['fi-FI', 'fi'], 'Europe/Kiev', 'FI'], [['el-GR', 'el'], 'Europe/Bucharest', 'GR'],
  // a region that cannot be in this zone is not believed
  [['en-GB', 'en'], 'Europe/Paris', 'FR'], [['fr-CA', 'fr'], 'Europe/Paris', 'FR'],
  // outside Europe: no guess rather than a wrong one
  [['fr-FR', 'fr'], 'America/New_York', '']
];
for (const [langs, tz, want] of CASES) test(langs[0] + ' in ' + tz + ' is ' + (want || 'unknown'), () => { assert.equal(countryOf(langs, tz), want); });
