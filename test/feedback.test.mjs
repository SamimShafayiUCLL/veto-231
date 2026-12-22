// The opt-in feedback log: the privacy scrub, the log itself, the export file, and the round trip into test cases.
// Run: node --test test/feedback.test.mjs
//
// Failing assertions are limited to structure: the scrubber must blank what it promises, the log must obey its cap and
// its switch, and every file and case must match its schema. How many feedback cases Veto passes is only REPORTED:
// these cases are not wired into any floor (tests/real-wording.test.mjs and #lab do not read them).
// Cases come from test/fixtures/feedback-FAKE.json (invented data) and, when it exists, data/feedback-cases.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { merge, splitOf, siteOf, codesForKind, IN_SCHEMA, OUT_SCHEMA, PURPOSE } = await import('../tools/merge-feedback.mjs');
const FAKE = path.join(ROOT, 'test/fixtures/feedback-FAKE.json');
const REAL_CASES = path.join(ROOT, 'data/feedback-cases.json');

// ---- the extension's own files, run in a sandbox with an in-memory stand-in for chrome.storage.local ----
function sandbox(initial) {
  const store = Object.assign({}, initial);
  const local = {
    get: async (k) => (k == null ? JSON.parse(JSON.stringify(store)) : (k in store ? { [k]: JSON.parse(JSON.stringify(store[k])) } : {})),
    set: async (o) => { for (const k of Object.keys(o)) store[k] = JSON.parse(JSON.stringify(o[k])); },
    remove: async (k) => { delete store[k]; }
  };
  const ctx = vm.createContext({ console, URL, Intl, navigator: { language: 'en' }, chrome: { storage: { local }, runtime: { getManifest: () => ({ version: '9.9.9' }) } } });
  for (const f of ['lib/strings.js', 'lib/settings.js', 'lib/feedback.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'extension', f), 'utf8'), ctx, { filename: f });
  return { X: ctx.Veto.ext, store };
}
const { X: PURE } = sandbox();
const scrub = (s, n) => PURE.feedback.scrub(s, n);

// ---------------------------------------------------------------- the scrubber
test('scrub: e-mail addresses, phone numbers, IBANs, card numbers and long numbers are blanked', () => {
  const cases = [
    ['write to anna.dupont+shop@mail.example now', 'anna.dupont+shop@', '[email]'],
    ['call +32 470 12 34 56 today', '470', '[phone]'],
    ['call 0470 12 34 56 today', '0470', '[phone]'],
    ['call 02/123.45.67 today', '123', '[phone]'],
    ['bel 06-12345678 vandaag', '12345678', '[phone]'],
    ['ring +49 30 1234567 an', '1234567', '[phone]'],
    ['IBAN BE68 5390 0754 7034 please', '5390', '[iban]'],
    ['IBAN BE68539007547034 please', '539007547034', '[iban]'],
    ['IBAN NL91 ABNA 0417 1643 00 please', '0417', '[iban]'],
    ['IBAN DE89 3704 0044 0532 0130 00 please', '0532', '[iban]'],
    ['card 4111 1111 1111 1111 expires', '4111', '[number]'],
    ['card 4111-1111-1111-1111 expires', '4111', '[number]'],
    ['card 4111111111111111 expires', '4111', '[number]'],
    ['amex 3782 822463 10005 expires', '822463', '[number]'],
    ['order 123456 shipped', '123456', '[number]'],
    ['ref 20270123456789 shipped', '2027', '[number]'],
    ['token a1b2c3d4e5f6g7h8i9j0k1l2 expired', 'a1b2c3', '[code]'],
    ['ruf an (030) 12345678 bitte', '12345678', '[phone]'],
    ['ruf an (030) 12345678 bitte', '030', '[phone]'],
    ['ruf an 030 12345678 bitte', '12345678', '[phone]'],
    ['ruf an +49 (0)30 1234567 bitte', '1234567', '[phone]'],
    ['ruf an +49 (0)30 1234567 bitte', '(0)', '[phone]'],
    ['Rijksregisternummer 85.07.30-033.28 ok', '033', '[id]'],
    ['Rijksregisternummer 85.07.30-033.28 ok', '85.07', '[id]'],
    ['AHV-Nummer 756.1234.5678.97 ok', '5678', '[id]'],
    ['AHV-Nummer 756.1234.5678.97 ok', '756', '[id]'],
    ['Steuer-ID 12 345 678 901 ok', '678', '[id]'],
    ['Steuer-ID 86 095 742 719 ok', '095', '[id]'],
    ['Steuer-ID 12345678901 ok', '12345678901', '[number]'],
    ['Steuer-ID 12345 678 901 ok', '678', '[id]']
  ];
  for (const [input, gone, tag] of cases) {
    const out = scrub(input);
    assert.ok(!out.includes(gone), input + ' -> ' + out + ' still has ' + gone);
    assert.ok(out.includes(tag), input + ' -> ' + out + ' lacks ' + tag);
  }
});

test('scrub: web addresses keep the host only (no path, query, fragment, user, password or port)', () => {
  assert.equal(scrub('see https://Shop.Tidewell.example/pay/ab12?id=99&t=xyz#top now'), 'see shop.tidewell.example now');
  assert.equal(scrub('go to http://user:pw@pay.example:8080/a/b?c=d.'), 'go to pay.example.');
  assert.equal(scrub('visit www.tidewell.example/checkout?x=1, then'), 'visit tidewell.example, then');
  assert.equal(scrub('bare shop.example/cart/step2 here'), 'bare shop.example here');
  assert.equal(scrub('(see https://a.example/x/y)'), '(see a.example)');
  assert.ok(!/[?#]|\/pay|\/x\/y/.test(scrub('https://a.example/pay?token=abc#frag')));
});

test('scrub: a scheme-less address that starts with its credentials becomes its host (user, password, path, query, fragment gone)', () => {
  const cases = [
    ['See alice:myPass@portal.example/invoice/priv?k=xyz', 'See portal.example'],
    ['See alice@portal.example/invoice/priv?k=xyz now', 'See portal.example now'],
    ['open bob.smith:p4ss%21@Intranet.Firm.example:8443/a/b#frag.', 'open intranet.firm.example.'],
    ['via alice:myPass@www.portal.example/x, then', 'via portal.example, then'],
    ['alice:myPass@portal.example only', 'portal.example only'],
    ['login bob:hunter2@10.0.0.5/admin?x=1 failed', 'login [ip] failed'],
    ['(alice@portal.example/path)', '(portal.example)'],
    ['alice@portal.example/path?q=1&r=2.', 'portal.example.']
  ];
  for (const [input, want] of cases) {
    const out = scrub(input);
    assert.equal(out, want, input);
    assert.ok(!/alice|bob|myPass|hunter2|p4ss|priv|invoice|xyz|admin|\/|\?/.test(out), 'nothing of the credentials, path or query is left: ' + out);
    assert.equal(scrub(out), out, 'twice: ' + input);
  }
});

test('scrub: user information goes first, for any host form: single-label names, bracketed IPv6, IPv4, and with a scheme', () => {
  const secret = /alice|bob|carol|pass|hunter2|secret|invoice|admin|tok|\/|\?|#/i;
  const cases = [
    // the table from the audit
    ['alice:pass@internal/path?secret', 'internal'],
    ['alice:pass@localhost/path?secret', 'localhost'],
    ['alice:pass@[::1]/invoice', '[ip]'],
    // single-label hosts, with and without a password, query and fragment forms
    ['bob@internal/admin', 'internal'],
    ['bob@internal?tok=1', 'internal'],
    ['bob:hunter2@intranet#tok', 'intranet'],
    ['See carol:pass@fileserver:8080/share/x.', 'See fileserver.'],
    // bracketed IPv6 and IPv4
    ['bob:hunter2@[2001:db8::1]:8443/admin?x=1', '[ip]'],
    ['bob@[fe80::1]/x', '[ip]'],
    ['alice:pass@192.168.1.5/secret', '[ip]'],
    ['alice:pass@192.168.1.5', '[ip]'],
    // dotted names, as before
    ['alice:pass@intranet.corp.example/invoice?secret', 'intranet.corp.example'],
    // with a scheme: everything up to the last "@" of the authority is user information (a password may hold a stray "@")
    ['https://alice:pass@internal/path?secret', 'internal'],
    ['http://alice:pass@localhost:3000/invoice', 'localhost'],
    ['https://alice:pass@[::1]/invoice', '[ip]'],
    ['ftp://bob@10.0.0.5/admin', '[ip]'],
    ['https://bob:hunter2@pay.example/admin', 'pay.example'],
    ['https://bob:hun@ter2@pay.example/admin?secret', 'pay.example'],
    ['https://alice:pass@internal', 'internal'],
    ['wss://bob:hunter2@[2001:db8::1]', '[ip]']
  ];
  for (const [input, want] of cases) {
    const out = scrub(input);
    assert.equal(out, want, input);
    assert.ok(!secret.test(out.replace(want, '')), 'nothing of the credentials, path or query is left: ' + out);
    assert.equal(scrub(out), out, 'twice: ' + input);
    // inside a sentence, with trailing punctuation
    assert.equal(scrub('Then ' + input + ', please.'), 'Then ' + want + ', please.', 'in a sentence: ' + input);
  }
});

test('scrub: explicit user:pass@authority is credentials whatever the host looks like or whether a path follows (audit finding 24)', () => {
  const cases = [
    ['alice:pass@localhost:8080', 'localhost'],
    ['alice:pass@internal', 'internal'],
    ['alice:pass@localhost', 'localhost'],
    ['alice:pass@fileserver:445', 'fileserver'],
    ['alice:pass@intranet.corp.example', 'intranet.corp.example'],
    ['alice:pass@[::1]:8080', '[ip]'],
    ['alice:pass@192.168.0.4:22', '[ip]'],
    ['bob:hunter2@nas', 'nas'],
    ['Bob.Smith:p4ss%21@Printer', 'printer']
  ];
  for (const [input, want] of cases) {
    assert.equal(scrub(input), want, input);
    assert.equal(scrub('see ' + input + ', thanks'), 'see ' + want + ', thanks', 'in a sentence: ' + input);
    assert.ok(!/alice|bob|pass|hunter2|p4ss/i.test(scrub(input)), 'no credentials left: ' + input);
  }
  // counter-tests: plain addresses stay [email]; a sentence with an "@" stays readable
  for (const [input, want] of [['anna@mail.example', '[email]'], ['write to anna.dupont+shop@mail.example now', 'write to [email] now'], ['mailto:anna@mail.example', 'mailto:[email]'], ['meet @ 5pm at the station', 'meet @ 5pm at the station'], ['see you@home', 'see you@home']])
    assert.equal(scrub(input), want, input);
  // linear time on long runs of the credential shape
  const t0 = Date.now();
  scrub('a:'.repeat(5000) + '@' + 'b'.repeat(5000)); scrub('x:y@'.repeat(3000)); scrub(('u:p@h' + ' ').repeat(2000));
  assert.ok(Date.now() - t0 < 3000, 'linear: ' + (Date.now() - t0) + ' ms');
});

test('scrub: counter-cases for user information: plain e-mail addresses stay [email], sentences with "@" stay readable', () => {
  const cases = [
    ['write to anna@mail.example now', 'write to [email] now'],
    ['anna@mail.example', '[email]'],
    ['mail anna.dupont+shop@mail.example.', 'mail [email].'],
    ['anna@mail.example?', '[email]?'],
    ['mailto:anna@mail.example?subject=Hi', 'mailto:[email]'],
    ['https://shop.example/u?mail=anna@mail.example', 'shop.example'],
    ['meet @ 5pm at the station', 'meet @ 5pm at the station'],
    ['see you@home', 'see you@home'],
    ['is it you@home?', 'is it you@home?'],
    ['follow @shopname for news', 'follow @shopname for news'],
    ['I will be there @noon, ok', 'I will be there @noon, ok'],
    ['cost 3 @ EUR 4.00 each', 'cost 3 @ EUR 4.00 each'],
    ['tickets at 5@ the door', 'tickets at 5@ the door']
  ];
  for (const [input, want] of cases) assert.equal(scrub(input), want, input);
});

test('scrub: counter-cases: real e-mail addresses are still [email], and honest text with "@" is not mangled', () => {
  const emails = [
    ['write to anna@mail.example now', 'write to [email] now'],
    ['mail anna.dupont+shop@mail.example.', 'mail [email].'],
    ['mailto:anna@mail.example', 'mailto:[email]'],
    ['mailto:anna@mail.example?subject=Hi%20there', 'mailto:[email]'],
    ['E-mail:anna@mail.example', 'E-mail:[email]'],
    ['contact: anna@mail.example, bob@work.example', 'contact: [email], [email]'],
    ['from anna@mail.example; to bob@work.example', 'from [email]; to [email]'],
    ['anna@mail.example?', '[email]?']
  ];
  for (const [input, want] of emails) assert.equal(scrub(input), want, input);
  // text that has an @ but no address keeps its words
  for (const s of ['meet @ 5pm at the station', 'cost 3 @ EUR 4.00 each', 'follow @shopname for news', 'login at shop.example, user name is your e-mail']) assert.equal(scrub(s), s, s);
  // the other web-address rules are unchanged
  assert.equal(scrub('go to http://user:pw@pay.example:8080/a/b?c=d.'), 'go to pay.example.');
  assert.equal(scrub('bare shop.example/cart/step2 here'), 'bare shop.example here');
});

test('scrub: ordinary wording survives (prices, dates, times, counts, percentages, units)', () => {
  const keep = [
    'Only 2 left. Offer ends in 09:59.',
    'Pay €24.99 today, then €9.99/month for 12 months.',
    'Valid until 31/12/2026 and 01-12-2026.',
    'Save 50% on 3 items, 1,800 shards for 14.99 EUR.',
    'Cancel at any time, 30 days notice, and/or by phone.',
    'Nog 3 plaatsen vrij voor de workshop van zaterdag.',
    'Résiliable à tout moment. Contrat de 12 mois, 60 € de frais.',
    'Mit „Weiter“ stimmst du allen Cookies zu.'
  ];
  for (const s of keep) assert.equal(scrub(s), s);
});

test('scrub: control characters go, whitespace collapses, length is capped, running it twice changes nothing', () => {
  assert.equal(scrub('a\u0000b‮c \n\t d  e'), 'a b c d e');
  const long = ('word ' + 'x'.repeat(3) + ' ').repeat(300);
  const cut = scrub(long, 500);
  assert.ok(cut.length <= 500 && cut.endsWith('…'));
  for (const s of ['mail a@b.example, +32 470 12 34 56, BE68 5390 0754 7034, https://a.example/x?y=1, 123456789', 'nothing to hide here']) assert.equal(scrub(scrub(s)), scrub(s));
  assert.equal(scrub(null), '');
});

// ---------------------------------------------------------------- the entry and the log
test('clean: keeps only known fields, never a URL or extra data, and the day without a time', () => {
  const c = PURE.feedback.clean({
    type: 'missed', host: 'https://www.Shop.Example:8443/a/b?c=d', quote: 'Only today, mail me at x@y.example', kind: 'P1', found: ['countdown', 'bad code!', 'countdown'],
    lang: 'nl', html: '<html>secret</html>', url: 'https://shop.example/a?b=c', formValue: 'hunter2'
  });
  assert.deepEqual(Object.keys(c).sort(), ['date', 'extVersion', 'found', 'host', 'kind', 'lang', 'quote', 'type']);
  assert.equal(c.host, 'shop.example');
  assert.equal(PURE.feedback.clean({ type: 'missed', host: 'klas5b.mijnschool.example', quote: 'abc def' }).host, 'mijnschool.example', 'a subdomain is not kept');
  assert.equal(c.quote, 'Only today, mail me at [email]');
  assert.deepEqual(JSON.parse(JSON.stringify(c.found)), ['countdown']);
  assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(PURE.feedback.clean({ type: 'missed', host: 'a.example', quote: 'ab' }), null, 'too short to be a wording');
  assert.equal(PURE.feedback.clean({ type: 'false_alarm', host: 'a.example', code: 'Not A Code', quote: 'x' }), null);
  assert.equal(PURE.feedback.clean({ type: 'other', host: 'a.example', quote: 'abc' }), null);
  assert.equal(PURE.feedback.clean({ type: 'missed', host: '', quote: 'abc' }), null);
  const fa = PURE.feedback.clean({ type: 'false_alarm', host: 'a.example', code: 'countdown', pattern: 'P1', quote: 'Ends in 09:59', severity: 2, stake: 'money', lang: 'en' });
  assert.deepEqual(Object.keys(fa).sort(), ['code', 'date', 'extVersion', 'host', 'lang', 'pattern', 'quote', 'severity', 'stake', 'type']);
});

test('the log is off by default, saves nothing until switched on, and keeps what it has when switched off', async () => {
  const { X, store } = sandbox();
  const entry = { type: 'false_alarm', host: 'a.example', code: 'countdown', pattern: 'P1', quote: 'Ends in 09:59', severity: 2, stake: 'money', lang: 'en' };
  assert.equal(X.settings.normalize({}).feedbackLog, false);
  assert.equal(await X.feedback.add(entry), false);
  assert.equal(store.feedback, undefined, 'nothing is stored while the log is off');
  await X.settings.save({ feedbackLog: true });
  assert.equal(await X.feedback.add(entry), true);
  assert.equal(await X.feedback.add(entry), false, 'the same note twice is one note');
  assert.equal(store.feedback.length, 1);
  assert.equal(store.feedback[0].extVersion, '9.9.9');
  await X.settings.save({ feedbackLog: false });
  assert.equal(await X.feedback.add(Object.assign({}, entry, { code: 'fake_urgency' })), false);
  assert.equal(store.feedback.length, 1, 'switching off keeps the saved notes');
  await X.feedback.clear();
  assert.equal(store.feedback, undefined, 'Delete all removes them');
  assert.ok(store.settings, 'and leaves the settings alone');
});

test('the log keeps the latest 2,000 notes, oldest first out', async () => {
  const { X, store } = sandbox({ settings: { feedbackLog: true } });
  const old = Array.from({ length: 1999 }, (_, i) => ({ type: 'missed', host: 'a.example', quote: 'old wording ' + i, kind: '', found: [], lang: 'en', date: '2027-01-01', extVersion: 't' }));
  store.feedback = old;
  assert.equal(await X.feedback.add({ type: 'missed', host: 'a.example', quote: 'newest wording A', lang: 'en' }), true);
  assert.equal(store.feedback.length, 2000);
  assert.equal(await X.feedback.add({ type: 'missed', host: 'a.example', quote: 'newest wording B', lang: 'en' }), true);
  assert.equal(store.feedback.length, 2000);
  assert.equal(store.feedback[0].quote, 'old wording 1', 'the oldest one dropped out');
  assert.equal(store.feedback[1999].quote, 'newest wording B');
});

test('the export document has the schema, the version, the day and the entries', () => {
  const doc = PURE.feedback.exportDoc([{ a: 1 }], { version: '1.2.3', date: '2027-02-03' });
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), { schema: 'veto-feedback/1', extVersion: '1.2.3', exported: '2027-02-03', entries: [{ a: 1 }] });
  assert.equal(PURE.feedback.exportName('2027-02-03'), 'veto-feedback-2027-02-03.json');
});

// ---------------------------------------------------------------- the file, the merge, the cases
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// the same plain page real-wording.test.mjs builds from a case (claim as page text, optional buttons and fine print)
function pageOf(c) {
  let html = '<html lang="' + (c.lang || 'en') + '"><body><main><p>' + esc(c.claim) + '</p>';
  if (c.buttons) html += '<div>' + c.buttons.map((b) => '<button type="button">' + esc(b) + '</button>').join('') + '</div>';
  html += '</main>';
  if (c.terms) html += '<section data-veto-terms="' + (c.termsSource || 'terms') + '"><p>' + esc(c.terms) + '</p></section>';
  return html + '</body></html>';
}
function judge(c) {
  const r = core.analyze(htmlToSnapshot(pageOf(c), { url: 'https://example.test/' + c.id }), { useTiny: false });
  const kinds = r.truthGaps.map((g) => g.kind), codes = r.findings.map((f) => f.code);
  let ok;
  if (c.expect.notCodes) ok = !codes.some((k) => c.expect.notCodes.includes(k));   // a false alarm: the same flag must not come back
  else if (c.expect.clean) ok = kinds.length === 0 && !r.findings.some((f) => f.severity >= 2);
  else if (c.expect.noGap) ok = kinds.length === 0;
  else ok = codes.some((k) => c.expect.codes.includes(k)) || (!!c.expect.gaps && kinds.some((k) => c.expect.gaps.includes(k)));
  return { ok, codes, kinds };
}
const CASE_KEYS = ['id', 'split', 'source', 'sector', 'pattern', 'lang', 'claim', 'terms', 'expect'];
function checkCases(cases, label) {
  const ids = new Set();
  for (const c of cases) {
    for (const k of CASE_KEYS) assert.ok(k in c, label + ' ' + c.id + ' lacks ' + k);
    assert.ok(!ids.has(c.id), label + ' duplicate id ' + c.id); ids.add(c.id);
    assert.ok(['tune', 'held'].includes(c.split), label + ' ' + c.id + ' split');
    assert.equal(c.source, 'feedback');
    assert.ok(typeof c.claim === 'string' && c.claim.length >= 3, label + ' ' + c.id + ' claim');
    assert.ok(['en', 'nl', 'fr', 'de'].includes(c.lang), label + ' ' + c.id + ' lang');
    assert.ok(c.expect && (Array.isArray(c.expect.codes) || c.expect.clean || c.expect.noGap), label + ' ' + c.id + ' expect');
    assert.ok(!('host' in c), label + ' ' + c.id + ' must not carry a host name');
    assert.equal(c.claim, scrub(c.claim), label + ' ' + c.id + ' claim is already scrubbed');
  }
}

test('the fake export is a valid veto-feedback/1 file and is clearly marked fake', () => {
  const doc = JSON.parse(fs.readFileSync(FAKE, 'utf8'));
  assert.equal(doc.schema, IN_SCHEMA);
  assert.match(doc.extVersion, /^\d+\.\d+\.\d+$/);
  assert.match(doc.exported, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Array.isArray(doc.entries) && doc.entries.length >= 10);
  assert.match(String(doc._FAKE), /^FAKE TEST DATA/);
  assert.ok(doc.entries.every((e) => /\.example$/.test(e.host)), 'invented hosts only');
});

test('round trip: fake export -> merge -> cases (scrubbed again, de-duplicated, invalid dropped, deterministic split)', () => {
  const { doc, summary } = merge([FAKE]);
  assert.equal(doc.schema, OUT_SCHEMA);
  assert.equal(summary.entriesRead, 14);
  assert.equal(summary.invalid, 2, 'a 2-letter quote and an unknown type');
  assert.equal(summary.duplicates, 1, 'the same wording from a second site');
  assert.equal(doc.cases.length, 11);
  assert.deepEqual(summary.byType, { missed: 7, false_alarm: 4 });
  checkCases(doc.cases, 'fake');
  const text = JSON.stringify(doc);
  for (const secret of ['help@post-track', '470 12 34', '5390', '99887766', '20270123456789', 'ab12?id']) assert.ok(!text.includes(secret), 'merge output still has ' + secret);
  const scam = doc.cases.find((c) => /parcel is held/.test(c.claim));
  assert.ok(scam && scam.expect.codes.includes('impersonation') && !scam.expect.codes.includes('countdown'), 'scam kind maps to the safety codes');
  const p5 = doc.cases.find((c) => c.pattern === 'P5');
  assert.deepEqual(p5.expect.codes, ['cancel_friction']);
  assert.ok(p5.expect.gaps.includes('min_term'));
  for (const k of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']) assert.ok(codesForKind(k).every((c) => core.CODES[c].p === k) && codesForKind(k).length > 0, k);
  assert.ok(codesForKind('other').length > 20, 'no kind chosen: any finding counts');
  assert.deepEqual(merge([FAKE]).doc, doc, 'same input, same output');
  assert.deepEqual(merge([FAKE, FAKE]).doc, doc, 'the same file twice adds nothing');
});

test('merge reads a folder, skips files that are not exports, and a written file loads back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-fb-'));
  try {
    fs.copyFileSync(FAKE, path.join(dir, 'veto-feedback-2027-01-30.json'));
    fs.writeFileSync(path.join(dir, 'notes.json'), '{"hello":1}');
    fs.writeFileSync(path.join(dir, 'broken.json'), '{nope');
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'ignored');
    const { doc, summary } = merge([dir]);
    assert.equal(summary.files, 1);
    assert.equal(summary.skippedFiles.length, 2);
    assert.equal(doc.cases.length, 11);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the split is about 70% tune and 30% held, decided by the site (registrable domain, digits normalised), never by the wording', () => {
  let tune = 0;
  const n = 2000;
  const word = (i) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26), 97 + Math.floor(i / 676));   // letters only: digits are normalised away
  for (let i = 0; i < n; i++) if (splitOf('s' + word(i) + '.example') === 'tune') tune++;
  assert.ok(tune / n > 0.62 && tune / n < 0.78, 'tune share ' + tune / n);
  assert.equal(siteOf('Klas5b.School.example'), 'school.example', 'a subdomain does not make a new site');
  assert.equal(siteOf('www.shop.co.uk'), 'shop.co.uk');
  assert.equal(splitOf('a.tidewell.example'), splitOf('other.tidewell.example'));
  assert.equal(splitOf('shop1.example'), splitOf('shop2.example'), 'digits are normalised');
});

