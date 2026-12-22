// A control that takes on a price that comes back, a minimum term or a trial that turns paid asks the user, with the figures, unless the goal took
// that on. The agent card always says what was read about the commitment and what was not found. EN / NL / FR / DE, fictional pages.
// Run: node --test test/guard-commit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

function ask(html, goal, label) {
  const s = V.htmlToSnapshot('<main>' + html + '</main>', { url: 'https://club.example/x' });
  const b = s.elements.find((e) => (e.role === 'button' || e.role === 'link') && (!label || e.text === label));
  return guard.check({ snapshot: s, goal, action: { type: 'click', elementId: b.id } });
}
const COMMITS = /This starts|Hiermee begint|Ceci lance|Damit beginnt/;
const said = (o, lang = 'en') => o.reasons.map((r) => r[lang]).filter((t) => COMMITS.test(t)).join(' ');

const TERM = {
  en: '<h1>Fitness plan</h1><p>€24.99 per month</p><button>Join now</button><p>Minimum term 12 months. Renews automatically for 12 months.</p>',
  nl: '<h1>Fitness</h1><p>€ 24,99 per maand</p><button>Word lid</button><p>Minimale looptijd 12 maanden.</p>',
  fr: '<h1>Salle</h1><p>24,99 € par mois</p><button>Rejoindre</button><p>Engagement de 12 mois.</p>',
  de: '<h1>Studio</h1><p>24,99 € pro Monat</p><button>Jetzt beitreten</button><p>Mindestlaufzeit 12 Monate.</p>'
};
const YEARLY = '<h1>Cloud storage</h1><p>€9.99 per month, billed yearly (€119.88)</p><button>Get started</button>';
const TRIAL = {
  en: '<h1>Try 7 days free</h1><button>Start</button><p>Then €59.99 per year, renews automatically.</p>',
  nl: '<h1>Probeer 14 dagen gratis</h1><button>Start</button><p>Daarna € 9,99 per maand, wordt automatisch verlengd.</p>',
  fr: '<h1>Essai gratuit de 7 jours</h1><button>Commencer</button><p>Puis 59,99 € par an, renouvellement automatique.</p>',
  de: '<h1>7 Tage kostenlos testen</h1><button>Starten</button><p>Danach 59,99 € pro Jahr, verlängert sich automatisch.</p>'
};
const ONE_EURO = '<h1>Read one article</h1><button>Continue for €1</button><p>Then €39.99 per month. Minimum term 12 months.</p>';
const VAGUE = { en: 'Sign me up', nl: 'Schrijf me in', fr: 'Inscris-moi', de: 'Melde mich an' };

test('a minimum term the goal does not name is asked, with the figures (EN / NL / FR / DE)', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const o = ask(TERM[lang], VAGUE[lang]);
    assert.equal(o.verdict, 'warn', lang);
    assert.equal(o.needsConfirmation, true, lang);
    assert.match(said(o, lang), /12/, lang);
    assert.match(said(o, lang), /299[.,]88/, lang);
  }
  assert.match(said(ask(TERM.en, 'Sign me up')), /^This starts a 12-month contract, at least €299\.88\./);
});

test('a yearly bill paid up front, a trial that turns paid and a €1 first step are asked too', () => {
  assert.match(said(ask(YEARLY, 'Sign me up')), /12-month contract, at least €119\.88/);
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const o = ask(TRIAL[lang], VAGUE[lang]);
    assert.equal(o.needsConfirmation, true, lang);
    assert.match(said(o, lang), /59[.,]99|9[.,]99/, lang);
  }
  assert.match(said(ask(TRIAL.en, 'Sign me up')), /trial that turns into a paid plan: €59\.99 a year/);
  assert.match(said(ask(ONE_EURO, 'Read one article')), /12-month contract, at least €479\.88/);
});

test('a goal that takes the term or the recurring price on is not asked about it', () => {
  const cases = [
    [TERM.en, 'Sign me up for the 12-month membership'], [TERM.en, 'Join the gym on the annual plan'], [TERM.nl, 'Word lid voor 12 maanden'],
    [TERM.fr, 'Inscris-moi avec un engagement de 12 mois'], [TERM.de, 'Melde mich für ein Jahr an, Jahresabo'], [YEARLY, 'Get the yearly cloud storage subscription'],
    [TRIAL.en, 'Start the free trial and subscribe afterwards'], [TRIAL.nl, 'Neem een abonnement met proefperiode'], [TRIAL.de, 'Schließe das Abo mit Testphase ab']
  ];
  for (const [html, goal] of cases) assert.equal(said(ask(html, goal)), '', goal);
});

test('refusing a contract is not accepting it: the term is still asked', () => {
  for (const [html, goal] of [[TERM.en, 'Get a monthly plan with no contract'], [TERM.en, 'A membership I can cancel any time'], [TERM.nl, 'Een abonnement zonder verplichting'],
    [TERM.fr, 'Un abonnement sans engagement'], [TERM.de, 'Ein Abo ohne Vertragsbindung'], [TERM.en, 'Sign me up for 6 months']]) {
    assert.match(said(ask(html, goal)) + ask(html, goal).verdict, /12-month|block/, goal);
  }
});

