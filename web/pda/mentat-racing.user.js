// ==UserScript==
// @name         Mentat Racing
// @namespace    mentat.example.com
// @version      1.0.6
// @description  On Torn's racing page: the race you're in and the car to bring, from the community's racing guide and your own garage. Says when to swap cars before the start. Works in Torn PDA and in browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @connect      api.torn.com
// @downloadURL  https://mentat.example.com/pda/mentat-racing.user.js
// @updateURL    https://mentat.example.com/pda/mentat-racing.meta.js
// ==/UserScript==

// What it does (the user's request, 2026-12-12): on Torn's racing page (page.php?sid=racing) only, a
// small box in the corner shows the race you're in (track, laps, when it starts), your car in it and
// the car to bring: Class A with upgrades, the best full build for the track if you have that car;
// otherwise the guide's stock pick for your class. If you're in the wrong car while the race hasn't
// started, it says to swap. The same box as Mentat's Torn tabs and Racing tab (src/ui/racing-math.js,
// copied in below by scripts/pda-build.js). It only displays: it never reads, changes or clicks
// anything on Torn's pages.
// Data, all with YOUR key, only to api.torn.com, only while a racing page is open:
// - your cars, races, racing stats and status icons (/v2/user: basic, enlistedcars, races,
//   personalstats, icons), one request when the page opens and then once a minute while it's on show;
// - while you wait for a race (Torn lists it only once it's finished): the races starting when your
//   Racing icon says (/v2/racing/races, 1–2 requests), once a minute;
// - cars, parts and tracks (/v2/racing), once a week.
// Your key: Torn PDA's; in a browser the one you enter in the box (a Minimal key is enough), kept on
// this device. No Mentat sign-in.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__mentatRacing) return;
  window.__mentatRacing = true;

  const VERSION = '1.0.6';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/#racing`;
  const RACING_URL = 'https://www.torn.com/page.php?sid=racing';
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const MIN = 60 * 1000;
  /* global PDA_storage, GM_getValue, GM_setValue, GM */
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;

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

  // ==RacingMath== (copied in from src/ui/racing-math.js by scripts/pda-build.js; edit it there)
  /* exported RC_TRACKS, RC_TYPES, RC_BEST, RC_ORDER, RC_CLASSES, RC_RANK, RC_CARD_CSS, rcClassOf, rcClassFrom, rcRecommend, rcCardHtml, rcStockPick, rcCarBuild, rcFullBuild, rcProgress, rcFit, rcBestFit, rcTrackStatus, rcOrderStatus, rcRaceSummary, rcLap, RC_ICON, rcRaceIcon, rcWaiting, rcPickRace */
  // Racing helper maths (the user's request, 2026-12-12), from torn.ing's "Racing: the complete guide"
  // (the user pasted it): track types, the best stock car per class, the community's best fully
  // upgraded car per track and the garage build order. Parts, cars and tracks themselves come from
  // Torn (/v2/racing: cars, carupgrades, tracks), so names, costs and effects are always current.
  // Shared by the page (ui/racing.js) and tests.

  // Track name → [length in miles (wiki track list, via the guide), type].
  const RC_TRACKS = {
    Uptown: [2.25, 'long'], Withdrawal: [3.40, 'long'], Speedway: [0.90, 'long'], Convict: [1.64, 'long'],
    Docks: [3.81, 'docks'],
    Underdog: [1.73, 'short'], Commerce: [1.09, 'short'], Industrial: [1.35, 'short'], Vector: [1.16, 'short'], Sewage: [1.50, 'short'], Meltdown: [1.20, 'short'],
    Parkland: [3.43, 'dirtmix'], 'Two Islands': [2.71, 'dirtmix'], Mudpit: [1.06, 'dirt'], Hammerhead: [1.16, 'dirtmix'], 'Stone Park': [2.08, 'dirtmix'],
  };
  const RC_TYPES = { long: 'Long tarmac', docks: 'Tarmac, mixed', short: 'Short tarmac', dirt: 'Dirt', dirtmix: 'Dirt, mixed' };
  const RC_CLASSES = [['E', 0], ['D', 25], ['C', 100], ['B', 250], ['A', 475]]; // racing points earned

  // Best fully upgraded car per track: [car, surface, ratio, turbo, note].
  const RC_BEST = {
    Uptown: ['Lambrini Torobravo', 'T', 'LR', 'T3', 'LFA can post a faster single lap; the Torobravo wins on total race time.'],
    Withdrawal: ['Veloria LFA', 'T', 'LR', 'T3', ''],
    Speedway: ['Veloria LFA', 'T', 'LR', 'T3', 'Stormatti Casteon if money is no object.'],
    Convict: ['Mercia SLR', 'T', 'LR', 'T3', 'LFA is a fine stand-in.'],
    Docks: ['Volt GT', 'T', 'LR', 'T3', 'Small gap to a tarmac NSX or LFA; worth it if you farm long Docks races.'],
    Underdog: ['Edomondo NSX', 'T', 'SR', 'T2', ''], Commerce: ['Edomondo NSX', 'T', 'SR', 'T2', ''], Sewage: ['Edomondo NSX', 'T', 'SR', 'T2', ''],
    Industrial: ['Edomondo NSX', 'T', 'SR', 'T3', ''], Vector: ['Edomondo NSX', 'T', 'SR', 'T3', ''], Meltdown: ['Edomondo NSX', 'T', 'SR', 'T3', ''],
    Parkland: ['Edomondo NSX', 'D', 'SR', 'T3', 'Covers every dirt track until you specialise.'],
    'Two Islands': ['Edomondo NSX', 'D', 'LR', 'T3', 'The only long-ratio dirt build.'],
    Hammerhead: ['Edomondo NSX', 'D', 'SR', 'T2', 'Tight corners favour T2.'],
    'Stone Park': ['Echo R8', 'D', 'SR', 'T3', 'Dirt NSX works well until you own one.'],
    Mudpit: ['Colina Tanprice', 'D', 'LR', 'T3', 'Some builds run SR.'],
  };

  // Garage build order: [car, surface, ratio, turbo, why]. `any` = the ratio doesn't matter for "done".
  const RC_ORDER = [
    ['Edomondo NSX', 'T', 'SR', 'T3', 'Competitive on every tarmac track while you build the rest'],
    ['Edomondo NSX', 'D', 'SR', 'T3', 'Covers all five dirt tracks for now'],
    ['Veloria LFA', 'T', 'LR', 'T3', 'Withdrawal and Speedway; decent on Uptown, Convict, Docks'],
    ['Volt GT', 'T', 'LR', 'T3', 'Docks, especially if you farm skill there'],
    ['Edomondo NSX', 'T', 'SR', 'T2', 'Underdog, Commerce, Sewage'],
    ['Colina Tanprice', 'D', 'LR', 'T3', 'Mudpit (skip if you built one in Class B)', { any: true }],
    ['Mercia SLR', 'T', 'LR', 'T3', 'Convict'],
    ['Lambrini Torobravo', 'T', 'LR', 'T3', 'Uptown'],
    ['Echo R8', 'D', 'SR', 'T3', 'Stone Park'],
    ['Edomondo NSX', 'D', 'LR', 'T3', 'Two Islands'],
    ['Edomondo NSX', 'D', 'SR', 'T2', 'Hammerhead'],
  ];

  const rcClassOf = points => { let c = 'E'; for (const [k, p] of RC_CLASSES) if ((points || 0) >= p) c = k; return c; };
  const RC_RANK = { E: 0, D: 1, C: 2, B: 3, A: 4 };

  // The guide's stock car (upgrades off) for a track at a class: { car, why } or null.
  function rcStockPick(cls, track) {
    const ty = (RC_TRACKS[track] || [])[1] || '';
    const dirt = ty === 'dirt' || ty === 'dirtmix';
    if (cls === 'E') return dirt ? { car: 'Vita Bravo', why: 'Dirt' } : ty === 'long' ? { car: 'Papani Colé', why: 'Long tarmac' } : { car: 'Bedford Racer', why: 'Short tarmac' };
    if (cls === 'D') return { car: 'Tabata RM2', why: 'One-car pick' };
    if (cls === 'C') return { car: 'Edomondo IR', why: 'One-car pick (long-ratio tarmac)' };
    if (cls === 'B') return dirt ? { car: 'Colina Tanprice', why: 'Dirt' } : null;
    if (track === 'Mudpit') return { car: 'Colina Tanprice', why: 'Mudpit' };
    if (dirt) return { car: 'Edomondo NSX', why: 'Dirt' };
    if (track === 'Withdrawal' || track === 'Speedway') return { car: 'Veloria LFA', why: 'Top pick here' };
    if (ty === 'long' || ty === 'docks') return { car: 'Veloria LFA', why: 'Strong here (NSX also competitive)' };
    return { car: 'Edomondo NSX', why: 'Best handling and braking' };
  }

  // What an enlisted car's parts say about its setup.
  const rcScore = e => (e.top_speed || 0) + (e.acceleration || 0) + (e.braking || 0) + (e.handling || 0);
  const rcSafetyOnly = u => u.category === 'Safety' || (rcScore(u.effects) === 0 && (u.effects.safety || 0) > 0);
  function rcCarBuild(car, ups) {
    const byId = ups instanceof Map ? ups : new Map((ups || []).map(u => [u.id, u]));
    let t = 0, d = 0, ratio = '', turbo = '', safety = 0, known = 0;
    for (const id of car.parts || []) {
      const u = byId.get(id);
      if (!u) continue;
      known++;
      if (rcSafetyOnly(u)) safety++;
      if ((u.effects.tarmac || 0) > 0) t++;
      if ((u.effects.dirt || 0) > 0) d++;
      if (u.subcategory === 'Gearbox') ratio = /long/i.test(u.name) ? 'LR' : /short/i.test(u.name) ? 'SR' : ratio;
      if (u.subcategory === 'Turbo') turbo = /three/i.test(u.name) ? 'T3' : /two/i.test(u.name) ? 'T2' : /one/i.test(u.name) ? 'T1' : turbo;
    }
    const surface = t && d ? 'mixed' : t ? 'T' : d ? 'D' : '';
    return { surface, ratio, turbo, safety, parts: known, label: [surface === 'mixed' ? 'T+D mixed' : surface, ratio, turbo].filter(Boolean).join(' ') };
  }

  // The full build (no safety parts): one part per subcategory, the one that adds most speed,
  // acceleration, braking and handling, on the setup's surface; gearbox by ratio, turbo by stage, and
  // the Stage Three remap whatever the turbo (the guide). Returns [{ sub, cat, part }].
  function rcFullBuild(ups, { surface = 'T', ratio = 'SR', turbo = 'T3' } = {}) {
    const subs = new Map();
    for (const u of ups || []) {
      if (rcSafetyOnly(u)) continue;
      const wrong = surface === 'T' ? (u.effects.dirt || 0) > 0 : (u.effects.tarmac || 0) > 0;
      if (wrong) continue;
      if (!subs.has(u.subcategory)) subs.set(u.subcategory, []);
      subs.get(u.subcategory).push(u);
    }
    const bias = u => (surface === 'T' ? (u.effects.tarmac || 0) : (u.effects.dirt || 0));
    const out = [];
    for (const [sub, list] of subs) {
      let pool = list;
      if (sub === 'Gearbox') { const r = list.filter(u => (ratio === 'LR' ? /long/i : /short/i).test(u.name)); if (r.length) pool = r; }
      if (sub === 'Turbo') { const r = list.filter(u => (turbo === 'T2' ? /stage two/i : /stage three/i).test(u.name)); if (r.length) pool = r; }
      const best = pool.slice().sort((a, b) => rcScore(b.effects) - rcScore(a.effects) || bias(b) - bias(a) || RC_RANK[b.class_required] - RC_RANK[a.class_required] || b.cost.points - a.cost.points)[0];
      out.push({ sub, cat: best.category, part: best });
    }
    const CATS = ['Engine', 'Exhaust and Induction', 'Transmission', 'Suspension', 'Wheels and Tyres', 'Brakes', 'Aerodynamics', 'Weight Reduction', 'Fuel'];
    return out.sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.sub.localeCompare(b.sub));
  }

  // An enlisted car against a full build: parts done, parts still to buy (and their cost), parts that
  // would have to be replaced (another part in the same subcategory), wasted safety parts.
  function rcProgress(car, ups, setup) {
    const byId = new Map((ups || []).map(u => [u.id, u]));
    const build = rcFullBuild(ups, setup);
    const have = new Set((car && car.parts) || []);
    const bySub = new Map();
    for (const id of have) { const u = byId.get(id); if (u) bySub.set(u.subcategory, u); }
    let done = 0, points = 0, cash = 0;
    const rows = build.map(b => {
      const ok = have.has(b.part.id);
      const cur = bySub.get(b.sub);
      if (ok) done++; else { points += b.part.cost.points; cash += b.part.cost.cash; }
      return { ...b, ok, replace: !ok && cur ? cur : null };
    });
    const safety = [...have].map(id => byId.get(id)).filter(u => u && rcSafetyOnly(u));
    return { rows, done, total: build.length, points, cash, safety };
  }

  // Does an enlisted car fit a wanted setup? 'built' (all parts), 'building' (no clash), 'other' (a clash).
  function rcFit(car, ups, want) {
    const b = rcCarBuild(car, ups);
    const clash = (b.surface && b.surface !== want.surface) || (b.ratio && !want.any && b.ratio !== want.ratio) || (b.turbo && b.turbo !== want.turbo);
    if (clash) return { state: 'other', build: b };
    const p = rcProgress(car, ups, want);
    return { state: p.points === 0 && p.done === p.total ? 'built' : 'building', build: b, progress: p };
  }
  const RC_STATE_RANK = { built: 0, building: 1, other: 2 };
  function rcBestFit(cars, ups, carName, want) {
    let best = null;
    for (const c of cars || []) {
      if (c.is_removed || c.car_item_name !== carName) continue;
      const f = { car: c, ...rcFit(c, ups, want) };
      if (!best || RC_STATE_RANK[f.state] < RC_STATE_RANK[best.state] || (f.state === best.state && f.progress && best.progress && f.progress.done > best.progress.done)) best = f;
    }
    return best;
  }

  // Per track: the best build and how close your garage is to it.
  function rcTrackStatus(track, cars, ups) {
    const b = RC_BEST[track];
    if (!b) return null;
    const want = { surface: b[1], ratio: b[2], turbo: b[3] };
    return { car: b[0], ...want, note: b[4], fit: rcBestFit(cars, ups, b[0], want) };
  }

  // The build order with what's done. A car only counts once (the first step it fits).
  function rcOrderStatus(cars, ups) {
    const used = new Set();
    return RC_ORDER.map(([car, surface, ratio, turbo, why, opt]) => {
      const want = { surface, ratio, turbo, any: !!(opt && opt.any) };
      let fit = null;
      for (const c of cars || []) {
        if (c.is_removed || c.car_item_name !== car || used.has(c.id)) continue;
        const f = { car: c, ...rcFit(c, ups, want) };
        if (f.state === 'other') continue;
        if (!fit || RC_STATE_RANK[f.state] < RC_STATE_RANK[fit.state] || (f.progress.done > fit.progress.done)) fit = f;
      }
      if (fit) used.add(fit.car.id);
      return { car, surface, ratio, turbo, why, any: want.any, fit, done: !!(fit && fit.state === 'built') };
    });
  }

  // Your races added up: overall, per track, per car. `races` are /v2/user/races entries.
  function rcRaceSummary(races, me, trackName) {
    const all = { n: 0, official: 0, wins: 0, podiums: 0, crashes: 0, posSum: 0, posN: 0, skill: 0 };
    const tracks = new Map(), cars = new Map();
    const add = (m, k, init) => { if (!m.has(k)) m.set(k, { ...init }); return m.get(k); };
    const rows = [];
    for (const r of races || []) {
      if (r.status !== 'finished') continue;
      const mine = (r.results || []).find(x => x.driver_id === me);
      if (!mine) continue;
      const t = add(tracks, r.track_id, { id: r.track_id, name: trackName(r.track_id), n: 0, wins: 0, posSum: 0, posN: 0, skill: 0, best: null, laps: 0 });
      const c = add(cars, mine.car_item_name, { name: mine.car_item_name, n: 0, wins: 0, posSum: 0, posN: 0, crashes: 0 });
      for (const s of [all, t, c]) {
        s.n++;
        if (mine.position === 1) s.wins++;
        if (mine.position) { s.posSum += mine.position; s.posN++; }
      }
      if (r.is_official) all.official++;
      if (mine.position && mine.position <= 3) all.podiums++;
      if (mine.has_crashed) { all.crashes++; c.crashes++; }
      all.skill += r.skill_gain || 0;
      t.skill += r.skill_gain || 0;
      t.laps += r.laps || 0;
      if (mine.best_lap_time && (t.best === null || mine.best_lap_time < t.best)) t.best = mine.best_lap_time;
      rows.push({ id: r.id, at: r.schedule.start * 1000, track: t.name, laps: r.laps, official: r.is_official, pos: mine.position, of: (r.results || []).length || r.participants.current, car: mine.car_item_name, crashed: !!mine.has_crashed, lap: mine.best_lap_time, time: mine.race_time, skill: r.skill_gain });
    }
    const avg = s => (s.posN ? s.posSum / s.posN : null);
    return {
      all: { ...all, avgPos: avg(all) },
      tracks: [...tracks.values()].map(t => ({ ...t, avgPos: avg(t), skillPerRace: t.n ? t.skill / t.n : 0 })).sort((a, b) => b.n - a.n),
      cars: [...cars.values()].map(c => ({ ...c, avgPos: avg(c) })).sort((a, b) => b.n - a.n),
      rows: rows.sort((a, b) => b.at - a.at),
    };
  }

  // Your class: the higher of your last official race's class and what your racing points give.
  function rcClassFrom(races, points) {
    const last = (races || []).filter(r => r.is_official && r.requirements && r.requirements.driver_class).sort((a, b) => b.schedule.start - a.schedule.start)[0];
    const a = last ? last.requirements.driver_class : 'E', b = rcClassOf(points);
    return RC_RANK[a] >= RC_RANK[b] ? a : b;
  }

  // The car to bring to a race you're in (Garage tab, the box on Torn's racing page in the app and in
  // the userscript). Class A with upgrades: the best full build if you have that car (with a fitting
  // setup), else the guide's Class A stock pick. Otherwise (Classes E–B, or a stock race): the guide's
  // stock pick for the class the race allows. -> { track, type, laps, official, stock, status, start,
  // mine, want: { car, carId, label, why, have } | null, swap, right, note }
  function rcRecommend(race, { cars, ups, cls, meId, trackName }) {
    const track = trackName(race.track_id) || `Track ${race.track_id}`;
    const type = RC_TYPES[(RC_TRACKS[track] || [])[1]] || '';
    const req = race.requirements || {};
    const stock = !!req.requires_stock_car;
    const own = (cars || []).filter(c => !c.is_removed);
    const mineR = (race.results || []).find(x => x.driver_id === meId) || null;
    const out = { track, type, laps: race.laps, official: !!race.is_official, stock, status: race.status, start: (race.schedule && race.schedule.start) || 0, mine: mineR ? mineR.car_item_name : '', want: null, swap: false, right: false, note: '' };
    if (req.car_item_id) { out.note = 'This race sets the car.'; return out; }
    const eff = req.car_class || cls;
    const dirt = /dirt/i.test(type);
    // Which of your copies of a model: the one built for this surface, else an unbuilt one, else any.
    const copy = model => {
      const list = own.filter(c => c.car_item_name === model);
      if (stock) return list[0] || null;
      const b = c => rcCarBuild(c, ups).surface;
      return list.find(c => b(c) === (dirt ? 'D' : 'T')) || list.find(c => !b(c)) || list[0] || null;
    };
    // The best build counts once it's built, or nearly (80% of its parts); a car still far from it
    // loses to your car built for this surface.
    const best = !stock && eff === 'A' ? rcTrackStatus(track, own, ups) : null;
    const bp = best && best.fit && best.fit.state !== 'other' ? best.fit.progress : null;
    if (bp && bp.done >= 0.8 * bp.total) {
      out.want = { car: best.car, carId: best.fit.car.id, label: `${best.surface} ${best.ratio} ${best.turbo}`, why: best.fit.state === 'built' ? 'best full build' : `best build, ${bp.done}/${bp.total} parts`, have: true };
    }
    if (!out.want) {
      const s = rcStockPick(eff, track);
      if (!s) { out.note = `No guide pick for ${type.toLowerCase() || 'this track'} at Class ${eff}.`; return out; }
      const c = copy(s.car);
      out.want = { car: s.car, carId: c ? c.id : 0, label: '', why: s.why, have: !!c };
      if (best) out.note = `Best full build: ${best.car} ${best.surface} ${best.ratio} ${best.turbo}${bp ? ` (yours ${bp.done}/${bp.total})` : ''}.`;
    }
    if (mineR && out.want.have) {
      const same = out.want.carId && mineR.car_id ? mineR.car_id === out.want.carId : mineR.car_item_name === out.want.car;
      out.right = same;
      out.swap = !same && race.status === 'open';
    }
    return out;
  }

  // The box on Torn's racing page (app tabs and userscript): its style and contents.
  const RC_CARD_CSS = `:host{all:initial}*{box-sizing:border-box}
  .c{position:fixed;right:10px;bottom:10px;width:290px;max-width:calc(100vw - 20px);background:#1e1c19;color:#f6f1e9;border:1px solid #b07a22;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.55);font:13px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif;z-index:2147483001;pointer-events:auto}
  .h{display:flex;align-items:center;gap:6px;padding:6px 10px;cursor:pointer;user-select:none}
  .h b{flex:1;color:#e9cf9f;font-size:13px}.h span{color:#a99d8c;font-size:12px}
  .b{padding:0 10px 9px}.c.min .b{display:none}
  .m{color:#a99d8c;font-size:12px}.bad{color:#ff7b72;font-weight:600}.good{color:#7ee787;font-weight:600}
  .k{display:inline-block;padding:0 6px;border-radius:8px;background:#16263a;color:#8cc4ff;font-size:11px;margin-left:4px}`;
  function rcCardHtml(rec, opts = {}) {
    const e = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const head = sub => `<div class="h" data-min><b>Racing · Mentat</b><span>${e(sub)}</span></div>`;
    if (opts.error) return `${head('')}<div class="b"><span class="bad">${e(opts.error)}</span></div>`;
    if (!rec) return `${head('not in a race')}<div class="b m">${opts.loading ? 'Checking your races…' : 'Join a race: the car to bring shows here.'}</div>`;
    const now = opts.now || Date.now();
    const mins = rec.start ? Math.round((rec.start * 1000 - now) / 60000) : 0;
    const when = rec.status === 'open' ? (rec.start && mins > 0 ? `starts in ${mins} min` : 'starting') : 'racing now';
    const w = rec.want;
    return `${head(rec.track)}<div class="b">
      <div><b>${e(rec.track)}</b> · ${e(rec.laps)} laps${rec.type ? ` · ${e(rec.type)}` : ''}${rec.stock ? ' · stock' : ''}</div>
      <div class="m">${rec.official ? 'Official' : 'Custom'} · ${e(when)}</div>
      ${rec.mine ? `<div>Your car: <b>${e(rec.mine)}</b></div>` : ''}
      ${w ? `<div>Bring: <b>${e(w.car)}</b>${w.label ? `<span class="k">${e(w.label)}</span>` : ''} <span class="m">${e(w.why)}</span></div>` : ''}
      ${w && !w.have ? '<div class="m">Not in your garage.</div>' : ''}
      ${rec.swap ? `<div class="bad">Swap to your ${e(w.car)} before it starts.</div>` : rec.right ? '<div class="good">Right car.</div>' : ''}
      ${rec.note ? `<div class="m">${e(rec.note)}</div>` : ''}
    </div>`;
  }

  // Lap time: seconds → m:ss.cc
  const rcLap = s => { if (s === null || s === undefined || !Number.isFinite(Number(s))) return ''; const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r.toFixed(2).padStart(5, '0')}`; };

  // Your race before it finishes (verified live 2026-12-12): /v2/user races lists a race only once it's
  // finished. While you wait, your Racing icon (/v2/user icons, id 17: "Waiting for a race to start")
  // has the start time in `until`, and /v2/racing/races?cat=…&from=T&to=T lists the races starting that
  // second (one, in the test). Two starting the same second only count if they're the same track and laps.
  const RC_ICON = 17;
  const rcRaceIcon = icons => (Array.isArray(icons) ? icons : []).find(i => i && i.id === RC_ICON) || null;
  const rcWaiting = icon => !!icon && /wait/i.test(String(icon.description || ''));
  function rcPickRace(races, start) {
    const c = (races || []).filter(r => r && r.schedule && r.schedule.start === start && r.status !== 'finished');
    if (!c.length) return null;
    return c.every(r => r.track_id === c[0].track_id && r.laps === c[0].laps) ? c[0] : null;
  }

  if (typeof module !== 'undefined') {
    module.exports = { RC_TRACKS, RC_TYPES, RC_BEST, RC_ORDER, RC_CLASSES, RC_RANK, RC_CARD_CSS, rcClassOf, rcClassFrom, rcRecommend, rcCardHtml, rcStockPick, rcCarBuild, rcFullBuild, rcProgress, rcFit, rcBestFit, rcTrackStatus, rcOrderStatus, rcRaceSummary, rcLap, RC_ICON, rcRaceIcon, rcWaiting, rcPickRace };
  }
  // ==/RacingMath==

  const HUB = mentatHub({ id: 'racing', name: 'Racing', version: VERSION, guide: GUIDE, panel: true, order: 5 });
  if (HUB.dup || !HUB.on) return;
  const onRacing = () => /(^|[?&])sid=racing\b/i.test(location.search) && /\/page\.php$/i.test(location.pathname);
  HUB.onOpen = () => { if (!onRacing()) location.href = RACING_URL; else { setMin(false); tick(true); } };
  if (!onRacing()) return;

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`race.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`race.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`race.${k}`, d)) ?? d;
        const v = localStorage.getItem(`mentat.race.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`race.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`race.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`race.${k}`, v);
        else localStorage.setItem(`mentat.race.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  let key = pdaKey || await store.get('key', '') || await mentatKey.get(); // or the all-in-one's shared key

  // ---- Torn API with your key ----
  let pausedUntil = 0;
  async function torn(path) {
    if (!key) throw new Error('nokey');
    if (Date.now() < pausedUntil) throw new Error('Waiting for Torn');
    const r = await fetch(`https://api.torn.com${path}${path.includes('?') ? '&' : '?'}key=${key}&comment=Mentat`);
    const d = await r.json();
    if (d && d.error) {
      const code = d.error.code;
      if (code === 2 && !pdaKey) { key = ''; await store.set('key', ''); mentatKey.clear(); throw new Error('nokey'); }
      if (code === 5) pausedUntil = Date.now() + MIN;
      if ([8, 9, 14].includes(code)) pausedUntil = Date.now() + 5 * MIN;
      const e = new Error(`Torn says: ${d.error.error}`);
      e.code = code;
      throw e;
    }
    return d;
  }

  // ---- The box ----
  const host = document.createElement('div');
  host.id = 'mentat-racing';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${RC_CARD_CSS}
    .f{display:flex;gap:6px;margin-top:6px}.f input{flex:1;min-width:0;padding:5px 7px;border-radius:6px;border:1px solid #6b6052;background:#2c2924;color:#f6f1e9;font:12.5px ui-monospace,Consolas,monospace}
    .f button{padding:5px 9px;border-radius:6px;border:1px solid #c99a4a;background:#9a6a1f;color:#fff;font:600 12.5px inherit;font-family:inherit;cursor:pointer}</style><div class="c"></div>`;
  const card = root.querySelector('.c');
  const MINKEY = 'mentat.racing.min';
  function setMin(on) { card.classList.toggle('min', on); try { localStorage.setItem(MINKEY, on ? '1' : ''); } catch (e) { /* storage off */ } }
  try { card.classList.toggle('min', localStorage.getItem(MINKEY) === '1'); } catch (e) { /* storage off */ }
  document.documentElement.appendChild(host);
  HUB.onOff = () => { host.remove(); clearInterval(timer); };

  card.addEventListener('click', async e => {
    if (e.target.closest('[data-min]')) { setMin(!card.classList.contains('min')); return; }
    if (e.target.closest('[data-save]')) {
      const v = (root.querySelector('[data-key]').value || '').trim();
      if (!/^[A-Za-z0-9]{16}$/.test(v)) { err = 'That isn\'t a Torn API key (16 letters and digits).'; draw(); return; }
      key = v; await store.set('key', v); await mentatKey.set(v); err = ''; tick(true);
    }
  });

  let stat = await store.get('static', null); // { at, carupgrades, tracks }
  let me = null, err = '', busy = false, at = 0;
  function draw() {
    if (!key) {
      card.innerHTML = `<div class="h" data-min><b>Racing · Mentat</b><span>needs your key</span></div><div class="b"><div class="m">Your Torn API key (Minimal is enough). Kept on this device, sent only to api.torn.com.</div><div class="f"><input data-key type="password" autocomplete="off" placeholder="API key"><button data-save>Save</button></div>${err ? `<div class="bad">${err}</div>` : ''}</div>`;
      return;
    }
    if (err && !me) { card.innerHTML = rcCardHtml(null, { error: err }); return; }
    if (!me || !stat) { card.innerHTML = rcCardHtml(null, { loading: true }); return; }
    const race = (me.races || []).find(r => r.status === 'open' || r.status === 'in_progress') || me.waitRace;
    if (!race) { card.innerHTML = rcCardHtml(null); return; }
    const names = new Map((stat.tracks || []).map(t => [t.id, t.title]));
    const ps = (me.personalstats && me.personalstats.racing) || {};
    const rec = rcRecommend(race, { cars: me.enlistedcars || [], ups: stat.carupgrades || [], cls: rcClassFrom(me.races, ps.points || 0), meId: me.player_id || (me.profile && me.profile.id) || 0, trackName: id => names.get(id) });
    card.innerHTML = rcCardHtml(rec);
  }

  // The race your Racing icon is waiting for (rcPickRace), kept as running once it starts.
  let wait = null; // { start, race, cat }
  async function waitingRace(m) {
    if ((m.races || []).some(r => r.status === 'open' || r.status === 'in_progress')) return null;
    const icon = rcRaceIcon(m.icons);
    if (!icon) { wait = null; return null; }
    if (!rcWaiting(icon)) return wait && wait.race ? Object.assign({}, wait.race, { status: 'in_progress' }) : null;
    const start = Number(icon.until) || 0;
    if (!start) return null;
    const cats = wait && wait.start === start && wait.cat === 'custom' ? ['custom', 'official'] : ['official', 'custom'];
    for (const cat of cats) {
      const r = await torn(`/v2/racing/races?cat=${cat}&from=${start}&to=${start}&limit=100`);
      const race = rcPickRace(r.races, start);
      if (race) { wait = { start, race, cat }; return race; }
      if ((r.races || []).some(x => x && x.schedule && x.schedule.start === start)) break; // two different races that second
    }
    wait = null;
    return null;
  }

  async function tick(force) {
    if (busy || !key || document.hidden) { draw(); return; }
    if (!force && Date.now() - at < MIN) { draw(); return; }
    busy = true;
    try {
      if (!stat || Date.now() - stat.at > 7 * 24 * 60 * MIN) {
        const s = await torn('/v2/racing?selections=carupgrades,tracks');
        stat = { at: Date.now(), carupgrades: s.carupgrades || [], tracks: s.tracks || [] };
        await store.set('static', stat);
      }
      const q = '/v2/user?selections=basic,enlistedcars,races,personalstats&cat=racing&limit=20&sort=DESC';
      let m;
      try { m = await torn(q.replace('personalstats', 'personalstats,icons')); } catch (e) {
        if (e.code !== 16) throw e;
        m = await torn(q); // a key that can't read icons
      }
      m.waitRace = await waitingRace(m);
      me = m;
      at = Date.now();
      err = '';
    } catch (e) { err = e.message === 'nokey' ? '' : (e.message || 'Couldn\'t reach Torn'); at = Date.now() - MIN / 2; }
    busy = false;
    draw();
  }
  draw();
  tick(true);
  const timer = setInterval(() => tick(false), 10 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(false); });
})();
