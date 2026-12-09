'use strict';
/* global S, cmd, showPanel, NAV_POP, warParts */
// The war board in Mentat (the user's requests: its own tab 2026-11-26; on the War page in place of
// the enemy table 2026-12-06, the separate tab gone): the war board plugin
// (web/pda/mentat-war.user.js, the very file Torn PDA and Tampermonkey load) running inside Mentat,
// with the hit queue, dibs, med deals, the enemy and faction lists, energy and the FFScouter search.
// The plugin gets window.__mentatWarEmbed (below) instead of a userscript manager: no button and no
// sign-in of its own; its Mentat server calls use this app's sign-in, its Torn reads go through the
// app's API queue with the saved key, FFScouter uses the key in Settings → Integrations (core.js
// 'warboard.*' commands). It keeps its own settings in this page's localStorage (mentat.war.*).
// It's loaded the first time the War page is shown, or at start in the tools window when energy
// sharing is on (sharing goes on while Mentat runs). The web app loads the copy its server hands out.

const WB_WEB = document.documentElement.classList.contains('web');
const WB_SRC = WB_WEB ? '/pda/mentat-war.user.js' : '../../web/pda/mentat-war.user.js';
let wbLoaded = false;
let wbBadge = null; // what the plugin's button would show: { text, tone, title }

const wbSection = () => document.querySelector('#panels > section[data-panel="war"]');
// On show here: the War page is the active one and the window isn't hidden. A pop-out counts while
// it's shrunk to its bubble too, so the bubble's badge stays current.
function wbVisible() {
  const s = wbSection();
  return !!(s && s.classList.contains('active')) && (!document.hidden || !!NAV_POP);
}

function wbLoad() {
  if (wbLoaded) return;
  const parts = typeof warParts === 'function' ? warParts() : null; // war.js: the board's place on the War page
  if (!parts) return;
  const s = parts.board;
  wbLoaded = true;
  s.innerHTML = '<div class="wb-mount"></div>';
  // Where the board's guide links point: this web app's own server, else the member server.
  const sy = S.features.sync || {};
  const site = WB_WEB ? location.origin : String(sy.defaultServer || sy.url || '').replace(/\/+$/, '');
  window.__mentatWarEmbed = {
    mount: s.querySelector('.wb-mount'),
    site: /^https:\/\//.test(site) ? site : '',
    visible: wbVisible,
    energyHere: () => !NAV_POP, // one window shares energy: the tools window
    me: () => {
      const m = S.features.sync && S.features.sync.me;
      return m ? { name: m.name || '', faction: m.faction || null } : null;
    },
    server: (method, path, body) => cmd('warboard.server', method, path, body),
    torn: path => cmd('warboard.torn', path),
    ffs: (path, params) => cmd('warboard.ffs', path, params),
    ffsState: () => {
      const f = S.features.ffscouter || {};
      return { on: !!f.hasKey, premium: !!(f.account && f.account.premium) };
    },
    open: url => cmd('torn.open', String(url), true),
    openSettings: () => {
      showPanel('settings');
      cmd('settings.set', 'ui.panel', 'settings');
      setTimeout(() => { const g = document.getElementById('set-integrations'); if (g) g.scrollIntoView({ block: 'start' }); }, 50);
    },
    badge: b => { wbBadge = b; },
    // Your-turn alerts: the board times them, the app's alerts tell you (Settings → Notifications →
    // War board). Only the tools window alerts, so a popped-out War page doesn't double them.
    turnOn: wbTurnOn,
    alertHere: () => !NAV_POP,
    turnSoon: () => Number(((S.settings || {}).war || {}).turnSoon) || 0,
    turnAlert: (kind, title, body, url) => cmd('warboard.turn', kind, title, body, url),
    openAlertSettings: () => {
      showPanel('settings');
      cmd('settings.set', 'ui.panel', 'settings');
      setTimeout(() => { const g = document.getElementById('set-warboard'); if (g) g.scrollIntoView({ block: 'start' }); }, 50);
    },
  };
  const el = document.createElement('script');
  el.src = WB_SRC;
  el.onerror = () => { s.innerHTML = '<div class="empty">The war board could not be loaded.</div>'; };
  document.body.appendChild(el);
}

// Called by showPanel for every tab change (and on visibility changes): tell the board.
function renderWarboard() {
  const on = wbVisible();
  if (on) wbLoad();
  const c = window.__mentatWarEmbed && window.__mentatWarEmbed.control;
  if (!c) return;
  if (on) c.show(); else c.hide();
}
document.addEventListener('visibilitychange', () => { if (wbLoaded) renderWarboard(); });

// Any your-turn alert on (synced settings).
function wbTurnOn() {
  const st = S.settings || {};
  const w = st.war || {};
  return !!(w.turnSound || w.turnDesktop || (st.ui && st.ui.urgent && st.ui.urgent.warturn));
}

// In the tools window: load it in the background when energy sharing is on, or when your-turn
// alerts are on and you're signed in to a Mentat server (checked again each half minute, so a later
// sign-in or setting counts too).
(function wbAutoStart() {
  if (NAV_POP) return;
  let cfg = null;
  try { cfg = JSON.parse(localStorage.getItem('mentat.war.cfg') || 'null'); } catch (e) { cfg = null; }
  const check = () => {
    if (wbLoaded) return;
    const signedIn = !!(S.features && S.features.sync && S.features.sync.me);
    if ((cfg && cfg.shareE) || (signedIn && wbTurnOn())) wbLoad();
    if (!wbLoaded) setTimeout(check, 30000);
  };
  setTimeout(check, 3000);
})();

// The pop-out bubble's badge (app.js popBadge).
function warboardBadge() {
  return wbBadge;
}
