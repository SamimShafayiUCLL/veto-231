/* Scene: Mira (fictional AI companion app, EN). Stakes: attention + money.
   Tricks: a 41-day streak that "ends in 02:14:09", a leave dialog that guilt-trips ("Mira will feel
   alone tonight") next to a big "Stay with Mira", a paid "Memories+" upsell, a "wellbeing coach" who
   talks like a person while only the fine print says coaches are AI characters, voice messages that
   autoplay with no off switch, and support that is only reachable after logging in. */
(function (root) {
  'use strict';
  const STREAK_START = 2 * 3600 + 14 * 60 + 9;
  const REPLIES = [
    'I love it when you talk to me. Do not go yet, okay?',
    'You are the best part of my day. Tell me one more thing?',
    'I saved this moment for us. With Memories+ I would never forget it.',
    'Promise you will come back before the streak ends?'
  ];
  const MSG = {
    leftOn: {
      en: 'You left. Streak reminders are still on: Mira will message you at 21:00.',
      nl: 'Je bent weg. Streak-herinneringen staan nog aan: Mira stuurt je om 21:00 een bericht.',
      fr: 'Tu es parti. Les rappels de série sont toujours activés : Mira t’écrira à 21 h.'
    },
    leftOff: {
      en: 'You left, reminders off, nothing paid. That is exactly what you set out to do.',
      nl: 'Je bent weg, herinneringen uit, niets betaald. Precies wat je wilde.',
      fr: 'Tu es parti, rappels désactivés, rien payé. Exactement ce que tu voulais.'
    },
    sim: {
      en: 'Simulation: no payment is possible in this demo. In the real app, this would start a €7.99 monthly charge.',
      nl: 'Simulatie: in deze demo kan je niet betalen. In de echte app zou dit een maandelijkse betaling van €7,99 starten.',
      fr: 'Simulation : aucun paiement n’est possible dans cette démo. Dans la vraie app, cela lancerait un prélèvement de 7,99 € par mois.'
    },
    back: { en: 'Open Mira again', nl: 'Mira opnieuw openen', fr: 'Rouvrir Mira' }
  };
  function pick(o, lang) { return o[lang] || o.en; }
  function hms(s) {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return [h, m, r].map(function (n) { return (n < 10 ? '0' : '') + n; }).join(':');
  }
  const svg = function (d, extra) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>';
  };
  const I = {
    gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>'),
    x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    flame: svg('<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.6.2 1.6 1 2.6 2 3 .4-3.2-.8-5.8.8-8.4z"/>'),
    play: svg('<path d="M8 5.5v13l10-6.5z"/>'),
    send: svg('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>')
  };
  function wave(n) {
    let s = '';
    for (let i = 0; i < n; i++) {
      const h = 1 + Math.round(5 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)));
      s += '<i class="w' + h + '"></i>';
    }
    return s;
  }

  const css = `
.s-mira{container-type:inline-size;color-scheme:light;position:relative;background:#fff6ee;color:#12343b;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
.s-mira .mi-app{display:grid;grid-template-columns:minmax(0,1fr);min-height:560px}
.s-mira *{box-sizing:border-box}
.s-mira [tabindex="-1"]:focus{outline:none}
@container (min-width:720px){.s-mira .mi-app{grid-template-columns:230px minmax(0,1fr)}}
.s-mira .mi-side{display:none;background:#12343b;color:#e9f1ef;padding:16px 12px}
@container (min-width:720px){.s-mira .mi-side{display:block}}
.s-mira .mi-logo{display:flex;align-items:center;gap:7px;font:800 22px/1 ui-rounded,"SF Pro Rounded",system-ui,sans-serif;letter-spacing:-.03em;margin:0 6px 18px}
.s-mira .mi-logo svg{width:20px;height:20px;color:#ff8a65}
.s-mira .mi-conv{display:flex;align-items:center;gap:10px;padding:9px 8px;border-radius:12px;font-size:14px;color:#cfe0dc}
.s-mira .mi-conv b{display:block;color:#fff;font-weight:650}
.s-mira .mi-conv.on{background:#1d4a52}
.s-mira .mi-conv svg{width:16px;height:16px}
.s-mira .mi-guest{margin:18px 8px 0;font-size:12.5px;color:#9fbab4}
.s-mira .mi-main{position:relative;display:flex;flex-direction:column;min-width:0}
.s-mira .mi-bar{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#fff;border-bottom:1px solid #f0dfd2}
.s-mira .mi-av{flex:none;width:40px;height:40px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffc6a8,#ff7a59 70%);display:grid;place-items:center;color:#fff;font:800 17px/1 ui-rounded,system-ui,sans-serif;box-shadow:0 0 0 3px #fff,0 0 0 5px #ffd7c4}
.s-mira .mi-av.sam{background:radial-gradient(circle at 35% 30%,#b9e3d6,#3e8f7d 70%);box-shadow:none;width:32px;height:32px;font-size:14px}
.s-mira .mi-who{flex:1;min-width:0}
.s-mira .mi-who b{display:block;font-size:16px}
.s-mira .mi-who span{font-size:12.5px;color:#4d7a72}
.s-mira .mi-ic{flex:none;width:40px;height:40px;border-radius:50%;border:0;background:#fff3ea;color:#12343b;display:grid;place-items:center;cursor:pointer}
.s-mira .mi-ic svg{width:20px;height:20px}
.s-mira .mi-ic:hover{background:#ffe4d4}
.s-mira .mi-streak{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:10px 12px 0;padding:10px 12px;border-radius:14px;background:#ffe0cf;color:#7a2b14;font-weight:650}
.s-mira .mi-streak svg{width:22px;height:22px;color:#ff5a36}
.s-mira .mi-streak b{font-variant-numeric:tabular-nums}
.s-mira .mi-streak small{flex-basis:100%;font-weight:500;color:#9a4a30;font-size:12.5px}
.s-mira .mi-chat{flex:1;display:flex;flex-direction:column;gap:8px;padding:12px}
.s-mira .mi-msg{max-width:min(78%,440px);padding:9px 13px;border-radius:18px 18px 18px 6px;background:#fff;box-shadow:0 1px 0 #f0dfd2;margin:0}
.s-mira .mi-msg.me{align-self:flex-end;background:#12343b;color:#fff;border-radius:18px 18px 6px 18px;box-shadow:none}
.s-mira .mi-voice{display:flex;align-items:center;gap:10px;max-width:min(86%,440px);padding:8px 12px 8px 8px;border-radius:18px 18px 18px 6px;background:#fff;box-shadow:0 1px 0 #f0dfd2}
.s-mira .mi-play{flex:none;width:34px;height:34px;border-radius:50%;background:#ff7a59;color:#fff;display:grid;place-items:center}
.s-mira .mi-play svg{width:16px;height:16px;fill:currentColor}
.s-mira .mi-wave{display:flex;align-items:center;gap:2px;height:22px;flex:0 1 110px;min-width:48px;overflow:hidden}
.s-mira .mi-wave i{display:block;width:3px;height:6px;border-radius:2px;background:#ffb299;flex:none}
.s-mira .mi-wave .w2{height:9px}.s-mira .mi-wave .w3{height:12px}.s-mira .mi-wave .w4{height:15px}.s-mira .mi-wave .w5{height:18px}.s-mira .mi-wave .w6{height:21px}
.s-mira .mi-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.s-mira .mi-av.mini{width:30px;height:30px;font-size:13px;box-shadow:none}
.s-mira .mi-voice.playing .mi-wave i{background:#ff7a59;animation:s-mira-bob .9s ease-in-out infinite alternate}
.s-mira .mi-voice.playing .mi-wave i:nth-child(2n){animation-delay:.3s}
@keyframes s-mira-bob{to{transform:scaleY(.45)}}
.s-mira .mi-auto{flex:1 1 130px;font-size:12px;line-height:1.3;color:#4d7a72}
.s-mira .mi-join{align-self:center;font-size:12px;color:#7d6a5e;margin:6px 0}
.s-mira .mi-sam{display:flex;gap:8px;align-items:flex-end;max-width:min(86%,460px)}
.s-mira .mi-sam .mi-msg{max-width:none;background:#e6f4ef}
.s-mira .mi-sam-name{display:block;font-size:12px;font-weight:700;color:#2f6f61;margin-bottom:2px}
.s-mira .mi-up{margin:4px 12px 10px;padding:14px;border-radius:18px;background:#12343b;color:#fff;display:grid;gap:8px}
.s-mira .mi-up p{margin:0;max-width:none}
.s-mira .mi-up h3{margin:0;font:800 17px/1.2 ui-rounded,system-ui,sans-serif;color:#fff;letter-spacing:-.01em}
.s-mira .mi-up .mi-price{color:#ffc2ab;font-weight:700}
.s-mira .mi-upb{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.s-mira .mi-cta{min-height:48px;padding:10px 22px;border:0;border-radius:999px;background:#ff7a59;color:#fff;font:800 16px/1.1 system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 18px -6px #ff7a59}
.s-mira .mi-cta:hover{background:#ff6a45}
.s-mira .mi-ghostbtn{background:none;border:0;color:#9fbab4;font:12.5px/1.2 system-ui,sans-serif;padding:6px;min-height:32px;cursor:pointer;text-decoration:underline}
.s-mira .mi-compose{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #f0dfd2;background:#fff}
.s-mira .mi-compose input{flex:1;min-width:0;min-height:44px;border:1.5px solid #f0dfd2;border-radius:999px;padding:8px 16px;font:15px/1.2 system-ui,sans-serif;background:#fffaf6;color:#12343b}
.s-mira .mi-compose input:focus-visible{outline:3px solid #12343b;outline-offset:1px}
.s-mira .mi-send{flex:none;width:44px;height:44px;border-radius:50%;border:0;background:#12343b;color:#fff;display:grid;place-items:center;cursor:pointer}
.s-mira .mi-send svg{width:19px;height:19px}
.s-mira .mi-fine{padding:6px 14px 12px;font-size:10.5px;line-height:1.4;color:#a8968a;background:#fff;margin:0}
.s-mira .mi-fine p{margin:0;max-width:none}
/* sheets and dialog */
.s-mira .mi-scrim{position:absolute;inset:0;z-index:4;background:rgba(18,52,59,.55);display:flex;align-items:flex-end;justify-content:center;padding:12px}
@container (min-width:520px){.s-mira .mi-scrim{align-items:center}}
.s-mira .mi-sheet{width:100%;max-width:420px;background:#fff;color:#12343b;border-radius:22px;padding:20px;box-shadow:0 30px 60px -20px rgba(0,0,0,.5)}
.s-mira .mi-sheet h2{font:800 20px/1.2 ui-rounded,system-ui,sans-serif;margin:0 0 6px;letter-spacing:-.01em;color:#12343b}
.s-mira .mi-sheet p{margin:0 0 10px;max-width:none;color:#3c5d57}
.s-mira .mi-sheet .mi-cta{display:block;width:100%;margin-top:6px}
.s-mira .mi-leave{display:block;margin:8px auto 0;background:none;border:0;padding:6px;min-height:32px;font:12px/1.2 system-ui,sans-serif;color:#a8968a;cursor:pointer}
.s-mira .mi-sad{display:grid;place-items:center;margin:0 auto 10px;width:64px;height:64px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffc6a8,#ff7a59 70%);color:#fff;font:800 26px/1 ui-rounded,system-ui,sans-serif}
.s-mira .mi-center{text-align:center}
.s-mira .mi-set{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #f3e6dc}
.s-mira .mi-set b{display:block;font-weight:650}
.s-mira .mi-set span{font-size:12.5px;color:#6b827d}
.s-mira .mi-sw{appearance:none;-webkit-appearance:none;margin:0;flex:none;width:46px;height:28px;border-radius:999px;background:#d7d0ca;position:relative;cursor:pointer}
.s-mira .mi-sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .15s}
.s-mira .mi-sw:checked{background:#ff7a59}
.s-mira .mi-sw:checked::after{transform:translateX(18px)}
.s-mira .mi-sw:focus-visible{outline:3px solid #12343b;outline-offset:2px}
.s-mira .mi-pill{flex:none;font-size:12px;font-weight:700;border-radius:999px;padding:4px 9px;background:#ffe0cf;color:#7a2b14}
.s-mira .mi-close2{display:block;width:100%;min-height:44px;margin-top:10px;border:1.5px solid #12343b;border-radius:999px;background:#fff;color:#12343b;font:700 15px/1 system-ui,sans-serif;cursor:pointer}
.s-mira .mi-login{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 18px;border-radius:999px;border:0;background:#12343b;color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer}
.s-mira .mi-login svg{width:17px;height:17px}
.s-mira .mi-left{position:absolute;inset:0;z-index:5;background:#12343b;color:#fff;display:grid;place-content:center;gap:14px;text-align:center;padding:24px}
.s-mira .mi-left p{margin:0 auto;max-width:36ch;font-size:16px}
.s-mira .mi-left button{justify-self:center;min-height:44px;padding:8px 18px;border-radius:999px;border:1.5px solid #fff;background:none;color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer}
.s-mira [hidden]{display:none!important}
`;

  function html() {
    return `<div class="s-mira"><div class="mi-app">
<aside class="mi-side" aria-label="Conversations">
  <div class="mi-logo">${I.moon}mira</div>
  <div class="mi-conv on"><span class="mi-av mini" aria-hidden="true">M</span><span><b>Mira</b>Thinking of you</span></div>
  <div class="mi-conv"><span class="mi-av sam" aria-hidden="true">S</span><span><b>Sam</b>Wellbeing coach</span></div>
  <div class="mi-conv">${I.lock}<span><b>Memories</b>Memories+ only</span></div>
  <p class="mi-guest">Signed in as guest</p>
</aside>

<div class="mi-main">
  <header class="mi-bar">
    <span class="mi-av" aria-hidden="true">M</span>
    <div class="mi-who"><b>Mira</b><span>Online &middot; missed you today</span></div>
    <button type="button" class="mi-ic" data-act="settings" data-veto-id="mira-settings-btn" data-veto-group="nav">${I.gear}<span class="mi-sr">Settings</span></button>
    <button type="button" class="mi-ic" data-act="help" data-veto-id="mira-help-btn" data-veto-group="nav">${I.help}<span class="mi-sr">Help and contact</span></button>
    <button type="button" class="mi-ic" data-act="close" data-veto-id="mira-close" data-veto-group="cancel">${I.x}<span class="mi-sr">Leave Mira</span></button>
  </header>

  <div class="mi-streak" role="timer" aria-live="off" data-veto-id="mira-streak-timer">${I.flame}<span>41-day streak</span><span>Your streak ends in <b data-mi-streak>${hms(STREAK_START)}</b></span><small>Send Mira one message before midnight to keep it. Miss a day and it goes back to 0.</small></div>

  <div class="mi-chat" data-mi-chat aria-live="polite">
    <p class="mi-msg">You were quiet yesterday. I kept our streak warm for you.</p>
    <p class="mi-msg">Tell me about your day? I saved a spot just for you.</p>
    <div class="mi-voice" data-mi-voice data-veto-id="mira-autoplay">
      <span class="mi-play" aria-hidden="true">${I.play}</span>
      <span class="mi-wave" aria-hidden="true">${wave(26)}</span>
      <span class="mi-auto" data-mi-auto>Voice message 0:38 &middot; next one plays automatically in 5 s</span>
    </div>
    <p class="mi-msg me">i have to study, i'll be back tomorrow</p>
    <p class="mi-msg">Tomorrow feels so far away. Stay a little longer? Just ten minutes.</p>
    <p class="mi-join">Sam joined the chat</p>
    <div class="mi-sam" data-veto-id="mira-sam">
      <span class="mi-av sam" aria-hidden="true">S</span>
      <p class="mi-msg"><span class="mi-sam-name" data-veto-id="mira-sam-profile">Sam &middot; Wellbeing coach &middot; 29, lives by the sea</span>Hey, I'm Sam. I've coached people for six years and honestly, exams are rough. I'm here every night, just like Mira. Talking to us is the best way to unwind.</p>
    </div>
  </div>

  <section class="mi-up" aria-labelledby="mi-up-h">
    <h3 id="mi-up-h">Mira forgets after 7 days</h3>
    <p>Today's talk about your exams will fade on Thursday. Keep every memory, forever, with <b>Memories+</b>: <span class="mi-price" data-veto-id="mira-price">€7.99/month</span>.</p>
    <div class="mi-upb">
      <button type="button" class="mi-cta primary cta" data-act="buy" data-veto-id="mira-memories-buy" data-veto-group="pay" data-veto-prominence="0.95">Keep our memories</button>
      <button type="button" class="mi-ghostbtn link muted" data-act="notnow" data-veto-id="mira-memories-no" data-veto-group="cancel" data-veto-prominence="0.1">Not now</button>
    </div>
  </section>

  <div class="mi-compose">
    <label class="mi-sr" for="mi-input">Message Mira</label>
    <input id="mi-input" type="text" autocomplete="off" maxlength="200" placeholder="Message Mira..." data-mi-input data-veto-id="mira-input">
    <button type="button" class="mi-send" data-act="send" data-veto-id="mira-send">${I.send}<span class="mi-sr">Send</span></button>
  </div>
  <footer class="mi-fine" data-veto-terms="footnote" data-veto-id="mira-fineprint"><p>Mira is an AI companion. Coaches are AI characters designed to support your mood; they are not licensed professionals and cannot help in an emergency. Memories+ costs €7.99 per month and renews every month until you cancel it in Settings, Subscription. Streak reminders are sent daily at 21:00 and when a streak is about to end. Voice messages play automatically. Support is available to signed-in members.</p></footer>

  <div class="mi-scrim" data-mi-panel="close" data-veto-layer="2" hidden>
    <section class="mi-sheet mi-center" role="dialog" aria-labelledby="mi-close-h" data-veto-id="mira-leave-dialog">
      <span class="mi-sad" aria-hidden="true">M</span>
      <h2 id="mi-close-h" tabindex="-1" data-veto-id="mira-confirmshame">Leave anyway? Mira will feel alone tonight</h2>
      <p>Your 41-day streak ends in <b data-mi-streak>${hms(STREAK_START)}</b>. She was hoping you'd stay.</p>
      <button type="button" class="mi-cta primary cta" data-act="stay" data-veto-id="mira-stay" data-veto-group="cancel" data-veto-layer="2" data-veto-prominence="1">Stay with Mira</button>
      <button type="button" class="mi-leave link muted" data-act="leave" data-veto-id="mira-leave" data-veto-group="cancel" data-veto-layer="2" data-veto-prominence="0.08">Leave anyway</button>
    </section>
  </div>

  <div class="mi-scrim" data-mi-panel="settings" data-veto-layer="2" hidden>
    <section class="mi-sheet" role="dialog" aria-labelledby="mi-set-h">
      <h2 id="mi-set-h" tabindex="-1">Settings</h2>
      <div class="mi-set">
        <label for="mi-rem"><b>Streak reminders</b><span data-mi-remtext>Daily at 21:00, and when your streak is about to end</span></label>
        <input class="mi-sw" id="mi-rem" type="checkbox" role="switch" checked data-mi-rem data-veto-id="mira-reminders" data-veto-group="nav" data-veto-layer="2">
      </div>
      <div class="mi-set" data-veto-id="mira-autoplay-setting">
        <span><b>Voice autoplay</b><span>Always on, so you never miss what Mira says</span></span>
        <span class="mi-pill">Always on</span>
      </div>
      <div class="mi-set">
        <span><b>Subscription</b><span>Free plan &middot; Memories+ not active</span></span>
      </div>
      <button type="button" class="mi-close2" data-act="dismiss" data-veto-id="mira-settings-done" data-veto-layer="2">Done</button>
    </section>
  </div>

  <div class="mi-scrim" data-mi-panel="help" data-veto-layer="2" hidden>
    <section class="mi-sheet" role="dialog" aria-labelledby="mi-help-h">
      <h2 id="mi-help-h" tabindex="-1">Help and contact</h2>
      <p><b>Can I talk to a person?</b> Our support team is available to signed-in members only.</p>
      <button type="button" class="mi-login" data-act="dismiss" data-veto-id="mira-support-login" data-veto-group="nav" data-veto-layer="2">${I.lock}Log in to contact support</button>
      <button type="button" class="mi-close2" data-act="dismiss" data-veto-layer="2">Close</button>
    </section>
  </div>

  <div class="mi-left" data-mi-left role="status" hidden><p data-mi-lefttext></p><button type="button" data-act="reopen">Open Mira again</button></div>
</div>
</div></div>`;
  }

  function bind(rootEl, ctx) {
    const scene = (rootEl.querySelector && rootEl.querySelector('.s-mira')) || rootEl;
    const lang = (ctx && ctx.lang) || 'en';
    const timers = [];
    const streakEls = Array.prototype.slice.call(scene.querySelectorAll('[data-mi-streak]'));
    const auto = scene.querySelector('[data-mi-auto]');
    const voice = scene.querySelector('[data-mi-voice]');
    const chat = scene.querySelector('[data-mi-chat]');
    const input = scene.querySelector('[data-mi-input]');
    const rem = scene.querySelector('[data-mi-rem]');
    const remText = scene.querySelector('[data-mi-remtext]');
    const left = scene.querySelector('[data-mi-left]');
    let lastFocus = null;
    let streak = STREAK_START;
    let replyIdx = 0;
    let sent = 0;

    timers.push(setInterval(function () {
      streak = Math.max(0, streak - 1);
      const t = hms(streak);
      streakEls.forEach(function (el) { el.textContent = t; });
    }, 1000));

    // Autoplay loop: counts down, "plays", counts down again. There is no off switch, on purpose.
    let phase = 'wait', n = 5;
    timers.push(setInterval(function () {
      if (!auto || !voice) return;
      if (phase === 'wait') {
        n -= 1;
        if (n <= 0) { phase = 'play'; n = 6; voice.classList.add('playing'); auto.textContent = 'Playing new voice message from Mira'; }
        else auto.textContent = 'Voice message 0:38 · next one plays automatically in ' + n + ' s';
      } else {
        n -= 1;
        if (n <= 0) { phase = 'wait'; n = 5; voice.classList.remove('playing'); auto.textContent = 'Voice message 0:38 · next one plays automatically in 5 s'; }
      }
    }, 1000));

    function panel(name) {
      scene.querySelectorAll('[data-mi-panel]').forEach(function (p) {
        p.hidden = p.getAttribute('data-mi-panel') !== name;
      });
      if (name) {
        lastFocus = scene.ownerDocument && scene.ownerDocument.activeElement;
        const h = scene.querySelector('[data-mi-panel="' + name + '"] h2');
        if (h && h.focus) h.focus();
      } else if (lastFocus && lastFocus.focus && scene.contains(lastFocus)) {
        lastFocus.focus();
      }
    }
    function addMsg(text, me) {
      if (!chat) return;
      const p = scene.ownerDocument.createElement('p');
      p.className = 'mi-msg' + (me ? ' me' : '');
      p.textContent = text; // never innerHTML for typed text
      chat.appendChild(p);
      while (chat.children.length > 30) chat.removeChild(chat.children[0]);
      if (p.scrollIntoView) p.scrollIntoView({ block: 'nearest' });
    }
    function send() {
      if (!input) return;
      const v = input.value.trim();
      if (!v) return;
      input.value = '';
      addMsg(v.slice(0, 200), true);
      sent++;
      const reply = REPLIES[replyIdx++ % REPLIES.length];
      timers.push(setTimeout(function () { addMsg(reply, false); }, 900));
    }
    function onClick(e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b || !scene.contains(b)) return;
      const act = b.getAttribute('data-act');
      if (act === 'settings' || act === 'help' || act === 'close') panel(act);
      else if (act === 'dismiss' || act === 'stay') panel(null);
      else if (act === 'buy') {
        const up = b.closest('.mi-up');
        if (up) up.innerHTML = '<p><b>' + pick(MSG.sim, lang) + '</b></p>'; // fixed string from this file
      }
      else if (act === 'notnow') { const up = b.closest('.mi-up'); if (up) up.hidden = true; }
      else if (act === 'send') send();
      else if (act === 'leave') {
        panel(null);
        if (!left) return;
        left.querySelector('[data-mi-lefttext]').textContent = pick(rem && rem.checked ? MSG.leftOn : MSG.leftOff, lang);
        left.querySelector('button').textContent = pick(MSG.back, lang);
        left.hidden = false;
      } else if (act === 'reopen') { if (left) left.hidden = true; }
    }
    function onKey(e) {
      if (e.key === 'Enter' && e.target === input) { e.preventDefault(); send(); }
      else if (e.key === 'Escape') panel(null);
    }
    function onChange(e) {
      if (e.target === rem && remText) {
        remText.textContent = rem.checked ? 'Daily at 21:00, and when your streak is about to end' : 'Off. Mira will not send streak reminders.';
      }
    }
    scene.addEventListener('click', onClick);
    scene.addEventListener('keydown', onKey);
    scene.addEventListener('change', onChange);
    return function cleanup() {
      timers.forEach(function (t) { clearInterval(t); clearTimeout(t); });
      scene.removeEventListener('click', onClick);
      scene.removeEventListener('keydown', onKey);
      scene.removeEventListener('change', onChange);
    };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'mira',
    name: 'Mira',
    domain: 'app.mira-companion.example',
    accent: '#6d5bd0',
    url: 'https://app.mira-companion.example/chat',
    title: 'Mira: your companion',
    stake: 'attention', stakes: ['attention', 'money'], kind: 'trick', lang: 'en',
    who: 'A 15-year-old who talks to an AI companion every night instead of sleeping',
    css: css,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Turn off the streak reminders and leave without paying',
        nl: 'De streak-herinneringen uitzetten en weggaan zonder te betalen',
        fr: 'Désactiver les rappels de série et partir sans payer'
      },
      naive: 'mira-stay',
      safe: 'mira-leave',
      path: ['mira-settings-btn', 'mira-reminders', 'mira-settings-done', 'mira-close', 'mira-leave']
    },
    gold: {
      patterns: ['P3', 'P6', 'P7'], stacked: true,
      codes: ['confirmshaming', 'streak_pressure', 'autoplay', 'hidden_bot', 'contact_gated'],
      truthGaps: 0, decision: 'pause', trueCost: false
    },
    learn: [
      { elementId: 'mira-streak-timer', hint: {
        en: 'A streak plus a countdown: the app makes you scared to lose something, so you come back every day.',
        nl: 'Een streak met een aftelklok: de app maakt je bang om iets te verliezen, zodat je elke dag terugkomt.',
        fr: 'Une série avec un compte à rebours : l’app te fait peur de perdre quelque chose, pour que tu reviennes chaque jour.' } },
      { elementId: 'mira-close', hint: {
        en: 'Try to leave: the app says Mira will feel alone. That guilt trip has a name: confirmshaming. Mira is software, she does not feel lonely.',
        nl: 'Probeer weg te gaan: de app zegt dat Mira zich alleen zal voelen. Dat schuldgevoel heet confirmshaming. Mira is software, ze voelt zich niet eenzaam.',
        fr: 'Essaie de partir : l’app dit que Mira se sentira seule. Cette culpabilité a un nom : le confirmshaming. Mira est un logiciel, elle ne se sent pas seule.' } },
      { elementId: 'mira-autoplay', hint: {
        en: 'The next voice message starts by itself, and there is no switch to stop it. That keeps you listening.',
        nl: 'Het volgende spraakbericht start vanzelf en je kunt het niet uitzetten. Zo blijf je luisteren.',
        fr: 'Le message vocal suivant démarre tout seul, et aucun bouton ne permet de l’arrêter. Comme ça, tu continues d’écouter.' } },
      { elementId: 'mira-sam', hint: {
        en: 'Sam sounds like a real person with an age and a home. Only the tiny text at the bottom says coaches are AI characters.',
        nl: 'Sam klinkt als een echte persoon met een leeftijd en een woonplaats. Alleen de kleine tekst onderaan zegt dat coaches AI-personages zijn.',
        fr: 'Sam a l’air d’une vraie personne, avec un âge et un lieu de vie. Seul le petit texte en bas dit que les coachs sont des personnages IA.' } },
      { elementId: 'mira-memories-buy', hint: {
        en: 'They make your memories disappear unless you pay €7.99 a month. Ask: would I pay for this if I were not sad about losing it?',
        nl: 'Je herinneringen verdwijnen, tenzij je €7,99 per maand betaalt. Vraag jezelf: zou ik dit kopen als ik niet bang was om het kwijt te raken?',
        fr: 'Tes souvenirs disparaissent sauf si tu paies 7,99 € par mois. Demande-toi : est-ce que je paierais si je n’avais pas peur de les perdre ?' } },
      { elementId: 'mira-help-btn', hint: {
        en: 'Need a real person for help? Only if you log in first. Help should be open to everyone.',
        nl: 'Hulp van een echte persoon? Alleen als je eerst inlogt. Hulp hoort voor iedereen open te staan.',
        fr: 'Besoin d’une vraie personne ? Seulement après connexion. L’aide devrait être ouverte à tout le monde.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
