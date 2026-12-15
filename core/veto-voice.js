/* Veto voice: reads Veto's own words aloud with the voices already on the device (speechSynthesis).
   No network voices are needed or requested; nothing is recorded or sent.

   Veto.voice.available(lang?) -> boolean   speech works here (and, with lang, a matching voice is installed)
   Veto.voice.speak(text, lang, { rate, onstart, onend }) -> { ok, reason?, voice?, matched? }
       reason: 'unsupported' (no speechSynthesis) | 'empty' (no text) | 'no-local-voice' (no on-device voice; never a network voice)
       matched: false when no voice for that language exists. speak() then does NOT fall back to the default voice: it refuses to read (ok: false, reason 'no-local-voice', matched: false), so nothing is read by a wrong-language or network voice
   Veto.voice.stop()            stops anything Veto is reading
   Veto.voice.speaking()        -> boolean
   Veto.voice.pickVoice(lang)   -> SpeechSynthesisVoice | null   (nl: nl-BE, then nl-*; fr: fr-BE, then fr-*; de: de-DE, de-AT, de-CH, de-BE, de-*; en: en-IE, en-GB, en-*)
   Veto.voice.setRate(r) / getRate()   0.5 .. 1.5, default 0.95; remembered in localStorage when allowed

   UMD; safe to require() in Node (no DOM or speech access at load). */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const PREF = {
    en: ['en-IE', 'en-GB', 'en-US', 'en'],
    nl: ['nl-BE', 'nl-NL', 'nl'],
    fr: ['fr-BE', 'fr-FR', 'fr-CA', 'fr-CH', 'fr'],
    de: ['de-DE', 'de-AT', 'de-CH', 'de-BE', 'de-LU', 'de']
  };
  const BCP = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' };
  const RATE_KEY = 'veto.voice.rate';
  let rate = 0.95;
  let rateLoaded = false;
  let session = 0;          // increases on every speak/stop, so callbacks of an old reading are ignored
  let current = null;       // { id, onend }
  let keepAlive = 0;

  function synth() {
    try { return root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function' ? root.speechSynthesis : null; } catch (e) { return null; }
  }
  function norm(lang) {
    const l = String(lang || '').slice(0, 2).toLowerCase();
    return l === 'nl' || l === 'fr' || l === 'de' ? l : 'en';
  }
  function voices() {
    const s = synth();
    if (!s) return [];
    try { return s.getVoices() || []; } catch (e) { return []; }
  }
  function tag(v) { return String((v && v.lang) || '').replace('_', '-').toLowerCase(); }

  /** Best installed on-device voice for a language. Network voices are never used: the page promises that nothing leaves the device. */
  function pickVoice(lang) {
    const L = norm(lang);
    const list = voices();
    if (!list.length) return null;
    const prefs = PREF[L];
    let best = null, bestScore = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i], t = tag(v);
      if (t.slice(0, 2) !== L || v.localService !== true) continue;
      let score = 0;
      for (let k = 0; k < prefs.length; k++) {
        const p = prefs[k].toLowerCase();
        if (t === p || (p.length === 2 && t.slice(0, 2) === p)) { score = (prefs.length - k) * 10; break; }
      }
      if (v.default) score += 1;
      if (score > bestScore) { best = v; bestScore = score; }
    }
    return best;
  }

  function available(lang) {
    if (!synth()) return false;
    if (lang == null) {   // any language: true while the voice list is still loading, or when one on-device voice exists
      const all = voices();
      return !all.length || all.some(function (x) { return x.localService === true; });
    }
    return !!pickVoice(lang);
  }

  function loadRate() {
    if (rateLoaded) return;
    rateLoaded = true;
    try {
      const v = parseFloat(root.localStorage && root.localStorage.getItem(RATE_KEY));
      if (isFinite(v)) rate = clampRate(v);
    } catch (e) { /* storage blocked: keep the default */ }
  }
  function clampRate(r) { r = Number(r); return isFinite(r) ? Math.min(1.5, Math.max(0.5, r)) : 0.95; }
  function setRate(r) {
    rate = clampRate(r);
    rateLoaded = true;
    try { if (root.localStorage) root.localStorage.setItem(RATE_KEY, String(rate)); } catch (e) { /* ignore */ }
    return rate;
  }
  function getRate() { loadRate(); return rate; }

  // Long utterances get cut off in some browsers: read sentence by sentence (max ~220 characters a piece).
  function chunks(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const parts = clean.match(/[^.!?;:]+[.!?;:]*\s*/g) || [clean];
    const out = [];
    let buf = '';
    parts.forEach(function (p) {
      if ((buf + p).length > 220 && buf) { out.push(buf.trim()); buf = ''; }
      if (p.length > 220) {
        const words = p.split(' ');
        words.forEach(function (w) { if ((buf + ' ' + w).length > 220 && buf) { out.push(buf.trim()); buf = ''; } buf += (buf ? ' ' : '') + w; });
      } else buf += p;
    });
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function finish(id, how) {
    if (!current || current.id !== id) return;
    const cb = current.onend;
    current = null;
    if (keepAlive) { clearInterval(keepAlive); keepAlive = 0; }
    if (typeof cb === 'function') { try { cb(how); } catch (e) { /* ignore */ } }
  }

  function stop() {
    const s = synth();
    const was = current;
    session++;
    if (s) { try { s.cancel(); } catch (e) { /* ignore */ } }
    if (was) finish(was.id, 'stopped');
  }

  function speak(text, lang, o) {
    o = o || {};
    const s = synth();
    if (!s) return { ok: false, reason: 'unsupported' };
    const parts = chunks(text);
    if (!parts.length) return { ok: false, reason: 'empty' };
    stop();
    loadRate();
    const L = norm(lang);
    const v = pickVoice(L);
    if (!v) return { ok: false, reason: 'no-local-voice', matched: false };   // never fall back to a network voice
    const r = o.rate != null ? clampRate(o.rate) : rate;
    const id = ++session;
    current = { id: id, onend: o.onend };
    let started = false;
    parts.forEach(function (p, i) {
      const u = new root.SpeechSynthesisUtterance(p);
      u.lang = v ? v.lang : BCP[L];
      if (v) u.voice = v;
      u.rate = r;
      u.pitch = 1;
      if (i === 0) u.onstart = function () { if (id !== session) return; started = true; if (typeof o.onstart === 'function') { try { o.onstart(); } catch (e) { /* ignore */ } } };
      if (i === parts.length - 1) u.onend = function () { if (id === session) finish(id, 'done'); };
      u.onerror = function (e) { if (id === session && !(e && (e.error === 'interrupted' || e.error === 'canceled'))) finish(id, 'error'); };
      try { s.speak(u); } catch (e) { finish(id, 'error'); }
    });
    // Chrome pauses long queues after ~15 s on some systems; a gentle resume keeps it going.
    if (keepAlive) clearInterval(keepAlive);
    keepAlive = setInterval(function () {
      if (id !== session) { clearInterval(keepAlive); keepAlive = 0; return; }
      try { if (s.paused) s.resume(); if (!s.speaking && !s.pending && started) finish(id, 'done'); } catch (e) { /* ignore */ }
    }, 5000);
    return { ok: true, voice: v ? (v.name + ' (' + v.lang + ')') : '', matched: !!v };
  }

  function speaking() { return !!current; }

  // Voices arrive late in Chrome; asking once warms the list.
  if (synth()) { try { synth().getVoices(); } catch (e) { /* ignore */ } }

  return {
    voice: {
      available: available, speak: speak, stop: stop, speaking: speaking,
      pickVoice: pickVoice, setRate: setRate, getRate: getRate, _chunks: chunks
    }
  };
});
