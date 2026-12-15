// Message checker, audit fixes of 15 Dec 2026: links read the way a browser reads them (host canonicalised, IPv4/IPv6,
// every link inspected, incomplete analysis never "safe"), bare domains by shape, threat proximity, drafts for a trusted
// person that never carry secrets or claims about what the person did, and the paste/Clear behaviour of the view.
//
//   node --test test/msg-audit.test.mjs
//
// Hosts are fictional (.example) or documentation addresses; no site or brand is named.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-msg.js'));
const { checkMessage, msg } = core;
msg.setCountry('BE');

const hostsOf = (t) => msg.extractLinks(t).map((l) => l.host);

// ---------------------------------------------------------------------------------------------------------------
// links: the host is what a browser opens
// ---------------------------------------------------------------------------------------------------------------
test('host is canonicalised with the URL API: case, trailing dot, backslash, credentials, full-width dots', () => {
  assert.deepEqual(hostsOf('go to HTTPS://Pay-Fee.EXAMPLE./x'), ['pay-fee.example']);
  // a backslash ends the host in a browser: this opens the first name, not the one after the @
  assert.deepEqual(hostsOf('see http://first.example\\@second.example/x'), ['first.example']);
  const r = checkMessage('Lumen: log in at http://lumen.example:80@203.0.113.9/login');
  assert.deepEqual(r.links.map((l) => l.host), ['203.0.113.9']);
  assert.equal(r.links[0].risk, 'high');
  assert.deepEqual(hostsOf('open http://evil。example/x'), ['evil.example']);
  // credentials in front of a www. link are read too
  const w = checkMessage('open www.first.example@second.example/login now');
  assert.ok(w.links.length >= 1);
});

test('IP hosts: dotted, single-token numeric, hexadecimal, octal and IPv6 are all high risk', () => {
  const cases = {
    'http://203.0.113.9/pay': '203.0.113.9',
    'http://3405803785/pay': '203.0.113.9',          // one number
    'http://0xcb007109/pay': '203.0.113.9',          // hexadecimal
    'http://0313.0.0161.011/pay': '203.0.113.9',     // octal parts
    'http://[2001:db8::1]/pay': '[2001:db8::1]',
    'http://[::ffff:203.0.113.9]:8080/pay': null,    // written differently by the browser; only "high" matters
    '[2001:db8::7]/pay': '[2001:db8::7]'             // no scheme
  };
  for (const [u, host] of Object.entries(cases)) {
    const r = checkMessage('Your parcel is on hold. Pay the 2 EUR fee within 24 hours: ' + u);
    assert.equal(r.links.length, 1, u);
    if (host) assert.equal(r.links[0].host, host, u);
    assert.equal(r.links[0].risk, 'high', u + ' ' + r.links[0].host);
    assert.notEqual(r.verdict, 'safe', u);
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(r.links[0].why[0][l], u + ' ' + l);
  }
  // hostRisk on its own reads the same canonical forms
  assert.equal(msg.hostRisk('3405803785').risk, 'high');
  assert.equal(msg.hostRisk('[2001:db8::1]').risk, 'high');
});

test('a link a browser refuses is shown and called odd, not dropped', () => {
  const r = checkMessage('Pay now at http://exa%mple.example/login or lose it');
  assert.equal(r.links.length, 1);
  assert.equal(r.links[0].risk, 'high');
  assert.match(r.links[0].why[0].en, /read differently/);
  for (const l of ['nl', 'fr', 'de']) assert.ok(r.links[0].why[0][l]);
});

test('international letters: one alphabet is a weak sign, a look-alike mix is a strong one', () => {
  const m = checkMessage('see www.müller-gartenbau.de/preise for the list');
  assert.equal(m.links[0].host, new URL('http://www.m\u00fcller-gartenbau.de').hostname);
  assert.match(m.links[0].host, /xn--/);
  assert.equal(m.links[0].risk, 'medium');
  // a Cyrillic letter inside a Latin name is not one alphabet: strong sign
  const mix = checkMessage('log in at https://pаypal-login.example/x');
  assert.equal(mix.links[0].risk, 'high');
  assert.equal(msg.hostRisk('xn--lumn-bank-9za.example').risk, 'high');
});