test('merge: every note from one site lands in one half, whatever its wording; the output says it is a regression backlog', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-fb-'));
  try {
    const entries = [];
    for (let i = 0; i < 40; i++) entries.push({ type: 'missed', host: 'page' + i + '.tidewell.example', quote: 'Different wording number ' + i + ' of a template', kind: 'P1', found: [], lang: 'en', date: '2027-01-12', extVersion: '1.0.0' });
    for (let i = 0; i < 40; i++) entries.push({ type: 'missed', host: 'a.lumen' + i + 'z.example', quote: 'Other wording number ' + i + ' of another template', kind: 'P1', found: [], lang: 'en', date: '2027-01-12', extVersion: '1.0.0' });
    const f = path.join(dir, 'x.json');
    fs.writeFileSync(f, JSON.stringify({ schema: IN_SCHEMA, extVersion: '1.0.0', exported: '2027-01-30', entries }));
    const { doc, summary } = merge([f]);
    const first = doc.cases.filter((c) => /template$/.test(c.claim) && /^Different/.test(c.claim));
    assert.equal(first.length, 40);
    assert.equal(new Set(first.map((c) => c.split)).size, 1, 'one site, one half');
    assert.match(summary.purpose, /regression backlog/);
    assert.match(summary.purpose, /not a recall measure/);
    assert.equal(doc.purpose, PURPOSE);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- how Veto does on them: reported, never asserted
function report(label, cases) {
  const rows = cases.map((c) => Object.assign({ c }, judge(c)));
  const part = (xs) => xs.filter((x) => x.ok).length + ' of ' + xs.length;
  const out = [label + ': ' + cases.length + ' cases'];
  for (const split of ['tune', 'held']) {
    const h = rows.filter((x) => x.c.split === split);
    const miss = h.filter((x) => x.c.id.startsWith('fb-miss-')), fa = h.filter((x) => x.c.id.startsWith('fb-ok-'));
    out.push('  ' + split.padEnd(5) + ' misses re-found ' + part(miss) + ', false alarms no longer raised ' + part(fa));
  }
  const byKind = {};
  for (const x of rows.filter((y) => y.c.id.startsWith('fb-miss-'))) { const k = x.c.pattern || 'other'; byKind[k] = byKind[k] || []; byKind[k].push(x); }
  out.push('  misses by kind: ' + (Object.entries(byKind).sort().map(([k, v]) => k + ' ' + part(v)).join(', ') || 'none'));
  console.log(out.join('\n'));
  return rows;
}

test('REPORT ONLY: pass rates on the feedback cases (fake round trip, and the real file when it exists)', () => {
  const { doc } = merge([FAKE]);
  const rows = report('feedback cases from feedback-FAKE.json (invented data, so the rates mean nothing)', doc.cases);
  assert.equal(rows.length, doc.cases.length);
  for (const x of rows) assert.ok(Array.isArray(x.codes), x.c.id);
  if (fs.existsSync(REAL_CASES)) {
    const real = JSON.parse(fs.readFileSync(REAL_CASES, 'utf8'));
    assert.equal(real.schema, OUT_SCHEMA, 'data/feedback-cases.json schema');
    assert.ok(Array.isArray(real.cases));
    checkCases(real.cases, 'data/feedback-cases.json');
    report('feedback cases from data/feedback-cases.json', real.cases);
  } else console.log('data/feedback-cases.json does not exist yet: run tools/merge-feedback.mjs on the exported files first.');
});

test('registrable domain: last two labels, three for co.uk-style names, IP addresses and machine names never kept', () => {
  const r = PURE.feedback.registrable;
  assert.equal(r('shop.example'), 'shop.example');
  assert.equal(r('intranet.firm.example'), 'firm.example');
  assert.equal(r('a.b.c.example'), 'c.example');
  assert.equal(r('klas5b.school.co.uk'), 'school.co.uk');
  assert.equal(r('shop.com.au'), 'shop.com.au');
  assert.equal(r('www.uni.ac.at'), 'uni.ac.at');
  assert.equal(r('localhost'), 'localhost');
  assert.equal(r('192.168.1.20'), '[ip]', 'an IP address says where a person is: never kept');
  assert.equal(r('[::1]'), '[ip]');
  assert.equal(r('printer.local'), '[local]');
  assert.equal(r('nas'), '[local]');
});

test('export: hosts in the file are the registrable domain, also for entries an older version saved with a subdomain', () => {
  const doc = PURE.feedback.exportDoc([{ type: 'missed', host: 'klas5b.mijnschool.example', quote: 'abc' }, { host: 'shop.co.uk' }, null], { version: '1', date: '2027-02-03' });
  assert.equal(doc.entries[0].host, 'mijnschool.example');
  assert.equal(doc.entries[1].host, 'shop.co.uk');
  assert.equal(doc.entries[2], null);
});

test('scrub stays linear on long dotted, dashed and @-runs (no regex backtracking blow-up)', () => {
  for (const s of ['a.b-'.repeat(10000), 'x' + '.y'.repeat(10000), 'a@' + 'b.'.repeat(10000) + 'c', 'ab+.-'.repeat(8000) + '://x',
    'a:'.repeat(10000) + '@x', 'a@'.repeat(10000), 'http://' + 'u@'.repeat(10000) + 'h', 'http://' + 'u'.repeat(20000), 'a:b@[' + '1:'.repeat(10000), '[' + ':'.repeat(20000), 'x' + 'a@b '.repeat(8000)]) {
    const t = performance.now();
    scrub(s);
    assert.ok(performance.now() - t < 1500, `${s.slice(0, 12)}…: ${(performance.now() - t).toFixed(0)} ms`);
  }
  // still does its job on the bounded shapes
  assert.equal(scrub('mail anna.de.vries@mail.example.org now'), 'mail [email] now');
  assert.equal(scrub('see https://a.example/x?y=1'), 'see a.example');
});

test('scrub: national phone numbers written in groups are blanked, whatever separates the groups', () => {
  for (const n of ['0470 12 34 56', '0470/12.34.56', '0470-12-34-56', '02 123 45 67', '01 23 45 67 89', '01.23.45.67.89', '030 12345678', '030/123 456 78', '(030) 12 34 56 78',
    '06-12345678', '06 1234 5678', '020 7946 0958', '+32 470 12 34 56', '0032 470 12 34 56', '+33 (0)1 23 45 67 89', '+49 (0) 30 / 12345-678', '91 123 45 67', '612 34 56 78', '22 123 45 67']) {
    const out = scrub('call ' + n + ' today');
    assert.ok(out.includes('[phone]') && !/\d{4}/.test(out), n + ' -> ' + out);
  }
});

test('scrub: prices, dates, times, years and opening hours stay', () => {
  for (const t of ['total 12 345 678 €', '€ 1 234 567,89', 'EUR 12.345.678,00', '1,234,567.00 USD', 'from 1.299,00 EUR to 2.499,00 EUR', 'on 12/05/2026', 'on 12.05.2026 at 14:30',
    '12/05/2026 - 31/12/2026', 'valid 01.01.26 - 31.12.26', 'open 09:00 - 18:00', 'Mon-Fri 9.00-12.30 and 13.30-18.00', 'since 1999, again in 2024 and 2025', '2024-2025', 'room 12, floor 3']) {
    assert.equal(scrub(t), t);
  }
});
