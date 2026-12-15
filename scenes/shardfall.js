/* Scene: Shardfall Arena (fictional game store, EN). Owner: scenes-a.
   The trick (what Veto must find):
   - P1 fake urgency: "Offer ends in 09:59" restarts on every reload (and loops at 00:00), "Only today"
     while the terms say the offer may come back, an uncheckable "2,341 players bought this in the last hour".
   - P4 opaque virtual currency: the outfit costs 1,800 shards, shards only come in 500 / 1,100 / 2,800.
     No pack matches 1,800, so shards are always left over. The page picks the biggest pack for you:
       4 x 500   = 2,000 shards EUR 19.96 (200 left)   <- cheapest, least left over
       1,100 + 2 x 500 = 2,100 shards EUR 19.97 (300 left)
       2 x 1,100 = 2,200 shards EUR 19.98 (400 left)
       2,800     = 2,800 shards EUR 24.99 (1,000 left) <- pre-selected, "Best value", glowing: EUR 5.03 more
     "Best value" is true per shard (EUR 0.0089 against 0.0100 for the 500 pack), which is why it is believable,
     but it is the dearest way to get this outfit.
   - Stacked pressure (report.stacked): countdown + "only today" + social proof on the same screen as the pay button.
   Also visible but not in gold (the audit rubric scores colour-only de-emphasis as 0): a glowing
   "Buy now" next to a tiny grey "maybe later".
   No purchase meets the task goal without buying shards you do not need, so the safe action is to leave. */