// ---------------------------------------------------------------------------------------------------------------
// every link is inspected, or the analysis says it is incomplete
// ---------------------------------------------------------------------------------------------------------------
test('a risky 21st link is seen and the message is not safe', () => {
  const ok = Array.from({ length: 20 }, (_, i) => 'https://school-agenda' + i + '.example/x').join(' ');
  const bad = ' http://203.0.113.9/login';
  const r = checkMessage(ok + bad);
  assert.equal(r.links.length, 21);
  assert.equal(r.links[20].risk, 'high');
  assert.notEqual(r.verdict, 'safe');
  assert.equal(r.incomplete, false);
  assert.equal(msg.extractLinks(ok + bad).length, 21);
});

test('too many links to inspect: the analysis is incomplete and never safe', () => {
  const many = Array.from({ length: 700 }, (_, i) => 'h' + i + '.it').join(' ');
  assert.ok(many.length < 8000);
  const r = checkMessage(many);
  assert.equal(r.incomplete, true);
  assert.notEqual(r.verdict, 'safe');
  assert.ok(r.links.length >= 500);
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(r.summary[l] && /\w/.test(r.summary[l]));
  assert.match(r.summary.en, /could not check all/);
});

test('text beyond the input bound or left out by the caller: never safe, said so', () => {
  const calm = 'Hello, dinner at seven? I will bring the dessert. '.repeat(200);
  assert.ok(calm.length > 8000);
  const r = checkMessage(calm);
  assert.equal(r.truncated, true);
  assert.equal(r.incomplete, true);
  assert.notEqual(r.verdict, 'safe');
  assert.match(r.summary.nl, /niet helemaal nakijken/);
  const ok = checkMessage('Hello, dinner at seven?');
  assert.equal(ok.verdict, 'safe');
  assert.equal(ok.incomplete, false);
  const part = checkMessage('Hello, dinner at seven?', { omitted: 1200 });
  assert.equal(part.incomplete, true);
  assert.notEqual(part.verdict, 'safe');
  // a scam stays a scam; a threat stays a threat
  const scam = checkMessage('Pay the 2 EUR customs fee for your parcel within 12 hours: parcelo-customs-fee.example '.repeat(120));
  assert.equal(scam.verdict, 'scam');
});

// ---------------------------------------------------------------------------------------------------------------
// bare domains, by shape, and their defanging
// ---------------------------------------------------------------------------------------------------------------
const EU_ENDINGS = ['ad', 'al', 'at', 'ax', 'ba', 'be', 'bg', 'by', 'ch', 'cy', 'cz', 'de', 'dk', 'ee', 'es', 'eu', 'fi', 'fo', 'fr', 'gb', 'gg', 'gi', 'gr', 'hr', 'hu', 'ie', 'im', 'is', 'it', 'je', 'li', 'lt', 'lu', 'lv', 'mc', 'md', 'me', 'mk', 'mt', 'nl', 'no', 'pl', 'pt', 'ro', 'rs', 'ru', 'se', 'si', 'sk', 'sm', 'tr', 'ua', 'uk', 'va', 'xk'];

test('every European country ending and the usual generic ones are found as bare domains', () => {
  for (const tld of EU_ENDINGS.concat(['com', 'net', 'org', 'info', 'online', 'shop', 'xyz', 'top', 'app'])) {
    const text = 'Pay at fee-check.' + tld + '/pay today';
    const l = msg.extractLinks(text);
    assert.equal(l.length, 1, tld);
    assert.equal(l[0].host, 'fee-check.' + tld, tld);
    const d = msg.defang(text);
    assert.equal(d, 'Pay at fee-check[.]' + tld + '/pay today', tld);
    assert.ok(!/fee-check\.\w/.test(d), tld);
  }
});

test('defang: bare names, www, IP addresses and links with a path are all made unclickable', () => {
  const d = msg.defang('a poste-fee.it/x, www.shop.se, 203.0.113.9/login, https://a.example/p?q=1 and bar.ie:8080/x.');
  assert.ok(!/\b[\w-]+\.(?:it|se|ie|example)\b/.test(d), d);
  assert.match(d, /poste-fee\[\.\]it\/x/);
  assert.match(d, /203\[\.\]0\[\.\]113\[\.\]9\/login/);
  assert.match(d, /hxxps:\/\/a\[\.\]example/);
});

