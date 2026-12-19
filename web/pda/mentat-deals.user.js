// ==UserScript==
// @name         Mentat Deal finder
// @namespace    mentat.example.com
// @version      1.0.10
// @description  Items listed under market value in bazaars and the item market, with alerts when any item, one item or a category hits your deal: % under value, a price, a gain, or the cheapest N% of recent prices. Same alerts as Mentat's Deal finder. For members of the faction's Mentat server. Works in Torn PDA and in browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.notification
// @connect      mentat.example.com
// @connect      api.torn.com
// @connect      weav3r.dev
// @downloadURL  https://mentat.example.com/pda/mentat-deals.user.js
// @updateURL    https://mentat.example.com/pda/mentat-deals.meta.js
// ==/UserScript==

// What it does: a button over Torn pages opens the Deal finder: items whose cheapest bazaar or item
// market price is under Torn's market value, and your deal alerts. It only displays and links: it
// never reads, changes or clicks anything on Torn's pages.
// Data:
// - Bazaar prices for every item: Weav3r (weav3r.dev, no key), every 10 minutes while the panel is
//   open or an alert is on; one item's bazaars when you open it, or when a "total gain" alert needs
//   their quantities.
// - Market values, names and categories: Torn's item list (/v2/torn/items) with YOUR key, once every
//   6 hours. Item market listings (/v2/market/{id}/itemmarket), one request per item, only when you
//   tap "Check item market" or an alert of yours asks for it (one item, or a category's most valuable
//   items, every few minutes). Your key goes only to api.torn.com (Torn PDA's key; in a browser the
//   one you sign in with, kept on this device until you sign out).
// - Your deal alerts: the Mentat server keeps them with your synced Mentat settings (the same list as
//   the Market → Deal finder tab in the app), and sends the price-history cut-offs for "cheapest N%"
//   alerts. Nothing you look at is sent to it.
// Alerts use the same tests as the app (src/main/features/deals.js): every threshold set must be met;
// one alert per rule and item, again only when the price drops further, or after 30 minutes without it.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__mentatDeals) return;
  window.__mentatDeals = true;

  const VERSION = '1.0.10';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/deals.html`;
  // In "Mentat (all tools)" updates come with that script.
  const SCRIPT_URL = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.url : `${SERVER}/pda/mentat-deals.user.js`;
  const SCRIPT_NAME = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.name : 'Mentat Deal finder';
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const SEC = 1000, MIN = 60 * SEC;
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_notification, GM, GM_info */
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
  const HUB = mentatHub({ id: 'deals', name: 'Deal finder', version: VERSION, guide: GUIDE, panel: true, order: 4 });
  if (HUB.dup || !HUB.on) return;

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`deal.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`deal.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`deal.${k}`, d)) ?? d;
        const v = localStorage.getItem(`mentat.deal.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`deal.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`deal.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`deal.${k}`, v);
        else localStorage.setItem(`mentat.deal.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  const cfg = Object.assign({ pos: null, panelPos: null, open: false, tab: 'deals', type: '*', types: null, minDisc: 10, minValue: 0, sort: 'disc', basis: 'typ', src: 'both', sound: true, vibrate: true, notify: true }, await store.get('cfg', {}));
  const saveCfg = () => store.set('cfg', cfg);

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
    try { r = await server('POST', 'login', { key, device: isPda ? 'Torn PDA Deal finder' : 'Deal finder (browser)' }); } catch (e) { signError = "Couldn't reach the Mentat server."; return false; }
    if (r.status === 200 && r.json && r.json.session) {
      session = r.json.session;
      me = { ...r.json.me, checkedAt: Date.now() };
      await store.set('session', session);
      await store.set('me', me);
      await store.set('refusedAt', 0);
      // Browsers keep the key on this device: market values and item market prices come with it (only ever sent to api.torn.com).
      if (!pdaKey) { liveKey = key; await store.set('liveKey', key); await mentatKey.set(key); }
      return true;
    }
    if (r.status === 403) await store.set('refusedAt', Date.now());
    signError = (r.json && r.json.error) || "Couldn't sign in. Try again.";
    return false;
  }
  async function signOut() {
    if (session) server('POST', 'logout', {}, session).catch(() => {});
    session = ''; me = null;
    await store.set('session', '');
    await store.set('me', null);
    if (!pdaKey) { liveKey = ''; await store.set('liveKey', ''); await mentatKey.clear(); }
    render(true);
  }
  // Signed out on the server (expired, or signed out elsewhere): sign in again with Torn PDA's key.
  async function signedOut() {
    session = '';
    await store.set('session', '');
    { const k = pdaKey || await mentatKey.get(); if (k) await signIn(k); }
  }

  // ---- Torn API with your key: at most 20 calls a minute from this script ----
  let calls = [];
  let tornPausedUntil = 0;
  let tornError = '';
  async function torn(path) {
    const key = myKey();
    if (!key) throw Object.assign(new Error('No API key'), { kind: 'nokey' });
    calls = calls.filter(t => Date.now() - t < MIN);
    if (calls.length >= 20 || Date.now() < tornPausedUntil) throw Object.assign(new Error('Waiting for Torn'), { kind: 'busy' });
    calls.push(Date.now());
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(`https://api.torn.com${path}${sep}key=${key}&comment=Mentat`);
    const d = await r.json();
    if (d && d.error) {
      const code = d.error.code;
      if (code === 2 && !pdaKey) { liveKey = ''; await store.set('liveKey', ''); mentatKey.clear(); tornError = 'Torn rejected your API key: sign out and in again.'; }
      if (code === 5) { tornPausedUntil = Date.now() + MIN; tornError = 'Torn says too many requests: pausing a minute.'; }
      if ([8, 9, 14].includes(code)) { tornPausedUntil = Date.now() + 5 * MIN; tornError = `Torn says: ${d.error.error}. Pausing 5 minutes.`; }
      throw Object.assign(new Error(d.error.error || 'Torn error'), { kind: 'torn', code });
    }
    tornError = '';
    return d;
  }

  // ---- Item list (market values): Torn, once every 6 hours ----
  // items: id -> [name, type, market value]; itemText: id -> [description, effect, requirement]
  let catalog = await store.get('catalog', null);
  let itemText = await store.get('itemText', null);
  let catalogBusy = false;
  async function catalogTick() {
    if (catalogBusy || (catalog && itemText && Date.now() - catalog.at < 6 * 3600 * SEC)) return;
    catalogBusy = true;
    try {
      const d = await torn('/v2/torn/items');
      const items = {}, text = {};
      for (const it of d.items || []) {
        if (!it.is_tradable || !it.value || !it.value.market_price) continue;
        items[it.id] = [it.name, it.type, it.value.market_price];
        const t = [plain(it.description), plain(it.effect), plain(it.requirement)];
        if (t.some(Boolean)) text[it.id] = t;
      }
      catalog = { at: Date.now(), items };
      itemText = text;
      await store.set('catalog', catalog);
      await store.set('itemText', itemText);
      dirty = true;
    } catch (e) { /* tornError says why; tried again next tick */ }
    finally { catalogBusy = false; }
  }
  // Torn's item text can carry HTML tags and entities.
  const plain = v => String(v || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
  // The wiki's search jumps straight to a page titled like the item, else lists matches.
  const wikiUrl = id => `https://wiki.torn.com/wiki/Special:Search?search=${encodeURIComponent(nameOf(id))}&go=Go`;
  const nameOf = id => (catalog && catalog.items[id] ? catalog.items[id][0] : `Item ${id}`);
  const mvOf = id => (catalog && catalog.items[id] ? catalog.items[id][2] : 0);
  const typeOf = id => (catalog && catalog.items[id] ? catalog.items[id][1] : '');

  // ---- Typical prices (the user, 2026-12-08): the median of each day's cheapest bazaar price over 90
  // days, from the Mentat server (deals/typical), every 2 hours. id -> [price, days]. ----
  let typ = await store.get('typ', null); // { at, items }
  let typBusy = false;
  async function typTick() {
    if (typBusy || (typ && Date.now() - typ.at < 2 * 3600 * SEC)) return;
    typBusy = true;
    try {
      const r = await server('GET', 'deals/typical', null, session);
      if (r.status === 200 && r.json && r.json.items) { typ = { at: Date.now(), items: r.json.items }; store.set('typ', typ); dirty = true; }
      else typ = { at: Date.now() - 1.5 * 3600 * SEC, items: typ ? typ.items : {} }; // older server: Torn's value meanwhile, ask again in 30 min
    } catch (e) { typ = { at: Date.now() - 1.5 * 3600 * SEC, items: typ ? typ.items : {} }; }
    finally { typBusy = false; }
  }
  // The value deals are measured against: the typical price, else Torn's market value (under 5 days of
  // history); basis 'mv' = Torn's. -> [value, 'typ' | 'mv'] (features/deals.js valueFor).
  function valueOf(id, basis = 'typ') {
    const t = typ && typ.items[id];
    if (basis !== 'mv' && t && t[0]) return [t[0], 'typ'];
    return [mvOf(id), 'mv'];
  }

  // ---- Bazaar prices: Weav3r (no key) ----
  const WEAV3R = 'https://weav3r.dev/api/marketplace';
  let bz = await store.get('bz', null); // { at, items: id -> [lowest, bazaars] }
  let bzBusy = false, bzError = '';
  async function bazaarTick() {
    if (bzBusy || (bz && Date.now() - bz.at < 10 * MIN)) return;
    bzBusy = true;
    try {
      const r = await xhr('GET', WEAV3R, { Accept: 'application/json' });
      const d = r.status === 200 ? parse(r.text) : null;
      if (!d) throw new Error(r.status === 429 ? 'Weav3r rate limit reached' : `Weav3r said ${r.status}`);
      const items = {};
      for (const it of d.items || []) if (it.item_id > 0 && it.lowest_price) items[it.item_id] = [it.lowest_price, it.total_bazaars || 0];
      bz = { at: Date.now(), items };
      bzError = '';
      store.set('bz', bz);
      dirty = true;
    } catch (e) { bzError = e.message || "Couldn't reach Weav3r"; bz = bz ? { ...bz, at: Date.now() - 8 * MIN } : { at: Date.now() - 8 * MIN, items: {} }; } // try again in 2 min
    finally { bzBusy = false; }
  }
  // One item's bazaars, cheapest first (kept 10 minutes).
  const bzl = new Map(); // id -> { at, listings: [{ player, name, price, quantity }], error }
  const bzlBusy = new Set();
  async function loadBazaars(id) {
    if (bzlBusy.has(id)) return;
    bzlBusy.add(id);
    render();
    try {
      const r = await xhr('GET', `${WEAV3R}/${id}`, { Accept: 'application/json' });
      const d = r.status === 200 ? parse(r.text) : null;
      if (!d) throw new Error(`Weav3r said ${r.status}`);
      const listings = (d.listings || []).map(l => ({ player: l.player_id, name: l.player_name, price: l.price, quantity: l.quantity })).sort((a, b) => a.price - b.price).slice(0, 15);
      bzl.set(id, { at: Date.now(), listings });
    } catch (e) { bzl.set(id, { at: Date.now(), listings: [], error: e.message }); }
    finally { bzlBusy.delete(id); dirty = true; render(); }
  }

  // ---- Item market: Torn, one request per item ----
  const live = new Map(); // id -> { at, lowest, listings: [{ price, amount }], error }
  const liveBusy = new Set();
  async function loadMarket(id) {
    if (liveBusy.has(id)) return;
    liveBusy.add(id);
    render();
    try {
      const d = await torn(`/v2/market/${id}/itemmarket?limit=20`);
      const m = d.itemmarket || {};
      const listings = (m.listings || []).map(l => ({ price: l.price, amount: l.amount })).sort((a, b) => a.price - b.price).slice(0, 10);
      live.set(id, { at: Date.now(), lowest: listings.length ? listings[0].price : 0, listings });
    } catch (e) { if (e.kind !== 'busy') live.set(id, { at: Date.now(), lowest: 0, listings: [], error: e.message }); }
    finally { liveBusy.delete(id); dirty = true; render(); }
  }

  // ---- Your deal alerts: kept with your Mentat settings on the server (the 'market.dealAlerts' unit) ----
  const UNIT = 'market.dealAlerts';
  const PCTS = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50];
  const DAYS = [3, 7, 14, 30];
  const BLANK = { scope: 'type', item: 0, itemText: '', type: '', minValue: 0, pct: 15, base: 'typ', price: 0, unit: 0, total: 0, hist: 0, days: 14, market: false, every: 10, urgent: false, name: '' };
  let rules = await store.get('rules', []);
  let rulesAt = 0, rulesError = '', rulesBusy = false;
  async function loadRules(force = false) {
    if (rulesBusy || (!force && Date.now() - rulesAt < 5 * MIN)) return;
    rulesBusy = true;
    try {
      const r = await server('GET', `settings?units=${UNIT}`, null, session);
      if (r.status === 401) { await signedOut(); return; }
      if (r.status !== 200 || !r.json) throw new Error((r.json && r.json.error) || `The Mentat server said ${r.status}.`);
      const u = r.json.units && r.json.units[UNIT];
      rules = u && Array.isArray(u.v) ? u.v : [];
      rulesAt = Date.now();
      rulesError = '';
      store.set('rules', rules);
      dirty = true;
    } catch (e) { rulesError = e.message || "Couldn't reach the Mentat server."; rulesAt = Date.now() - 4 * MIN; }
    finally { rulesBusy = false; render(); }
  }
  async function saveRules(next) {
    // POST: Torn PDA's script handlers only send GET and POST (the server takes POST like PUT here).
    const r = await server('POST', 'settings', { units: { [UNIT]: next } }, session);
    if (r.status === 401) { await signedOut(); throw new Error('Signed out: sign in again.'); }
    if (r.status !== 200 || !r.json) throw new Error((r.json && r.json.error) || `The Mentat server said ${r.status}.`);
    if (!r.json.revs || !r.json.revs[UNIT]) throw new Error('Your Mentat server needs an update for deal alerts.');
    rules = next;
    rulesAt = Date.now();
    store.set('rules', rules);
    dirty = true;
  }
  // Checks a rule like the app does (features/deals.js cleanRule).
  function cleanRule(r) {
    const n = (v, lo, hi) => { v = Number(v) || 0; return v < lo ? lo : v > hi ? hi : v; };
    const now = Date.now();
    const out = {
      id: typeof r.id === 'string' && /^[\w-]{1,24}$/.test(r.id) ? r.id : `d${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      on: r.on !== false, name: String(r.name || '').slice(0, 60),
      scope: ['any', 'item', 'type'].includes(r.scope) ? r.scope : 'any',
      item: Math.floor(n(r.item, 0, 1e7)), type: String(r.type || '').slice(0, 40), minValue: Math.floor(n(r.minValue, 0, 1e13)),
      pct: n(r.pct, 0, 100), price: Math.floor(n(r.price, 0, 1e13)), unit: Math.floor(n(r.unit, 0, 1e13)), total: Math.floor(n(r.total, 0, 1e14)),
      hist: PCTS.includes(Number(r.hist)) ? Number(r.hist) : 0, days: DAYS.includes(Number(r.days)) ? Number(r.days) : 14,
      market: !!r.market, every: Math.floor(n(r.every || 10, 2, 120)), urgent: !!r.urgent, base: r.base === 'mv' ? 'mv' : 'typ',
      createdAt: Number(r.createdAt) || now, updatedAt: now,
    };
    if (out.scope === 'item' && !out.item) throw new Error('Pick an item.');
    if (out.scope === 'type' && !out.type) throw new Error('Pick a category.');
    if (!(out.pct || out.price || out.unit || out.total || out.hist)) throw new Error('Set at least one threshold.');
    if (out.scope !== 'item') out.item = 0;
    if (out.scope !== 'type') out.type = '';
    return out;
  }

  // "Cheapest N%" cut-offs from the server's price history: key `${days}:${src}` -> { at, p, items }
  const cuts = new Map();
  let cutsError = '';
  async function cutsTick() {
    const need = new Set(rules.filter(r => r.on && r.hist).map(r => `${r.days}:${cfg.src}`));
    for (const k of need) {
      const c = cuts.get(k);
      if (c && Date.now() - c.at < 30 * MIN) continue;
      cuts.set(k, { at: Date.now(), p: PCTS, items: c ? c.items : {} });
      const [days, src] = k.split(':');
      try {
        const r = await server('GET', `deals/history?days=${days}&src=${src}`, null, session);
        if (r.status === 404) throw new Error('Your Mentat server needs an update for "cheapest N%" alerts.');
        if (r.status !== 200 || !r.json) throw new Error(`Price history: the Mentat server said ${r.status}.`);
        cuts.set(k, { at: Date.now(), p: r.json.p || PCTS, items: r.json.items || {} });
        cutsError = '';
        dirty = true;
      } catch (e) { cutsError = e.message; }
      return; // one a tick
    }
  }

  // ---- The tests (the same as the app's, features/deals.js) ----
  function meets(r, d) {
    if (!d.price) return false;
    if (r.price && d.price > r.price) return false;
    if ((r.pct || r.unit || r.total) && !d.mv) return false;
    if (r.pct && (1 - d.price / d.mv) * 100 < r.pct) return false;
    if (r.unit && d.mv - d.price < r.unit) return false;
    if (r.hist) { if (!d.cut) return null; if (d.price > d.cut) return false; }
    if (r.total) { if (d.total === null || d.total === undefined) return null; if (d.total < r.total) return false; }
    return true;
  }
  // Cheapest price from the chosen source, where, and the gain over every listing under value there.
  function best(id, mv = valueOf(id, cfg.basis)[0]) {
    let m = null, b = null;
    if (cfg.src !== 'bazaar') {
      const l = live.get(id);
      if (l && l.lowest && Date.now() - l.at < 30 * MIN) m = { price: l.lowest, where: 'market', at: l.at, total: mv ? l.listings.filter(x => x.price < mv).reduce((s, x) => s + (mv - x.price) * x.amount, 0) : null };
    }
    if (cfg.src !== 'market' && bz && bz.items[id]) {
      const l = bzl.get(id);
      const fresh = l && l.listings.length && Date.now() - l.at < 30 * MIN;
      const price = fresh ? l.listings[0].price : bz.items[id][0];
      b = { price, where: 'bazaar', at: fresh ? l.at : bz.at, player: fresh ? l.listings[0].player : 0, bazaars: bz.items[id][1], total: fresh && mv ? l.listings.filter(x => x.price < mv).reduce((s, x) => s + (mv - x.price) * x.quantity, 0) : null };
    }
    if (m && (!b || m.price <= b.price)) return m;
    return b;
  }
  function scopeIds(r) {
    if (!catalog) return [];
    if (r.scope === 'item') return catalog.items[r.item] ? [r.item] : [];
    const out = [];
    for (const [id, it] of Object.entries(catalog.items)) {
      if (r.scope === 'type' && it[1] !== r.type) continue;
      if (r.minValue && it[2] < r.minValue) continue;
      out.push(Number(id));
    }
    return out;
  }

  let alerted = await store.get('alerted', {}); // rule id -> item id -> { p, t }
  let hits = await store.get('hits', []);
  let matches = {}, waiting = {};
  let dirty = true, evalAt = 0;
  const bzAsked = new Map();
  async function evaluate() {
    evalAt = Date.now();
    dirty = false;
    if (!catalog) return;
    const now = Date.now();
    // Another tab may have alerted already: start from what's saved.
    alerted = await store.get('alerted', alerted);
    let changed = false;
    const fresh = [], ask = [];
    matches = {}; waiting = {};
    for (const r of rules) {
      if (!r.on) continue;
      const c = r.hist ? cuts.get(`${r.days}:${cfg.src}`) : null;
      const ci = c ? (c.p || PCTS).indexOf(r.hist) : -1;
      const got = [];
      let wait = 0;
      for (const id of scopeIds(r)) {
        const [mv, vb] = valueOf(id, r.base);
        const b = best(id, mv);
        if (!b) continue;
        const row = c && c.items[id];
        const cut = row && ci >= 0 ? row[1 + ci] : 0;
        const ok = meets(r, { price: b.price, mv, total: b.total, cut });
        if (ok === null) { wait++; if (r.total && b.where === 'bazaar' && b.total === null) ask.push(id); }
        if (ok) got.push({ id, ...b, mv, vb, cut });
      }
      got.sort((a, b) => (b.mv ? 1 - b.price / b.mv : 0) - (a.mv ? 1 - a.price / a.mv : 0));
      matches[r.id] = got.slice(0, 100);
      waiting[r.id] = wait;
      const seen = alerted[r.id] || (alerted[r.id] = {});
      const newOnes = [];
      const hit = new Set();
      for (const g of got) {
        hit.add(String(g.id));
        const s = seen[g.id];
        if (!s || g.price < s.p) { newOnes.push(g); seen[g.id] = { p: g.price, t: now }; changed = true; }
        else if (now - s.t > MIN) { s.t = now; changed = true; }
      }
      for (const [id, s] of Object.entries(seen)) if (!hit.has(id) && now - s.t > 30 * MIN) { delete seen[id]; changed = true; }
      if (newOnes.length) fresh.push({ r, items: newOnes });
    }
    const ids = new Set(rules.map(r => r.id));
    for (const k of Object.keys(alerted)) if (!ids.has(k)) { delete alerted[k]; changed = true; }
    if (changed) await store.set('alerted', alerted);
    for (const f of fresh) fire(f.r, f.items);
    for (const id of [...new Set(ask)].filter(id => now - (bzAsked.get(id) || 0) > 10 * MIN).slice(0, 3)) { bzAsked.set(id, now); loadBazaars(id); }
    render();
  }

  // ---- Alerts: a card on the page, a sound and a buzz; a desktop notification where the script manager has them ----
  const linkOf = g => (g.where === 'bazaar' && g.player ? `https://www.torn.com/bazaar.php?userId=${g.player}#/` : `https://www.torn.com/page.php?sid=ItemMarket#/market/view=search&itemID=${g.id}`);
  const scopeText = r => (r.scope === 'item' ? nameOf(r.item) : r.scope === 'type' ? r.type : 'Any item') + (r.scope !== 'item' && r.minValue ? ` worth ${money(r.minValue)}+` : '');
  function ruleText(r) {
    const t = [];
    if (r.pct) t.push(`${r.pct}% under ${r.base === 'mv' ? 'Torn value' : 'typical'}`);
    if (r.price) t.push(`at or below ${money(r.price)}`);
    if (r.unit) t.push(`+${money(r.unit)} a unit`);
    if (r.total) t.push(`+${money(r.total)} in total`);
    if (r.hist) t.push(`cheapest ${r.hist}% of ${r.days} days`);
    return t.join(' · ');
  }
  const off = g => (g.mv ? `${((1 - g.price / g.mv) * 100).toFixed(1)}% off` : '');
  function fire(r, items) {
    const label = r.name || scopeText(r);
    const top = items[0];
    const title = items.length === 1 ? `Deal: ${nameOf(top.id)} ${money(top.price, true)}${top.mv ? ` (${off(top)})` : ''}` : `${items.length} deals: ${label}`;
    const body = items.length === 1 ? `In a ${top.where === 'bazaar' ? 'bazaar' : 'the item market'}${top.mv ? `, ${top.vb === 'typ' ? 'typical' : 'value'} ${money(top.mv, true)}` : ''}. Alert "${label}": ${ruleText(r)}.`
      : `${items.slice(0, 3).map(g => `${nameOf(g.id)} ${money(g.price)} ${off(g)}`).join(' · ')}${items.length > 3 ? ` · +${items.length - 3} more` : ''}`;
    for (const g of items.slice(0, 20)) hits.unshift({ at: Date.now(), rule: r.id, label, id: g.id, price: g.price, mv: g.mv, vb: g.vb, where: g.where, player: g.player || 0 });
    hits = hits.slice(0, 60);
    store.set('hits', hits);
    card(title, body, linkOf(top), r.urgent);
    if (cfg.sound) beep(r.urgent);
    if (cfg.vibrate && navigator.vibrate) { try { navigator.vibrate(r.urgent ? [200, 100, 200, 100, 200] : [150, 80, 150]); } catch (e) { /* not allowed */ } }
    if (cfg.notify && !isPda) {
      try {
        if (typeof GM_notification === 'function') GM_notification({ title, text: body, timeout: r.urgent ? 0 : 15000, onclick: () => window.open(linkOf(top), '_blank') });
        else if (GM4 && typeof GM4.notification === 'function') GM4.notification({ title, text: body, onclick: () => window.open(linkOf(top), '_blank') });
      } catch (e) { /* the card is enough */ }
    }
  }
  let audio = null;
  function beep(urgent) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime;
      (urgent ? [880, 1175, 880, 1175] : [1047, 1319]).forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.18);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.18 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.6);
        o.connect(g).connect(audio.destination);
        o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.65);
      });
    } catch (e) { /* no sound before a tap on some phones */ }
  }

  // ---- Shadow root, styles (as Mugger's) ----
  const host = document.createElement('div');
  host.id = 'mentat-deals';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482999;';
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
    .panel { position: fixed; right: 12px; top: 56px; width: 470px; max-height: calc(100vh - 72px); display: flex; flex-direction: column; pointer-events: auto;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.6);
      font: 14px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
    @media (max-width: 640px) { .panel { left: 8px; right: 8px; top: auto; bottom: 8px; width: auto; max-height: 80vh; } }
    .panel[hidden] { display: none; }
    .rsz { position: absolute; z-index: 3; touch-action: none; }
    .rsz.l, .rsz.r { top: 0; bottom: 14px; width: 8px; cursor: ew-resize; }
    .rsz.l { left: 0; } .rsz.r { right: 0; }
    .rsz.b { left: 14px; right: 14px; bottom: 0; height: 8px; cursor: ns-resize; }
    .rsz.br { right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize;
      background: linear-gradient(135deg, transparent 55%, #8a7d6b 55%, #8a7d6b 62%, transparent 62%, transparent 74%, #8a7d6b 74%, #8a7d6b 81%, transparent 81%); }
    .head { padding: 10px 12px 8px; border-bottom: 1px solid #3a342c; background: #23201c; }
    .row1 { display: flex; align-items: center; gap: 8px; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .grip { color: #a99d8c; font-size: 16px; line-height: 1; flex: none; }
    .panel.dragging { opacity: .92; }
    .title { font-weight: 700; color: #e9cf9f; font-size: 15px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .iconbtn { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 16px/1 inherit; cursor: pointer; flex: none; }
    .tabs { display: flex; gap: 6px; margin-top: 8px; }
    .tabs button { flex: 1; padding: 6px 8px; border-radius: 8px; border: 1px solid #4a4339; background: #2c2924; color: #ded4c6; font: 600 13px inherit; font-family: inherit; cursor: pointer; }
    .tabs button.on { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .body { overflow-y: auto; padding: 10px 12px 14px; -webkit-overflow-scrolling: touch; }
    .note { padding: 8px 10px; border-radius: 8px; background: #2c2924; border: 1px solid #5a5145; margin: 0 0 10px; }
    .note.update { border-color: #4ea1e8; background: #16263a; }
    .ok { color: #9fde8e; } .warn { color: #ffcf8f; } .bad { color: #ff8a84; } .muted { color: #c4b8a8; }
    .small { font-size: 12.5px; color: #c4b8a8; }
    select, input { padding: 7px 8px; border-radius: 8px; border: 1px solid #6b6052; background: #15130f; color: #f6f1e9; font: 14px inherit; font-family: inherit; }
    input[type=number] { width: 90px; }
    .btn { padding: 7px 10px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 13px inherit; font-family: inherit; cursor: pointer; text-decoration: none; display: inline-block; white-space: nowrap; }
    .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .btn.danger { border-color: #c4554e; }
    .btn.sm { padding: 4px 8px; font-size: 12px; }
    .btn[disabled] { opacity: .5; }
    .join { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; align-items: center; }
    .join input:not([type]), .join input[type=password] { flex: 1; min-width: 0; }
    h3 { font-size: 13px; color: #e9cf9f; margin: 14px 0 4px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
    .opts { display: flex; gap: 6px 12px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; font-size: 13px; }
    .opts label { display: inline-flex; align-items: center; gap: 6px; }
    .opts select, .opts input { padding: 5px 6px; font-size: 13px; }
    .opts input[type=number] { width: 72px; }
    input[type=checkbox] { width: 18px; height: 18px; accent-color: #b07a22; flex: none; }
    ul.list { list-style: none; margin: 0; padding: 0; }
    .list li { padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    .list .top { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
    .list .nm { color: #f6f1e9; font-weight: 600; text-decoration: none; cursor: pointer; display: inline-flex; align-items: center; }
    .list .nm .ic { width: 38px; height: 19px; object-fit: contain; margin-right: 8px; flex: none; }
    .list .sc { margin-left: auto; }
    .list .line { margin-top: 3px; font-size: 13px; display: flex; gap: 6px 10px; flex-wrap: wrap; align-items: center; }
    .pill { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; background: #3a352e; color: #f6f1e9; font-variant-numeric: tabular-nums; }
    .pill.ok { background: #233a1f; color: #a8e39a; } .pill.warn { background: #3f2f14; color: #ffcf8f; } .pill.info { background: #1d2c3d; color: #9cc9f5; }
    .big { font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; }
    .det { margin-top: 6px; padding: 8px; border-radius: 8px; background: #16140f; font-size: 12.5px; color: #ded4c6; }
    .det .desc { margin-bottom: 4px; line-height: 1.45; }
    .cats > summary { list-style: none; cursor: pointer; padding: 5px 24px 5px 8px; border-radius: 8px; border: 1px solid #6b6052; background: #15130f; position: relative; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cats > summary::-webkit-details-marker { display: none; }
    .cats > summary::after { content: '▾'; position: absolute; right: 8px; color: #c4b8a8; }
    .cats .cat-list { margin-top: 4px; padding: 4px; border-radius: 8px; border: 1px solid #3a342c; background: #16140f; max-height: 260px; overflow-y: auto; }
    .cats .cat-list label { display: flex; gap: 8px; padding: 5px 4px; }
    .cats[open] { flex-basis: 100%; }
    .det table { width: 100%; border-collapse: collapse; margin: 4px 0; }
    .det td, .det th { text-align: left; padding: 2px 4px; border-bottom: 1px solid #2f2c27; font-weight: 400; }
    .det th { color: #e9cf9f; }
    .form { padding: 10px; border-radius: 10px; background: #16140f; border: 1px solid #3a342c; margin: 8px 0; }
    .form .opts { margin-bottom: 6px; }
    .err { color: #ff8a84; margin: 6px 0; }
    .settings label.chk { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    a { color: #e9cf9f; }
    .cards { position: fixed; top: 8px; left: 50%; transform: translateX(-50%); width: min(420px, calc(100vw - 16px)); display: flex; flex-direction: column; gap: 6px; }
    .card { pointer-events: auto; background: #1e1c19; color: #f6f1e9; border: 1px solid #57a64a; border-radius: 10px; padding: 9px 10px; box-shadow: 0 8px 24px rgba(0,0,0,.6);
      font: 13.5px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; display: flex; gap: 8px; align-items: flex-start; }
    .card.urgent { border-color: #e0912d; background: #2a1f10; }
    .card b { display: block; color: #a8e39a; font-size: 14px; }
    .card.urgent b { color: #ffcf8f; }
    .card .tx { flex: 1; min-width: 0; }
  </style><div class="cards"></div>`;
  document.documentElement.appendChild(host);
  const cards = root.querySelector('.cards');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function money(n, exact = false) {
    n = Number(n) || 0;
    if (exact) return `$${Math.round(n).toLocaleString('en-US')}`;
    const a = Math.abs(n);
    return a >= 1e9 ? `$${(n / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B` : a >= 1e6 ? `$${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n).toLocaleString('en-US')}`;
  }
  const num = n => Number(n || 0).toLocaleString('en-US');
  const ago = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / SEC)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
  function card(title, body, url, urgent) {
    const c = document.createElement('div');
    c.className = `card${urgent ? ' urgent' : ''}`;
    c.setAttribute('role', 'alert');
    c.innerHTML = `<div class="tx"><b>${esc(title)}</b>${esc(body)}</div><a class="btn sm primary" href="${esc(url)}">Open</a><button class="btn sm" aria-label="Dismiss">✕</button>`;
    c.querySelector('button').addEventListener('click', () => c.remove());
    cards.prepend(c);
    while (cards.children.length > 4) cards.lastChild.remove();
    if (!urgent) setTimeout(() => c.remove(), 25 * SEC);
  }

  // ---- The button (drag to move; a tap opens the panel) ----
  const MARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.6 11.4 12.6 3.4A2 2 0 0 0 11.2 3H5a2 2 0 0 0-2 2v6.2c0 .5.2 1 .6 1.4l8 8a2 2 0 0 0 2.8 0l6.2-6.2a2 2 0 0 0 0-2.8zM7.5 9A1.5 1.5 0 1 1 7.5 6a1.5 1.5 0 0 1 0 3zm5.3 7.3-1 1-1.1-1.1a3 3 0 0 1-2.2-.3l.6-1.2c.6.3 1.3.4 1.6.1.3-.3.2-.6-.4-1.3-.9-.9-1.5-1.8-.6-2.7.4-.4 1-.6 1.6-.5l1-1 .8.8-.9.9c.3.1.6.3.8.5l-.7 1.1c-.4-.3-.9-.4-1.1-.2-.3.3 0 .6.5 1.2.9.9 1.5 1.8.5 2.8-.5.5-1.1.6-1.7.6z"/></svg>';
  const fab = document.createElement('div');
  fab.className = 'fab';
  fab.setAttribute('role', 'button');
  fab.setAttribute('aria-label', 'Mentat Deal finder');
  fab.innerHTML = `${MARK_SVG}<span class="t"></span>`;
  root.appendChild(fab);
  const clampX = x => Math.max(4, Math.min(window.innerWidth - 50, x));
  const clampY = y => Math.max(4, Math.min(window.innerHeight - 66, y));
  function placeFab() {
    const p = cfg.pos;
    fab.style.left = `${clampX(p ? p.x * window.innerWidth : window.innerWidth - 54)}px`;
    fab.style.top = `${clampY(p ? p.y * window.innerHeight : (isPda ? 290 : 230))}px`; // below Mugger's button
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
    fab.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePanel(); } });
    fab.tabIndex = 0;
  })();

  // ---- The panel (drag its title bar to move it) ----
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Deal finder');
  panel.innerHTML = `<div class="head">
      <div class="row1" title="Drag to move"><span class="grip" aria-hidden="true">⠿</span><div class="title">Deal finder</div><button class="iconbtn" data-act="settings" aria-label="Settings" title="Settings">⚙</button><button class="iconbtn" data-act="close" aria-label="Close" title="Close">✕</button></div>
      <div class="tabs" id="tabs"></div>
    </div><div class="body" id="body"></div>`;
  root.appendChild(panel);
  const $ = id => panel.querySelector(`#${id}`);
  let view = 'main';
  let openItem = 0;
  let draft = { ...BLANK }, editing = '', formError = '';
  // Resize by dragging an edge or the corner (the user's request, 2026-12-06): left and right edges
  // change the width, the bottom edge the height, the corner both. Kept with the place ({ x, y, w, h }).
  const MIN_W = 300, MIN_H = 160;
  function placePanel() {
    const p = cfg.panelPos;
    const st = panel.style;
    if (!p) { st.left = st.top = st.right = st.bottom = st.width = st.height = st.maxHeight = ''; return; }
    const w = Math.max(MIN_W, Math.min(p.w || 470, window.innerWidth - 8));
    const left = Math.max(4, Math.min(window.innerWidth - w - 4, p.x * window.innerWidth));
    const top = Math.max(4, Math.min(window.innerHeight - 120, p.y * window.innerHeight));
    const room = Math.max(160, window.innerHeight - top - 8);
    Object.assign(st, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', width: `${w}px`, maxHeight: `${room}px`, height: p.h ? `${Math.max(MIN_H, Math.min(p.h, room))}px` : '' });
  }
  (function resizePanel() {
    for (const edge of ['l', 'r', 'b', 'br']) {
      const h = document.createElement('div');
      h.className = `rsz ${edge}`;
      if (edge === 'br') h.title = 'Drag to resize';
      panel.appendChild(h);
      let start = null;
      h.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        const r = panel.getBoundingClientRect();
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
        cfg.panelPos = { x: left / window.innerWidth, y: start.top / window.innerHeight, w: Math.round(w), h: tall ? Math.round(Math.max(MIN_H, start.h + dy)) : (cfg.panelPos && cfg.panelPos.h) || 0 };
        placePanel();
      });
      const end = () => { if (start) { start = null; saveCfg(); } };
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
    }
  })();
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
  placePanel();
  let stopped = false;
  HUB.onOpen = () => togglePanel(true);
  HUB.onOff = () => { stopped = true; host.remove(); };
  HUB.onSolo = solo => { fab.style.display = solo ? 'none' : ''; };
  if (HUB.solo) fab.style.display = 'none';
  function togglePanel(show = panel.hidden) {
    panel.hidden = !show;
    cfg.open = show;
    saveCfg();
    view = 'main';
    if (show && session) loadRules(true);
    render(true);
  }

  // ---- Updates ----
  const newer = (a, b) => {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };
  let latest = '', latestAt = 0;
  async function updateTick() {
    if (Date.now() - latestAt < 60 * MIN) return;
    latestAt = Date.now();
    try { const r = await server('GET', 'scripts', null, session); if (r.status === 200 && r.json) latest = r.json['mentat-deals'] || ''; } catch (e) { /* next hour */ }
  }
  const updateReady = () => newer(latest, VERSION);
  function updateHtml() {
    if (!updateReady()) return '';
    const how = isPda ? `Torn PDA updates its scripts by itself. To update now: Settings → Advanced browser settings → Manage scripts, open <b>${esc(SCRIPT_NAME)}</b> and load it again from its address, then reload this page.`
      : /userscripts/i.test(handler) ? 'Userscripts (Safari): open the script address in Safari, then the Userscripts extension, and install the update.'
        : 'Your script manager opens its update screen: click <b>Update</b>, then reload this page.';
    return `<div class="note update"><b>Update available: ${esc(latest)}</b> <span class="small">(you have ${VERSION})</span>
      ${isPda ? '' : '<div class="join"><button class="btn primary" data-act="update">Update now</button></div>'}
      <p class="small" style="margin:6px 0 0">${how}</p><div class="join"><input readonly value="${SCRIPT_URL}" aria-label="Script address"></div></div>`;
  }

  // ---- Views ----
  function signInHtml() {
    return `<p>The Deal finder is for members of the faction's Mentat server. Sign in once with your Torn API key: the Mentat server checks your faction and forgets the key.</p>
      ${pdaKey ? '<p class="muted">Using the API key you gave Torn PDA.</p><div class="join"><button class="btn primary" data-act="signin">Sign in</button></div>'
        : `<p class="small">In a browser the key stays on this device (the script's own storage) to read market values and item market prices from Torn; it's only ever sent to api.torn.com. A Public or Limited key is enough.</p>
           <div class="join"><input id="key" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="API key" aria-label="Torn API key"><button class="btn primary" data-act="signin">Sign in</button></div>`}
      ${signError ? `<div class="err">${esc(signError)}</div>` : ''}
      <p class="small"><a href="${GUIDE}" target="_blank" rel="noopener">How it works and what it reads</a></p>`;
  }
  const types = () => {
    const t = {};
    if (catalog) for (const it of Object.values(catalog.items)) t[it[1]] = (t[it[1]] || 0) + 1;
    return t;
  };
  // Categories picked; [] = all. Older single pick: cfg.type.
  const pickedTypes = () => (Array.isArray(cfg.types) ? cfg.types : cfg.type && cfg.type !== '*' ? [cfg.type] : []);
  let catsOpen = false;
  const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
  const wherePill = w => `<span class="pill ${w === 'bazaar' ? 'info' : ''}">${w === 'bazaar' ? 'bazaar' : 'market'}</span>`;
  const statusLine = () => [
    !catalog ? (catalogBusy ? 'Loading market values from Torn…' : 'No market values yet.') : '',
    bz ? `Bazaars: Weav3r ${ago(bz.at)}.` : bzBusy ? 'Loading bazaar prices…' : '',
    bzError ? `<span class="bad">${esc(bzError)}</span>` : '',
    tornError ? `<span class="bad">${esc(tornError)}</span>` : '',
  ].filter(Boolean).join(' ');

  function dealsHtml() {
    const T = types();
    const cats = pickedTypes().filter(t => T[t]).sort();
    const rows = [];
    if (catalog) {
      const ids = new Set([...(bz ? Object.keys(bz.items).map(Number) : []), ...live.keys()]);
      for (const id of ids) {
        const it = catalog.items[id];
        if (!it || (cats.length && !cats.includes(it[1])) || (cfg.minValue && it[2] < cfg.minValue)) continue;
        const [mv, vb] = valueOf(id, cfg.basis);
        const b = best(id, mv);
        if (!b || !mv) continue;
        const disc = 1 - b.price / mv;
        if (disc * 100 < cfg.minDisc) continue;
        rows.push({ id, b, mv, vb, disc, gain: b.total !== null && b.total !== undefined ? b.total : mv - b.price });
      }
    }
    rows.sort(cfg.sort === 'gain' ? (a, b) => b.gain - a.gain : (a, b) => b.disc - a.disc);
    return `<div class="opts">
        <details class="cats" ${catsOpen ? 'open' : ''}><summary>${esc(!cats.length ? 'All categories' : cats.length > 2 ? `${cats.length} categories` : cats.join(', '))}</summary>
          <div class="cat-list"><label><input type="checkbox" data-cat="*" ${cats.length ? '' : 'checked'}> All</label>${Object.keys(T).sort().map(t => `<label><input type="checkbox" data-cat="${esc(t)}" ${cats.includes(t) ? 'checked' : ''}> ${esc(t)} (${T[t]})</label>`).join('')}</div></details>
        <label>at least <input type="number" min="0" max="100" data-cfg="minDisc" value="${cfg.minDisc}">% off</label>
        <label>worth $<input type="number" min="0" step="1000" data-cfg="minValue" value="${cfg.minValue || ''}" placeholder="any">+</label>
        <select data-cfg="sort">${opt('disc', cfg.sort, 'Biggest discount')}${opt('gain', cfg.sort, 'Biggest gain')}</select>
        <label title="Typical: the median of each day's cheapest bazaar price over 90 days">vs <select data-cfg="basis">${opt('typ', cfg.basis, 'typical price')}${opt('mv', cfg.basis, 'Torn value')}</select></label>
      </div>
      <div class="small" style="margin-bottom:6px">${statusLine()} Prices from ${esc({ both: 'bazaars + item market', bazaar: 'bazaars', market: 'the item market' }[cfg.src])}; item market prices only for items you check.</div>
      ${rows.length ? `<ul class="list">${rows.slice(0, 80).map(r => itemRow(r)).join('')}</ul>${rows.length > 80 ? `<p class="small">Top 80 of ${num(rows.length)}.</p>` : ''}`
        : `<p class="muted">${catalog && bz ? `Nothing at ${cfg.minDisc}% or more under value right now.` : 'Loading…'}</p>`}
      <p class="small">Bazaar prices can be minutes old.</p>`;
  }
  function descHtml(id) {
    const [desc, effect, req] = (itemText && itemText[id]) || [];
    const parts = [desc && esc(desc), effect && `<b>Effect:</b> ${esc(effect)}`, req && `<b>Requires:</b> ${esc(req)}`].filter(Boolean);
    return `<div class="desc">${parts.join('<br>')}${parts.length ? ' · ' : ''}<a href="${esc(wikiUrl(id))}" target="_blank" rel="noopener">Wiki</a></div>`;
  }
  function itemRow(r) {
    const open = openItem === r.id;
    const l = live.get(r.id), bl = bzl.get(r.id);
    return `<li><div class="top"><a class="nm" data-item="${r.id}"><img class="ic" src="https://www.torn.com/images/items/${r.id}/large.png" alt="" loading="lazy">${esc(nameOf(r.id))}</a><span class="small">${esc(typeOf(r.id))}</span>
        <span class="sc big ok">${(r.disc * 100).toFixed(1)}% off</span></div>
      <div class="line"><b>${money(r.b.price, true)}</b> ${wherePill(r.b.where)} <span class="small">${r.vb === 'typ' ? 'typical' : 'value'} ${money(r.mv)}</span>
        <span class="small">${r.b.total !== null && r.b.total !== undefined ? `gain ${money(r.b.total)} total` : `+${money(r.mv - r.b.price)} a unit`}</span>
        ${r.b.bazaars ? `<span class="small">${r.b.bazaars} bazaars</span>` : ''}<span class="small">${ago(r.b.at)}</span></div>
      ${open ? `<div class="det">
        ${descHtml(r.id)}
        <div class="join"><a class="btn sm primary" href="${esc(linkOf({ ...r.b, id: r.id }))}">${r.b.where === 'bazaar' && r.b.player ? 'Open the bazaar' : 'Open item market'}</a>
          <button class="btn sm" data-bz="${r.id}" ${bzlBusy.has(r.id) ? 'disabled' : ''}>${bzlBusy.has(r.id) ? 'Loading…' : 'Bazaars'}</button>
          <button class="btn sm" data-mk="${r.id}" ${liveBusy.has(r.id) ? 'disabled' : ''}>${liveBusy.has(r.id) ? 'Checking…' : 'Check item market'}</button>
          <button class="btn sm" data-alertfor="${r.id}">🔔 Alert</button></div>
        ${bl ? (bl.listings.length ? `<table><tr><th>Bazaar</th><th>Price</th><th>Qty</th></tr>${bl.listings.slice(0, 8).map(x => `<tr><td><a href="https://www.torn.com/bazaar.php?userId=${x.player}#/">${esc(x.name || `#${x.player}`)}</a></td><td>${money(x.price, true)}</td><td>${num(x.quantity)}</td></tr>`).join('')}</table>` : `<div class="small">${esc(bl.error || 'No bazaars list it.')}</div>`) : ''}
        ${l ? (l.listings.length ? `<table><tr><th>Item market</th><th>Price</th><th>Qty</th></tr>${l.listings.slice(0, 6).map(x => `<tr><td></td><td>${money(x.price, true)}</td><td>${num(x.amount)}</td></tr>`).join('')}</table><div class="small">Checked ${ago(l.at)}</div>` : `<div class="small">${esc(l.error || 'No item market listings.')}</div>`) : ''}
      </div>` : ''}</li>`;
  }

  function alertsHtml() {
    const T = types();
    const d = draft;
    const matchRows = [];
    for (const r of rules) for (const m of (matches[r.id] || []).slice(0, r.scope === 'item' ? 1 : 15)) matchRows.push({ r, m });
    matchRows.sort((a, b) => (b.m.mv ? 1 - b.m.price / b.m.mv : 0) - (a.m.mv ? 1 - a.m.price / a.m.mv : 0));
    return `${rulesError ? `<div class="note bad">${esc(rulesError)}</div>` : ''}${cutsError ? `<div class="note warn">${esc(cutsError)}</div>` : ''}
      <p class="small" style="margin-top:0">Every threshold set must be met. Synced with Mentat's Market → Deal finder. Alerts only fire while a Torn page is open here.</p>
      ${rules.length ? `<ul class="list">${rules.map(r => {
        const n = (matches[r.id] || []).length;
        return `<li><div class="top"><input type="checkbox" data-on="${esc(r.id)}" ${r.on ? 'checked' : ''} aria-label="On"><span class="nm" style="cursor:default">${esc(r.name || scopeText(r))}</span>${r.urgent ? '<span class="pill warn">urgent</span>' : ''}
          <span class="sc ${n ? 'ok' : 'muted'}">${r.on ? `${num(n)} now` : 'off'}</span></div>
          <div class="line small">${r.name ? `${esc(scopeText(r))} · ` : ''}${esc(ruleText(r))}${r.market && r.scope !== 'any' ? ` · item market every ${r.every} min` : ''}${r.on && waiting[r.id] ? ` · ${num(waiting[r.id])} checking` : ''}</div>
          <div class="join"><button class="btn sm" data-edit="${esc(r.id)}">Edit</button><button class="btn sm danger" data-del="${esc(r.id)}">Delete</button></div></li>`;
      }).join('')}</ul>` : '<p class="muted">No deal alerts yet.</p>'}
      <div class="form">
        <b>${editing ? 'Edit alert' : 'New alert'}</b>
        <div class="opts" style="margin-top:6px"><label>For <select data-f="scope">${opt('any', d.scope, 'Any item')}${opt('item', d.scope, 'One item')}${opt('type', d.scope, 'A category')}</select></label>
          ${d.scope === 'item' ? `<input data-f="itemText" list="mentat-deal-items" placeholder="Item name" value="${esc(d.itemText || (d.item ? nameOf(d.item) : ''))}" spellcheck="false" style="flex:1;min-width:150px">` : ''}
          ${d.scope === 'type' ? `<select data-f="type">${opt('', d.type, 'Pick a category')}${Object.keys(T).sort().map(t => opt(t, d.type, t)).join('')}</select>` : ''}
          ${d.scope !== 'item' ? `<label>worth $<input type="number" min="0" step="1000" data-f="minValue" value="${d.minValue || ''}" placeholder="any">+</label>` : ''}</div>
        <div class="small">When (leave a box empty to skip it):</div>
        <div class="opts"><label><input type="number" min="0" max="100" step="0.5" data-f="pct" value="${d.pct || ''}">% under <select data-f="base">${opt('typ', d.base || 'typ', 'typical price')}${opt('mv', d.base, 'Torn value')}</select></label>
          <label>price ≤ $<input type="number" min="0" data-f="price" value="${d.price || ''}" style="width:110px"></label>
          <label>gain a unit $<input type="number" min="0" step="1000" data-f="unit" value="${d.unit || ''}"></label>
          <label>total gain $<input type="number" min="0" step="10000" data-f="total" value="${d.total || ''}" style="width:110px"></label>
          <label>cheapest <select data-f="hist">${opt(0, d.hist, '–')}${PCTS.map(p => opt(p, d.hist, `${p}%`)).join('')}</select> of <select data-f="days">${DAYS.map(n => opt(n, d.days, `${n} days`)).join('')}</select></label></div>
        <div class="opts">${d.scope !== 'any' ? `<label><input type="checkbox" data-f="market" ${d.market ? 'checked' : ''}> check item market every <input type="number" min="2" max="120" data-f="every" value="${d.every || 10}" style="width:56px"> min</label>` : ''}
          <label><input type="checkbox" data-f="urgent" ${d.urgent ? 'checked' : ''}> urgent</label>
          <input data-f="name" placeholder="Name (optional)" maxlength="60" value="${esc(d.name || '')}" style="flex:1;min-width:120px"></div>
        <div class="join"><button class="btn primary" data-act="save">${editing ? 'Save' : 'Add alert'}</button>${editing ? '<button class="btn" data-act="cancel">Cancel</button>' : ''}</div>
        ${formError ? `<div class="err">${esc(formError)}</div>` : ''}
        <datalist id="mentat-deal-items">${d.scope === 'item' && catalog ? Object.values(catalog.items).map(it => `<option value="${esc(it[0])}">`).join('') : ''}</datalist>
      </div>
      ${matchRows.length ? `<h3>Matching now</h3><ul class="list">${matchRows.slice(0, 30).map(({ r, m }) => `<li><div class="top"><a class="nm" href="${esc(linkOf(m))}">${esc(nameOf(m.id))}</a><span class="sc ok big">${off(m) || money(m.price, true)}</span></div>
        <div class="line"><b>${money(m.price, true)}</b> ${wherePill(m.where)} <span class="small">${m.vb === 'typ' ? 'typical' : 'value'} ${money(m.mv)}${m.cut ? ` · ≤ ${money(m.cut)} is the cheapest ${r.hist}%` : ''} · ${esc(r.name || scopeText(r))}</span></div></li>`).join('')}</ul>` : ''}
      ${hits.length ? `<h3>Recent alerts <a class="small" data-act="clearhits" style="float:right;cursor:pointer">clear</a></h3><ul class="list">${hits.slice(0, 25).map(h => `<li><div class="top"><a class="nm" href="${esc(linkOf(h))}">${esc(nameOf(h.id))}</a><span class="small">${ago(h.at)}</span><span class="sc">${money(h.price, true)} ${wherePill(h.where)}</span></div>
        <div class="line small">${h.mv ? `${((1 - h.price / h.mv) * 100).toFixed(1)}% off · ` : ''}${esc(h.label)}</div></li>`).join('')}</ul>` : ''}`;
  }

  function settingsHtml() {
    return `<div class="settings">
      <label class="chk"><span style="flex:1">Prices from</span><select data-cfg="src">${opt('both', cfg.src, 'Bazaars + item market')}${opt('bazaar', cfg.src, 'Bazaars only')}${opt('market', cfg.src, 'Item market only')}</select></label>
      <label class="chk"><input type="checkbox" data-cfgb="sound" ${cfg.sound ? 'checked' : ''}> Sound for alerts</label>
      <label class="chk"><input type="checkbox" data-cfgb="vibrate" ${cfg.vibrate ? 'checked' : ''}> Vibrate for alerts (phones that allow it)</label>
      ${isPda ? '' : `<label class="chk"><input type="checkbox" data-cfgb="notify" ${cfg.notify ? 'checked' : ''}> Desktop notifications (where the script manager has them)</label>`}
      <p class="small">${me && me.name ? `Signed in as ${esc(me.name)}${me.faction && me.faction.name ? ` · ${esc(me.faction.name)}` : ''}.` : ''} ${pdaKey ? 'Using Torn PDA\'s API key.' : ''}</p>
      <div class="join"><button class="btn" data-act="signout">Sign out</button><a class="btn" href="${GUIDE}" target="_blank" rel="noopener">Guide</a><button class="btn" data-act="back">Back</button></div>
      <p class="small">${esc(SCRIPT_NAME)} ${VERSION}${typeof MENTAT_ALL !== 'undefined' ? ` (Deal finder ${VERSION})` : ''}${latest ? (updateReady() ? ` · <b>${esc(latest)} is available</b>` : ' · up to date') : ''}. Bazaar prices from Weav3r (weav3r.dev); market values and item market listings from Torn with your key. It only shows and links: it never reads or clicks anything on Torn's pages.</p></div>`;
  }

  let lastHtml = '';
  function render(force = false) {
    renderFab();
    if (panel.hidden) return;
    const tab = cfg.tab === 'alerts' ? 'alerts' : 'deals';
    $('tabs').innerHTML = session && view === 'main' ? `<button data-tab="deals" class="${tab === 'deals' ? 'on' : ''}">Deals</button><button data-tab="alerts" class="${tab === 'alerts' ? 'on' : ''}">Alerts${rules.filter(r => r.on).length ? ` (${rules.filter(r => r.on).length})` : ''}</button>` : '';
    const html = !session ? signInHtml() : view === 'settings' ? settingsHtml() : updateHtml() + (tab === 'alerts' ? alertsHtml() : dealsHtml());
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
    const n = new Set(Object.values(matches).flatMap(m => m.map(x => x.id))).size;
    t.textContent = n ? String(n) : '';
    fab.className = `fab${n ? ' ok' : ''}${updateReady() ? ' upd' : ''}`;
    fab.title = !session ? 'Deal finder: sign in' : n ? `Deal finder: ${n} item${n === 1 ? '' : 's'} match your alerts` : 'Deal finder';
    fab.setAttribute('aria-label', fab.title);
  }

  // ---- Taps and edits (no inline handlers: Torn's pages don't allow them) ----
  function readForm() {
    const f = k => panel.querySelector(`[data-f="${k}"]`);
    if (f('scope')) draft.scope = f('scope').value;
    if (f('itemText')) {
      draft.itemText = f('itemText').value;
      const t = draft.itemText.trim().toLowerCase();
      const hit = catalog && Object.entries(catalog.items).find(([, it]) => it[0].toLowerCase() === t);
      draft.item = hit ? Number(hit[0]) : (/^\d+$/.test(t) && catalog && catalog.items[t] ? Number(t) : 0);
    }
    if (f('type')) draft.type = f('type').value;
    if (f('minValue')) draft.minValue = Number(f('minValue').value) || 0;
    for (const k of ['pct', 'price', 'unit', 'total', 'hist', 'days', 'every']) if (f(k)) draft[k] = Number(f(k).value) || 0;
    if (f('base')) draft.base = f('base').value === 'mv' ? 'mv' : 'typ';
    if (f('market')) draft.market = f('market').checked;
    draft.urgent = !!(f('urgent') && f('urgent').checked);
    if (f('name')) draft.name = f('name').value;
  }
  panel.addEventListener('error', e => { if (e.target && e.target.classList && e.target.classList.contains('ic')) e.target.style.visibility = 'hidden'; }, true);
  panel.addEventListener('click', async e => {
    const cs = e.target.closest('.cats > summary');
    if (cs) { catsOpen = !cs.parentElement.open; return; }
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) { cfg.tab = tabBtn.dataset.tab; saveCfg(); return render(true); }
    const it = e.target.closest('[data-item]');
    if (it) { const id = Number(it.dataset.item); openItem = openItem === id ? 0 : id; return render(true); }
    const bzb = e.target.closest('[data-bz]');
    if (bzb) return loadBazaars(Number(bzb.dataset.bz));
    const mkb = e.target.closest('[data-mk]');
    if (mkb) return loadMarket(Number(mkb.dataset.mk));
    const af = e.target.closest('[data-alertfor]');
    if (af) {
      const id = Number(af.dataset.alertfor);
      const [mv] = valueOf(id), b = best(id, mv);
      draft = { ...BLANK, scope: 'item', item: id, itemText: nameOf(id), pct: b && mv && b.price < mv ? Math.max(1, Math.floor((1 - b.price / mv) * 100)) : 10, market: cfg.src !== 'bazaar' };
      editing = ''; formError = ''; cfg.tab = 'alerts'; saveCfg();
      render(true);
      const f = panel.querySelector('.form');
      if (f) f.scrollIntoView({ block: 'center' });
      return;
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const r = rules.find(x => x.id === ed.dataset.edit);
      if (r) { draft = { ...BLANK, ...r, itemText: r.item ? nameOf(r.item) : '' }; editing = r.id; formError = ''; render(true); const f = panel.querySelector('.form'); if (f) f.scrollIntoView({ block: 'center' }); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (!confirm('Delete this deal alert?')) return;
      try { await saveRules(rules.filter(r => r.id !== del.dataset.del)); } catch (x) { rulesError = x.message; }
      if (editing === del.dataset.del) { editing = ''; draft = { ...BLANK }; }
      return render(true);
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') return togglePanel(false);
    if (act === 'settings') { view = view === 'settings' ? 'main' : 'settings'; return render(true); }
    if (act === 'back') { view = 'main'; return render(true); }
    if (act === 'update') { window.open(`${SCRIPT_URL}?v=${encodeURIComponent(latest)}`, '_blank'); return; }
    if (act === 'signout') return signOut();
    if (act === 'clearhits') { hits = []; store.set('hits', hits); return render(true); }
    if (act === 'cancel') { editing = ''; formError = ''; draft = { ...BLANK }; return render(true); }
    if (act === 'save') {
      readForm();
      if (draft.scope === 'item' && !draft.item) { formError = 'No item with that name.'; return render(true); }
      b.disabled = true;
      try {
        const { itemText, ...given } = draft;
        const prev = editing ? rules.find(r => r.id === editing) : null;
        const rule = cleanRule({ ...given, id: editing || undefined, createdAt: prev ? prev.createdAt : undefined, on: prev ? prev.on : true });
        if (!editing && rules.length >= 50) throw new Error('Up to 50 deal alerts.');
        await saveRules(editing ? rules.map(r => (r.id === editing ? rule : r)) : [...rules, rule]);
        if (editing) { delete alerted[editing]; store.set('alerted', alerted); }
        formError = ''; editing = '';
        draft = { ...BLANK, scope: rule.scope, type: rule.type };
      } catch (x) { formError = x.message; }
      return render(true);
    }
    if (act === 'signin') {
      const k = pdaKey || String(($('key') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { signError = 'A Torn API key is 16 letters and numbers.'; return render(true); }
      b.disabled = true;
      if (await signIn(k)) loadRules(true);
      return render(true);
    }
  });
  panel.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.f) { readForm(); if (t.dataset.f === 'scope') render(true); return; }
    if (t.dataset.cat) {
      const c = t.dataset.cat === '*' ? [] : pickedTypes().filter(x => x !== t.dataset.cat).concat(t.checked ? [t.dataset.cat] : []);
      cfg.types = c; catsOpen = true; saveCfg(); dirty = true; return render(true);
    }
    if (t.dataset.cfg) { cfg[t.dataset.cfg] = t.type === 'number' ? Number(t.value) || 0 : t.value; saveCfg(); dirty = true; return render(true); }
    if (t.dataset.cfgb) { cfg[t.dataset.cfgb] = t.checked; saveCfg(); return; }
    if (t.dataset.on) {
      try { await saveRules(rules.map(r => (r.id === t.dataset.on ? { ...r, on: t.checked, updatedAt: Date.now() } : r))); } catch (x) { rulesError = x.message; }
      render(true);
    }
  });
  panel.addEventListener('input', e => { if (e.target.dataset.f) readForm(); });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'key') panel.querySelector('[data-act="signin"]').click();
    if (e.key === 'Escape') togglePanel(false);
  });

  // ---- Item market checks the alerts ask for: one request every few seconds at most ----
  const marketAt = new Map();
  let marketNext = 0;
  function marketTick() {
    if (cfg.src === 'bazaar' || Date.now() < marketNext || !catalog || liveBusy.size) return;
    for (const r of rules) {
      if (!r.on || !r.market || r.scope === 'any') continue;
      const ids = scopeIds(r).sort((a, b) => mvOf(b) - mvOf(a)).slice(0, 40);
      for (const id of ids) {
        const k = `${r.id}:${id}`;
        if (Date.now() - (marketAt.get(k) || 0) < r.every * MIN) continue;
        marketAt.set(k, Date.now());
        const l = live.get(id);
        if (l && Date.now() - l.at < r.every * MIN) continue;
        marketNext = Date.now() + 4 * SEC;
        loadMarket(id);
        return;
      }
    }
  }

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
  function start() {
    setInterval(async () => {
      if (stopped || document.hidden || !session) return;
      const active = !panel.hidden || rules.some(r => r.on);
      catalogTick();
      loadRules();
      meTick();
      updateTick();
      if (!active) return;
      bazaarTick();
      typTick();
      cutsTick();
      marketTick();
      if ((dirty && Date.now() - evalAt > 3 * SEC) || Date.now() - evalAt > 30 * SEC) await evaluate();
      else render();
    }, 2 * SEC);
  }
  // Someone the server turned away isn't asked again for 12 hours (the button stays hidden).
  if (!session && Date.now() - (await store.get('refusedAt', 0)) < 12 * 3600 * SEC) { host.remove(); return; }
  if (!session) { const k = pdaKey || await mentatKey.get(); if (k) await signIn(k); } // Torn PDA's key, or the all-in-one's shared one
  start();
  if (cfg.open) togglePanel(true); else render();
})();
