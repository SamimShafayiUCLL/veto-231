/* Veto PWA glue (classic script, defer; load it before app/app.js).
   1. Registers ../sw.js (relative to this file) only where a service worker can work: http(s), a secure
      context, the top-level window (not a sandboxed, opaque-origin or embedded frame). Errors stay silent.
   2. Footer: an "Install Veto" button when the browser offers installation (beforeinstallprompt), an iOS hint
      (Share, then Add to Home Screen), and "Saved on this device" once the offline copy is complete.
      These texts follow the Veto language setting (EN/NL/FR/DE).
   3. Share target pickup: the service worker keeps a shared text/image in Cache Storage under a private per-share id and
      opens ./?share=<id>#messages (text) or ./?share=<id>#lens (image). Only an address that carries such an id makes this
      file touch the share cache; an ordinary launch never reads or deletes anything. It then moves that one share, once, into
        sessionStorage 'veto-share-text'        the shared title + text + url, joined by newlines
        sessionStorage 'veto-share-image'       a blob: URL of the shared image (valid in this page only)
        sessionStorage 'veto-share-image-type'  its MIME type;  'veto-share-image-name' its file name
        sessionStorage 'veto-share-at'          when it was shared (ms since epoch)
      and Veto.pwa.share = { text, image: Blob|null, imageURL, imageName, at, target }; deletes the Cache copy;
      fires window event 'veto:share' (detail = the same object); then shows #messages or #lens.
      Views read the keys on mount and call Veto.pwa.takeShare() once used: that is the one place a share is consumed
      (session keys removed, image object URL revoked, Veto.pwa.share cleared). An unclaimed share is dropped after 15 minutes.
      share.truncated / share.length tell a view that the shared text was longer than the service worker keeps.
   Exposes Veto.pwa = { supported, registration: Promise, share, takeShare(), keys, status() }. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var doc = root.document;
  var nav = root.navigator;
  if (!doc || !nav) return;

  var KEYS = {
    text: 'veto-share-text', image: 'veto-share-image', imageType: 'veto-share-image-type',
    imageName: 'veto-share-image-name', at: 'veto-share-at'
  };
  var SHARE_CACHE = 'veto-share';
  var SHARE_MAX_AGE = 15 * 60 * 1000;   // an unclaimed share older than this is dropped, not shown
  var SHARE_ID = /^[0-9a-f-]{16,64}$/i;

  // The app root is the folder above app/ (works for index.html and for icons/pwa-check.html alike).
  var BASE = (function () {
    try {
      var s = doc.currentScript && doc.currentScript.src;
      return new URL(s ? '../' : './', s || root.location.href);
    } catch (e) { return null; }
  })();

  var T = {
    install: { en: 'Install Veto', nl: 'Veto installeren', fr: 'Installer Veto', de: 'Veto installieren' },
    installWhy: {
      en: 'Adds Veto to your home screen or app list. It then works without a connection.',
      nl: 'Zet Veto op je beginscherm of bij je apps. Daarna werkt het ook zonder verbinding.',
      fr: 'Ajoute Veto à votre écran d’accueil ou à vos applications. Il fonctionne ensuite sans connexion.',
      de: 'Setzt Veto auf deinen Startbildschirm oder in deine App-Liste. Danach funktioniert es auch ohne Verbindung.'
    },
    ios: {
      en: 'To add Veto to your home screen: tap Share, then Add to Home Screen.',
      nl: 'Veto op je beginscherm zetten: tik op Deel en dan op Zet op beginscherm.',
      fr: 'Pour ajouter Veto à l’écran d’accueil : touchez Partager, puis Sur l’écran d’accueil.',
      de: 'So setzt du Veto auf den Startbildschirm: Tippe auf Teilen, dann auf „Zum Home-Bildschirm“.'
    },
    offline: {
      en: 'Saved on this device: works offline.',
      nl: 'Bewaard op dit toestel: werkt ook offline.',
      fr: 'Enregistré sur cet appareil : fonctionne hors ligne.',
      de: 'Auf diesem Gerät gespeichert: funktioniert auch offline.'
    },
    installed: { en: 'Veto is installed.', nl: 'Veto is geïnstalleerd.', fr: 'Veto est installé.', de: 'Veto ist installiert.' },
    // Share-target hint on Messages and Screenshots (Android only: iOS has no share target for web apps).
    hintGet: {
      en: 'On Android: install Veto, then share a {thing} to it from {from}.',
      nl: 'Op Android: installeer Veto en deel daarna een {thing} ermee vanuit {from}.',
      fr: 'Sur Android : installez Veto, puis partagez-lui un {thing} depuis {from}.',
      de: 'Auf Android: Installiere Veto und teile dann {thing} aus {from} mit Veto.'
    },
    hintUse: {
      en: 'Tip: in {from}, tap Share and pick Veto.',
      nl: 'Tip: tik in {from} op Delen en kies Veto.',
      fr: 'Astuce : dans {from}, touchez Partager et choisissez Veto.',
      de: 'Tipp: Tippe in {from} auf Teilen und wähle Veto.'
    },
    thing: {
      message: { en: 'message', nl: 'bericht', fr: 'message', de: 'eine Nachricht' },
      screenshot: { en: 'screenshot', nl: 'screenshot', fr: 'capture d’écran', de: 'einen Screenshot' }
    },
    from: {
      message: { en: 'WhatsApp or your texts', nl: 'WhatsApp of je sms’jes', fr: 'WhatsApp ou vos SMS', de: 'WhatsApp oder deinen SMS' },
      screenshot: { en: 'your gallery', nl: 'je galerij', fr: 'votre galerie', de: 'deiner Galerie' }
    },
    installNow: { en: 'Install now', nl: 'Nu installeren', fr: 'Installer', de: 'Jetzt installieren' },
    ocrLater: {
      en: 'Screenshot reading needs one online use first.',
      nl: 'Screenshots lezen heeft eerst één keer internet nodig.',
      fr: 'La lecture de captures d’écran demande d’abord une utilisation en ligne.',
      de: 'Das Lesen von Screenshots braucht zuerst einmal Internet.'
    },
    update: {
      en: 'A new version of Veto is ready.', nl: 'Er is een nieuwe versie van Veto.',
      fr: 'Une nouvelle version de Veto est prête.', de: 'Eine neue Version von Veto ist bereit.'
    },
    updateBtn: { en: 'Update and reload', nl: 'Bijwerken en herladen', fr: 'Mettre à jour et recharger', de: 'Aktualisieren und neu laden' }
  };

  /* ---------------- capability checks (never throw) ---------------- */
  function originOK() {
    try {
      var l = root.location;
      return /^https?:$/.test(l.protocol) && !!l.origin && l.origin !== 'null' && root.origin !== 'null';
    } catch (e) { return false; }
  }
  function topLevel() {
    try { return root.top === root.self; } catch (e) { return false; }
  }
  function swSupported() {
    if (!BASE || !originOK() || !topLevel() || root.isSecureContext === false) return false;
    try { return 'serviceWorker' in nav && !!nav.serviceWorker && typeof nav.serviceWorker.register === 'function'; }
    catch (e) { return false; }   // opaque origins can throw SecurityError on access
  }
  function cachesOK() {
    try { return originOK() && typeof root.caches === 'object' && !!root.caches; } catch (e) { return false; }
  }
  function standalone() {
    try {
      if (nav.standalone === true) return true;
      return !!(root.matchMedia && (root.matchMedia('(display-mode: standalone)').matches || root.matchMedia('(display-mode: window-controls-overlay)').matches));
    } catch (e) { return false; }
  }
  function isIOS() {
    var ua = String(nav.userAgent || '');
    return /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  }
  function lang() {
    var l = V.app && V.app.settings && V.app.settings.lang;
    return l === 'nl' || l === 'fr' || l === 'de' ? l : 'en';
  }
  function t(key) { return T[key][lang()] || T[key].en; }
  function icon(name) { try { return V.icon ? V.icon(name) : ''; } catch (e) { return ''; } }
  function ss(fn) { try { return fn(root.sessionStorage); } catch (e) { return null; } }   // blocked storage: ignore
  function onReady(fn) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }

  var supported = swSupported();
  var state = { registered: false, offlineReady: false, ocrReady: false, optionalMissing: 0, updateReady: false, installable: false, installed: false, error: null };
  var reloading = false, waitingSW = null;
  var deferredPrompt = null;

  /* ---------------- registration ---------------- */
  var registration = new Promise(function (resolve) {
    if (!supported) { resolve(null); return; }
    function go() {
      var sw = new URL('sw.js', BASE).href;
      try {
        nav.serviceWorker.register(sw, { scope: BASE.href }).then(function (reg) {
          state.registered = true;
          resolve(reg);
          watchUpdates(reg);
          checkOffline();
        }, function (err) { state.error = String(err && err.message || err); resolve(null); });
      } catch (err) { state.error = String(err && err.message || err); resolve(null); }
    }
    // After the page has loaded, so the precache does not compete with the first render.
    if (doc.readyState === 'complete') go(); else root.addEventListener('load', go, { once: true });
  });

  // Shell readiness (index.html and every script and stylesheet it loads are saved) is not feature readiness (screenshot reading
  // needs its language files, fetched on first use; optional images and fonts may be missing). The service worker reports both.
  function askStatus(worker) {
    return new Promise(function (resolve) {
      if (!worker || typeof root.MessageChannel !== 'function') { resolve(null); return; }
      var done = false, ch = new root.MessageChannel();
      var timer = root.setTimeout(function () { if (!done) { done = true; resolve(null); } }, 4000);
      ch.port1.onmessage = function (e) { if (!done) { done = true; root.clearTimeout(timer); resolve(e.data || null); } };
      try { worker.postMessage({ type: 'veto:version' }, [ch.port2]); } catch (e) { done = true; root.clearTimeout(timer); resolve(null); }
    });
  }
  function checkOffline() {
    if (!supported || !cachesOK()) return;
    try {
      nav.serviceWorker.ready.then(function (reg) {
        return askStatus(reg && reg.active);
      }).then(function (st) {
        if (!st || st.dev) return;
        state.ocrReady = !!st.ocr;
        state.optionalMissing = st.optionalMissing || 0;
        if (st.shell) { state.offlineReady = true; paint(); }
      }, function () {});
    } catch (e) { /* ignore */ }
  }

  /* ---------------- updates: a new version waits until the person accepts it ---------------- */
  function watchUpdates(reg) {
    if (!reg || !nav.serviceWorker.controller) return;   // the first install is not an "update"
    function waiting(w) { if (w) { waitingSW = w; state.updateReady = true; paint(); } }
    if (reg.waiting) waiting(reg.waiting);
    reg.addEventListener('updatefound', function () {
      var w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', function () { if (w.state === 'installed' && nav.serviceWorker.controller) waiting(w); });
    });
    nav.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading || !updateAsked) return;
      // they started typing, or walked into the pitch, while the new version was taking over: ask instead
      if (autoUpdate && (used || inPitch(root.location.hash))) return;
      reloading = true;
      try { root.location.reload(); } catch (e) {}
    });
  }
  var updateAsked = false;
  function applyUpdate(auto) {
    if (!waitingSW) return;
    updateAsked = true;
    autoUpdate = auto === true;
    try { waitingSW.postMessage({ type: 'veto:skip-waiting' }); } catch (e) { updateAsked = false; }
  }

  /* ---------------- switching over by itself ----------------
     While the person has typed nothing and run nothing in this visit, a ready update is taken at the next page change
     (a reload they do not notice). Never during the pitch, never while a text field holds something. Otherwise the
     notice is shown near the top of the page as well as in the footer. */
  var used = false, autoUpdate = false, heldBack = false;
  function markUsed() { if (used) return; used = true; paintTop(); }
  ['input', 'change', 'drop', 'paste'].forEach(function (name) { doc.addEventListener(name, markUsed, true); });
  doc.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('button,input,select,textarea,label') : null;
    if (t && t.closest('#view')) markUsed();
  }, true);
  function textHeld() {
    return Array.prototype.some.call(doc.querySelectorAll('#view textarea, #view input'), function (f) {
      return !f.readOnly && (f.tagName === 'TEXTAREA' || /^(text|search|url|email|tel)$/.test(f.type)) && !!String(f.value).trim();
    });
  }
  function inPitch(address) { return /#\/?pitch\b/i.test(String(address || '')); }
  // registered before the router's own listener, so the page being left is still there to look at
  root.addEventListener('hashchange', function (e) {
    heldBack = false;
    if (!waitingSW) return;
    settleTop();
    if (used || inPitch(e.oldURL) || inPitch(root.location.hash)) return;
    if (textHeld()) { heldBack = true; root.setTimeout(paintTop, 0); return; }
    applyUpdate(true);
  });

  // The notice under the header. It first lies over the top of the page (nothing moves), and takes its own room at the
  // next page change, when everything below is redrawn anyway.
  var topBox = null;
  function paintTop() {
    var show = state.updateReady && (used || heldBack) && !inPitch(root.location.hash);
    if (!show) { if (topBox) topBox.hidden = true; return; }
    var view = doc.getElementById('view');
    if (!view || !view.parentNode) return;
    if (!topBox) {
      topBox = doc.createElement('div');
      topBox.id = 'veto-update-top'; topBox.className = 'pwa-top over';
      topBox.setAttribute('data-veto-ignore', '');
      topBox.innerHTML = '<div class="load-note" role="status"><div class="wrap"><p></p><button type="button" class="link"></button></div></div>';
      topBox.querySelector('button').addEventListener('click', function () { applyUpdate(); });
      view.parentNode.insertBefore(topBox, view);
    }
    var p = topBox.querySelector('p'), b = topBox.querySelector('button'), text = t('update');
    if (p.textContent !== text) p.textContent = text;
    b.textContent = t('updateBtn');
    topBox.setAttribute('lang', lang());
    topBox.hidden = false;
  }
  function settleTop() { if (topBox && !topBox.hidden) topBox.classList.remove('over'); }

  /* ---------------- install prompt ---------------- */
  root.addEventListener('beforeinstallprompt', function (e) {
    try { e.preventDefault(); } catch (err) {}
    deferredPrompt = e;
    state.installable = true;
    paint();
  });
  root.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    state.installable = false;
    state.installed = true;
    paint();
  });

  function install() {
    var p = deferredPrompt;
    if (!p || typeof p.prompt !== 'function') return;
    deferredPrompt = null;              // a prompt can be shown once
    state.installable = false;
    try {
      Promise.resolve(p.prompt()).then(function () { return p.userChoice; }).then(function (choice) {
        if (choice && choice.outcome === 'accepted') state.installed = true;
        paint(true);
      }, function () { paint(true); });
    } catch (e) { paint(true); }
  }

  /* ---------------- footer UI ---------------- */
  var css = [
    '.pwa-top[hidden]{display:none}',
    '.pwa-top.over{position:relative;height:0;z-index:30}',
    '.pwa-top.over .load-note{position:absolute;left:0;right:0;top:0}',
    '.pwa-row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:0 0 1em}',
    '.pwa-row[hidden],.pwa-row [hidden]{display:none}',
    '.pwa-row p{margin:0;display:flex;gap:6px;align-items:flex-start;font-size:14px;max-width:60ch}',
    '.pwa-row p svg{flex:none;width:18px;height:18px;margin-top:2px}',
    '.pwa-row .btn svg{width:20px;height:20px}'
  ].join('\n');
  var row = null, btn = null, iosP = null, offP = null, doneP = null, updP = null;

  function build() {
    if (row) return;
    var foot = doc.querySelector('footer .wrap') || doc.querySelector('footer');
    if (!foot) return;
    if (!doc.getElementById('veto-pwa-css')) {
      var s = doc.createElement('style'); s.id = 'veto-pwa-css'; s.textContent = css; doc.head.appendChild(s);
    }
    var cols = foot.querySelectorAll('.foot-col');
    var host = cols.length ? cols[cols.length - 1] : foot;
    row = doc.createElement('div');
    row.className = 'pwa-row'; row.id = 'veto-pwa'; row.hidden = true;
    row.innerHTML =
      '<button type="button" class="btn ghost small" id="veto-install" aria-describedby="veto-install-why" hidden></button>' +
      '<span class="sr" id="veto-install-why"></span>' +
      '<p id="veto-ios" hidden></p>' +
      '<p id="veto-offline" hidden></p>' +
      '<p id="veto-update" role="status" hidden></p>' +
      '<p id="veto-installed" role="status" hidden></p>';
    host.appendChild(row);
    btn = row.querySelector('#veto-install');
    iosP = row.querySelector('#veto-ios');
    offP = row.querySelector('#veto-offline');
    doneP = row.querySelector('#veto-installed');
    updP = row.querySelector('#veto-update');
    btn.addEventListener('click', install);
    updP.addEventListener('click', function (e) { if (e.target && e.target.id === 'veto-update-btn') applyUpdate(); });
    if (V.app && typeof V.app.onSettings === 'function') {
      V.app.onSettings(function (s, changed) { if (!changed || changed.indexOf('lang') >= 0) paint(); });
    }
    try {
      var mq = root.matchMedia && root.matchMedia('(display-mode: standalone)');
      if (mq && mq.addEventListener) mq.addEventListener('change', function () { paint(); });
    } catch (e) {}
    paint();
  }

  /* ---------------- share hint inside a view (Messages, Screenshots) ---------------- */
  var hints = [];
  function isAndroid() { return /Android/i.test(String(nav.userAgent || '')); }
  function paintHint(h) {
    var host = h.host, l = lang();
    if (!host.isConnected) return false;
    if (!isAndroid() || !supported) { host.hidden = true; return true; }
    var inApp = standalone() || state.installed;
    var thing = (T.thing[h.kind] || T.thing.message)[l] || T.thing.message.en;
    var from = (T.from[h.kind] || T.from.message)[l] || T.from.message.en;
    var txt = (inApp ? t('hintUse') : t('hintGet').split('{thing}').join(thing)).split('{from}').join(from);
    host.setAttribute('lang', l);
    host.textContent = txt;
    if (!inApp && state.installable && deferredPrompt) {
      var b = doc.createElement('button');
      b.type = 'button'; b.className = 'link'; b.textContent = t('installNow');
      b.addEventListener('click', install);
      host.appendChild(doc.createTextNode(' '));
      host.appendChild(b);
    }
    host.hidden = false;
    return true;
  }
  function hint(host, kind) {
    if (!host) return;
    var h = { host: host, kind: kind === 'screenshot' ? 'screenshot' : 'message' };
    hints = hints.filter(function (x) { return x.host.isConnected && x.host !== host; });
    hints.push(h);
    paintHint(h);
  }

  function paint(focusAfterInstall) {
    hints = hints.filter(paintHint);
    paintTop();
    if (!row) return;
    var l = lang();
    row.setAttribute('lang', l);
    var inApp = standalone();
    var showBtn = state.installable && !!deferredPrompt && !inApp;
    var hadFocus = doc.activeElement === btn;
    btn.innerHTML = icon('phone') + '<span>' + t('install') + '</span>';
    row.querySelector('#veto-install-why').textContent = t('installWhy');
    btn.hidden = !showBtn;
    iosP.innerHTML = icon('info') + '<span>' + t('ios') + '</span>';
    iosP.hidden = !(isIOS() && !inApp && originOK() && topLevel());
    offP.innerHTML = icon('check') + '<span>' + t('offline') + (state.offlineReady && !state.ocrReady ? ' ' + t('ocrLater') : '') + '</span>';
    offP.hidden = !state.offlineReady;
    updP.innerHTML = icon('info') + '<span>' + t('update') + ' <button type="button" class="link" id="veto-update-btn">' + t('updateBtn') + '</button></span>';
    updP.hidden = !state.updateReady;
    doneP.textContent = state.installed ? t('installed') : '';
    doneP.hidden = !state.installed || inApp;
    row.hidden = btn.hidden && iosP.hidden && offP.hidden && doneP.hidden && updP.hidden;
    // The install button vanished under keyboard focus: keep focus in the footer instead of losing it.
    if ((hadFocus || focusAfterInstall) && btn.hidden && !doneP.hidden) {
      doneP.setAttribute('tabindex', '-1');
      try { doneP.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  /* ---------------- share target pickup ---------------- */
  var current = null, expiry = 0;

  function clearKeys() {
    ss(function (s) { for (var k in KEYS) s.removeItem(KEYS[k]); });
  }
  function release(c) {
    if (c && c.imageURL) { try { URL.revokeObjectURL(c.imageURL); } catch (e) {} }
  }

  // The one place a share is consumed: session keys, the image object URL and V.pwa.share all go here.
  function takeShare() {
    var out = current;
    current = null;
    root.clearTimeout(expiry);
    V.pwa.share = null;
    clearKeys();
    release(out);
    return out;
  }

  function cleanURL(target) {
    try {
      var u = new URL(root.location.href);
      if (!u.searchParams.has('share')) return;
      u.searchParams.delete('share');
      if (target) u.hash = '#' + target;
      root.history.replaceState(root.history.state, '', u.pathname + u.search + u.hash);
    } catch (e) {}
  }

  function shareId() {
    try {
      var v = new URL(root.location.href).searchParams.get('share');
      return v && SHARE_ID.test(v) ? v : (v ? 'bad' : '');
    } catch (e) { return ''; }
  }

  // The address names a share that is gone (used, or older than 15 minutes): the message page says so.
  function lostShare() {
    cleanURL('');
    V.pwa.shareLost = true;
    try { root.dispatchEvent(new CustomEvent('veto:share-lost')); } catch (e) {}
  }
  function pickUpShare() {
    // Validate the request first: an ordinary launch (no ?share=<id>) never opens, reads or deletes the share cache.
    var id = shareId();
    if (!id) return Promise.resolve(null);
    if (id === 'bad' || !cachesOK() || !BASE) { cleanURL(''); return Promise.resolve(null); }
    var textURL = new URL('__veto-share/' + id + '/text', BASE).href;
    var imageURL = new URL('__veto-share/' + id + '/image', BASE).href;
    var cache;
    return root.caches.has(SHARE_CACHE).then(function (has) {
      if (!has) return null;
      return root.caches.open(SHARE_CACHE).then(function (c) {
        cache = c;
        return Promise.all([c.match(textURL), c.match(imageURL)]);
      });
    }).then(function (hits) {
      if (!hits || (!hits[0] && !hits[1])) return null;
      // Read this share, then delete it: a share is used once and never kept.
      return Promise.all([
        hits[0] ? hits[0].json().catch(function () { return null; }) : null,
        hits[1] ? hits[1].blob().catch(function () { return null; }) : null,
        hits[1] ? hits[1].headers : (hits[0] ? hits[0].headers : null)
      ]).then(function (got) {
        return Promise.all([cache.delete(textURL), cache.delete(imageURL)]).then(function () { return got; });
      });
    }).then(function (got) {
      if (!got) { lostShare(); return null; }
      var textObj = got[0], blob = got[1], headers = got[2];
      var at = (textObj && textObj.at) || (headers && Number(headers.get('x-veto-at'))) || 0;
      if (!at || Date.now() - at > SHARE_MAX_AGE) { lostShare(); return null; }
      var text = textObj && typeof textObj.text === 'string' ? textObj.text : '';
      var image = blob && blob.size && /^image\//.test(blob.type) ? blob : null;
      if (!text && !image) { cleanURL(''); return null; }
      used = true;
      var name = '';
      try { name = headers ? decodeURIComponent(headers.get('x-veto-name') || '') : ''; } catch (e) {}
      takeShare();   // a share still waiting from before is released first
      var url = image ? URL.createObjectURL(image) : '';
      var target = image ? 'lens' : 'messages';
      ss(function (s) {
        if (text) s.setItem(KEYS.text, text);
        if (image) { s.setItem(KEYS.image, url); s.setItem(KEYS.imageType, image.type); s.setItem(KEYS.imageName, name); }
        s.setItem(KEYS.at, String(at));
      });
      current = { text: text, image: image, imageURL: url, imageName: name, at: at, target: target,
        truncated: !!(textObj && textObj.truncated), length: (textObj && Number(textObj.length)) || text.length };
      V.pwa.share = current;
      // An unclaimed share does not stay in memory or sessionStorage for ever.
      root.clearTimeout(expiry);
      expiry = root.setTimeout(function () { takeShare(); }, SHARE_MAX_AGE);
      cleanURL(target);
      try { root.dispatchEvent(new CustomEvent('veto:share', { detail: current })); } catch (e) {}
      // Re-render the target view so it mounts with the share in place.
      if (V.app && typeof V.app.go === 'function') V.app.go(target);
      else if (root.location.hash !== '#' + target) root.location.hash = target;
      return current;
    }).catch(function () { cleanURL(''); return null; });
  }

  V.pwa = {
    supported: supported,
    registration: registration,
    share: null,
    shareLost: false,
    takeShare: takeShare,
    pickUpShare: pickUpShare,
    hint: hint,
    keys: KEYS,
    status: function () {
      return { supported: supported, registered: state.registered, offlineReady: state.offlineReady, ocrReady: state.ocrReady, updateReady: state.updateReady,
        installable: state.installable, installed: state.installed, standalone: standalone(), error: state.error };
    }
  };

  onReady(function () {
    build();
    pickUpShare();
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