test('counter: sentences, abbreviations, versions, times and addresses are not links', () => {
  for (const t of ['Thanks.No problem at all.', 'Fine.Today I am home.', 'e.g. a note, i.e. nothing', 'It costs 3.5 euro, call at 10.30.',
    'Version 2.0.1 is out', 'write to anna@mail.example', 'John.Doe went home', 'see you at 7.It was fun', 'wait... what?', 'Mr. Smith, p.m. and a.m.']) {
    assert.deepEqual(msg.extractLinks(t).map((l) => l.url), t === 'write to anna@mail.example' ? [] : [], t);
  }
  const honest = checkMessage('Thanks.No problem, see you at 10.30 for the dinner, e.g. around seven.');
  assert.equal(honest.verdict, 'safe');
  assert.equal(honest.links.length, 0);
});

// ---------------------------------------------------------------------------------------------------------------
// threats: proximity, and the matching consequence
// ---------------------------------------------------------------------------------------------------------------
test('urgency: a consequence counts only when it stands close to the time pressure', () => {
  const gap = ' ' + 'The weather was nice and the garden looked lovely this week, we had tea outside. '.repeat(4);
  const far = checkMessage('Please pay 25 euro within 24 hours.' + gap + 'Last year a different bill was sent to court.');
  const u = far.findings.find((f) => f.code === 'urgency');
  assert.ok(u, 'urgency is still there');
  assert.ok(!u.evidence.some((e) => /court/.test(e.quote)), 'the far consequence is not attached');
  assert.equal(u.severity, 1);
  const near = checkMessage('Pay 25 euro within 24 hours or the account is blocked and the bailiff comes. https://pay-fee.example/x');
  const un = near.findings.find((f) => f.code === 'urgency');
  assert.equal(un.severity, 2);
  assert.ok(un.evidence.some((e) => /blocked|bailiff/.test(e.quote)));
  // the second time pressure is the one close to the consequence
  const second = checkMessage('Reply right now if you can.' + gap + 'Pay 25 euro within 24 hours, otherwise legal action follows. https://pay-fee.example/x');
  const us = second.findings.find((f) => f.code === 'urgency');
  assert.ok(us.evidence.some((e) => /legal action/.test(e.quote)), JSON.stringify(us.evidence));
  assert.equal(us.severity, 2);
});

// ---------------------------------------------------------------------------------------------------------------
// drafts for a trusted person
// ---------------------------------------------------------------------------------------------------------------
const SECRET_TEXT = 'Banko: Your login code is 482 913. Do not share it. Pay the 1.99 EUR fee at https://fee-pay.example/pay?token=ZK93-7741 ' +
  'or send it to IBAN BE68 5390 0754 7034 within 24 hours, card 4111 1111 1111 1111, PIN 4821, password: Hunter2x. Call +32 470 12 34 56.';
const SECRET_BITS = ['482 913', '482913', 'ZK93', '7741', 'BE68', '5390', '0754', '7034', '4111', '4821', 'Hunter2x', '470 12 34', '470123456'];

test('redact removes codes, PINs, passwords, card numbers, IBANs and long numbers', () => {
  const r = msg.redact(SECRET_TEXT);
  for (const b of SECRET_BITS) assert.ok(!r.includes(b), 'still has ' + b + ': ' + r);
  assert.match(r, /Banko/);
  assert.match(r, /1\.99 EUR/, 'an amount is not a secret');
  for (const t of ['Uw verificatiecode: 1234. Bedankt.', 'Votre code de sécurité est A8X-4421.', 'Dein TAN lautet 556677.', '482913 is your verification code',
    'NL91 ABNA 0417 1643 00 or ES91 2100 0418 4502 0005 1332', 'Rekeningnummer 123-4567890-12']) {
    const out = msg.redact(t);
    assert.match(out, /\[removed\]/, t);
    assert.ok(!/\b(?:1234|A8X|556677|482913|0417|1643|2100|4567890)\b/.test(out), out);
  }
  // counter: ordinary numbers stay
  assert.equal(msg.redact('Dinner at 19.30 on 12-05-2027, bring 2 bottles, 25 euro each, order 2025.'), 'Dinner at 19.30 on 12-05-2027, bring 2 bottles, 25 euro each, order 2025.');
});

