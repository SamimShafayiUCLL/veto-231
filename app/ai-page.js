/* Veto showcase: the downloadable-model page (ai.html, owner: explainer).
   Classic script. Loads Transformers.js from vendor/llm/ with a dynamic import() only after the user taps,
   downloads a small open model from huggingface.co (cached by the browser for offline reuse), streams its answer
   and runs Veto.explain.check on it. Not ok -> the rules-only template is shown instead.
   Nothing about the report or the answer is sent anywhere: the only requests are for public model files. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var doc = root.document;

  /* Sizes as listed by the Hugging Face API on 2026-12-10 (files used by the text-generation pipeline). */
  var MODELS = {
    qwen: {
      id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5 0.5B Instruct', langs: ['en', 'nl', 'fr', 'de'],
      gpu: { dtype: 'q4f16', file: 'onnx/model_q4f16.onnx', mb: 483.0 },
      cpu: { dtype: 'q8', file: 'onnx/model_quantized.onnx', mb: 512.1 },
      extraMb: 7.0
    },
    smol: {
      id: 'onnx-community/SmolLM2-135M-Instruct-ONNX', name: 'SmolLM2 135M Instruct', langs: ['en'],
      gpu: { dtype: 'q4f16', file: 'onnx/model_q4f16.onnx', mb: 117.3 },
      cpu: { dtype: 'q8', file: 'onnx/model_quantized.onnx', mb: 135.7 },
      extraMb: 3.5
    }
  };
  var CACHE_NAME = 'transformers-cache';
  var LANGS = ['en', 'nl', 'fr', 'de'];
  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };

  function $(id) { return doc.getElementById(id); }
  function mbText(mb) { return '~' + Math.round(mb) + ' MB'; }

  /* Same settings as the main showcase (read only). */
  // aria-disabled, not disabled: a button that was just pressed must keep the focus
  function off(btn, on) { btn.disabled = false; btn.setAttribute('aria-disabled', String(!!on)); }
  // language and "under 16" are settings of the whole site: written the way the main page stores them
  function writeSetting(key, value) {
    var s = readSettings();
    s[key] = value;
    try { root.localStorage.setItem('veto.settings', JSON.stringify(s)); } catch (e) { /* private mode: this page only */ }
  }
  function readSettings() {
    try { var raw = root.localStorage && root.localStorage.getItem('veto.settings'); return raw ? (JSON.parse(raw) || {}) : {}; }
    catch (e) { return {}; }
  }

  function start() {
    var K = V.aiKit;
    if (!K || !V.explain || !V.analyze || !V.htmlToSnapshot) {
      var errEl = $('ap-model-st'), sp = doc.createElement('span');
      sp.className = 'ap-err'; sp.textContent = 'The engine files did not load. Check that this page sits next to the core/ and app/ folders.';
      errEl.textContent = ''; errEl.appendChild(sp);
      return;
    }
    K.injectStyle();
    var settings = readSettings();
    // Same help lines as the main site: the country chosen there, else this device's (read by the engine)
    var applyCountry = function (st) { try { if (V.setCountry) V.setCountry(st.country && st.country !== 'auto' ? st.country : ''); } catch (e) { /* engine missing */ } };
    applyCountry(settings);
    var r = doc.documentElement;
    r.classList.toggle('big-text', !!settings.bigText);
    r.classList.toggle('calm', !!settings.calm);
    if (settings.theme === 'light' || settings.theme === 'dark') r.setAttribute('data-theme', settings.theme);

    var params;
    try { params = new URLSearchParams(root.location.search); } catch (e) { params = { get: function () { return null; } }; }
    var scenes = (V.scenes || []).filter(function (x) { return x && x.id && typeof x.html === 'function'; });
    var state = {
      sceneId: null, source: 'scene', report: null, prompt: null,
      lang: LANGS.indexOf(params.get('lang')) >= 0 ? params.get('lang') : (LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en'),
      minor: params.get('minor') === '1' || !!settings.minor,
      model: 'qwen', forceCpu: false, dev: null, plan: null, gen: null, loading: false, running: false, stopper: null, epoch: 0, loadSeq: 0, cancelling: false
    };
    var want = params.get('scene');
    state.sceneId = scenes.some(function (x) { return x.id === want; }) ? want : (scenes.some(function (x) { return x.id === 'nightreel'; }) ? 'nightreel' : (scenes[0] && scenes[0].id));

    var sceneSel = $('ap-scene'), langSeg = $('ap-lang'), minorEl = $('ap-minor'), repEl = $('ap-report'), promptEl = $('ap-prompt'),
      devEl = $('ap-dev'), weakEl = $('ap-weak'), loadBtn = $('ap-load'), removeBtn = $('ap-remove'), progBox = $('ap-prog'), bar = $('ap-bar'),
      progT = $('ap-prog-t'), modelSt = $('ap-model-st'), runBtn = $('ap-run'), stopBtn = $('ap-stop'), speakBtn = $('ap-speak'),
      ranEl = $('ap-ran'), textEl = $('ap-text'), whyEl = $('ap-why'), tplEl = $('ap-tpl'), back = $('ap-back');

    var h = K.h, fill = K.fill;
    sceneSel.textContent = '';
    scenes.forEach(function (x) { sceneSel.appendChild(h('option', { value: x.id, text: x.name + ' (' + x.domain + ')' + (x.kind === 'control' ? ', no tricks (for comparison)' : '') })); });

    /* ---------------- the report and the prompt ---------------- */
    function scene() { for (var i = 0; i < scenes.length; i++) if (scenes[i].id === state.sceneId) return scenes[i]; return null; }
    /* A run is bound to the report, language and reader it started with. Any change cancels it: its output is dropped. */
    function cancelRun() {
      state.epoch++;
      if (state.stopper) { try { state.stopper.interrupt(); } catch (e) { /* already done */ } }
    }
    function refreshReport() {
      cancelRun();
      if (state.source === 'scene' && scene()) state.report = K.analyzeScene(scene(), state.minor).report;
      if (!state.report) return;
      state.prompt = V.explain.buildPrompt(state.report, { lang: state.lang, minor: state.minor });
      fill(repEl, [state.source === 'pasted' ? h('p', { class: 'ap-small', text: 'Using the report you pasted.' }) : null, K.reportNode(state.report, state.lang)]);
      promptEl.textContent = 'SYSTEM\n' + state.prompt.system + '\n\nUSER\n' + state.prompt.user;
      promptEl.setAttribute('lang', state.lang);
      if (root.Veto && root.Veto.gloss) root.Veto.gloss.annotate(promptEl, '');
      tplEl.textContent = (V.aiKit && V.aiKit.template ? V.aiKit.template : V.explain.template)(state.report, state.lang, { minor: state.minor });
      tplEl.setAttribute('lang', state.lang);
      if (root.Veto && root.Veto.gloss) root.Veto.gloss.annotate(tplEl, '');
      sceneSel.value = state.sceneId;
      Array.prototype.forEach.call(langSeg.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === state.lang)); });
      minorEl.checked = state.minor;
      back.setAttribute('href', 'index.html#ai' + (state.sceneId ? ':' + encodeURIComponent(state.sceneId) : ''));
      textEl.textContent = '';
      textEl.removeAttribute('aria-busy');
      whyEl.textContent = '';
      ranEl.textContent = '';
      speakBtn.hidden = true;
      syncModelNote();
      if (state.dev) showDevice(state.dev);
    }

    sceneSel.addEventListener('change', function () { state.sceneId = sceneSel.value; state.source = 'scene'; refreshReport(); });
    langSeg.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.lang = b.getAttribute('data-v'); writeSetting('lang', state.lang); refreshReport();
    });
    minorEl.addEventListener('change', function () { state.minor = minorEl.checked; writeSetting('minor', state.minor); refreshReport(); });
    // the country, language or age switch changed on the main site in another tab
    root.addEventListener('storage', function (e) {
      if (e.key !== 'veto.settings') return;
      var st = readSettings();
      applyCountry(st);
      if (LANGS.indexOf(st.lang) >= 0) state.lang = st.lang;
      if (typeof st.minor === 'boolean') state.minor = st.minor;
      try { refreshReport(); } catch (err) { /* nothing to redo yet */ } });
    $('ap-use').addEventListener('click', function () {
      var st = $('ap-paste-st');
      var obj = null;
      try { obj = JSON.parse($('ap-json').value); } catch (e) { st.textContent = 'That is not valid JSON.'; return; }
      // the whole report is checked against the schema (types, bounds, size); only the clean copy is used
      var chk = K.checkReport(obj);
      if (!chk.ok) { st.textContent = chk.error; return; }
      state.report = chk.report; state.source = 'pasted';
      var nf = chk.report.findings.length;
      st.textContent = 'Report loaded: ' + nf + ' finding' + (nf === 1 ? '' : 's') + '.';
      refreshReport();
    });

    /* ---------------- this device ---------------- */
    function detect() {
      var d = {
        file: root.location.protocol === 'file:', secure: !!root.isSecureContext, cache: typeof root.caches !== 'undefined',
        webgpu: false, f16: false, mem: (root.navigator && navigator.deviceMemory) || null,
        saveData: !!(navigator.connection && navigator.connection.saveData)
      };
      if (!navigator.gpu || !d.secure) return Promise.resolve(d);
      return Promise.resolve().then(function () { return navigator.gpu.requestAdapter(); }).then(function (a) {
        if (a) { d.webgpu = true; d.f16 = !!(a.features && a.features.has('shader-f16')); }
        return d;
      }).catch(function () { return d; });
    }
    function planFor(dev, m) {
      var gpu = dev.webgpu && dev.f16 && !state.forceCpu;
      var v = gpu ? m.gpu : m.cpu;
      return { device: gpu ? 'webgpu' : 'wasm', dtype: v.dtype, file: v.file, mb: v.mb + m.extraMb, weak: !gpu || (dev.mem && dev.mem < 4) };
    }
    function li(ic, kids) { return h('li', ic === 'alert' || ic === 'x' ? { class: 'no' } : null, typeof kids === 'string' ? [kids] : kids); }

    /* -> { plan: the planned weights file is cached, any: some file of this model is cached } */
    function cached(m, plan) {
      var none = { plan: false, any: false };
      if (!state.dev || !state.dev.cache) return Promise.resolve(none);
      var url = 'https://huggingface.co/' + m.id + '/resolve/main/' + plan.file;
      return Promise.resolve().then(function () { return root.caches.open(CACHE_NAME); })
        .then(function (c) { return c.keys(); })
        .then(function (keys) {
          var urls = keys.map(function (rq) { return rq.url; });
          return { plan: urls.indexOf(url) >= 0, any: urls.some(function (u) { return u.indexOf('/' + m.id + '/') >= 0; }) };
        }).catch(function () { return none; });
    }

    function syncModelNote() {
      var m = MODELS[state.model];
      if (m && m.langs.indexOf(state.lang) < 0) {
        modelSt.textContent = m.name + ' writes English only. For ' + LANG_NAME[state.lang] + ', its answer will fail the language check and you will get the rules-only explanation. Pick Qwen2.5 for Dutch, French or German.';
      } else if (!state.gen && !state.loading) modelSt.textContent = '';
    }

    function syncLoadButton() {
      var m = MODELS[state.model];
      var d = state.dev;
      if (!d) return;
      state.plan = planFor(d, m);
      if (d.file || !d.secure) { off(loadBtn, true); loadBtn.textContent = 'Model needs http(s)'; return; }
      if (state.gen && state.gen.key === state.model) { off(loadBtn, true); loadBtn.textContent = 'Model ready'; removeBtn.hidden = false; return; }
      off(loadBtn, state.loading);
      if (state.loading) return;
      cached(m, state.plan).then(function (c) {
        if (state.loading || (state.gen && state.gen.key === state.model)) return;
        var has = c.plan;
        removeBtn.hidden = !c.any;
        var base = has ? 'Load the model (already on this device)' : 'Download model (' + mbText(state.plan.mb) + ', once)';
        loadBtn.textContent = state.plan.weak && !has ? 'Try anyway (' + mbText(state.plan.mb) + ', may be slow)' : base;
        loadBtn.className = state.plan.weak ? 'btn secondary' : 'btn';
      });
      ['qwen', 'smol'].forEach(function (k) {
        var p = planFor(d, MODELS[k]);
        $('ap-d-' + k).textContent = (k === 'qwen' ? 'Writes English, Dutch, French and German. ' : 'Much smaller and faster, English only. ') +
          mbText(p.mb) + ' download for ' + (p.device === 'webgpu' ? 'the graphics chip' : 'the processor') + '. Apache-2.0.';
      });
    }

    function showDevice(d) {
      var lines = [];
      if (d.file) lines.push(li('alert', ['Opened from a file. Browsers block the model runtime and its cache on ', h('code', { text: 'file://' }), '. Open this folder through a local server (for example ', h('code', { text: 'python -m http.server' }), ') or any https host.']));
      else if (!d.secure) lines.push(li('alert', 'Not a secure context (http on a network address). WebGPU and the model cache need https or localhost.'));
      lines.push(li(d.webgpu ? 'check' : 'x', d.webgpu ? ('WebGPU: yes' + (d.f16 ? ', with 16-bit floats. The model runs on the graphics chip.' : ', but without 16-bit floats. The model would run on the processor.')) : 'WebGPU: not available here. The model would run on the processor.'));
      if (d.mem) lines.push(li('info', 'The browser reports about ' + d.mem + ' GB of memory' + (d.mem < 4 ? ', which is tight for a language model.' : '.')));
      lines.push(li(d.cache ? 'check' : 'x', d.cache ? 'Downloaded files are kept in this browser’s cache, so it is one download.' : 'No cache here: the model would download again on every visit.'));
      if (d.saveData) lines.push(li('alert', 'Data saver is on. The download is large.'));
      fill(devEl, lines);
      var plan = planFor(d, MODELS[state.model]);
      if (plan.weak || d.file || !d.secure) {
        weakEl.hidden = false;
        fill(weakEl, [h('span', { lang: state.lang, text: K.s('weak', state.lang) })]);
      }
    }

    Array.prototype.forEach.call(doc.querySelectorAll('input[name=ap-model]'), function (inp) {
      inp.addEventListener('change', function () {
        if (!inp.checked || state.loading) return;
        state.model = inp.value;
        if (state.gen && state.gen.key !== state.model) { disposeGen(); off(runBtn, true); }
        syncLoadButton(); syncModelNote();
      });
    });

    /* ---------------- the library ---------------- */
    var libP = null;
    function lib() {
      if (libP) return libP;
      var url = new URL('vendor/llm/transformers.min.js', doc.baseURI).href;
      libP = import(url).then(function (T) {
        var wasmBase = new URL('vendor/llm/', doc.baseURI).href;
        T.env.allowLocalModels = false;
        T.env.allowRemoteModels = true;
        T.env.useBrowserCache = true;
        // The runtime is served from this folder; its own blob-URL cache would need 'blob:' in script-src, so it stays off.
        T.env.useWasmCache = false;
        var onnx = T.env.backends && T.env.backends.onnx;
        if (onnx && onnx.wasm) {
          onnx.wasm.wasmPaths = { mjs: wasmBase + 'ort-wasm-simd-threaded.asyncify.mjs', wasm: wasmBase + 'ort-wasm-simd-threaded.asyncify.wasm' };
          onnx.wasm.numThreads = root.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
          onnx.wasm.proxy = false;
        }
        return T;
      }, function (e) { libP = null; throw e; });
      return libP;
    }
    function disposeGen() {
      var g = state.gen; state.gen = null;
      if (g && g.pipe && typeof g.pipe.dispose === 'function') { try { g.pipe.dispose(); } catch (e) { /* freed */ } }
    }

    /* Deletes every cached file of a model, then asks the cache again: -> { deleted, remaining } */
    function purge(m) {
      return Promise.resolve().then(function () { return root.caches.open(CACHE_NAME); }).then(function (c) {
        function mine() { return c.keys().then(function (keys) { return keys.filter(function (rq) { return rq.url.indexOf('/' + m.id + '/') >= 0; }); }); }
        return mine().then(function (list) {
          return Promise.all(list.map(function (rq) { return c.delete(rq); })).then(function () { return mine(); }).then(function (left) { return { deleted: list.length, remaining: left.length }; });
        });
      });
    }
    function removedText(m, r) {
      return r.remaining ? 'Removed ' + r.deleted + ' file' + (r.deleted === 1 ? '' : 's') + ' of ' + m.name + ', but ' + r.remaining + ' could not be deleted. Close other tabs that use this page and try again.'
        : 'Removed ' + r.deleted + ' file' + (r.deleted === 1 ? '' : 's') + ' of ' + m.name + ' from this browser.';
    }

    function load() {
      if (state.loading || !state.plan || loadBtn.getAttribute('aria-disabled') === 'true') return;
      var m = MODELS[state.model], plan = state.plan, key = state.model, seq = ++state.loadSeq;
      state.loading = true;
      off(loadBtn, true);
      loadBtn.textContent = 'Loading…';
      removeBtn.hidden = false;
      progBox.hidden = false; bar.value = 0; bar.removeAttribute('value');
      progT.textContent = 'Loading the runtime from this folder…';
      modelSt.textContent = '';
      disposeGen();
      var files = {}, sawTotal = false, t0 = Date.now();
      function onProgress(p) {
        if (!p || seq !== state.loadSeq) return;
        if (p.status === 'progress_total' && p.total) {
          sawTotal = true;
          bar.value = Math.min(100, p.progress || (100 * p.loaded / p.total));
          progT.textContent = (p.loaded / 1e6).toFixed(0) + ' of ' + (p.total / 1e6).toFixed(0) + ' MB';
        } else if (p.status === 'progress' && !sawTotal && p.total) {
          files[p.file] = { loaded: p.loaded, total: p.total };
          var l = 0, t = 0; for (var k in files) { l += files[k].loaded; t += files[k].total; }
          bar.value = Math.min(100, 100 * l / t);
          progT.textContent = (l / 1e6).toFixed(0) + ' of ' + (t / 1e6).toFixed(0) + ' MB (files started so far)';
        } else if (p.status === 'initiate' && !sawTotal) {
          progT.textContent = 'Fetching ' + p.file + '…';
        } else if (p.status === 'ready') {
          progT.textContent = 'Preparing the model on ' + (plan.device === 'webgpu' ? 'the graphics chip' : 'the processor') + '…';
        }
      }
      // a download that was cancelled by "Remove" cannot be stopped inside the library: when it ends, drop its model and delete what it cached
      function settleCancelled(o) {
        if (o && o.pipe) { try { o.pipe.dispose(); } catch (e) { /* freed */ } }
        return purge(m).then(function (r) { return removedText(m, r); }, function (e) { return 'Could not remove the files: ' + (e && e.message ? e.message : e); })
          .then(function (msg) {
            state.loading = false; state.cancelling = false;
            progBox.hidden = true; modelSt.textContent = msg;
            syncLoadButton();
          });
      }
      lib().then(function (T) {
        if (seq !== state.loadSeq) return { T: T, pipe: null, cancelled: true };
        progT.textContent = 'Contacting huggingface.co…';
        return T.pipeline('text-generation', m.id, { device: plan.device, dtype: plan.dtype, progress_callback: onProgress }).then(function (pipe) {
          return { T: T, pipe: pipe };
        });
      }).then(function (o) {
        if (seq !== state.loadSeq) return settleCancelled(o);
        state.loading = false;
        if (state.model !== key) { try { o.pipe.dispose(); } catch (e) { /* freed */ } syncLoadButton(); return; }
        state.gen = { key: key, T: o.T, pipe: o.pipe, plan: plan };
        bar.value = 100;
        progT.textContent = 'Ready in ' + Math.round((Date.now() - t0) / 1000) + ' s.';
        modelSt.textContent = m.name + ' is loaded on ' + (plan.device === 'webgpu' ? 'the graphics chip (WebGPU, ' : 'the processor (WebAssembly, ') + plan.dtype + '). It stays in this tab until you close it.';
        off(runBtn, false);
        syncLoadButton(); syncModelNote();
      }).catch(function (err) {
        if (seq !== state.loadSeq) return settleCancelled(null);
        state.loading = false;
        progBox.hidden = true;
        var msg = err && err.message ? err.message : String(err);
        fill(modelSt, [h('span', { class: 'ap-err', text: 'The model did not load: ' + msg }), ' The rules-only explanation below is the same verdict.']);
        syncLoadButton();
      });
    }
    loadBtn.addEventListener('click', load);

    removeBtn.addEventListener('click', function () {
      var m = MODELS[state.model];
      if (state.gen && state.gen.key === state.model) { disposeGen(); off(runBtn, true); }
      var pending = state.loading;
      if (pending) {
        // cancel the load in progress: its result is thrown away and its cache files are deleted when it stops
        state.loadSeq++; state.cancelling = true;
        off(loadBtn, true); loadBtn.textContent = 'Cancelling…';
        progT.textContent = 'Cancelling…';
        modelSt.textContent = 'Cancelling the download. The library cannot stop a transfer already running, so its files are deleted as soon as it ends.';
      }
      purge(m).then(function (r) {
        if (state.cancelling && state.loading) return;   // the cancelled load reports when it has ended
        modelSt.textContent = removedText(m, r);
        var had = doc.activeElement === removeBtn;
        removeBtn.hidden = r.remaining === 0; progBox.hidden = true;
        if (had && removeBtn.hidden) loadBtn.focus();
        syncLoadButton();
      }).catch(function (e) { modelSt.textContent = 'Could not remove the files: ' + (e && e.message ? e.message : e); });
    });

    /* ---------------- explain ---------------- */
    function finish(text, stats, snap) {
      var res = V.explain.check(text, snap.report, { lang: snap.lang });
      var m = MODELS[snap.modelKey];
      var how = m.name + ', ' + stats;
      var tpl = V.aiKit && V.aiKit.template ? V.aiKit.template : V.explain.template;
      if (res.ok) {
        textEl.textContent = text;
        textEl.setAttribute('lang', snap.lang);
        if (root.Veto && root.Veto.gloss) root.Veto.gloss.annotate(textEl, '');
        fill(ranEl, [K.chip('ok', snap.lang, K.s('checked', snap.lang)), h('span', { class: 'ap-small', text: how + '. ' + K.checkedNote(res) })]);
        whyEl.textContent = '';
      } else {
        textEl.textContent = tpl(snap.report, snap.lang, { minor: snap.minor });
        textEl.setAttribute('lang', snap.lang);
        if (root.Veto && root.Veto.gloss) root.Veto.gloss.annotate(textEl, '');
        fill(ranEl, [K.chip('red', snap.lang, K.s('replaced', snap.lang)), h('span', { class: 'ap-small', text: how + '.' })]);
        fill(whyEl, [K.whyPara(res, text, snap.lang, 'ap-small'),
          h('details', { class: 'ai-model', open: '' }, [h('summary', { text: 'What the model wrote (replaced)' }), h('p', { class: 'ai-text', lang: snap.lang }, [K.highlightNode(text, res)])])]);
      }
      speakBtn.hidden = !(V.voice && V.voice.available && V.voice.available(snap.lang));
    }

    function run() {
      if (!state.gen || state.running || !state.prompt) return;
      var g = state.gen, T = g.T;
      // everything this answer is checked against is fixed now; any later change of report, language or reader cancels the run
      var my = state.epoch;
      var snap = { report: state.report, lang: state.lang, minor: state.minor, modelKey: g.key };
      var tpl = V.aiKit && V.aiKit.template ? V.aiKit.template : V.explain.template;
      state.running = true;
      off(runBtn, true); stopBtn.hidden = false; speakBtn.hidden = true;
      whyEl.textContent = '';
      textEl.textContent = '';
      if (root.Veto && root.Veto.gloss) root.Veto.gloss.clear(textEl);
      textEl.setAttribute('aria-busy', 'true');
      textEl.setAttribute('lang', snap.lang);
      fill(ranEl, [h('span', { class: 'ai-chip', text: 'The model is writing. You see its text only after it has been checked…' })]);
      var acc = '', tokens = 0, t0 = Date.now(), first = 0, degenerate = false;
      var stopper = state.stopper = new T.InterruptableStoppingCriteria();
      // the answer is buffered: nothing is shown before the check has passed it
      var streamer = new T.TextStreamer(g.pipe.tokenizer, {
        skip_prompt: true, skip_special_tokens: true,
        callback_function: function (t) { acc += t; },
        token_callback_function: function () {
          tokens++; if (!first) first = Date.now();
          // some GPUs overflow in 16-bit floats and the model emits only empty special tokens: stop early
          if (tokens === 10 && !acc.trim()) { degenerate = true; stopper.interrupt(); }
        }
      });
      var messages = [{ role: 'system', content: state.prompt.system }, { role: 'user', content: state.prompt.user }];
      Promise.resolve().then(function () {
        return g.pipe(messages, { max_new_tokens: 220, do_sample: false, repetition_penalty: 1.05, streamer: streamer, stopping_criteria: stopper });
      }).then(function (out) {
        var text = acc;
        try { var gt = out[0].generated_text; if (Array.isArray(gt)) text = gt[gt.length - 1].content; else if (typeof gt === 'string' && !acc) text = gt; } catch (e) { /* keep the streamed text */ }
        if (degenerate && g.plan.device === 'webgpu') {
          state.forceCpu = true;
          disposeGen();
          modelSt.textContent = 'The graphics chip returned only empty tokens with 16-bit floats, a known problem on some GPUs. Load the model again to run it on the processor instead (' + mbText(planFor(state.dev, MODELS[g.key]).mb) + ', slower).';
          progBox.hidden = true;
          syncLoadButton();
        }
        if (my !== state.epoch) return;   // the report, language or reader changed: this answer belongs to an old state
        var secs = (Date.now() - t0) / 1000;
        var tps = first && tokens > 1 ? (tokens - 1) / ((Date.now() - first) / 1000) : 0;
        finish(String(text || '').trim(), tokens + ' tokens in ' + secs.toFixed(1) + ' s' + (tps ? ' (' + tps.toFixed(1) + ' per second)' : '') + (stopper.interrupted ? ', stopped early' : ''), snap);
      }).catch(function (err) {
        if (my !== state.epoch) return;
        textEl.textContent = tpl(snap.report, snap.lang, { minor: snap.minor });
        if (root.Veto && root.Veto.gloss) root.Veto.gloss.annotate(textEl, '');
        fill(ranEl, [K.chip('mark', snap.lang, K.s('rules', snap.lang)), h('span', { class: 'ap-small ap-err', text: 'The model stopped with an error: ' + (err && err.message ? err.message : String(err)) })]);
      }).then(function () {
        state.running = false; if (state.stopper === stopper) state.stopper = null;
        if (my === state.epoch) textEl.removeAttribute('aria-busy');
        off(runBtn, !state.gen); stopBtn.hidden = true;
        if (state.forceCpu && !state.gen) off(runBtn, true);
      });
    }
    runBtn.addEventListener('click', run);
    stopBtn.addEventListener('click', function () { if (state.stopper) state.stopper.interrupt(); runBtn.focus(); });
    speakBtn.addEventListener('click', function () { if (V.voice && V.voice.speak) V.voice.speak(textEl.textContent, state.lang); });

    refreshReport();
    detect().then(function (d) {
      state.dev = d;
      showDevice(d);
      syncLoadButton();
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof globalThis !== 'undefined' ? globalThis : this);