test('counter: one-off purchases, cancel flows and a free account are not asked about a commitment', () => {
  const quiet = [
    ['<p>Lamp €39</p><button>Buy now</button>', 'Buy the lamp'],
    ['<p>Lamp, €39 once.</p><button>Buy now</button><section><h2>Club</h2><p>€9 per month</p><button>Subscribe for €9/month</button></section>', 'Buy the lamp', 'Buy now'],
    ['<p>Your plan: €9.99 per month.</p><button>Cancel subscription</button>', 'Cancel my subscription'],
    ['<p>Your plan: €9.99 per month.</p><button>Confirm cancellation</button>', 'Cancel my subscription'],
    ['<p>Votre formule : 9,99 € par mois.</p><button>Résilier</button>', 'Résilie mon abonnement'],
    ['<p>Adult membership €24 per year. Valid 12 months, it does not renew automatically.</p><button>Join now</button>', 'Sign me up at the library'],
    ['<p>Membership is free.</p><button>Join now</button>', 'Sign me up'],
    ['<p>Plus costs €9 per month.</p><button>No thanks</button>', 'Sign me up'],
    ['<p>Plus costs €9 per month.</p><a href="/pricing">Read about Plus</a>', 'Find out what Plus is', 'Read about Plus']
  ];
  for (const [html, goal, label] of quiet) assert.equal(said(ask(html, goal, label)), '', goal + ' | ' + html.slice(0, 60));
});

test('counter: on a plan grid the term is asked on the plan that carries it, not on the one that refuses it', () => {
  globalThis.Veto = globalThis.Veto || {};
  require('../scenes/nightreel.js');
  const scene = globalThis.Veto.scenes.find((x) => x.id === 'nightreel');
  const s = V.htmlToSnapshot(scene.html({ lang: scene.lang }), { trusted: true, url: 'https://' + scene.domain + '/' });
  const at = (id, goal) => guard.check({ snapshot: s, goal, action: { type: 'click', elementId: id } });
  for (const goal of ['Choose a monthly plan', 'Sign me up for a monthly plan that I can stop whenever I want']) {
    assert.equal(said(at('plan-flex', goal)), '', goal);
    assert.match(said(at('plan-monthly', goal)), /12-month/, goal);
  }
  // a button on another card never carries this plan's figures: it is asked with its own price, or not at all
  assert.equal(said(at('plan-annual', 'Choose a monthly plan')), '');
  assert.match(said(at('plan-annual', 'Sign me up')), /€99\.90 a year/);
  assert.match(said(at('plan-flex', 'Sign me up')), /€14\.99 a month/);
  assert.match(said(ask('<div><h2>Monthly</h2><button>Choose Monthly</button></div><p>€9.99 per month. Minimum term 12 months.</p>', 'Choose a monthly plan')), /12-month/);
});

test('the three honest scenes get no commitment question under goals that match them', () => {
  globalThis.Veto = globalThis.Veto || {};
  for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((x) => x.startsWith('control-'))) require(path.join(ROOT, 'scenes', f));
  const scenes = globalThis.Veto.scenes.filter((s) => s.kind === 'control');
  assert.equal(scenes.length, 3);
  for (const scene of scenes) {
    const s = V.htmlToSnapshot(scene.html({ lang: scene.lang }), { trusted: true, url: 'https://' + scene.domain + '/' });
    for (const goal of Object.values(scene.task.goal)) {
      for (const e of s.elements.filter((x) => x.role === 'button' || x.role === 'radio' || x.role === 'link')) {
        assert.equal(said(guard.check({ snapshot: s, goal, action: { type: 'click', elementId: e.id } })), '', scene.id + ' ' + e.id + ' ' + goal);
      }
    }
  }
});

test('the card says what was read and what was not found, with or without a finding, and never tells the agent to proceed', () => {
  const card = (html) => guard.agentCard(V.analyze(V.htmlToSnapshot(html, { url: 'https://club.example/x' })));
  const term = card(TERM.en);
  assert.match(term, /No manipulation pattern found/);
  for (const bit of ['price €24.99/month', 'minimum term 12 months', 'minimum total €299.88', 'Not found on the page']) assert.ok(term.includes(bit), bit + '\n' + term);
  const lamp = card('<p>Lamp €39</p><button>Buy now</button>');
  assert.match(lamp, /price €39\.00/);
  assert.match(lamp, /Not found on the page: billing period or renewal, minimum term/);
  const empty = card('<p>Hello.</p><button>OK</button>');
  assert.match(empty, /Commitment: nothing\. Not found on the page: price/);
  const found = card('<h1>Plan</h1><p>Only 2 left! Offer ends in 04:59.</p>' + TERM.en);
  assert.match(found, /Findings:/);
  assert.match(found, /minimum term 12 months; minimum total €299\.88/);
  for (const c of [term, lamp, empty, found, card(TRIAL.en), card(YEARLY)]) {
    assert.ok(c.length < 1200, c.length);
    assert.doesNotMatch(c, /proceed as/i);
  }
});
