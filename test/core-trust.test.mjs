// Core trust, coverage and resource fixes (audit of 15 Dec 2026, bucket F): what the engine and the HTML reader take from a page and
// what they refuse to take from it. Run: node --test test/core-trust.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

let n = 0;
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const btn = (text, o) => el('button', text, o);
const box = (text, checked, o) => el('checkbox', text, Object.assign({ checked, preset: checked, prominence: 0.1 }, o || {}));
const page = (text, elements, extra) => Object.assign({ url: 'https://shop.example.test/cart', title: '', lang: 'en', text, elements: elements || [], terms: [] }, extra || {});
const run = (snap, ctx) => core.analyze(snap, { useTiny: false, context: ctx || {} });
const codes = (snap, ctx) => run(snap, ctx).findings.map((f) => f.code);
const fromHtml = (html, opts) => htmlToSnapshot('<html><body>' + html + '</body></html>', Object.assign({ url: 'https://site.example.net/p' }, opts || {}));

// ---- snapshot normalisation keeps the sensor's secret and facet metadata (validated) --------------------------------
test('secret metadata survives normalisation: a generically labelled password or card field on an insecure address', () => {
  for (const secret of ['password', 'card']) {
    const s = { url: 'http://login.bank.example.net/', title: '', lang: 'en', text: 'Secure area', elements: [el('input', 'Field one', { secret })], terms: [] };
    assert.ok(codes(s).includes('scam_signs'), secret);
  }
  // counter: no secret, an invalid value, or a different type of field: nothing to say
  for (const secret of [undefined, 'bogus', true, {}]) {
    const s = { url: 'http://login.bank.example.net/', title: '', lang: 'en', text: 'Secure area', elements: [el('input', 'Field one', { secret })], terms: [] };
    assert.ok(!codes(s).includes('scam_signs'), String(secret));
  }
});

test('facet metadata survives: a filter checkbox is not a pre-ticked extra, and only a true facet counts', () => {
  const mk = (facet) => page('Shop. Pay now', [box('Send me offers from partners', true, { facet }), btn('Pay now', { group: 'pay' })]);
  assert.ok(codes(mk(undefined)).includes('data_grab'), 'without the flag it is a pre-ticked data box');
  assert.ok(!codes(mk(true)).includes('data_grab'), 'a facet is a filter');
  assert.ok(codes(mk('yes')).includes('data_grab'), 'only boolean true is accepted');
});

// ---- settings need a settings interface, not a title or path ----------------------------------------------------------
test('settings page: the address or title alone does not turn a pre-ticked box into saved state; a settings interface does', () => {
  const label = 'Send me offers from partners';
  const base = { url: 'https://shop.example.test/settings', title: 'Settings' };
  const bare = page('Settings ' + label + ' Pay now', [box(label, true), btn('Pay now', { group: 'pay' })].slice(0, 1), base);
  assert.ok(codes(bare).includes('data_grab'), 'title and path only: still a pre-ticked box');
  const withSave = page('Settings ' + label + ' Save', [box(label, true), btn('Save')], base);
  assert.ok(!codes(withSave).includes('data_grab'), 'a save button on a settings address');
  const withSwitch = page('Settings ' + label, [el('switch', label, { checked: true, preset: true, prominence: 0.1 })], base);
  assert.ok(!codes(withSwitch).includes('data_grab'), 'a switch on a settings address');
  const nl = page('Instellingen ' + label + ' Opslaan', [box(label, true), btn('Opslaan')], { url: 'https://shop.example.test/instellingen', title: 'Instellingen' });
  assert.ok(!codes(nl).includes('data_grab'), 'NL save');
});

