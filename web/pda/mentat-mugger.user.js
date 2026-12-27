// ==UserScript==
// @name         Mentat Mugger
// @namespace    mentat.example.com
// @version      1.4.0
// @description  Mug targets where you are abroad: traders at or flying to your country, their estimated cash on hand, what a mug would take, and the fight. For members of the faction's Mentat server. Works in Torn PDA and in browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @connect      mentat.example.com
// @connect      api.torn.com
// @connect      ffscouter.com
// @connect      weav3r.dev
// @downloadURL  https://mentat.example.com/pda/mentat-mugger.user.js
// @updateURL    https://mentat.example.com/pda/mentat-mugger.meta.js
// ==/UserScript==

// What it does: a button over Torn pages opens Mugger. While you're flying out or abroad it lists the
// players in (or flying to) that country who trade costly abroad items, with their estimated cash on
// hand, what a mug would take and the fight. It only displays and links, and never clicks anything or
// sends anything to Torn for you. It reads and adds to one Torn page only (the user's decision,
// 2026-12-06): the abroad People list, where each row gets Mug and Attack buttons (and a mark if you
// mugged them); on a profile page it only reads the address.
// Data:
// - Who trades: the Mentat server's market database (bazaar listings of abroad items, 90 days).
// - Where they are, their job, travel and trading stats, your battle stats and merits: Torn's API with
//   YOUR key (Torn PDA's, or the one you sign in with in a browser, kept only on this device), and only
//   while you're flying out or abroad (the user's rules, 2026-11-24). Nothing you look up is sent to
//   the Mentat server, except your own mugs if you turn on Share my mugs (Settings; 2026-12-09).
// - Bazaar sales near you: Weav3r (weav3r.dev, no key), the items those players sell, every 5 minutes.
// - Fair fight and estimated stats: FFScouter with your own FFScouter key (optional), once per player
//   per trip.
// Mug size (Torn wiki "Mug"): 5% of cash on hand, rolled up to 10% (low values favoured), × (1 +
// Masterful Looting (5% a level) + Plunder (+20% to 49%)); a 7★ Clothing Store employee loses 75% less;
// after a mug the rest of their wallet is protected, the protection decaying over 12 hours.
// Same rules as Mentat's Mugger tab (src/main/features/mugger.js, muggerdb.js).