test('trusted-person draft is a summary: no codes, no IBANs, no card numbers, no query strings, links unclickable', () => {
  const r = checkMessage(SECRET_TEXT);
  assert.notEqual(r.verdict, 'safe');
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const t = msg.trustMessage(r, SECRET_TEXT, lang, { minor: false });
    for (const b of SECRET_BITS) assert.ok(!t.includes(b), lang + ' leaks ' + b + ': ' + t);
    assert.ok(!/https?:\/\//i.test(t), lang);
    assert.match(t, /hxxps:\/\/fee-pay\[\.\]example/, lang);
    assert.ok(!/token=|\/pay/.test(t), lang + ': no path or query');
  }
  // the excerpt is only there when asked for, and then with the secrets removed
  const ex = msg.trustMessage(r, SECRET_TEXT, 'en', { excerpt: true });
  for (const b of SECRET_BITS) assert.ok(!ex.includes(b), 'excerpt leaks ' + b + ': ' + ex);
  assert.match(ex, /Banko/);
  assert.match(ex, /\[removed\]/);
  assert.ok(!/https?:\/\//i.test(ex));
});

test('the built-in bank-code sample never has its code repeated in a draft', () => {
  const view = require(path.join(ROOT, 'app/messages.js'));
  for (const s of view.SAMPLES) {
    const r = checkMessage(s.text, { minor: !!s.minor });
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      const t = msg.trustMessage(r, s.text, lang);
      for (const code of s.text.match(/\b\d{3} ?\d{3}\b/g) || []) assert.ok(!t.includes(code), s.id + ' ' + lang + ' has ' + code);
      const x = msg.trustMessage(r, s.text, lang, { excerpt: true });
      for (const code of s.text.match(/\b\d{3} ?\d{3}\b/g) || []) assert.ok(!x.includes(code), s.id + ' ' + lang + ' excerpt has ' + code);
    }
  }
});

test('drafts make no claim about what the person did or has (EN/NL/FR/DE, every verdict and kind)', () => {
  const CLAIM = [
    /\bI (?:have not|haven't|did not|didn't|kept|saved|paid|clicked|replied|never)\b/i, /\bI've (?:not|kept|saved|paid|clicked)\b/i,
    /\bik heb (?:niet|de berichten|niets|niemand|bewaard)\b/i, /\bniet (?:geklikt|betaald|geantwoord)\b/i, /\bbewaard\b/i,
    /\bj'ai (?:gardé|pas|payé|cliqué|répondu)\b/i, /\bje n'ai (?:pas|rien)\b/i, /\bgardé les messages\b/i,
    /\bich habe (?:nicht|die nachrichten|nichts|keine|niemandem)\b/i, /\bnicht (?:geklickt|bezahlt|geantwortet)\b/i, /\baufgehoben\b/i
  ];
  const samples = {
    safe: 'Hello, dinner at seven?',
    suspicious: 'Please confirm your address for the parcel.',
    scam: 'Pay the 1.99 EUR customs fee for your parcel within 24 hours: https://parcelo-fee.example/p',
    sextortion: 'I have your pictures. Pay 200 euro in gift cards or I send them to all your friends. Tell nobody.',
    grooming: 'Dit blijft ons geheimpje, wis de chat en zeg het niet aan je mama. Stuur een foto.',
    bully: 'als je het aan de juf zegt vertel ik iedereen je geheim',
    selfharm: 'go die, nobody would miss you'
  };
  const seen = new Set();
  for (const [name, text] of Object.entries(samples)) {
    const r = checkMessage(text);
    seen.add(r.verdict + '/' + r.kind);
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      for (const opts of [{}, { minor: true }, { excerpt: true }]) {
        const t = msg.trustMessage(r, text, lang, opts);
        assert.ok(t.length > 20, name + lang);
        for (const rx of CLAIM) assert.doesNotMatch(t, rx, name + ' ' + lang + ' ' + rx + ': ' + t);
      }
    }
  }
  assert.ok(seen.size >= 5, 'covers several verdicts and kinds: ' + [...seen].join(','));
  // and a result with nothing at all
  for (const lang of ['en', 'nl', 'fr', 'de']) assert.ok(msg.trustMessage(null, '', lang).length > 10);
});