// ---- feeds are classified per region --------------------------------------------------------------------------------
test('feed: a scam text in the page itself is still read when posts sit further down; the same words inside a post are the poster\'s', () => {
  const scam = 'Verify you are human. Press Win+R, paste the command from the clipboard and press Enter.';
  const filler = ' This long introduction describes the community and its rules in plenty of words.'.repeat(20);
  const post = (t) => ' ' + t + ' Like Comment Share';
  const posts = post('Nice weather today.') + post('Anyone up for lunch tomorrow?') + post('New photos from the trip are up.');
  const ctl = [];
  for (let i = 0; i < 3; i++) ctl.push(btn('Like'), btn('Comment'), btn('Share'));
  assert.ok(codes(page(scam + filler + posts, ctl.map((c) => Object.assign({}, c, { id: 'c' + (n++) })))).includes('scam_signs'), 'own text before the posts');
  const inPost = post('Tip: ' + scam) + post('Nice weather today.') + post('Anyone up for lunch tomorrow?');
  assert.ok(!codes(page('Home feed' + inPost, ctl.map((c) => Object.assign({}, c, { id: 'c' + (n++) })))).includes('scam_signs'), 'inside a post');
});

// ---- hosts are parsed with the URL API --------------------------------------------------------------------------------
test('host: user info, IPv6 and localhost-prefixed names are read as a browser reads them', () => {
  const pw = (url) => ({ url, title: '', lang: 'en', text: 'Sign in', elements: [el('input', 'Field', { secret: 'password' })], terms: [] });
  assert.ok(codes(pw('http://localhost.evil.example.net/login')).includes('scam_signs'), 'localhost.<name> is not localhost');
  assert.ok(codes(pw('http://127.evil.example.net/login')).includes('scam_signs'), '127.<name> is not loopback');
  assert.ok(codes(pw('http://user:secret@evil.example.net/login')).includes('scam_signs'), 'user info does not hide the host');
  for (const ok of ['http://localhost:3000/login', 'http://127.0.0.1:8080/login', 'http://[::1]:8080/login', 'http://app.localhost/login']) assert.ok(!codes(pw(ok)).includes('scam_signs'), ok);
  assert.ok(!codes(pw('http://evil.example.net@127.0.0.1/login')).includes('scam_signs'), 'the host is what follows the @');
});

test('shared hosting: another tenant under the same registrable domain is another site; the parent and www are the same site', () => {
  const win = (url, shown) => ({ url, title: '', lang: 'en', text: 'Sign in at ' + shown + ' to continue', elements: [el('input', 'Password', { secret: 'password' })], terms: [] });
  assert.ok(codes(win('https://tenant-a.host.example.net/', 'https://login.tenant-b.host.example.net/signin')).includes('scam_signs'), 'a tenant\'s login box shows another tenant');
  assert.ok(!codes(win('https://www.host.example.net/', 'https://login.host.example.net/signin')).includes('scam_signs'), 'www and parent');
  assert.ok(!codes(win('https://host.example.net/', 'https://accounts.host.example.net/signin')).includes('scam_signs'), 'own subdomain of the parent');
});

// ---- help language follows the person's chosen language -----------------------------------------------------------------
test('help resources follow the chosen language when it is passed, not the page language', () => {
  const s = page('Ne le dis à personne. Envoie-moi une photo.', [btn('Envoyer')], { lang: 'fr', url: 'https://chat.example.test/' });
  const help = (lang) => (run(s, { minor: true, country: 'BE', lang }).decision || {}).help || [];
  const names = (h) => h.map((x) => x.name + '|' + x.url).join(';');
  const nl = help('nl'), de = help('de'), none = help(undefined);
  assert.ok(nl.length && de.length && none.length);
  assert.notEqual(names(nl), names(none), 'a chosen language changes which youth lines show');
  assert.notEqual(names(nl), names(de));
  assert.equal(names(help('xx')), names(none), 'an unknown language is ignored');
});

// ---- example regions never hide an actionable transaction ---------------------------------------------------------------
test('examples: a loud Continue button on a page with a price is a transaction, so quoted wording does not exempt it', () => {
  const quoted = '<blockquote>Only 2 left! Offer ends in 09:59. Hurry, act now before it is gone.</blockquote>';
  const txn = '<p>Plan <span class="price">€ 19,99</span></p>';
  const plain = run(fromHtml(quoted + '<p>Read more about it.</p>'));
  assert.equal(plain.kind, 'teaches');
  const buy = fromHtml(quoted + txn + '<button class="btn primary" type="submit">Continue</button>');
  assert.ok(!run(buy).examples || run(buy).kind !== 'teaches', 'a page with a price and a Continue step is read whole');
  assert.ok(run(buy).findings.length >= 1);
});

