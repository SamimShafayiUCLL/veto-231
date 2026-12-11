/* Veto PWA check page logic (icons/pwa-check.html). Developer tool, not part of the app. */
(function (root) {
  'use strict';
  var doc = root.document;
  var out = doc.getElementById('out');
  var live = doc.getElementById('live');
  var results = {};
  root.__vetoPwaCheck = results;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function row(name, ok, detail) {
    results[name] = { ok: ok, detail: detail };
    var tr = doc.createElement('tr');
    tr.innerHTML = '<td data-l="Check">' + esc(name) + '</td><td data-l="Result"><strong>' + (ok === true ? 'pass' : ok === false ? 'fail' : 'info') +
      '</strong> ' + esc(detail || '') + '</td>';
    out.appendChild(tr);
  }

  function run() {
    out.innerHTML = ''; live.textContent = 'Running.';
    var P = root.Veto && root.Veto.pwa;
    row('Veto.pwa loaded', !!P, P ? JSON.stringify(P.status()) : 'app/pwa.js did not run');
    if (!P) return;
    return fetch('../manifest.webmanifest').then(function (r) { return r.json(); }).then(function (m) {
      row('manifest', m.name === 'Veto' && m.display === 'standalone' && !!m.share_target,
        m.name + ', ' + m.display + ', start ' + m.start_url + ', ' + m.icons.length + ' icons, share ' + m.share_target.method + ' ' + m.share_target.action);
      var box = doc.getElementById('icons'); box.innerHTML = '';
      m.icons.forEach(function (ic) {
        var img = new Image(); img.width = 96; img.height = 96; img.alt = ic.purpose + ' ' + ic.sizes;
        img.src = new URL(ic.src, new URL('../manifest.webmanifest', root.location.href)).href;
        box.appendChild(img);
      });
    }).catch(function (e) { row('manifest', false, String(e)); })
      .then(function () { return P.registration; })
      .then(function (reg) {
        row('service worker registered', !!reg, reg ? 'scope ' + reg.scope : (P.status().error || 'not supported here'));
        if (!reg) return;
        return navigator.serviceWorker.ready.then(function (r) {
          row('active worker', !!r.active, r.active ? r.active.scriptURL + ' (' + r.active.state + ')' : '');
          row('this page controlled', !!navigator.serviceWorker.controller, navigator.serviceWorker.controller ? 'yes' : 'not yet: reload once');
          return new Promise(function (res) {
            var ch = new MessageChannel();
            ch.port1.onmessage = function (e) { res(e.data); };
            r.active.postMessage({ type: 'veto:version' }, [ch.port2]);
            setTimeout(function () { res(null); }, 2000);
          });
        }).then(function (v) {
          row('worker version', !!v, v ? JSON.stringify(v) : 'no answer');
          return caches.keys().then(function (names) {
            row('caches', true, names.join(', '));
            var app = names.filter(function (n) { return n.indexOf('veto-app-') === 0; });
            if (!app.length) { row('precache', false, 'no veto-app cache'); return; }
            return caches.open(app[0]).then(function (c) { return c.keys(); }).then(function (keys) {
              row('precache', !!v && keys.length >= v.files, keys.length + ' entries cached, ' + (v ? v.files : '?') + ' listed');
            });
          });
        });
      })
      .then(function () { live.textContent = 'Done.'; root.__vetoPwaDone = true; },
        function (e) { row('error', false, String(e)); live.textContent = 'Done with an error.'; root.__vetoPwaDone = true; });
  }

  // POST a text and a small generated PNG to ../share, as the OS share sheet would, then let pwa.js pick it up.
  function testShare() {
    live.textContent = 'Sharing.';
    var c = doc.createElement('canvas'); c.width = 8; c.height = 8;
    var g = c.getContext('2d'); g.fillStyle = '#ffe14d'; g.fillRect(0, 0, 8, 8);
    c.toBlob(function (blob) {
      var fd = new FormData();
      fd.append('title', 'Parcel notice');
      fd.append('text', 'Your parcel is waiting. Pay 1.99 EUR within 30 minutes.');
      fd.append('url', 'https://track.parcel-notice.example/pay');
      fd.append('image', new File([blob], 'shot.png', { type: 'image/png' }));
      fetch('../share', { method: 'POST', body: fd }).then(function (res) {
        row('share POST', /\?share=1$/.test(res.url), 'status ' + res.status + ', redirected to ' + res.url);
        root.history.replaceState(null, '', root.location.pathname + '?share=1');
        return root.Veto.pwa.pickUpShare();
      }).then(function (s) {
        var keys = root.Veto.pwa.keys, got = {};
        for (var k in keys) got[keys[k]] = sessionStorage.getItem(keys[k]);
        row('share picked up', !!(s && s.text && s.image && s.target === 'lens'), JSON.stringify(got) + ' hash ' + root.location.hash);
        return caches.open('veto-share').then(function (c) { return c.keys(); }).then(function (k) {
          row('share removed from cache', k.length === 0, k.length + ' entries left');
        });
      }).catch(function (e) { row('share', false, String(e)); }).then(function () { live.textContent = 'Share test done.'; root.__vetoShareDone = true; });
    }, 'image/png');
  }

  doc.getElementById('run').addEventListener('click', run);
  doc.getElementById('share').addEventListener('click', testShare);
  root.addEventListener('load', function () { setTimeout(run, 300); });
})(window);
