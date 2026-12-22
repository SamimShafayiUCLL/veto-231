/*
 * Veto tiny brain: an on-device phrase classifier.
 *
 * What it is (v1): multinomial logistic regression over hashed text features (word unigrams,
 * word bigrams, character 2-4 grams inside each word), trained from scratch by model/train.mjs
 * on a labelled EN/NL/FR/DE corpus written for Veto (model/corpus.jsonl). Weights are int8 with one scale per
 * class and ship in core/veto-tiny-weights.js. No network, no WebAssembly, no dependencies.
 *
 * v2 weights (field arch: 'mlp') swap the linear layer for one hidden ReLU layer (model/train2.mjs); same
 * features, same API, same int8 storage. Weights without that field are v1 and behave exactly as before.
 *
 * The tokeniser below is the single source of truth: model/train.mjs requires this file and
 * calls Veto.tiny._internal.featurize, so training and inference see identical features.
 *
 * API (attached to Veto.tiny):
 *   score(text)          -> { label, p, probs } | null when no weights are loaded
 *   explain(text, k)     -> { label, p, probs, because: [{ feature, kind, weight }] }
 *   scan(text, opts)     -> [{ text, label, p }] pressure sentences in a longer text
 *                           opts: { min: 0.6 probability, minWords: 2 words with letters, max: 200 }
 *   info                 -> { params, bytes, trainedOn, heldOutAccuracy, macroF1, ... } | null
 *   labels, ready
 */
