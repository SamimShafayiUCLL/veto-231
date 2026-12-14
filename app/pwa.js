/* Veto PWA glue (classic script, defer; load it before app/app.js).
   1. Registers ../sw.js (relative to this file) only where a service worker can work: http(s), a secure
      context, the top-level window (not a sandboxed, opaque-origin or embedded frame). Errors stay silent.
   2. Footer: an "Install Veto" button when the browser offers installation (beforeinstallprompt), an iOS hint
      (Share, then Add to Home Screen), and "Saved on this device" once the offline copy is complete.
      These texts follow the Veto language setting (EN/NL/FR).
   3. Share target pickup: the service worker keeps a shared text/image in Cache Storage and opens
      ./?share=1#messages (text) or ./?share=1#lens (image). On load this file moves them, once, into
        sessionStorage 'veto-share-text'        the shared title + text + url, joined by newlines
        sessionStorage 'veto-share-image'       a blob: URL of the shared image (valid in this page only)
        sessionStorage 'veto-share-image-type'  its MIME type;  'veto-share-image-name' its file name
        sessionStorage 'veto-share-at'          when it was shared (ms since epoch)
      and Veto.pwa.share = { text, image: Blob|null, imageURL, imageName, at, target }; deletes the Cache copy;
      fires window event 'veto:share' (detail = the same object); then shows #messages or #lens.
      Views read the keys on mount and should call Veto.pwa.takeShare() (or remove the keys) once used.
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
    installNow: { en: 'Install now', nl: 'Nu installeren', fr: 'Installer', de: 'Jetzt installieren' }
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
  var state = { registered: false, offlineReady: false, installable: false, installed: false, error: null };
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
          checkOffline();
        }, function (err) { state.error = String(err && err.message || err); resolve(null); });
      } catch (err) { state.error = String(err && err.message || err); resolve(null); }
    }
    // After the page has loaded, so the precache does not compete with the first render.
    if (doc.readyState === 'complete') go(); else root.addEventListener('load', go, { once: true });
  });

  function checkOffline() {
    if (!supported || !cachesOK()) return;
    try {
      nav.serviceWorker.ready.then(function () {
        return root.caches.keys().then(function (names) {
          var slug = (new URL('./', BASE).pathname.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) || 'root';   // same slug as sw.js
          var app = names.filter(function (n) { return n.indexOf('veto-app-' + slug + '-') === 0; });
          if (!app.length) return false;
          return root.caches.open(app[app.length - 1]).then(function (c) { return c.match(new URL('index.html', BASE).href); })
            .then(function (hit) { return !!hit; });
        });
      }).then(function (ok) { if (ok) { state.offlineReady = true; paint(); } }, function () {});
    } catch (e) { /* ignore */ }
  }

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
    '.pwa-row{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:0 0 1em}',
    '.pwa-row[hidden],.pwa-row [hidden]{display:none}',
    '.pwa-row p{margin:0;display:flex;gap:6px;align-items:flex-start;font-size:14px;max-width:60ch}',
    '.pwa-row p svg{flex:none;width:18px;height:18px;margin-top:2px}',
    '.pwa-row .btn svg{width:20px;height:20px}'
  ].join('\n');
  var row = null, btn = null, iosP = null, offP = null, doneP = null;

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
      '<p id="veto-installed" role="status" hidden></p>';
    host.appendChild(row);
    btn = row.querySelector('#veto-install');
    iosP = row.querySelector('#veto-ios');
    offP = row.querySelector('#veto-offline');
    doneP = row.querySelector('#veto-installed');
    btn.addEventListener('click', install);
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
    offP.innerHTML = icon('check') + '<span>' + t('offline') + '</span>';
    offP.hidden = !state.offlineReady;
    doneP.textContent = state.installed ? t('installed') : '';
    doneP.hidden = !state.installed || inApp;
    row.hidden = btn.hidden && iosP.hidden && offP.hidden && doneP.hidden;
    // The install button vanished under keyboard focus: keep focus in the footer instead of losing it.
    if ((hadFocus || focusAfterInstall) && btn.hidden && !doneP.hidden) {
      doneP.setAttribute('tabindex', '-1');
      try { doneP.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  /* ---------------- share target pickup ---------------- */
  var current = null;

  function clearKeys() {
    ss(function (s) { for (var k in KEYS) s.removeItem(KEYS[k]); });
  }

  function takeShare() {
    var out = current;
    current = null;
    V.pwa.share = null;
    clearKeys();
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

  function pickUpShare() {
    var flagged = false;
    try { flagged = new URL(root.location.href).searchParams.get('share') === '1'; } catch (e) {}
    if (!cachesOK() || !BASE) { if (flagged) cleanURL(''); return Promise.resolve(null); }
    var textURL = new URL('__veto-share/text', BASE).href;
    var imageURL = new URL('__veto-share/image', BASE).href;
    var cache;
    return root.caches.has(SHARE_CACHE).then(function (has) {
      if (!has) return null;
      return root.caches.open(SHARE_CACHE).then(function (c) {
        cache = c;
        return Promise.all([c.match(textURL), c.match(imageURL)]);
      });
    }).then(function (hits) {
      if (!hits || (!hits[0] && !hits[1])) return null;
      // Read both, then delete them: a share is used once and never kept.
      return Promise.all([
        hits[0] ? hits[0].json().catch(function () { return null; }) : null,
        hits[1] ? hits[1].blob().catch(function () { return null; }) : null,
        hits[1] ? hits[1].headers : null
      ]).then(function (got) {
        return Promise.all([cache.delete(textURL), cache.delete(imageURL)]).then(function () { return got; });
      });
    }).then(function (got) {
      if (!got) { if (flagged) cleanURL(''); return null; }
      var textObj = got[0], blob = got[1], headers = got[2];
      var at = (textObj && textObj.at) || (headers && Number(headers.get('x-veto-at'))) || 0;
      // Only a share that just arrived (the service worker opened this page with ?share=1) is shown.
      if (!flagged || !at || Date.now() - at > SHARE_MAX_AGE) { cleanURL(''); return null; }
      var text = textObj && typeof textObj.text === 'string' ? textObj.text : '';
      var image = blob && blob.size && /^image\//.test(blob.type) ? blob : null;
      if (!text && !image) { cleanURL(''); return null; }
      var name = '';
      try { name = headers ? decodeURIComponent(headers.get('x-veto-name') || '') : ''; } catch (e) {}
      var url = image ? URL.createObjectURL(image) : '';
      var target = image ? 'lens' : 'messages';
      clearKeys();
      ss(function (s) {
        if (text) s.setItem(KEYS.text, text);
        if (image) { s.setItem(KEYS.image, url); s.setItem(KEYS.imageType, image.type); s.setItem(KEYS.imageName, name); }
        s.setItem(KEYS.at, String(at));
      });
      current = { text: text, image: image, imageURL: url, imageName: name, at: at, target: target };
      V.pwa.share = current;
      cleanURL(target);
      try { root.dispatchEvent(new CustomEvent('veto:share', { detail: current })); } catch (e) {}
      // Re-render the target view so it mounts with the share in place.
      if (V.app && typeof V.app.go === 'function') V.app.go(target);
      else if (root.location.hash !== '#' + target) root.location.hash = target;
      return current;
    }).catch(function () { if (flagged) cleanURL(''); return null; });
  }

  V.pwa = {
    supported: supported,
    registration: registration,
    share: null,
    takeShare: takeShare,
    pickUpShare: pickUpShare,
    hint: hint,
    keys: KEYS,
    status: function () {
      return { supported: supported, registered: state.registered, offlineReady: state.offlineReady,
        installable: state.installable, installed: state.installed, standalone: standalone(), error: state.error };
    }
  };

  onReady(function () {
    build();
    pickUpShare();
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