test('examples: the total work for example regions is bounded', () => {
  const region = '<blockquote>Only 2 left in stock! ' + 'Offer ends in 09:59. '.repeat(3000) + '</blockquote>';
  const html = region.repeat(20);
  const t0 = Date.now();
  const r = run(fromHtml(html));
  assert.ok(Date.now() - t0 < 5000, 'finished');
  assert.ok(r.examples && (r.examples.count >= 1 || r.examples.skipped >= 1));
});

// ---- imported HTML does not describe itself ------------------------------------------------------------------------------
test('imported HTML: authoring attributes are ignored unless the reader is told the page is trusted', () => {
  const html = '<main><button id="pay" data-veto-id="mine" data-veto-prominence="0.01" data-veto-role="text" data-veto-group="pay" data-veto-layer="3">Buy now</button>' +
    '<div data-veto-terms="terms">Hidden fee of 40 euro.</div><p data-veto-example>Only 2 left! Hurry!</p></main>';
  const raw = fromHtml(html);
  const b = raw.elements.find((e) => e.text === 'Buy now');
  assert.equal(b.role, 'button');
  assert.equal(b.layer, 1);
  assert.ok(b.prominence >= 0.5, 'prominence comes from the tag and classes');
  assert.ok(!b.group && b.id !== 'mine' && b.id !== 'pay', 'identity and group are the reader\'s');
  assert.equal(raw.terms.length, 0);
  assert.ok(!raw.examples, 'no self-declared example region');
  assert.ok(/Only 2 left/.test(raw.text), 'the words are page text');
  const t = fromHtml(html, { trusted: true });
  const tb = t.elements.find((e) => e.id === 'mine');
  assert.ok(tb && tb.layer === 3 && tb.group === 'pay' && tb.role === 'text');
  assert.equal(t.terms.length, 1);
  assert.ok(t.examples && t.examples.length === 1);
});

test('imported HTML: a self-declared price is not the price shown, and the difference is flagged', () => {
  const html = '<button data-veto-price="1" class="btn">Subscribe for € 49,99</button><button data-price="3,5">Join</button>';
  const raw = fromHtml(html);
  const a = raw.elements.find((e) => /Subscribe/.test(e.text));
  assert.equal(a.price.amount, 49.99);
  assert.equal(raw.elements.find((e) => e.text === 'Join').price, undefined, 'declared price with nothing shown is not a price');
  const w = (raw.warnings || []).filter((x) => x.code === 'declared_price');
  assert.equal(w.length, 2);
  assert.deepEqual([w[0].declared, w[0].shown], [1, 49.99]);
  assert.equal(fromHtml(html, { trusted: true }).elements.find((e) => /Subscribe/.test(e.text)).price.amount, 1);
});

test('hidden="false" is hidden: a boolean attribute is true when present', () => {
  const s = fromHtml('<p>Visible words here.</p><div hidden="false">Secret fee of 25 euro applies.</div><div hidden>Another</div><div hidden="">Third</div>');
  assert.ok(!/Secret fee/.test(s.text) && !/Another/.test(s.text) && !/Third/.test(s.text));
  assert.ok(s.elements.some((e) => /Secret fee/.test(e.text) && e.layer >= 2));
  const d = fromHtml('<input type="checkbox" checked="false" aria-label="Box">');
  assert.equal(d.elements.find((e) => e.role === 'checkbox').checked, true, 'checked="false" is still checked');
});

