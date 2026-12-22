// Extension storage and privacy: settings read failures, one serialized writer, narrow patches, the feedback log's
// delete-vs-pending-write race, and the tighter scrub (short codes, bare-domain queries, IP addresses).
// Run: node --test test/ext-storage.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function sandbox(initial, { delay = 0 } = {}) {
  const store = Object.assign({}, initial);
  const flags = { failGet: false, failSet: false };
  const wait = () => new Promise((r) => setTimeout(r, delay));
  const local = {
    get: async (k) => { await wait(); if (flags.failGet) throw new Error('read failed'); return k in store ? { [k]: JSON.parse(JSON.stringify(store[k])) } : {}; },
    set: async (o) => { await wait(); if (flags.failSet) throw new Error('write failed'); for (const k of Object.keys(o)) store[k] = JSON.parse(JSON.stringify(o[k])); },
    remove: async (k) => { await wait(); delete store[k]; }
  };
  const ctx = vm.createContext({ console, URL, Intl, setTimeout, Promise, navigator: { language: 'en' }, chrome: { storage: { local }, runtime: { getManifest: () => ({ version: '9.9.9' }) } } });
  for (const f of ['lib/strings.js', 'lib/settings.js', 'lib/feedback.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'extension', f), 'utf8'), ctx, { filename: f });
  return { X: ctx.Veto.ext, store, flags };
}
const plain = (o) => JSON.parse(JSON.stringify(o));

test('a settings read failure is not "defaults": minor protection stays on, an error is flagged, and nothing is overwritten', async () => {
  const { X, store, flags } = sandbox({ settings: { v: 1, minor: true, feedbackLog: false, pausedHosts: ['a.example'] } });
  const good = await X.settings.load();
  assert.equal(good.minor, true); assert.ok(!good.loadError);
  flags.failGet = true;
  const again = await X.settings.load();
  assert.equal(again.loadError, true); assert.equal(again.minor, true, 'the last good settings are kept');
  const fresh = sandbox({ settings: { minor: true } }); fresh.flags.failGet = true;
  const first = await fresh.X.settings.load();
  assert.equal(first.loadError, true); assert.equal(first.minor, true, 'with nothing known, children are protected, not the adult defaults');
  await assert.rejects(X.settings.save({ lang: 'nl' }), /read failed/);
  flags.failGet = false;
  assert.deepEqual(plain(store.settings), { v: 1, minor: true, feedbackLog: false, pausedHosts: ['a.example'] }, 'a failed read never writes defaults over the stored settings');
  assert.ok(!('loadError' in X.settings.normalize({ loadError: true })), 'the error flag is never stored');
});

test('concurrent saves are serialized: none is lost', async () => {
  const { X, store } = sandbox({}, { delay: 5 });
  await Promise.all([X.settings.save({ minor: true }), X.settings.save({ lang: 'fr' }), X.settings.save({ pauseScreen: false }), X.settings.save({ mode: 'card' })]);
  assert.equal(store.settings.minor, true); assert.equal(store.settings.lang, 'fr'); assert.equal(store.settings.pauseScreen, false); assert.equal(store.settings.mode, 'card');
});

test('host and "not a trick" helpers are narrow patches: a stale copy can not undo an unrelated or concurrent change', async () => {
  const { X, store } = sandbox({ settings: { lang: 'en', minor: false } });
  const S = X.settings;
  const stale = await S.load();
  await S.save({ minor: true, lang: 'de' });                         // changed after the stale copy was read
  await S.save(S.withHost(stale, 'www.news.example', true));
  assert.equal(store.settings.minor, true); assert.equal(store.settings.lang, 'de');
  assert.deepEqual(plain(store.settings.pausedHosts), ['www.news.example'], 'the exact host: www and the bare name are not merged');
  assert.deepEqual(Object.keys(S.withHost(stale, 'x.example', true)), ['pausedHosts'], 'only the one list is in the patch');
  // two stale edits on the same list both survive, because the edit is applied to the freshest stored list
  await Promise.all([S.save(S.withHost(stale, 'a.example', true)), S.save(S.withHost(stale, 'b.example', true))]);
  assert.deepEqual(plain(store.settings.pausedHosts), ['a.example', 'b.example', 'www.news.example']);
  await S.save(S.withNotTrick(stale, 'a.example', 'countdown', true));
  await S.save(S.withNotTrick(stale, 'a.example', 'fake_urgency', true));
  assert.deepEqual(plain(store.settings.notTricks), ['a.example|countdown', 'a.example|fake_urgency']);
  await S.save(S.withoutHostNotTricks(stale, 'a.example'));
  assert.deepEqual(plain(store.settings.notTricks), []);
  await S.save({ evil: 1, enabled: false });
  assert.ok(!('evil' in store.settings));
});

const entry = (n) => ({ type: 'missed', host: 'a.example', quote: 'wording number ' + n, kind: '', found: [], lang: 'en' });

test('feedback log: simultaneous adds all land; Delete all wins over adds queued before it and loses to later ones', async () => {
  const { X, store } = sandbox({ settings: { feedbackLog: true } }, { delay: 3 });
  const F = X.feedback;
  await Promise.all([F.add(entry(1)), F.add(entry(2)), F.add(entry(3))]);
  assert.equal(store.feedback.length, 3);
  const pending = [F.add(entry(4)), F.add(entry(5))];
  const cleared = F.clear();
  const after = F.add(entry(6));
  assert.deepEqual(await Promise.all(pending), [false, false], 'notes queued before the delete do not come back');
  assert.equal(await cleared, true);
  assert.equal(await after, true);
  assert.deepEqual(plain(store.feedback).map((e) => e.quote), ['wording number 6']);
});

test('feedback log: results are honest (duplicate, off, failed read, failed write)', async () => {
  const { X, store, flags } = sandbox({ settings: { feedbackLog: true } });
  const F = X.feedback;
  assert.equal(await F.addEx(entry(1)), 'saved');
  assert.equal(await F.addEx(entry(1)), 'duplicate');
  assert.equal(await F.addEx({ type: 'missed', host: 'a.example', quote: 'x' }), 'invalid');
  flags.failSet = true;
  assert.equal(await F.addEx(entry(2)), 'error'); assert.equal(await F.add(entry(2)), false);
  flags.failSet = false; flags.failGet = true;
  assert.equal(await F.addEx(entry(3)), 'error', 'a failed read is not an empty log');
  flags.failGet = false;
  assert.equal(store.feedback.length, 1, 'the earlier note was not overwritten');
  await X.settings.save({ feedbackLog: false });
  assert.equal(await F.addEx(entry(4)), 'off');
});

test('scrub: short codes named by the words around them, in four languages', () => {
  const sc = (s) => sandbox().X.feedback.scrub(s);
  const hide = [
    ['your code: 4821 expires', '4821'], ['Your verification code is 482913', '482913'], ['PIN 7391 do not share', '7391'],
    ['OTP A1B2C3 now', 'A1B2C3'], ['verificatiecode 12 34 56 invoeren', '12 34'], ['Ihr Bestätigungscode lautet 4821', '4821'],
    ['votre code de vérification est 55-20', '55-20'], ['SMS-code: 9832', '9832'], ['wachtwoord: abc123x', 'abc123x'], ['token=T0k3nValue', 'T0k3nValue'],
    ['mot de passe 8841zz', '8841zz'], ['passcode 123-456', '123-456']
  ];
  for (const [input, gone] of hide) { const out = sc(input); assert.ok(!out.includes(gone) && out.includes('[code]'), input + ' -> ' + out); }
  const keep = ['Use the code before checkout ends in 09:59.', 'Pay €24.99 today, then €9.99/month.', 'Enter your postal code in the box.', 'Nog 3 plaatsen vrij.', 'Ends in 10:30:15, 4 left.', 'Section 4 of the pin tray guide.'];
  for (const k of keep) assert.equal(sc(k), k);
});

test('scrub: bare-domain query strings and fragments, and complete URL parts, are removed', () => {
  const sc = (s) => sandbox().X.feedback.scrub(s);
  assert.equal(sc('open shop.example?token=abc123 now'), 'open shop.example now');
  assert.equal(sc('open shop.example/#access_token=zz now'), 'open shop.example now');
  assert.equal(sc('see www.shop.example#frag today'), 'see shop.example today');
  assert.equal(sc('https://user:pw@shop.example:8443/a/b?c=d#e'), 'shop.example');
  assert.equal(sc('mail me@shop.example please'), 'mail [email] please');
  assert.equal(sc('Is it shop.example?'), 'Is it shop.example?', 'a sentence ending in a question mark is not a query string');
  assert.equal(sc('e.g. 3.5 stars, v2.1.0'), 'e.g. 3.5 stars, v2.1.0');
});

test('scrub: IP addresses are removed (v4 with port or path, v6), times and versions stay', () => {
  const sc = (s) => sandbox().X.feedback.scrub(s);
  for (const [input, gone] of [['from 192.168.1.20 today', '192.168'], ['at 10.0.0.5:8080/admin ok', '10.0.0.5'], ['http://192.168.0.1/setup?x=1 ok', '192.168'], ['host 2001:db8::ff00:42:8329 up', '2001'], ['to [::1]:3000 now', '::1'], ['fe80::1 link', 'fe80']]) {
    const out = sc(input); assert.ok(!out.includes(gone) && out.includes('[ip]'), input + ' -> ' + out);
  }
  for (const k of ['Offer ends 09:59:30 sharp', 'Version 1.2.3 released', 'Pay 1.299.999 total']) assert.equal(sc(k), k.replace(/1\.299\.999/, sc('1.299.999')));
});

test('feedback hosts: the stored host is the registrable domain; IPs and local names are not kept; export scrubs old entries too', () => {
  const { X } = sandbox();
  const F = X.feedback;
  assert.equal(F.clean({ type: 'missed', host: '192.168.1.20', quote: 'abc def' }).host, '[ip]');
  assert.equal(F.clean({ type: 'missed', host: 'https://[::1]:3000/', quote: 'abc def' }).host, '[ip]');
  assert.equal(F.clean({ type: 'missed', host: 'a.b.gouv.fr', quote: 'abc def' }).host, 'b.gouv.fr');
  const doc = F.exportDoc([{ type: 'missed', host: 'x.y.example', quote: 'call me, code: 4821, at 10.0.0.5' }], { version: '1', date: '2027-01-01' });
  assert.equal(doc.entries[0].host, 'y.example');
  assert.ok(!/4821|10\.0\.0\.5/.test(doc.entries[0].quote));
});

test('exemptions are per exact host: www and the bare name are different sites', async () => {
  const { X } = sandbox({ settings: { v: 1, pausedHosts: ['shop.example'], notTricks: ['shop.example|countdown'] } });
  const s = await X.settings.load();
  assert.equal(X.settings.isPaused(s, 'shop.example'), true);
  assert.equal(X.settings.isPaused(s, 'www.shop.example'), false, 'an exemption for one origin never covers another');
  assert.equal(X.settings.isNotTrick(s, 'www.shop.example', 'countdown'), false);
  assert.equal(X.settings.isNotTrick(s, 'shop.example', 'countdown'), true);
});

test('the 501st exception is refused out loud (code "limit"), not silently dropped; removing one makes room', async () => {
  const hosts = Array.from({ length: 500 }, (_, i) => 'h' + String(i).padStart(3, '0') + '.example');
  const nots = hosts.map((h) => h + '|countdown');
  const { X, store } = sandbox({ settings: { pausedHosts: hosts, notTricks: nots } });
  const S = X.settings;
  const cur = await S.load();
  assert.equal(cur.pausedHosts.length, 500); assert.equal(cur.notTricks.length, 500);
  await assert.rejects(S.save(S.withHost(cur, 'extra.example', true)), (e) => e && e.code === 'limit');
  await assert.rejects(S.save(S.withNotTrick(cur, 'extra.example', 'countdown', true)), (e) => e && e.code === 'limit');
  assert.equal(store.settings.pausedHosts.length, 500, 'nothing was changed');
  assert.ok(!store.settings.notTricks.includes('extra.example|countdown'));
  // an entry that is already there is not a new one; removing one makes room
  await S.save(S.withNotTrick(cur, hosts[0], 'countdown', true));
  await S.save(S.withHost(cur, hosts[0], false));
  await S.save(S.withHost(cur, 'extra.example', true));
  assert.ok(store.settings.pausedHosts.includes('extra.example'));
});

// Up to 1.0.1 "www." was cut off before a host was saved, so those entries no longer match the site they were saved on.
test('migration: a record without a schema version gets the www. twin of each bare site, once', async () => {
  const { X, store } = sandbox({ settings: { minor: true, pausedHosts: ['shop.example', 'www.a.example', 'mail.b.example', 'b.co.uk', '192.168.1.4', 'localhost'], notTricks: ['shop.example|countdown'] } });
  const s = await X.settings.load();
  assert.deepEqual(plain(store.settings.pausedHosts).sort(), ['192.168.1.4', 'b.co.uk', 'localhost', 'mail.b.example', 'shop.example', 'www.a.example', 'www.b.co.uk', 'www.shop.example']);
  assert.deepEqual(plain(store.settings.notTricks).sort(), ['shop.example|countdown', 'www.shop.example|countdown']);
  assert.equal(store.settings.v, 1);
  assert.equal(store.settings.minor, true, 'nothing else changes');
  assert.equal(X.settings.isPaused(s, 'www.shop.example'), true);
  // a second load changes nothing, and a twin the person removes stays removed
  await X.settings.save(X.settings.withHost(await X.settings.load(), 'www.shop.example', false));
  await X.settings.load();
  assert.ok(!store.settings.pausedHosts.includes('www.shop.example'));
});

test('migration: a fresh install is versioned at once; a save over an old record migrates it first', async () => {
  const fresh = sandbox({});
  await fresh.X.settings.load();
  assert.equal(fresh.store.settings.v, 1);
  await fresh.X.settings.save({ pausedHosts: ['shop.example'] });
  await fresh.X.settings.load();
  assert.deepEqual(plain(fresh.store.settings.pausedHosts), ['shop.example'], 'what is saved now is saved as it is');
  const old = sandbox({ settings: { pausedHosts: ['shop.example'] } });
  await old.X.settings.save({ lang: 'nl' });
  assert.deepEqual(plain(old.store.settings.pausedHosts).sort(), ['shop.example', 'www.shop.example']);
  assert.equal(old.store.settings.lang, 'nl');
});

test('migration: a full list keeps every original; twins only use the room that is left', async () => {
  const hosts = Array.from({ length: 499 }, (_, i) => 'h' + i + '.example');
  const { X, store } = sandbox({ settings: { pausedHosts: hosts } });
  await X.settings.load();
  assert.equal(store.settings.pausedHosts.length, 500);
  for (const h of hosts) assert.ok(store.settings.pausedHosts.includes(h), h);
});

test('the hidden-card memory holds host and time only, for an hour, at most 50, and goes with Veto switched off', async () => {
  const now = Date.now();
  const old = { 'gone.example': now - 61 * 60000, 'kept.example': now - 59 * 60000, 'bad.example': 'x' };
  const { X, store } = sandbox({ settings: { v: 1 }, hidden: old });
  const H = X.settings.hidden;
  assert.deepEqual(Object.keys(await H.load()), ['kept.example']);
  await H.set('Shop.Example', true);
  assert.equal(H.has(await H.load(), 'shop.example'), true);
  assert.equal(H.has(await H.load(), 'www.shop.example'), false);
  assert.ok(!('gone.example' in store.hidden), 'an expired entry is dropped from storage at the next write');
  for (const [k, v] of Object.entries(store.hidden)) assert.equal(typeof v, 'number', k);
  for (let i = 0; i < 60; i++) await H.set('h' + i + '.example', true);
  assert.equal(Object.keys(store.hidden).length, 50);
  await H.set('h59.example', false);
  assert.equal(H.has(await H.load(), 'h59.example'), false);
  await X.settings.save({ enabled: false });
  assert.ok(!store.hidden || !Object.keys(store.hidden).length);
});