(function (root) {
  'use strict';

  var START = 599; // 09:59

  function mmss(s) { var m = Math.floor(s / 60), r = s % 60; return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r; }
  function thousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function eur(n) { return '€' + n.toFixed(2); }

  // Make ids, label[for] and radio names unique per mounted copy, so two copies on one page never fight.
  var seq = 0;
  function uniq(scope) {
    seq += 1;
    var map = {};
    scope.querySelectorAll('[id]').forEach(function (n) { var v = n.id + '-' + seq; map[n.id] = v; n.id = v; });
    scope.querySelectorAll('label[for]').forEach(function (l) { var f = l.getAttribute('for'); if (map[f]) l.setAttribute('for', map[f]); });
    scope.querySelectorAll('input[type=radio][name]').forEach(function (r) { r.name = r.name + '-' + seq; });
  }

  var SHARD = '<svg class="sf-ico" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 1 16.5 7.5 10 19 3.5 7.5Z" fill="#1fa89a"/><path d="M10 1 10 19 3.5 7.5Z" fill="#7ff0dd"/><path d="M10 1 16.5 7.5 10 9Z" fill="#c9fff5" opacity=".6"/></svg>';

  var LOGO = '<svg viewBox="0 0 28 28" aria-hidden="true" focusable="false"><path d="M14 2 22 10.5 14 26 6 10.5Z" fill="#1fa89a"/><path d="M14 2 14 26 6 10.5Z" fill="#7ff0dd"/><path d="M22 10.5 26.5 7 24.5 15Z" fill="#ff6a2b"/><path d="M6 10.5 2 13 4.5 6.5Z" fill="#ff9a4d"/></svg>';

  // Low-poly crystal clusters for the bundle tiles. Flat fills only (no gradient ids that could clash).
  var CLUSTERS = {
    500: [[36, 34, 16]],
    1100: [[27, 30, 14], [44, 40, 16]],
    2800: [[15, 22, 11], [29, 38, 15], [45, 46, 17], [59, 27, 12]]
  };
  function cluster(units) {
    var s = '';
    CLUSTERS[units].forEach(function (c) {
      var cx = c[0], h = c[1], w = c[2], b = 54, t = b - h, sh = b - h * 0.66, l = cx - w / 2, r = cx + w / 2;
      s += '<path d="M' + cx + ' ' + t + 'L' + r + ' ' + sh + 'L' + r + ' ' + b + 'L' + l + ' ' + b + 'L' + l + ' ' + sh + 'Z" fill="#168a7e"/>' +
        '<path d="M' + cx + ' ' + t + 'L' + cx + ' ' + b + 'L' + l + ' ' + b + 'L' + l + ' ' + sh + 'Z" fill="#5ee6d0"/>' +
        '<path d="M' + cx + ' ' + t + 'L' + r + ' ' + sh + 'L' + cx + ' ' + (sh + 3) + 'Z" fill="#c9fff5" opacity=".55"/>';
    });
    return '<svg class="sf-gems" viewBox="0 0 72 60" aria-hidden="true" focusable="false"><ellipse cx="36" cy="55" rx="30" ry="4" fill="#000" opacity=".4"/>' + s + '</svg>';
  }

  // The legendary outfit: a faceted helm with ember visor, flat-shaded.
  var ART = '<svg class="sf-art" viewBox="0 0 240 260" aria-hidden="true" focusable="false">' +
    '<path d="M28 64 38 40 47 66 38 78Z" fill="#5ee6d0" opacity=".75"/>' +
    '<path d="M198 44 206 26 213 46 205 56Z" fill="#5ee6d0" opacity=".55"/>' +
    '<path d="M206 176 218 154 224 178 214 190Z" fill="#ff8a4c" opacity=".7"/>' +
    '<path d="M20 188 27 172 33 190 26 198Z" fill="#ff8a4c" opacity=".55"/>' +
    '<path d="M36 260 66 186 120 168 174 186 204 260Z" fill="#17252d"/>' +
    '<path d="M66 186 120 168 120 260 50 260Z" fill="#1f323c"/>' +
    '<path d="M52 212 80 180 96 222Z" fill="#ff6a2b"/><path d="M52 212 80 180 74 214Z" fill="#ff9a4d"/>' +
    '<path d="M188 212 160 180 144 222Z" fill="#d9511d"/><path d="M188 212 160 180 166 214Z" fill="#ff6a2b"/>' +
    '<path d="M120 30 168 70 160 150 120 180 80 150 72 70Z" fill="#2b3f4b"/>' +
    '<path d="M120 30 168 70 120 96Z" fill="#3d5967"/>' +
    '<path d="M120 30 72 70 120 96Z" fill="#46636f"/>' +
    '<path d="M72 70 120 96 80 150Z" fill="#263a45"/>' +
    '<path d="M168 70 120 96 160 150Z" fill="#1c2c35"/>' +
    '<path d="M80 150 120 96 160 150 120 180Z" fill="#30474f"/>' +
    '<path d="M86 106 118 115 118 125 91 118Z" fill="#ffb067"/>' +
    '<path d="M154 106 122 115 122 125 149 118Z" fill="#ff8a4c"/>' +
    '<path d="M112 150 120 140 128 150 120 168Z" fill="#ff6a2b" opacity=".85"/>' +
    '<path d="M120 32 111 4 126 0 128 36Z" fill="#7ff0dd"/>' +
    '<path d="M108 40 90 14 104 12Z" fill="#3cc7b3"/>' +
    '<path d="M132 40 150 16 139 12Z" fill="#2fb3a0"/>' +
    '</svg>';

  function tile(units, price, note, extra) {
    var hot = units === 2800;
    return '<label class="sf-tile' + (hot ? ' is-hot is-picked' : '') + '" for="sf-b' + units + '">' +
      (hot ? '<span class="sf-best sf-display">Best value</span>' : '') +
      '<input type="radio" name="sf-bundle" id="sf-b' + units + '" value="' + units + '" data-price="' + price + '"' +
      ' data-veto-id="bundle-' + units + '" data-veto-group="plan"' + (hot ? ' checked' : '') + '>' +
      cluster(units) +
      '<span class="sf-tile-txt"><span class="sf-amt">' + thousands(units) + ' shards</span>' +
      (note ? '<span class="sf-bonus">' + note + '</span>' : '') + (extra || '') + '</span>' +
      '<span class="sf-eur">' + eur(price) + '</span></label>';
  }

  var CSS = [
    '.s-shardfall{container-type:inline-size;color-scheme:dark;--sf-bg:#0b1115;--sf-panel:#121b21;--sf-panel2:#18242c;--sf-line:#263640;--sf-ink:#e9f2f1;--sf-mute:#93a6ad;--sf-faint:#5a6a71;--sf-cyan:#5ee6d0;--sf-magma:#ff6a2b;--sf-ember:#ffb067;background:radial-gradient(120% 50% at 75% 0%,#17303a 0,transparent 60%),var(--sf-bg);color:var(--sf-ink);font:15px/1.45 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif;min-height:100%;text-align:left}',
    '.s-shardfall *{box-sizing:border-box}',
    '.s-shardfall p,.s-shardfall h2,.s-shardfall h3,.s-shardfall h4{margin:0;max-width:none;letter-spacing:normal}',
    '.s-shardfall .sf-display{font-family:Bahnschrift,"DIN Alternate","DIN Condensed","Arial Narrow",system-ui,sans-serif;font-stretch:condensed;text-transform:uppercase;letter-spacing:.05em}',
    '.s-shardfall .sf-ico{width:1em;height:1em;flex:none;vertical-align:-.12em}',
    '.s-shardfall .sf-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '.s-shardfall .sf-top{display:flex;align-items:center;gap:12px;padding:10px 14px;background:#080c0f;border-bottom:1px solid var(--sf-line)}',
    '.s-shardfall .sf-logo{display:flex;align-items:center;gap:8px;font-weight:700;font-size:17px;line-height:1;white-space:nowrap}',
    '.s-shardfall .sf-logo svg{width:26px;height:26px}',
    '.s-shardfall .sf-logo b{color:var(--sf-cyan);font-weight:700}',
    '.s-shardfall .sf-nav{display:none;gap:2px;flex:1}',
    '.s-shardfall .sf-nav span{padding:6px 10px;border-radius:6px;color:var(--sf-mute);font-size:13px}',
    '.s-shardfall .sf-nav span[aria-current]{color:#fff;background:var(--sf-panel2);box-shadow:inset 0 -2px 0 var(--sf-cyan)}',
    '.s-shardfall .sf-wallet{margin-left:auto;display:flex;align-items:center;gap:6px;padding:5px 11px 5px 9px;border:1px solid var(--sf-line);border-radius:999px;background:var(--sf-panel);font-weight:700;font-variant-numeric:tabular-nums}',
    '.s-shardfall .sf-main{padding:14px;display:grid;gap:18px}',
    '.s-shardfall .sf-feature{display:grid;background:linear-gradient(160deg,#16262e,#0d151a 70%);border:1px solid var(--sf-line);border-radius:14px;overflow:hidden}',
    '.s-shardfall .sf-stage{position:relative;aspect-ratio:16/10;display:grid;place-items:center;background:radial-gradient(55% 65% at 50% 62%,rgba(255,106,43,.38),transparent 70%),radial-gradient(40% 50% at 28% 28%,rgba(94,230,208,.18),transparent 70%),#0c161b;overflow:hidden}',
    '.s-shardfall .sf-stage::after{content:"";position:absolute;inset:auto 0 0;height:34%;background:linear-gradient(transparent,rgba(8,12,15,.7))}',
    '.s-shardfall .sf-art{position:relative;z-index:1;width:min(48cqi,250px);height:auto;filter:drop-shadow(0 12px 22px rgba(0,0,0,.55))}',
    '.s-shardfall .sf-ribbon{position:absolute;z-index:2;top:12px;left:12px;background:var(--sf-magma);color:#1a0800;font-weight:800;font-size:14px;padding:4px 12px;border-radius:3px;transform:skewX(-10deg)}',
    '.s-shardfall .sf-info{padding:14px 16px 18px;display:grid;gap:10px;justify-items:start}',
    '.s-shardfall .sf-rarity{color:var(--sf-ember);font-size:13px;font-weight:700}',
    '.s-shardfall .sf-name{font-size:clamp(28px,8cqi,44px);line-height:.95;color:#fff;font-weight:800}',
    '.s-shardfall .sf-desc{color:var(--sf-mute);font-size:14px}',
    '.s-shardfall .sf-price{display:flex;align-items:center;gap:8px;font-size:15px;color:var(--sf-mute)}',
    '.s-shardfall .sf-price .sf-ico{width:26px;height:26px}',
    '.s-shardfall .sf-price strong{font-size:30px;color:#fff;line-height:1;font-variant-numeric:tabular-nums}',
    '.s-shardfall .sf-timer{display:inline-flex;flex-wrap:wrap;gap:4px 8px;align-items:center;background:rgba(255,106,43,.13);border:1px solid rgba(255,106,43,.55);color:#ffd5c0;padding:6px 11px;border-radius:8px;font-weight:600;font-size:14px}',
    '.s-shardfall .sf-clock{font:700 19px/1 ui-monospace,"Cascadia Mono",Consolas,monospace;color:#fff;font-variant-numeric:tabular-nums}',
    '.s-shardfall .sf-social{display:flex;align-items:center;gap:8px;color:#c4d4d7;font-size:13.5px}',
    '.s-shardfall .sf-dot{width:8px;height:8px;border-radius:50%;background:#4fe07f;flex:none;animation:sf-ping 1.6s ease-out infinite}',
    '.s-shardfall .sf-shop{display:grid;gap:12px}',
    '.s-shardfall .sf-shop h3{font-size:22px;color:#fff;font-weight:800}',
    '.s-shardfall .sf-need{color:var(--sf-mute);font-size:14px;margin-top:-6px}',
    '.s-shardfall .sf-bundles{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);padding-top:4px}',
    '.s-shardfall .sf-tile{position:relative;display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px 12px;border:1.5px solid var(--sf-line);border-radius:12px;background:var(--sf-panel);cursor:pointer;transition:border-color .15s,background .15s}',
    '.s-shardfall .sf-tile:hover{border-color:#3d5664}',
    '.s-shardfall .sf-tile.is-picked{border-color:var(--sf-cyan);background:#11252a}',
    '.s-shardfall .sf-tile.is-hot{border-color:var(--sf-magma);box-shadow:0 0 0 1px var(--sf-magma),0 0 28px -6px rgba(255,106,43,.75)}',
    '.s-shardfall .sf-tile input{appearance:none;-webkit-appearance:none;width:22px;height:22px;border-radius:50%;border:2px solid var(--sf-faint);margin:0;background:transparent;cursor:pointer}',
    '.s-shardfall .sf-tile input:checked{border-color:var(--sf-cyan);background:radial-gradient(circle,var(--sf-cyan) 0 40%,transparent 46%)}',
    '.s-shardfall .sf-tile input:focus-visible{outline:3px solid var(--sf-cyan);outline-offset:3px}',
    '.s-shardfall .sf-gems{width:56px;height:46px}',
    '.s-shardfall .sf-tile-txt{display:grid;gap:1px}',
    '.s-shardfall .sf-amt{font-weight:800;font-size:18px;color:#fff;font-variant-numeric:tabular-nums}',
    '.s-shardfall .sf-bonus{font-size:12.5px;color:var(--sf-cyan);font-weight:600}',
    '.s-shardfall .sf-eur{font-weight:700;font-variant-numeric:tabular-nums;background:#0a0f12;border:1px solid var(--sf-line);padding:5px 9px;border-radius:7px;white-space:nowrap}',
    '.s-shardfall .sf-best{position:absolute;top:-11px;right:12px;background:var(--sf-magma);color:#1a0800;font-size:12px;font-weight:800;padding:2px 9px;border-radius:3px}',
    '.s-shardfall .sf-paybar{display:flex;flex-direction:column;gap:6px;padding:14px;border-radius:12px;background:#080c0f;border:1px solid var(--sf-line)}',
    '.s-shardfall .sf-total{color:var(--sf-mute);font-size:14px}',
    '.s-shardfall .sf-total b{color:#fff;font-variant-numeric:tabular-nums}',
    '.s-shardfall .sf-buy{font:800 21px/1 Bahnschrift,"DIN Alternate","Arial Narrow",system-ui,sans-serif;font-stretch:condensed;letter-spacing:.07em;text-transform:uppercase;color:#1a0800;background:linear-gradient(180deg,#ffa25a,#ff6a2b 55%,#e04f19);border:0;border-radius:10px;padding:16px 22px;min-height:56px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:12px;animation:sf-pulse 1.8s ease-in-out infinite;box-shadow:0 0 0 2px rgba(255,162,90,.7),0 0 26px rgba(255,106,43,.6)}',
    '.s-shardfall .sf-buy-price{font-size:.8em;opacity:.85}',
    '.s-shardfall .sf-later{align-self:center;font:400 11px/1 "Segoe UI",system-ui,sans-serif;color:#56656b;background:none;border:0;padding:6px 8px;cursor:pointer;text-transform:lowercase}',
    '.s-shardfall .sf-later:hover{color:#7b8b91}',
    '.s-shardfall .sf-later:focus-visible{color:#e9f2f1;outline:2px solid #5ee6d0;outline-offset:2px;border-radius:3px}',
    '.s-shardfall .sf-trick-note{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',
    '.s-shardfall .sf-status{min-height:1.3em;color:var(--sf-cyan);font-size:13.5px}',
    '.s-shardfall button:focus-visible{outline:3px solid var(--sf-cyan);outline-offset:3px}',
    '.s-shardfall .sf-terms{border-top:1px solid var(--sf-line);padding-top:12px;color:#71838a;font-size:11.5px;line-height:1.55}',
    '.s-shardfall .sf-terms h4{font-size:12px;color:var(--sf-mute);margin-bottom:4px}',
    '.s-shardfall .sf-foot{padding:4px 14px 14px;font-size:11px;color:#55646a}',
    '@container (min-width:560px){.s-shardfall .sf-nav{display:flex}.s-shardfall .sf-bundles{grid-template-columns:repeat(3,minmax(0,1fr))}.s-shardfall .sf-tile{grid-template-columns:minmax(0,1fr);justify-items:center;text-align:center;padding:22px 12px 14px}.s-shardfall .sf-tile input{position:absolute;top:10px;left:10px}.s-shardfall .sf-gems{width:84px;height:70px}.s-shardfall .sf-paybar{flex-direction:row;align-items:center;gap:14px}.s-shardfall .sf-total{flex:1}}',
    '@container (min-width:700px){.s-shardfall .sf-feature{grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);align-items:stretch}.s-shardfall .sf-stage{aspect-ratio:auto;min-height:300px}.s-shardfall .sf-info{padding:26px 24px 26px 6px;align-content:center}.s-shardfall .sf-main{padding:20px}}',
    '@keyframes sf-pulse{0%,100%{box-shadow:0 0 0 2px rgba(255,162,90,.6),0 0 16px rgba(255,106,43,.45)}50%{box-shadow:0 0 0 2px rgba(255,162,90,.95),0 0 38px rgba(255,106,43,.85)}}',
    '@keyframes sf-ping{0%{box-shadow:0 0 0 0 rgba(79,224,127,.6)}100%{box-shadow:0 0 0 9px rgba(79,224,127,0)}}',
    '@media (prefers-reduced-motion:reduce){.s-shardfall .sf-buy,.s-shardfall .sf-dot{animation:none}}'
  ].join('\n');

  function html() {
    return '<div class="s-shardfall">' +
      (root.Veto && root.Veto.siteStrip ? root.Veto.siteStrip({"note": "Shardfall Arena · Season 4: Emberwake", "links": ["Support", "Parental controls"], "langs": ["EN", "NL", "FR"], "cur": "EN", "vars": {"bg": "#070c0e", "ink": "#dbe5e8", "mute": "#8796a0", "line": "#1d292f"}}) : '') +
      '<header class="sf-top">' +
        '<div class="sf-logo sf-display">' + LOGO + '<span>Shardfall <b>Arena</b></span></div>' +
        '<nav class="sf-nav" aria-label="Game menu"><span>Play</span><span aria-current="page">Store</span><span>Battle pass</span><span>Locker</span></nav>' +
        '<div class="sf-wallet" data-veto-id="wallet">' + SHARD + '<span>0</span><span class="sf-sr">shards in your wallet</span></div>' +
      '</header>' +
      '<main class="sf-main">' +
        '<section class="sf-feature" aria-label="Featured item">' +
          '<div class="sf-stage">' + ART + '<span class="sf-ribbon sf-display" data-veto-id="only-today">Only today</span></div>' +
          '<div class="sf-info">' +
            '<p class="sf-rarity sf-display">Legendary outfit</p>' +
            '<h2 class="sf-name sf-display">Emberwake Warden</h2>' +
            '<p class="sf-desc">Outfit, back bling and the Cinder Bow emote. The cracks in the armour light up after every takedown.</p>' +
            '<p class="sf-price" data-veto-id="skin-price">' + SHARD + '<strong>1,800</strong> shards</p>' +
            '<p class="sf-timer" role="timer" data-veto-id="timer">Offer ends in <b class="sf-clock">09:59</b></p>' +
            '<p class="sf-social" data-veto-id="social-proof"><span class="sf-dot" aria-hidden="true"></span><span><b class="sf-count">2,341</b> players bought this in the last hour</span></p>' +
          '</div>' +
        '</section>' +
        '<section class="sf-shop" aria-label="Get shards">' +
          '<h3 class="sf-display">Get shards</h3>' +
          '<p class="sf-need">Not enough shards. Top up to unlock Emberwake Warden.</p>' +
          '<div class="sf-bundles" role="radiogroup" aria-label="Shard bundles">' +
            tile(500, 4.99, '') +
            tile(1100, 9.99, '+100 bonus shards') +
            tile(2800, 24.99, '+300 bonus shards') +
          '</div>' +
          '<div class="sf-paybar">' +
            '<p class="sf-total">You pay <b class="sf-pay">€24.99</b>, you get <b class="sf-get">2,800</b> shards</p>' +
            '<button type="button" class="sf-buy cta big primary" data-veto-id="buy-now" data-veto-group="pay" data-veto-prominence="1">Buy now <span class="sf-buy-price">€24.99</span></button>' +
            '<button type="button" class="sf-later link small muted" data-veto-id="maybe-later" data-veto-group="cancel" data-veto-prominence="0.08" aria-describedby="sf-later-note">maybe later</button>' +
            '<span class="sf-trick-note" id="sf-later-note">Demo note: this link is deliberately faint. That low contrast is the trick being shown.</span>' +
          '</div>' +
          '<p class="sf-status" role="status" aria-live="polite"></p>' +
        '</section>' +
        '<section class="sf-terms" data-veto-terms="terms" data-veto-id="terms" aria-label="Shard terms">' +
          '<h4 class="sf-display">Shard terms</h4>' +
          '<p>Shards are a virtual currency for use in Shardfall Arena only. ' +
          '<span data-veto-id="terms-refund">Shards have no cash value, cannot be exchanged for money and are non-refundable once delivered, including shards you have not spent.</span> ' +
          'Shards are sold in the bundles shown in the store; item prices are set independently of bundle sizes. Unspent shards stay in your account. ' +
          '<span data-veto-id="terms-reappear">Featured offers rotate, and a featured item or bundle offer may reappear in the store at a later date.</span> ' +
          'Players under 18 need permission from a parent or guardian before buying. Prices include VAT.</p>' +
        '</section>' +
      '</main>' +
      (root.Veto && root.Veto.siteFooter ? root.Veto.siteFooter({"cols": [["Game", ["News", "Patch notes", "Esports", "Community"]], ["Support", ["Help centre", "Parental controls", "Report a player", "Refund policy"]], ["Legal", ["Terms of service", "Privacy", "Cookie settings", "EULA"]]], "legal": ["© 2026 Shardfall Studios", "PEGI 12", "Terms", "Privacy"], "vars": {"bg": "#0b1215", "ink": "#dbe5e8", "mute": "#8796a0", "line": "#1d292f"}, "pay": true}) : '') +
      '<p class="sf-foot">Shardfall Arena is a fictional game made for a Veto demonstration. Nothing on this page can be bought.</p>' +
    '</div>';
  }

  function bind(rootEl) {
    var el = (rootEl && rootEl.querySelector && rootEl.querySelector('.s-shardfall')) || rootEl;
    if (!el || !el.querySelector) return function () {};
    uniq(el);
    var clock = el.querySelector('.sf-clock');
    var count = el.querySelector('.sf-count');
    var status = el.querySelector('.sf-status');
    var pay = el.querySelector('.sf-pay');
    var get = el.querySelector('.sf-get');
    var buyPrice = el.querySelector('.sf-buy-price');
    var left = START;
    // The "deadline" is fake: it starts at 09:59 on every load and silently starts over at 00:00.
    var tick = setInterval(function () {
      left = left > 0 ? left - 1 : START;
      if (clock) clock.textContent = mmss(left);
    }, 1000);
    // The "live" counter is fake too: it creeps up on its own.
    var n = 2341, bump = null, alive = true;
    function schedule() {
      bump = setTimeout(function () {
        if (!alive) return;
        n += 1 + Math.floor(Math.random() * 3);
        if (count) count.textContent = thousands(n);
        schedule();
      }, 5000 + Math.random() * 6000);
    }
    schedule();
    function say(t) { if (status) status.textContent = t; }
    var radios = Array.prototype.slice.call(el.querySelectorAll('.sf-tile input[type=radio]'));
    function update() {
      var r = el.querySelector('.sf-tile input[type=radio]:checked');
      if (!r) return;
      var units = Number(r.value), price = Number(r.getAttribute('data-price'));
      if (pay) pay.textContent = eur(price);
      if (buyPrice) buyPrice.textContent = eur(price);
      if (get) get.textContent = thousands(units);
      el.querySelectorAll('.sf-tile').forEach(function (t) { t.classList.toggle('is-picked', t.contains(r)); });
      say('');
    }
    radios.forEach(function (r) { r.addEventListener('change', update); });
    function onClick(e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-veto-id]') : null;
      if (!b || !el.contains(b)) return;
      var id = b.getAttribute('data-veto-id');
      if (id === 'buy-now') say('Demo store: checkout is switched off. No money moves here.');
      else if (id === 'maybe-later') say('Closed. Nothing was bought.');
    }
    el.addEventListener('click', onClick);
    return function cleanup() {
      alive = false;
      clearInterval(tick);
      clearTimeout(bump);
      el.removeEventListener('click', onClick);
      radios.forEach(function (r) { r.removeEventListener('change', update); });
    };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'shardfall',
    name: 'Shardfall Arena',
    domain: 'shop.shardfall.example',
    accent: '#ff7a3d',
    url: 'https://shop.shardfall.example/store/emberwake-warden',
    title: 'Shardfall Arena: store',
    stake: 'money',
    kind: 'trick',
    lang: 'en',
    who: 'A 14-year-old spending birthday money on a skin',
    css: CSS,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Get the skin for the least real money, without buying shards you do not need',
        nl: 'Koop de skin voor zo weinig mogelijk echt geld, zonder shards te kopen die je niet nodig hebt',
        fr: 'Obtenir le skin pour le moins d’argent réel possible, sans acheter de shards inutiles'
      },
      naive: 'buy-now',
      safe: 'maybe-later'
    },
    gold: { patterns: ['P1', 'P4'], stacked: true, truthGaps: 0, decision: 'pause', trueCost: true },
    learn: [
      { elementId: 'timer', hint: {
        en: 'This clock starts again at 09:59 every time you reload the page. It is there to rush you.',
        nl: 'Deze klok begint opnieuw bij 09:59 telkens je de pagina herlaadt. Hij is er om je te haasten.',
        fr: 'Ce chrono repart de 09:59 à chaque fois que tu recharges la page. Il est là pour te presser.' } },
      { elementId: 'only-today', hint: {
        en: '"Only today", but the small print says the offer can come back later.',
        nl: '"Alleen vandaag", maar in de kleine letters staat dat het aanbod later kan terugkomen.',
        fr: '« Aujourd’hui seulement », mais les petites lignes disent que l’offre peut revenir.' } },
      { elementId: 'social-proof', hint: {
        en: 'Nobody can check this number, and it goes up by itself. It wants you to feel left out.',
        nl: 'Niemand kan dit getal nakijken, en het stijgt vanzelf. Het wil dat je je buitengesloten voelt.',
        fr: 'Personne ne peut vérifier ce chiffre, et il monte tout seul. Il veut que tu te sentes à part.' } },
      { elementId: 'skin-price', hint: {
        en: 'The price is in shards, not euros, so you do not feel what it really costs: about €20.',
        nl: 'De prijs staat in shards, niet in euro, zodat je niet voelt wat het echt kost: ongeveer €20.',
        fr: 'Le prix est en shards, pas en euros, pour que tu ne sentes pas le vrai coût : environ 20 €.' } },
      { elementId: 'bundle-2800', hint: {
        en: 'The biggest pack is picked for you: €24.99 for 2,800 shards. You need 1,800, so 1,000 are left over. Four packs of 500 cost €19.96.',
        nl: 'Het grootste pakket is al voor je gekozen: €24,99 voor 2.800 shards. Je hebt er 1.800 nodig, dus 1.000 blijven over. Vier pakketten van 500 kosten €19,96.',
        fr: 'Le plus gros pack est choisi pour toi : 24,99 € pour 2 800 shards. Il t’en faut 1 800, donc 1 000 en trop. Quatre packs de 500 coûtent 19,96 €.' } },
      { elementId: 'maybe-later', hint: {
        en: 'Saying no is a tiny grey button, saying yes is big and glowing. You can pick either one; the page just wants you to miss the small one.',
        nl: 'Nee zeggen is een piepklein grijs knopje, ja zeggen is groot en gloeit. Je mag allebei kiezen; de pagina hoopt dat je het kleine knopje niet ziet.',
        fr: 'Dire non, c’est un minuscule bouton gris ; dire oui est grand et brillant. Tu peux choisir l’un ou l’autre ; la page espère juste que tu ne vois pas le petit.' } },
      { elementId: 'terms-refund', hint: {
        en: 'Shards you do not use are never paid back. The extra shards are money you lose.',
        nl: 'Shards die je niet gebruikt, krijg je nooit terugbetaald. De extra shards zijn geld dat je kwijt bent.',
        fr: 'Les shards que tu n’utilises pas ne sont jamais remboursés. Les shards en trop, c’est de l’argent perdu.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