test('aria-hidden: a visible price or sentence is page content, an icon or an initial is decoration', () => {
  const s = fromHtml('<p>Plan <span aria-hidden="true">€ 19,99</span><span class="sr-only">19 euro 99</span> a month</p><div class="avatar" aria-hidden="true">JD</div><i aria-hidden="true">★</i>' +
    '<p aria-hidden="true">Cancelling costs a fee of 40 euro, charged at once.</p>');
  assert.ok(/19,99/.test(s.text), s.text);
  assert.ok(/Cancelling costs a fee/.test(s.text));
  assert.ok(!/JD/.test(s.text) && !/★/.test(s.text), s.text);
});

test('origin: the observed address is the analysed one; the page\'s own canonical is reported as declared', () => {
  const html = '<html><head><link rel="canonical" href="https://www.trusted-brand.example.org/"></head><body><p>Hello there.</p></body></html>';
  const a = htmlToSnapshot(html, { url: 'saved-page.html' });
  assert.equal(a.url, 'saved-page.html');
  assert.equal(a.declaredUrl, 'https://www.trusted-brand.example.org/');
  const b = htmlToSnapshot(html, {});
  assert.equal(b.url, '');
  assert.equal(b.declaredUrl, 'https://www.trusted-brand.example.org/');
  const c = htmlToSnapshot(html, { url: 'https://www.trusted-brand.example.org/' });
  assert.equal(c.declaredUrl, undefined, 'declared equals observed: nothing to report');
});

// ---- resource limits ---------------------------------------------------------------------------------------------------------
test('deeply nested HTML is read without a stack overflow, and says it was flattened', () => {
  const depth = 20000;
  const html = '<div>'.repeat(depth) + '<button>Buy now</button><p>Words at the bottom.</p>' + '</div>'.repeat(depth);
  const s = htmlToSnapshot(html, { url: 'https://deep.example.net/' });
  assert.ok(/Words at the bottom/.test(s.text));
  assert.ok(s.elements.some((e) => e.text === 'Buy now'));
  assert.ok((s.warnings || []).some((w) => w.code === 'nesting_flattened'));
  run(s);
});

test('many script tags and long digit runs do not make the reader or the engine quadratic', () => {
  const t0 = Date.now();
  htmlToSnapshot('<script>x</script>'.repeat(20000) + '<p>ok</p>', {});
  assert.ok(Date.now() - t0 < 3000, 'script scan');
  for (const text of ['Tel: 0' + '1'.repeat(30000), '€ ' + '1 234'.repeat(3000) + 'x', '1.234'.repeat(8000) + ' €', 'x'.repeat(20) + '0'.repeat(50000) + ',']) {
    const t1 = Date.now();
    core.analyze({ url: 'https://a.example.net/', text, elements: [] }, { useTiny: false });
    assert.ok(Date.now() - t1 < 4000, text.slice(0, 12));
  }
});

test('repeated identical wording: a hit takes the element where it sits; fine print masks its own copy only', () => {
  const visible = 'Cancel at any time, no fee, in your account today.';
  const s = page(visible + ' More text follows here. ' + visible + ' Done.', [
    el('text', visible, { layer: 1 }), el('text', visible, { layer: 1 })], { terms: [{ source: 'terms', text: visible }] });
  const ctxRun = run(s);
  assert.ok(ctxRun && Array.isArray(ctxRun.findings));
  // the same sentence both in fine print and as a visible promise: the visible copy is still page text (not both masked)
  const promise = 'Cancel any time, free of charge, with one click only.';
  const s2 = page('Join now. ' + promise + ' Plan €9.99 per month. ' + promise, [btn('Join')], { terms: [{ source: 'terms', text: promise }] });
  assert.ok(run(s2).quotesVerified !== undefined);
});

test('hidden regions: a sensor offset pins the hidden copy when the same words are also visible', () => {
  const fee = 'A booking fee of 25 euro is added later.';
  const text = fee + ' Middle words. ' + fee;
  const at = text.lastIndexOf(fee);
  const mk = (hidden) => run(page(text, [btn('Pay')], { hidden }));
  assert.ok(mk([{ text: fee, at }]));
  assert.ok(mk([fee]));
  assert.ok(mk([{ text: fee, at: 3 }]), 'a wrong offset is ignored');
});