(async () => {
  'use strict';
  if (window.top !== window.self || window.__mentatMugger) return;
  window.__mentatMugger = true;

  const VERSION = '1.4.0';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/mugger.html`;
  // In "Mentat (all tools)" updates come with that script.
  const SCRIPT_URL = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.url : `${SERVER}/pda/mentat-mugger.user.js`;
  const SCRIPT_NAME = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.name : 'Mentat Mugger';
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const SEC = 1000, MIN = 60 * SEC;
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM, GM_info */
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;
  const handler = (typeof GM_info !== 'undefined' && GM_info && GM_info.scriptHandler) || (GM4 && GM4.info && GM4.info.scriptHandler) || '';
  const isPda = typeof PDA_httpGet === 'function';

  // ==MentatHub== (shared by every Mentat script: copied in from web/pda/hub.js by scripts/pda-build.js; edit it there)
  // The Mentat hub (the user's request, 2026-12-04): one small Mentat button (the Mentat mark) for every Mentat script on
  // the page, whichever ones you installed (one by one, or "Mentat (all tools)"), with an on/off
  // switch for each tool and a way to open it. Scripts can't see each other's variables (script
  // managers keep each in its own sandbox), so they talk through page events ('mentat-hub', JSON
  // text), and the switches live in torn.com's localStorage ('mentat.hub'), which they all share.
  // The first Mentat script to start on a page draws the button; the others only register.
  // A tool switched off doesn't start (it still shows in the list); switching one off removes it
  // from the page at once, switching one on starts it on the next page load.
  function mentatHub(tool) {
    const D = document.documentElement;
    const EV = 'mentat-hub';
    const KEY = 'mentat.hub';
    const read = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; } };
    const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage off: switches last this page */ } };
    const send = (type, data) => document.dispatchEvent(new CustomEvent(EV, { detail: JSON.stringify({ ...(data || {}), type }) }));
    const api = { on: false, dup: false, solo: !!read().solo, onOpen: null, onOff: null, onSolo: null };
    // Another copy of this tool already runs here (say the all-in-one and the single script).
    const flag = `data-mentat-${tool.id}`;
    if (D.hasAttribute(flag)) { api.dup = true; return api; }
    D.setAttribute(flag, tool.version);
    api.on = !(read().off || {})[tool.id];
    const info = () => ({ id: tool.id, name: tool.name, version: tool.version, guide: tool.guide || '', panel: !!tool.panel, on: api.on, order: tool.order || 9 });
    document.addEventListener(EV, e => {
      let m;
      try { m = JSON.parse(e.detail); } catch (x) { return; }
      if (!m) return;
      if (m.type === 'hello') send('register', info());
      else if (m.type === 'solo') { api.solo = !!m.solo; if (api.onSolo) api.onSolo(api.solo); }
      else if (m.id === tool.id && m.type === 'open' && api.onOpen) api.onOpen();
      else if (m.id === tool.id && m.type === 'off' && api.onOff) api.onOff();
    });
    if (!D.hasAttribute('data-mentat-hub')) { D.setAttribute('data-mentat-hub', tool.id); drawHub(); }
    send('register', info());
    // "Mentat (all tools)" checks for its own updates (the user's request, 2026-12-19: an update can add
    // a tool, with no change to the tools you have). Whichever script draws the button, the all-in-one
    // tells it what it found ('all' messages) and does the check when asked ('allcheck').
    if (typeof MENTAT_ALL !== 'undefined' && !MENTAT_ALL.checker) MENTAT_ALL.checker = allChecker();
    return api;

    function allChecker() {
      /* global MENTAT_ALL, PDA_httpGet, GM_xmlhttpRequest */
      const A = MENTAT_ALL;
      let busy = false;
      const state = () => { const u = read().allUpd || {}; return { name: A.name, version: A.version, url: A.url, latest: u.latest || '', at: u.at || 0, err: u.err || '', busy }; };
      const tell = () => send('all', state());
      async function get(url) {
        if (typeof PDA_httpGet === 'function') { const x = await PDA_httpGet(url, {}); return { status: Number(x.status), text: x.responseText }; }
        if (typeof GM_xmlhttpRequest === 'function') {
          return new Promise((resolve, reject) => GM_xmlhttpRequest({ method: 'GET', url, timeout: 20000, onload: r => resolve({ status: r.status, text: r.responseText }), onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')) }));
        }
        if (typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function') { const x = await GM.xmlHttpRequest({ method: 'GET', url, timeout: 20000 }); return { status: Number(x.status), text: x.responseText }; }
        const x = await fetch(url);
        return { status: x.status, text: await x.text() };
      }
      // The newest version: the @version in the all-in-one's header file on the Mentat server.
      async function check() {
        if (busy) return;
        busy = true;
        tell();
        let upd;
        try {
          const r = await get(`${A.url.replace(/\.user\.js$/, '.meta.js')}?t=${Date.now()}`);
          const m = r.status === 200 && /^\/\/ @version\s+([\d.]+)/m.exec(r.text || '');
          if (!m) throw new Error(`HTTP ${r.status}`);
          upd = { latest: m[1], at: Date.now(), err: '' };
        } catch (e) { upd = { ...(read().allUpd || {}), at: Date.now(), err: String((e && e.message) || e) }; }
        const st = read();
        st.allUpd = upd;
        write(st);
        busy = false;
        tell();
      }
      document.addEventListener(EV, e => {
        let m;
        try { m = JSON.parse(e.detail); } catch (x) { return; }
        if (m && m.type === 'hello') tell();
        else if (m && m.type === 'allcheck') check();
      });
      tell();
      if (Date.now() - (read().allUpd || {}).at > 24 * 3600e3 || !(read().allUpd || {}).at) setTimeout(check, 5000); // once a day
      return true;
    }

    function drawHub() {
      const tools = new Map();
      let reload = false;
      const box = document.createElement('div');
      box.id = 'mentat-hub';
      box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483002;';
      const root = box.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        .m { position: fixed; width: 36px; height: 36px; border-radius: 50%; background: #1a1714; border: 2px solid #b07a22; pointer-events: auto; cursor: pointer;
          display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent;
          box-shadow: 0 3px 10px rgba(0,0,0,.55); }
        .m svg { width: 11px; height: 20px; pointer-events: none; }
        .m .dot { position: absolute; top: -2px; right: -2px; width: 11px; height: 11px; border-radius: 50%; background: #4ea1e8; border: 2px solid #1a1714; }
        .m .dot[hidden] { display: none; }
        .up { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid #2f2c27; flex-wrap: wrap; }
        .new { color: #9ccdf5; }
        .up .nm { flex: 1 1 100%; }
        .menu { position: fixed; width: 300px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow-y: auto; pointer-events: auto;
          background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.6);
          font: 14px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; padding: 10px 12px 12px; }
        .menu[hidden] { display: none; }
        .hd { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
        .hd b { color: #e9cf9f; font-size: 15px; flex: 1; }
        .x { width: 30px; height: 30px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 16px/1 inherit; cursor: pointer; }
        .row { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
        .nm { flex: 1; min-width: 0; }
        .nm a { color: #f6f1e9; text-decoration: none; font-weight: 600; }
        .v { color: #a99d8c; font-size: 12px; }
        .btn { padding: 5px 9px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 12.5px inherit; font-family: inherit; cursor: pointer; }
        .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
        .btn[disabled] { opacity: .45; cursor: default; }
        .sw { position: relative; width: 42px; height: 24px; flex: none; }
        .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
        .sw span { position: absolute; inset: 0; border-radius: 12px; background: #4a4339; transition: background .15s; cursor: pointer; }
        .sw span::after { content: ''; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%; background: #f6f1e9; transition: transform .15s; }
        .sw input:checked + span { background: #57a64a; }
        .sw input:checked + span::after { transform: translateX(18px); }
        .opt { display: flex; gap: 8px; align-items: flex-start; margin-top: 10px; font-size: 13px; color: #ded4c6; }
        .opt input { width: 18px; height: 18px; accent-color: #b07a22; flex: none; margin: 1px 0 0; }
        .note { margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: #16263a; border: 1px solid #4ea1e8; font-size: 13px; display: flex; gap: 8px; align-items: center; }
        .muted { color: #a99d8c; font-size: 12.5px; margin-top: 8px; }
      </style><div class="m" role="button" aria-label="Mentat tools" title="Mentat tools"><svg viewBox="0 0 15 27" aria-hidden="true" fill="none" stroke="#e9cf9f" stroke-width="2.6" stroke-linejoin="round"><path d="M7.5 9.2 12.6 14.3 7.5 19.4 2.4 14.3Z"/><path d="M7.5 9.2 12.9 3.8M7.5 19.4 2.1 24.8"/></svg><span class="dot" hidden></span></div><div class="menu" hidden></div>`;
      const btn = root.querySelector('.m');
      const menu = root.querySelector('.menu');
      const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const place = () => {
        const p = read().pos;
        btn.style.left = `${Math.max(4, Math.min(window.innerWidth - 40, p ? p.x * window.innerWidth : 6))}px`;
        btn.style.top = `${Math.max(4, Math.min(window.innerHeight - 40, p ? p.y * window.innerHeight : window.innerHeight * 0.42))}px`;
      };
      const placeMenu = () => {
        const r = btn.getBoundingClientRect();
        const w = Math.min(300, window.innerWidth - 16);
        menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left < window.innerWidth / 2 ? r.right + 8 : r.left - w - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(window.innerHeight - menu.offsetHeight - 8, r.top - 20))}px`;
      };
      // The all-in-one's version and update check (allChecker above), when it's installed.
      let all = null;
      const newer = (a, b) => {
        const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
        for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
        return false;
      };
      const allNew = () => !!(all && newer(all.latest, all.version));
      function allHtml() {
        if (!all) return '';
        const pda = typeof PDA_httpGet === 'function';
        const line = all.busy ? 'checking…' : allNew() ? `<b class="new">${esc(all.latest)} available</b>` : all.err ? "couldn't check" : all.at ? 'up to date' : '';
        return `<div class="up"><div class="nm">${esc(all.name)} <span class="v">${esc(all.version)}${line ? ` · ${line}` : ''}</span></div>
          ${allNew() && !pda ? '<button class="btn primary" data-allupdate>Update</button>' : ''}<button class="btn" data-allcheck ${all.busy ? 'disabled' : ''}>Check for updates</button></div>
          ${allNew() ? `<div class="muted">${pda ? `Torn PDA: Settings → Advanced browser settings → Manage scripts, open <b>${esc(all.name)}</b> and load it again from its address, then reload this page.` : 'Your script manager opens its update screen: click Update, then reload this page.'}</div>` : ''}`;
      }
      function render() {
        const st = read();
        const list = [...tools.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
        menu.innerHTML = `<div class="hd"><b>Mentat tools</b><button class="x" data-close aria-label="Close">&times;</button></div>
          ${list.map(t => {
            const on = !(st.off || {})[t.id];
            return `<div class="row"><div class="nm">${t.guide ? `<a href="${esc(t.guide)}" target="_blank" rel="noopener">${esc(t.name)}</a>` : esc(t.name)} <span class="v">${esc(t.version)}</span></div>
              ${t.panel ? `<button class="btn" data-open="${esc(t.id)}" ${on && t.on ? '' : 'disabled'}>Open</button>` : ''}
              <label class="sw" title="${on ? 'On: tap to turn it off' : 'Off: tap to turn it on'}"><input type="checkbox" data-tool="${esc(t.id)}" ${on ? 'checked' : ''}><span></span></label></div>`;
          }).join('')}
          <label class="opt"><input type="checkbox" data-solo ${st.solo ? 'checked' : ''}><span>One button: hide each tool's own button and open them from here</span></label>
          ${reload ? '<div class="note"><span style="flex:1">Reload the page to start what you turned on.</span><button class="btn primary" data-reload>Reload</button></div>' : ''}
          ${allHtml()}
          <div class="muted">Install the tools one by one or all in one script; they share this button. Drag it anywhere.</div>`;
      }
      menu.addEventListener('click', e => {
        const t = e.target.closest('[data-close],[data-open],[data-reload],[data-allcheck],[data-allupdate]');
        if (!t) return;
        if (t.dataset.allcheck !== undefined) { send('allcheck'); return; }
        if (t.dataset.allupdate !== undefined) { window.open(`${all.url}?v=${encodeURIComponent(all.latest)}`, '_blank'); return; }
        if (t.dataset.close !== undefined) menu.hidden = true;
        else if (t.dataset.reload !== undefined) location.reload();
        else { menu.hidden = true; send('open', { id: t.dataset.open }); }
      });
      menu.addEventListener('change', e => {
        const t = e.target;
        const st = read();
        if (t.dataset.solo !== undefined) { st.solo = t.checked; write(st); send('solo', { solo: t.checked }); return; }
        const id = t.dataset.tool;
        if (!id) return;
        st.off = st.off || {};
        if (t.checked) { delete st.off[id]; const x = tools.get(id); if (x && x.live) { x.on = true; send('on', { id }); } else if (x && !x.on) reload = true; }
        else { st.off[id] = true; send('off', { id }); const x = tools.get(id); if (x) x.on = false; }
        write(st);
        render();
        placeMenu();
      });
      document.addEventListener(EV, e => {
        let m;
        try { m = JSON.parse(e.detail); } catch (x) { return; }
        if (m && m.type === 'all') { // from the all-in-one
          all = { name: String(m.name || 'Mentat (all tools)'), version: String(m.version || ''), url: String(m.url || ''), latest: String(m.latest || ''), at: Number(m.at) || 0, err: String(m.err || ''), busy: !!m.busy };
          root.querySelector('.dot').hidden = !allNew();
          if (!menu.hidden) render();
          return;
        }
        if (!m || m.type !== 'register' || !m.id) return;
        // live: the tool switches on and off without a reload ('on'/'off' messages; Bounty Hunter, which
        // registers here when this button is on the page but never draws it, 2026-12-19).
        tools.set(m.id, { id: m.id, name: String(m.name || m.id), version: String(m.version || ''), guide: String(m.guide || ''), panel: !!m.panel, on: !!m.on, order: Number(m.order) || 9, live: !!m.live });
        if (!menu.hidden) render();
      });
      // Drag to move; a tap opens the list.
      let start = null;
      btn.addEventListener('pointerdown', e => {
        start = { x: e.clientX, y: e.clientY, left: parseFloat(btn.style.left), top: parseFloat(btn.style.top), moved: false };
        try { btn.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
      });
      btn.addEventListener('pointermove', e => {
        if (!start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 6) return;
        start.moved = true;
        btn.style.left = `${Math.max(4, Math.min(window.innerWidth - 40, start.left + dx))}px`;
        btn.style.top = `${Math.max(4, Math.min(window.innerHeight - 40, start.top + dy))}px`;
        if (!menu.hidden) placeMenu();
      });
      const end = () => {
        if (!start) return;
        const s = start;
        start = null;
        if (s.moved) { const st = read(); st.pos = { x: parseFloat(btn.style.left) / window.innerWidth, y: parseFloat(btn.style.top) / window.innerHeight }; write(st); return; }
        menu.hidden = !menu.hidden;
        if (!menu.hidden) { render(); placeMenu(); }
      };
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', () => { start = null; });
      window.addEventListener('resize', () => { place(); if (!menu.hidden) placeMenu(); });
      place();
      D.appendChild(box);
      send('hello');
    }
  }
  // One API key for every tool in "Mentat (all tools)" (the user's request, 2026-12-15): in a browser,
  // the key you sign in with in any tool is kept in the script manager's storage (shared by the parts
  // of one script, never torn.com's localStorage, which Torn's own scripts can read), and every other
  // tool signs in with it. Signing out (or Torn rejecting the key) clears it. Torn PDA gives every
  // script its key anyway. In a single script it just remembers that script's key.
  const mentatKey = {
    async get() {
      try {
        if (typeof GM_getValue === 'function') return GM_getValue('mentat.key', '') || '';
        if (typeof GM !== 'undefined' && GM && typeof GM.getValue === 'function') return (await GM.getValue('mentat.key', '')) || '';
      } catch (e) { /* no script storage: not shared */ }
      return '';
    },
    async set(k) {
      try {
        if (typeof GM_setValue === 'function') GM_setValue('mentat.key', k || '');
        else if (typeof GM !== 'undefined' && GM && typeof GM.setValue === 'function') await GM.setValue('mentat.key', k || '');
      } catch (e) { /* no script storage: not shared */ }
    },
    clear() { return this.set(''); },
  };
  // ==/MentatHub==
  // The Mentat hub (the shared Mentat button): this tool's on/off switch, shared with the other Mentat scripts.
  const HUB = mentatHub({ id: 'mugger', name: 'Mugger', version: VERSION, guide: GUIDE, panel: true, order: 3 });
  if (HUB.dup || !HUB.on) return;

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`mug.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`mug.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`mug.${k}`, d)) ?? d;
        const v = localStorage.getItem(`mentat.mug.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`mug.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`mug.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`mug.${k}`, v);
        else localStorage.setItem(`mentat.mug.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  const COUNTRIES = ['Mexico', 'Cayman Islands', 'Canada', 'Hawaii', 'United Kingdom', 'Argentina', 'Switzerland', 'Japan', 'China', 'UAE', 'South Africa'];
  const cfg = Object.assign({ pos: null, panelPos: null, open: false, preview: 'Japan', flying: true, hosp: false, sort: 'score', looting: 'auto', plunder: 0, pool: 60, rate: 40, here: 1, market: 5, min: 100000, scan: true, sweep: false, pSort: 'torn', pShow: 'all', pHideMugged: false, pMaxBs: 0 }, await store.get('cfg', {}));
  if (!COUNTRIES.includes(cfg.preview)) cfg.preview = 'Japan';
  const saveCfg = () => store.set('cfg', cfg);
  // 40 calls a minute by default (the user, 2026-12-06: while mugging you're unlikely to use much else);
  // anyone still on the old default of 20 moves up once.
  if (!cfg.rate40) { if (cfg.rate === 20) cfg.rate = 40; cfg.rate40 = true; saveCfg(); }

  // ---- HTTP: Torn PDA's handler, the script manager's, or fetch ----
  function gmRequest(method, url, headers, data) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method, url, headers, data, timeout: 20000,
      onload: r => resolve({ status: r.status, text: r.responseText }),
      onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')),
    }));
  }
  async function xhr(method, url, headers = {}, data) {
    if (isPda) {
      const x = method === 'POST' ? await PDA_httpPost(url, headers, data) : await PDA_httpGet(url, headers);
      return { status: Number(x.status), text: x.responseText };
    }
    if (typeof GM_xmlhttpRequest === 'function') return gmRequest(method, url, headers, data);
    if (GM4 && typeof GM4.xmlHttpRequest === 'function') {
      const x = await GM4.xmlHttpRequest({ method, url, headers, data, timeout: 20000 });
      return { status: Number(x.status), text: x.responseText };
    }
    const x = await fetch(url, { method, headers, body: data });
    return { status: x.status, text: await x.text() };
  }
  const parse = t => { try { return JSON.parse(t); } catch (e) { return null; } };
  async function server(method, path, body, token) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await xhr(method, `${SERVER}/api/v1/${path}`, headers, method === 'POST' ? JSON.stringify(body || {}) : undefined);
    return { status: r.status, json: parse(r.text) };
  }

  // ---- Sign-in: the Mentat server checks you're in the faction, then forgets the key ----
  let session = await store.get('session', '');
  let me = await store.get('me', null);
  let liveKey = pdaKey ? '' : await store.get('liveKey', '');
  const myKey = () => pdaKey || liveKey;
  let signError = '';
  async function signIn(key) {
    signError = '';
    let r;
    try { r = await server('POST', 'login', { key, device: isPda ? 'Torn PDA Mugger' : 'Mugger (browser)' }); } catch (e) { signError = "Couldn't reach the Mentat server."; return false; }
    if (r.status === 200 && r.json && r.json.session) {
      session = r.json.session;
      me = { ...r.json.me, checkedAt: Date.now() };
      await store.set('session', session);
      await store.set('me', me);
      await store.set('refusedAt', 0);
      // Browsers keep the key on this device: Mugger looks players up with it (only ever sent to api.torn.com).
      if (!pdaKey) { liveKey = key; await store.set('liveKey', key); await mentatKey.set(key); }
      return true;
    }
    if (r.status === 403) await store.set('refusedAt', Date.now());
    signError = (r.json && r.json.error) || "Couldn't sign in. Try again.";
    return false;
  }
  async function signOut() {
    if (session) server('POST', 'logout', {}, session).catch(() => {});
    session = ''; me = null; traders = null;
    await store.set('session', '');
    await store.set('me', null);
    if (!pdaKey) { liveKey = ''; await store.set('liveKey', ''); await mentatKey.clear(); }
    render(true);
  }

  // ---- Torn API with your key: one call at a time, at most cfg.rate a minute (kept across page loads) ----
  let calls = (await store.get('calls', [])).filter(t => Date.now() - t < MIN);
  let tornPausedUntil = 0;
  let tornError = '';
  async function torn(path) {
    const key = myKey();
    if (!key) throw Object.assign(new Error('No API key'), { kind: 'nokey' });
    calls = calls.filter(t => Date.now() - t < MIN);
    calls.push(Date.now());
    store.set('calls', calls);
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(`https://api.torn.com${path}${sep}key=${key}&comment=Mentat`);
    const d = await r.json();
    if (d && d.error) {
      const code = d.error.code;
      if (code === 2 && !pdaKey) { liveKey = ''; await store.set('liveKey', ''); mentatKey.clear(); tornError = 'Torn rejected your API key: sign out and in again.'; }
      if (code === 5) { tornPausedUntil = Date.now() + MIN; tornError = 'Torn says too many requests: pausing a minute.'; }
      if ([8, 9, 14].includes(code)) { tornPausedUntil = Date.now() + 5 * MIN; tornError = `Torn says: ${d.error.error}. Pausing 5 minutes.`; }
      throw Object.assign(new Error(d.error.error || 'Torn error'), { kind: [6, 7, 16].includes(code) ? 'soft' : 'torn', code });
    }
    tornError = '';
    return d;
  }
  const canCall = () => myKey() && Date.now() >= tornPausedUntil && calls.filter(t => Date.now() - t < MIN).length < cfg.rate;

  // Only one open Torn tab does the looking up (so two tabs don't use your API calls twice).
  const TAB = Math.random().toString(36).slice(2);
  async function leader() {
    const l = await store.get('lock', null);
    if (!l || l.tab === TAB || Date.now() - l.at > 15 * SEC) { await store.set('lock', { tab: TAB, at: Date.now() }); return true; }
    return false;
  }

  // ---- Your trip, from your own status (every minute) ----
  const COUNTRY_ALIAS = { 'united arab emirates': 'UAE', cayman: 'Cayman Islands' };
  const countryOf = name => {
    const n = String(name || '').trim().replace(/\.$/, '').toLowerCase();
    return COUNTRIES.find(c => c.toLowerCase() === n) || COUNTRY_ALIAS[n] || '';
  };
  // A hospital stay abroad reads like "In a Swiss hospital for 23 mins" (not yet confirmed live).
  const HOSPITAL_ADJ = { mexican: 'Mexico', caymanian: 'Cayman Islands', canadian: 'Canada', hawaiian: 'Hawaii', british: 'United Kingdom', english: 'United Kingdom', argentinian: 'Argentina', argentine: 'Argentina', swiss: 'Switzerland', japanese: 'Japan', chinese: 'China', emirati: 'UAE', 'south african': 'South Africa' };
  const hospitalCountry = desc => { const m = /^In an? (.+?) hospital\b/i.exec(String(desc || '').trim()); return m ? countryOf(HOSPITAL_ADJ[m[1].toLowerCase()] || m[1]) : ''; };
  const PROTECT = 12 * 60 * MIN, SAME_STAY = 25 * MIN, DAY = 24 * 60 * MIN;
  // Only a stay another player caused can be a mug ("Mugged by", "Hospitalized by"); not transfusions, Ipecac and the like.
  const BY_PLAYER = /^(Mugged|Hospitali[sz]ed|Attacked) by /i;
  // A pasted People list (the user's request 2026-11-25): you copy Torn's People list yourself (this
  // script never reads Torn's pages for it) and paste it in the panel. With links: "Name [id]" lines;
  // as plain text, names are matched against the market database, then Torn's player search.
  const PASTE_MAX = 300, LOOKUP_MAX = 100;
  const NOT_NAMES = new Set(('level lvl status okay hospital hospitalized traveling travelling abroad jail jailed attack attacks mug ' +
    'name names faction factions icons icon life online offline idle people page pages next prev previous last first show all sort ' +
    'by rank age days day hours hrs hour mins min minutes seconds secs ago user users profile list the and for from with you your ' +
    'mexico cayman islands canada hawaii united kingdom argentina switzerland japan china uae arab emirates south africa torn city ' +
    'returning flying landing landed bazaar shop market donator member members company none').split(' '));
  function parsePeople(text) {
    const s = String(text || '');
    const ids = new Map();
    for (const m of s.matchAll(/([A-Za-z0-9_-]{1,20})\s*\[(\d{1,8})\]/g)) ids.set(Number(m[2]), m[1]);
    for (const m of s.matchAll(/(?:XID|user2ID)=(\d{1,8})/gi)) if (!ids.has(Number(m[1]))) ids.set(Number(m[1]), '');
    const rest = s.replace(/https?:\/\/\S+/gi, ' ').replace(/(?:XID|user2ID)=\d{1,8}/gi, ' ').replace(/[A-Za-z0-9_-]{1,20}\s*\[\d{1,8}\]/g, ' ');
    const nameLike = [...new Set((rest.match(/[A-Za-z0-9_-]+/g) || []).filter(w => /[A-Za-z]/.test(w) && w.length >= 3 && w.length <= 20 && !NOT_NAMES.has(w.toLowerCase())))];
    if (!/[A-Za-z]/.test(rest)) for (const m of rest.matchAll(/\b\d{1,8}\b/g)) ids.set(Number(m[0]), '');
    const named = new Set([...ids.values()].filter(Boolean).map(n => n.toLowerCase()));
    return { ids: [...ids].filter(([id]) => id > 0).map(([id, name]) => ({ id, name })), names: nameLike.filter(n => !named.has(n.toLowerCase())) };
  }
  function peopleFromHtml(html) {
    try {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      const out = new Map();
      for (const a of doc.querySelectorAll('a[href]')) {
        const m = /[?&](?:XID|user2ID)=(\d+)/i.exec(a.getAttribute('href') || '');
        if (!m) continue;
        const name = (a.textContent || '').trim().replace(/\s+/g, '');
        if (!out.has(m[1]) || (!out.get(m[1]) && name)) out.set(m[1], /^[A-Za-z0-9_-]{1,20}$/.test(name) ? name : '');
      }
      return [...out].map(([id, name]) => (name ? name + ' [' + id + ']' : 'XID=' + id)).join('\n');
    } catch (e) { return ''; }
  }
  function parseTrip(desc) {
    const s = String(desc || '').trim();
    let m = /^Traveling from (.+?) to (.+?)\.?$/i.exec(s);
    if (m) { const back = m[2].toLowerCase() === 'torn'; return { country: countryOf(back ? m[1] : m[2]), back }; }
    m = /^Traveling to (.+?)\.?$/i.exec(s);
    if (m) return { country: countryOf(m[1]), back: false };
    m = /^Returning to Torn from (.+?)\.?$/i.exec(s);
    if (m) return { country: countryOf(m[1]), back: true };
    return null;
  }
  function placeOf(st, lastIn) {
    st = st || {};
    if (st.state === 'Okay') return { place: 'Torn', kind: 'here' };
    if (st.state === 'Abroad') { const m = /^In (.+?)\.?$/i.exec(String(st.description || '').trim()); return { place: m ? countryOf(m[1]) || m[1] : '', kind: 'here' }; }
    if (st.state === 'Traveling') { const t = parseTrip(st.description); return !t || !t.country ? { place: '', kind: 'flying' } : t.back ? { place: 'Torn', kind: 'flying' } : { place: t.country, kind: 'flying' }; }
    if (st.state === 'Hospital') return { place: hospitalCountry(st.description) || lastIn || 'Torn', kind: 'hospital' };
    if (st.state === 'Jail') return { place: 'Torn', kind: 'jail' };
    return { place: '', kind: 'away' };
  }
  let mine = await store.get('mine', null); // { status, travel, at }
  let mineBusy = false;
  async function mineTick() {
    if (mineBusy || !myKey() || Date.now() < tornPausedUntil || (mine && Date.now() - mine.at < MIN)) return;
    if (!(await leader())) {
      // Another tab reads it: take theirs, so this tab's idea of your trip isn't the one it loaded with.
      const m = await store.get('mine', null);
      if (m && m.at && (!mine || m.at > mine.at)) { mine = m; render(); }
      return;
    }
    mineBusy = true;
    try {
      let d;
      try { d = await torn('/user/?selections=basic,travel'); } catch (e) { if (e.code === 16) d = await torn('/user/?selections=basic'); else throw e; }
      const tr = d.travel && d.travel.destination ? { destination: d.travel.destination, departed: (d.travel.departed || 0) * 1000 } : null;
      mine = { status: { state: (d.status || {}).state || '', description: (d.status || {}).description || '' }, travel: tr, at: Date.now() };
      await store.set('mine', mine);
      // Where you are, kept as a short log for mug sharing (which country a mug was in).
      const t = myTrip();
      meta.tripLog = notePlace(meta.tripLog, t ? (t.flying ? '' : t.country) : ['Okay', 'Hospital', 'Jail'].includes(mine.status.state) ? 'Torn' : '', Date.now());
      await saveMeta();
    } catch (e) { /* next minute */ } finally { mineBusy = false; render(); }
  }
  function myTrip() {
    if (!mine) return null;
    const st = mine.status, tr = mine.travel;
    const dest = tr && tr.destination && tr.destination !== 'Torn' ? tr.destination : '';
    let country = '';
    if (st.state === 'Traveling') { const t = parseTrip(st.description); country = dest || (t && !t.back ? t.country : ''); } else if (st.state === 'Abroad') country = dest || placeOf(st).place;
    country = countryOf(country);
    if (!country) return null;
    const departed = tr && tr.departed ? tr.departed : 0;
    return { country, flying: st.state === 'Traveling', departed, key: `${country}|${departed || 'x'}` };
  }

  // ---- The traders for a country (Mentat server's market database) ----
  let traders = await store.get('traders', null); // { country, min, at, items, list, db, script }
  let tradersBusy = false;
  let netError = '';
  async function loadTraders(country, force = false, names = []) {
    if (!session || tradersBusy) return null;
    const t0 = myTrip();
    const ps = t0 && t0.country === country ? pasteFor(t0) : null;
    const ids = ps ? ps.ids.slice(0, PASTE_MAX) : [];
    const asked = new Set((traders && traders.asked) || []);
    if (!force && !names.length && traders && traders.country === country && traders.min === cfg.min && traders.n === cfg.pool && Date.now() - traders.at < 30 * MIN && ids.every(id => asked.has(id))) return null;
    tradersBusy = true;
    try {
      const r = await server('GET', `mugger/traders?country=${encodeURIComponent(country)}&min=${cfg.min}&n=${cfg.pool}${ids.length ? `&ids=${ids.join(',')}` : ''}${names.length ? `&names=${names.map(encodeURIComponent).join(',')}` : ''}`, null, session);
      if (r.status === 401) { await signOut(); return; }
      if (r.status !== 200 || !r.json) { netError = (r.json && r.json.error) || (r.status === 404 ? 'Your Mentat server needs an update for Mugger.' : `The Mentat server said ${r.status}.`); return; }
      traders = { country, min: cfg.min, n: cfg.pool, at: Date.now(), items: r.json.items || {}, list: r.json.traders || [], extra: r.json.extra || [], asked: ids, db: r.json.db || {}, script: r.json.script || {} };
      netError = '';
      await store.set('traders', traders);
      return r.json.named || {};
    } catch (e) { netError = "Couldn't reach the Mentat server."; return null; } finally { tradersBusy = false; render(); }
  }
  const traderById = id => (traders && traders.list.find(t => t.id === id)) || null;

  // ---- Players (kept per trip) ----
  // Players in your country: every cfg.here minutes (1 by default); flying in: 3; the rest of the pool: 20.
  const hereEvery = () => Math.min(3, Math.max(1, Number(cfg.here) || 1)) * MIN;
  // Item market sales of players in your country: every cfg.market minutes (5 by default).
  const marketEvery = () => Math.min(10, Math.max(2, Number(cfg.market) || 5)) * MIN;
  const FLYING_EVERY = 3 * MIN, FAR_EVERY = 20 * MIN, RECORD_EVERY = 12 * 60 * MIN, RETRY = 2 * MIN;
  let players = await store.get('players', {});
  let meta = Object.assign({ me: null, merits: null, types: null, trip: null }, await store.get('meta', {}));
  const savePlayers = () => store.set('players', players);
  const saveMeta = () => store.set('meta', meta);
  const near = (p, country) => !!(p && p.place && p.place.place === country && ['here', 'flying', 'hospital'].includes(p.place.kind));
  // Mugged in this country within 12 hours (the hospital reason said so): protected, so off the list and not checked again until it ends.
  const muggedHere = (p, country) => { const h = p && p.hosp; return !!(h && h.mugged && h.place === country && Date.now() - h.at < PROTECT); };
  // The pasted People list: its own storage key (any tab may paste; the tab doing the checks reads it
  // back before each check). Kept for this trip; once you've landed, only those people are checked.
  let pasteState = await store.get('paste', null);
  const savePaste = () => store.set('paste', pasteState);
  function pasteFor(trip, create = false) {
    if (pasteState && trip && pasteState.trip === trip.key) return pasteState;
    if (!create || !trip) return null;
    return (pasteState = { trip: trip.key, country: trip.country, at: Date.now(), ids: [], names: {}, left: [], lookups: [], notFound: [], lookupRetryAt: 0 });
  }
  const pasteActive = trip => { const p = trip ? pasteFor(trip) : null; return !!(p && !trip.flying && (p.ids.length || p.lookups.length)); };
  function pasteAdd(ps, id, name) {
    id = Number(id);
    if (!Number.isInteger(id) || id <= 0 || ps.ids.includes(id) || ps.ids.length >= PASTE_MAX) return false;
    ps.ids.push(id);
    if (name) ps.names[id] = String(name).slice(0, 30);
    ps.left = ps.left.filter(x => x.id !== id);
    return true;
  }
  const stubTrader = id => ({ id, name: (pasteState && pasteState.names[id]) || '', first: 0, items: [], r30: 0, rc30: 0, small30: 0, dir: { bazaar: '', spec: [], busiest: 0, income: 0, bulk: 0 }, s30: 0, sv30: 0, active: 0, rc30Here: 0, linked: false, ev: [], partsHere: {}, partsAll: {}, none: true });
  const traderAny = id => traderById(id) || (traders && (traders.extra || []).find(t => t.id === id)) || stubTrader(id);
  // Who is checked and listed: the best traders, or once you've landed, the pasted list.
  function source() {
    const trip = myTrip();
    if (!traders) return [];
    if (!trip || traders.country !== trip.country || !pasteActive(trip)) return traders.list;
    return pasteFor(trip).ids.map(traderAny);
  }
  const pool = () => (traders && myTrip() && traders.country === myTrip().country ? source().map(t => t.id) : []);

  function nextJob(now, trip) {
    if (!meta.me || meta.me.trip !== trip.key) return { kind: 'mystats' };
    if (cfg.looting === 'auto' && (!meta.merits || now - meta.merits.at >= 24 * 60 * MIN) && !(meta.merits && meta.merits.retryAt > now)) return { kind: 'merits' };
    if ((!meta.types || !meta.types.cruise || now - meta.types.at >= 7 * 24 * 60 * MIN) && !(meta.types && meta.types.retryAt > now)) return { kind: 'types' };
    // Background checks (the sweep) are off unless turned on (the user, 2026-12-06): the People page's
    // Scan buttons do the looking, so only your stats and merits are read on a trip.
    if (!cfg.sweep) return null;
    const ps = pasteFor(trip);
    if (ps && ps.lookups.length && !(ps.lookupRetryAt > now)) return { kind: 'lookup', name: ps.lookups[0] };
    let best = null;
    const consider = (pri, job) => { if (!best || pri < best.pri) best = { ...job, pri }; };
    for (const id of pool()) {
      const p = players[id];
      if (p && p.retryAt > now) continue;
      if (muggedHere(p, trip.country)) continue; // mug protected: not checked again for now
      if (p && p.invalid && now - p.at < 24 * 60 * MIN) continue;
      const checked = p && p.tripKey === trip.key ? p.at : 0;
      if (!checked) { consider(-3e12, { kind: 'profile', id }); continue; }
      const isNear = near(p, trip.country);
      if (isNear) {
        if (!p.job || p.job.trip !== trip.key) { consider(-2e12, { kind: 'job', id }); continue; }
        if (!p.rec || now - p.rec.at >= RECORD_EVERY) { consider(-2e12 + 1, { kind: 'record', id }); continue; }
        if (p.place.kind === 'here' && (!p.trade || now - p.trade.at >= marketEvery())) consider(p.trade ? -(now - p.trade.at - marketEvery()) : -1e12, { kind: 'trading', id }); // as overdue as a location check
      }
      const every = !isNear ? FAR_EVERY : p.place.kind === 'flying' ? FLYING_EVERY : hereEvery();
      const due = every - (now - checked);
      if (due <= 0) consider(due, { kind: 'profile', id });
    }
    return best;
  }
  const player = id => players[id] || (players[id] = { id });
  const soft = (p, e) => { if (e.kind === 'soft') { p.invalid = true; p.at = Date.now(); } else p.retryAt = Date.now() + RETRY; };

  async function runJob(job, trip) {
    const now = Date.now();
    try {
      if (job.kind === 'mystats') {
        try {
          const d = await torn('/v2/user/battlestats');
          const b = d.battlestats || {};
          const v = k => (b[k] && b[k].value) || 0;
          meta.me = { trip: trip.key, total: Number(b.total) || v('strength') + v('defense') + v('speed') + v('dexterity'), at: now };
        } catch (e) { meta.me = { trip: trip.key, denied: e.code === 16, at: now }; }
      } else if (job.kind === 'merits') {
        try {
          const mineM = await torn('/v2/user/merits');
          const all = await torn('/v2/torn/merits');
          const def = ((all && all.merits) || []).find(m => /masterful looting/i.test(m.name || ''));
          const up = def && ((mineM.merits && mineM.merits.upgrades) || []).find(u => u.id === def.id);
          meta.merits = { looting: def ? (up ? up.level : 0) : null, at: now };
        } catch (e) { meta.merits = { ...(meta.merits || { looting: null, at: 0 }), retryAt: now + (e.kind === 'soft' ? 24 * 60 * MIN : RETRY) }; }
      } else if (job.kind === 'types') {
        try {
          const d = await torn('/v2/torn/companies');
          const ids = [], cruise = [];
          const walk = (o, key) => {
            if (!o || typeof o !== 'object') return;
            if (Array.isArray(o)) { o.forEach(x => walk(x)); return; }
            if (typeof o.name === 'string' && /clothing/i.test(o.name)) { const id = Number(o.id ?? key); if (Number.isFinite(id)) ids.push(id); }
            if (typeof o.name === 'string' && /cruise/i.test(o.name)) { const id = Number(o.id ?? key); if (Number.isFinite(id)) cruise.push(id); }
            for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walk(v, k);
          };
          walk(d);
          meta.types = { clothing: [...new Set(ids)], cruise: [...new Set(cruise)], at: now };
        } catch (e) { meta.types = { ...(meta.types || { clothing: [], at: 0 }), retryAt: now + RETRY }; }
      } else if (job.kind === 'lookup') {
        const ps = pasteFor(trip);
        if (ps) {
          const drop = () => { ps.lookups = ps.lookups.filter(n => n !== job.name); };
          try {
            const d = await torn('/v2/user/search?name=' + encodeURIComponent(job.name));
            const hit = (d.search || []).find(u => u && String(u.name || '').toLowerCase() === job.name.toLowerCase());
            drop();
            if (hit) pasteAdd(ps, hit.id, hit.name); else ps.notFound = [...ps.notFound, job.name].slice(-60);
          } catch (e) { if (e.kind === 'soft') { drop(); ps.notFound = [...ps.notFound, job.name].slice(-60); } else ps.lookupRetryAt = now + RETRY; }
          await savePaste();
          if (ps.ids.length) loadTraders(trip.country);
        }
      } else if (job.kind === 'profile') {
        const p = player(job.id);
        try {
          const d = await torn(`/user/${job.id}?selections=profile`);
          const st = d.status || {};
          const same = p.tripKey === trip.key;
          const prev = same ? p.place : null, prevAt = same ? p.at : 0;
          const wasHosp = !!(p.place && p.place.kind === 'hospital');
          if (!same) Object.assign(p, { tripKey: trip.key, awaySince: 0, trade0: null, trade: null, flight: null });
          Object.assign(p, {
            name: d.name || p.name || '', level: d.level || 0, age: d.age || 0, invalid: false, retryAt: 0,
            faction: d.faction && d.faction.faction_name ? d.faction.faction_name : '',
            status: { state: st.state || '', description: st.description || '', details: String(st.details || '').replace(/<[^>]*>/g, ''), until: (st.until || 0) * 1000 },
            life: d.life ? [d.life.current, d.life.maximum] : null,
            last: d.last_action ? { status: d.last_action.status || '', at: (d.last_action.timestamp || 0) * 1000 } : null,
          });
          const inCountry = st.state === 'Abroad' ? placeOf(st).place : '';
          if (inCountry) p.lastIn = inCountry; else if (st.state !== 'Hospital') p.lastIn = '';
          p.place = placeOf(st, p.lastIn);
          // Flying: the departure is caught when they switch to Traveling between two checks.
          if (st.state === 'Traveling') {
            if (!p.flight || p.flight.desc !== st.description) {
              const seen = prev && prev.kind !== 'flying' && prevAt && now - prevAt < 25 * MIN;
              p.flight = { desc: st.description, departLo: seen ? prevAt : 0, departHi: now };
            }
          } else p.flight = null;
          const away = p.place.place && p.place.place !== 'Torn';
          if (away && !p.awaySince) p.awaySince = p.flight && p.flight.departLo ? Math.round((p.flight.departLo + p.flight.departHi) / 2) : now;
          if (!away) p.awaySince = 0;
          // In hospital abroad: maybe mugged, so flagged for 12 hours from the first sighting (kept across trips).
          if (p.place.kind === 'hospital' && p.place.place && p.place.place !== 'Torn' && BY_PLAYER.test(p.status.details)) {
            const h = p.hosp, cont = wasHosp && h && h.place === p.place.place && now - h.seen < SAME_STAY;
            p.hosp = { at: cont ? h.at : mugTime(p.status, now) ?? now, est: cont ? !!h.est : mugTime(p.status, now) !== null, seen: now, place: p.place.place, text: p.status.details, mugged: /mugg/i.test(p.status.details) || !!(cont && h.mugged) };
          }
          delete p.mugged;
          p.at = now;
          // On the pasted list but no longer in (or flying to) this country: off the list.
          const ps = pasteFor(trip);
          if (ps && ps.ids.includes(Number(job.id)) && !near(p, trip.country)) {
            ps.ids = ps.ids.filter(x => x !== Number(job.id));
            ps.left = [{ id: Number(job.id), name: p.name, at: now, to: p.place.place || '' }, ...ps.left].slice(0, 30);
            await savePaste();
          }
        } catch (e) {
          soft(p, e);
          const ps = pasteFor(trip);
          if (e.kind === 'soft' && ps && ps.ids.includes(Number(job.id))) { ps.ids = ps.ids.filter(x => x !== Number(job.id)); ps.notFound = [...ps.notFound, '#' + job.id].slice(-60); await savePaste(); }
        }
      } else if (job.kind === 'job') {
        const p = player(job.id);
        try {
          const d = await torn(`/v2/user/${job.id}/job`);
          const j = d.job || null;
          const types = (meta.types && meta.types.clothing) || [];
          p.job = j && j.type === 'company' ? { trip: trip.key, company: j.name || '', companyId: Number(j.id) || 0, rating: j.rating || 0, clothing: types.includes(Number(j.type_id)), cruise: ((meta.types && meta.types.cruise) || []).includes(Number(j.type_id)) } : { trip: trip.key, company: '', rating: 0, clothing: false };
        } catch (e) { if (e.kind === 'soft') p.job = { trip: trip.key, error: true }; else p.retryAt = now + RETRY; }
      } else if (job.kind === 'record') {
        const p = player(job.id);
        try {
          const d = await torn(`/v2/user/${job.id}/personalstats?cat=travel`);
          const t = (d.personalstats && d.personalstats.travel) || {};
          const per = { Mexico: t.mexico, 'Cayman Islands': t.cayman_islands, Canada: t.canada, Hawaii: t.hawaii, 'United Kingdom': t.united_kingdom, Argentina: t.argentina, Switzerland: t.switzerland, Japan: t.japan, China: t.china, UAE: t.united_arab_emirates, 'South Africa': t.south_africa };
          const rec = { at: now, trips: Number(t.total) || 0, items: Number(t.items_bought) || 0, lost: Number(t.defends_lost) || 0, favourite: '', week: null, per: {} };
          for (const [c, v] of Object.entries(per)) rec.per[c] = Number(v) || 0;
          let n = 0;
          for (const [c, v] of Object.entries(per)) if ((Number(v) || 0) > n) { n = Number(v); rec.favourite = c; }
          try {
            const w = await torn(`/v2/user/${job.id}/personalstats?stat=itemsboughtabroad,traveltimes&timestamp=${Math.floor((now - 7 * 24 * 60 * MIN) / SEC)}`);
            const then = {};
            for (const x of w.personalstats || []) if (x && x.name) then[x.name] = Number(x.value) || 0;
            if ('itemsboughtabroad' in then || 'traveltimes' in then) rec.week = { items: Math.max(0, rec.items - (then.itemsboughtabroad || 0)), trips: Math.max(0, rec.trips - (then.traveltimes || 0)) };
          } catch (e) { /* the pace stays unknown */ }
          // Fights lost abroad since yesterday (kept by day, without the country): a mug is one.
          try {
            const ts = Math.floor((now - DAY) / SEC);
            const y = await torn(`/v2/user/${job.id}/personalstats?stat=defendslostabroad&timestamp=${ts}`);
            const x = (y.personalstats || []).find(z => z && z.name === 'defendslostabroad');
            if (x) rec.lostAbroad = { n: Math.max(0, rec.lost - (Number(x.value) || 0)), since: ts * SEC };
          } catch (e) { /* unknown */ }
          p.rec = rec;
        } catch (e) { if (e.kind === 'soft') p.rec = { at: now, error: true }; else p.retryAt = now + RETRY; }
      } else if (job.kind === 'trading') {
        const p = player(job.id);
        try {
          const d = await torn(`/v2/user/${job.id}/personalstats?cat=trading`);
          const im = ((d.personalstats && d.personalstats.trading) || {}).item_market || {};
          const r = { at: now, revenue: Number(im.revenue) || 0, fees: Number(im.fees) || 0 };
          if (!p.trade0 || p.trade0.trip !== trip.key) p.trade0 = { ...r, trip: trip.key };
          p.trade = r;
        } catch (e) { if (e.kind === 'soft') p.trade = { at: now, error: true }; else p.retryAt = now + RETRY; }
      }
    } finally {
      await savePlayers();
      await saveMeta();
    }
  }

  let jobBusy = false;
  async function tripTick() {
    const trip = myTrip();
    if (!session) return;
    if (!trip) { await loadTraders(cfg.preview); return; }
    if (!meta.trip || meta.trip.key !== trip.key) { meta.trip = { ...trip, startedAt: Date.now() }; await saveMeta(); pruneOld(); }
    if (jobBusy || document.hidden || !canCall() || !(await leader())) { await loadTraders(trip.country); return; }
    pasteState = await store.get('paste', null);
    await loadTraders(trip.country);
    const job = nextJob(Date.now(), trip);
    if (!job) return;
    jobBusy = true;
    try { await runJob(job, trip); } finally { jobBusy = false; render(); }
  }
  function pruneOld() {
    const keep = new Set(pool().map(String));
    for (const [id, p] of Object.entries(players)) if (!keep.has(id) && Date.now() - Math.max(p.at || 0, p.scanAt || 0) > 14 * 24 * 60 * MIN) delete players[id];
    savePlayers();
  }

  // ---- Bazaar sales near you: Weav3r, every 5 minutes, the items those players sell ----
  let live = await store.get('live', {}); // pid -> { items: { id: [q, p, upd, seen] }, ev: [[t, id, dq, p, gone]] }
  const watchAt = {};
  let watchBusy = false;
  async function watchTick() {
    const trip = myTrip();
    if (!trip || watchBusy || document.hidden || !traders || traders.country !== trip.country || !(await leader())) return;
    const want = new Map();
    for (const t of source()) {
      if (!near(players[t.id], trip.country) || players[t.id].tripKey !== trip.key) continue;
      for (const [id, q] of t.items.slice(0, 2)) { const m = traders.items[id]; if (m && q > TRADE_QTY) want.set(id, (want.get(id) || 0) + q * m[1]); }
    }
    const ids = [...want.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => e[0]).filter(id => Date.now() - (watchAt[id] || 0) >= 5 * MIN);
    if (!ids.length) return;
    watchBusy = true;
    try {
      for (const id of ids) {
        watchAt[id] = Date.now();
        const seen = new Set();
        let complete = false;
        // One plain request: the cheapest 100 bazaars with sellers (Weav3r answers any ?page= query with an
        // anonymous top 10 since 2026-11-25); a longer list is partial and never marks anyone sold out.
        {
          const r = await xhr('GET', `https://weav3r.dev/api/marketplace/${id}`, { Accept: 'application/json' });
          const d = r.status === 200 ? parse(r.text) : null;
          const all = d && Array.isArray(d.listings) ? d.listings : [];
          for (const l of all) {
            const pid = Number(l.player_id);
            if (!pid) continue;
            seen.add(pid);
            const t = traderById(pid);
            const lv = live[pid] || (live[pid] = { items: {}, ev: [] });
            const base = t && t.items.find(x => x[0] === id);
            const prev = lv.items[id] || (base ? [base[1], base[2], base[3]] : null);
            const q = Number(l.quantity) || 0, pr = Number(l.price) || 0, upd = (Number(l.content_updated) || 0) * 1000;
            if (prev && prev[0] !== q) lv.ev.push([upd > (prev[2] || 0) ? upd : Date.now(), id, q - prev[0], pr || prev[1], 0]);
            lv.items[id] = [q, pr, upd, Date.now()];
          }
          complete = !!d && d.has_more === false && all.every(l => Number(l.player_id) > 0);
        }
        if (complete) {
          for (const t of source()) {
            const had = (live[t.id] && live[t.id].items[id]) || (() => { const b = t.items.find(x => x[0] === id); return b ? [b[1], b[2], b[3]] : null; })();
            if (!had || seen.has(t.id) || !(had[0] > 0)) continue;
            const lv = live[t.id] || (live[t.id] = { items: {}, ev: [] });
            if (lv.ev.some(e => e[1] === id && e[4])) continue;
            lv.ev.push([Date.now(), id, -had[0], had[1], 1]);
            delete lv.items[id];
          }
        }
        await new Promise(res => setTimeout(res, 3500));
      }
      for (const [pid, lv] of Object.entries(live)) { lv.ev = lv.ev.filter(e => Date.now() - e[0] < 3 * 24 * 60 * MIN); if (!lv.ev.length && !traderById(Number(pid))) delete live[pid]; }
      await store.set('live', live);
    } catch (e) { /* next time */ } finally { watchBusy = false; render(); }
  }

  // ---- FFScouter (optional), once per player per trip ----
  const FFS = 'https://ffscouter.com/api/v1';
  const FFS_KEY_ERRORS = { 2: 'invalid key format', 6: 'key not registered at ffscouter.com', 4010: 'your account is banned from FFScouter', 4011: 'your faction is banned from FFScouter' };
  const ffs = Object.assign({ on: false, pda: false, premium: false, error: '' }, await store.get('ffs', {}));
  let ffsKey = ffs.on ? (ffs.pda ? pdaKey : await store.get('ffsKey', '')) : '';
  let ffsStats = await store.get('ffsStats', {}); // id -> { ff, bs, bsHuman, at, trip }
  let ffsBusy = false, ffsPausedUntil = 0;
  async function ffsCall(path, params) {
    const r = await xhr('GET', `${FFS}/${path}?${new URLSearchParams(params)}`, { Accept: 'application/json' });
    const d = parse(r.text);
    if (r.status !== 200 || (d && d.error)) throw Object.assign(new Error((d && d.error) || `FFScouter returned HTTP ${r.status}`), { code: d && d.code, retry: d && d.retry_after_seconds });
    return d;
  }
  async function ffsEnable(key, viaPda) {
    ffs.error = '';
    let info;
    try { info = await ffsCall('check-key', { key }); } catch (e) { ffs.error = `FFScouter: ${e.message}`; return false; }
    if (!info.is_registered) { ffs.error = "That key isn't registered with FFScouter yet. Sign up at ffscouter.com first."; return false; }
    Object.assign(ffs, { on: true, pda: !!viaPda, premium: !!info.is_premium, error: '', ackAt: Date.now() });
    ffsKey = key;
    await store.set('ffsKey', viaPda ? '' : key);
    await store.set('ffs', ffs);
    return true;
  }
  async function ffsOff(reason = '') {
    Object.assign(ffs, { on: false, pda: false, error: reason });
    ffsKey = ''; ffsStats = {};
    await store.set('ffsKey', '');
    await store.set('ffs', ffs);
    await store.set('ffsStats', {});
  }
  async function ffsTick() {
    const trip = myTrip();
    if (!trip || !ffs.on || !ffsKey || ffsBusy || Date.now() < ffsPausedUntil || !(await leader())) return;
    const need = pool().filter(id => { const p = players[id]; const x = ffsStats[id]; return p && p.tripKey === trip.key && near(p, trip.country) && !muggedHere(p, trip.country) && !(x && (x.trip === trip.key || Date.now() - x.at < 6 * 60 * MIN)); });
    if (!need.length) return;
    ffsBusy = true;
    try {
      const data = await ffsCall('get-stats', { key: ffsKey, targets: need.slice(0, 205).join(',') });
      for (const p of data || []) ffsStats[p.player_id] = { ff: p.fair_fight ?? null, bs: p.bs_estimate ?? null, bsHuman: p.bs_estimate_human || '', at: Date.now(), trip: trip.key };
      for (const id of need.slice(0, 205)) if (!ffsStats[id]) ffsStats[id] = { ff: null, bs: null, at: Date.now(), trip: trip.key };
      for (const id of Object.keys(ffsStats)) if (Date.now() - ffsStats[id].at > 24 * 60 * MIN) delete ffsStats[id];
      await store.set('ffsStats', ffsStats);
      ffs.error = '';
    } catch (e) {
      if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`);
      else { const wait = e.code === 21 ? Math.max(15, e.retry || 60) : 300; ffsPausedUntil = Date.now() + wait * SEC; ffs.error = `FFScouter: ${e.message}. Trying again in ${Math.ceil(wait / 60)} min.`; }
    } finally { ffsBusy = false; render(); }
  }

  // ---- Working it out (as Mentat's Mugger tab) ----
  const looting = () => (cfg.looting === 'auto' ? (meta.merits && Number.isFinite(meta.merits.looting) ? meta.merits.looting : 0) : Math.min(10, Math.max(0, Number(cfg.looting) || 0)));
  const mult = () => 1 + looting() * 0.05 + (Number(cfg.plunder) || 0) / 100;
  const clamp = x => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
  const log10 = x => (x > 0 ? Math.log10(x) : 0);
  function events(t) {
    const base = t.ev || [];
    const lv = live[t.id];
    const extra = lv ? lv.ev.filter(e => !base.some(b => b[1] === e[1] && b[2] === e[2] && Math.abs(b[0] - e[0]) < 30 * MIN)) : [];
    return [...base, ...extra].sort((a, b) => a[0] - b[0]);
  }
  // Only more than 5 of an item counts as trading (selling one is no sign of trips; the user's rule,
  // 2026-11-24). Smaller ones are still shown, marked as not counted. Sales of any size still count as
  // cash on hand.
  const TRADE_QTY = 5;
  // Their abroad items now: the market database's listings with this trip's Weav3r readings on top.
  function itemsOf(t) {
    const lv = live[t.id];
    const map = new Map(t.items.map(x => [x[0], [x[1], x[2], x[3]]]));
    if (lv) for (const [id, v] of Object.entries(lv.items)) map.set(Number(id), v);
    const out = [];
    for (const [id, v] of map) {
      const m = traders.items[id];
      if (!m || !(v[0] > 0) || m[1] < cfg.min) continue;
      out.push({ id, q: v[0], price: v[1], name: m[0], cost: m[1], countries: m[2] || [], small: v[0] <= TRADE_QTY });
    }
    return out.sort((a, b) => b.q * b.cost - a.q * a.cost);
  }
  // Their carrying capacity, estimated (the user's rules, 2026-11-25): 15 always (5 base + 10 airstrip,
  // WLT or Business Class Ticket), faction excursions +10 (other factions' upgrades aren't in the API:
  // assumed maxed), a large suitcase +3 (the standard 28), a Cruise Line job +2 from 3★ / +5 at 10★. No
  // Smuggling book (unlikely); Flower/Toy Shop bonuses are for flowers and plushies only.
  function capacityOf(p) {
    const parts = [[15, 'base + airstrip/WLT/ticket'], [10, 'faction excursions (assumed maxed)'], [3, 'large suitcase (assumed)']];
    const j = p && p.job && !p.job.error ? p.job : null;
    const cruise = j && j.cruise ? (j.rating >= 10 ? 5 : j.rating >= 3 ? 2 : 0) : 0;
    if (cruise) parts.push([cruise, j.rating + '★ Cruise Line']);
    return { n: parts.reduce((a, x) => a + x[0], 0), text: parts.map(x => x[0] + ' ' + x[1]).join(' + '), jobKnown: !!j };
  }
  // Items a trip: a full load (the user's rule): the estimate, or their own average a trip if higher.
  function perTrip(rec, p = null) {
    let own = null;
    if (rec && rec.week && rec.week.trips > 0 && rec.week.items > 0) own = { n: rec.week.items / rec.week.trips, basis: 'their last week' };
    else if (rec && rec.trips > 0 && rec.items > 0) own = { n: rec.items / rec.trips, basis: 'their average' };
    const cap = capacityOf(p);
    if (own && own.n > cap.n) return { n: own.n, basis: 'a full load (' + own.basis + ': ' + Math.round(own.n) + ' a trip, above the ' + cap.n + ' estimated)' };
    return { n: cap.n, basis: 'a full load (' + cap.n + ' = ' + cap.text + (cap.jobKnown ? '' : '; job not checked yet') + ')' };
  }
  // What they trade from a country: listed (more than 5 at once) or restocked in the last 90 days (the
  // server's t.hist), listed now, or their bazaar's speciality (Torn's directory). Most first.
  function tradesFrom(t, items, specItems, country) {
    const out = new Map();
    for (const [id, q] of t.hist || []) { const m = traders.items[id]; if (m && (m[2] || []).includes(country)) out.set(id, { id, q, name: m[0], cost: m[1], countries: m[2] || [] }); }
    for (const x of [...items, ...specItems]) if (x.countries.includes(country) && !out.has(x.id)) out.set(x.id, x);
    return [...out.values()].sort((a, b) => b.q - a.q);
  }
  // What a trip takes: a full load × what they've sold most from this country. No record of that: not known.
  function tripCash(local, rec, p) {
    if (!local.length) return null;
    const staple = local[0];
    const pt = perTrip(rec, p);
    return { amount: pt.n * staple.cost, items: pt.n, basis: pt.basis, name: staple.name, cost: staple.cost, why: 'their top seller from there' };
  }
  function row(t, country, isLive) {
    const p = players[t.id] || null;
    const rec = p && p.rec && !p.rec.error ? p.rec : null;
    const all = itemsOf(t);
    const items = all.filter(i => !i.small); // trading evidence: more than 5 of an item
    // No listings seen: the item their bazaar specialises in (Torn's bazaar directory) stands in.
    const specItems = ((t.dir && t.dir.spec) || []).map(([id, customers]) => { const m = traders.items[id]; return m ? { id, q: customers, name: m[0], cost: m[1], countries: m[2] || [] } : null; }).filter(Boolean);
    const local = t.none ? [] : tradesFrom(t, items, specItems, country);
    const tc = tripCash(local, rec, p); // not a trader: no trip money
    const unknown = !t.none && !local.length ? 'No sales of ' + country + ' items on record.' : '';
    let cash = null, take = null;
    if (isLive && p && p.place) {
      cash = { trip: 0, bazaar: 0, market: 0, total: 0, since: p.awaySince || 0 };
      if (p.place.kind === 'flying' && tc) cash.trip = tc.amount;
      if (cash.since) for (const e of events(t)) { if (e[0] >= cash.since && e[2] < 0) { const m = traders.items[e[1]]; cash.bazaar += -e[2] * Math.min(e[3], m ? m[1] * 3 : e[3]); } }
      if (p.trade0 && p.trade && !p.trade.error) cash.market = Math.max(0, (p.trade.revenue - p.trade0.revenue) - (p.trade.fees - p.trade0.fees));
      cash.total = cash.trip + cash.bazaar + cash.market;
      const clothing = !!(p.job && p.job.clothing && p.job.rating >= 7);
      const k = mult() * (clothing ? 0.25 : 1);
      if (cash.total > 0) take = { lo: cash.total * 0.05 * k, hi: cash.total * 0.10 * k, pctLo: 0.05 * k, pctHi: 0.10 * k, clothing };
    }
    // Two scores (as the app's muggerdb.js scores): for this country (its items) and overall (every abroad item).
    const tripsHere = rec && rec.per ? rec.per[country] || 0 : 0;
    const share = rec && rec.trips > 0 ? tripsHere / rec.trips : 0;
    const cashPart = cash ? 20 * clamp((log10(cash.total) - 6) / 3) : 0;
    const parts = { ...(t.partsHere || t.parts || {}) };
    parts.fit = parts.fit || (rec && rec.favourite === country ? 10 : tripsHere > 0 ? 5 : 0);
    parts.travel = rec && rec.week ? 15 * clamp(log10(1 + rec.week.items * share) / log10(1501)) : 0;
    parts.cash = cashPart;
    const total = Math.round(Object.values(parts).reduce((a, x) => a + x, 0));
    const partsAll = { ...(t.partsAll || {}) };
    partsAll.travel = rec && rec.week ? 15 * clamp(log10(1 + rec.week.items) / log10(1501)) : 0;
    partsAll.cash = cashPart;
    const overall = Math.round(Object.values(partsAll).reduce((a, x) => a + x, 0) * 100 / 85);
    const restock = events(t).filter(e => e[2] > TRADE_QTY).slice(-1)[0];
    const pt = perTrip(rec, p);
    return { t, p, rec, items, all, tc, unknown, cash, take, total, overall, parts, partsAll, restock, restockTrips: restock && pt ? restock[2] / pt.n : null };
  }

  // ---- Shadow root, styles (as the war board's) ----
  const host = document.createElement('div');
  host.id = 'mentat-mugger';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .fab { position: fixed; width: 46px; height: 46px; border-radius: 50%; background: #1a1714; border: 2px solid #b07a22; pointer-events: auto;
      display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; cursor: pointer;
      box-shadow: 0 3px 10px rgba(0,0,0,.55); -webkit-tap-highlight-color: transparent; font: 600 11px/1 -apple-system, "Segoe UI", Roboto, sans-serif; }
    .fab svg { width: 24px; height: 24px; fill: #e9cf9f; pointer-events: none; }
    .fab .t { position: absolute; top: 36px; left: 50%; transform: translateX(-50%); padding: 2px 6px; border-radius: 9px; white-space: nowrap;
      background: #2c2924; border: 1.5px solid #4a4339; color: #f6f1e9; font-size: 11px; line-height: 14px; font-variant-numeric: tabular-nums; }
    .fab .t:empty { display: none; }
    .fab.ok .t { border-color: #57a64a; color: #9fde8e; }
    .fab.upd::after { content: ''; position: absolute; top: -2px; right: -2px; width: 12px; height: 12px; border-radius: 50%; background: #4ea1e8; border: 2px solid #1a1714; }
    .panel { position: fixed; right: 12px; top: 56px; width: 460px; max-height: calc(100vh - 72px); display: flex; flex-direction: column; pointer-events: auto;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.6);
      font: 14px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
    @media (max-width: 640px) { .panel { left: 8px; right: 8px; top: auto; bottom: 8px; width: auto; max-height: 80vh; } }
    .panel[hidden] { display: none; }
    .head { padding: 10px 12px 8px; border-bottom: 1px solid #3a342c; background: #23201c; }
    .row1 { display: flex; align-items: center; gap: 8px; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .grip { color: #a99d8c; font-size: 16px; line-height: 1; flex: none; }
    .panel.dragging { opacity: .92; }
    .title { font-weight: 700; color: #e9cf9f; font-size: 15px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .iconbtn { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 16px/1 inherit; cursor: pointer; flex: none; }
    .trip { margin-top: 6px; font-size: 13px; color: #ded4c6; }
    .body { overflow-y: auto; padding: 10px 12px 14px; -webkit-overflow-scrolling: touch; }
    .note { padding: 8px 10px; border-radius: 8px; background: #2c2924; border: 1px solid #5a5145; margin: 0 0 10px; }
    .note.update { border-color: #4ea1e8; background: #16263a; }
    .ok { color: #9fde8e; } .warn { color: #ffcf8f; } .bad { color: #ff8a84; } .info { color: #9cc9f5; } .muted { color: #c4b8a8; }
    .small { font-size: 12.5px; color: #c4b8a8; }
    select, input { padding: 7px 8px; border-radius: 8px; border: 1px solid #6b6052; background: #15130f; color: #f6f1e9; font: 14px inherit; font-family: inherit; }
    input { flex: 1; min-width: 0; }
    input[type=checkbox] { flex: none; width: 18px; height: 18px; padding: 0; margin: 0; accent-color: #b07a22; }
    .btn { padding: 7px 10px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 13px inherit; font-family: inherit; cursor: pointer; text-decoration: none; display: inline-block; white-space: nowrap; }
    .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .btn.danger { border-color: #c4554e; }
    .join { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
    h3 { font-size: 13px; color: #e9cf9f; margin: 14px 0 4px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
    .paste { margin: 0 0 8px; }
    .paste textarea { width: 100%; box-sizing: border-box; min-height: 40px; resize: vertical; font: inherit; font-size: 12px; background: inherit; color: inherit; border: 1px solid #555; border-radius: 6px; padding: 4px 6px; }
    .opts { display: flex; gap: 6px 12px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; font-size: 13px; }
    .opts label { display: inline-flex; align-items: center; gap: 6px; }
    .opts select { padding: 5px 6px; font-size: 13px; }
    .opts input[type=checkbox] { width: 18px; height: 18px; accent-color: #b07a22; flex: none; }
    ul.list { list-style: none; margin: 0; padding: 0; }
    .list li { padding: 9px 0; border-bottom: 1px solid #2f2c27; }
    .list .top { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
    .list .nm { color: #f6f1e9; font-weight: 600; text-decoration: none; }
    .list .sc { margin-left: auto; }
    .list .line { margin-top: 3px; font-size: 13px; display: flex; gap: 6px 10px; flex-wrap: wrap; align-items: center; }
    .list .acts { margin-top: 6px; display: flex; gap: 6px; flex-wrap: wrap; }
    .pill { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; background: #3a352e; color: #f6f1e9; font-variant-numeric: tabular-nums; }
    .pill.ok { background: #233a1f; color: #a8e39a; } .pill.warn { background: #3f2f14; color: #ffcf8f; } .pill.bad { background: #45201d; color: #ff9d96; } .pill.info { background: #1d2c3d; color: #9cc9f5; }
    .big { font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; }
    .det { margin-top: 6px; padding: 8px; border-radius: 8px; background: #16140f; font-size: 12.5px; color: #ded4c6; }
    .det table { width: 100%; border-collapse: collapse; margin: 4px 0; }
    .det td, .det th { text-align: left; padding: 2px 4px; border-bottom: 1px solid #2f2c27; font-weight: 400; }
    .det th { color: #e9cf9f; }
    .tos { width: 100%; border-collapse: collapse; font-size: 12.5px; margin: 8px 0; }
    .tos th, .tos td { text-align: left; vertical-align: top; padding: 4px 6px; border-bottom: 1px solid #3a342c; }
    .tos th { color: #e9cf9f; width: 38%; font-weight: 600; }
    .err { color: #ff8a84; margin: 6px 0; }
    .settings label.chk { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; vertical-align: 1px; background: #8a8178; }
    .dot.Online { background: #6fdc5f; } .dot.Idle { background: #f0b44c; }
    a { color: #e9cf9f; }
    .scan { position: fixed; left: 50%; transform: translateX(-50%); top: 64px; width: min(380px, calc(100vw - 16px)); pointer-events: auto;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.55);
      font: 13px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; padding: 8px 10px; }
    .scan[hidden] { display: none; }
    .scan { max-height: calc(100vh - 16px); overflow: auto; }
    .scan .sh { cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .rsz { position: absolute; z-index: 3; touch-action: none; }
    .rsz.l, .rsz.r { top: 0; bottom: 14px; width: 8px; cursor: ew-resize; }
    .rsz.l { left: 0; } .rsz.r { right: 0; }
    .rsz.b { left: 14px; right: 14px; bottom: 0; height: 8px; cursor: ns-resize; }
    .rsz.br { right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize;
      background: linear-gradient(135deg, transparent 55%, #8a7d6b 55%, #8a7d6b 62%, transparent 62%, transparent 74%, #8a7d6b 74%, #8a7d6b 81%, transparent 81%); }
    .scan .sh { display: flex; align-items: center; gap: 6px; }
    .scan .st { font-weight: 700; color: #e9cf9f; flex: 1; }
    .scan .sb { padding: 3px 9px; border-radius: 7px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 12px/1.3 inherit; font-family: inherit; cursor: pointer; }
    .scan .sb.on { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .scan .who { margin: 6px 0 4px; font-weight: 600; }
    .scan .who a { color: #f6f1e9; text-decoration: none; }
    .scan .fac { margin: 2px 0 8px; padding: 6px 10px; border: 2px solid #c4554e; border-radius: 6px; background: #45201d; color: #ff9d96; font-weight: 700; font-size: 1.1em; text-align: center; letter-spacing: .04em; }
    .scan .g { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; }
    .scan .k { color: #c4b8a8; font-size: 12px; }
    .scan .hp { display: inline-block; width: 70px; height: 5px; border-radius: 3px; background: #3a342c; vertical-align: middle; overflow: hidden; margin-left: 6px; }
    .scan .hp i { display: block; height: 100%; background: #6fdc5f; }
    .scan .foot { margin-top: 5px; font-size: 11.5px; color: #c4b8a8; }
  </style>`;
  document.documentElement.appendChild(host);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => { n = Number(n) || 0; const a = Math.abs(n); return a >= 1e9 ? `$${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a).toLocaleString('en-US')}`; };
  const num = n => Number(n || 0).toLocaleString('en-US');
  const pad = n => String(n).padStart(2, '0');
  const tct = ms => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const ago = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / SEC)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
  const plural = (n, w) => `${num(n)} ${w}${Number(n) === 1 ? '' : 's'}`;
  const pct = x => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

  // ---- The button (drag to move; a tap opens the panel) ----
  const MARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M9 2h6l-1.6 3.2C17.4 6.6 20 10.6 20 15c0 4.4-3.6 7-8 7s-8-2.6-8-7c0-4.4 2.6-8.4 6.6-9.8zm2.2 8v1.1c-1.3.3-2.2 1.2-2.2 2.4 0 1.4 1.1 2 2.6 2.4 1 .3 1.3.5 1.3.9 0 .4-.4.7-1.1.7-.8 0-1.3-.3-1.5-.9l-1.6.5c.3 1 1.2 1.7 2.5 1.9V20h1.6v-1.1c1.4-.3 2.3-1.2 2.3-2.4 0-1.5-1.1-2.1-2.6-2.5-1-.3-1.3-.5-1.3-.8 0-.4.4-.6 1-.6.6 0 1.1.3 1.3.8l1.5-.6c-.3-.9-1.1-1.5-2.2-1.7V10z"/></svg>';
  const fab = document.createElement('div');
  fab.className = 'fab';
  fab.setAttribute('role', 'button');
  fab.setAttribute('aria-label', 'Mentat Mugger');
  fab.innerHTML = `${MARK_SVG}<span class="t"></span>`;
  root.appendChild(fab);
  const clampX = x => Math.max(4, Math.min(window.innerWidth - 50, x));
  const clampY = y => Math.max(4, Math.min(window.innerHeight - 66, y));
  function placeFab() {
    const p = cfg.pos;
    fab.style.left = `${clampX(p ? p.x * window.innerWidth : window.innerWidth - 54)}px`;
    fab.style.top = `${clampY(p ? p.y * window.innerHeight : (isPda ? 230 : 170))}px`; // below the war board's button
  }
  placeFab();
  window.addEventListener('resize', placeFab);
  (function drag() {
    let start = null;
    fab.addEventListener('pointerdown', e => {
      fab.setPointerCapture(e.pointerId);
      const r = fab.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false };
    });
    fab.addEventListener('pointermove', e => {
      if (!start) return;
      if (Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 8) start.moved = true;
      if (start.moved) { fab.style.left = `${clampX(e.clientX - start.dx)}px`; fab.style.top = `${clampY(e.clientY - start.dy)}px`; }
    });
    fab.addEventListener('pointerup', () => {
      if (!start) return;
      if (start.moved) { cfg.pos = { x: parseFloat(fab.style.left) / window.innerWidth, y: parseFloat(fab.style.top) / window.innerHeight }; saveCfg(); } else togglePanel();
      start = null;
    });
    fab.addEventListener('pointercancel', () => { start = null; });
    // A tap's follow-up "click" would land in the panel when it opens over the button (iPad): cancel it.
    fab.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePanel(); } });
    fab.tabIndex = 0;
  })();

  // ---- The panel (drag its title bar to move it) ----
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Mugger');
  panel.innerHTML = `<div class="head">
      <div class="row1" title="Drag to move"><span class="grip" aria-hidden="true">⠿</span><div class="title">Mugger</div><button class="iconbtn" data-act="settings" aria-label="Settings" title="Settings">⚙</button><button class="iconbtn" data-act="close" aria-label="Close" title="Close">✕</button></div>
      <div class="trip" id="trip"></div><div class="small" id="apim"></div><div class="small" id="lrep"></div>
    </div><div class="body" id="body"></div>`;
  root.appendChild(panel);
  const $ = id => panel.querySelector(`#${id}`);
  let view = 'main';
  const open = new Set();
  // Resize by dragging an edge or the corner (the user's request, 2026-12-06): left and right edges
  // change the width, the bottom edge the height, the corner both. Kept with the place ({ x, y, w, h }).
  const MIN_W = 280, MIN_H = 140;
  function placeBox(box, p, defW) {
    const st = box.style;
    if (!p) { st.left = st.top = st.right = st.bottom = st.width = st.height = st.maxHeight = st.transform = ''; return; }
    const w = Math.max(MIN_W, Math.min(p.w || defW, window.innerWidth - 8));
    const left = Math.max(4, Math.min(window.innerWidth - w - 4, p.x * window.innerWidth));
    const top = Math.max(4, Math.min(window.innerHeight - 80, p.y * window.innerHeight));
    const room = Math.max(120, window.innerHeight - top - 8);
    Object.assign(st, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', transform: 'none', width: `${w}px`, maxHeight: `${room}px`, height: p.h ? `${Math.max(MIN_H, Math.min(p.h, room))}px` : '' });
  }
  function addResize(box, key, place) {
    for (const edge of ['l', 'r', 'b', 'br']) {
      const h = document.createElement('div');
      h.className = `rsz ${edge}`;
      if (edge === 'br') h.title = 'Drag to resize';
      box.appendChild(h);
      let start = null;
      h.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        const r = box.getBoundingClientRect();
        start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
        try { h.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach it while over it */ }
      });
      h.addEventListener('pointermove', e => {
        if (!start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        let w = edge === 'r' || edge === 'br' ? start.w + dx : edge === 'l' ? start.w - dx : start.w;
        w = Math.max(MIN_W, Math.min(w, window.innerWidth - 8));
        const left = edge === 'l' ? start.left + start.w - w : start.left;
        const tall = edge === 'b' || edge === 'br';
        cfg[key] = { x: left / window.innerWidth, y: start.top / window.innerHeight, w: Math.round(w), h: tall ? Math.round(Math.max(MIN_H, start.h + dy)) : (cfg[key] && cfg[key].h) || 0 };
        place();
      });
      const end = () => { if (start) { start = null; saveCfg(); } };
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
    }
  }
  function placePanel() { placeBox(panel, cfg.panelPos, 460); }
  window.addEventListener('resize', placePanel);
  (function dragPanel() {
    const handle = panel.querySelector('.row1');
    let start = null;
    handle.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || e.button > 0) return;
      const r = panel.getBoundingClientRect();
      start = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, x: e.clientX, y: e.clientY, moved: false };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', e => {
      if (!start) return;
      if (!start.moved && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) < 5) return;
      start.moved = true;
      panel.classList.add('dragging');
      cfg.panelPos = { x: (e.clientX - start.dx) / window.innerWidth, y: (e.clientY - start.dy) / window.innerHeight, w: Math.round(start.w), h: (cfg.panelPos && cfg.panelPos.h) || 0 };
      placePanel();
    });
    const end = () => {
      if (!start) return;
      panel.classList.remove('dragging');
      if (start.moved) { const r = panel.getBoundingClientRect(); cfg.panelPos = { x: r.left / window.innerWidth, y: r.top / window.innerHeight, w: Math.round(r.width), h: (cfg.panelPos && cfg.panelPos.h) || 0 }; saveCfg(); }
      start = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  })();
  addResize(panel, 'panelPos', placePanel);
  placePanel();
  HUB.onOpen = () => togglePanel(true);
  HUB.onOff = () => host.remove(); // its timers stop with the next page
  HUB.onSolo = solo => { fab.style.display = solo ? 'none' : ''; };
  if (HUB.solo) fab.style.display = 'none';
  function togglePanel(show = panel.hidden) {
    panel.hidden = !show;
    cfg.open = show;
    saveCfg();
    view = 'main';
    render(true);
  }

  // ---- Updates ----
  const newer = (a, b) => {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };
  // Asked of the server every 10 minutes (kept across pages and tabs) or with Check for updates. The
  // trader list names the version too, but it's reused for 30 minutes, so on its own it lags behind.
  let upd = { latest: '', at: 0, err: '' }, updRead = 0, updBusy = false;
  async function updateTick(force = false) {
    if (updBusy || !session || (!force && Date.now() - updRead < MIN)) return;
    updBusy = true;
    updRead = Date.now();
    try {
      const had = await store.get('upd', null);
      if (had && had.at > upd.at) upd = had;
      if (force || Date.now() - upd.at >= 10 * MIN) {
        let got = '', err = '';
        try {
          const r = await server('GET', 'scripts', null, session);
          got = (r.status === 200 && r.json && r.json['mentat-mugger']) || '';
          if (!got) err = `The Mentat server said ${r.status}.`;
        } catch (e) { err = "Couldn't reach the Mentat server."; }
        upd = { latest: got || upd.latest, at: Date.now(), err };
        await store.set('upd', upd);
      }
    } finally { updBusy = false; render(); }
  }
  const latest = () => { const t = (traders && traders.script && traders.script.version) || ''; return newer(t, upd.latest) ? t : upd.latest; };
  const updateReady = () => newer(latest(), VERSION);
  function updateHtml() {
    if (!updateReady()) return '';
    const how = isPda ? `Torn PDA updates its scripts by itself. To update now: Settings → Advanced browser settings → Manage scripts, open <b>${esc(SCRIPT_NAME)}</b> and load it again from its address, then reload this page.`
      : /userscripts/i.test(handler) ? 'Userscripts (Safari): open the script address in Safari, then the Userscripts extension, and install the update.'
        : 'Your script manager opens its update screen: click <b>Update</b>, then reload this page. If it only shows the text: Dashboard → Utilities → Install from URL with the address below.';
    return `<div class="note update"><b>Update available: ${esc(latest())}</b> <span class="small">(you have ${VERSION})</span>
      ${isPda ? '' : '<div class="join"><button class="btn primary" data-act="update">Update now</button></div>'}
      <p class="small" style="margin:6px 0 0">${how}</p><div class="join"><input readonly value="${SCRIPT_URL}" aria-label="Script address"></div></div>`;
  }

  // ---- Drawing ----
  const TOS_ROWS = [
    ['Data Storage', 'Only on this device (the script\'s own storage); nothing you look up is sent to the Mentat server (Share my mugs: see its own terms)'],
    ['Data Sharing', 'None, unless you turn on Share my mugs'],
    ['Purpose of Use', 'Public community tools: finding mug targets abroad'],
    ['Key Storage & Sharing', 'Not stored or shared by the server (it checks once that you\'re in the faction). Torn PDA: PDA\'s key. Browser: the key you sign in with, kept only on this device and sent only to Torn.'],
    ['Key Access Level', 'Limited recommended (your battle stats); Minimal for your status, travel and merits; other players\' profile, job and personal stats are public'],
  ];
  const tosHtml = () => `<table class="tos" aria-label="Torn API terms for Mugger">${TOS_ROWS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
  function signInHtml() {
    return `<p><b>Sign in to your faction's Mentat server.</b></p>
      ${pdaKey ? '<p class="muted">Using the API key you gave Torn PDA.</p><div class="join"><button class="btn primary" data-act="signin">Sign in</button></div>'
        : `<p class="muted">Enter your Torn API key (Limited recommended). The Mentat server checks it once with Torn to see you're in the faction, then forgets it. This script keeps it on this device only, to look players up on Torn while you're abroad; it's never sent anywhere else. Signing out removes it.</p>
           <div class="join"><input id="key" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="API key" aria-label="Torn API key"><button class="btn primary" data-act="signin">Sign in</button></div>`}
      ${signError ? `<p class="err">${esc(signError)}</p>` : ''}
      ${tosHtml()}<p class="small"><a href="${GUIDE}">How this works</a></p>`;
  }
  // Possible mug protection: in hospital in this country within 12 hours, or fights lost abroad since yesterday.
  function protectOf(p, country) {
    const out = { tags: [], line: '' };
    const h = p && p.hosp;
    if (h && h.place === country && Date.now() - h.at < PROTECT && BY_PLAYER.test(h.text || '')) {
      const inNow = p.place && p.place.kind === 'hospital';
      const when = `${inNow ? 'In hospital' : 'Was in hospital'} in ${h.place}, first seen ${ago(h.at)}`;
      const why = h.mugged
        ? `${h.text} · ${when} · protected until ${tct(h.at + PROTECT)} TCT`
        : `${when}${h.text ? ` (${h.text})` : ''} · maybe protected until ${tct(h.at + PROTECT)} TCT`;
      out.tags.push(`<span class="pill warn" title="${esc(why)}">${h.mugged ? `mugged ${ago(h.at)}` : 'may be mug-protected'}</span>`);
      out.line = esc(why);
    }
    const lost = p && p.rec && !p.rec.error && p.rec.lostAbroad;
    if (lost && lost.n > 0) {
      const why = `Lost ${lost.n} fight${lost.n === 1 ? '' : 's'} abroad since yesterday · maybe protected`;
      if (!out.tags.length) out.tags.push(`<span class="pill warn" title="${esc(why)}">lost ${lost.n} abroad</span>`);
      out.line = out.line ? `${out.line} · ${esc(why)}` : esc(why);
    }
    return out;
  }
  function whereHtml(r) {
    const p = r.p, st = p.status || {};
    if (p.place.kind === 'flying') {
      const f = p.flight;
      return `<span class="pill info" title="${esc(st.description)}">Flying in</span>${f && f.departLo ? ` <span class="small">left ~${tct((f.departLo + f.departHi) / 2)} TCT</span>` : ''}`;
    }
    if (p.place.kind === 'hospital') return `<span class="pill bad" title="${esc(st.description)}">Hospital${st.until > Date.now() ? ` ${Math.ceil((st.until - Date.now()) / MIN)}m` : ''}</span>`;
    return `<span class="pill ok">In ${esc(p.place.place)}</span>${p.awaySince ? ` <span class="small">away since ${tct(p.awaySince)}</span>` : ''}`;
  }
  function fightHtml(r) {
    const x = ffs.on ? ffsStats[r.t.id] : null;
    const out = [];
    if (x && x.ff !== null && x.ff !== undefined) {
      const ff = Number(x.ff);
      out.push(`<span class="pill ${ff < 2 ? 'ok' : ff < 2.75 ? 'warn' : 'bad'}" title="Fair fight (FFScouter)">FF ${ff.toFixed(2)}${x.bsHuman ? ` · ${esc(x.bsHuman)}` : ''}</span>`);
    }
    if (x && x.bs && meta.me && meta.me.total) {
      const ratio = x.bs / meta.me.total;
      out.push(`<span class="pill ${ratio < 0.8 ? 'ok' : ratio < 1.25 ? 'warn' : 'bad'}" title="Est. battle stats ÷ yours">${ratio < 10 ? ratio.toFixed(2) : Math.round(ratio)}× you</span>`);
    }
    if (r.p && r.p.life) out.push(`<span class="small">Life ${num(r.p.life[0])}/${num(r.p.life[1])}</span>`);
    return out.join(' ') || `<span class="small">${ffs.on ? 'no estimate' : 'FFScouter off'}</span>`;
  }
  function detailHtml(r, country) {
    const c = r.cash, tc = r.tc, lines = [];
    if (c) {
      if (c.trip && tc) lines.push(`Trip money ${money(c.trip)} (flying out): ${num(Math.round(tc.items))} × ${money(tc.cost)} ${esc(tc.name)} (${esc(tc.why || '')}); ${esc(tc.basis)}.`);
      else if (r.unknown && r.p.place.kind === 'flying') lines.push(`Trip money: not known. ${esc(r.unknown)}`);
      else if (tc && r.p.place.kind !== 'flying') lines.push(`Trip ≈ ${money(tc.amount)}: landed, not counted.`);
      if (c.since) lines.push(`Bazaar sales since ${tct(c.since)} TCT: ${money(c.bazaar)}.`);
      lines.push(r.p.trade0 ? `Item market revenue less fees since ${tct(r.p.trade0.at)} TCT: ${money(c.market)}.` : `Item market sales: not read yet (every ${Math.round(marketEvery() / MIN)} min).`);
      if (r.take) lines.push(`Mug: ${pct(r.take.pctLo)}–${pct(r.take.pctHi)} of ${money(c.total)} = <b>${money(r.take.lo)}–${money(r.take.hi)}</b>${r.take.clothing ? ' (7★ Clothing Store −75%)' : ''}.`);
      const prot = protectOf(r.p, country);
      if (prot.line) lines.push(`<span class="bad">${prot.line}</span>`);
    } else if (tc) lines.push(`Trip to ${esc(country)} ≈ <b>${money(tc.amount)}</b> (${num(Math.round(tc.items))} × ${esc(tc.name)}, ${esc(tc.basis)}; ${esc(tc.why || '')}).`);
    else if (r.unknown) lines.push(`Trip to ${esc(country)}: not known. ${esc(r.unknown)}`);
    const job = r.p && r.p.job && !r.p.job.error ? (r.p.job.company ? `Works at ${companyHtml(r.p.job)} (${r.p.job.rating}★${r.p.job.clothing ? ', Clothing Store' : ''}).` : 'No company.') : '';
    const items = r.all.length ? `<table><tr><th>In their bazaar</th><th>Qty</th><th>Abroad</th></tr>${r.all.slice(0, 8).map(i => `<tr><td>${esc(i.name)}${i.small ? ' <span class="small">(not counted)</span>' : ''}</td><td>${num(i.q)}</td><td>${money(i.cost)}</td></tr>`).join('')}</table>` : '';
    const ev = events(r.t).slice(-8).reverse().map(e => { const m = traders.items[e[1]]; return `${e[2] > 0 ? '+' : ''}${num(e[2])} ${esc(m ? m[0] : `#${e[1]}`)}${e[4] ? ' (sold out)' : ''}${e[2] > 0 && e[2] <= TRADE_QTY ? ' (small, not counted)' : ''} · ${ago(e[0])}`; }).join('; ');
    const t = r.t;
    const rec = r.rec ? `<p style="margin:4px 0">${num(r.rec.items)} items bought abroad in ${num(r.rec.trips)} trips${r.rec.week ? `; last 7 days ${num(r.rec.week.items)} in ${num(r.rec.week.trips)}` : ''}${r.rec.favourite ? `. Most trips: ${esc(r.rec.favourite)}` : ''}.</p>` : '';
    return `<div class="det">${lines.map(l => `<p style="margin:3px 0">${l}</p>`).join('')}${job ? `<p style="margin:3px 0">${job}</p>` : ''}${rec}
      ${t.dir && (t.dir.spec.length || t.dir.busiest || t.dir.income) ? `<p style="margin:4px 0">Torn's bazaar directory${t.dir.bazaar ? ` (${esc(t.dir.bazaar)})` : ''}: ${[...t.dir.spec.map(([id, c]) => `top ${esc((traders.items[id] || ['item'])[0])} bazaar, ${num(c)} customers this week`), t.dir.busiest ? `busiest list, ${num(t.dir.busiest)} customers` : '', t.dir.income ? `top grossing, ${money(t.dir.income)} this week` : ''].filter(Boolean).join('; ')}.</p>` : ''}
      <p style="margin:4px 0">Last 30 days: restocked ${num(t.r30)} items (${money(t.rc30)} at abroad prices${t.small30 ? `; plus ${num(t.small30)} in small restocks, not counted` : ''}), sold ${num(t.s30)}, active ${plural(t.active, 'day')}.</p>${items}${ev ? `<p style="margin:4px 0">Recent bazaar changes: ${ev}</p>` : ''}</div>`;
  }
  function listHtml() {
    const trip = myTrip();
    if (!traders) return `<p class="muted">${netError ? `<span class="err">${esc(netError)}</span>` : 'Loading the market database…'}</p>`;
    const country = trip ? trip.country : cfg.preview;
    const isLive = !!trip && cfg.sweep && traders.country === trip.country;
    let rows = (isLive ? source() : traders.list).map(t => row(t, country, isLive));
    const muggedList = isLive ? source().filter(t => muggedHere(players[t.id], country)).map(t => ({ t, p: players[t.id] })) : [];
    if (isLive) rows = rows.filter(r => !muggedHere(r.p, country)).filter(r => r.p && r.p.tripKey === trip.key && near(r.p, country) && (cfg.flying || r.p.place.kind !== 'flying') && (cfg.hosp || r.p.place.kind !== 'hospital'));
    const by = { score: (a, b) => b.total - a.total || b.overall - a.overall, overall: (a, b) => b.overall - a.overall || b.total - a.total, take: (a, b) => ((b.take && b.take.lo) || 0) - ((a.take && a.take.lo) || 0), ff: (a, b) => (((ffsStats[a.t.id] || {}).ff) || 99) - (((ffsStats[b.t.id] || {}).ff) || 99) };
    rows.sort(by[cfg.sort] || by.score);
    if (!isLive) rows = rows.slice(0, 25);
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`;
    const opts = isLive
      ? `<div class="opts"><label><input type="checkbox" data-set="flying" ${cfg.flying ? 'checked' : ''}> Flying in</label><label><input type="checkbox" data-set="hosp" ${cfg.hosp ? 'checked' : ''}> Hospital</label><label>Sort <select data-cfg="sort">${opt('score', `Score for ${country}`, cfg.sort)}${opt('overall', 'Overall score', cfg.sort)}${opt('take', 'Mug take', cfg.sort)}${opt('ff', 'Easiest fight', cfg.sort)}</select></label></div>`
      : `<div class="opts"><label>Preview <select data-cfg="preview">${COUNTRIES.map(c => opt(c, c, cfg.preview)).join('')}</select></label><label>Sort <select data-cfg="sort">${opt('score', `Score for ${country}`, cfg.sort)}${opt('overall', 'Overall score', cfg.sort)}</select></label></div>`;
    const checked = pool().filter(id => players[id] && players[id].tripKey === (trip && trip.key) && players[id].at).length;
    const intro = isLive
      ? `<p class="small" style="margin:0 0 8px">${num(checked)}/${num(pool().length)} ${pasteActive(trip) ? 'pasted people' : 'traders'} located · your mug ${pct(0.05 * mult())}–${pct(0.10 * mult())} of cash on hand${tornError ? ` · <span class="err">${esc(tornError)}</span>` : ''}${!myKey() ? ' · <span class="err">No API key: sign out and in again.</span>' : ''}</p>`
      : trip && !cfg.sweep ? `<p class="small" style="margin:0 0 8px">Background checks off (Settings): use <b>Scan</b> on Torn's People list. Traders of ${esc(country)}:</p>`
        : '<p class="small" style="margin:0 0 8px">Mugger checks who is where once you fly abroad (it uses your API key only then). Meanwhile, the traders of a country from the market database:</p>';
    const li = rows.map(r => {
      const t = r.t, p = r.p, o = open.has(t.id);
      const name = (p && p.name) || t.name || `#${t.id}`;
      const top = t.items.slice(0, 2).map(([id, q]) => `${num(q)} ${esc((traders.items[id] || [`#${id}`])[0])}`).join(', ');
      const scoreCls = r.total >= 60 ? 'ok' : r.total >= 35 ? 'warn' : '';
      const tags = [];
      if (p && p.job && p.job.clothing && p.job.rating >= 7) tags.push('<span class="pill bad" title="Works at a 7★ Clothing Store">7★ Clothing −75%</span>');
      const mm = mugByMe(t.id);
      if (mm) tags.push(`<span class="pill bad" title="You mugged them ${ago(mm)} · protected until ${tct(mm + PROTECT)} TCT">mugged by you ${ago(mm)}</span>`);
      if (isLive) tags.push(...protectOf(p, country).tags);
      return `<li>
        <div class="top"><a class="nm" href="https://www.torn.com/profiles.php?XID=${t.id}">${esc(name)}</a><span class="small">[${t.id}]${p && p.level ? ` · lvl ${p.level}` : ''}</span>${p && p.last ? `<span class="small"><span class="dot ${esc(p.last.status)}"></span>${esc(p.last.status)}</span>` : ''}<span class="sc pill ${scoreCls}" title="Score for ${esc(country)}: its items only (0–100)">here ${r.total}</span><span class="pill ${r.overall >= 60 ? 'ok' : r.overall >= 35 ? 'warn' : ''}" title="Overall score: every abroad item (0–100)">all ${r.overall}</span></div>
        ${isLive ? `<div class="line">${whereHtml(r)} ${tags.join(' ')}</div>
        <div class="line">${r.cash && r.cash.total ? `Cash ≈ <span class="big">${money(r.cash.total)}</span>${r.take ? ` → mug <span class="big ok">${money(r.take.lo)}–${money(r.take.hi)}</span>` : ''}` : '<span class="small">No cash seen since they left Torn</span>'}${r.unknown && p && p.place && p.place.kind === 'flying' ? ` <span class="small" title="${esc(r.unknown)}">· trip money not known</span>` : ''}</div>
        <div class="line">${fightHtml(r)}</div>` : `<div class="line">${r.tc ? `Trip ≈ <span class="big">${money(r.tc.amount)}</span>` : ''}</div>`}
        ${t.dir && t.dir.spec && t.dir.spec.length ? `<div class="line small">${num(t.dir.spec[0][1])} customers/week · top ${esc((traders.items[t.dir.spec[0][0]] || ['item'])[0])} bazaar</div>` : ''}
        <div class="line small">${top || 'nothing listed now'}${t.rc30 ? ` · ${money(t.rc30 / (30 / 7))}/week restocked` : ''}${r.restock ? ` · last restock +${num(r.restock[2])}${r.restockTrips > 1.5 ? ` ≈ ${Math.round(r.restockTrips)} trips` : ''} ${ago(r.restock[0])}` : ''}</div>
        <div class="acts">${isLive ? `<a class="btn primary" href="https://www.torn.com/page.php?sid=attack&user2ID=${t.id}">Attack</a>` : ''}<a class="btn" href="https://www.torn.com/bazaar.php?userId=${t.id}">Bazaar</a><button class="btn" data-act="details" data-id="${t.id}">${o ? 'Less' : 'Details'}</button></div>
        ${o ? detailHtml(r, country) : ''}</li>`;
    }).join('');
    const empty = isLive ? `<p class="muted">Nobody from the ${num(pool().length)} ${pasteActive(trip) ? 'people you pasted' : 'traders'} is ${cfg.flying ? 'in or flying to' : 'in'} ${esc(country)} yet${checked < pool().length ? ` (${num(checked)} checked so far)` : ''}.</p>` : `<p class="muted">No traders of ${esc(country)}'s items in the database yet.</p>`;
    const protectedBox = muggedList.length ? '<div class="paste"><p class="small" style="margin:8px 0 4px"><b>Mug protected</b> (' + num(muggedList.length) + '): mugged in ' + esc(country) + ', off the list until protection ends.</p>' + muggedList.map(({ t, p }) => '<p class="small" style="margin:2px 0"><a href="https://www.torn.com/profiles.php?XID=' + t.id + '">' + esc((p && p.name) || t.name || '#' + t.id) + '</a> [' + t.id + '] · ' + esc(p.hosp.text || 'Mugged') + ' · ' + ago(p.hosp.at) + ' · protected until ' + tct(p.hosp.at + PROTECT) + ' TCT</p>').join('') + '</div>' : '';
    return `${updateHtml()}${opts}${isLive ? pasteHtml(trip) : ''}${intro}${li ? `<ul class="list">${li}</ul>` : empty}${protectedBox}
      <p class="small">Market database: ${plural((traders.db || {}).sellers, 'trader')}, ${plural((traders.db || {}).days, 'day')}. Cash on hand = trip money (while flying out) + bazaar and item market sales since leaving Torn.${ffs.on ? ' Estimates from <a href="https://ffscouter.com">FFScouter</a>.' : ''}</p>`;
  }
  let pasteMsg = '';
  function pasteHtml(trip) {
    const ps = pasteFor(trip), c = esc(trip.country);
    let state;
    if (!ps) state = "Paste Torn's People list for " + c + " (a page at a time). Once landed, only those people are checked.";
    else {
      const bits = [pasteActive(trip) ? 'Checking only the <b>' + num(ps.ids.length) + '</b> people you pasted' : '<b>' + num(ps.ids.length) + '</b> pasted; checked once you land'];
      if (ps.lookups.length) bits.push('looking up ' + plural(ps.lookups.length, 'name'));
      if (ps.left.length) bits.push('<span title="' + esc(ps.left.map(x => (x.name || '#' + x.id) + (x.to ? ' → ' + x.to : '') + ' (' + ago(x.at) + ')').join('\n')) + '">' + num(ps.left.length) + ' left: ' + esc(ps.left.slice(0, 3).map(x => x.name || '#' + x.id).join(', ')) + (ps.left.length > 3 ? '…' : '') + '</span>');
      if (ps.notFound.length) bits.push('<span title="' + esc(ps.notFound.join(', ')) + '">' + num(ps.notFound.length) + ' not found</span>');
      state = bits.join(' · ');
    }
    return '<div class="paste"><p class="small" style="margin:0 0 4px">' + state + '</p><textarea id="paste" rows="2" spellcheck="false" placeholder="Paste Torn\'s People list for ' + c + '"></textarea>'
      + '<div class="join"><button class="btn primary" data-pact="paste">Add to the list</button>' + (ps ? '<button class="btn" data-pact="pasteclear">Clear list</button>' : '') + (pasteMsg ? '<span class="small">' + esc(pasteMsg) + '</span>' : '') + '</div></div>';
  }
  async function pasteNow(text) {
    const trip = myTrip();
    if (!trip || !traders) { pasteMsg = "Paste Torn's People list once you're abroad."; return; }
    const { ids, names } = parsePeople(text);
    if (!ids.length && !names.length) { pasteMsg = 'No players found in that text.'; return; }
    pasteState = await store.get('paste', null);
    const ps = pasteFor(trip, true);
    ps.at = Date.now();
    let added = 0, byName = 0;
    for (const x of ids) if (pasteAdd(ps, x.id, x.name)) added++;
    if (names.length) {
      const known = new Map();
      for (const [pid, p] of Object.entries(players)) if (p && p.name) known.set(String(p.name).toLowerCase(), Number(pid));
      for (const t of [...traders.list, ...(traders.extra || [])]) if (t.name) known.set(String(t.name).toLowerCase(), t.id);
      const ask = names.filter(n => !known.has(n.toLowerCase())).slice(0, 200);
      if (ask.length) { const named = await loadTraders(trip.country, true, ask); for (const [n, id] of Object.entries(named || {})) known.set(n.toLowerCase(), Number(id)); }
      for (const n of names) {
        const id = known.get(n.toLowerCase());
        if (id) { if (pasteAdd(ps, id, n)) { added++; byName++; } } else if (!ps.lookups.includes(n) && !ps.notFound.includes(n)) ps.lookups.push(n);
      }
      ps.lookups = ps.lookups.slice(0, LOOKUP_MAX);
    }
    await savePaste();
    await loadTraders(trip.country, true);
    pasteMsg = 'Added ' + num(added) + (byName ? ' (' + num(byName) + ' by name)' : '') + (ps.lookups.length ? '; looking up ' + plural(ps.lookups.length, 'name') : '') + '. ' + num(ps.ids.length) + ' on the list.';
  }
  function settingsHtml() {
    const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`;
    const merits = meta.merits && Number.isFinite(meta.merits.looting) ? `${meta.merits.looting}/10 from your merits` : 'read on your next trip';
    return `<div class="settings">
      <p class="muted" style="margin-top:0">${me && me.name ? `Signed in as ${esc(me.name)}` : ''}</p>
      <h3>Your mug</h3>
      <div class="opts"><label>Masterful Looting <select data-cfg="looting">${opt('auto', `from my merits (${merits})`, cfg.looting)}${Array.from({ length: 11 }, (_, i) => opt(i, `${i}/10`, cfg.looting)).join('')}</select></label>
      <label>Plunder <select data-cfg="plunder">${opt(0, 'none', cfg.plunder)}${Array.from({ length: 30 }, (_, i) => opt(20 + i, `${20 + i}%`, cfg.plunder)).join('')}</select></label></div>
      <p class="small" style="margin:0">5–10% × ${mult().toFixed(2)} = ${pct(0.05 * mult())}–${pct(0.10 * mult())} of cash on hand · 7★ Clothing Store −75%</p>
      <h3>Checking</h3>
      <label class="chk"><input type="checkbox" data-set="sweep" ${cfg.sweep ? 'checked' : ''}> <span>Background checks while abroad: locate traders in your country, estimate cash and mug take (about 1.2 calls a minute for each trader there). Off: use the People list's Scan buttons.</span></label>
      <div class="opts"><label>Items from <select data-cfg="min">${[10000, 25000, 50000, 100000, 250000, 500000, 1000000].map(v => opt(v, money(v), cfg.min)).join('')}</select></label>
      <label>Check <select data-cfg="pool">${[20, 40, 60, 100, 150].map(v => opt(v, `${v} traders`, cfg.pool)).join('')}</select></label>
      <label>In your country every <select data-cfg="here">${[1, 2, 3].map(v => opt(v, `${v} min`, cfg.here)).join('')}</select></label>
      <label>Item market every <select data-cfg="market">${[2, 5, 10].map(v => opt(v, `${v} min`, cfg.market)).join('')}</select></label>
      <label>Up to <select data-cfg="rate">${[10, 20, 30, 40, 45].map(v => opt(v, `${v} calls/min`, cfg.rate)).join('')}</select></label></div>
      <p class="small" style="margin:0">Your Torn API key is used up to this many calls a minute (Torn allows 100 a minute across all your tools). With background checks on, while you're abroad: players in your country are checked again every 1–3 minutes (one call each), those flying in every 3, the rest every 20; their item market sales every 2–10 minutes (one call each). A scan is 4 calls the first time, then 2.</p>
      <h3>FFScouter</h3>
      <p class="small" style="margin:0 0 6px">Fair fight and estimated battle stats from <a href="https://ffscouter.com">FFScouter</a>, once per player per trip, with your own FFScouter key. Requests go only to ffscouter.com.</p>
      ${ffs.on ? `<p>On (${ffs.premium ? 'premium' : 'free'}${ffs.pda ? ", Torn PDA's key" : ''}). <button class="btn" data-act="ffsoff">Turn off</button></p>`
        : `<div class="join"><input id="ffskey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="${pdaKey ? "Leave empty to use Torn PDA's key" : 'FFScouter key'}" aria-label="FFScouter key"></div>
           <label class="chk"><input type="checkbox" id="ffsack"> <span>I have read FFScouter's current <a href="https://ffscouter.com/privacy">data policy</a> and agree to it.</span></label>
           <div class="join"><button class="btn primary" data-act="ffson">Turn on FFScouter</button></div>`}
      ${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}
      <h3>Share my mugs</h3>${shareHtml()}
      <h3>Your key</h3>${tosHtml()}
      <div class="join" style="margin-top:12px"><button class="btn" data-act="resetpos">Reset places</button><a class="btn" href="${GUIDE}">Guide</a><button class="btn danger" data-act="signout">Sign out</button></div>
      <div class="join"><button class="btn primary" data-act="back">Back</button></div>
      <p class="small">Mentat Mugger ${VERSION}${latest() ? (updateReady() ? ` · <b>${esc(latest())} is available</b>` : ' · up to date') : ''}. It only shows and links, and never clicks anything for you; the only Torn pages it adds to are the abroad People list and advanced search (Scan and Attack buttons).</p>
      <div class="join"><button class="btn" data-act="updcheck">Check for updates</button></div>${upd.err ? `<p class="err">${esc(upd.err)}</p>` : ''}</div>`;
  }
  let lastHtml = '';
  function render(force = false) {
    renderFab();
    if (panel.hidden) return;
    const trip = myTrip();
    $('trip').innerHTML = !session ? '' : trip ? `${trip.flying ? 'Flying to' : 'In'} <b>${esc(trip.country)}</b>` : `In Torn${mine ? '' : ' (checking…)'}`;
    const html = !session ? signInHtml() : view === 'settings' ? settingsHtml() : listHtml();
    if (!force && html === lastHtml) return;
    const body = $('body');
    const a = root.activeElement;
    if (!force && a && body.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return; // don't redraw under someone typing
    const scroll = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = scroll;
    lastHtml = html;
  }
  function renderFab() {
    const t = fab.querySelector('.t');
    const trip = myTrip();
    let n = 0;
    if (session && trip && traders && traders.country === trip.country) n = source().filter(x => { const p = players[x.id]; return p && p.tripKey === trip.key && near(p, trip.country) && !muggedHere(p, trip.country); }).length;
    t.textContent = n ? String(n) : '';
    fab.className = `fab${n ? ' ok' : ''}${updateReady() ? ' upd' : ''}`;
    fab.title = !session ? 'Mugger: sign in' : trip ? `Mugger: ${n} trader${n === 1 ? '' : 's'} near you in ${trip.country}` : 'Mugger';
    fab.setAttribute('aria-label', fab.title);
  }

  // ---- Taps (no inline handlers: Torn's pages don't allow them) ----
  panel.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') return togglePanel(false);
    if (act === 'layout') {
      const t = layoutReport();
      $('lrep').innerHTML = `<textarea readonly style="width:100%;height:180px;font:11px monospace">${esc(t)}</textarea><div>Copied: paste it to Mentat's maker.</div>`;
      try { await navigator.clipboard.writeText(t); } catch (err) { $('lrep').lastElementChild.textContent = 'Select all and copy it for Mentat\'s maker.'; }
      return;
    }
    if (act === 'settings') { view = view === 'settings' ? 'main' : 'settings'; return render(true); }
    if (act === 'back') { view = 'main'; return render(true); }
    if (act === 'signin') {
      const k = pdaKey || String(($('key') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { signError = 'A Torn API key is 16 letters and numbers.'; return render(true); }
      b.disabled = true;
      if (await signIn(k)) { mine = null; await store.set('mine', null); mineTick(); tripTick(); }
      return render(true);
    }
    if (act === 'signout') return signOut();
    if (act === 'details') { const id = Number(b.dataset.id); if (open.has(id)) open.delete(id); else open.add(id); return render(true); }
    if (act === 'resetpos') { cfg.pos = null; cfg.panelPos = null; cfg.scanPos = null; saveCfg(); placeFab(); placePanel(); placeScan(); return render(true); }
    if (act === 'update') { window.open(`${SCRIPT_URL}?v=${encodeURIComponent(latest())}`, '_blank'); return; }
    if (act === 'updcheck') { b.disabled = true; await updateTick(true); return render(true); }
    if (act === 'ffsoff') { await ffsOff(''); return render(true); }
    if (act === 'shareon') {
      if (!$('shareack').checked) { shareMsg = 'Tick the box to agree first.'; return render(true); }
      b.disabled = true;
      await setShare(true);
      return render(true);
    }
    if (act === 'shareoff') {
      if (!shareOffArmed) { shareOffArmed = true; shareMsg = 'Tap Turn off again to stop sharing and delete your mugs from the server.'; return render(true); }
      shareOffArmed = false;
      await setShare(false);
      return render(true);
    }
    if (act === 'ffson') {
      if (!$('ffsack').checked) { ffs.error = "Tick the box to agree to FFScouter's data policy first."; return render(true); }
      const typed = String(($('ffskey') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      const viaPda = !typed && !!pdaKey;
      const k = typed || pdaKey;
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { ffs.error = 'An FFScouter key is your 16-character Torn API key registered at ffscouter.com.'; return render(true); }
      b.disabled = true;
      await ffsEnable(k, viaPda);
      return render(true);
    }
  });
  panel.addEventListener('change', e => {
    const c = e.target.closest('[data-set]');
    if (c) { cfg[c.dataset.set] = c.checked; saveCfg(); return render(true); }
    const s = e.target.closest('[data-cfg]');
    if (!s) return;
    const k = s.dataset.cfg;
    cfg[k] = ['plunder', 'pool', 'rate', 'min', 'here', 'market'].includes(k) ? Number(s.value) : k === 'looting' && s.value !== 'auto' ? Number(s.value) : s.value;
    saveCfg();
    if (['preview', 'min', 'pool'].includes(k)) { traders = null; tripTick(); }
    s.blur();
    render(true);
  });
  panel.addEventListener('paste', e => {
    if (!e.target || e.target.id !== 'paste') return;
    const html = e.clipboardData && e.clipboardData.getData('text/html');
    const lines = html ? peopleFromHtml(html) : '';
    if (!lines) return;
    e.preventDefault();
    e.target.value = (e.target.value ? e.target.value + '\n' : '') + lines;
  });
  panel.addEventListener('mousedown', async e => {
    const b = e.target.closest('[data-pact]');
    if (!b) return;
    e.preventDefault();
    const ta = panel.querySelector('#paste');
    if (b.dataset.pact === 'paste') {
      const text = ta ? ta.value : '';
      if (!text.trim()) pasteMsg = "Paste Torn's People list first.";
      else { await pasteNow(text); if (ta && !/^No players|^Paste/.test(pasteMsg)) ta.value = ''; }
    } else if (b.dataset.pact === 'pasteclear') {
      pasteState = null;
      await store.set('paste', null);
      pasteMsg = 'List cleared: back to the best traders.';
      if (ta) ta.value = '';
    }
    if (ta) ta.blur();
    render(true);
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'key') panel.querySelector('[data-act="signin"]').click();
    if (e.key === 'Escape') togglePanel(false);
  });

  // Your name as Torn has it now (it was only read at sign-in, so a name change didn't show; the
  // user's report, 2026-12-04): asked again every 6 hours.
  let meAt = 0;
  async function meTick() {
    if (!session || Date.now() - meAt < 6 * 3600 * SEC) return;
    meAt = Date.now();
    try {
      const r = await server('GET', 'me', null, session);
      if (r.status === 200 && r.json && r.json.name) { me = { ...(me || {}), ...r.json, checkedAt: Date.now() }; await store.set('me', me); }
    } catch (e) { /* next time */ }
  }

  // ---- Start ----
  // Another open tab doing the looking up: show what it found (it's all in the shared script storage).
  let followAt = 0;
  async function follow() {
    if (Date.now() - followAt < 5 * SEC || (await leader())) return;
    followAt = Date.now();
    [mine, players, meta, live, traders, ffsStats, pasteState] = await Promise.all([store.get('mine', null), store.get('players', {}), store.get('meta', meta), store.get('live', {}), store.get('traders', null), store.get('ffsStats', {}), store.get('paste', null)]);
    render();
  }
  // ---- Profile scan (the user's request, 2026-12-06) ----
  // On a Torn profile page (profiles.php?XID=…, only the address is read), a small card with that
  // player's life, where they are and since when (as far as Mentat has seen), mug protection (a
  // "Mugged by" hospital reason seen in the last 12 hours, Torn wiki "Mug"), their job (a 7★ Clothing
  // Store's "Secret pockets": +75% mug protection, Torn wiki Company/Special List) and donator status.
  // Your own key: /v2/user/{id}/profile on each visit, /v2/user/{id}/job every 6 hours. The On/Off
  // button at the top turns the scanning off (the card then shrinks to that button).
  const SCAN_JOB_AGAIN = 6 * 60 * MIN;
  const MUGGED_BY = /^Mugged by /i;
  // Fights lost (the user's idea, 2026-12-06): a mug is a lost defend, so a rise in their public
  // "defends lost" count (cat=attacking, each scan) means maybe mugged in that window; Torn's daily
  // figure from yesterday 00:00 TCT gives the losses since then (always covers the last 12 hours).
  function noteDefends(p, lost, now) {
    const prev = p.defLast;
    if (prev && lost > prev.n) p.defEv = [...(p.defEv || []), [prev.at, now, lost - prev.n]];
    p.defEv = (p.defEv || []).filter(e => now - e[1] < PROTECT).slice(-10);
    p.defLast = { n: lost, at: now };
  }
  // What a scan found that stops or cuts a mug, kept on their People row for the rest of your trip (the
  // user's request, 2026-12-06): mug protection (sure: seen in hospital "Mugged by"; maybe: put in
  // hospital by a player, or a lost fight) until it would end, and a 7★ Clothing Store job (-75%, Torn
  // wiki). Latest scan wins; a new trip starts with none.
  let scanMarks = await store.get('scanMarks', null); // { trip, ids: { id: { at, prot: { sure, ends, why }, job } } }
  // Their travel record (the user's request, 2026-12-07): trips per country and items bought abroad, public.
  // The background checks' reading if it's fresh, else read on Scan (2 calls, every 6 hours).
  function travelOf(p) {
    const r = p && p.rec, st = p && p.scanTravel, now = Date.now();
    if (r && !r.error && r.per && (!st || r.at > st.at) && now - r.at < SCAN_JOB_AGAIN) return { at: r.at, trips: r.trips, items: r.items, per: r.per, week: r.week || null };
    return st && !st.error ? st : null;
  }
  async function readTravel(p, id, now) {
    try {
      const d = await torn(`/v2/user/${id}/personalstats?cat=travel`);
      const t = (d.personalstats && d.personalstats.travel) || {};
      const per = { Mexico: t.mexico, 'Cayman Islands': t.cayman_islands, Canada: t.canada, Hawaii: t.hawaii, 'United Kingdom': t.united_kingdom, Argentina: t.argentina, Switzerland: t.switzerland, Japan: t.japan, China: t.china, UAE: t.united_arab_emirates, 'South Africa': t.south_africa };
      const rec = { at: now, trips: Number(t.total) || 0, items: Number(t.items_bought) || 0, per: {}, week: null };
      for (const [c, v] of Object.entries(per)) rec.per[c] = Number(v) || 0;
      try {
        const w = await torn(`/v2/user/${id}/personalstats?stat=itemsboughtabroad,traveltimes&timestamp=${Math.floor((now - 7 * DAY) / SEC)}`);
        const then = {};
        for (const x of w.personalstats || []) if (x && x.name) then[x.name] = Number(x.value) || 0;
        if ('itemsboughtabroad' in then || 'traveltimes' in then) rec.week = { items: Math.max(0, rec.items - (then.itemsboughtabroad || 0)), trips: Math.max(0, rec.trips - (then.traveltimes || 0)) };
      } catch (e) { /* the week unknown */ }
      p.scanTravel = rec;
    } catch (e) { if (e.kind === 'soft') p.scanTravel = { at: now, error: e.message }; }
  }
  // A full load (the user's rules, 2026-11-25): 15 base + airstrip/WLT/ticket, 10 faction excursions
  // (assumed), 3 large suitcase (assumed), plus a Cruise Line job's 2 (3★) or 5 (10★).
  const loadCap = j => 28 + (j && j.cruise ? (j.rating >= 10 ? 5 : j.rating >= 3 ? 2 : 0) : 0);
  const LIKELY_CONF = { high: 1, medium: 0.7, low: 0.4 };
  function guessConf(share, own) {
    if (share === null || share === undefined) return 0.1;
    let c = Math.min(0.9, Math.max(0.1, share * 1.5));
    if (own !== null && own !== undefined && own < 10) c *= 0.5;
    return Math.round(c * 100) / 100;
  }
  let scanCash = null; // the scanned player's country: its main cash item (server, muggerdb.js cashItems)
  // What someone there is most likely waiting for (the user's request, 2026-12-07; muggerdb.js waitingFor):
  // of the items players wait for (a full load or more usually bought in the 10 min after a restock), those
  // sold out now, the soonest predicted restock first. Else the country's main cash item.
  function guessItem(ci) {
    if (!ci || !ci.top) return null;
    const out = (ci.wait || []).filter(w => w.shop && w.shop.stock === 0);
    out.sort((x, y) => (x.shop.next || Infinity) - (y.shop.next || Infinity) || y.rush * y.cost - x.rush * x.cost);
    return out[0] ? { ...out[0], waiting: true } : { ...ci.top, waiting: false };
  }
  // What they're likely carrying in cash in a country (the user's request, 2026-12-07; buying abroad is
  // paid from cash on hand): a full load of what their own record says they buy there; with nothing of
  // their own, a "best guess": a load of what players there wait for that's sold out now, else of the
  // country's main cash item. null: no idea.
  function cashEstimate(id, country) {
    if (!country || country === 'Torn') return null;
    const p = players[id] || {};
    const cap = loadCap(p.scanJob);
    const t = id === scanId && scanTrader ? scanTrader : peopleInfo.players[id];
    const l = t && t.known !== false && t.likely;
    if (l && l.buys && l.buys.length) {
      const b = l.buys[0];
      return { kind: 'likely', item: b.name, itemId: b.id, cost: b.cost, n: cap, amt: b.cost * cap, conf: LIKELY_CONF[l.level] || 0.4 };
    }
    const ci = id === scanId && scanCash && scanCash.country === country ? scanCash : peopleInfo.country === country ? peopleInfo.cash : null;
    const gi = guessItem(ci);
    if (!gi) return null;
    const tr = travelOf(p);
    const tripsHere = tr ? Number(tr.per[country]) || 0 : null;
    const share = tr && tr.trips ? tripsHere / tr.trips : null;
    const own = tr && tr.week && tr.week.trips > 0 ? tr.week.items / tr.week.trips : null;
    const n = Math.min(88, Math.max(cap, Math.round(own || 0)));
    return { kind: 'guess', item: gi.name, itemId: gi.id, cost: gi.cost, n, amt: gi.cost * n, conf: guessConf(share, own), share, tripsHere, trips: tr ? tr.trips : null, own, mainShare: gi.share, wait: gi.waiting, rush: gi.rush || 0, shop: gi.shop || null };
  }
  const moneyS = n => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}m` : `$${Math.round(n / 1e3)}k`);
  function cashTip(c) {
    // The user's wording, 2026-12-07: "Best Guess: Jaguar Plushie: 28 × $10k = $280k".
    return `Best Guess: ${c.item}: ${c.n} × ${moneyS(c.cost)} = ${moneyS(c.amt)}${c.wait ? ' · waiting for restock' : ''}${c.kind === 'guess' && c.share !== null && c.share !== undefined ? ` (${Math.round(c.share * 100)}% of trips here)` : ''}`;
  }
  // A People row's likely cash: your scan this trip, else a load of what the market database says they buy here.
  function rowCash(id) {
    if (onSearch) return null;
    const m = marksNow();
    const mk = m && m.ids[id];
    if (mk && mk.cash && Date.now() - mk.at <= DAY) return mk.cash;
    const t = peopleInfo.players[id];
    const l = t && t.likely;
    if (l && l.buys && l.buys.length) { const b = l.buys[0]; return { amt: b.cost * 28, kind: 'likely', conf: LIKELY_CONF[l.level] || 0.4, item: b.name, n: 28, cost: b.cost }; }
    return null;
  }
  // A mug puts them in hospital for about 30–45 minutes (the user, 2026-12-07): seen in hospital with 45
  // minutes or less left, the mug was at the latest ~30 minutes before release, so protection is timed from
  // then (a rough guess, shown with ~). Otherwise from the sighting.
  function mugTime(st, now) { // a function, not a const: background checks can run before this line does
    const left = st && st.state === 'Hospital' ? (st.until || 0) - now : 0;
    return left > 0 && left <= 45 * 60e3 ? Math.min(now, st.until - 30 * 60e3) : null;
  }
  // Below full life: base regen is 5% of maximum life every 5 minutes (Torn wiki "Life"; perks, a doctor and
  // medical items add more), and a mug leaves 1 life (the user), so x% life ≈ x minutes since (the user's idea,
  // 2026-12-07). A rough guess; with faster healing the fight was more recent.
  // Hurt when scanned (the user, 2026-12-07): in hospital or below full life = maybe mug-protected, for
  // 12 hours from the first scan that saw it (later scans at full life don't clear it).
  function noteHurt(p, now) {
    const l = p.life;
    const why = p.status && p.status.state === 'Hospital' ? 'In hospital' : l && l[1] && l[0] < l[1] ? `Life ${num(l[0])}/${num(l[1])}` : '';
    if (!why || hurtNow(p, now)) return;
    let at = mugTime(p.status, now);
    if (at === null && l && l[1] && l[0] < l[1]) at = now - Math.round(l[0] / l[1] * 100) * MIN;
    p.hurt = { at: at ?? now, why, est: at !== null };
  }
  function hurtNow(p, now = Date.now()) { return p.hurt && now - p.hurt.at < PROTECT ? p.hurt : null; }
  function scanMark(p, now, cash = null) {
    const out = { at: now, prot: null, job: '', cash: cash ? { amt: cash.amt, kind: cash.kind, conf: cash.conf, item: cash.item, n: cash.n, cost: cash.cost, share: cash.share ?? null, wait: !!cash.wait } : null };
    const h = p.hosp;
    const yday = Math.floor(now / DAY) * DAY - DAY;
    const ev = (p.defEv || []).filter(e => now - e[1] < PROTECT).slice(-1)[0];
    const sinceDay = p.defBase && p.defLast && p.defBase.day === yday ? Math.max(0, p.defLast.n - p.defBase.n) : 0;
    if (h && now - h.at < PROTECT && BY_PLAYER.test(h.text || '')) out.prot = { sure: !!h.mugged, ends: h.at + PROTECT, why: h.text };
    else if (ev) out.prot = { sure: false, ends: ev[1] + PROTECT, why: `Lost ${ev[2] === 1 ? 'a fight' : `${ev[2]} fights`} between two scans` };
    else if (sinceDay > 0) out.prot = { sure: false, ends: now + PROTECT, why: `Lost ${sinceDay === 1 ? 'a fight' : `${sinceDay} fights`} since yesterday 00:00 TCT` };
    else if (hurtNow(p, now)) { const hu = p.hurt; out.prot = { sure: false, ends: hu.at + PROTECT, why: `${hu.why}${hu.est ? ' · fight ~' : ' at '}${tct(hu.at)} TCT` }; }
    const j = p.scanJob;
    if (j && j.clothing && j.rating >= 7) out.job = `${j.company || 'Company'}: 7★ Clothing Store, −75% mugs`;
    return out.prot || out.job || out.cash ? out : null;
  }
  // Kept unless Mentat knows you're on a different trip (your own status, read once a minute, can be a
  // minute behind or not read yet: the marks don't wait for it), and never past a day.
  const MARK_KEEP = DAY;
  // A new trip: only the marks made since it began (a scan before your status caught up) carry over.
  function marksFor(trip) {
    if (!scanMarks || !trip || !scanMarks.trip || scanMarks.trip === trip.key) {
      if (scanMarks && trip && !scanMarks.trip) scanMarks.trip = trip.key;
      return scanMarks;
    }
    const since = trip.departed || 0;
    const ids = {};
    if (since) for (const [k, v] of Object.entries(scanMarks.ids)) if (v.at >= since) ids[k] = v;
    scanMarks = { trip: trip.key, ids };
    store.set('scanMarks', scanMarks);
    return scanMarks;
  }
  function marksNow() { return marksFor(myTrip()); }
  async function noteScanMark(id, p, now) {
    const trip = myTrip();
    marksFor(trip);
    if (!scanMarks) scanMarks = { trip: trip ? trip.key : '', ids: {} };
    for (const [k, v] of Object.entries(scanMarks.ids)) if (now - v.at > MARK_KEEP) delete scanMarks.ids[k];
    let mk = scanMark(p, now, trip && !onSearch ? cashEstimate(id, trip.country) : null);
    // A mark found earlier stays until its protection would end (the user, 2026-12-07): a later scan at
    // full life doesn't clear it, nor does a "maybe" replace a "sure".
    const old = scanMarks.ids[id] && scanMarks.ids[id].prot;
    if (old && now < old.ends && (!mk || !mk.prot || (old.sure && !mk.prot.sure))) { mk = mk || { at: now, prot: null, job: '', cash: null }; mk.prot = old; }
    if (mk) scanMarks.ids[id] = mk;
    else delete scanMarks.ids[id];
    await store.set('scanMarks', scanMarks);
  }
  // A scan this trip saw them in hospital "Mugged by" someone, and that protection hasn't ended.
  function sureProt(id) {
    const m = marksNow();
    const pr = m && m.ids[id] && m.ids[id].prot;
    return !!(pr && pr.sure && Date.now() < pr.ends);
  }
  // The pills for a People row.
  function markPills(id, mm) {
    const m = marksNow();
    const mk = m && m.ids[id];
    const now = Date.now();
    if (!mk || now - mk.at > MARK_KEEP) return '';
    const pr = mk.prot && now < mk.prot.ends ? mk.prot : null;
    let out = '';
    if (pr && !(mm && pr.sure)) {
      const tip = `${pr.why} · ${pr.sure ? '' : 'maybe '}protected until ${tct(pr.ends)} TCT`;
      out += pr.sure ? `<span title="${esc(tip)}" style="${PB}cursor:default;background:#45201d;color:#ff9d96;border:1px solid #c4554e;">Mug prot.</span>`
        : `<span title="${esc(tip)}" style="${PB}cursor:default;background:#3a2c14;color:#ffcf8f;border:1px solid #b8893a;">Prot.?</span>`;
    }
    if (mk.job) out += `<span title="${esc(mk.job)}" style="${PB}cursor:default;background:#45201d;color:#ff9d96;border:1px solid #c4554e;">7★ Clothing</span>`;
    return out;
  }
  let scanId = (() => { const m = /^\/profiles\.php$/i.test(location.pathname) && /[?&]XID=(\d+)/i.exec(location.search); return m ? Number(m[1]) : 0; })();
  let scanState = null; // { id, at, error, busy }
  let scanTrader = undefined; // the server's market database on them (muggerdb.js playerSummary); undefined = not asked yet
  let scanFaction = null; // { id, data }: their mugs by the faction (server/mugs.js)
  let scanClosed = false;
  const scanBox = document.createElement('div');
  scanBox.className = 'scan';
  scanBox.hidden = true;
  const scanInner = document.createElement('div'); // redrawn; the resize handles beside it stay
  scanBox.appendChild(scanInner);
  root.appendChild(scanBox);
  const durTxt = ms => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
  async function scanProfile(force = false) {
    if (!scanId || !cfg.scan || !myKey() || (scanState && scanState.busy)) return;
    if (Date.now() < tornPausedUntil || calls.filter(t => Date.now() - t < MIN).length >= cfg.rate) { scanState = { id: scanId, at: Date.now(), error: 'Waiting for your API calls to free up…' }; renderScan(); setTimeout(() => scanProfile(force), 5 * SEC); return; }
    scanState = { id: scanId, at: Date.now(), error: '', busy: true };
    renderScan();
    const p = player(scanId);
    const now = Date.now();
    try {
      const d = await torn(`/v2/user/${scanId}/profile`);
      const pr = (d && d.profile) || {};
      const st = pr.status || {};
      p.name = pr.name || p.name || '';
      p.level = pr.level || p.level || 0;
      p.status = { state: st.state || '', description: st.description || '', details: String(st.details || '').replace(/<[^>]*>/g, ''), until: (st.until || 0) * 1000 };
      p.life = pr.life ? [pr.life.current, pr.life.maximum] : p.life || null;
      noteHurt(p, now);
      p.last = pr.last_action ? { status: pr.last_action.status || '', at: (pr.last_action.timestamp || 0) * 1000 } : p.last || null;
      p.donator = pr.donator_status || '';
      p.factionId = Number(pr.faction_id) || 0;
      const inCountry = st.state === 'Abroad' ? placeOf(st).place : '';
      if (inCountry) p.lastIn = inCountry; else if (st.state !== 'Hospital') p.lastIn = '';
      p.place = placeOf(st, p.lastIn);
      if (st.state === 'Hospital' && BY_PLAYER.test(p.status.details)) {
        const h = p.hosp, cont = h && now - h.seen < SAME_STAY && h.text === p.status.details;
        p.hosp = { at: cont ? h.at : mugTime(p.status, now) ?? now, est: cont ? !!h.est : mugTime(p.status, now) !== null, seen: now, place: p.place.place || 'Torn', text: p.status.details, mugged: MUGGED_BY.test(p.status.details) || !!(cont && h.mugged) };
      }
      p.scanAt = now;
      try {
        const a = await torn(`/v2/user/${scanId}/personalstats?cat=attacking`);
        const lost = Number(a && a.personalstats && a.personalstats.attacking && a.personalstats.attacking.defends && a.personalstats.attacking.defends.lost);
        if (Number.isFinite(lost)) noteDefends(p, lost, now);
      } catch (e) { /* unknown this time */ }
      const yday = Math.floor(now / DAY) * DAY - DAY;
      if (!p.defBase || p.defBase.day !== yday) {
        try {
          const b = await torn(`/v2/user/${scanId}/personalstats?stat=defendslost&timestamp=${Math.floor(yday / SEC)}`);
          const x = ((b && b.personalstats) || []).find(z => z && z.name === 'defendslost');
          if (x) p.defBase = { day: yday, n: Number(x.value) || 0 };
        } catch (e) { /* unknown */ }
      }
      if (force || !p.scanJob || (p.scanJob.company && !p.scanJob.companyId) /* read before the company link: no id */ || now - p.scanJob.at > SCAN_JOB_AGAIN) {
        if (!meta.types || !meta.types.at || now - meta.types.at > 7 * DAY) {
          try { await runJob({ kind: 'types' }, { key: 'scan' }); } catch (e) { /* the job shows without the Clothing Store check */ }
        }
        try {
          const j = (await torn(`/v2/user/${scanId}/job`)).job || null;
          const clothing = ((meta.types && meta.types.clothing) || []).includes(Number(j && j.type_id));
          const cruise = ((meta.types && meta.types.cruise) || []).includes(Number(j && j.type_id));
          p.scanJob = j && j.type === 'company' ? { at: now, company: j.name || '', companyId: Number(j.id) || 0, rating: j.rating || 0, clothing, cruise } : { at: now, company: '', job: j ? String(j.name || '') : '', position: j ? String(j.position || '') : '', rating: 0, clothing: false };
        } catch (e) { if (e.kind === 'soft') p.scanJob = { at: now, error: e.message }; }
      }
      // Their travel record: on the first scan and every 6 hours after (2 calls), unless the background
      // checks read it lately.
      const tv = p.scanTravel;
      if (force || (!travelOf(p) && !(tv && now - tv.at < SCAN_JOB_AGAIN))) await readTravel(p, scanId, now);
      scanState = { id: scanId, at: now, error: '' };
      await noteScanMark(scanId, p, now);
    } catch (e) {
      scanState = { id: scanId, at: now, error: e.kind === 'soft' ? "Torn couldn't show that player." : e.message || 'Torn error' };
    } finally {
      await savePlayers();
      renderScan();
      decoratePeople();
    }
    // FFScouter (your FFScouter key): their fair fight and estimated battle stats, every 6 hours.
    const fx = ffsStats[scanId];
    if (ffs.on && ffsKey && !(fx && Date.now() - fx.at < 6 * 60 * MIN) && Date.now() >= ffsPausedUntil) {
      try {
        const data = await ffsCall('get-stats', { key: ffsKey, targets: String(scanId) });
        const x = (data || []).find(q => Number(q.player_id) === scanId);
        ffsStats[scanId] = { ff: x ? x.fair_fight ?? null : null, bs: x ? x.bs_estimate ?? null : null, bsHuman: (x && x.bs_estimate_human) || '', at: Date.now(), trip: 'scan' };
        await store.set('ffsStats', ffsStats);
      } catch (e) { if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`); }
    }
    // Their trader scores and how likely they are to buy costly items where they are (or are flying
    // to), from the Mentat server's market database.
    try {
      const pl = (players[scanId] && players[scanId].place) || {};
      const country = pl.place && pl.place !== 'Torn' ? pl.place : '';
      const r = await server('GET', `mugger/player?id=${scanId}&country=${encodeURIComponent(country)}&min=${cfg.min}`, null, session);
      scanTrader = r.status === 200 && r.json ? r.json.trader || null : null;
      scanCash = r.status === 200 && r.json && r.json.cash ? r.json.cash : null;
    } catch (e) { scanTrader = null; }
    // Their mugs by the faction (mug sharing; no Torn calls).
    try {
      const id = scanId;
      const r = await server('GET', `mugger/mugs?target=${id}`, null, session);
      scanFaction = r.status === 200 && r.json ? { id, data: r.json } : null;
    } catch (e) { scanFaction = null; }
    // Now their trader record and the country's cash item are in: keep the cash estimate on their row,
    // and what this scan showed (sent with a mug of them, if you share your mugs).
    if (players[scanId] && scanState && !scanState.error) { await noteScanMark(scanId, players[scanId], Date.now()); noteScanSnap(scanId, players[scanId]); await savePlayers(); decoratePeople(); }
    renderScan();
  }
  // Fight: FFScouter's fair fight and estimated battle stats, against yours (your stats are read on trips).
  // Estimated stats vs yours, coloured like the war board (WTFight's bands; mentat-war.user.js EST_BANDS).
  const EST_BANDS = [[1.15, 'rd', 'over 115%'], [0.8, 'or', '80–115%'], [0.6, 'bl', '60–80%'], [0.4, 'gn', '40–60%'],
    [0.25, 'w', '25–40%'], [0.15, 'g2', '15–25%'], [0.01, 'g1', '1–15%'], [0, 'g0', 'under 1%']];
  const EST_COLOUR = { g0: '#80868d', g1: '#9fb1c4', g2: '#cfd3d8', w: '#ffffff', gn: '#4cd964', bl: '#4a90ff', or: '#ff9a2e', rd: '#ff4545' };
  const pctOf = r => (r >= 10 ? `${r >= 100 ? Math.round(r) : r.toFixed(1)}×` : `${Math.round(r * 100)}%`);
  function estBand(bs) {
    const mine = meta.me && meta.me.total;
    if (!bs || !mine) return null;
    const r = bs / mine;
    const b = EST_BANDS.find(([min]) => r >= min) || EST_BANDS[EST_BANDS.length - 1];
    return { r, key: b[1], label: b[2] };
  }
  function scanFightHtml() {
    if (!ffs.on) return '<span class="muted">FFScouter off (Settings)</span>';
    const x = ffsStats[scanId];
    if (!x) return '<span class="muted">Reading…</span>';
    const out = [];
    if (x.ff !== null && x.ff !== undefined) { const ff = Number(x.ff); out.push(`<span class="pill ${ff < 2 ? 'ok' : ff < 2.75 ? 'warn' : 'bad'}" title="Fair fight (FFScouter): higher = tougher, more respect">FF ${ff.toFixed(2)}</span>`); }
    if (x.bs) {
      const b = estBand(x.bs);
      out.push(`est. <b style="color:${b ? EST_COLOUR[b.key] : 'inherit'}" title="${b ? `${pctOf(b.r)} of your ${num(meta.me.total)} (the ${b.label} band), coloured as on the war board` : "Your own stats aren't read yet"}">${esc(x.bsHuman || num(x.bs))}</b>${b ? ` <span class="muted">${pctOf(b.r)} of you</span>` : ''}`);
    }
    return out.join(' ') || '<span class="muted">No estimate</span>';
  }
  // Likely buys where they are (the user's request, 2026-12-06): what they've traded from that country
  // (market database, most first) and a full load of the first at the shop price, slots by capacityOf's
  // rule (15 base + airstrip/WLT/ticket, 10 faction excursions and 3 large suitcase assumed, Cruise Line).
  function scanBuysHtml(t, j) {
    const l = t && t.known && t.likely;
    if (!l) return '';
    const b = l.buys || [];
    if (!b.length) return `<span class="muted">Not known for ${esc(l.country)}</span>`;
    const cruise = j && j.cruise ? (j.rating >= 10 ? 5 : j.rating >= 3 ? 2 : 0) : 0;
    const n = 28 + cruise;
    const why = `${n} slots: 15 base + airstrip/WLT/ticket, 10 faction excursions (assumed), 3 large suitcase (assumed)${cruise ? `, ${cruise} from a ${j.rating}★ Cruise Line` : ''}; ${money(b[0].cost)} each in the shop`;
    return `<b>${esc(b[0].name)}</b> ×${n} ≈ <b title="${esc(why)}">${money(b[0].cost * n)}</b>${b.length > 1 ? ` <span class="muted">· also ${b.slice(1).map(x => esc(x.name)).join(', ')}</span>` : ''}`;
  }
  // Mug potential (the user's request, 2026-12-06): a mug of a full load's money (Torn wiki "Mug": 5–10%
  // × your Masterful Looting/Plunder, 75% less at a 7★ Clothing Store), if they're carrying it.
  function scanTakeHtml(t, j) {
    const b = t && t.known && t.likely && t.likely.buys && t.likely.buys[0];
    const g = !b ? scanGuess() : null; // the best guess (the user, 2026-12-07)
    if (!b && !g) return '';
    const cruise = j && j.cruise ? (j.rating >= 10 ? 5 : j.rating >= 3 ? 2 : 0) : 0;
    const cash = b ? b.cost * (28 + cruise) : g.amt;
    const cloth = !!(j && j.clothing && j.rating >= 7);
    const k = mult() * (cloth ? 0.25 : 1);
    return `<b>${money(cash * 0.05 * k)}–${money(cash * 0.10 * k)}</b> <span class="muted">(${pct(0.05 * k)}–${pct(0.10 * k)} of ${money(cash)}${cloth ? ', 7★ Clothing' : ''}${g ? ', best guess' : ''})</span>`;
  }
  // The shop's timing for that item (Mentat's own stock readings and learned restock timers).
  function scanShopHtml(t) {
    const l = t && t.known && t.likely;
    const own = l && l.shop && l.buys && l.buys[0];
    const g = !own ? scanGuess() : null;
    const sh = own ? l.shop : g ? g.shop : null;
    if (!sh) return '';
    const now = Date.now();
    const bits = [];
    bits.push(sh.stock === 0 ? `<span class="bad">sold out${sh.soldOutSince ? ` since ${tct(sh.soldOutSince)}` : ''}</span>` : sh.stock !== null ? `${num(sh.stock)} in stock` : '');
    if (sh.last) bits.push(`restocked ${tct(sh.last)} TCT (${ago(sh.last)})`);
    bits.push(sh.next ? `next ~${tct(sh.next)} TCT (${sh.next > now ? `in ${durTxt(sh.next - now)}` : 'due now'}${sh.unc ? `, ±${Math.round(sh.unc / MIN)}m` : ''})` : '<span class="muted">next restock not predicted yet</span>');
    return `${esc(own ? l.buys[0].name : g.item)}: ${bits.filter(Boolean).join(' · ')}`;
  }
  // The scanned player's country (where they are, else your trip's).
  function scanCountry() {
    const pl = (players[scanId] && players[scanId].place) || {};
    if (pl.place && pl.place !== 'Torn') return pl.place;
    const trip = myTrip();
    return trip ? trip.country : '';
  }
  function scanGuess() {
    const c = cashEstimate(scanId, scanCountry());
    return c && c.kind === 'guess' ? c : null;
  }
  // Their travel record (the user's request, 2026-12-07).
  function scanTravelHtml() {
    const p = players[scanId] || {};
    const t = travelOf(p);
    if (!t) return p.scanTravel && p.scanTravel.error ? '<span class="muted">Not shown</span>' : '<span class="muted">Reading…</span>';
    const c = scanCountry();
    const here = c ? Number(t.per[c]) || 0 : null;
    const bits = [`${num(t.trips)} trips`];
    if (here !== null) bits.push(`<b>${t.trips ? Math.round(here / t.trips * 100) : 0}%</b> ${esc(c)}`);
    if (t.week && t.week.trips) bits.push(`${Math.round(t.week.items / t.week.trips)} items/trip last week`);
    else if (t.week) bits.push('no trips last week');
    return bits.join(' · ');
  }
  // Best guess (the user's request, 2026-12-07): only when there's nothing else, a load of the country's
  // main cash item, as sure as their travel record makes it.
  function scanGuessHtml() {
    const g = scanGuess();
    if (!g) return '';
    const why = g.share === null || g.share === undefined ? 'no travel record yet'
      : `${g.share >= 0.25 ? 'regular' : g.share >= 0.1 ? 'sometimes' : 'rarely'} here (${Math.round(g.share * 100)}%)`;
    const tip = g.wait ? `Waited for: ~${g.rush} bought in the 10 min after a restock` : `Main buy here (${Math.round((g.mainShare || 0) * 100)}% of shop sales)`;
    return `<b>${esc(g.item)}</b> ×${g.n} ≈ <b title="${esc(tip)}">${money(g.amt)}</b>${g.wait ? ' · <span class="warn">waiting for restock</span>' : ''} <span class="muted">· ${why}</span>`;
  }
  function scanTraderHtml(t) {
    if (t === undefined) return { score: '<span class="muted">Reading…</span>', likely: '' };
    if (!t) return { score: '<span class="muted">Market database not reachable</span>', likely: '' };
    if (!t.known) return { score: '<span class="muted">Not in the market database</span>', likely: '' };
    const score = t.here !== null && t.likely ? `<b>${num(t.here)}</b> for ${esc(t.likely.country)} · ${num(t.all)} overall` : `<b>${num(t.all)}</b> overall${t.topCountry ? ` · trades most from ${esc(t.topCountry)}` : ''}`;
    const l = t.likely;
    if (!l) return { score, likely: '' };
    const LV = { high: ['ok', 'High'], medium: ['warn', 'Medium'], low: ['bad', 'Low'], none: ['muted', 'No record'] }; // High green, Low red (the user, 2026-12-06)
    const [cls, word] = LV[l.level] || LV.none;
    const bits = [];
    if (l.restocked30) bits.push(`restocked ${num(l.restocked30)} in 30 days (${money(l.restockedValue30)} at shop prices)`);
    if (l.last) bits.push(`last listed ${ago(l.last)}`);
    if (l.items && l.items.length) bits.push(l.items.map(esc).join(', '));
    if (l.spec && l.spec.length && !bits.length) bits.push(`bazaar known for ${l.spec.map(x => esc(x[0])).join(', ')}`);
    const why = l.level === 'low' ? `trades abroad items, none from ${esc(l.country)}` : l.level === 'none' ? 'no trades on record' : bits.join(' · ');
    return { score, likely: `<span class="${cls}"><b>${word}</b></span>${why ? ` <span class="muted">· ${why}</span>` : ''}` };
  }
  function renderScan() {
    if (!scanId || scanClosed || !session) { scanBox.hidden = true; return; }
    scanBox.hidden = false;
    const head = `<div class="sh"><span class="st">Mugger scan</span>${cfg.scan && scanState && !scanState.busy ? '<button class="sb" data-scan="again" title="Scan again now">&#8635;</button>' : ''}<button class="sb${cfg.scan ? ' on' : ''}" data-scan="toggle" aria-pressed="${cfg.scan}" title="Scan the profiles you open">${cfg.scan ? 'On' : 'Off'}</button><button class="sb" data-scan="close" title="Hide on this page" aria-label="Hide">&#10005;</button></div>`;
    if (!cfg.scan) { scanInner.innerHTML = head; return; }
    const p = players[scanId];
    if (!scanState || (scanState.busy && !(p && p.status))) { scanInner.innerHTML = `${head}<div class="foot">Scanning…</div>`; return; }
    if (!p || !p.status) { scanInner.innerHTML = `${head}<div class="foot bad">${esc((scanState && scanState.error) || 'Not read yet')}</div>`; return; }
    const now = Date.now(), st = p.status, pl = p.place || {};
    const life = p.life ? `${num(p.life[0])}/${num(p.life[1])}<span class="hp"><i style="width:${p.life[1] ? Math.round(p.life[0] / p.life[1] * 100) : 0}%"></i></span>` : '–';
    const h = p.hosp;
    const prot = h && now - h.at < PROTECT && BY_PLAYER.test(h.text || '')
      ? (h.mugged ? `<span class="bad">Mugged ${ago(h.at)} · protected until ${h.est ? '~' : ''}${tct(h.at + PROTECT)} TCT</span>`
        : `<span class="warn">${esc(h.text)} ${ago(h.at)} · maybe protected until ${h.est ? '~' : ''}${tct(h.at + PROTECT)} TCT</span>`)
      : '';
    // Fights lost (a mug is one): Mentat's readings, else Torn's daily count.
    const ev = (p.defEv || []).filter(e => now - e[1] < PROTECT).slice(-1)[0];
    const base = p.defBase && p.defLast && p.defBase.day === Math.floor(now / DAY) * DAY - DAY ? Math.max(0, p.defLast.n - p.defBase.n) : null;
    const lostLine = ev ? `<span class="warn">Lost ${ev[2] === 1 ? 'a fight' : `${ev[2]} fights`} between ${tct(ev[0])} and ${tct(ev[1])} TCT · maybe protected until ${tct(ev[1] + PROTECT)} TCT</span>`
      : base === null ? '' : base > 0 ? `<span class="warn">Lost ${base === 1 ? 'a fight' : `${base} fights`} since yesterday 00:00 TCT · maybe protected</span>` : '<span class="ok">No fights lost since yesterday 00:00 TCT</span>';
    const mine = mugByMe(scanId);
    const mineLine = mine ? `<span class="bad">You mugged them ${ago(mine)} · protected until ${tct(mine + PROTECT)} TCT</span>` : '';
    const hurt = hurtNow(p, now);
    const hurtLine = hurt ? `<span class="warn">${esc(hurt.why)} · ${hurt.est ? 'fight ~' : 'seen '}${ago(hurt.at)} · maybe protected until ${hurt.est ? '~' : ''}${tct(hurt.at + PROTECT)} TCT</span>` : '';
    const protLine = mineLine || prot || (ev || base > 0 ? lostLine : hurtLine || lostLine) || '<span class="muted">None seen</span>';
    const j = p.scanJob;
    const job = !j ? '<span class="muted">Reading…</span>' : j.error ? '<span class="muted">Not shown</span>'
      : j.company ? `${companyHtml(j)} ${j.rating}★${j.clothing ? (j.rating >= 7 ? ' · <span class="bad">Clothing Store −75%</span>' : ' · Clothing Store') : ''}`
        : j.job ? `${esc(j.job)}${j.position ? ` (${esc(j.position)})` : ''} <span class="muted">city job</span>` : '<span class="muted">None</span>';
    const tr = scanTraderHtml(scanTrader);
    scanInner.innerHTML = `${head}
      <div class="who">${esc(p.name || `#${scanId}`)} <span class="small">Lv ${num(p.level)} [${scanId}]</span></div>
      ${p.factionId && p.factionId === ownFaction() ? `<div class="fac">${fist(16)} In your faction</div>` : ''}
      <div class="g"><span class="k">Life</span><span>${life}${st.state === 'Hospital' ? ` · <span class="bad">in hospital${st.until > now ? ` ${durTxt(st.until - now)}` : ''}</span>` : ''}</span><span class="k">Fight</span><span>${scanFightHtml()}</span><span class="k">Last action</span><span>${p.last ? `<span class="dot ${esc(p.last.status)}"></span>${esc(p.last.status)}${p.last.at ? ` · ${ago(p.last.at)} (${tct(p.last.at)} TCT)` : ''}` : '–'}</span><span class="k">Mug prot.</span><span>${protLine}</span><span class="k">Job</span><span>${job}</span><span class="k">Donator</span><span>${p.donator ? `<b>${esc(p.donator)}</b>` : 'No'}</span><span class="k">Travel</span><span>${scanTravelHtml()}</span><span class="k">Trader</span><span>${tr.score}</span>${tr.likely ? `<span class="k">Buys here</span><span>${tr.likely}</span>` : ''}${scanBuysHtml(scanTrader, p.scanJob) ? `<span class="k">Likely buys</span><span>${scanBuysHtml(scanTrader, p.scanJob)}</span>` : ''}${scanGuessHtml() ? `<span class="k">Best guess</span><span>${scanGuessHtml()}</span>` : ''}${scanTakeHtml(scanTrader, p.scanJob) ? `<span class="k">Mug potential</span><span>${scanTakeHtml(scanTrader, p.scanJob)}</span>` : ''}${scanShopHtml(scanTrader) ? `<span class="k">Shop</span><span>${scanShopHtml(scanTrader)}</span>` : ''}${scanFaction && scanFaction.id === scanId ? `<span class="k">Faction mugs</span><span>${factionMugsHtml(scanFaction.data)}</span>` : ''}</div>
      <div class="foot"><span data-apim>${apiMeterText()}</span> · read ${scanState.busy ? 'just now' : ago(scanState.at)}${scanState.error ? ` · <span class="bad">${esc(scanState.error)}</span>` : ''}</div>`;
  }
  // The scan card moves by its header (the user's request, 2026-12-06) and resizes like the panel.
  function placeScan() { placeBox(scanBox, cfg.scanPos, 380); }
  window.addEventListener('resize', placeScan);
  addResize(scanBox, 'scanPos', placeScan);
  (function dragScan() {
    let start = null;
    scanBox.addEventListener('pointerdown', e => {
      if (e.button > 0 || !e.target.closest('.sh') || e.target.closest('button')) return;
      const r = scanBox.getBoundingClientRect();
      start = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, x: e.clientX, y: e.clientY, moved: false };
      try { scanBox.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach it while over it */ }
    });
    scanBox.addEventListener('pointermove', e => {
      if (!start) return;
      if (!start.moved && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) < 5) return;
      start.moved = true;
      cfg.scanPos = { x: (e.clientX - start.dx) / window.innerWidth, y: (e.clientY - start.dy) / window.innerHeight, w: Math.round(start.w), h: (cfg.scanPos && cfg.scanPos.h) || 0 };
      placeScan();
    });
    const end = () => { if (start && start.moved) saveCfg(); start = null; };
    scanBox.addEventListener('pointerup', end);
    scanBox.addEventListener('pointercancel', end);
  })();
  placeScan();
  scanBox.addEventListener('click', async e => {
    const b = e.target.closest('[data-scan]');
    if (!b) return;
    if (b.dataset.scan === 'close') { scanClosed = true; renderScan(); return; }
    if (b.dataset.scan === 'again') { scanProfile(true); return; }
    cfg.scan = !cfg.scan;
    saveCfg();
    renderScan();
    if (cfg.scan) scanProfile();
  });

  // ---- Your own mugs (the user's request, 2026-12-06) ----
  // Who you've mugged in the last 12 hours (their protection), from your own attack log
  // (/v2/user/attacks, needs a Limited key), every 2 minutes while you're abroad or on the People page.
  let mugsBusy = false;
  // A company's name, linked to its Torn page (jobs read by older versions have no company id: plain text).
  const companyHtml = j => (j.companyId ? `<a href="https://www.torn.com/joblist.php#/p=corpinfo&ID=${Number(j.companyId)}">${esc(j.company)}</a>` : esc(j.company));
  const mugByMe = id => { const mm = meta.myMugs; const t = mm && mm.ids && mm.ids[id]; return t && Date.now() - t < PROTECT ? t : 0; };
  async function myMugsTick(force = false) {
    const now = Date.now(), mm = meta.myMugs;
    if (mugsBusy || !myKey() || !canCall() || !(onPeople || myTrip())) return;
    if (!force && mm && now - mm.at < (mm.denied ? 6 * 60 * MIN : 2 * MIN)) return;
    if (!onPeople && !(await leader())) return;
    mugsBusy = true;
    try {
      const d = await torn(`/v2/user/attacks?filters=outgoing&from=${Math.floor((now - PROTECT) / SEC)}&limit=100&sort=DESC`);
      const ids = {};
      for (const a of (d && d.attacks) || []) if (a && a.result === 'Mugged' && a.defender && a.defender.id) ids[a.defender.id] = Math.max(ids[a.defender.id] || 0, (Number(a.started) || 0) * SEC);
      meta.myMugs = { at: now, ids };
    } catch (e) {
      meta.myMugs = { at: now, ids: (mm && mm.ids) || {}, denied: e.code === 16 };
    } finally {
      mugsBusy = false;
      await saveMeta();
      decoratePeople();
      render(true);
      renderScan();
    }
  }

  // ---- Share my mugs (the user's request, 2026-12-09; the same as Mentat's features/mugshare.js) ----
  // Opt-in, with Torn's API terms shown first. The server keeps who shares, so it's on or off on all your
  // devices at once. While on, the leader tab reads your outgoing attacks (your key: Limited) from where
  // the server's copy ends, and for each mug its attack log (Public: "Someone mugged X for $6,002"),
  // then sends them with where you were and what your last scan of them before the mug showed. Every 2
  // minutes during a trip or on the People page, else every 10; a backlog (the first 30 days) 10 mugs
  // at a time. Turning it off deletes your mugs from the server.
  const MUG_LINE = /\bmugged\b.*?\bfor \$([\d,]+)/i;
  const PLACE_GAP = 3 * MIN, PLACE_KEEP = 40 * DAY;
  function parseMugLog(resp, targetId) {
    const al = resp && resp.attacklog;
    if (!al) return null;
    const log = Array.isArray(al.log) ? al.log : [];
    let amt = null;
    for (const x of log) { if (!x || x.action !== 'mug') continue; const m = MUG_LINE.exec(String(x.text || '')); if (m) amt = Number(m[1].replace(/,/g, '')); }
    const sum = Array.isArray(al.summary) ? al.summary : [];
    const them = sum.find(q => q && Number(q.id) === Number(targetId)) || {};
    const us = sum.find(q => q && q !== them) || {};
    const tw = [];
    for (const x of log) { const a = x && x.attacker; const nm = a && Number(a.id) === Number(targetId) && a.item && a.item.name; if (nm && !tw.includes(nm)) tw.push(String(nm)); }
    return { amt, fight: { turns: log.length, hits: Number(us.hits) || 0, miss: Number(us.misses) || 0, dmg: Number(us.damage) || 0, thits: Number(them.hits) || 0, tmiss: Number(them.misses) || 0, tdmg: Number(them.damage) || 0, tw: tw.slice(0, 4) } };
  }
  function notePlace(log, place, now) {
    const out = (log || []).filter(e => now - e.to < PLACE_KEEP);
    const last = out[out.length - 1];
    if (!place) { if (last) last.open = false; return out; }
    if (last && last.open && last.c === place && now - last.to < 15 * MIN) last.to = now;
    else { if (last) last.open = false; out.push({ c: place, from: now, to: now, open: true }); }
    return out.slice(-200);
  }
  function placeAt(log, ms) {
    for (let i = (log || []).length - 1; i >= 0; i--) { const e = log[i]; if (ms >= e.from - PLACE_GAP && ms <= e.to + PLACE_GAP) return e.c; }
    return '';
  }
  function noteSnap(p, snap, now) { p.snaps = (p.snaps || []).filter(q => now - q.at < DAY).concat(snap).slice(-4); }
  function snapBefore(p, ms) { const l = (p && p.snaps) || []; for (let i = l.length - 1; i >= 0; i--) if (l[i].at <= ms + 60 * SEC) return l[i]; return null; }
  function mugRecord(a, parsed, { country = '', loot = 0, plunder = 0, pre = null } = {}) {
    const d = a.defender || {}, f = d.faction || null, mod = a.modifiers || {};
    const fhe = Array.isArray(a.finishing_hit_effects) ? a.finishing_hit_effects : [];
    const pl = fhe.find(e => e && e.name === 'plunder'); // the Plunder actually used, else your setting
    return {
      id: a.id, code: a.code, at: a.started, end: a.ended,
      t: d.id, tn: d.name || '', tl: d.level || 0, tf: f ? f.id : 0, tfn: f ? f.name : '',
      amt: parsed ? parsed.amt : null, resp: Number(a.respect_gain) || 0,
      st: !!a.is_stealthed, ff: mod.fair_fight ?? null, ovs: mod.overseas ?? null, ch: Number(a.chain) || 0,
      fx: fhe.map(e => (e && e.name ? `${e.name}:${Number(e.value) || 0}` : String(e || ''))).filter(Boolean),
      c: country || '', fight: parsed ? parsed.fight : null,
      mult: { loot: loot || 0, plu: pl ? Number(pl.value) || 0 : plunder || 0 }, pre,
    };
  }
  // What a scan showed, kept a day: the one before a mug goes with it.
  function noteScanSnap(id, p) {
    const now = Date.now(), t = myTrip(), country = t ? t.country : '';
    const cash = country ? cashEstimate(id, country) : null;
    const fx = ffsStats[id], tr = travelOf(p), j = p.scanJob && !p.scanJob.error ? p.scanJob : null;
    noteSnap(p, {
      at: now, life: p.life || null, state: (p.status && p.status.state) || '',
      job: j ? (j.company ? { co: j.company, r: j.rating || 0, cl: !!j.clothing } : { city: j.job || 'none' }) : null,
      don: p.donator || '', trips: tr ? tr.trips : null, here: tr && country ? Number(tr.per[country]) || 0 : null,
      ff: fx && fx.ff !== undefined ? fx.ff : null, bs: fx && fx.bs ? fx.bs : null, last: p.last ? p.last.status : '',
      cash: cash ? { k: cash.kind, item: cash.item, amt: cash.amt, conf: cash.conf } : null,
    }, now);
  }
  let shareMe = null, shareMeAt = 0, shareErr = '', shareMsg = '', shareBusy = false, shareOffArmed = false;
  async function loadShareMe() {
    shareMeAt = Date.now(); // also when the server can't be reached: asked again in 10 minutes
    const r = await server('GET', 'mugger/mugs/me', null, session);
    if (r.status === 200 && r.json) { shareMe = r.json; shareErr = ''; } else if (r.status === 404) { shareMe = null; shareErr = 'Your Mentat server needs an update for mug sharing.'; }
  }
  async function setShare(on) {
    try {
      const r = await server('POST', 'mugger/mugs/share', { on }, session);
      if (r.status === 200 && r.json) { shareMe = r.json; shareMeAt = Date.now(); shareErr = ''; shareMsg = on ? 'On: your mugs go to the faction from now on.' : 'Off: your mugs were deleted from the server.'; meta.shareNext = 0; await saveMeta(); }
      else shareMsg = (r.json && r.json.error) || `The Mentat server said ${r.status}.`;
    } catch (e) { shareMsg = "Couldn't reach the Mentat server."; }
  }
  async function shareTick() {
    if (shareBusy || !session || !myKey()) return;
    const now = Date.now();
    shareBusy = true;
    try {
      if (!shareMe || now - shareMeAt > 10 * MIN) await loadShareMe();
      if (!shareMe || !shareMe.on || now < (meta.shareNext || 0) || !canCall() || !(await leader())) return;
      const was = Number(shareMe.seen) || 0;
      const d = await torn(`/v2/user/attacks?filters=outgoing&from=${was + 1}&limit=100&sort=ASC`);
      const list = ((d && d.attacks) || []).filter(a => a && a.started).sort((a, b) => a.started - b.started);
      const out = [];
      let seen = was, stopped = false, logs = 0;
      for (const a of list) {
        if (a.result === 'Mugged' && a.defender && a.defender.id) {
          if (logs >= 10 || !canCall()) { stopped = true; break; }
          let parsed = null;
          try { logs++; parsed = parseMugLog(await torn(`/v2/torn/attacklog?log=${encodeURIComponent(a.code)}&sort=DESC`), a.defender.id); }
          catch (e) { if (e.kind !== 'soft') { stopped = true; break; } } // Torn didn't show it: sent without the amount
          const ms = a.started * SEC;
          out.push(mugRecord(a, parsed, { country: placeAt(meta.tripLog, ms), loot: looting(), plunder: Number(cfg.plunder) || 0, pre: snapBefore(players[a.defender.id], ms) }));
        }
        seen = Math.max(seen, a.started);
      }
      if (out.length || seen > was) {
        const r = await server('POST', 'mugger/mugs', { mugs: out, seen }, session);
        if (r.status === 200 && r.json) { shareMe = r.json; shareMeAt = Date.now(); shareErr = ''; }
        else if (r.status === 403) { shareMe = { ...shareMe, on: false }; return; }
        else { shareErr = (r.json && r.json.error) || "Couldn't reach the Mentat server."; meta.shareNext = now + 5 * MIN; return; }
      }
      meta.shareNext = Date.now() + (stopped || list.length >= 100 ? 20 * SEC : onPeople || myTrip() ? 2 * MIN : 10 * MIN);
    } catch (e) {
      shareErr = e.kind === 'soft' ? 'Sharing your mugs needs a Limited key.' : e.message || 'Torn error';
      meta.shareNext = now + (e.kind === 'soft' ? 6 * 60 * MIN : 5 * MIN);
    } finally {
      shareBusy = false;
      saveMeta();
    }
  }
  const MUG_TOS = [
    ['Data Storage', "Kept on your faction's Mentat server; deleted at once if you turn sharing off"],
    ['Data Sharing', "Faction (members signed in to your faction's Mentat server)"],
    ['Purpose of Use', 'Public community tools: faction mug data (who carries cash, where and when)'],
    ['Key Storage & Sharing', "Not stored or shared by the server. Torn PDA: PDA's key. Browser: the key you signed in with, kept only on this device and sent only to Torn."],
    ['Key Access Level', 'Limited (attacks; attack logs need only Public)'],
  ];
  function shareHtml() {
    const msg = shareMsg ? `<p class="small">${esc(shareMsg)}</p>` : '';
    const err = shareErr ? `<p class="err">${esc(shareErr)}</p>` : '';
    if (!shareMe) return `${err || '<p class="small muted">Checking…</p>'}${msg}`;
    if (shareMe.on) return `<p>On: ${num(shareMe.n)} shared${shareMe.sum ? ` · ${money(shareMe.sum)}` : ''}. <button class="btn" data-act="shareoff">Turn off</button></p><p class="small" style="margin:0">Turning off deletes your mugs from the server.</p>${err}${msg}`;
    return `<p class="small" style="margin:0 0 6px">Sends your mugs to your faction's Mentat server: who, where, how much, the fight, and what Mugger knew about them before. Includes your last 30 days.</p>
      <table class="tos" aria-label="Torn API terms for sharing your mugs">${MUG_TOS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>
      <label class="chk"><input type="checkbox" id="shareack"> <span>I agree to share my mugs with my faction as described above.</span></label>
      <div class="join"><button class="btn primary" data-act="shareon">Share my mugs</button></div>${err}${msg}`;
  }
  // Their mugs by the faction on the scan card: how many, the last, the best, and the cash on hand the
  // mugs imply (median).
  function factionMugsHtml(fm) {
    if (!fm || !fm.n) return '<span class="muted">None shared</span>';
    const l = fm.list[0];
    const tip = fm.list.map(m => `${tct(m.at * SEC)} ${new Date(m.at * SEC).toISOString().slice(5, 10)} · ${m.amt === null ? '?' : money(m.amt)}${m.c ? ` · ${m.c}` : ''} · ${m.by}`).join('\n');
    return `<span title="${esc(tip)}">${num(fm.n)}× · last <b>${l.amt === null ? '?' : money(l.amt)}</b> ${ago(l.at * SEC)}${l.c ? ` (${esc(l.c)})` : ''}${fm.n > 1 ? ` · best ${money(fm.max)}` : ''}</span>${fm.cashMed ? ` · <span class="muted" title="Cash on hand the mugs imply (median)">cash ~${money(fm.cashMed)}</span>` : ''}`;
  }

  // ---- API calls this minute (the user's request, 2026-12-06) ----
  // Mugger's own Torn calls in the last minute against its limit (Settings); Torn allows 100 a minute
  // per player across all their keys and tools.
  function apiMeterText() {
    const n = calls.filter(t => Date.now() - t < MIN).length;
    return `API ${n}/${cfg.rate} this minute${n >= cfg.rate ? ' (at the limit)' : n >= cfg.rate * 0.8 ? ' (near the limit)' : ''}`;
  }
  function updateApiMeter() {
    const t = apiMeterText();
    const el = $('apim');
    if (el && el.textContent !== t) { el.textContent = t; el.title = "Mugger's Torn calls in the last minute / limit (Settings)"; }
    const c = scanBox.querySelector('[data-apim]');
    if (c && c.textContent !== t) c.textContent = t;
  }

  // ---- People page buttons (the user's request, 2026-12-06: the rule changed for this page only) ----
  // On Torn's abroad People list (index.php?page=people), each player row gets a "Scan" button (shows
  // them in the Mugger card here), an Attack link (opens the attack page) and, if you mugged them in the
  // last 12 hours, a mark. Rows are found by their profile links; nothing else on the page is read or
  // changed, and nothing is clicked or sent for you.
  // Torn's advanced search results too (page.php?sid=UserList; the user's request, 2026-12-27). The
  // people there can be anywhere, so what's about your country is left out: likely cash, how likely they
  // are to buy there and the restock note.
  const onSearch = /^\/page\.php$/i.test(location.pathname) && /[?&]sid=UserList\b/i.test(location.search);
  const onPeople = onSearch || (/^\/index\.php$/i.test(location.pathname) && /[?&]page=people\b/i.test(location.search));
  const PEOPLE_MARK = 'data-mentat-mug';
  // Where the buttons and pills go (the user's report, 2026-12-07: on a phone they ran over Torn's
  // status and level): beside the name on a wide row; on a narrow one, a line of their own at the
  // bottom of the player's row. Table rows keep them beside the name.
  const INLINE_CSS = 'display:inline-flex;gap:4px;align-items:center;margin-left:6px;vertical-align:middle;white-space:nowrap;';
  const LINE_CSS = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;width:100%;flex-basis:100%;box-sizing:border-box;padding:4px 6px;clear:both;';
  function placeRowBox(row, a, box) {
    const narrow = row.tagName !== 'TR' && (onSearch || row.getBoundingClientRect().width < 640); // search rows are full of icons
    const want = narrow ? 'line' : 'inline';
    if (box.dataset.place === want && (narrow ? box.parentElement === row && box === row.lastElementChild : box.previousElementSibling === a)) return;
    box.dataset.place = want;
    box.style.cssText = narrow ? LINE_CSS : INLINE_CSS;
    if (narrow) row.appendChild(box);
    else a.insertAdjacentElement('afterend', box);
  }
  const PB = 'font:600 11px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;padding:0 6px;border-radius:5px;cursor:pointer;text-decoration:none;';
  // A layout report (test copies only: the build turns it on): the People list's tags, classes, sizes and
  // where Mentat's bar and buttons ended up. No names, text or links, only lengths of text.
  const LAYOUT_REPORT = false;
  function layoutReport() {
    const d = el => (el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.classList && el.classList.length ? `.${[...el.classList].slice(0, 4).join('.')}` : ''}` : '-');
    const cs = el => { const st = getComputedStyle(el); const r = el.getBoundingClientRect(); return `${st.display}/${st.position}${st.overflow !== 'visible' ? `/ov:${st.overflow}` : ''}${st.flexDirection && st.display.includes('flex') ? `/${st.flexDirection}/${st.flexWrap}` : ''} ${Math.round(r.width)}x${Math.round(r.height)}`; };
    const out = [`window ${innerWidth}x${innerHeight} · Mugger ${typeof GM_info !== 'undefined' && GM_info.script ? GM_info.script.version : '?'} · PDA ${isPda}`];
    const groups = peopleRows();
    out.push(`groups: ${groups.map(g => g.length).join(',') || 'none'}`);
    const g = groups[0];
    if (g) {
      const row = g[0][0];
      const chain = [];
      for (let up = row, i = 0; up && i < 8; i++, up = up.parentElement) chain.push(`${d(up)} ${cs(up)}`);
      out.push(`row and up: ${chain.join(' < ')}`);
      out.push('row:');
      const outline = (el, depth, pre) => {
        if (depth > 4) return;
        for (const c of el.children) {
          if (c.hasAttribute(PEOPLE_MARK)) { out.push(`${pre}[Mentat box] ${cs(c)}`); continue; }
          out.push(`${pre}${d(c)} ${cs(c)}${c.children.length ? '' : ` text:${(c.textContent || '').trim().length}`}`);
          outline(c, depth + 1, `${pre}  `);
        }
      };
      outline(row, 0, '  ');
      const path = [];
      for (let x = g[0][1].a; x && x !== row; x = x.parentElement) path.push(d(x));
      out.push(`profile link in: ${path.join(' < ')}`);
      out.push(`next rows: ${g.slice(1, 3).map(x => d(x[0])).join(', ')}`);
    }
    const bar = document.querySelector('[data-mentat-bar]');
    out.push(`bar: ${bar ? `${cs(bar)} in ${d(bar.parentElement)}, before ${d(bar.nextElementSibling)}, after ${d(bar.previousElementSibling)}, shown ${!!bar.offsetParent}` : 'none'}`);
    return out.join('\n');
  }
  function peopleRows() {
    const seen = new Map();
    for (const a of document.querySelectorAll('a[href*="profiles.php?XID="]')) {
      if (a.closest(`[${PEOPLE_MARK}]`)) continue;
      const m = /XID=(\d+)/.exec(a.getAttribute('href') || '');
      const row = a.closest('tr') || a.closest('li');
      if (!m || !row || seen.has(row)) continue;
      seen.set(row, { id: Number(m[1]), a });
    }
    // Only lists: rows that share a parent with another row (leaves single links elsewhere alone).
    const byParent = new Map();
    for (const [row, x] of seen) { const k = row.parentElement; if (!byParent.has(k)) byParent.set(k, []); byParent.get(k).push([row, x]); }
    return [...byParent.values()].filter(g => g.length >= 2);
  }
  // Each row's trader score and how likely they are to buy costly items here (the user's request,
  // 2026-12-06): from the Mentat server's market database in one request for the page, no Torn calls.
  let peopleInfo = { country: null, players: {}, asked: new Set(), done: new Set() };
  let peopleInfoTimer = 0;
  function wantPeopleInfo(ids) {
    const trip = onSearch ? null : myTrip();
    const country = trip ? trip.country : '';
    if (peopleInfo.country !== country || peopleInfo.min !== cfg.min) peopleInfo = { country, min: cfg.min, players: {}, asked: new Set(), done: new Set(), cash: null, cashAt: 0 };
    const need = ids.filter(id => !peopleInfo.asked.has(id));
    // New players, or the country's cash item and its shop every 2 minutes (no ids: just that).
    if ((!need.length && (onSearch || Date.now() - (peopleInfo.cashAt || 0) < 2 * MIN)) || peopleInfoTimer) return;
    peopleInfo.cashAt = Date.now();
    peopleInfoTimer = setTimeout(async () => {
      peopleInfoTimer = 0;
      const batch = need.slice(0, 150);
      batch.forEach(id => peopleInfo.asked.add(id));
      try {
        const r = await server('GET', `mugger/players?ids=${batch.join(',')}&country=${encodeURIComponent(country)}&min=${cfg.min}`, null, session);
        if (r.status === 200 && r.json && r.json.players) { Object.assign(peopleInfo.players, r.json.players); batch.forEach(id => peopleInfo.done.add(id)); peopleInfo.cash = r.json.cash || null; }
        else batch.forEach(id => peopleInfo.asked.delete(id)); // try again on the next change
      } catch (e) { batch.forEach(id => peopleInfo.asked.delete(id)); }
      // FFScouter's estimates for the page (your FFScouter key, up to 205 a request; every 6 hours).
      const ffNeed = ffs.on && ffsKey && Date.now() >= ffsPausedUntil ? batch.filter(id => !(ffsStats[id] && Date.now() - ffsStats[id].at < 6 * 60 * MIN)).slice(0, 205) : [];
      if (ffNeed.length) {
        try {
          const data = await ffsCall('get-stats', { key: ffsKey, targets: ffNeed.join(',') });
          for (const x of data || []) ffsStats[x.player_id] = { ff: x.fair_fight ?? null, bs: x.bs_estimate ?? null, bsHuman: x.bs_estimate_human || '', at: Date.now(), trip: 'people' };
          for (const id of ffNeed) if (!ffsStats[id]) ffsStats[id] = { ff: null, bs: null, at: Date.now(), trip: 'people' };
          await store.set('ffsStats', ffsStats);
        } catch (e) { if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`); }
      }
      decoratePeople();
    }, 400);
  }
  // FFScouter's estimated stats on a row, coloured as on the war board (the user's request, 2026-12-06).
  function statsPill(id) {
    const x = ffs.on ? ffsStats[id] : null;
    if (!x || !x.bs) return '';
    const ff = x.ff === null || x.ff === undefined ? null : Number(x.ff);
    const b = estBand(x.bs);
    const tip = `${x.bsHuman || num(x.bs)} est.${b ? ` · ${pctOf(b.r)} of yours` : ''}${ff !== null ? ` · FF ${ff.toFixed(2)}` : ''}`;
    return `<span title="${esc(tip)}" style="${PB}cursor:default;background:#2c2924;color:${b ? EST_COLOUR[b.key] : '#cfd3d8'};${b && b.key === 'w' ? 'font-weight:700;' : ''}border:1px solid #6b6052;">${esc(x.bsHuman || num(x.bs))}</span>`;
  }
  // Your faction (the user's request, 2026-12-08): its members get a warning on the scan card and their rows.
  function ownFaction() { return Number(me && (me.factionId ?? (me.faction && me.faction.id))) || 0; }
  // Torn's own Faction icon (its side menu's fist), so faction-mates are marked as in the game.
  function fist(h) { return `<svg viewBox="0 0 13 17" width="${Math.round(h * 13 / 17)}" height="${h}" fill="currentColor" aria-hidden="true" style="vertical-align:-2px"><path d="M2.9,3,5,4,6.17.66,4.68,0ZM7,5,8.77,1.73,6.87.92,6.05,4.16ZM9.51,6.21l1.57-3L9.37,2.35,8.27,6.21Zm1.25,1.18,1.71-1.51-.62-1.72L10.06,7ZM3.68,17h6V12a6.52,6.52,0,0,0,1.57-3.5l-1.75.07L7,7.39V8.57H5.77L8.26,9.74,7,13.27,6.41,10.4,2.47,7.92V7.26l3.3.13L7,6.21,2.24,4.11,0,7.52l3.68,4.56Z"/></svg>`; }
  // Their faction from the row's own faction link (the People page shows it), else what a scan found.
  const rowFaction = row => { const fa = row.querySelector('a[href*="factions.php"][href*="ID="]'); const m = fa && /[?&]ID=(\d+)/i.exec(fa.getAttribute('href') || ''); return m ? Number(m[1]) : 0; };
  const sameFaction = (id, row) => { const own = ownFaction(); return !!own && (rowFaction(row) === own || !!(players[id] && players[id].factionId === own)); };
  const LEVEL = { high: ['H', '#9fde8e', 'High'], medium: ['M', '#ffcf8f', 'Medium'], low: ['L', '#ff8a84', 'Low'] };
  function traderPill(id) {
    const t = peopleInfo.players[id];
    // Always shown (the user, 2026-12-06): N/A when the market database doesn't know them.
    if (!t) return `<span title="${peopleInfo.done.has(id) ? 'Not in the market database' : 'Reading the market database…'}" style="${PB}cursor:default;background:#2c2924;color:#a99d8c;border:1px solid #6b6052;">${peopleInfo.done.has(id) ? 'N/A' : '…'}</span>`;
    const l = t.likely, lv = l && LEVEL[l.level];
    const score = t.here !== null && t.here !== undefined ? t.here : t.all;
    const tip = `Trader score ${score}${l ? ` for ${l.country}` : ''} (${t.all} overall)${lv ? `; buys here: ${lv[2]}${l.restocked30 ? `, restocked ${l.restocked30} in 30 days` : ''}${l.items && l.items.length ? ` (${l.items.join(', ')})` : ''}` : ''}`;
    return `<span title="${esc(tip)}" style="${PB}cursor:default;background:#2c2924;color:#f6f1e9;border:1px solid #6b6052;">${score}${lv ? ` <b style="color:${lv[1]}">${lv[0]}</b>` : ''}</span>`;
  }
  // Sort and filter the list (the user's request, 2026-12-06): a small bar above it. Sorting moves Torn's
  // rows; hiding sets them out of view; "Torn's order" puts them back as they first came.
  const P_SORTS = [['torn', "Torn's order"], ['cash', 'Likely carrying cash'], ['score', 'Trader score'], ['buys', 'Buys here'], ['stats', 'Weakest first']];
  const P_SHOWS = [['all', 'Everyone'], ['cash', 'Likely carrying cash'], ['known', 'Known traders'], ['hm', 'High or Medium'], ['high', 'High only']];
  // On the search page: only the choices that don't depend on your country.
  const pChoices = l => (onSearch ? l.filter(([v]) => !['cash', 'buys', 'hm', 'high'].includes(v)) : l);
  const pSort = () => (pChoices(P_SORTS).some(([v]) => v === cfg.pSort) ? cfg.pSort : 'torn');
  const pShow = () => (pChoices(P_SHOWS).some(([v]) => v === cfg.pShow) ? cfg.pShow : 'all');
  const LV_RANK = { high: 3, medium: 2, low: 1 };
  // "Stats below" (the user's request, 2026-12-08): 500k, 2.5m, 1b or a plain number; blank = off.
  const parseBs = v => { const m = /^\s*([\d.,]+)\s*([kmbt]?)\s*$/i.exec(String(v || '')); const n = m ? parseFloat(m[1].replace(/,/g, '')) * { '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2].toLowerCase()] : 0; return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const shortBs = n => (!n ? '' : n >= 1e12 ? `${+(n / 1e12).toFixed(2)}t` : n >= 1e9 ? `${+(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(2)}k` : String(n));
  let peopleSeq = 0;
  function rowFacts(id) {
    const t = peopleInfo.players[id];
    return { known: !!t, score: t ? (t.here !== null && t.here !== undefined ? t.here : t.all) : -1, lv: t && t.likely ? LV_RANK[t.likely.level] || 0 : 0, bs: (ffsStats[id] && ffsStats[id].bs) || Infinity, mugged: !!mugByMe(id) || sureProt(id), ...(c => ({ cash: c ? c.amt * (c.conf || 0) : 0, likelyCash: !!c && (c.conf || 0) >= 0.3 }))(rowCash(id)) }; // mugged by you, or a scan saw them "Mugged by" (the user, 2026-12-06)
  }
  function peopleBar(group) {
    const parent = group[0][0].parentElement;
    const host = parent.tagName === 'TBODY' && parent.closest('table') ? parent.closest('table') : parent;
    let bar = host.previousElementSibling;
    if (!bar || !bar.hasAttribute('data-mentat-bar')) {
      bar = document.createElement('div');
      bar.setAttribute('data-mentat-bar', '1');
      bar.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0;padding:5px 8px;border-radius:6px;background:#1e1c19;color:#f6f1e9;font:12px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;';
      const sel = 'background:#15130f;color:#f6f1e9;border:1px solid #6b6052;border-radius:5px;padding:2px 4px;font:inherit;';
      bar.innerHTML = `<b style="color:#e9cf9f">Mugger</b><label>Sort <select data-mentat-psort style="${sel}">${pChoices(P_SORTS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
        + `<label>Show <select data-mentat-pshow style="${sel}">${pChoices(P_SHOWS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
        + `<label title="FFScouter estimate. Players without one are hidden.">Stats below <input data-mentat-pmaxbs placeholder="any" inputmode="decimal" style="${sel}width:60px"></label>`
        + `<label title="Hides who you mugged and anyone marked Mug prot."><input type="checkbox" data-mentat-phide style="vertical-align:-2px"> Hide mugged &amp; protected</label><span data-mentat-pcount style="color:#c4b8a8"></span><span data-mentat-pnote style="flex-basis:100%;color:#e9cf9f"></span>`;
      host.insertAdjacentElement('beforebegin', bar);
    }
    bar.querySelector('[data-mentat-psort]').value = pSort();
    bar.querySelector('[data-mentat-pshow]').value = pShow();
    const mb = bar.querySelector('[data-mentat-pmaxbs]');
    if (document.activeElement !== mb && mb.value !== shortBs(cfg.pMaxBs)) mb.value = shortBs(cfg.pMaxBs);
    bar.querySelector('[data-mentat-phide]').checked = !!cfg.pHideMugged;
    // The best guess's item: sold out and waited for, else the main cash item. Anyone here to buy it
    // waits holding the cash (buying abroad is paid from cash on hand; the user's request, 2026-12-07).
    const nb = bar.querySelector('[data-mentat-pnote]');
    const ci = guessItem(peopleInfo.cash);
    const sh = ci && ci.shop;
    const amt = ci ? ci.cost * 28 : 0;
    const txt = !ci ? '' : sh && sh.stock === 0
      ? `${ci.name} sold out${sh.soldOutSince ? ` since ${tct(sh.soldOutSince)}` : ''}${sh.next ? ` · restock ~${tct(sh.next)} TCT` : ''} · ${moneyS(amt)} a load`
      : `${ci.name} in stock${sh && sh.stock ? ` (${num(sh.stock)})` : ''}${sh && sh.next ? ` · restock ~${tct(sh.next)} TCT` : ''}`;
    const tip = !ci ? '' : ci.waiting ? `Waited for: ~${ci.rush} bought in the 10 min after a restock · 28 × ${moneyS(ci.cost)}` : `Main buy here (${Math.round(ci.share * 100)}% of shop sales) · 28 × ${moneyS(ci.cost)}`;
    if (nb.textContent !== txt) { nb.textContent = txt; nb.title = tip; }
    nb.style.display = txt ? '' : 'none';
    return bar;
  }
  function arrangePeople(group) {
    const parent = group[0][0].parentElement;
    for (const [row] of group) if (!row.hasAttribute('data-mentat-i')) row.setAttribute('data-mentat-i', String(peopleSeq++));
    const bar = peopleBar(group);
    const show = pShow();
    let shown = 0;
    for (const [row, { id }] of group) {
      const f = rowFacts(id);
      const ok = (show === 'all' || (show === 'cash' && f.likelyCash) || (show === 'known' && f.known) || (show === 'hm' && f.lv >= 2) || (show === 'high' && f.lv >= 3)) && !(cfg.pHideMugged && f.mugged) && !(cfg.pMaxBs && !(f.bs < cfg.pMaxBs));
      if (ok) shown++;
      const want = ok ? '' : 'none';
      if (row.style.display !== want) row.style.display = want;
    }
    const c = bar.querySelector('[data-mentat-pcount]');
    const ct = shown < group.length ? `${shown} of ${group.length}` : `${group.length}`;
    if (c.textContent !== ct) c.textContent = ct;
    const torn = x => Number(x[0].getAttribute('data-mentat-i'));
    const by = {
      cash: (a, b) => rowFacts(b[1].id).cash - rowFacts(a[1].id).cash,
      score: (a, b) => rowFacts(b[1].id).score - rowFacts(a[1].id).score,
      buys: (a, b) => (rowFacts(b[1].id).lv - rowFacts(a[1].id).lv) || (rowFacts(b[1].id).score - rowFacts(a[1].id).score),
      stats: (a, b) => rowFacts(a[1].id).bs - rowFacts(b[1].id).bs,
    }[pSort()];
    const sorted = group.slice().sort((a, b) => (by ? by(a, b) : 0) || torn(a) - torn(b));
    const cur = [...parent.children].filter(el => group.some(x => x[0] === el));
    if (sorted.every((x, i) => x[0] === cur[i])) return;
    const after = cur[cur.length - 1].nextSibling;
    for (const [row] of sorted) parent.insertBefore(row, after);
  }
  document.addEventListener('change', e => {
    const t = e.target;
    if (!t || !t.closest || !t.closest('[data-mentat-bar]')) return;
    if (t.hasAttribute('data-mentat-psort')) cfg.pSort = t.value;
    else if (t.hasAttribute('data-mentat-pshow')) cfg.pShow = t.value;
    else if (t.hasAttribute('data-mentat-phide')) cfg.pHideMugged = t.checked;
    else if (t.hasAttribute('data-mentat-pmaxbs')) { cfg.pMaxBs = parseBs(t.value); t.value = shortBs(cfg.pMaxBs); }
    else return;
    saveCfg();
    decoratePeople();
  }, true);
  function decoratePeople() {
    if (!onPeople || !session || !HUB.on) return;
    const groups = peopleRows();
    const rowsNow = groups.flat();
    wantPeopleInfo(rowsNow.map(([, x]) => x.id));
    for (const [row, { id, a }] of rowsNow) {
      let box = row.querySelector(`[${PEOPLE_MARK}]`);
      if (!box) {
        box = document.createElement('span');
        box.setAttribute(PEOPLE_MARK, String(id));
      }
      placeRowBox(row, a, box);
      const mm = mugByMe(id);
      const t = peopleInfo.players[id];
      const fx = ffsStats[id];
      const marks = markPills(id, mm);
      // Likely cash: a load of what they buy here (their record), or a best guess ("?").
      const rc = rowCash(id);
      const cashPill = rc ? `<span title="${esc(cashTip(rc))}" style="${PB}cursor:default;background:#2c2924;color:${rc.kind === 'guess' ? '#ffcf8f' : '#9fde8e'};border:1px ${rc.kind === 'guess' ? 'dashed' : 'solid'} #6b6052;">${moneyS(rc.amt)}${rc.kind === 'guess' ? '?' : ''}</span>` : '';
      const sf = sameFaction(id, row);
      const key = `${id}|${mm}|${sf}|${scanId === id}|${t ? `${t.here}/${t.all}/${t.likely ? t.likely.level : ''}` : peopleInfo.done.has(id) ? 'na' : ''}|${fx ? `${fx.bs}/${fx.ff}/${meta.me && meta.me.total}` : ''}|${marks}|${cashPill}`;
      if (box.dataset.k === key) continue;
      box.dataset.k = key;
      box.innerHTML = (sf ? `<span title="In your faction" style="${PB}cursor:default;background:#c4302b;color:#fff;border:1px solid #ff8a84;">${fist(12)} Your faction</span>` : '')
        + `<button type="button" data-mentat-pick="${id}" title="Show in the Mugger card" style="${PB}background:${scanId === id ? '#9a6a1f' : '#2c2924'};color:#f6f1e9;border:1px solid #c99a4a;">Scan</button>`
        + `<a href="https://www.torn.com/page.php?sid=attack&user2ID=${id}" title="Open the attack page" style="${PB}background:#7a2a24;color:#fff;border:1px solid #c4554e;">Attack</a>`
        + statsPill(id)
        + traderPill(id)
        + cashPill
        + marks
        + (mm ? `<span title="You mugged them ${ago(mm)}: protected until ${tct(mm + PROTECT)} TCT" style="${PB}cursor:default;background:#45201d;color:#ff9d96;border:1px solid #c4554e;">✓ mugged</span>` : '');
    }
    for (const g of groups) arrangePeople(g);
  }
  function pickScan(id) {
    scanId = id;
    scanClosed = false;
    scanState = null;
    scanTrader = undefined;
    decoratePeople();
    renderScan();
    scanProfile();
  }
  if (onPeople) {
    // The list arrives and changes after the page loads: look again shortly after any change.
    let t = 0;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(decoratePeople, 300); }).observe(document.body, { childList: true, subtree: true });
    if (LAYOUT_REPORT) {
      $('lrep').innerHTML = '<button class="btn" data-act="layout">Layout report</button>';
      // Also a button on the page itself (the user couldn't find the panel's, 2026-12-07).
      const fl = document.createElement('div');
      fl.style.cssText = 'position:fixed;left:8px;top:120px;z-index:2147483000;max-width:calc(100vw - 16px);font:13px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;';
      fl.innerHTML = '<button type="button" style="padding:6px 10px;border-radius:6px;border:1px solid #c99a4a;background:#2c2924;color:#f6f1e9;font:inherit;">Mentat layout report</button>';
      root.appendChild(fl);
      fl.firstElementChild.addEventListener('click', async () => {
        const t = layoutReport();
        fl.innerHTML = '<div style="background:#1e1c19;color:#f6f1e9;border:1px solid #c99a4a;border-radius:8px;padding:8px;width:min(92vw,520px)"><div>Copy all of this and paste it to Mentat\'s maker:</div><textarea readonly style="width:100%;height:220px;font:11px monospace;margin:6px 0"></textarea><button type="button" data-x style="padding:4px 10px">Close</button> <span data-msg></span></div>';
        const ta = fl.querySelector('textarea');
        ta.value = t;
        ta.focus(); ta.select();
        try { await navigator.clipboard.writeText(t); fl.querySelector('[data-msg]').textContent = 'Copied.'; } catch (err) { fl.querySelector('[data-msg]').textContent = 'Selected: press and hold, then Copy.'; }
        fl.querySelector('[data-x]').addEventListener('click', () => fl.remove());
      });
    }
    // The country's cash item and its shop (the bar's note): looked at again every minute.
    setInterval(() => { if (!document.hidden) decoratePeople(); }, 60 * SEC);
    // A tap on a Scan button: only ours, and it goes no further (Torn's row doesn't see it).
    document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-mentat-pick]');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      pickScan(Number(b.dataset.mentatPick));
    }, true);
  }

  function start() {
    setInterval(() => {
      if (document.hidden || !session) return;
      follow();
      updateTick();
      meTick();
      mineTick();
      tripTick();
      watchTick();
      ffsTick();
      myMugsTick();
      shareTick();
      updateApiMeter();
    }, 1500);
    setInterval(() => renderFab(), 5000);
  }
  // Someone the server turned away isn't asked again for 12 hours (the button stays hidden).
  if (!session && Date.now() - (await store.get('refusedAt', 0)) < 12 * 3600 * SEC) { host.remove(); return; }
  if (!session) { const k = pdaKey || await mentatKey.get(); if (k) await signIn(k); } // Torn PDA's key, or the all-in-one's shared one
  start();
  if (cfg.open) togglePanel(true); else render();
  if (scanId) { renderScan(); scanProfile(); }
  if (onPeople) { decoratePeople(); myMugsTick(true); }
})();