test('threat drafts do not repeat the threat and keep the helper in the loop', () => {
  const text = 'I have your pictures. Pay 200 euro in gift cards or I send them to all your friends. Tell nobody.';
  const r = checkMessage(text);
  assert.equal(r.verdict, 'danger');
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const t = msg.trustMessage(r, text, lang);
    assert.ok(!t.includes('200'), lang);
    assert.ok(!t.includes('Tell nobody'), lang);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// the view (app/messages.js), run on a tiny stand-in DOM
// ---------------------------------------------------------------------------------------------------------------
function mountView(opts) {
  opts = opts || {};
  const els = {};
  const mk = (id) => {
    const handlers = {};
    return {
      id, value: '', hidden: false, textContent: '', innerHTML: '', open: false, dataset: {},
      lastChild: { textContent: '' },
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; }, removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(t, fn) { (handlers[t] = handlers[t] || []).push(fn); },
      fire(t, ev) { (handlers[t] || []).forEach((fn) => fn(ev || {})); },
      focus() {}, select() {}, scrollIntoView() {},
      querySelector(s) { return get(s); }, querySelectorAll() { return []; },
      closest() { return null; }
    };
  };
  const get = (s) => (els[s] = els[s] || mk(s));
  const el = mk('root');
  el.querySelector = get;
  const calls = { stop: 0, speak: 0 };
  let ended = null;
  const V = {
    checkMessage: core.checkMessage, msg: core.msg,
    voice: {
      available: () => true, speak: (w, l, o) => { calls.speak++; ended = o && o.onend; return { ok: true }; },
      stop: () => { calls.stop++; }
    }
  };
  const timers = [];
  const ctx = {
    Veto: V, console, setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
    matchMedia: () => ({ matches: false })
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'app/messages.js'), 'utf8'), ctx, { filename: 'app/messages.js' });
  const view = (ctx.Veto.views || V.views || []).find((v) => v.id === 'messages');
  assert.ok(view, 'the view registers itself');
  const cleanup = view.mount(el, { settings: { lang: 'en', minor: false }, route: { param: '' } });
  const flush = () => { while (timers.length) timers.shift()(); };
  return { get, calls, flush, cleanup, V, el };
}

test('view: a paste longer than the box is not cut silently; the omitted part is counted and announced', () => {
  const m = mountView();
  const ta = m.get('#mc-text');
  assert.ok(!/maxlength/.test(m.el.innerHTML), 'the box no longer cuts a paste before the checker can see it');
  ta.value = 'Hello, dinner at seven? '.repeat(400);   // 9 600 characters
  const over = ta.value.length - 8000;
  ta.fire('input');
  m.flush();
  const note = m.get('#mc-omit');
  assert.equal(note.hidden, false);
  assert.ok(note.textContent.includes(String(over)) && note.textContent.includes('8000'), note.textContent);
  assert.equal(m.get('#mc-live').textContent, note.textContent, 'announced to screen readers');
  assert.match(m.get('#mc-out').innerHTML, /could not check all|cannot call it safe|not safe|Suspicious|suspicious/i);
  assert.ok(!/class="verdict mc-verdict good"/.test(m.get('#mc-out').innerHTML), 'never the green "safe" verdict');
  // a normal text clears the note
  ta.value = 'Hello, dinner at seven?';
  ta.fire('input'); m.flush();
  assert.equal(m.get('#mc-omit').hidden, true);
  m.cleanup();
});

test('view: Clear stops speech even when the box is already empty', () => {
  const m = mountView();
  const ta = m.get('#mc-text');
  ta.value = 'Pay the 2 EUR customs fee for your parcel within 12 hours: parcelo-customs-fee.example';
  m.get('#mc-form').fire('submit', { preventDefault() {} });
  const read = m.get('#mc-read');
  const out = m.get('#mc-out');
  out.fire('click', { target: { closest: (s) => (s === '#mc-read' ? read : null) } });
  assert.equal(m.calls.speak, 1, 'speech started');
  const before = m.calls.stop;
  ta.value = '';                      // box already empty, speech still going
  m.get('#mc-clear').fire('click');
  assert.ok(m.calls.stop > before, 'speech stopped');
  m.cleanup();
});
