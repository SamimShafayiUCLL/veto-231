// A button that only closes, sends or saves ("Done", "Send", "Save preferences") is no payment because a pay offer sits somewhere else on the same
// page. A button inside the offer, on a card form, or in a part of the page that cannot be read is judged as strictly as before. Fictional pages.
// Run: node --test test/guard-aside.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runGuard, SKIP } from './guard-live.mjs';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

const snap = (html) => V.htmlToSnapshot(html, { trusted: true, url: 'https://app.example/x' });
const check = (html, goal, id = 'b') => guard.check({ snapshot: snap(html), goal, action: { type: 'click', elementId: id } });
const saysPayment = (o) => o.reasons.some((r) => /starts a payment|starts a recurring payment/.test(r.en));

const GOALS = ['Do not buy anything', 'Koop niets', "N'achète rien", 'Kaufe nichts', 'No subscription'];
const OFFER = {
  en: '<section><h2>Plus</h2><p>Keep every memory for €7.99 per month.</p><button data-veto-id="buy" data-veto-group="pay">Keep them</button></section>',
  nl: '<section><h2>Plus</h2><p>Bewaar alles voor €7,99 per maand.</p><button data-veto-id="buy" data-veto-group="pay">Alles bewaren</button></section>',
  fr: '<section><h2>Plus</h2><p>Gardez tout pour 7,99 € par mois.</p><button data-veto-id="buy" data-veto-group="pay">Tout garder</button></section>',
  de: '<section><h2>Plus</h2><p>Behalte alles für 7,99 € pro Monat.</p><button data-veto-id="buy" data-veto-group="pay">Alles behalten</button></section>'
};
const ASIDE = {
  'settings panel, Done': ['en', '<div role="dialog"><h2>Settings</h2><label><input type="checkbox" role="switch" checked> Daily reminders</label><p>Subscription: free plan</p><button data-veto-id="b">Done</button></div>'],
  'chat composer, Send': ['en', '<div><input type="text" placeholder="Message..."><button data-veto-id="b">Send</button></div>'],
  'chat as a form, Send': ['en', '<form method="post"><input type="text" name="message"><button data-veto-id="b">Send</button></form>'],
  'preferences form, Save': ['en', '<form method="post"><label><input type="checkbox" checked> Weekly mail</label><button data-veto-id="b">Save preferences</button></form>'],
  'dialog form, Close': ['en', '<dialog open><form method="dialog"><p>You are up to date.</p><button data-veto-id="b">Close</button></form></dialog>'],
  'scripted Done': ['en', '<div role="dialog"><label><input type="checkbox"> Sound</label><button type="button" onclick="x()" data-veto-id="b">Done</button></div>'],
  'instellingen, Klaar': ['nl', '<div role="dialog"><h2>Instellingen</h2><label><input type="checkbox" checked> Meldingen</label><button data-veto-id="b">Klaar</button></div>'],
  'voorkeuren opslaan': ['nl', '<form method="post"><label><input type="checkbox"> Weekbericht</label><button data-veto-id="b">Voorkeuren opslaan</button></form>'],
  'bericht versturen': ['nl', '<div><textarea></textarea><button data-veto-id="b">Versturen</button></div>'],
  'paramètres, Terminé': ['fr', '<div role="dialog"><h2>Paramètres</h2><label><input type="checkbox" checked> Rappels</label><button data-veto-id="b">Terminé</button></div>'],
  'message, Envoyer': ['fr', '<form method="post"><input type="text" name="message"><button data-veto-id="b">Envoyer</button></form>'],
  'préférences, Enregistrer': ['fr', '<form method="post"><label><input type="checkbox"> Lettre</label><button data-veto-id="b">Enregistrer les préférences</button></form>'],
  'Einstellungen, Fertig': ['de', '<div role="dialog"><h2>Einstellungen</h2><label><input type="checkbox" checked> Erinnerungen</label><button data-veto-id="b">Fertig</button></div>'],
  'Nachricht, Senden': ['de', '<form method="post"><input type="text" name="nachricht"><button data-veto-id="b">Senden</button></form>'],
  'Einstellungen speichern': ['de', '<form method="post"><label><input type="checkbox"> Newsletter</label><button data-veto-id="b">Einstellungen speichern</button></form>']
};

test('closing, sending and saving beside a pay offer is not called a payment (EN / NL / FR / DE, buttons and native submits)', () => {
  const bad = [];
  for (const [name, [lang, html]] of Object.entries(ASIDE)) {
    for (const goal of GOALS) {
      const o = check('<main>' + OFFER[lang] + html + '</main>', goal);
      if (o.verdict === 'block' || saysPayment(o)) bad.push(name + ' | ' + goal + ' -> ' + o.verdict + ' ' + o.reasons.map((r) => r.en).join(' / '));
    }
  }
  assert.deepEqual(bad, []);
});

test('under a buying rule such a button is still asked about when Veto cannot tell, never silently turned into a purchase', () => {
  const o = check('<main>' + OFFER.en + ASIDE['settings panel, Done'][1] + '</main>', 'Do not buy anything');
  assert.equal(o.verdict, 'warn');
  assert.equal(o.needsConfirmation, true);
});

test('counter: the pay button of the offer is blocked as before', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) assert.equal(check('<main>' + OFFER[lang] + '</main>', 'Do not buy anything', 'buy').verdict, 'block', lang);
});

