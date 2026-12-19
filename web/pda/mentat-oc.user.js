// ==UserScript==
// @name         Mentat OC manager
// @namespace    mentat.example.com
// @version      1.0.5
// @description  On Torn's faction Crimes page: flagged OCs (firing late, low success, missing items), suggestions to move people so more OCs fill, and who isn't in an OC. The same as Mentat's OC manager. For leadership and OC managers on the faction's Mentat server. Works in Torn PDA and in browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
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
// @downloadURL  https://mentat.example.com/pda/mentat-oc.user.js
// @updateURL    https://mentat.example.com/pda/mentat-oc.meta.js
// ==/UserScript==

// What it does (the user's request, 2026-12-15): on Torn's faction Crimes page (factions.php, #/tab=crimes)
// a panel shows what Mentat's Leadership → OC manager shows: OCs that will fire late (a member abroad,
// flying, in jail or in hospital past the ready time), members below the success minimum or missing
// their slot's item, suggestions to move people so more OCs fill, and members not in an OC. The flags
// and suggestions are the app's own (src/ui/oc-math.js, copied in below by scripts/pda-build.js).
// It only displays: it never reads, changes or clicks anything on Torn's pages.
// Data: everything comes from the faction's Mentat server, which reads the OCs with its own key
// (GET lead/oc once a minute while the panel shows, lead/oc/history every 10 minutes). Only leadership
// and the OC managers an admin picked get it; for anyone else it stays quiet. No Torn API calls.
// Your key: Torn PDA's signs you in to Mentat; in a browser the one you enter, sent only to sign in. In
// "Mentat (all tools)" it's kept in the script's storage so the other tools sign in with it too (and this
// one with theirs); signing out clears it. The Mentat session is kept on this device until you sign out.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__mentatOc) return;
  window.__mentatOc = true;

  const VERSION = '1.0.5';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/#oc`;
  const OC_URL = 'https://www.torn.com/factions.php?step=your&type=1#/tab=crimes';
  const IN_ALL = typeof MENTAT_ALL !== 'undefined';
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const SEC = 1000, MIN = 60 * SEC;
  // The server writes its own address over this placeholder when it serves the script; a copy taken
  // from the project folder (or pasted) still has it and can't reach anything.
  const UNSERVED = /mentat\.example\.com/.test(SERVER);
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM, MENTAT_ALL */
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;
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

  // ==OcMath== (copied in from src/ui/oc-math.js by scripts/pda-build.js; edit it there)
  /* exported ocAnalyze, ocNeed, ocHistory, ocShuffle */
  // OC manager maths (ui/ocmanager.js shows it): flags in the faction's organized crimes, from the
  // Mentat server's reading (server/oc.js, GET lead/oc).
  //   low CPR    a joined member's checkpoint pass rate is below the threshold (per OC name, else the default),
  //              except in OCs of the levels set to be ignored (settings.ignoreLevels)
  //   item       a joined member's slot needs an item they don't have (item_requirement.is_available false)
  //   not in OC  a member Torn doesn't count as in an OC (is_in_oc) who isn't in any open or planning slot
  //   late       an in-progress OC whose member can't be back in Torn by the time it's ready (the user,
  //              2026-12-15: OCs don't fire while a member is abroad, in jail or in hospital): sure =
  //              their earliest return (server/oc.js awayOf: release time, or airstrip flight home) is
  //              after it; maybe = only their latest return is. Every level (ignoreLevels is for success).

  // The minimum success chance for an OC by name.
  const ocNeed = (settings, name) => {
    const p = (settings && settings.perCrime) || {};
    return Number.isFinite(p[name]) ? p[name] : (settings && Number.isFinite(settings.minCpr) ? settings.minCpr : 70);
  };

  function ocAnalyze(v, now = Date.now()) {
    const settings = (v && v.settings) || { minCpr: 70, perCrime: {} };
    const excused = (v && v.excused) || {};
    const members = (v && v.members) || [];
    const byId = new Map(members.map(m => [m.id, m]));
    const flags = [];
    const inCrime = new Map(); // pid -> [{ crime, slot }]
    const crimes = ((v && v.crimes) || []).filter(c => c.status === 'Recruiting' || c.status === 'Planning').map(c => {
      const need = ocNeed(settings, c.name);
      const ignored = (settings.ignoreLevels || []).includes(c.difficulty);
      let low = 0, missing = 0, filled = 0, progress = 0, late = 0, lateBy = 0;
      const fireAt = Math.max(c.readyAt || 0, now);
      const slots = c.slots.map(s => {
        const out = { ...s, low: false, missing: false };
        if (s.user) {
          filled++;
          progress += s.user.progress || 0;
          if (!inCrime.has(s.user.id)) inCrime.set(s.user.id, []);
          inCrime.get(s.user.id).push({ crime: c, slot: s });
          const m = byId.get(s.user.id) || { id: s.user.id, name: s.user.name };
          if (!ignored && s.cpr !== null && s.cpr !== undefined && s.cpr < need) {
            out.low = true; low++;
            flags.push({ kind: 'cpr', member: m, crime: c, slot: s, cpr: s.cpr, need });
          }
          if (s.item && !s.item.have) {
            out.missing = true; missing++;
            flags.push({ kind: 'item', member: m, crime: c, slot: s, itemId: s.item.id, reusable: s.item.reusable });
          }
          const a = m.away;
          if (c.status === 'Planning' && c.readyAt && a) {
            const sure = a.earliest > fireAt + 60e3;
            if (sure || (a.latest && a.latest > fireAt + 60e3)) {
              out.late = sure ? 'sure' : 'maybe'; late++;
              if (sure) lateBy = Math.max(lateBy, a.earliest - c.readyAt);
              flags.push({ kind: 'late', member: m, crime: c, slot: s, away: a, sure, by: (sure ? a.earliest : a.latest) - c.readyAt });
            }
          }
        }
        return out;
      });
      const open = slots.length - filled;
      return {
        ...c, slots, need, ignored, low, missing, late, lateBy, filled, open,
        progress: filled ? progress / filled : 0,
        ready: c.status === 'Planning' && c.readyAt && c.readyAt <= now,
        issues: low + missing + late,
      };
    });
    // Two lists (the user, 2026-12-15): recruiting by open slots (fewest first), in progress by time
    // left (least first; past ready first of all).
    const recruiting = crimes.filter(c => c.status === 'Recruiting')
      .sort((a, b) => a.open - b.open || (a.expiredAt || Infinity) - (b.expiredAt || Infinity) || b.difficulty - a.difficulty);
    const inProgress = crimes.filter(c => c.status === 'Planning')
      .sort((a, b) => (a.readyAt || Infinity) - (b.readyAt || Infinity) || b.difficulty - a.difficulty);
    // Late first (sure before maybe, then the soonest OC), then low chance (lowest first), then missing items.
    const rank = f => (f.kind === 'late' ? (f.sure ? 0 : 1) : f.kind === 'cpr' ? 2 : 3);
    flags.sort((a, b) => rank(a) - rank(b) || (a.kind === 'late' ? a.crime.readyAt - b.crime.readyAt : 0) || (a.kind === 'cpr' ? (a.cpr - a.need) - (b.cpr - b.need) : 0) || String(a.member.name).localeCompare(String(b.member.name)));
    const free = members.filter(m => !m.inOc && !inCrime.has(m.id));
    // Longest without an OC first; never seen in one before anyone with a date.
    const freeSort = (a, b) => ((a.lastOc && a.lastOc.at) || 0) - ((b.lastOc && b.lastOc.at) || 0) || a.name.localeCompare(b.name);
    const notInOc = free.filter(m => !excused[m.id]).sort(freeSort);
    const excusedList = free.filter(m => excused[m.id]).sort(freeSort).map(m => ({ ...m, excuse: excused[m.id] }));
    return {
      crimes: [...inProgress, ...recruiting], recruiting, inProgress, flags, notInOc, excused: excusedList, inCrime,
      counts: {
        planning: crimes.filter(c => c.status === 'Planning').length,
        recruiting: crimes.filter(c => c.status === 'Recruiting').length,
        open: crimes.reduce((a, c) => a + c.open, 0),
        members: members.length,
        inOc: members.filter(m => m.inOc || inCrime.has(m.id)).length,
        low: flags.filter(f => f.kind === 'cpr').length,
        missing: flags.filter(f => f.kind === 'item').length,
        late: new Set(flags.filter(f => f.kind === 'late').map(f => f.crime.id)).size,
        notInOc: notInOc.length,
        excused: excusedList.length,
      },
    };
  }

  // ---- History (the user, 2026-12-15: "how many OCs they've been in and how consistent they are") ----
  // past: the server's past OCs [{ id, name, level, status, at, members: [[pid, joinedAt]] }];
  // current: the running OCs (ocAnalyze().crimes). Per member over the last `days` (from when they
  // joined the faction, or when the history starts, if later):
  //   ocs / ok / failed / expired   OCs that ended in the window (expired = never ran)
  //   inOc        share of that time spent in an OC slot (joined → ended, or → now for a running one)
  //   gap         average time between leaving one OC and joining the next (ms; null with < 2 OCs)
  //   free        time since their last OC ended, if they're in none now
  //   top         highest OC level they've joined (also used by ocShuffle)
  function ocHistory(past, current, members, days, now = Date.now(), from = 0) {
    const spans = new Map(); // pid -> [[start, end, status, level]]
    const add = (pid, start, end, status, level) => { if (!spans.has(pid)) spans.set(pid, []); spans.get(pid).push([start, end, status, level]); };
    for (const c of past || []) for (const [pid, joined] of c.members || []) add(pid, joined || c.at, c.at, c.status, c.level || 0);
    for (const c of current || []) for (const s of c.slots || []) if (s.user) add(s.user.id, s.user.joinedAt || now, now, 'running', c.difficulty || 0);
    const rows = (members || []).map(m => {
      const w0 = Math.max(now - days * 86400e3, now - (m.days || 0) * 86400e3 - 86400e3, from || 0);
      const all = (spans.get(m.id) || []).sort((a, b) => a[0] - b[0]);
      const inWin = all.filter(x => x[1] > w0);
      const ended = inWin.filter(x => x[2] !== 'running');
      // Time in a slot: overlapping spans merged, clipped to the window.
      let covered = 0, cs = 0, ce = 0;
      for (const [a, b] of inWin) {
        const s0 = Math.max(a, w0), e0 = Math.min(b, now);
        if (e0 <= s0) continue;
        if (s0 > ce) { covered += ce - cs; cs = s0; ce = e0; } else ce = Math.max(ce, e0);
      }
      covered += ce - cs;
      const gaps = [];
      for (let i = 1; i < inWin.length; i++) { const g = inWin[i][0] - Math.max(...inWin.slice(0, i).map(x => x[1])); if (g > 0) gaps.push(g); }
      const running = all.some(x => x[2] === 'running');
      const lastEnd = all.length ? Math.max(...all.map(x => x[1])) : 0;
      return {
        id: m.id, name: m.name, position: m.position, days: m.days, last: m.last,
        ocs: ended.length,
        ok: ended.filter(x => x[2] === 'Successful').length,
        failed: ended.filter(x => x[2] === 'Failure').length,
        expired: ended.filter(x => x[2] === 'Expired' || x[2] === 'expired').length,
        running,
        inOc: now > w0 ? covered / (now - w0) : 0,
        gap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
        free: running || !lastEnd ? 0 : now - lastEnd,
        top: all.reduce((a, x) => Math.max(a, x[3]), 0),
        since: w0,
      };
    });
    return rows;
  }

  // ---- Shuffle suggestions (the user, 2026-12-15) ----
  // Fill as many recruiting OCs as possible: members not in an OC, and members moved from other
  // recruiting OCs, into the open slots. Rule from the user: people usually can't go higher, but can go
  // lower, so someone goes only into an OC at or below the highest level they've joined (top).
  // Greedy: the OC with the fewest open slots that can be filled is filled first; free members before
  // moves; moves come from the OC with the most open slots, least planned first; whoever has the lowest
  // top that still fits goes first (keeps the high-level people for high-level OCs). Excused members
  // aren't suggested. Members with no OC history have no known level: listed apart.
  function ocShuffle(result, topOf) {
    const tops = topOf || new Map();
    const ocs = result.recruiting.map(c => ({
      c, level: c.difficulty || 0,
      open: c.slots.filter(s => !s.user).map(s => ({ pos: s.pos, item: s.item })),
      members: c.slots.filter(s => s.user).map(s => ({ id: s.user.id, name: s.user.name, pos: s.pos, progress: s.user.progress || 0 })),
      done: false, gave: false,
    }));
    const free = result.notInOc.map(m => ({ id: m.id, name: m.name, top: tops.get(m.id) || 0 }));
    const unknown = free.filter(m => !m.top);
    let pool = free.filter(m => m.top);
    for (const o of ocs) for (const m of o.members) m.top = Math.max(tops.get(m.id) || 0, o.level);
    const plans = [];
    for (;;) {
      const targets = ocs.filter(o => !o.done && !o.gave && o.open.length && o.members.length).sort((a, b) => a.open.length - b.open.length || b.level - a.level);
      let made = null;
      for (const t of targets) {
        const fits = x => x.top >= t.level;
        const cands = [
          ...pool.filter(fits).map(m => ({ m, from: null })),
          ...ocs.filter(o => o !== t && !o.done).flatMap(o => o.members.filter(fits).map(m => ({ m, from: o }))),
        ];
        if (cands.length < t.open.length) continue;
        cands.sort((a, b) => (a.from ? 1 : 0) - (b.from ? 1 : 0)
          || (a.from && b.from ? b.from.open.length - a.from.open.length || a.m.progress - b.m.progress : 0)
          || a.m.top - b.m.top || String(a.m.name).localeCompare(String(b.m.name)));
        const pick = cands.slice(0, t.open.length);
        made = { oc: t.c, moves: pick.map((p, i) => ({ id: p.m.id, name: p.m.name, to: t.open[i].pos, item: t.open[i].item, from: p.from ? { oc: p.from.c, pos: p.m.pos, progress: p.m.progress } : null })) };
        for (const p of pick) {
          if (p.from) { p.from.members = p.from.members.filter(x => x !== p.m); p.from.open.push({ pos: p.m.pos, item: null }); p.from.gave = true; }
          else pool = pool.filter(x => x !== p.m);
        }
        t.done = true;
        break;
      }
      if (!made) break;
      plans.push(made);
    }
    return {
      plans,
      filled: plans.length,
      emptied: ocs.filter(o => o.gave && !o.members.length).map(o => o.c),
      left: pool,
      unknown,
    };
  }

  if (typeof module !== 'undefined') module.exports = { ocAnalyze, ocNeed, ocHistory, ocShuffle };
  // ==/OcMath==

  const HUB = mentatHub({ id: 'oc', name: 'OC manager', version: VERSION, guide: GUIDE, panel: true, order: 6 });
  if (HUB.dup || !HUB.on) return;
  const onCrimes = () => /\/factions\.php$/i.test(location.pathname) && /tab=crimes/i.test(location.hash);
  let wanted = false; // opened from the hub on another page
  HUB.onOpen = () => { if (!onCrimes() && !wanted) { location.href = OC_URL; return; } wanted = true; show(); setMin(false); tick(true); };
  if (!/\/factions\.php$/i.test(location.pathname)) {
    // Not the faction page: nothing runs until the hub's "open" asks for it.
    HUB.onOpen = () => { location.href = OC_URL; };
    return;
  }

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`oc.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`oc.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`oc.${k}`, d)) ?? d;
        const v = localStorage.getItem(`mentat.oc.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`oc.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`oc.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`oc.${k}`, v);
        else localStorage.setItem(`mentat.oc.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };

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
  async function server(method, path, body) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (session) headers.Authorization = `Bearer ${session}`;
    const r = await xhr(method, `${SERVER}/api/v1/${path}`, headers, method === 'POST' ? JSON.stringify(body || {}) : undefined);
    return { status: r.status, json: parse(r.text) };
  }

  // ---- Sign-in: the Mentat server checks you're in the faction, then forgets the key ----
  let session = await store.get('session', '');
  let signError = '';
  async function signIn(key) {
    signError = '';
    let r;
    try { r = await server('POST', 'login', { key, device: isPda ? 'Torn PDA OC manager' : 'OC manager (browser)' }); } catch (x) { signError = `Couldn't reach the Mentat server (${(x && x.message) || 'network'}).`; return false; }
    if (r.status === 200 && r.json && r.json.session) { session = r.json.session; await store.set('session', session); if (!pdaKey) await mentatKey.set(key); return true; }
    signError = (r.json && r.json.error) || "Couldn't sign in. Try again.";
    return false;
  }
  async function signOut() {
    if (session) server('POST', 'logout', {}).catch(() => {});
    session = ''; access = null; view = null; hist = null;
    await store.set('session', '');
    if (!pdaKey) await mentatKey.clear();
    draw();
  }

  // ---- The panel ----
  const host = document.createElement('div');
  host.id = 'mentat-oc';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>:host{all:initial}*{box-sizing:border-box}
    .c{position:fixed;right:10px;bottom:10px;width:400px;max-width:calc(100vw - 20px);max-height:calc(100vh - 80px);display:flex;flex-direction:column;background:#1e1c19;color:#f6f1e9;border:1px solid #b07a22;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.55);font:13px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif;pointer-events:auto}
    .c[hidden]{display:none}
    .h{display:flex;align-items:center;gap:6px;padding:7px 10px;cursor:move;user-select:none;-webkit-user-select:none;touch-action:none;border-bottom:1px solid #3a332b}
    .c.min .h{border-bottom:0}
    .h b{flex:1;color:#e9cf9f;font-size:13.5px}
    .b{padding:6px 10px 10px;overflow-y:auto;flex:1;min-height:0;scrollbar-color:#5a5145 transparent;scrollbar-width:thin}
    .b::-webkit-scrollbar{width:8px}.b::-webkit-scrollbar-thumb{background:#5a5145;border-radius:4px}.b::-webkit-scrollbar-track{background:transparent}.c.min .b{display:none}
    .rz{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 0 55%,#8a7a62 55% 62%,transparent 62% 72%,#8a7a62 72% 79%,transparent 79%);border-bottom-right-radius:10px}
    .c.min .rz{display:none}
    .pl{display:inline-block;padding:0 7px;border-radius:9px;font-size:11px;font-weight:600;white-space:nowrap;background:#3a332b;color:#e6dccd}
    .pl.bad{background:#4a1f1c;color:#ff9b93}.pl.warn{background:#4a3517;color:#ffc77a}.pl.ok{background:#1f3a1f;color:#8fe08a}.pl.info{background:#16263a;color:#8cc4ff}
    h4{margin:10px 0 4px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:#cbb593;display:flex;gap:6px;align-items:center}
    h4:first-child{margin-top:2px}
    .it{padding:5px 8px;margin-bottom:4px;border-radius:6px;background:#26221d;border-left:3px solid #5a5145}
    .it.bad{border-left-color:#e5534b}.it.warn{border-left-color:#e8912d}.it.go{border-left-color:#57a64a}
    .m{color:#b9ad9c;font-size:12px}.bad-t{color:#ff8a80;font-weight:600}.warn-t{color:#ffc77a;font-weight:600}
    a{color:#8cc4ff;text-decoration:none}a:hover{text-decoration:underline}
    .free{display:flex;flex-wrap:wrap;gap:4px}
    .free .it{margin:0;flex:1 1 160px}
    .f{display:flex;gap:6px;margin-top:6px}.f input{flex:1;min-width:0;padding:6px 8px;border-radius:6px;border:1px solid #6b6052;background:#2c2924;color:#f6f1e9;font:12.5px ui-monospace,Consolas,monospace}
    button{padding:5px 9px;border-radius:6px;border:1px solid #6b6052;background:#2c2924;color:#f6f1e9;font:600 12px inherit;font-family:inherit;cursor:pointer}
    button.p{border-color:#c99a4a;background:#9a6a1f;color:#fff}
    .ft{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}.ft .m{flex:1}
    @media (max-width:520px){.c{right:6px;left:6px;bottom:6px;width:auto;max-width:none;max-height:65vh}}
  </style><div class="c" hidden><div class="h" data-min><b>OC manager · Mentat</b><span class="hp"></span></div><div class="b"></div><div class="rz" title="Drag to resize" aria-hidden="true"></div></div>`;
  const card = root.querySelector('.c');
  const headPills = root.querySelector('.hp');
  const body = root.querySelector('.b');
  const MINKEY = 'mentat.oc.min';
  function setMin(on) { card.classList.toggle('min', on); try { localStorage.setItem(MINKEY, on ? '1' : ''); } catch (e) { /* storage off */ } fit(); }
  // Moved and resized (the user's request, 2026-12-15): drag the header to move, the corner grip to
  // resize, with a mouse or a finger; a tap on the header still shrinks it. Kept in torn.com's
  // localStorage ('mentat.oc.box': left, top, width, height in px); kept on screen when the window changes.
  const BOXKEY = 'mentat.oc.box';
  let box = null;
  try { box = JSON.parse(localStorage.getItem(BOXKEY) || 'null'); } catch (e) { box = null; }
  const saveBox = () => { try { localStorage.setItem(BOXKEY, JSON.stringify(box)); } catch (e) { /* storage off */ } };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function fit() {
    if (!box) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    box.w = clamp(box.w || 400, 260, Math.max(260, vw - 8));
    box.x = clamp(box.x, 0, Math.max(0, vw - Math.min(box.w, vw)));
    box.y = clamp(box.y, 0, Math.max(0, vh - 40));
    Object.assign(card.style, { left: `${box.x}px`, top: `${box.y}px`, right: 'auto', bottom: 'auto', width: `${box.w}px`, maxWidth: 'none' });
    const min = card.classList.contains('min');
    card.style.height = !min && box.h ? `${clamp(box.h, 140, vh - box.y - 4)}px` : '';
    card.style.maxHeight = `${vh - box.y - 4}px`;
  }
  // The window as it stands now, in px (it starts anchored bottom-right by CSS).
  let draggedAt = 0;
  const here = () => { const r = card.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: box && box.h ? box.h : 0 }; };
  function dragger(el, onMove) {
    let st = null;
    el.addEventListener('pointerdown', ev => {
      if (ev.button > 0 || ev.target.closest('button,a,input')) return;
      st = { x: ev.clientX, y: ev.clientY, moved: false, b: here(), r: card.getBoundingClientRect() };
      try { el.setPointerCapture(ev.pointerId); } catch (x) { /* older browsers */ }
    });
    el.addEventListener('pointermove', ev => {
      if (!st) return;
      const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
      if (!st.moved && Math.hypot(dx, dy) < 6) return;
      st.moved = true;
      ev.preventDefault();
      onMove(st, dx, dy);
    });
    // A drag ends in a click on the header too: that one doesn't shrink it.
    const end = () => { if (!st) return; const s0 = st; st = null; if (s0.moved) { saveBox(); draggedAt = Date.now(); } };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { if (st && st.moved) saveBox(); st = null; });
  }
  try { card.classList.toggle('min', localStorage.getItem(MINKEY) === '1'); } catch (e) { /* storage off */ }
  document.documentElement.appendChild(host);
  // Other Mentat panels share its layer; touching this one brings it to the front (last on the page).
  const raise = () => { if (document.documentElement.lastElementChild !== host) document.documentElement.appendChild(host); };
  card.addEventListener('pointerdown', raise, true);
  dragger(root.querySelector('.h'), (st, dx, dy) => { box = { ...st.b, x: st.b.x + dx, y: st.b.y + dy }; fit(); });
  dragger(root.querySelector('.rz'), (st, dx, dy) => { box = { ...st.b, w: st.r.width + dx, h: st.r.height + dy }; fit(); });
  window.addEventListener('resize', fit);
  fit();
  const show = () => { card.hidden = !(onCrimes() || wanted) || (access && !access.allowed && IN_ALL); };
  HUB.onOff = () => { host.remove(); clearInterval(timer); };

  const e = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const tct = ms => { const d = new Date(ms); const t = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; return d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10) ? t : `${t} ${d.toUTCString().slice(5, 11)}`; };
  const dur = ms => { const m = Math.round(ms / MIN); return m >= 2880 ? `${Math.floor(m / 1440)}d` : m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`; };
  const ago = ms => { const s = (Date.now() - ms) / SEC; return s < 60 ? 'just now' : `${dur(Date.now() - ms)} ago`; };
  const who = (id, name) => `<a href="https://www.torn.com/profiles.php?XID=${Number(id)}" target="_blank" rel="noopener">${e(name)}</a>`;
  const item = id => e((view && view.items && view.items[id]) || `item ${id}`);
  const where = a => (a.kind === 'abroad' ? `in ${a.country || 'another country'}` : a.kind === 'hospital' ? 'in hospital' : a.kind === 'jail' ? 'in jail' : a.kind === 'federal' ? 'in federal jail'
    : a.kind === 'flyingOut' ? `flying to ${a.country || 'another country'}` : a.kind === 'flyingBack' ? `flying back from ${a.country || 'abroad'}` : 'flying');

  let access = null, view = null, hist = null, err = '', busy = false, at = 0, histAt = 0;

  function flagHtml(f) {
    const oc = `${e(f.crime.name)} <span class="m">· ${e(f.slot.pos)}</span>`;
    if (f.kind === 'late') {
      const a = f.away;
      const jailed = ['hospital', 'jail', 'federal'].includes(a.kind);
      const back = jailed ? `out ${tct(a.earliest)} TCT` : f.sure ? `back ${tct(a.earliest)} TCT at the earliest${a.kind === 'abroad' ? ' (airstrip)' : ''}` : `back by ${tct(a.latest)} TCT`;
      const ready = f.crime.readyAt <= Date.now() ? 'OC ready now' : `OC ready ${tct(f.crime.readyAt)}`;
      return `<div class="it bad"><span class="bad-t">${f.sure ? `Late ≥${dur(f.by)}` : 'May be late'}</span> ${who(f.member.id, f.member.name)} ${e(where(a))}<div class="m">${back} · ${ready} · ${oc}</div></div>`;
    }
    if (f.kind === 'cpr') return `<div class="it bad"><span class="bad-t">${f.cpr}%</span> <span class="m">min ${f.need}%</span> ${who(f.member.id, f.member.name)}<div class="m">${oc}</div></div>`;
    return `<div class="it warn"><span class="warn-t">Missing ${item(f.itemId)}</span> ${who(f.member.id, f.member.name)}<div class="m">${oc}</div></div>`;
  }

  function draw() {
    show();
    if (card.hidden) return;
    headPills.innerHTML = '';
    if (UNSERVED) { body.innerHTML = '<div class="bad-t">This copy wasn\'t installed from your Mentat server.</div><div class="m">Install it from your server\'s address + /pda/mentat-oc.user.js (the Copy button on its tools page), not from the project folder.</div>'; return; }
    if (!session) {
      body.innerHTML = pdaKey
        ? `<div class="m">${signError ? `<span class="bad-t">${e(signError)}</span>` : 'Signing in to Mentat…'}</div>`
        : `<div class="m">Sign in to your faction's Mentat server with your Torn API key.</div>
           <div class="f"><input data-key type="password" autocomplete="off" placeholder="API key"><button class="p" data-sign>Sign in</button></div>${signError ? `<div class="bad-t">${e(signError)}</div>` : ''}`;
      return;
    }
    if (access && !access.allowed) { body.innerHTML = '<div class="m">For leadership and OC managers.</div>'; return; }
    if (!view) { body.innerHTML = `<div class="m">${err ? `<span class="bad-t">${e(err)}</span>` : 'Loading your faction\'s OCs…'}</div>`; return; }
    if (view.denied) { body.innerHTML = '<div class="m">The Mentat server\'s key can\'t read the faction\'s OCs: it needs faction API access.</div>'; return; }
    const now = Date.now();
    // Each member's last OC from the history (as the app does), then the flags and suggestions.
    if (hist) {
      const last = new Map();
      for (const x of hist.crimes || []) for (const [id] of x.members || []) if (!last.has(id) || last.get(id).at < x.at) last.set(id, { at: x.at, name: x.name, status: x.status });
      for (const m of view.members) m.lastOc = last.get(m.id) || m.lastOc || null;
    }
    const r = ocAnalyze(view, now);
    const h = hist ? ocHistory(hist.crimes, r.crimes, view.members, 30, now, hist.from) : null;
    const sh = h ? ocShuffle(r, new Map(h.map(x => [x.id, x.top]))) : null;
    const c = r.counts;
    const late = r.flags.filter(f => f.kind === 'late');
    const other = r.flags.filter(f => f.kind !== 'late');
    headPills.innerHTML = `${c.late ? `<span class="pl bad">${c.late} late</span> ` : ''}${other.length ? `<span class="pl warn">${other.length} flag${other.length === 1 ? '' : 's'}</span> ` : ''}${c.notInOc ? `<span class="pl info">${c.notInOc} free</span>` : ''}${!c.late && !other.length && !c.notInOc ? '<span class="pl ok">all good</span>' : ''}`;
    const free = r.notInOc.map(m => `<div class="it">${who(m.id, m.name)}<div class="m">${m.lastOc ? `last OC ${ago(m.lastOc.at)}` : 'no OC seen'}${m.state && m.state !== 'Okay' ? ` · ${e(m.description || m.state)}` : ''}</div></div>`).join('');
    body.innerHTML = `
      <div class="m">${c.recruiting} recruiting${c.open ? ` (${c.open} open slot${c.open === 1 ? '' : 's'})` : ''} · ${c.planning} in progress · ${c.inOc}/${c.members} members in an OC</div>
      ${late.length ? `<h4>Firing late <span class="pl bad">${late.length}</span></h4>${late.map(flagHtml).join('')}` : ''}
      <h4>Needs attention ${other.length ? `<span class="pl warn">${other.length}</span>` : ''}</h4>
      ${other.length ? other.map(flagHtml).join('') : '<div class="m">Nobody below the minimum or missing an item.</div>'}
      ${sh && sh.plans.length ? `<h4>Suggestions <span class="pl ok">fills ${sh.filled}</span></h4>${sh.plans.map(p => `<div class="it go"><b>${e(p.oc.name)}</b> <span class="m">level ${p.oc.difficulty} · ${p.oc.open} open</span>${p.moves.map(m => `<div>${who(m.id, m.name)} → <b>${e(m.to)}</b> <span class="m">${m.from ? `from ${e(m.from.oc.name)}${m.from.progress ? ` (${Math.round(m.from.progress)}% planned)` : ''}` : 'not in an OC'}${m.item ? ` · needs ${item(m.item.id)}` : ''}</span></div>`).join('')}</div>`).join('')}
        ${sh.emptied.length ? `<div class="m">Leaves empty: ${sh.emptied.map(x => e(x.name)).join(', ')}.</div>` : ''}
        <div class="m">Only at or below each member's highest OC level so far.</div>` : ''}
      ${sh && sh.unknown.length ? `<div class="m">No OC history, level unknown: ${sh.unknown.map(m => who(m.id, m.name)).join(', ')}.</div>` : ''}
      <h4>Not in an OC <span class="pl info">${c.notInOc}</span>${c.excused ? ` <span class="m">${c.excused} excused</span>` : ''}</h4>
      ${free ? `<div class="free">${free}</div>` : '<div class="m">Everyone is in an OC.</div>'}
      <div class="ft"><span class="m">Updated ${ago(view.at || at)}${err ? ` · <span class="bad-t">${e(err)}</span>` : ''}</span><button data-refresh ${busy ? 'disabled' : ''}>${busy ? 'Loading…' : 'Refresh'}</button><button data-out>Sign out</button></div>`;
  }

  card.addEventListener('click', async ev => {
    if (ev.target.closest('[data-min]') && !ev.target.closest('button,a,input')) {
      if (Date.now() - draggedAt < 400) return;
      setMin(!card.classList.contains('min'));
      if (!card.classList.contains('min')) tick(false);
      return;
    }
    if (ev.target.closest('[data-refresh]')) { tick(true); return; }
    if (ev.target.closest('[data-out]')) { signOut(); return; }
    if (ev.target.closest('[data-sign]')) {
      const v = (root.querySelector('[data-key]').value || '').trim();
      if (!/^[A-Za-z0-9]{16}$/.test(v)) { signError = "That isn't a Torn API key (16 letters and digits)."; draw(); return; }
      if (await signIn(v)) tick(true); else draw();
    }
  });
  card.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('[data-key]')) root.querySelector('[data-sign]').click(); });

  async function tick(force) {
    show();
    if (busy || card.hidden || document.hidden || UNSERVED) return draw();
    if (!session && !signError) { const k = pdaKey || await mentatKey.get(); if (k) { busy = true; await signIn(k); busy = false; } }
    if (!session) return draw();
    if (!force && Date.now() - at < MIN) return draw();
    busy = true;
    try {
      if (!access || Date.now() - access.at > 5 * MIN) {
        const a = await server('GET', 'lead/access');
        if (a.status === 401) { session = ''; await store.set('session', ''); busy = false; return tick(true); }
        access = { ...(a.json || {}), at: Date.now() };
      }
      if (access.allowed) {
        const v = await server('GET', 'lead/oc');
        if (v.status === 200 && v.json) { view = v.json; err = ''; } else err = (v.json && v.json.error) || `The Mentat server said ${v.status}.`;
        if (Date.now() - histAt > 10 * MIN) {
          const hh = await server('GET', 'lead/oc/history');
          if (hh.status === 200 && hh.json) { hist = hh.json; histAt = Date.now(); }
        }
      }
      at = Date.now();
    } catch (x) { err = `Couldn't reach the Mentat server (${(x && x.message) || 'network'}).`; at = Date.now() - MIN / 2; }
    busy = false;
    draw();
  }

  window.addEventListener('hashchange', () => tick(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(false); });
  const timer = setInterval(() => tick(false), 10 * SEC);
  tick(true);
})();