(function (root, factory) {
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (extension: lib/frame.js)
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = 'veto-tiny@1.0.0';
  const MAX_CHARS = 600;      // a phrase, not a page: longer text is cut (use scan() for pages)
  const MAX_TOKENS = 96;
  const W_WORD = 1.0, W_BIGRAM = 1.0, W_CHAR = 0.25, W_SHAPE = 1.0, N_MIN = 2, N_MAX = 4;  // chosen by 5-fold CV (model/train.mjs --sweep)
  const DEFAULTS = {};
  const SEED_WORD = 0x9e3779b1, SEED_BIGRAM = 0x85ebca6b, SEED_CHAR = 0xc2b2ae35, SEED_SHAPE = 0x27d4eb2f;

  // ---------- tokeniser (shared with model/train.mjs) ----------

  const MARKS = /[\u0300-\u036f]/g;
  const TOKEN = /[\p{L}\p{N}]+|[€$£%!?*]/gu;
  const TIMER = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
  const LETTER = /\p{L}/u;

  function clean(text) {
    if (text == null) return '';
    let s = typeof text === 'string' ? text : String(text);
    if (s.length > MAX_CHARS) s = s.slice(0, MAX_CHARS);
    return s;
  }

  // Shape cues that lowercasing would destroy: a running clock and SHOUTING.
  function shapes(raw) {
    const out = [];
    if (TIMER.test(raw)) out.push('timer');
    let up = 0, letters = 0;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      const lo = c.toLowerCase(), hi = c.toUpperCase();
      if (lo !== hi) { letters++; if (c === hi) up++; }
    }
    if (letters >= 6 && up / letters > 0.7) out.push('caps');
    return out;
  }

  // lowercase, strip accents, unify apostrophes, every digit becomes 0 ("09:59" -> "00:00")
  function normalize(text) {
    return clean(text)
      .normalize('NFKD').replace(MARKS, '')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/[’‘`´]/g, "'")
      .replace(/\d/g, '0');
  }

  function tokens(text) {
    const m = normalize(text).match(TOKEN);
    if (!m) return [];
    return m.length > MAX_TOKENS ? m.slice(0, MAX_TOKENS) : m;
  }

  // FNV-1a over UTF-16 code units of s[start, end), then the murmur3 finaliser for good bit mixing.
  function hashRange(seed, s, start, end) {
    let h = (0x811c9dc5 ^ seed) >>> 0;
    for (let i = start; i < end; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }
  function hashStr(seed, s) { return hashRange(seed, s, 0, s.length); }

  /**
   * Text -> sparse feature vector. dims must be a power of two.
   * Returns { idx: Int32Array, val: Float32Array, n, names? }. Signed hashing: the top hash bit
   * picks the sign, which keeps collisions from adding up in one direction.
   * Values are L2-normalised so short buttons and long sentences live on the same scale.
   */
  function featurize(text, dims, withNames, opts) {
    const o = opts || DEFAULTS;   // opts only exists for model/train.mjs experiments
    const wWord = o.wWord != null ? o.wWord : W_WORD, wBi = o.wBigram != null ? o.wBigram : W_BIGRAM;
    const wChar = o.wChar != null ? o.wChar : W_CHAR, nMin = o.nMin || N_MIN, nMax = o.nMax || N_MAX;
    const mask = dims - 1;
    const raw = clean(text);
    const toks = tokens(raw);
    const idx = [], val = [], names = withNames ? [] : null;
    function add(h, w, name, kind, tok, tok2) {
      idx.push(h & mask);
      val.push((h & 0x80000000) ? -w : w);
      if (names) names.push({ feature: name, kind, tok: tok == null ? -1 : tok, tok2: tok2 == null ? -1 : tok2 });
    }
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      add(hashStr(SEED_WORD, t), wWord, t, 'word', i);
      if (wBi > 0 && i + 1 < toks.length) {
        const bg = t + ' ' + toks[i + 1];
        add(hashStr(SEED_BIGRAM, bg), wBi, bg, 'bigram', i, i + 1);
      }
      if (wChar > 0 && t.length >= 2 && LETTER.test(t)) {
        const w = '<' + t + '>';
        for (let n = nMin; n <= nMax; n++) {
          for (let s = 0; s + n <= w.length; s++) {
            add(hashRange(SEED_CHAR, w, s, s + n), wChar, names ? w.slice(s, s + n) : '', 'char', i);
          }
        }
      }
    }
    const sh = shapes(raw);
    for (let i = 0; i < sh.length; i++) add(hashStr(SEED_SHAPE, sh[i]), W_SHAPE, '[' + sh[i] + ']', 'shape');
    let sq = 0;
    for (let i = 0; i < val.length; i++) sq += val[i] * val[i];
    const inv = sq > 0 ? 1 / Math.sqrt(sq) : 0;
    const out = { idx: new Int32Array(idx), val: new Float32Array(val.length), n: idx.length };
    for (let i = 0; i < val.length; i++) out.val[i] = val[i] * inv;
    if (names) out.names = names;
    return out;
  }

  // ---------- weights ----------

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64LUT = (function () { const t = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) t[B64.charCodeAt(i)] = i; return t; })();

  // Plain base64 decoder: no atob/Buffer, so it behaves the same in Node, browsers and extensions.
  function b64ToInt8(s) {
    let len = s.length;
    while (len > 0 && s[len - 1] === '=') len--;
    const out = new Int8Array(Math.floor(len * 3 / 4));
    let o = 0, acc = 0, bits = 0;
    for (let i = 0; i < len; i++) {
      const c = s.charCodeAt(i);
      const v = c < 128 ? B64LUT[c] : -1;
      if (v < 0) continue;
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xff; }
    }
    return o === out.length ? out : out.subarray(0, o);
  }

  function findWeights() {
    if (root && root.Veto && root.Veto.tinyWeights) return root.Veto.tinyWeights;
    if (typeof module === 'object' && module.exports && typeof require === 'function') {
      try { return require('./veto-tiny-weights.js').tinyWeights || null; } catch (e) { return null; }
    }
    return null;
  }

  let src = null, model = null;
  function load() {
    const W = findWeights();
    if (!W) { src = null; model = null; return null; }
    if (W === src && model) return model;
    const dims = W.dims, labels = W.labels, L = labels.length;
    if (!dims || (dims & (dims - 1)) !== 0 || !L || typeof W.w !== 'string') return null;
    const q = b64ToInt8(W.w);
    // optional neutral-bias b: added to the neutral logit at inference (absent or 0 = unchanged)
    const nb = typeof W.neutralBias === 'number' && isFinite(W.neutralBias) ? W.neutralBias : 0, ni = labels.indexOf('neutral');
    if (W.arch === 'mlp') {
      // v2: hashed features -> H ReLU units -> 6-way softmax. W.w = int8 first layer (dims x H, row-major),
      // W.scale = one scale per hidden unit, W.b1 / W.w2 (H x L, row-major) / W.b2 stay float.
      const H = W.hidden;
      if (!H || q.length !== dims * H || !W.b1 || !W.scale || !W.w2 || !W.b2 || W.w2.length !== H * L || W.b1.length !== H || W.scale.length !== H || W.b2.length !== L) return null;
      if (![W.scale, W.b1, W.w2, W.b2].every(function (a) { return Array.prototype.every.call(a, Number.isFinite); })) return null;
      src = W;
      model = { arch: 'mlp', nb, ni, dims, labels, L, H, q, scale: Float64Array.from(W.scale), b1: Float64Array.from(W.b1), w2: Float64Array.from(W.w2), b2: Float64Array.from(W.b2), meta: W.meta || {} };
      return model;
    }
    if (q.length !== dims * L) return null;
    // corrupt weights must not produce NaN scores: lengths and numbers are checked here, once
    if (!Array.isArray(W.scale) || !Array.isArray(W.bias) || W.scale.length !== L || W.bias.length !== L ||
        !W.scale.every(Number.isFinite) || !W.bias.every(Number.isFinite)) return null;
    src = W;
    model = { arch: 'lr', nb, ni, dims, labels, L, q, scale: Float64Array.from(W.scale), bias: Float64Array.from(W.bias), meta: W.meta || {} };
    return model;
  }

  // v2 forward pass. skip[i] truthy drops feature i (explain() uses it for occlusion).
  function mlpLogits(m, f, skip) {
    const H = m.H, L = m.L, q = m.q, h = new Float64Array(H);
    for (let i = 0; i < f.n; i++) {
      if (skip && skip[i]) continue;
      const base = f.idx[i] * H, v = f.val[i];
      for (let j = 0; j < H; j++) h[j] += v * q[base + j];
    }
    const z = new Float64Array(L);
    for (let c = 0; c < L; c++) z[c] = m.b2[c];
    for (let j = 0; j < H; j++) {
      const a = h[j] * m.scale[j] + m.b1[j];
      if (a > 0) { const base = j * L; for (let c = 0; c < L; c++) z[c] += a * m.w2[base + c]; }
    }
    if (m.nb && m.ni >= 0) z[m.ni] += m.nb;
    return z;
  }

  function logitsOf(m, f) {
    if (m.arch === 'mlp') return mlpLogits(m, f, null);
    const L = m.L, acc = new Float64Array(L);
    for (let i = 0; i < f.n; i++) {
      const base = f.idx[i] * L, v = f.val[i];
      for (let c = 0; c < L; c++) acc[c] += v * m.q[base + c];
    }
    for (let c = 0; c < L; c++) acc[c] = acc[c] * m.scale[c] + m.bias[c];
    if (m.nb && m.ni >= 0) acc[m.ni] += m.nb;
    return acc;
  }

  function softmax(z) {
    let mx = -Infinity;
    for (let i = 0; i < z.length; i++) if (z[i] > mx) mx = z[i];
    const e = new Float64Array(z.length);
    let s = 0;
    for (let i = 0; i < z.length; i++) { e[i] = Math.exp(z[i] - mx); s += e[i]; }
    for (let i = 0; i < z.length; i++) e[i] /= s;
    return e;
  }

  function pack(m, pr) {
    let best = 0;
    for (let c = 1; c < m.L; c++) if (pr[c] > pr[best]) best = c;
    const probs = {};
    for (let c = 0; c < m.L; c++) probs[m.labels[c]] = Math.round(pr[c] * 1e4) / 1e4;
    return { label: m.labels[best], p: probs[m.labels[best]], probs };
  }
  function finiteProbs(pr) { for (let i = 0; i < pr.length; i++) if (!Number.isFinite(pr[i])) return false; return true; }

  function emptyResult(m) {
    const probs = {};
    for (let c = 0; c < m.L; c++) probs[m.labels[c]] = m.labels[c] === 'neutral' ? 1 : 0;
    return { label: 'neutral', p: 1, probs };
  }

  /** Classify one phrase. Text without any letters or digits is neutral by definition. */
  function score(text) {
    const m = load();
    if (!m) return null;
    const f = featurize(text, m.dims, false);
    if (f.n === 0) return emptyResult(m);
    const pr = softmax(logitsOf(m, f));
    return finiteProbs(pr) ? pack(m, pr) : null;
  }

  /** Same as score(), plus the k features that pushed hardest toward the winning label. */
  function explain(text, k) {
    const m = load();
    if (!m) return null;
    const f = featurize(text, m.dims, true);
    if (f.n === 0) return Object.assign(emptyResult(m), { because: [] });
    const pr0 = softmax(logitsOf(m, f));
    if (!finiteProbs(pr0)) return null;
    const r = pack(m, pr0);
    const c = m.labels.indexOf(r.label);
    if (m.arch === 'mlp') {
      // occlusion: drop every feature that belongs to one word (the word, its bigrams, its character
      // n-grams) and measure how far the winning class probability falls; each shape flag is one unit
      const p0 = softmax(mlpLogits(m, f, null))[c];
      const units = new Map(); // token index, or -2 - feature index for a shape flag -> { feature, kind }
      for (let i = 0; i < f.n; i++) {
        const nm = f.names[i];
        if (nm.kind === 'word') units.set(nm.tok, { feature: nm.feature, kind: 'word' });
        else if (nm.kind === 'shape') units.set(-2 - i, { feature: nm.feature, kind: 'shape' });
      }
      const list = [];
      units.forEach((u, key) => {
        const skip = new Uint8Array(f.n);
        for (let i = 0; i < f.n; i++) {
          const nm = f.names[i];
          if (key >= 0 ? (nm.tok === key || nm.tok2 === key) : i === -2 - key) skip[i] = 1;
        }
        const drop = p0 - softmax(mlpLogits(m, f, skip))[c];
        if (drop > 0) list.push({ feature: u.feature, kind: u.kind, weight: drop });
      });
      // 4 decimals: the winning probability is often near 1, so single drops are small
      r.because = list.map(x => ({ feature: x.feature, kind: x.kind, weight: Math.round(x.weight * 1e4) / 1e4 }))
        .filter(x => x.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, k || 6);
      return r;
    }
    const merged = new Map();
    for (let i = 0; i < f.n; i++) {
      const nm = f.names[i];
      const contrib = f.val[i] * m.q[f.idx[i] * m.L + c] * m.scale[c];
      const key = nm.kind + ':' + nm.feature;
      const prev = merged.get(key);
      if (prev) prev.weight += contrib; else merged.set(key, { feature: nm.feature, kind: nm.kind, weight: contrib });
    }
    const list = Array.from(merged.values()).filter(x => x.weight > 0)
      .sort((a, b) => b.weight - a.weight).slice(0, k || 6)
      .map(x => ({ feature: x.feature, kind: x.kind, weight: Math.round(x.weight * 1000) / 1000 }));
    r.because = list;
    return r;
  }

  /** Split longer text into sentence-sized pieces and return the ones that are not neutral. */
  function scan(text, opts) {
    const o = opts || {};
    const min = typeof o.min === 'number' ? o.min : 0.6;
    const max = o.max || 200;
    // a lone number or word ("1,800", "Free") is a label, not a claim: too little context to judge
    const minWords = typeof o.minWords === 'number' ? o.minWords : 2;
    const m = load();
    if (!m || text == null) return [];
    // no regex lookbehind: older Safari versions cannot parse it
    const parts = String(text).replace(/([.!?…])\s+/g, '$1\n').split(/[\n\r|•·]+/);
    const out = [];
    for (let i = 0; i < parts.length && out.length < max; i++) {
      const t = parts[i].trim();
      if (t.length < 3) continue;
      if (minWords > 1) {
        let words = 0;
        const toks = tokens(t);
        for (let j = 0; j < toks.length && words < minWords; j++) if (LETTER.test(toks[j])) words++;
        if (words < minWords) continue;
      }
      const r = score(t);
      if (r && r.label !== 'neutral' && r.p >= min) out.push({ text: t, label: r.label, p: r.p });
    }
    return out;
  }

  const tiny = {
    version: VERSION,
    score, explain, scan,
    get ready() { return !!load(); },
    get labels() { const m = load(); return m ? m.labels.slice() : ['urgency', 'scarcity', 'confirmshaming', 'reassurance_claim', 'coercion', 'neutral']; },
    get info() {
      const m = load();
      if (!m) return null;
      const meta = m.meta;
      return {
        version: VERSION,
        arch: m.arch,
        hidden: m.arch === 'mlp' ? m.H : null,
        params: meta.params != null ? meta.params : (m.arch === 'mlp' ? m.dims * m.H + m.H + m.H * m.L + m.L : m.dims * m.L + m.L),
        bytes: meta.bytes != null ? meta.bytes : null,
        trainedOn: meta.trainedOn || null,
        nTrain: meta.nTrain != null ? meta.nTrain : null,
        nTest: meta.nTest != null ? meta.nTest : null,
        heldOutAccuracy: meta.heldOutAccuracy != null ? meta.heldOutAccuracy : null,
        macroF1: meta.macroF1 != null ? meta.macroF1 : null,
        labels: m.labels.slice(),
        langs: meta.langs || null,
        dims: m.dims,
        date: meta.date || null
      };
    },
    _internal: { normalize, tokens, featurize, hashStr, hashRange, b64ToInt8, softmax, MAX_CHARS }
  };

  return { tiny };
});