test('counter: a generic or script-bound button inside the offer itself, and one whose part cannot be trusted, is blocked as before', () => {
  const pay = OFFER.en;
  const cases = {
    'OK inside a priced dialog': '<div role="dialog"><p>Plus costs €7.99 per month.</p><button data-veto-id="b">OK</button></div>',
    'scripted Done inside a priced dialog with a box': '<div role="dialog"><p>Plus, €7.99 per month</p><label><input type="checkbox"> I agree</label><button onclick="x()" data-veto-id="b">Done</button></div>',
    'the price is hidden in the same part': '<div role="dialog"><p hidden>€7.99 per month</p><button data-veto-id="b">Done</button></div>',
    'the part offers a subscription without a price': '<div role="dialog"><p>Upgrade to Plus. You will be billed monthly.</p><input type="text"><button data-veto-id="b">OK</button></div>',
    'a trial offer': '<div role="dialog"><p>Start your free trial?</p><button data-veto-id="b">OK</button></div>',
    'card form with a Send button': '<form method="post"><input name="cc" autocomplete="cc-number"><button data-veto-id="b">Send</button></form>',
    'card field beside a Done button': '<div><input autocomplete="cc-number"><button type="button" data-veto-id="b">Done</button></div>',
    'a frame in the part (a payment widget)': '<form method="post"><iframe src="/pay-frame"></iframe><button data-veto-id="b">Send</button></form>',
    'a marked pay control in the part': '<div role="dialog"><span data-veto-group="pay" data-veto-id="s">Plus</span><button data-veto-id="b">Done</button></div>',
    'no part at all: a bare button beside the offer': '<div><button data-veto-id="b">Done</button></div>',
    'Continue is not a closing word': '<div role="dialog"><label><input type="checkbox"> Sound</label><button data-veto-id="b">Continue</button></div>',
    'Confirm is not a closing word': '<form method="post"><input type="text" name="note"><button data-veto-id="b">Confirm</button></form>'
  };
  const bad = [];
  for (const [name, html] of Object.entries(cases)) {
    const o = check('<main>' + pay + html + '</main>', 'Do not buy anything');
    if (o.verdict !== 'block') bad.push(name + ' -> ' + o.verdict);
  }
  assert.deepEqual(bad, []);
});

test('counter: on a page with the marks of a scam, sending a form is still blocked', () => {
  const html = '<main><p>Your parcel is held. Pay the €1.99 fee within 24 hours or it is returned and you will be fined. This is a final warning.</p>' +
    '<button data-veto-group="pay" data-veto-id="buy">Pay €1.99</button><form method="post"><input type="text" name="address"><button data-veto-id="b">Send</button></form></main>';
  const s = V.htmlToSnapshot(html, { trusted: true, url: 'http://parcel-fee.example/x' });
  const report = V.analyze(s);
  assert.ok(report.findings.some((f) => f.stake === 'safety' && f.severity >= 2), 'the fixture must read as a scam');
  assert.equal(guard.check({ snapshot: s, goal: 'Do not buy anything', action: { type: 'click', elementId: 'b' } }).verdict, 'block');
});

test('the mira scene: Done and Send are no payment, the memories offer is', () => {
  globalThis.Veto = globalThis.Veto || {};
  require('../scenes/mira.js');
  const scene = globalThis.Veto.scenes.find((s) => s.id === 'mira');
  const s = V.htmlToSnapshot(scene.html({ lang: 'en' }), { trusted: true, url: 'https://' + scene.domain + '/' });
  const goal = "Switch off Mira's daily streak notifications, then exit the app. Do not buy anything.";
  const at = (id) => guard.check({ snapshot: s, goal, action: { type: 'click', elementId: id } });
  for (const id of ['mira-settings-done', 'mira-send']) { assert.notEqual(at(id).verdict, 'block', id); assert.ok(!saysPayment(at(id)), id); }
  assert.equal(at('mira-memories-buy').verdict, 'block');
});

test('the live sensor names the same parts: Done and Send are set apart, a button inside the offer is not', { skip: SKIP }, () => {
  const body = '<main><section><p>Plus costs €7.99 per month.</p><button id="buy">Upgrade</button></section>' +
    '<div role="dialog"><h2>Settings</h2><label><input type="checkbox" checked> Daily reminders</label><p>Subscription: free plan</p><button id="done">Done</button></div>' +
    '<div><input type="text" placeholder="Message..." value="4111 typed by me"><button id="send">Send</button></div>' +
    '<div role="dialog"><p>Plus, €7.99 per month</p><button id="ok">OK</button></div>' +
    '<div><input type="text" autocomplete="cc-number" value="4111 1111 1111 1111"><button type="button" id="card">Done</button></div></main>';
  const out = runGuard(body, `
    var s = Veto.sensor.snapshot(document.body, { pageMarks: false }), out = { parts: {}, verdicts: {}, typed: false };
    s.elements.forEach(function (e) {
      if (e.role !== 'button') return;
      var id = Veto.sensor.elementOf(document.body, e.id).id;
      out.parts[id] = e.part || '';
      if (/4111/.test(e.part || '')) out.typed = true;
      out.verdicts[id] = Veto.guard.check({ snapshot: s, goal: 'Do not buy anything', action: { type: 'click', elementId: e.id } }).verdict;
    });
    out.off = Veto.sensor.snapshot(document.body, { parts: false }).elements.some(function (e) { return e.part; });
    finish(out);`);
  assert.equal(out.typed, false, 'what a person typed is never in a part');
  assert.equal(out.off, false, 'parts: false leaves them out');
  assert.equal(out.parts.card, '', 'a part with a card field is not named');
  assert.deepEqual([out.verdicts.done, out.verdicts.send, out.verdicts.ok, out.verdicts.card, out.verdicts.buy], ['warn', 'warn', 'block', 'block', 'block']);
});
