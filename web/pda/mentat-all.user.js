// ==UserScript==
// @name         Mentat (all tools)
// @namespace    mentat.example.com
// @version      1.0.41
// @description  Every Mentat tool in one script: war board, Mugger, Deal finder, Racing, OC manager, Bounty Hunter. Each has an on/off switch on the Mentat button. For members of the faction's Mentat server. Torn PDA and browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_notification
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.setClipboard
// @grant        GM.notification
// @connect      mentat.example.com
// @connect      ffscouter.com
// @connect      api.torn.com
// @connect      weav3r.dev
// @downloadURL  https://mentat.example.com/pda/mentat-all.user.js
// @updateURL    https://mentat.example.com/pda/mentat-all.meta.js
// ==/UserScript==

// Built by scripts/pda-build.js from mentat-war.user.js, mentat-mugger.user.js, mentat-deals.user.js, mentat-racing.user.js, mentat-oc.user.js, bounty-hunter.user.js and hub.js; don't edit.
// Each tool works and handles your data exactly as its own script does (see the notes at the top of
// each part below). The shared Mentat button (the hub) switches each one on or off.
const MENTAT_ALL = { url: 'https://mentat.example.com/pda/mentat-all.user.js', name: 'Mentat (all tools)', version: '1.0.41' };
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

// ======== Mentat war board 1.1.21 ========
// What it does: a button over Torn pages opens the war board: the enemy faction's members with
// their status and dibs (claims), and the faction's hit queue with an estimated time for each
// hit. It only displays and links: it never reads, changes or clicks anything on Torn's pages.
// Data:
// - The board itself (enemy, chain, hit queue, dibs, who hit) comes from the Mentat server, which
//   reads Torn with its own key.
// - Torn's API with YOUR key (Torn PDA's key; in a browser, the key you signed in with, kept in the
//   script's own storage until you sign out; inside Mentat, the app's key through its API queue),
//   straight to api.torn.com and only for these:
//     your battle stats (/v2/user/battlestats), about every 30 min while FFScouter is on;
//     the enemy's or your faction's members (/v2/faction/.../members) every 3/5/10 s while Live
//     is on (off by default);
//     the status of FFScouter target search results (/v2/user/{id}/basic) while that tab is open;
//     your energy and drug cooldown (/v2/user?selections=bars,cooldowns[,refills]) about once a minute while
//     energy sharing is on (opt-in, off by default); these readings are sent to the Mentat server.
// - FFScouter (optional, off until turned on) with your FFScouter key, to ffscouter.com only.
// To check you're a member, your key is sent once to the Mentat server, which asks Torn who you
// are and then forgets it; the session it gives back is kept in the script's own storage.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__mentatWar) return;
  window.__mentatWar = true;

  const VERSION = '1.1.21';
  // Inside Mentat the app says where its server is (guide links); otherwise this file's own server.
  const SERVER = (window.__mentatWarEmbed && window.__mentatWarEmbed.site) || 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/war.html`;
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const SEC = 1000;
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_setClipboard, GM_notification, GM, GM_info */
  // Script managers: Torn PDA (PDA_*), Tampermonkey and others (GM_*), and ones with only the
  // newer GM.* functions, like Userscripts on iPad/iPhone Safari (the user's request, 2026-11-22).
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;
  const handler = (typeof GM_info !== 'undefined' && GM_info && GM_info.scriptHandler) || (GM4 && GM4.info && GM4.info.scriptHandler) || '';
  const isPda = typeof PDA_httpGet === 'function';
  // Inside Mentat's desktop app (its War board tab, the user's request 2026-11-26): the app sets
  // window.__mentatWarEmbed before loading this script. Then the board sits in that tab (no button,
  // no sign-in of its own): Mentat server calls go through the app's own sign-in, Torn calls through
  // the app's API queue with the key saved in Mentat, FFScouter with the key in Mentat's Settings.
  const EMBED = window.__mentatWarEmbed && typeof window.__mentatWarEmbed === 'object' ? window.__mentatWarEmbed : null;
  // Not on show: the page is in the background, or (in Mentat) the War board tab isn't showing.
  const away = () => (EMBED ? !EMBED.visible() : document.hidden);

  // The Mentat hub (the shared Mentat button): this tool's on/off switch, shared with the other Mentat scripts.
  // Not inside Mentat's own War board tab.
  const HUB = EMBED ? { on: true, dup: false, solo: false } : mentatHub({ id: 'war', name: 'War board', version: VERSION, guide: GUIDE, panel: true, order: 2 });
  if (HUB.dup || !HUB.on) return;

  // ---- Storage: Torn PDA's script store, Tampermonkey's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`war.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`war.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`war.${k}`, d)) ?? d;
        const v = localStorage.getItem(`mentat.war.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`war.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`war.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`war.${k}`, v);
        else localStorage.setItem(`mentat.war.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  const cfg = Object.assign({ pos: null, tab: 'queue', pins: [], filter: 'all', vibrate: true, turnSound: true, turnNotify: true, turnSoon: 0, open: false, live: 0, attackLight: true, lightSmall: false, sort: 'status', dir: 1, sort2: '', dir2: 1, filter: 'all', ofilter: 'all', osort: 'status', odir: 1, osort2: '', odir2: 1, online: true, idle: true, offline: true, oonline: true, oidle: true, ooffline: true, shareE: false, energyAsked: false, atkShow: 'live', atkOpen: true, helpBtn: true, shareFight: true, tf: { preset: '', minl: '', maxl: '', minff: 1.5, maxff: 2.5, inactive: true, fless: false } }, await store.get('cfg', {}));
  if (!['all', 'range', 'hittable', 'soon', 'hospital', 'travel', 'online', 'dibs'].includes(cfg.filter)) cfg.filter = 'all';
  if (!['all', 'online', 'okay', 'hospital', 'revivable', 'travel'].includes(cfg.ofilter)) cfg.ofilter = 'all';
  const saveCfg = () => store.set('cfg', cfg);
  // Live attacks opens on its new Live tab once (the user's request, 2026-12-10), whatever was picked before.
  if (!cfg.atkLiveTab) { cfg.atkShow = 'live'; cfg.atkLiveTab = true; saveCfg(); }

  // ---- HTTP to the Mentat server: Torn PDA's handler, Tampermonkey's, or fetch ----
  function gmRequest(method, url, headers, data) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method, url, headers, data, timeout: 15000,
      onload: r => resolve({ status: r.status, text: r.responseText }),
      onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')),
    }));
  }
  async function xhr(method, url, headers, data) {
    let r;
    if (isPda) {
      const x = method === 'POST' ? await PDA_httpPost(url, headers, data) : await PDA_httpGet(url, headers);
      r = { status: Number(x.status), text: x.responseText };
    } else if (typeof GM_xmlhttpRequest === 'function') r = await gmRequest(method, url, headers, data);
    else if (GM4 && typeof GM4.xmlHttpRequest === 'function') {
      const x = await GM4.xmlHttpRequest({ method, url, headers, data, timeout: 15000 });
      r = { status: Number(x.status), text: x.responseText };
    } else { const x = await fetch(url, { method, headers, body: data }); r = { status: x.status, text: await x.text() }; }
    return r;
  }
  async function server(method, path, body, token) {
    if (EMBED) return EMBED.server(method, path, method === 'POST' ? body || {} : null);
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await xhr(method, `${SERVER}/api/v1/${path}`, headers, method === 'POST' ? JSON.stringify(body || {}) : undefined);
    let json = null;
    try { json = JSON.parse(r.text); } catch (e) { /* not JSON */ }
    return { status: r.status, json };
  }

  // ---- Sign-in: the server checks the key's faction, then forgets the key ----
  // In Mentat the app is signed in already ('app' stands for its sign-in).
  let session = EMBED ? 'app' : await store.get('session', '');
  let me = EMBED ? (EMBED.me && EMBED.me()) || null : await store.get('me', null);
  let signError = '';
  async function signIn(key) {
    signError = '';
    let r;
    try { r = await server('POST', 'login', { key, device: isPda ? 'Torn PDA war board' : 'War board (browser)' }); } catch (e) { signError = "Couldn't reach the Mentat server."; return false; }
    if (r.status === 200 && r.json && r.json.session) {
      session = r.json.session;
      me = { ...r.json.me, checkedAt: Date.now() };
      await store.set('session', session);
      await store.set('me', me);
      await store.set('refusedAt', 0);
      // Browsers: keep the key you signed in with on this device (the user's request, 2026-11-23),
      // so Live, energy sharing and your stats need no second key. Only ever sent to api.torn.com.
      if (!pdaKey) { liveKey = key; await store.set('liveKey', key); await mentatKey.set(key); }
      return true;
    }
    if (r.status === 403) await store.set('refusedAt', Date.now());
    signError = (r.json && r.json.error) || "Couldn't sign in. Try again.";
    return false;
  }
  async function signOut() {
    if (session) server('POST', 'logout', {}, session).catch(() => {});
    session = '';
    me = null;
    board = null;
    await store.set('session', '');
    await store.set('me', null);
    if (!pdaKey) { liveKey = ''; await store.set('liveKey', ''); await mentatKey.clear(); } // sign out also forgets the key
    render();
  }

  // ---- FFScouter (optional): fair fight and estimated battle stats ----
  // Uses YOUR FFScouter key (a Torn API key registered at ffscouter.com; in Torn PDA, the PDA key
  // if it's registered), because FFScouter's fair fight is worked out against the key owner's own
  // stats. Requests go straight to ffscouter.com, never to Torn or the Mentat server. Estimates
  // change slowly: each player is refreshed every 6 hours, up to 205 per request.
  const FFS = 'https://ffscouter.com/api/v1';
  const FFS_KEY_ERRORS = { 2: 'invalid key format', 6: 'key not registered at ffscouter.com', 4010: 'your account is banned from FFScouter', 4011: 'your faction is banned from FFScouter' };
  const ffs = Object.assign({ on: false, pda: false, premium: false, error: '' }, await store.get('ffs', {}));
  let ffsKey = ffs.on ? (ffs.pda ? pdaKey : await store.get('ffsKey', '')) : '';
  // In Mentat: FFScouter is on when Mentat has an FFScouter key (Settings → Integrations); the app
  // adds the key to each request ('app' stands for it here).
  function ffsFromApp() {
    if (!EMBED) return;
    const st = (EMBED.ffsState && EMBED.ffsState()) || {};
    const on = !!st.on;
    if (on !== ffs.on) { ffsStats = on ? ffsStats : {}; ffsLast = 0; if (on) ffs.error = ''; }
    Object.assign(ffs, { on, pda: false, premium: !!st.premium });
    ffsKey = on ? 'app' : '';
  }
  let ffsStats = await store.get('ffsStats', {}); // id -> { ff, bs, bsHuman, at }
  let ffsBusy = false;
  let ffsPausedUntil = 0;
  let ffsLast = 0;
  ffsFromApp();
  async function ffsCall(path, params) {
    let r, d = null;
    if (EMBED) {
      const { key, ...rest } = params; // the app adds its own key
      const x = await EMBED.ffs(path, rest);
      r = { status: x.status };
      d = x.json;
    } else {
      r = await xhr('GET', `${FFS}/${path}?${new URLSearchParams(params)}`, { Accept: 'application/json' });
      try { d = JSON.parse(r.text); } catch (e) { /* not JSON */ }
    }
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
    ffsLast = 0;
    return true;
  }
  async function ffsOff(reason = '') {
    if (EMBED) { ffs.error = reason; ffsPausedUntil = Date.now() + 10 * 60 * SEC; return; } // Mentat's own FFScouter handles its key
    Object.assign(ffs, { on: false, pda: false, error: reason });
    ffsKey = '';
    ffsStats = {};
    await store.set('ffsKey', '');
    await store.set('ffs', ffs);
    await store.set('ffsStats', {});
  }
  async function ffsTick() {
    ffsFromApp();
    const now = Date.now();
    if (!ffs.on || !ffsKey || ffsBusy || now < ffsPausedUntil || now - ffsLast < 20 * SEC || !board) return;
    const ids = new Set();
    if (board.enemy && board.enemy.members) for (const m of board.enemy.members) ids.add(m.id);
    if (board.me && board.me.id) ids.add(board.me.id); // FFScouter's estimate of you (for "Around your range")
    if (board.ours && board.ours.members) for (const m of board.ours.members) ids.add(m.id);
    for (const e of (board.queue && board.queue.entries) || []) if (e.target) ids.add(e.target);
    const need = [...ids].filter(id => !ffsStats[id] || now - ffsStats[id].at > 6 * 3600 * SEC);
    if (!need.length) return;
    ffsBusy = true;
    ffsLast = now;
    try {
      for (let i = 0; i < need.length; i += 205) {
        const chunk = need.slice(i, i + 205);
        const data = await ffsCall('get-stats', { key: ffsKey, targets: chunk.join(',') });
        for (const p of data || []) ffsStats[p.player_id] = { ff: p.fair_fight ?? null, bs: p.bs_estimate ?? null, bsHuman: p.bs_estimate_human || '', at: Date.now() };
        for (const id of chunk) if (!ffsStats[id]) ffsStats[id] = { ff: null, bs: null, at: Date.now() };
      }
      // Keep only players on the board now.
      for (const id of Object.keys(ffsStats)) if (!ids.has(Number(id))) delete ffsStats[id];
      await store.set('ffsStats', ffsStats);
      ffs.error = '';
    } catch (e) {
      if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`);
      else { const wait = e.code === 21 ? Math.max(15, e.retry || 60) : 300; ffsPausedUntil = Date.now() + wait * SEC; ffs.error = `FFScouter: ${e.message}. Trying again in ${Math.ceil(wait / 60)} min.`; }
    } finally {
      ffsBusy = false;
      render();
    }
  }
  const ffOf = id => (ffs.on && ffsStats[id]) || null;
  const FFS_WHERE = EMBED ? "Mentat's Settings → Integrations" : 'Settings (⚙)'; // where FFScouter is turned on

  // Target search (Targets tab): FFScouter's target finder with your key, like Mentat's Targets tab
  // (src/main/features/ffscouter.js findTargets): its "best respect" / "level hunting" lists, or
  // level, fair fight, inactive-only and no-faction filters; up to 50 players. Results are kept in
  // script storage, since the board reloads with every Torn page.
  const finder = Object.assign({ results: [], at: 0, error: '' }, await store.get('ffsFinder', {}));
  let finderBusy = false;
  async function ffsFind() {
    if (!ffs.on || !ffsKey || finderBusy) return;
    const p = cfg.tf;
    const params = { key: ffsKey, limit: 50 };
    const int = (v, lo, hi) => { const n = Math.round(Number(v)); return v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
    if (p.preset === 'respect' || p.preset === 'level') params.preset = p.preset;
    else {
      const minlevel = int(p.minl, 1, 100), maxlevel = int(p.maxl, 1, 100);
      if (minlevel) params.minlevel = minlevel;
      if (maxlevel) params.maxlevel = maxlevel;
      const minff = Number(p.minff), maxff = Number(p.maxff);
      if (minff >= 1) params.minff = minff;
      if (maxff >= 1) params.maxff = maxff;
      params.inactiveonly = p.inactive ? 1 : 0;
      params.factionless = p.fless ? 1 : 0;
    }
    finderBusy = true;
    finder.error = '';
    render(true);
    try {
      const data = await ffsCall('get-targets', params);
      finder.results = ((data && data.targets) || []).map(t => ({
        id: Number(t.player_id), name: t.name || '', level: t.level || 0, ff: t.fair_fight ?? null, bs: t.bs_estimate ?? null,
        bsHuman: t.bs_estimate_human || '', lastAction: (t.last_action || 0) * 1000,
      })).filter(r => r.id);
    } catch (e) {
      finder.results = [];
      finder.error = e.code === 17 ? 'No targets matched those filters.' : `FFScouter: ${e.message}`;
      if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`);
    } finally {
      finderBusy = false;
      finder.at = Date.now();
      await store.set('ffsFinder', { results: finder.results, at: finder.at, error: finder.error });
      render(true);
      statusTick();
    }
  }

  // Your own battle stats, for "Around your range": the real total from Torn when the board has
  // your key (Torn PDA; needs a Limited key), refreshed every 30 min; otherwise FFScouter's
  // estimate of you.
  // A Torn API read with your own key. In Mentat it goes through the app's API queue (so it counts
  // towards Mentat's per-minute limit) with the key saved in Mentat; the answer has the same shape,
  // Torn's errors included ({ error: { code, error } }).
  async function tornGet(path, key) {
    if (EMBED) return EMBED.torn(path);
    const r = await fetch(`https://api.torn.com${path}${path.includes('?') ? '&' : '?'}key=${key}&comment=Mentat`);
    return r.json();
  }
  let myStats = await store.get('myStats', null); // { total, at } or { denied, at }
  let myStatsBusy = false;
  async function myStatsTick() {
    const statsKey = pdaKey || liveKey;
    if (!statsKey || myStatsBusy || !ffs.on) return;
    const age = myStats ? Date.now() - myStats.at : Infinity;
    if (age < (myStats && myStats.denied ? 6 * 3600 * SEC : 30 * 60 * SEC)) return;
    myStatsBusy = true;
    try {
      const d = await tornGet('/v2/user/battlestats', statsKey);
      if (d && d.error) myStats = { denied: [2, 16].includes(d.error.code), at: Date.now() }; // 16: Public key, 2: wrong key; else try again later
      else if (d && d.battlestats && d.battlestats.total) myStats = { total: Number(d.battlestats.total), at: Date.now() };
      await store.set('myStats', myStats);
      render();
    } catch (e) { /* try again next time */ } finally { myStatsBusy = false; }
  }
  function myTotal() {
    if (myStats && myStats.total) return { total: myStats.total, from: 'your stats from Torn' };
    const x = board && board.me && ffOf(board.me.id);
    if (x && x.bs) return { total: x.bs, from: "FFScouter's estimate of you" };
    return null;
  }
  // FF 3.00 or more, and estimated stats no more than 1.75x yours (the user's rule, 2026-11-22).
  const RANGE_FF = 3;
  const RANGE_MAX = 1.75;
  // Estimated stats vs yours, coloured like WTFight (the user's request 2026-12-04, fitted to their
  // WTFight screenshot and rounded). Same bands as Mentat's War tab (src/ui/war.js EST_BANDS).
  const EST_BANDS = [[1.15, 'rd', 'over 115%'], [0.8, 'or', '80–115%'], [0.6, 'bl', '60–80%'], [0.4, 'gn', '40–60%'], [0.25, 'w', '25–40%'], [0.15, 'g2', '15–25%'], [0.01, 'g1', '1–15%'], [0, 'g0', 'under 1%']];
  // Their estimate as coloured text (WTFight's colours), with how it compares in the tooltip.
  function estHtml(x) {
    if (!x || !x.bsHuman) return '';
    const mine = myTotal();
    if (!x.bs || !mine) return ` <span class="wt" title="Estimated battle stats (FFScouter)">${esc(x.bsHuman)}</span>`;
    const r = x.bs / mine.total;
    const band = EST_BANDS.find(([min]) => r >= min) || EST_BANDS[EST_BANDS.length - 1];
    return ` <span class="wt wt-${band[1]}" title="${esc(`${x.bsHuman} est. · ${Math.round(r * 100)}% of yours (${compact(mine.total)})`)}">${esc(x.bsHuman)}</span>`;
  }
  function inRange(id) {
    const x = ffOf(id);
    const mine = myTotal();
    if (!x || x.ff === null || !x.bs || !mine) return false;
    return Math.round(Number(x.ff) * 100) / 100 >= RANGE_FF && x.bs <= mine.total * RANGE_MAX;
  }
  const compact = n => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const ffText = id => ffHtml(ffOf(id));
  function ffHtml(x) {
    if (!x) return '';
    if (x.ff === null && x.bs === null) return ' · <span class="small">FF ?</span>';
    // Colours as in Mentat's Targets tab (src/ui/app.js): under 2 green, under 2.75 amber, else red.
    // Kept this way on purpose to match Wtfight, so players aren't confused (the user's call, 2026-11-24).
    const ff = x.ff !== null ? Number(x.ff) : null;
    const cls = ff === null ? '' : ff < 2 ? 'ok' : ff < 2.75 ? 'warn' : 'bad';
    const tip = `Fair fight ${ff !== null ? ff.toFixed(2) : '?'} (FFScouter)`;
    // The pill is the fair fight; the stats estimate beside it is coloured by how it compares to yours.
    return ` <span class="ffs ${cls}" title="${esc(tip)}">FF ${ff !== null ? ff.toFixed(2) : '?'}</span>${estHtml(x)}`;
  }

  // Where each search result is, from Torn with your own key (FFScouter has no hospital data, and
  // its premium flight data only covers trips in progress): /v2/user/{id}/basic (any key, even
  // Public) gives status.state (Okay, Hospital, Jail, Federal, Traveling, Abroad, …), its
  // description and, in hospital or jail, when they're out. Players abroad or flying are left out
  // of the list (the user's rule, 2026-11-23); hospital shows the time left. Checked only while the
  // FFScouter tab is open, one request every 1.5 s (at most 40 a minute of Torn's 100), each
  // player again after 3 minutes, a hospital or jail stay once it should be over, and people away
  // every 10 minutes (in case they came back).
  const tStatus = await store.get('tStatus', {}); // id -> { state, desc, until, at }
  const T_GAP = 1500;
  let tBusy = false;
  let tPausedUntil = 0;
  let tError = '';
  const AWAY = new Set(['Abroad', 'Traveling']);
  function tNeedsCheck(id, now) {
    const x = tStatus[id];
    if (!x) return true;
    if (x.until && x.until * 1000 <= now - 5 * SEC) return true;
    return now - x.at > (AWAY.has(x.state) ? 10 : 3) * 60 * SEC;
  }
  async function statusTick() {
    if (tBusy || panel.hidden || view !== 'main' || cfg.tab !== 'targets' || !ffs.on || !liveKey) return;
    tBusy = true;
    try {
      while (!panel.hidden && view === 'main' && cfg.tab === 'targets' && liveKey && Date.now() >= tPausedUntil && !away()) {
        const now = Date.now();
        const next = finder.results.find(r => tNeedsCheck(r.id, now));
        if (!next) break;
        const d = await tornGet(`/v2/user/${next.id}/basic?striptags=true`, liveKey);
        if (d && d.error) {
          const code = d.error.code;
          tError = `Torn says: ${d.error.error || 'error'}.`;
          if (code === 2 && !pdaKey && !EMBED) { liveKey = ''; await store.set('liveKey', ''); mentatKey.clear(); tError = 'Torn rejected your API key: enter it again in Settings (⚙).'; }
          if (code === 6) { tStatus[next.id] = { state: 'Unknown', desc: 'Not found on Torn', until: 0, at: Date.now() }; tError = ''; }
          else { tPausedUntil = Date.now() + (code === 5 ? 60 : 15) * SEC; break; } // 5: too many requests
        } else {
          const st = (d && d.profile && d.profile.status) || {};
          tStatus[next.id] = { state: st.state || 'Unknown', desc: st.description || '', until: Number(st.until) || 0, at: Date.now() };
          tError = '';
        }
        // Keep only the players in the current results.
        const keep = new Set(finder.results.map(x => String(x.id)));
        for (const id of Object.keys(tStatus)) if (!keep.has(id)) delete tStatus[id];
        await store.set('tStatus', tStatus);
        render();
        await new Promise(res => setTimeout(res, T_GAP));
      }
    } catch (e) {
      tError = 'Could not reach Torn to check statuses; trying again shortly.';
      tPausedUntil = Date.now() + 15 * SEC;
    } finally {
      tBusy = false;
    }
  }

  // ---- Shadow root, styles ----
  const host = document.createElement('div');
  host.id = 'mentat-war';
  host.style.cssText = EMBED ? 'display:block;position:relative;' : 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .fab { position: fixed; width: 46px; height: 46px; border-radius: 50%; background: #1a1714; border: 2px solid #b07a22; pointer-events: auto;
      display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; cursor: pointer;
      box-shadow: 0 3px 10px rgba(0,0,0,.55); -webkit-tap-highlight-color: transparent; font: 600 11px/1 -apple-system, "Segoe UI", Roboto, sans-serif; }
    .fab svg { width: 22px; height: 22px; fill: #e9cf9f; pointer-events: none; }
    .fab .t { position: absolute; top: 36px; left: 50%; transform: translateX(-50%); padding: 2px 6px; border-radius: 9px; white-space: nowrap;
      background: #2c2924; border: 1.5px solid #4a4339; color: #f6f1e9; font-size: 11px; line-height: 14px; font-variant-numeric: tabular-nums; }
    .fab .t:empty { display: none; }
    .fab.ok .t { border-color: #57a64a; color: #9fde8e; }
    .fab.warn .t { border-color: #e0912d; color: #ffcf8f; }
    .fab.bad { border-color: #e5534b; animation: p 1.2s ease-in-out infinite; }
    .fab.upd::after { content: ''; position: absolute; top: -2px; right: -2px; width: 12px; height: 12px; border-radius: 50%; background: #4ea1e8; border: 2px solid #1a1714; }
    .note.update { border-color: #4ea1e8; background: #16263a; }
    .note.update .join { margin-top: 6px; }
    .fab.bad .t { border-color: #e5534b; background: #e5534b; color: #fff; }
    @keyframes p { 50% { box-shadow: 0 3px 10px rgba(0,0,0,.55), 0 0 0 8px rgba(229,83,75,0); } 0%,100% { box-shadow: 0 3px 10px rgba(0,0,0,.55), 0 0 0 0 rgba(229,83,75,.55); } }
    @media (prefers-reduced-motion: reduce) { .fab.bad { animation: none; } }

    .panel { position: fixed; right: 12px; top: 56px; width: 430px; max-height: calc(100vh - 72px); display: flex; flex-direction: column; pointer-events: auto;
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
    :host(.embed) .rsz { display: none; }
    .head { padding: 10px 12px 8px; border-bottom: 1px solid #3a342c; background: #23201c; }
    .row1 { display: flex; align-items: center; gap: 8px; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .row1 .iconbtn { cursor: pointer; }
    .grip { color: #a99d8c; font-size: 16px; line-height: 1; flex: none; }
    .panel.dragging { opacity: .92; box-shadow: 0 16px 48px rgba(0,0,0,.7); }
    .title { font-weight: 700; color: #e9cf9f; font-size: 15px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .iconbtn { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 16px/1 inherit; cursor: pointer; flex: none; }
    .chain { display: flex; align-items: baseline; gap: 10px; margin-top: 6px; font-variant-numeric: tabular-nums; flex-wrap: wrap; }
    .chain .big { font-size: 22px; font-weight: 700; }
    .chain .count { color: #c4b8a8; }
    .chain .score { margin-left: auto; font-size: 22px; font-weight: 700; white-space: nowrap; color: #f6f1e9; }
    .chain .score .lead { font-size: 15px; margin-left: 4px; }
    .warline { margin-top: 4px; color: #c4b8a8; font-size: 13px; font-variant-numeric: tabular-nums; }
    .eline { margin-top: 6px; font-size: 13px; font-variant-numeric: tabular-nums; }
    .eline[hidden] { display: none; }
    .eline .erow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; cursor: pointer; }
    .eline .ebar { display: flex; height: 6px; border-radius: 3px; overflow: hidden; background: #3a342c; margin-top: 4px; cursor: pointer; }
    .eline .ebar .u { background: #7fbf6e; } .eline .ebar .t { background: #d9706a; }
    .eline .enote { margin-top: 4px; }
    .ok { color: #9fde8e; } .warn { color: #ffcf8f; } .bad { color: #ff8a84; } .info { color: #9cc9f5; } .muted { color: #c4b8a8; }
    .tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px; }
    .tabs button { flex: 1; padding: 8px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 14px inherit; font-family: inherit; cursor: pointer; }
    .tabs button[aria-selected="true"] { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .body { overflow-y: auto; padding: 10px 12px 14px; -webkit-overflow-scrolling: touch; }
    .note { padding: 8px 10px; border-radius: 8px; background: #2c2924; border: 1px solid #5a5145; margin: 0 0 10px; }
    .note.turn { border-color: #e0912d; }
    .note.go { border-color: #e5534b; background: #4a1f1c; font-weight: 700; }
    .pace { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
    select, input { padding: 7px 8px; border-radius: 8px; border: 1px solid #6b6052; background: #15130f; color: #f6f1e9; font: 14px inherit; font-family: inherit; }
    input { flex: 1; min-width: 0; }
    .small { font-size: 12.5px; color: #c4b8a8; }
    .btn { padding: 7px 10px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 13px inherit; font-family: inherit; cursor: pointer; text-decoration: none; display: inline-block; white-space: nowrap; }
    .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .btn.on { background: #2f5a2a; border-color: #6fbf5f; color: #fff; }
    .btn.danger { border-color: #c4554e; }
    .btn:disabled { opacity: .5; cursor: default; }
    ol.q { list-style: none; margin: 8px 0; padding: 0; }
    .q li { display: grid; grid-template-columns: 26px 1fr auto; gap: 4px 8px; align-items: start; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    .q li.mine { background: rgba(201,154,74,.12); border-radius: 8px; padding: 8px 6px; }
    .pos { font-weight: 700; color: #e9cf9f; font-variant-numeric: tabular-nums; padding-top: 1px; }
    .who { min-width: 0; }
    .who b { font-weight: 600; }
    .who .tgt { font-size: 13px; color: #c4b8a8; overflow-wrap: anywhere; }
    .who .tgt a { color: #e9cf9f; }
    .eta { text-align: right; font-variant-numeric: tabular-nums; }
    .eta .in { font-weight: 700; font-size: 15px; }
    .eta .at, .eta .drift { font-size: 12px; color: #c4b8a8; }
    .acts { grid-column: 2 / 4; display: flex; gap: 6px; flex-wrap: wrap; }
    .join { display: flex; gap: 8px; margin-top: 6px; }
    h3 { font-size: 13px; color: #e9cf9f; margin: 14px 0 4px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
    ul.recent { list-style: none; margin: 0; padding: 0; font-size: 13px; }
    ul.recent li { padding: 3px 0; color: #ded4c6; }
    ul.atk { list-style: none; margin: 0; padding: 0; font-size: 13px; }
    ul.atk li { display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: baseline; padding: 4px 0 4px 8px; border-bottom: 1px solid #2f2c27; }
    ul.atk li.out { box-shadow: inset 3px 0 0 #5fc94f; } ul.atk li.in { box-shadow: inset 3px 0 0 #c4554e; }
    ul.atk .t { min-width: 30px; color: #c4b8a8; font-variant-numeric: tabular-nums; }
    ul.atk a { color: #f6f1e9; font-weight: 600; text-decoration: none; }
    ul.atk li.fight { box-shadow: inset 3px 0 0 #4a90ff; background: rgba(74,144,255,.13); border-radius: 4px; }
    .pill.fightc { background: #4a90ff; color: #fff; font-size: 11px; text-transform: none; letter-spacing: 0; }
    ul.atk li.helpme { box-shadow: inset 3px 0 0 #ff9f1a; background: rgba(224,145,45,.16); border-radius: 4px; }
    ul.atk .ab { margin-left: auto; min-height: 0; padding: 2px 10px; font-size: 12px; }
    .pill.helpc { background: #e0912d; color: #1a1714; font-size: 11px; text-transform: none; letter-spacing: 0; }
    ul.atk a.ab { margin-left: auto; min-height: 0; padding: 2px 10px; font-size: 12px; font-weight: 600; }
    ul.atk a.ab.primary { color: #fff; }
    .pill.rw { background: #7a2f2a; color: #fff; }
    .atkbox { margin: 0 0 12px; padding-bottom: 8px; border-bottom: 1px solid #3a342c; }
    h3.atkh { margin-top: 0; }
    h3.atkh button { all: unset; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; min-height: 28px; }
    h3.atkh button:focus-visible { outline: 2px solid #e9cf9f; outline-offset: 2px; border-radius: 4px; }
    .filters { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
    .filters button { padding: 6px 10px; border-radius: 16px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 13px inherit; font-family: inherit; cursor: pointer; }
    .filters button[aria-pressed="true"] { background: #e9cf9f; color: #1a1714; border-color: #e9cf9f; font-weight: 600; }
    .enemy { list-style: none; margin: 0; padding: 0; }
    .enemy li { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    .enemy li.claimed { border-left: 3px solid #c99a4a; padding-left: 8px; }
    .enemy .nm a { color: #f6f1e9; font-weight: 600; text-decoration: none; }
    .enemy .st { font-size: 13px; font-variant-numeric: tabular-nums; }
    .enemy .dibs { grid-column: 1 / 3; font-size: 12.5px; color: #ffcf8f; }
    .enemy .dibs .dclear { min-height: 0; padding: 1px 8px; font-size: 12px; margin-left: 6px; vertical-align: baseline; }
    .enemy li.on-Online, .enemy li.on-Idle, .enemy li.meddeal { border-radius: 6px; padding-left: 8px; padding-right: 6px; }
    .enemy li.on-Online { box-shadow: inset 0 0 0 2px #5fc94f; }
    .enemy li.on-Idle { box-shadow: inset 0 0 0 2px #e8b04a; }
    .enemy li.meddeal { box-shadow: inset 0 0 0 2px #4f9ff0; }
    .enemy .med { grid-column: 1 / 3; font-size: 12.5px; color: #8cc4ff; }
    .enemy li.tappable { cursor: pointer; }
    .pin { background: none; border: 0; padding: 0 5px 0 0; margin: 0; font-size: 15px; line-height: 1; color: #8a7d6b; cursor: pointer; vertical-align: -1px; }
    .pin.on { color: #e9b949; }
    .pinhead { font-size: 12px; font-weight: 700; color: #e9cf9f; margin: 4px 0 2px; }
    .pinhead.rest { color: #c4b8a8; font-weight: 600; margin-top: 10px; }
    .enemy .use { grid-column: 1 / 3; font-size: 12px; color: #ded4c6; font-variant-numeric: tabular-nums; }
    .pill { display: inline-block; font-size: 10.5px; font-weight: 700; line-height: 15px; padding: 0 4px; border-radius: 4px; margin-left: 4px; vertical-align: 1px; }
    .pill.drug.on { background: #7a4bd1; color: #fff; }
    .pill.drug.maybe { border: 1px dashed #a98be6; color: #c9b5f3; line-height: 13px; }
    .pill.refill { background: #2f7d43; color: #fff; }
    .eE { color: #6fdc5f; font-weight: 700; }
    .panel.nohelp .help { display: none; }
    .info { margin-top: 12px; }
    .infohead { width: 100%; text-align: left; }
    .infobody { margin-top: 6px; }
    .infobody ul { margin: 4px 0 8px; padding-left: 18px; }
    .infobody li { margin: 3px 0; }
    .dinfo { border-collapse: collapse; margin: 4px 0 8px; }
    .dinfo td { padding: 2px 8px 2px 0; }
    .einfo { display: inline-block; width: 15px; height: 15px; line-height: 15px; text-align: center; border-radius: 50%; border: 1px solid #8a7d6b; font-size: 10px; font-weight: 700; color: #e9cf9f; margin-left: 2px; }
    .btn.mbtn { min-width: 0; width: 30px; padding-left: 0; padding-right: 0; font-weight: 700; }
    .btn.mbtn.on { background: #2c5f93; border-color: #4f9ff0; color: #fff; }
    .enemy .side { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; vertical-align: 1px; background: #8a8178; }
    .dot.Online { background: #6fdc5f; } .dot.Idle { background: #f0b44c; }
    .err { color: #ff8a84; margin: 6px 0; }
    .sign p { margin: 6px 0; }
    .sign .join input { font-family: ui-monospace, Consolas, monospace; }
    .toast { position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%); max-width: calc(100vw - 32px); pointer-events: auto; padding: 10px 14px; border-radius: 10px;
      background: #2c2924; border: 1px solid #c99a4a; color: #f6f1e9; font: 13px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
    .light { position: fixed; z-index: 3; left: 50%; top: 8px; transform: translateX(-50%); width: min(460px, calc(100vw - 16px)); pointer-events: auto; cursor: pointer;
      display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 12px; border: 2px solid #e5534b; background: #3a1512; color: #fff;
      box-shadow: 0 8px 28px rgba(0,0,0,.6); font: 14px/1.35 -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-tap-highlight-color: transparent; }
    .light[hidden] { display: none; }
    .helpbtn { position: fixed; z-index: 3; left: 50%; top: 8px; transform: translateX(-50%); pointer-events: auto; cursor: pointer; padding: 8px 18px; border-radius: 20px;
      border: 2px solid #e0912d; background: #3a2a10; color: #ffe3b5; font: 600 14px/1.2 -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 6px 20px rgba(0,0,0,.55); -webkit-tap-highlight-color: transparent; }
    .helpbtn[hidden] { display: none; }
    .helpbtn.on { border-color: #ff3b30; background: #45201d; color: #ffd9d6; animation: helpp 1.4s ease-in-out infinite; }
    .helpbtn:disabled { opacity: .6; }
    @keyframes helpp { 50% { box-shadow: 0 0 16px 4px rgba(255,59,48,.55); } }
    @media (prefers-reduced-motion: reduce) { .helpbtn.on { animation: none; } }
    .light .lamp { flex: none; width: 26px; height: 26px; border-radius: 50%; background: #ff3b30; box-shadow: 0 0 14px 4px rgba(255,59,48,.75); animation: lamp 1s ease-in-out infinite; }
    .light b { display: block; font-size: 17px; letter-spacing: .01em; }
    .light .sub { color: #ffd9d6; font-size: 13px; font-variant-numeric: tabular-nums; }
    .light.wait { border-color: #e0912d; background: #3a2a10; }
    .light.wait .lamp { background: #ffb020; box-shadow: 0 0 14px 4px rgba(255,176,32,.6); }
    .light.wait .sub { color: #ffe3b5; }
    .light.go { border-color: #4fb543; background: #143316; }
    .light.go .lamp { background: #3ddc4a; box-shadow: 0 0 14px 4px rgba(61,220,74,.65); }
    .light.go .sub { color: #ccf3c6; }
    .light.small { width: auto; padding: 6px; border-radius: 50%; }
    .light.small .txt { display: none; }
    @keyframes lamp { 50% { opacity: .45; } }
    @media (prefers-reduced-motion: reduce) { .light .lamp { animation: none; } }
    .bonus { position: fixed; z-index: 3; left: 50%; top: 84px; transform: translateX(-50%); width: min(460px, calc(100vw - 16px)); pointer-events: none;
      padding: 12px 14px; border-radius: 12px; border: 3px solid #ffcc00; color: #fff; text-align: center; box-shadow: 0 8px 28px rgba(0,0,0,.6);
      background: repeating-linear-gradient(-45deg, #5a0d0a 0 14px, #3a0806 14px 28px); font: 800 20px/1.25 -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing: .02em; }
    .bonus[hidden] { display: none; }
    .bonus .sub { display: block; font-weight: 600; font-size: 13px; color: #ffe9a8; letter-spacing: 0; margin-top: 3px; }
    .light.small ~ .bonus { top: 54px; }
    .light[hidden] ~ .bonus { top: 8px; }
    .ffs { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; font-variant-numeric: tabular-nums; background: #3a352e; color: #f6f1e9; }
    .ffs.ok { background: #233a1f; color: #a8e39a; }
    .ffs.warn { background: #3f2f14; color: #ffcf8f; }
    .ffs.bad { background: #45201d; color: #ff9d96; }
    .wt { font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; color: #cfd3d8; }
    .wt-g0 { color: #80868d; } .wt-g1 { color: #9fb1c4; } .wt-g2 { color: #cfd3d8; } .wt-w { color: #ffffff; font-weight: 700; }
    .wt-gn { color: #4cd964; } .wt-bl { color: #4a90ff; } .wt-or { color: #ff9a2e; } .wt-rd { color: #ff4545; }
    .sortrow { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
    .sortrow select { padding: 5px 6px; font-size: 13px; }
    .tf input[type="number"] { width: 64px; padding: 5px 6px; font-size: 13px; }
    .tf label { display: inline-flex; align-items: center; gap: 4px; }
    .actrow { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; margin: -2px 0 8px; font-size: 13px; }
    .actrow label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
    .actrow input { width: 18px; height: 18px; accent-color: #b07a22; margin: 0; }
    .tgtform input { min-width: 0; flex: 1 1 160px; }
    .copybox { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 4; width: min(520px, calc(100vw - 24px)); pointer-events: auto;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #c99a4a; border-radius: 12px; padding: 12px 14px; box-shadow: 0 12px 40px rgba(0,0,0,.7); font: 14px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; }
    .eng { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; background: #233a1f; color: #a8e39a; font-variant-numeric: tabular-nums; }
    .eng.old { background: #2c2924; color: #a99d8c; }
    .etotal { display: flex; gap: 14px; align-items: baseline; flex-wrap: wrap; margin: 0 0 8px; padding: 8px 10px; border-radius: 8px; background: #1d2a1b; border: 1px solid #4f8f45; }
    .etotal b { font-size: 20px; color: #a8e39a; font-variant-numeric: tabular-nums; }
    .tos { width: 100%; border-collapse: collapse; font-size: 12.5px; margin: 8px 0; }
    .tos th, .tos td { text-align: left; vertical-align: top; padding: 4px 6px; border-bottom: 1px solid #3a342c; }
    .tos th { color: #e9cf9f; width: 38%; font-weight: 600; }
    .modal { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 5; width: min(460px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow-y: auto; pointer-events: auto;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #c99a4a; border-radius: 12px; padding: 14px 16px; box-shadow: 0 16px 48px rgba(0,0,0,.75); font: 14px/1.45 -apple-system, "Segoe UI", Roboto, sans-serif; }
    .enote { margin: 0 0 8px; color: #f6f1e9; }
    .modal h2 { margin: 0 0 6px; font-size: 17px; color: #e9cf9f; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; display: flex; align-items: center; gap: 8px; }
    .modal h2 .grip { color: #a99d8c; font-size: 16px; }
    .modal.dragging { opacity: .94; }
    .modal label.agree { display: flex; gap: 10px; align-items: flex-start; margin: 8px 0; }
    .modal label.agree input { width: 20px; height: 20px; flex: none; accent-color: #b07a22; margin: 1px 0 0; }
    .copybox textarea { width: 100%; min-height: 90px; margin: 8px 0; padding: 8px; border-radius: 8px; border: 1px solid #6b6052; background: #15130f; color: #f6f1e9; font: 13px/1.4 ui-monospace, Consolas, monospace; resize: vertical; }
    .tag { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; }
    .tag.rev { background: #233a1f; color: #a8e39a; border: 1px solid #4f8f45; }
    .tag.pos { background: #2c2924; color: #ded4c6; }
    .bs { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 11.5px; line-height: 16px; white-space: nowrap; background: #2b3440; color: #cfe2f7; font-variant-numeric: tabular-nums; }
    .bwarn { color: #ffcf8f; font-weight: 700; }
    .settings label { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid #2f2c27; }
    .settings input[type=checkbox] { flex: none; width: 20px; height: 20px; accent-color: #b07a22; }
    a { color: #e9cf9f; }
  </style>`;
  if (EMBED) {
    // In Mentat's tab: the board fills the tab and takes the app's colour theme (its CSS variables
    // reach into this shadow root), so light themes and the contrast settings apply here too.
    host.classList.add('embed');
    const embedCss = document.createElement('style');
    embedCss.textContent = `
    :host(.embed) { color: var(--text); font: 14px/1.45 "Segoe UI", system-ui, sans-serif; }
    :host(.embed) .panel { position: static; width: auto; max-height: none; overflow: visible; box-shadow: none; border-radius: 8px;
      background: var(--bg-2); color: var(--text); border-color: var(--line); font: inherit; }
    :host(.embed) .head { position: sticky; top: 0; z-index: 1; background: var(--bg-3); border-bottom-color: var(--line); border-radius: 8px 8px 0 0; }
    :host(.embed) .row1 { cursor: default; }
    :host(.embed) .grip, :host(.embed) [data-act="close"] { display: none; }
    :host(.embed) .tabs { grid-template-columns: repeat(4, 1fr); }
    @media (max-width: 620px) { :host(.embed) .tabs { grid-template-columns: 1fr 1fr; } } /* a narrow pop-out window */
    :host(.embed) .body { overflow: visible; padding: 12px 14px 16px; }
    :host(.embed) .title { color: var(--accent); }
    :host(.embed) h3, :host(.embed) .pos, :host(.embed) .tos th { color: var(--accent); }
    :host(.embed) a, :host(.embed) .who .tgt a { color: var(--blue); }
    :host(.embed) .enemy .nm a { color: var(--text); }
    :host(.embed) .iconbtn, :host(.embed) .tabs button, :host(.embed) .btn, :host(.embed) .filters button { background: var(--bg-3); border-color: var(--control-line); color: var(--text); }
    :host(.embed) .iconbtn:hover, :host(.embed) .tabs button:hover, :host(.embed) .btn:hover, :host(.embed) .filters button:hover { background: var(--bg-4); }
    :host(.embed) .tabs button[aria-selected="true"], :host(.embed) .btn.primary { background: var(--accent-2); border-color: var(--accent); color: var(--on-accent); }
    :host(.embed) .filters button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    :host(.embed) .btn.on { background: var(--pill-ok-bg); border-color: var(--green); color: var(--pill-ok); }
    :host(.embed) .btn.danger { border-color: var(--red); }
    :host(.embed) select, :host(.embed) input { background: var(--bg); border-color: var(--control-line); color: var(--text); }
    :host(.embed) input[type=checkbox] { accent-color: var(--accent); }
    :host(.embed) .note { background: var(--bg-3); border-color: var(--line); }
    :host(.embed) .note.turn { border-color: var(--orange); }
    :host(.embed) .note.go { border-color: var(--red); background: var(--pill-bad-bg); }
    :host(.embed) .small, :host(.embed) .muted, :host(.embed) .chain .count, :host(.embed) .warline, :host(.embed) .eta .at, :host(.embed) .eta .drift, :host(.embed) .who .tgt { color: var(--muted); }
    :host(.embed) .chain .score, :host(.embed) ul.recent li, :host(.embed) .enote { color: var(--text); }
    :host(.embed) .ok { color: var(--pill-ok); } :host(.embed) .warn, :host(.embed) .bwarn, :host(.embed) .enemy .dibs { color: var(--pill-warn); }
    :host(.embed) .bad, :host(.embed) .err { color: var(--pill-bad); } :host(.embed) .info { color: var(--pill-info); }
    :host(.embed) .q li, :host(.embed) .enemy li, :host(.embed) .settings label, :host(.embed) .tos th, :host(.embed) .tos td { border-bottom-color: var(--row-line); }
    :host(.embed) .q li.mine { background: var(--row-me); }
    :host(.embed) .atkbox { border-bottom-color: var(--line); } :host(.embed) ul.atk li { border-bottom-color: var(--row-line); } :host(.embed) ul.atk a { color: var(--text); } :host(.embed) ul.atk a.ab.primary { color: var(--on-accent); } :host(.embed) ul.atk .t { color: var(--muted); }
    :host(.embed) .enemy li.claimed { border-left-color: var(--accent); }
    :host(.embed) .dot { background: var(--muted); }
    :host(.embed) .ffs, :host(.embed) .tag.pos { background: var(--bg-4); color: var(--text); }
    :host(.embed) .ffs.ok, :host(.embed) .eng, :host(.embed) .tag.rev { background: var(--pill-ok-bg); color: var(--pill-ok); border-color: var(--green); }
    :host(.embed) .ffs.warn { background: var(--pill-warn-bg); color: var(--pill-warn); }
    :host(.embed) .ffs.bad { background: var(--pill-bad-bg); color: var(--pill-bad); }
    :host(.embed) .wt { color: color-mix(in srgb, var(--text) 55%, var(--muted)); }
    :host(.embed) .wt-g0 { color: color-mix(in srgb, var(--muted) 65%, var(--bg)); } :host(.embed) .wt-g1 { color: color-mix(in srgb, var(--blue) 22%, var(--muted)); }
    :host(.embed) .wt-g2 { color: color-mix(in srgb, var(--text) 55%, var(--muted)); } :host(.embed) .wt-w { color: var(--text); }
    :host(.embed) .wt-gn { color: var(--green); } :host(.embed) .wt-bl { color: var(--blue); } :host(.embed) .wt-or { color: var(--orange); } :host(.embed) .wt-rd { color: var(--red); }
    :host(.embed) .bs { background: var(--pill-info-bg); color: var(--pill-info); }
    :host(.embed) .eng.old { background: var(--bg-3); color: var(--muted); }
    :host(.embed) .etotal { background: var(--pill-ok-bg); border-color: var(--green); }
    :host(.embed) .etotal b { color: var(--pill-ok); }
    :host(.embed) .toast, :host(.embed) .copybox, :host(.embed) .modal { background: var(--bg-2); border-color: var(--accent); color: var(--text); font-family: inherit; }
    :host(.embed) .modal h2 { color: var(--accent); }
    :host(.embed) .copybox textarea { background: var(--bg); border-color: var(--control-line); color: var(--text); }
    :host(.embed) .actrow input, :host(.embed) .settings input[type=checkbox], :host(.embed) .modal label.agree input { accent-color: var(--accent); }
    `;
    root.appendChild(embedCss);
    EMBED.mount.appendChild(host);
  } else document.documentElement.appendChild(host);

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(text, ms = 5000) {
    const n = document.createElement('div');
    n.className = 'toast';
    n.setAttribute('role', 'status');
    n.textContent = text;
    root.appendChild(n);
    setTimeout(() => n.remove(), ms);
  }

  // ---- Times ----
  const mmss = s => {
    s = Math.max(0, Math.round(s));
    if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  const tct = ms => new Date(ms).toISOString().slice(11, 19); // Torn City Time is UTC
  const ago = ms => { const s = Math.max(0, (Date.now() - ms) / SEC); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`; };
  const num = n => Number(n || 0).toLocaleString('en-US');

  // Same as server/hitqueue.js estimate(): when each place in the queue hits.
  function estimate(chain, hitAt, refill, count, now = Date.now()) {
    const step = Math.max(1, refill - hitAt);
    const left = chain && chain.current > 0 && chain.timeout > 0 && !(chain.cooldownUntil > now)
      ? chain.timeout - (now - chain.fetchedAt) / SEC : 0;
    const running = left > 0;
    const firstIn = running ? Math.max(0, left - hitAt) : 0;
    const times = [];
    const after = [];
    for (let i = 0; i < count; i++) { after.push(i * step); times.push(running ? now + (firstIn + i * step) * SEC : null); }
    return { running, left: Math.max(0, left), times, after, step, firstIn };
  }

  // ---- Board data ----
  let board = null; // last /war/board answer, server times turned into this device's clock
  const LOAD_ID = Math.random().toString(36).slice(2, 12); // this page load (an attack page shows as one fight)
  let lastOk = 0;
  let netError = '';
  const drift = new Map(); // queue entry id -> its first estimated time (to show how far it moved)

  async function load() {
    if (!session) return;
    const open = !away() && (!panel.hidden || onAttackPage()); // the bonus warning needs the enemy's members; in the background only the queue
    const have = board && board.enemy && board.enemy.members ? board.enemy.serverFetchedAt : 0;
    let r;
    const ours = !panel.hidden && cfg.tab === 'faction' ? `&ours=${board && board.ours && board.ours.members ? board.ours.serverFetchedAt : 0}` : '';
    // On an attack page: who you're attacking, for Live attacks (the address only; Settings can stop it).
    const ft = !EMBED && cfg.shareFight !== false && onAttackPage() ? Number(new URL(location.href).searchParams.get('user2ID')) || 0 : 0;
    const fight = ft ? `&fight=${ft}.${LOAD_ID}` : '';
    const atk = !panel.hidden && cfg.tab === 'queue' && cfg.atkOpen !== false ? `&atk=${board && board.attacks ? board.attacks.rev : 0}` : ''; // live attacks: only while they're on show
    try { r = await server('GET', `war/board?${open ? `members=${have}${ours}${atk}${fight}` : 'lite=1'}`, null, session); } catch (e) { netError = "Can't reach the Mentat server."; render(); return; }
    if (r.status === 401 && EMBED) { board = null; netError = (r.json && r.json.error) || 'Sign in to your Mentat server first.'; render(); return; } // the app's sign-in
    if (r.status === 401) { session = ''; await store.set('session', ''); netError = ''; { const k = pdaKey || await mentatKey.get(); if (k) await signIn(k); } render(); return; }
    if (r.status !== 200 || !r.json) { netError = (r.json && r.json.error) || `Mentat server error ${r.status}`; render(); return; }
    take(r.json);
  }

  // Server timestamps to this device's clock, one part at a time.
  function localQueue(q, skew) {
    const L = t => (t ? t + skew : t);
    if (q.chain) { q.chain.fetchedAt = L(q.chain.fetchedAt); q.chain.cooldownUntil = L(q.chain.cooldownUntil); }
    for (const e of q.entries) {
      if (e.targetInfo && e.targetInfo.until) e.targetInfo.until = L(e.targetInfo.until);
      if (e.bumped) e.bumped.out = L(e.bumped.out);
    }
    for (const h of q.recent || []) h.at = L(h.at);
    return q;
  }
  function localClaims(c, skew) {
    for (const list of Object.values(c.claims || {})) for (const x of list) x.at += skew;
    return c;
  }

  function take(b) {
    const skew = Date.now() - b.now;
    b.skew = skew;
    const L = t => (t ? t + skew : t);
    if (b.queue) localQueue(b.queue, skew);
    if (b.enemy) {
      b.enemy.fetchedAt = L(b.enemy.fetchedAt);
      b.enemy.serverFetchedAt = b.enemy.fetchedAt - skew; // what to send back as ?members=
      if (b.enemy.members) {
        for (const m of b.enemy.members) {
          m.until = L(m.until);
          m.lastAt = L(m.lastAt);
          if (m.trip) { m.trip.landLo = L(m.trip.landLo); m.trip.landHi = L(m.trip.landHi); m.trip.expected = L(m.trip.expected); }
        }
        serverMembers.enemy = new Map(b.enemy.members.map(m => [m.id, m]));
      } else if (board && board.enemy && board.enemy.id === b.enemy.id && board.enemy.members) {
        b.enemy.members = board.enemy.members;
        if (board.enemy.live) { b.enemy.fetchedAt = board.enemy.fetchedAt; b.enemy.live = true; b.enemy.counts = board.enemy.counts; }
      }
    }
    if (b.ours) {
      b.ours.fetchedAt = L(b.ours.fetchedAt);
      b.ours.serverFetchedAt = b.ours.fetchedAt - skew;
      if (b.ours.members) {
        for (const m of b.ours.members) {
          m.until = L(m.until);
          m.lastAt = L(m.lastAt);
          if (m.trip) { m.trip.landLo = L(m.trip.landLo); m.trip.landHi = L(m.trip.landHi); m.trip.expected = L(m.trip.expected); }
        }
        serverMembers.ours = new Map(b.ours.members.map(m => [m.id, m]));
      } else if (board && board.ours && board.ours.members) {
        b.ours.members = board.ours.members;
        if (board.ours.live) { b.ours.fetchedAt = board.ours.fetchedAt; b.ours.live = true; b.ours.counts = board.ours.counts; }
      }
    } else if (board && board.ours) b.ours = board.ours; // not asked for this time: keep what we have
    if (b.energy && b.energy.members) for (const r of Object.values(b.energy.members)) r.at = L(r.at);
    else if (board && board.energy) b.energy = board.energy;
    if (b.attacks) {
      b.attacks.at = L(b.attacks.at);
      if (b.attacks.list) for (const x of b.attacks.list) x.t = (x.e || x.s) * SEC + skew;
      else if (board && board.attacks && board.attacks.list) b.attacks.list = board.attacks.list;
    } else if (board && board.attacks) b.attacks = board.attacks;
    if (b.help) for (const h of b.help) h.at = L(h.at);
    else if (board && board.help) b.help = board.help;
    if (b.fights) for (const f of b.fights) { f.at = L(f.at); if (f.hosp) f.hosp = L(f.hosp); }
    else if (board && board.fights) b.fights = board.fights;
    if (b.claims) localClaims(b.claims, skew);
    else if (board && board.claims) b.claims = board.claims;
    if (!b.medDeals && board && board.medDeals) b.medDeals = board.medDeals;
    if (b.war && b.war.ranked) { b.war.ranked.start = L(b.war.ranked.start); b.war.ranked.end = L(b.war.ranked.end); }
    board = b;
    applyLive('enemy');
    applyLive('ours');
    lastOk = Date.now();
    netError = '';
    render();
    showNotices(b.notices || []);
    shareChain();
  }
  // The chain for other Mentat scripts on torn.com (Toulouse-A-Gotchi's chain alerts; the user's
  // request, 2026-12-18), so they needn't ask Torn: torn.com's localStorage ('mentat.chain', also
  // seen by other tabs) and a page event. Only the faction's chain count and timer.
  function shareChain() {
    if (EMBED) return;
    const c = board && board.queue && board.queue.chain;
    if (!c) return;
    const now = Date.now();
    const running = c.current > 0 && c.timeout > 0 && !(c.cooldownUntil > now);
    const msg = JSON.stringify({ v: 1, at: now, current: c.current || 0, until: running ? c.fetchedAt + c.timeout * SEC : 0, from: 'war' });
    try { localStorage.setItem('mentat.chain', msg); } catch (e) { /* private mode */ }
    document.dispatchEvent(new CustomEvent('mentat-chain', { detail: msg }));
  }

  // Notices for you from the server (the user's rule, 2026-11-26): your queued target landed in
  // hospital, so your entry came off the queue. Shown as a popup until you dismiss it, which
  // dismisses it on your other devices too. Phones vibrate (Settings).
  const noticeShown = new Set();
  function showNotices(list) {
    if (EMBED && !EMBED.visible()) return; // Mentat: when the War board tab is on show
    for (const n of list) {
      if (n.kind !== 'targetHospital' || noticeShown.has(n.id)) continue;
      noticeShown.add(n.id);
      const m = document.createElement('div');
      m.className = 'modal notice';
      m.setAttribute('role', 'alertdialog');
      m.setAttribute('aria-label', 'Taken off the hit queue');
      const who = n.targetName ? `${esc(n.targetName)} [${n.target}]` : `[${n.target}]`;
      m.innerHTML = `<h2>Taken off the hit queue</h2>
        <p style="margin:0 0 8px">Your target <a href="https://www.torn.com/profiles.php?XID=${n.target}">${who}</a> landed in hospital${n.details ? ` <span class="muted">(${esc(n.details)})</span>` : ''}.${n.addedBy ? ` <span class="muted">Added by ${esc(n.addedBy)}.</span>` : ''}</p>
        <p class="small" style="margin:0 0 10px"><span class="muted">${tct(n.at).slice(0, 5)} TCT</span></p>
        <div class="join"><button class="btn primary" data-n="queue">Show the queue</button><button class="btn" data-n="ok">OK</button></div>`;
      m.addEventListener('click', e => {
        const l = e.target.closest('a[href]');
        if (l && EMBED) { e.preventDefault(); EMBED.open(l.href); return; }
        const b = e.target.closest('[data-n]');
        if (!b) return;
        m.remove();
        server('POST', 'war/queue', { act: 'ack', notice: n.id }, session).catch(() => {});
        if (b.dataset.n === 'queue') { cfg.tab = 'queue'; view = 'main'; saveCfg(); if (panel.hidden) togglePanel(true); else render(true); }
      });
      root.appendChild(m);
      if (cfg.vibrate && navigator.vibrate) { try { navigator.vibrate([300, 150, 300]); } catch (e) { /* not allowed */ } }
    }
  }

  // ---- Your-turn alerts (the user's request, 2026-12-09) ----
  // When you're first in the queue and your hit time comes ("go"), and optionally a heads-up a set
  // time before it ("soon"): sound, vibration and a system notification, whether the board is open or
  // not. Each queue entry alerts once, across page loads and Torn tabs. Inside Mentat the app's own
  // alerts do it (Settings → Notifications → War board), from one window only.
  const turnSeen = new Set(); // `${entry id}:go|soon` handled on this page
  let turnBusy = false;
  const myEntryAt = () => (board && board.queue && board.me ? board.queue.entries.findIndex(e => e.by === board.me.id) : -1);
  function turnWanted() {
    if (EMBED) return !!(EMBED.turnAlert && (!EMBED.alertHere || EMBED.alertHere()) && (!EMBED.turnOn || EMBED.turnOn()));
    return !!(cfg.turnSound || cfg.turnNotify || cfg.vibrate);
  }
  const turnSoon = () => Number(EMBED ? (EMBED.turnSoon ? EMBED.turnSoon() : 0) : cfg.turnSoon) || 0;
  async function turnCheck() {
    if (turnBusy || !session || !board || !board.queue || !turnWanted()) return;
    if (Date.now() - lastOk > 120 * SEC || willMode()) return; // too old to time a hit by; "Hit at will" has no turns
    const est = chainInfo();
    if (!est || !est.running) return;
    const i = myEntryAt();
    if (i < 0) return;
    const e = board.queue.entries[i];
    const s = (est.times[i] - Date.now()) / SEC;
    const soon = turnSoon();
    const kind = i === 0 && s <= 1 ? 'go' : soon > 0 && s > 1 && s <= soon ? 'soon' : '';
    if (!kind) return;
    const key = `${e.id}:${kind}`;
    if (turnSeen.has(key) || turnSeen.has(`${e.id}:go`)) return;
    turnSeen.add(key);
    turnBusy = true;
    try {
      // Another page or tab may have alerted it already.
      const done = await store.get('turnFired', {});
      const now = Date.now();
      for (const k of Object.keys(done)) if (now - done[k] > 6 * 3600 * SEC) delete done[k];
      if (done[key] || done[`${e.id}:go`]) return;
      done[key] = now;
      await store.set('turnFired', done);
      turnAlert(kind, turnText(kind, e, est, s));
    } finally { turnBusy = false; }
  }

  function turnText(kind, e, est, s) {
    const q = board.queue;
    const t = e.targetInfo;
    const who = e.target ? (t && t.name ? `${t.name} [${e.target}]` : `[${e.target}]`) : '';
    return {
      title: kind === 'go' ? 'Your turn to hit' : `Your hit in ${mmss(s)}`,
      body: `${who ? `Target ${who}. ` : ''}Chain ${num(q.chain.current)}, timer ${mmss(est.left)}${kind === 'go' ? '' : `, hit at ${mmss(q.hitAt)}`}.`,
      url: e.target ? `https://www.torn.com/page.php?sid=attack&user2ID=${e.target}` : '',
      tag: `mentat-turn-${e.id}-${kind}`,
    };
  }

  function turnAlert(kind, m) {
    if (EMBED) { if (EMBED.turnAlert) EMBED.turnAlert(kind, m.title, m.body, m.url); return; }
    if (cfg.turnSound) turnBeep(kind);
    if (cfg.vibrate && navigator.vibrate) { try { navigator.vibrate(kind === 'go' ? [300, 120, 300, 120, 300] : [150, 80, 150]); } catch (e) { /* not allowed */ } }
    if (cfg.turnNotify && !isPda) {
      const click = () => { try { window.focus(); } catch (e) { /* ok */ } if (m.url) window.open(m.url, '_blank'); };
      try {
        if (typeof GM_notification === 'function') GM_notification({ title: m.title, text: m.body, tag: m.tag, timeout: kind === 'go' ? 90 * SEC : 30 * SEC, onclick: click });
        else if (GM4 && typeof GM4.notification === 'function') GM4.notification({ title: m.title, text: m.body, onclick: click });
      } catch (e) { /* the button and the sound are enough */ }
    }
  }

  // Synthesized, no audio files: four rising notes for "go", two softer ones for the heads-up.
  let audio = null;
  function audioCtx() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch (e) { audio = null; }
    return audio;
  }
  function turnBeep(kind) {
    const a = audioCtx();
    if (!a) return;
    try {
      const t0 = a.currentTime + 0.03;
      const go = kind === 'go';
      (go ? [784, 988, 1175, 1568, 1175, 1568] : [659, 880]).forEach((f, i) => {
        const o = a.createOscillator(), g = a.createGain();
        const at = t0 + i * (go ? 0.13 : 0.2);
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(go ? 0.3 : 0.2, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
        o.connect(g).connect(a.destination);
        o.start(at); o.stop(at + 0.6);
      });
    } catch (e) { /* no sound before a tap on some phones */ }
  }
  // Browsers only play sound after a tap or key press on the page: get it ready at the first one.
  if (!EMBED) {
    const unlock = () => { if (cfg.turnSound && session) audioCtx(); };
    for (const t of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(t, unlock, { capture: true, once: true, passive: true });
  }

  async function act(path, body) {
    let r;
    try { r = await server('POST', path, body, session); } catch (e) { toast("Can't reach the Mentat server."); return; }
    if (r.status !== 200) { toast((r.json && r.json.error) || `Failed (${r.status}).`); return; }
    // Show the answer straight away, then read the whole board again.
    if (board && r.json) {
      const skew = r.json.now ? Date.now() - r.json.now : board.skew;
      if (path === 'war/claims') board.claims = localClaims(r.json, skew);
      else if (path === 'war/meddeal') board.medDeals = r.json.medDeals || {};
      else if (r.json.queue) board.queue = localQueue(r.json.queue, skew);
      // The action is done: let go of the field it came from (phones keep focus in it after a
      // tap on a button), so the board redraws with the change instead of waiting for typing.
      const ae = root.activeElement;
      if (ae && panel.contains(ae) && typeof ae.blur === 'function') ae.blur();
      render(true);
    }
    load();
  }

  // ---- Live: the enemy from Torn with YOUR key (the user's rule, 2026-11-22) ----
  // With Live on and the Enemy tab open, this device reads the enemy's members from Torn every
  // 3/5/10 s with its own key (Torn PDA's key, or one entered for Live in a browser), so Live
  // never uses the server owner's key. The server's once-a-minute copy still supplies landing
  // estimates (it watches flights); the live read supplies everything else.
  let liveKey = EMBED ? 'app' : pdaKey || await store.get('liveKey', ''); // in Mentat: the app's key
  const liveData = { enemy: null, ours: null }; // { factionId, at, members } per tab
  const serverMembers = { enemy: new Map(), ours: new Map() }; // the server's latest copies (for landing estimates)
  let liveBusy = false;
  let liveLast = 0;
  let livePausedUntil = 0;
  let liveError = '';
  // Which list Live is reading now: the Enemy tab's or the Faction tab's (or none).
  const liveKind = () => {
    if (panel.hidden || view !== 'main' || !(cfg.live > 0) || !board) return '';
    if (cfg.tab === 'enemy' && board.enemy && board.enemy.id) return 'enemy';
    if (cfg.tab === 'faction' && board.own && board.own.id) return 'ours';
    return '';
  };
  function liveMember(m) {
    const st = m.status || {};
    const la = m.last_action || {};
    return {
      id: m.id, name: m.name || `#${m.id}`, level: m.level || 0, position: m.position || '', state: st.state || '', description: st.description || '',
      until: (st.until || 0) * SEC, last: la.status || 'Offline', lastAt: (la.timestamp || 0) * SEC,
      revivable: !!m.is_revivable, reviveSetting: m.revive_setting && m.revive_setting !== 'Unknown' ? m.revive_setting : '', earlyDischarge: !!m.has_early_discharge,
      onWall: !!m.is_on_wall, trip: null, abroadSince: 0,
    };
  }
  function countsOf(list) {
    const c = { okay: 0, hospital: 0, jail: 0, travel: 0, abroad: 0, online: 0, idle: 0 };
    for (const m of list) {
      if (m.state === 'Okay') c.okay++;
      else if (m.state === 'Hospital') c.hospital++;
      else if (m.state === 'Jail') c.jail++;
      else if (m.state === 'Traveling') c.travel++;
      else if (m.state === 'Abroad') c.abroad++;
      if (m.last === 'Online') c.online++;
      else if (m.last === 'Idle') c.idle++;
    }
    return c;
  }
  // Put a live read over the server's copy when it's newer (keeping the server's flight info).
  function applyLive(kind) {
    const e = board && (kind === 'enemy' ? board.enemy : board.ours);
    const ld = liveData[kind];
    const fid = kind === 'enemy' ? e && e.id : board && board.own && board.own.id;
    if (!e || !ld || ld.factionId !== fid || ld.at <= (e.fetchedAt || 0) || Date.now() - ld.at > 60 * SEC) return;
    e.members = ld.members.map(m => {
      const s = serverMembers[kind].get(m.id);
      return s && s.state === m.state && s.description === m.description ? { ...m, trip: s.trip, abroadSince: s.abroadSince } : m;
    });
    e.fetchedAt = ld.at;
    e.counts = { ...(e.counts || {}), ...countsOf(e.members) };
    e.live = true;
  }
  async function liveTick() {
    const now = Date.now();
    const kind = liveKind();
    if (!kind || !liveKey || liveBusy || now < livePausedUntil || now - liveLast < cfg.live * SEC - 150) return;
    liveBusy = true;
    liveLast = now;
    const fid = kind === 'enemy' ? board.enemy.id : board.own.id;
    // Your own faction: /v2/faction/members (the key's faction); the enemy: /v2/faction/{id}/members.
    const path = kind === 'enemy' ? `/v2/faction/${fid}/members` : '/v2/faction/members';
    try {
      const d = await tornGet(`${path}?striptags=true&timestamp=${Math.floor(now / 1000)}`, liveKey);
      if (d && d.error) {
        const code = d.error.code;
        liveError = `Torn says: ${d.error.error || 'error'}.`;
        if (code === 2 && !pdaKey && !EMBED) { liveKey = ''; await store.set('liveKey', ''); mentatKey.clear(); liveError = 'Torn rejected that key: enter it again to use Live.'; }
        livePausedUntil = Date.now() + (code === 5 ? 60 : 15) * SEC; // 5: too many requests
      } else {
        if (kind === 'ours' && !board.ours) board.ours = { fetchedAt: 0, counts: null };
        liveData[kind] = { factionId: fid, at: Date.now(), members: (d.members || []).map(liveMember) };
        liveError = '';
        applyLive(kind);
      }
    } catch (e) {
      liveError = "Can't reach Torn.";
      livePausedUntil = Date.now() + 10 * SEC;
    } finally {
      liveBusy = false;
      render();
    }
  }

  // ---- Energy sharing (the user's request, 2026-11-23) ----
  // Opt-in only: Torn's API rules keep a key's data confidential "unless permitted by the key
  // owner" and want the ToS table shown where the key is used. When on, this device reads your
  // energy bar and drug cooldown from Torn (/v2/user bars + cooldowns: a Minimal key or higher)
  // about once a minute while Torn is open and sends them to the Mentat server for the Faction
  // tab. Turning it off deletes them there.
  const HIT_E = 25; // energy per attack (Torn wiki, Attack: 25, or 15 under Love Juice at Valentine's)
  const E_FRESH = 15 * 60 * SEC; // readings older than this don't count towards the total
  const E_EVERY = 60 * SEC;
  const energyKey = () => pdaKey || liveKey;
  let eLast = 0;
  let eBusy = false;
  let ePausedUntil = 0;
  let eStatus = { at: 0, error: '' };
  const TOS_ROWS = [
    ['Data Storage', 'Temporary, less than a day (deleted at once if you turn sharing off)'],
    ['Data Sharing', 'Faction (members signed in to your faction\'s Mentat server)'],
    ['Purpose of Use', 'Public community tools: faction chain and war planning'],
    ['Key Storage & Sharing', EMBED ? 'Not stored or shared by the server. Mentat app: the key saved in Mentat, kept encrypted on this PC and sent only to Torn.' : 'Not stored or shared by the server. Torn PDA: PDA\'s key. Browser: the key you signed in with, kept only on this device and sent only to Torn.'],
    ['Key Access Level', 'Minimal (selections: bars, cooldowns, refills)'],
  ];
  const tosHtml = () => `<table class="tos" aria-label="Torn API terms for energy sharing">${TOS_ROWS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
  async function energyTick(force = false) {
    const now = Date.now();
    // In Mentat: while the app runs (one window shares: the tools window), tab open or not.
    if (!cfg.shareE || !session || eBusy || (EMBED ? !EMBED.energyHere() : document.hidden) || now < ePausedUntil) return;
    if (!force && now - eLast < E_EVERY) return;
    const key = energyKey();
    if (!key) { eStatus = { at: eStatus.at, error: 'Sharing needs your API key on this device (Settings).' }; return; }
    eBusy = true;
    eLast = now;
    try {
      // The refill only for those who agreed to share it (added to the terms 2026-12-06).
      const d = await tornGet(`/v2/user?selections=bars,cooldowns${cfg.shareRefill ? ',refills' : ''}`, key);
      if (d && d.error) {
        const code = d.error.code;
        eStatus = { at: eStatus.at, error: code === 16 ? "Your key is a Public key: sharing energy needs a Minimal key or higher." : code === 2 ? 'Torn rejected the key.' : `Torn says: ${d.error.error || 'error'}.` };
        ePausedUntil = Date.now() + ([2, 16].includes(code) ? 10 * 60 : 60) * SEC;
        return;
      }
      const refillUsed = cfg.shareRefill && d.refills && typeof d.refills.energy === 'boolean' ? d.refills.energy : undefined;
      const res = await server('POST', 'war/energy', { energy: d.bars && d.bars.energy, drug: d.cooldowns && d.cooldowns.drug, refillUsed }, session);
      eStatus = res.status === 200 ? { at: Date.now(), error: '' } : { at: eStatus.at, error: (res.json && res.json.error) || `Mentat server error ${res.status}` };
    } catch (e) {
      eStatus = { at: eStatus.at, error: "Can't reach Torn or the Mentat server." };
      ePausedUntil = Date.now() + 60 * SEC;
    } finally {
      eBusy = false;
      render();
    }
  }
  async function setSharing(on) {
    cfg.shareE = on;
    cfg.energyAsked = true;
    saveCfg();
    if (on) { eLast = 0; ePausedUntil = 0; eStatus = { at: 0, error: '' }; await energyTick(true); }
    else {
      eStatus = { at: 0, error: '' };
      try { await server('POST', 'war/energy', { off: true }, session); } catch (e) { /* the server drops it within a day anyway */ }
    }
    render(true);
    load();
  }
  // A shared reading's energy refill (the user's request, 2026-12-06): available when Torn said it
  // isn't used, or said used before today's 00:00 TCT (it resets then). Unknown (not shared): no.
  // refills.energy true = used (the user checked with their own key, 2026-12-06; the spec doesn't say).
  function refillAvail(r, now = Date.now()) {
    if (!r || typeof r.refillUsed !== 'boolean') return false;
    return !r.refillUsed || Math.floor(r.at / 86400e3) < Math.floor(now / 86400e3);
  }
  // A reading's energy now: Torn's bar regenerates `increment` every `interval` s (the first tick
  // `tick` s after the reading) up to the maximum; nothing regenerates above it.
  function energyNow(r, now = Date.now()) {
    const e = r.energy;
    let cur = e.current;
    if (cur < e.maximum && e.increment && e.interval) {
      const el = (now - r.at) / SEC;
      if (el >= e.tick) cur = Math.min(e.maximum, cur + e.increment * (1 + Math.floor((el - e.tick) / e.interval)));
    }
    return cur;
  }
  // The popup can be dragged by its title (the user's request, 2026-11-23), e.g. to see the page
  // while entering a key. Its place is kept as a share of the screen and it always stays on screen.
  function placeModal(m) {
    const p = cfg.modalPos;
    if (!p) { Object.assign(m.style, { left: '', top: '', transform: '' }); return; }
    const r = m.getBoundingClientRect();
    const left = Math.max(4, Math.min(window.innerWidth - r.width - 4, p.x * window.innerWidth));
    // Keep all of it on screen when it fits (e.g. the key box above a phone's keyboard).
    const top = Math.max(4, Math.min(window.innerHeight - Math.min(r.height, window.innerHeight - 8) - 4, p.y * window.innerHeight));
    Object.assign(m.style, { left: `${left}px`, top: `${top}px`, transform: 'none' });
  }
  function dragModal(m) {
    const handle = m.querySelector('h2');
    let start = null;
    handle.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      const r = m.getBoundingClientRect();
      start = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, moved: false };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', e => {
      if (!start) return;
      if (!start.moved && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) < 5) return;
      start.moved = true;
      m.classList.add('dragging');
      cfg.modalPos = { x: (e.clientX - start.dx) / window.innerWidth, y: (e.clientY - start.dy) / window.innerHeight };
      placeModal(m);
    });
    const end = () => {
      if (!start) return;
      m.classList.remove('dragging');
      if (start.moved) {
        const r = m.getBoundingClientRect();
        cfg.modalPos = { x: r.left / window.innerWidth, y: r.top / window.innerHeight };
        saveCfg();
      }
      start = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => { if (m.isConnected) placeModal(m); });
  }
  // The faction's own note at the top of the energy opt-in (popup and Settings), at the owner's request.
  const ENERGY_NOTE = `<p class="enote"><b>While this is optional, if you don't do it Disco will trout you and Alma will run her fingers across chalk boards while you try to sleep forever and eternity &lt;3</b></p>`;
  // The first-time popup (also shown once after the update that added this).
  function energyPopup() {
    if (cfg.energyAsked || !session || !board || root.querySelector('.modal')) return;
    const m = document.createElement('div');
    m.className = 'modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', 'Energy tracker');
    m.innerHTML = `<h2 title="Drag to move"><span class="grip" aria-hidden="true">⠿</span>New: energy tracker</h2>
      ${ENERGY_NOTE}
      <p style="margin:0 0 6px">Share your <b>energy</b>, <b>drug cooldown</b> and whether you've used today's <b>energy refill</b> with your faction, so the Faction tab can show how much energy (and how many hits) online members have ready. It's off unless you turn it on.</p>
      <p class="small" style="margin:0">While it's on, this device reads them from Torn with your own key about once a minute while you have ${EMBED ? 'Mentat running' : 'Torn open'}, and sends them to your faction's Mentat server. Turn it off any time in Settings: your readings are deleted at once.</p>
      ${tosHtml()}
      ${me && me.keyLevel === 1 ? `<p class="err" style="margin:6px 0">Your API key is a <b>Public</b> key, which can't read energy. To share, sign out and sign in again with a Minimal or Limited key${pdaKey ? " (in Torn PDA: change the key in PDA's settings)" : ''}.</p>` : ''}
      ${energyKey() ? '' : `<div class="join"><input id="ekey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="Your API key (Minimal or higher)" aria-label="Your API key for energy sharing"></div><p class="small" style="margin:4px 0 0">Kept only on this device, used only to read your energy and cooldowns from Torn.</p>`}
      <label class="agree"><input type="checkbox" id="eagree"> <span>I agree to share my energy, drug cooldown and energy refill with my faction as described above.</span></label>
      <div class="join"><button class="btn primary" data-e="on">Share my energy</button><button class="btn" data-e="later">Not now</button></div>
      <p class="small err" id="emsg" style="margin:6px 0 0"></p>`;
    m.addEventListener('click', async e => {
      const b = e.target.closest('[data-e]');
      if (!b) return;
      if (b.dataset.e === 'later') { cfg.energyAsked = true; saveCfg(); m.remove(); toast('You can turn on energy sharing any time in Settings (⚙).'); return; }
      if (me && me.keyLevel === 1) { m.querySelector('#emsg').textContent = 'A Public key can\'t share energy: use a Minimal or Limited key.'; return; }
      if (!m.querySelector('#eagree').checked) { m.querySelector('#emsg').textContent = 'Tick the box to agree first.'; return; }
      const k = m.querySelector('#ekey');
      if (k) {
        const v = String(k.value || '').replace(/[^A-Za-z0-9]/g, '');
        if (!/^[A-Za-z0-9]{16}$/.test(v)) { m.querySelector('#emsg').textContent = 'A Torn API key is 16 letters and numbers.'; return; }
        liveKey = v;
        await store.set('liveKey', v);
      }
      m.remove();
      cfg.shareRefill = true; // agreed to with the rest (the refill was added to the terms 2026-12-06)
      await setSharing(true);
      toast(eStatus.error ? `Energy sharing: ${eStatus.error}` : 'Thanks: your energy is now shared with the faction.', 6000);
    });
    root.appendChild(m);
    placeModal(m);
    dragModal(m);
  }
  function energySettingsHtml() {
    const st = cfg.shareE
      ? (eStatus.error ? `<span class="err">${esc(eStatus.error)}</span>` : eStatus.at ? `<span class="ok">Shared ${ago(eStatus.at)}.</span>` : 'Starting…')
      : 'Off.';
    return `<h3>Energy sharing</h3>
      ${ENERGY_NOTE}
      <label><input type="checkbox" data-share ${cfg.shareE ? 'checked' : ''}> Share my energy and drug cooldown with the faction</label>
      ${cfg.shareE ? `<label><input type="checkbox" data-sharerefill ${cfg.shareRefill ? 'checked' : ''}> Also share whether I've used today's energy refill</label>` : ''}
      <p class="small" style="margin:4px 0">${st} ${cfg.shareE ? 'Turning it off deletes your readings from the server at once.' : 'Turning it on asks you to agree to the terms below first.'}</p>
      ${tosHtml()}`;
  }

  // ---- The button ----
  const MARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.9 3 3 6.9l4.6 4.6-1.9 1.9 1.4 1.4 1.4-1.4 2.1 2.1-3.2 3.2a1.5 1.5 0 0 0 2.1 2.1l3.2-3.2 2.1 2.1-1.4 1.4 1.4 1.4 1.9-1.9 4.6 4.6L21 17.1 6.9 3zm10.2 0-5.3 5.3 3.9 3.9L21 6.9V3h-3.9z"/></svg>';
  const fab = document.createElement('div');
  fab.className = 'fab';
  fab.setAttribute('role', 'button');
  fab.setAttribute('aria-label', 'Mentat war board');
  fab.innerHTML = `${MARK_SVG}<span class="t"></span>`;
  if (!EMBED) root.appendChild(fab); // in Mentat the tab (and its pop-out bubble) stands in for the button
  const clampX = x => Math.max(4, Math.min(window.innerWidth - 50, x));
  const clampY = y => Math.max(4, Math.min(window.innerHeight - 66, y));
  function placeFab() {
    const p = cfg.pos;
    fab.style.left = `${clampX(p ? p.x * window.innerWidth : window.innerWidth - 54)}px`;
    fab.style.top = `${clampY(p ? p.y * window.innerHeight : (isPda ? 170 : 110))}px`;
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
    // On touch screens the browser follows a tap with a "click" where the finger was. The board
    // opens over the button on wider screens (iPad), so that click would land on a tab or button
    // in the board: cancel it.
    fab.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    fab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePanel(); } });
    fab.tabIndex = 0;
  })();

  // ---- The light on attack pages (the user's request, 2026-11-22) ----
  // Red "Warning: Not your turn" while someone else is next in the hit queue, amber when you're
  // next but it's too early, green when it's your turn. Only the page address is looked at
  // (page.php?sid=attack); nothing on the page is read. Tap it to shrink it to the lamp.
  const light = document.createElement('div');
  light.className = 'light';
  light.hidden = true;
  light.setAttribute('role', 'status');
  light.innerHTML = '<span class="lamp" aria-hidden="true"></span><span class="txt"><b></b><span class="sub"></span></span>';
  root.appendChild(light);
  light.addEventListener('click', () => { cfg.lightSmall = !cfg.lightSmall; saveCfg(); renderLight(); });
  const onAttackPage = () => {
    const u = new URL(location.href);
    return u.searchParams.get('sid') === 'attack' && /^\/(page|loader)\.php$/.test(u.pathname);
  };
  // Chain bonus hits, from the Torn wiki (wiki.torn.com/wiki/Chain): 10, 25, 50, 100, 250, 500,
  // 1000, 2500, 5000, 10000, 25000, 50000 and 100000.
  const BONUS = new Set([10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000]);
  // During a war (ranked, raid or territory) only: the chain number that would be a bonus hit.
  function bonusAt(n) {
    if (!board || !board.live || !board.live.inWar) return 0;
    return BONUS.has(n) ? n : 0;
  }
  const enemyHas = id => !!(board && board.enemy && board.enemy.members && board.enemy.members.some(m => m.id === id));
  const enemyKnown = () => !!(board && board.enemy && board.enemy.members && board.enemy.members.length);
  const bonusBox = document.createElement('div');
  bonusBox.className = 'bonus';
  bonusBox.hidden = true;
  bonusBox.setAttribute('role', 'alert');
  root.appendChild(bonusBox);
  // "BONUS HIT: DO NOT HIT OUTSIDE" (the user's request, 2026-11-22): on an attack page during a
  // war, when the next hit is a bonus and the player in the address (user2ID) isn't in the faction
  // we're at war with. Only the address is read.
  function renderBonus() {
    const q = board && board.queue;
    const est = q && chainInfo();
    const target = onAttackPage() ? Number(new URL(location.href).searchParams.get('user2ID')) || 0 : 0;
    const n = est && est.running ? bonusAt(q.chain.current + 1) : 0;
    if (!cfg.attackLight || !session || !n || !target || !enemyKnown() || enemyHas(target)) { bonusBox.hidden = true; return; }
    bonusBox.hidden = false;
    const text = `BONUS HIT: DO NOT HIT OUTSIDE`;
    const sub = `The next hit is bonus #${num(n)}. This player isn't in ${board.enemy.name}: hit a war target.`;
    if (bonusBox.dataset.n !== String(n)) bonusBox.innerHTML = `${text}<span class="sub">${esc(sub)}</span>`;
    bonusBox.dataset.n = String(n);
  }

  // ---- Ask for help (the user's request, 2026-12-10) ----
  // On an attack page: asks the faction to join your fight (the target is the user2ID in the address;
  // nothing on the page is read). It shows at the top of everyone's Live attacks with an Assist button
  // until your attack on them ends (the attack log says so), you cancel, or 5 minutes pass.
  const helpBtn = document.createElement('button');
  helpBtn.type = 'button';
  helpBtn.className = 'helpbtn';
  helpBtn.hidden = true;
  root.appendChild(helpBtn);
  let helpBusy = false;
  const attackTarget = () => (onAttackPage() ? Number(new URL(location.href).searchParams.get('user2ID')) || 0 : 0);
  const myHelp = () => (board && board.me ? (board.help || []).find(h => h.by === board.me.id) : null) || null;
  function renderHelp() {
    const target = attackTarget();
    if (EMBED || !session || !board || !target || cfg.helpBtn === false) { helpBtn.hidden = true; return; }
    const h = myHelp();
    const on = !!(h && h.target === target);
    const secs = on ? Math.max(0, Math.round((Date.now() - h.at) / SEC)) : 0;
    helpBtn.hidden = false;
    helpBtn.classList.toggle('on', on);
    helpBtn.setAttribute('aria-pressed', String(on));
    helpBtn.textContent = on ? `Help asked ${secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m`} ago · Cancel` : 'Ask for help';
    const lr = light.hidden ? null : light.getBoundingClientRect();
    const br = bonusBox.hidden ? null : bonusBox.getBoundingClientRect();
    helpBtn.style.top = `${Math.round(Math.max(lr ? lr.bottom + 6 : 8, br ? br.bottom + 6 : 8))}px`;
  }
  async function askHelp(on, target) {
    if (helpBusy) return;
    helpBusy = true;
    helpBtn.disabled = true;
    try {
      const r = await server('POST', 'war/help', { target, on }, session);
      if (r.status === 200 && r.json) {
        board.help = (r.json.help || []).map(h => ({ ...h, at: h.at + (board.skew || 0) }));
        toast(on ? 'Asked the faction for help.' : 'Help request cancelled.');
      } else toast((r.json && r.json.error) || (r.status === 404 ? 'Your Mentat server needs an update for this.' : "Couldn't ask for help."));
    } catch (e) { toast("Can't reach the Mentat server."); }
    helpBusy = false;
    helpBtn.disabled = false;
    renderHelp();
    render();
  }
  helpBtn.addEventListener('click', () => {
    const target = attackTarget();
    const h = myHelp();
    if (target) askHelp(!(h && h.target === target), target);
  });

  function renderLight() {
    renderBonus();
    try { renderHelp(); } catch (e) { /* next second */ }
    const show = (cls, title, sub) => {
      light.hidden = false;
      light.className = `light ${cls}${cfg.lightSmall ? ' small' : ''}`;
      light.querySelector('b').textContent = title;
      light.querySelector('.sub').textContent = sub;
      light.title = `${title}. ${sub}`;
      light.setAttribute('aria-label', light.title);
    };
    const q = board && board.queue;
    if (!cfg.attackLight || !session || !q || !q.entries.length || !onAttackPage()) { light.hidden = true; return; }
    const est = chainInfo();
    const now = Date.now();
    const myId = board.me.id;
    const i = q.entries.findIndex(e => e.by === myId);
    const head = q.entries[0];
    const timer = est.running ? ` · timer ${mmss(est.left)}` : '';
    if (i === 0) {
      if (!est.running) return show('go', 'Your turn', `You're first in the queue: your hit starts the timing.`);
      const s = (est.times[0] - now) / SEC;
      if (s <= 1) return show('go', 'Your turn: hit now', `Everyone hits at ${mmss(q.hitAt)}${timer}`);
      return show('wait', `Your turn in ${mmss(s)}`, `Wait until the timer shows ${mmss(q.hitAt)}${timer}`);
    }
    const next = est.running ? (est.times[0] - now) / SEC : null;
    const who = `${head.name} is next${next !== null ? (next <= 1 ? ' (now)' : ` (in ${mmss(next)})`) : ' (starts the chain)'}`;
    const mine = i > 0 ? ` · you're #${i + 1}${est.running ? ` in ${mmss((est.times[i] - now) / SEC)}` : ''}` : " · you're not in the queue";
    show('', 'Warning: Not your turn', `${who}${mine}${timer}`);
  }

  // ---- The panel ----
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'War board');
  panel.innerHTML = `<div class="head">
      <div class="row1" title="Drag to move"><span class="grip" aria-hidden="true">⠿</span><div class="title">War board</div><button class="iconbtn" data-act="settings" aria-label="Settings" title="Settings">⚙</button><button class="iconbtn" data-act="close" aria-label="Close" title="Close">✕</button></div>
      <div class="chain" id="chain"></div><div class="warline" id="warline"></div><div class="eline" id="eline" hidden></div>
      <div class="tabs" role="tablist"><button role="tab" data-tab="queue">Queue</button><button role="tab" data-tab="enemy">Enemy</button><button role="tab" data-tab="faction">Faction</button><button role="tab" data-tab="targets">FFScouter</button></div>
    </div><div class="body" id="body"></div><div class="rsz l" data-rsz="l"></div><div class="rsz r" data-rsz="r"></div><div class="rsz b" data-rsz="b"></div><div class="rsz br" data-rsz="br" title="Drag to resize"></div>`;
  root.appendChild(panel);
  const $ = id => panel.querySelector(`#${id}`);
  let view = 'main'; // 'main' | 'settings'

  // Drag the title bar to move the board (the user's request, 2026-11-22). The place is kept as a
  // share of the screen (so it survives rotating and resizing) and always keeps the whole board
  // on screen; Settings → Reset places puts it back.
  const MIN_W = 300, MIN_H = 220; // the smallest the board can be resized to
  function placePanel() {
    if (EMBED) return; // fills Mentat's tab
    const p = cfg.panelPos;
    const st = panel.style;
    if (!p) { st.left = st.top = st.right = st.bottom = st.width = st.maxHeight = st.height = ''; return; }
    const w = Math.max(MIN_W, Math.min(p.w || 430, window.innerWidth - 8));
    const left = Math.max(4, Math.min(window.innerWidth - w - 4, p.x * window.innerWidth));
    const top = Math.max(4, Math.min(window.innerHeight - 120, p.y * window.innerHeight));
    const room = Math.max(160, window.innerHeight - top - 8);
    Object.assign(st, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto', width: `${w}px`, maxHeight: `${room}px`, height: p.h ? `${Math.max(MIN_H, Math.min(p.h, room))}px` : '' });
  }
  window.addEventListener('resize', placePanel);
  // Resize by dragging an edge or the corner (the user's request, 2026-12-06): left and right edges
  // change the width, the bottom edge the height, the corner both. Kept with the place (cfg.panelPos
  // w and h); Settings → Reset places puts the size back too.
  (function resizePanel() {
    if (EMBED) return;
    let start = null;
    panel.querySelectorAll('[data-rsz]').forEach(h => {
      h.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        e.preventDefault();
        const r = panel.getBoundingClientRect();
        start = { edge: h.dataset.rsz, x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
        try { h.setPointerCapture(e.pointerId); } catch (err) { /* moves still reach the handle while over it */ }
        panel.classList.add('dragging');
      });
      h.addEventListener('pointermove', e => {
        if (!start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        let { left, w, h: ht } = start;
        if (start.edge === 'r' || start.edge === 'br') w = start.w + dx;
        if (start.edge === 'l') { w = start.w - dx; left = start.left + dx; }
        w = Math.max(MIN_W, Math.min(w, window.innerWidth - 8));
        if (start.edge === 'l') left = start.left + start.w - w;
        if (start.edge === 'b' || start.edge === 'br') ht = Math.max(MIN_H, start.h + dy);
        const p = cfg.panelPos || {};
        cfg.panelPos = { x: left / window.innerWidth, y: start.top / window.innerHeight, w: Math.round(w), h: start.edge === 'b' || start.edge === 'br' ? Math.round(ht) : p.h || 0 };
        placePanel();
      });
      const end = () => {
        if (!start) return;
        start = null;
        panel.classList.remove('dragging');
        const r = panel.getBoundingClientRect();
        cfg.panelPos = { x: r.left / window.innerWidth, y: r.top / window.innerHeight, w: Math.round(r.width), h: (cfg.panelPos && cfg.panelPos.h) || 0 };
        saveCfg();
      };
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
    });
  })();
  (function dragPanel() {
    if (EMBED) return;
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
      if (start.moved) {
        // Save where it really ended up (after keeping it on screen).
        const r = panel.getBoundingClientRect();
        cfg.panelPos = { x: r.left / window.innerWidth, y: r.top / window.innerHeight, w: Math.round(r.width), h: (cfg.panelPos && cfg.panelPos.h) || 0 };
        saveCfg();
      }
      start = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  })();
  placePanel();

  HUB.onOpen = () => togglePanel(true);
  HUB.onOff = () => host.remove(); // its timers stop with the next page
  HUB.onSolo = solo => { fab.style.display = solo ? 'none' : ''; };
  if (HUB.solo) fab.style.display = 'none';
  function togglePanel(open = panel.hidden) {
    if (EMBED && open === !panel.hidden) return; // Mentat's tab shown or hidden again: nothing changed
    panel.hidden = !open;
    if (!EMBED) { cfg.open = open; saveCfg(); view = 'main'; } // in Mentat, keep Settings open across tab switches
    render(true);
    if (open) load();
  }

  // ---- Updates (the user's request, 2026-11-22) ----
  // Every board read from the server carries the newest script version. A userscript can't
  // replace itself: in Tampermonkey the Update button opens its update screen for the new
  // version; Torn PDA updates scripts itself, so there it says where to do it now.
  const newer = (a, b) => {
    const x = String(a || '').split('.').map(Number);
    const y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  };
  const latestVersion = () => (board && board.script && board.script.version) || '';
  const updateReady = () => !EMBED && newer(latestVersion(), VERSION); // Mentat's copy updates with the app
  // In "Mentat (all tools)" updates come with that script.
  const SCRIPT_URL = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.url : `${SERVER}/pda/mentat-war.user.js`;
  const SCRIPT_NAME = typeof MENTAT_ALL !== 'undefined' ? MENTAT_ALL.name : 'Mentat war board';
  let updateHelp = false;
  function updateHtml() {
    if (!updateReady()) return '';
    const how = isPda
      ? "Torn PDA updates its scripts by itself. To update now: Settings → Advanced browser settings → Manage scripts, open <b>${esc(SCRIPT_NAME)}</b> and load it again from its address, then reload this page."
      : /userscripts/i.test(handler)
        ? "Userscripts (Safari): Update now opens the script's address. Open the Userscripts extension from Safari's address bar and install the update it offers, then reload Torn."
        : "Tampermonkey opens its update screen: click <b>Update</b> there, then reload this page. If it only shows the script's text: Tampermonkey → Dashboard → Utilities → Install from URL, paste the address below.";
    return `<div class="note update"><b>Update available: ${esc(latestVersion())}</b> <span class="small">(you have ${VERSION})</span>
      <div class="join">${isPda ? '' : '<button class="btn primary" data-act="update">Update now</button>'}<button class="btn" data-act="updatehow">${updateHelp ? 'Hide how' : 'How'}</button></div>
      ${updateHelp || isPda ? `<p class="small" style="margin:6px 0 0">${how}</p><div class="join"><input readonly data-selectall value="${SCRIPT_URL}" aria-label="Script address"></div>` : ''}</div>`;
  }

  // ---- Drawing ----
  let lastBodyKey = '';
  function render(force = false) {
    renderFab();
    embedBadge();
    renderLight();
    if (panel.hidden) return;
    renderHead();
    const body = $('body');
    let html;
    if (!session) html = signInHtml();
    else if (view === 'settings') html = settingsHtml();
    else if (!board) html = `<p class="muted">${netError ? `<span class="err">${esc(netError)}</span>` : 'Loading…'}</p>`;
    else html = updateHtml() + (cfg.tab === 'enemy' ? enemyHtml() : cfg.tab === 'faction' ? factionHtml() : cfg.tab === 'targets' ? targetsHtml() : queueHtml());
    // Redraw only when something changed, so a tap isn't lost to a redraw (times tick in place).
    const key = html;
    if (!force && key === lastBodyKey) return tickTimes();
    const focus = root.activeElement && root.activeElement.id;
    const val = focus && root.activeElement.value;
    const scroll = body.scrollTop;
    if (focus && body.contains(root.activeElement) && !force) return tickTimes(); // don't redraw under someone typing
    body.innerHTML = html;
    body.scrollTop = scroll;
    if (focus) { const el = body.querySelector(`#${focus}`); if (el) { el.focus(); if (val !== undefined && el.value !== undefined) el.value = val; } }
    lastBodyKey = key;
    tickTimes();
  }

  function chainInfo() {
    const q = board && board.queue;
    if (!q) return null;
    return estimate(q.chain, q.hitAt, q.refill, q.entries.length);
  }
  const toneFor = s => (s < 60 ? 'bad' : s < 120 ? 'warn' : 'ok');

  function renderHead() {
    panel.classList.toggle('nohelp', hidden('help'));
    const tabs = panel.querySelectorAll('[data-tab]');
    tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === cfg.tab && view === 'main')));
    const q = board && board.queue;
    const own = board && board.own;
    $('chain').innerHTML = '';
    $('warline').textContent = '';
    if (!board) return;
    const dibCount = Object.keys((board.claims && board.claims.claims) || {}).length;
    tabs[0].textContent = willMode() ? `Dibs${dibCount ? ` (${dibCount})` : ''}` : `Queue${q && q.entries.length ? ` (${q.entries.length})` : ''}`;
    const e = board.enemy;
    tabs[1].textContent = e && e.counts ? `Enemy (${e.counts.okay} okay)` : 'Enemy';
    const oc = board.ours && board.ours.members ? countsOf(board.ours.members) : null;
    tabs[2].textContent = oc ? `Faction (${oc.online} online)` : 'Faction';
    const tShown = finder.results.filter(r => !(tStatus[r.id] && AWAY.has(tStatus[r.id].state))).length;
    tabs[3].textContent = finder.results.length ? `FFScouter (${tShown})` : 'FFScouter';
    panel.querySelector('.title').textContent = own ? `War board · ${own.name}` : 'War board';
    const c = q && q.chain;
    const est = chainInfo();
    if (q && q.noFaction) $('chain').innerHTML = '<span class="muted">The server\'s key can\'t see a faction chain.</span>';
    else if (est && est.running) $('chain').innerHTML = `<span class="big ${toneFor(est.left)}" data-chain>${mmss(est.left)}</span><span class="count">Chain ${num(c.current)}${c.max ? ` / ${num(c.max)}` : ''}</span>`;
    else if (c && c.cooldownUntil > Date.now()) $('chain').innerHTML = `<span class="muted">Chain cooldown</span> <span data-until="${c.cooldownUntil}"></span>`;
    else $('chain').innerHTML = `<span class="muted">${c ? 'No chain running' : 'Reading the chain…'}</span>`;
    if (netError) $('chain').insertAdjacentHTML('beforeend', `<span class="err">${esc(netError)}</span>`);
    const r = board.war && board.war.ranked;
    if (r && r.factions && r.factions.length === 2) {
      const us = r.factions.find(f => own && f.id === own.id) || r.factions[0];
      const them = r.factions.find(f => f !== us);
      if (r.start > Date.now()) $('warline').innerHTML = `Ranked war vs ${esc(them.name)} starts in <span data-until="${r.start}"></span>`;
      else if (!r.end || r.end > Date.now()) {
        // The score, large, at the right end of the chain line (the user's request, 2026-11-22).
        const lead = us.score - them.score;
        const tip = `${us.name} ${num(us.score)} – ${num(them.score)} ${them.name}`;
        $('chain').insertAdjacentHTML('beforeend', `<span class="score" title="${esc(tip)}">${num(us.score)} – ${num(them.score)}<span class="lead ${lead >= 0 ? 'ok' : 'bad'}">${lead >= 0 ? '+' : '−'}${num(Math.abs(lead))}</span></span>`);
        $('warline').innerHTML = `${esc(us.name)} vs ${esc(them.name)}${r.target ? ` · target ${num(r.target)}` : ''}`;
      }
    }
    renderEnergy();
  }

  // Energy (the user's requests, 2026-12-04 and 12-06): the enemy's online and idle members'
  // energy, a rough estimate worked out by the server (server/warenergy.js), against the energy our
  // members share themselves (no estimate for our side). Tap for how.
  function renderEnergy() {
    const el = $('eline');
    const w = board && board.warEnergy;
    if (!w || !w.us || !w.them || hidden('eline')) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const k = n => n >= 1e4 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : num(n);
    const t = w.them, u = w.us;
    const total = u.energy + t.energy;
    const pct = total ? Math.round(u.energy / total * 100) : 50;
    const rest = t.online + t.idle - t.counted;
    el.innerHTML = `<div class="erow" data-act="enote" title="Them: estimate · tap for details"><span class="muted">Energy <span class="einfo" aria-label="Details">i</span></span><span>Them <b>~${k(t.energy)}E</b> <span class="muted">(est., ~${num(t.attacks)} hits)</span></span><span>Us <b>${k(u.energy)}E</b> <span class="muted">(${u.sharing ? `${num(u.sharing)} sharing` : 'nobody sharing'})</span></span></div>
      <div class="ebar" data-act="enote" aria-hidden="true"><i class="t" style="width:${100 - pct}%"></i><i class="u" style="width:${pct}%"></i></div>
      ${cfg.enote ? `<div class="enote small muted"><b>Them: estimate.</b> ${num(t.online)} online${t.idle ? ` + ${num(t.idle)} idle` : ''} of ${num(t.members)}. ${num(t.counted)} read${t.counted ? ` (${num(t.stacked)} with their stack${t.late ? `; ${num(t.late)} from first reading, after the start` : ''}; ${num(t.attacksMade)} attacks, ${num(t.xanax)} Xanax, ${num(t.cans)} energy drinks since the start)` : ''}${rest > 0 ? `; ${num(rest)} not read yet: ~${num(t.perMember)}E each (${num(w.stack)}E stack${t.hits ? `, less ${num(t.hits)} chain hits spread over all members` : ''})` : ''}. Cap ${num(w.cap || 1000)}E. Unused refills not counted. Us: shared energy only (last 30 min).<br><b>On each enemy:</b> <span class="eE">E</span> energy now (est.) · purple letter: likely drug (dashed: maybe): X Xanax, V Vicodin, L LSD, K Ketamine, C Cannabis, Ec Ecstasy, O Opium, P PCP, Sh Shrooms, Sp Speed · R refill unused today. Tap an enemy: Stacked: Yes/No: energy at the start (? not read) · ⚔ attacks this war (* from first reading) · drug and refill times. <a href="${GUIDE}#enemy-energy">More in the guide</a>.</div>` : ''}`;
  }

  // Countdowns between redraws.
  function tickTimes() {
    if (panel.hidden) return;
    const now = Date.now();
    panel.querySelectorAll('[data-until]').forEach(el => { el.textContent = mmss((Number(el.dataset.until) - now) / SEC); });
    const est = chainInfo();
    const ch = panel.querySelector('[data-chain]');
    if (ch && est) { ch.textContent = mmss(est.left); ch.className = `big ${toneFor(est.left)}`; }
    if (!est || !board) return;
    const q = board.queue;
    panel.querySelectorAll('[data-eta]').forEach(el => {
      const i = Number(el.dataset.eta);
      const e = q.entries[i];
      if (!e) return;
      el.innerHTML = etaHtml(e, i, est, now);
    });
    const banner = panel.querySelector('[data-turn]');
    if (banner) { const t = turnHtml(est, now); banner.className = t.cls; banner.innerHTML = t.html; }
  }

  function etaHtml(e, i, est, now) {
    if (!est.running) return `<div class="in">${i === 0 ? 'first' : `+${mmss(est.after[i])}`}</div><div class="at">${i === 0 ? 'starts the timing' : 'after the first hit'}</div>`;
    const t = est.times[i];
    if (!drift.has(e.id)) drift.set(e.id, t);
    const d = Math.round((t - drift.get(e.id)) / SEC);
    const s = (t - now) / SEC;
    const inTxt = s <= 1 ? (i === 0 ? 'now' : 'next') : mmss(s);
    const cls = i === 0 && s <= 1 ? (est.left < 60 ? 'bad' : 'warn') : s < 60 ? 'warn' : '';
    return `<div class="in ${cls}">${inTxt}</div><div class="at">${tct(t)} TCT</div>${Math.abs(d) >= 5 ? `<div class="drift">${d > 0 ? `${mmss(d)} later` : `${mmss(-d)} sooner`}</div>` : ''}`;
  }

  // The note at the top of the queue when it's your turn, or nearly.
  function turnHtml(est, now) {
    const q = board.queue;
    const myId = board.me.id;
    const i = q.entries.findIndex(e => e.by === myId);
    if (i < 0) return { cls: 'note', html: `${q.entries.length ? `${q.entries.length} in the queue.` : 'Nobody is queued.'} Everyone hits at <b>${mmss(q.hitAt)}</b> left.` };
    if (!est.running) return { cls: 'note turn', html: i === 0 ? 'You\'re <b>first</b>: your hit starts the timing.' : `You're <b>#${i + 1}</b>: ${mmss(est.after[i])} after the first hit.` };
    const s = (est.times[i] - now) / SEC;
    if (i === 0 && s <= 1) return { cls: 'note go', html: `Your turn: <b>hit now</b> (timer ${mmss(est.left)}).` };
    return { cls: `note turn`, html: `You're <b>#${i + 1}</b>: hit in <b>${mmss(s)}</b>, at ${tct(est.times[i])} TCT.` };
  }

  function targetHtml(e, i) {
    const q = board.queue;
    const est = chainInfo();
    const n = est && est.running ? bonusAt(q.chain.current + 1 + i) : 0;
    const bonus = n ? ` <div class="bwarn">Bonus hit #${num(n)}${e.target && enemyKnown() && !enemyHas(e.target) ? `: this target isn't in ${esc(board.enemy.name)}, pick a war target` : ': hit a war target'}</div>` : '';
    if (!e.target) return bonus;
    const t = e.targetInfo;
    const name = t && t.name ? `${esc(t.name)} [${e.target}]` : `[${e.target}]`;
    let st = '';
    if (t && t.missing) st = ' · <span class="bad">no such player</span>';
    else if (t && t.state) {
      const left = t.until ? (t.until - Date.now()) / SEC : 0;
      const tone = t.state === 'Okay' ? 'ok' : t.state === 'Hospital' ? 'bad' : t.state === 'Traveling' || t.state === 'Abroad' ? 'info' : 'warn';
      st = ` · <span class="${tone}">${esc(t.state === 'Okay' ? 'Okay' : t.description || t.state)}${left > 0 ? ` <span data-until="${t.until}"></span>` : ''}</span>`;
    }
    return `<div class="tgt">→ <a href="https://www.torn.com/profiles.php?XID=${e.target}">${name}</a>${st}${ffText(e.target)} · <a href="https://www.torn.com/page.php?sid=attack&user2ID=${e.target}">Attack</a></div>${bonus}`;
  }

  let editingTarget = 0; // queue entry whose target is being edited

  // The queue as one line for Torn chat (the user's request, 2026-11-22): order, names, targets
  // and the estimated TCT time of each hit (or "+3:00" after the first hit when no chain runs).
  // Format from the user: "Current Queue: Name : Target > Name : Target > Name : Target >".
  function queueLine() {
    const parts = board.queue.entries.map(e => {
      const t = !e.target ? 'no target' : e.targetInfo && e.targetInfo.name ? e.targetInfo.name : String(e.target);
      return `${e.name} : ${t} >`;
    });
    return `Current Queue: ${parts.join(' ')}`;
  }
  async function copyText(text) {
    try { if (typeof GM_setClipboard === 'function') { GM_setClipboard(text, 'text'); return true; } } catch (e) { /* next way */ }
    try { if (GM4 && typeof GM4.setClipboard === 'function') { await GM4.setClipboard(text, 'text/plain'); return true; } } catch (e) { /* next way */ }
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* next way */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch (e) { /* show it instead */ }
    return false;
  }
  // When copying isn't allowed (some phone browsers), show the line selected to copy by hand.
  function showCopyBox(text) {
    const old = root.querySelector('.copybox');
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'copybox';
    box.setAttribute('role', 'dialog');
    box.innerHTML = '<b>Copy this into chat</b><textarea readonly></textarea><div class="join"><button class="btn primary">Done</button></div>';
    box.querySelector('textarea').value = text;
    box.querySelector('button').addEventListener('click', () => box.remove());
    root.appendChild(box);
    const ta = box.querySelector('textarea');
    ta.focus();
    ta.select();
  }

  // Chain leads can put faction members in the queue (the user's request, 2026-11-22).
  function addMemberHtml() {
    if (!board.me.lead) return '';
    const roster = (board.roster || []).filter(m => m.id !== board.me.id);
    if (!roster.length) return '<p class="small" style="margin-top:8px">Member list not read yet (a minute or two).</p>';
    const dot = m => (m.last === 'Online' ? '● ' : m.last === 'Idle' ? '◐ ' : '');
    return `<h3>Add a member (chain leads)</h3>
      <div class="join"><select id="addwho" aria-label="Faction member"><option value="">Pick a member…</option>${roster.map(m => `<option value="${m.id}">${dot(m)}${esc(m.name)}${m.state && m.state !== 'Okay' ? ` (${esc(m.state)})` : ''}</option>`).join('')}</select></div>
      <div class="join"><input id="addtgt" inputmode="numeric" autocomplete="off" placeholder="Their target ID or profile link (optional)" aria-label="Their target (optional)"><button class="btn primary" data-act="addmember">Add to the queue</button></div>`;
  }

  // Queue or Hit at will (the user's request, 2026-11-26): chain subleads and up switch it.
  const willMode = () => !!(board && board.queue && board.queue.mode === 'will');
  function modeHtml() {
    const q = board.queue;
    const by = q.modeBy ? ` <span class="small">(set by ${esc(q.modeBy)})</span>` : '';
    if (!board.me.lead) return `<div class="sortrow"><span>Mode:</span> <b>${willMode() ? 'Hit at will' : 'Queue'}</b>${by}</div>`;
    return `<div class="filters" role="group" aria-label="Mode"><span class="small" style="align-self:center">Mode:</span>
      <button data-act="mode" data-mode="queue" aria-pressed="${!willMode()}">Queue</button><button data-act="mode" data-mode="will" aria-pressed="${willMode()}">Hit at will</button>${by}</div>`;
  }
  // Med deals (the user's request, 2026-12-06): a small M button on each enemy flags them as
  // med-dealt with you; the row gets a blue border and says who with. Tap again to take yours off;
  // chain leads and admins can take off anyone's (server/meddeals.js).
  const medDeal = id => (board && board.medDeals && board.medDeals[id]) || null;
  const canClearDeals = () => !!board && (board.me.role === 'admin' || board.me.role === 'lead');
  // A row's outline (the user's request, 2026-12-06): blue for a med deal, else green online,
  // yellow idle ("away"); the gold left edge for dibs stays either way.
  function rowClass(m, claimed) {
    const c = [];
    if (claimed) c.push('claimed');
    if (medDeal(m.id)) c.push('meddeal');
    else if ((m.last === 'Online' || m.last === 'Idle') && !hidden('outline')) c.push(`on-${m.last}`);
    return c.join(' ');
  }
  // What an enemy stacked and used (the user's requests, 2026-12-06), from the server's readings of
  // their public personal stats (server/warenergy.js), kept small (the user: "minimalism, symbols and
  // single letters"): pills by the name for the drug they're likely on (solid) or may be on (dashed)
  // and R for a refill still to use today; one line: a green E with their energy now · Stacked:
  // Yes/No: their energy at the start · ⚔ attacks this war. Tap the line for times and details.
  // Boosters aren't shown (the user, 2026-12-06): the counter can't say which booster, and energy
  // drinks, the ones that matter for energy, have their own.
  const USE_NAMES = { x: 'Xanax', v: 'Vicodin', can: 'Cannabis', ecs: 'Ecstasy', ket: 'Ketamine', lsd: 'LSD', opi: 'Opium', pcp: 'PCP', shr: 'Shrooms', spe: 'Speed', e: 'Energy drink', r: 'Refill' };
  const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const useOpen = new Set();
  const useOf = id => { const w = board && board.warEnergy; return (w && w.use && w.use[id]) || null; };
  const kE = n => (n >= 1000 ? `${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k` : num(n));
  const hmOf = t => tct(t).slice(0, 5);
  function usePills(id) {
    const u = useOf(id);
    if (!u || hidden('pills')) return '';
    let h = '';
    const d = u.drug;
    if (d) h += `<span class="pill drug ${d.state}" title="${esc(`${d.name} taken ${hmOf(d.from)}–${hmOf(d.to)} TCT: ${d.state === 'on' ? 'likely' : 'maybe'} still on it (till ~${hmOf(d.from + d.lo * 60e3)}–${hmOf(d.to + d.hi * 60e3)})`)}">${esc(d.letter)}</span>`;
    if (u.refillToday === false) h += '<span class="pill refill" title="Refill not used today">R</span>';
    return h;
  }
  // ~Energy on the status line (always shown).
  function useEnergy(id) {
    const u = useOf(id);
    return u && !hidden('e') ? ` · <span class="eE">E</span>~${kE(u.energy)}` : '';
  }
  // The rest only when the row is tapped open (the user, 2026-12-06): Stacked, attacks, times.
  function useLine(id) {
    const w = board && board.warEnergy;
    const u = useOf(id);
    if (!u || !useOpen.has(id) || hidden('details')) return '';
    const now = Date.now();
    const p = u.pre;
    // Stacked (the user, 2026-12-06: "Stacked: Yes/No: Energy"): yes when they took Xanax, energy
    // drinks or a refill in the 3 days before and came out above a full bar.
    const stacked = p ? (p.x || p.e || p.r) && u.stack > w.bar : null;
    const bits = [p ? `Stacked: ${stacked ? 'Yes' : 'No'}: ${kE(u.stack)}` : 'Stacked: ?'];
    if (now >= w.start && u.since.a) bits.push(`⚔${num(u.since.a)}${u.late ? '*' : ''}`);
    const win = e => `${hmOf(e[2])}–${hmOf(e[3])}`;
    const lines = [bits.join(' · ')];
    if (u.drug) lines.push(`${esc(u.drug.name)} ${win([0, 0, u.drug.from, u.drug.to])}: ${u.drug.state === 'on' ? 'likely' : 'maybe'} on it till ~${hmOf(u.drug.from + u.drug.lo * 60e3)}–${hmOf(u.drug.to + u.drug.hi * 60e3)}`);
    lines.push(`Refill: ${u.refillToday === false ? 'not used today' : u.refillToday ? 'used today' : 'not seen today'}`);
    lines.push(u.donator === false ? 'Not a donator: 100 bar, regen 5E per 15 min' : u.donator ? 'Donator: 150 bar, regen 5E per 10 min' : 'Donator status not read: counted as one (150 bar)');
    if (now >= w.start) {
      const used = Object.keys(USE_NAMES).filter(k => u.since[k]).map(k => {
        const e = (u.ev || []).filter(x => x[0] === k && x[3] >= w.start).pop();
        return `${USE_NAMES[k]}${u.since[k] > 1 ? ` ×${u.since[k]}` : ''}${e ? ` ${win(e)}` : ''}`;
      });
      if (used.length) lines.push(`This war: ${used.join(' · ')}`);
    }
    return `<div class="use">${lines.join('<br>')}</div>`;
  }
  function medLine(id) {
    const d = medDeal(id);
    return d ? `<div class="med">Med deal with ${d.by === board.me.id ? 'you' : esc(d.name)}</div>` : '';
  }
  // Pin an enemy to the top of the Enemy list (the user's request, 2026-12-06): a small star before
  // the name, kept on this device (cfg.pins, at most 50).
  const pinsOn = () => !hidden('pins');
  function pinButton(id) {
    if (!pinsOn()) return '';
    const on = (cfg.pins || []).includes(id);
    return `<button class="pin${on ? ' on' : ''}" data-act="pin" data-target="${id}" aria-pressed="${on}" title="${on ? 'Unpin' : 'Pin to the top'}" aria-label="${on ? 'Unpin' : 'Pin to the top'}">${on ? '★' : '☆'}</button>`;
  }
  function medButton(id, name) {
    if (hidden('med')) return '';
    const d = medDeal(id);
    const mine = d && d.by === board.me.id;
    const tip = !d ? `Flag a med deal between you and ${name}` : mine ? 'Your med deal: tap to take it off' : canClearDeals() ? `Med deal with ${d.name}: tap to clear it` : `Med deal with ${d.name} (only they, chain leads and admins can clear it)`;
    return `<button class="btn mbtn ${d ? 'on' : ''}" data-act="meddeal" data-target="${id}" data-on="${d ? 0 : 1}" aria-pressed="${!!d}" title="${esc(tip)}" aria-label="${esc(tip)}"${d && !mine && !canClearDeals() ? ' disabled' : ''}>M</button>`;
  }

  // Chain leads and subleads can take someone else's dibs off a player (the user's rule, 2026-12-09).
  function clearDibsButton(id, list) {
    if (!board.me.lead || !list.some(c => c.by !== board.me.id)) return '';
    const names = list.map(c => (c.by === board.me.id ? 'you' : c.name)).join(', ');
    return `<button class="btn dclear" data-act="dibsclear" data-target="${id}" title="Remove the dibs (${esc(names)})" aria-label="Remove the dibs on this player (${esc(names)})">Clear</button>`;
  }

  // Hit at will: the queue page shows who has dibs on whom.
  function dibsHtml() {
    const q = board.queue;
    const now = Date.now();
    const myId = board.me.id;
    const claims = (board.claims && board.claims.claims) || {};
    const members = new Map(((board.enemy && board.enemy.members) || []).map(m => [m.id, m]));
    const rows = Object.entries(claims).map(([id, list]) => ({ id: Number(id), list, first: Math.min(...list.map(c => c.at)) }))
      .sort((a, b) => a.first - b.first)
      .map(({ id, list }) => {
        const m = members.get(id);
        const mine = list.some(c => c.by === myId);
        const st = m ? statusOf(m, now) : null;
        return `<li class="${m ? rowClass(m, true) : `claimed${medDeal(id) ? ' meddeal' : ''}`}"><div><div class="nm"><a href="https://www.torn.com/profiles.php?XID=${id}">${m ? esc(m.name) : `[${id}]`}</a>${m ? ` <span class="small">Lv ${m.level}</span>` : ''}${ffText(id)}${usePills(id)}</div>
          ${st ? `<div class="st"><span class="${st.tone}">${st.html}</span></div>` : ''}
          <div class="dibs">Dibs: ${list.map((c, i) => `${list.length > 1 ? `${i + 1}. ` : ''}${c.by === myId ? 'you' : esc(c.name)} <span class="muted">${ago(c.at)}</span>`).join(' · ')}${clearDibsButton(id, list)}</div></div>
          <div class="side">${mine ? `<button class="btn on" data-act="dibs" data-target="${id}" data-on="0" aria-pressed="true">Dibs ✓</button>` : `<button class="btn" data-act="dibs" data-target="${id}" data-on="1">Dibs</button>`}
            <a class="btn primary" href="https://www.torn.com/page.php?sid=attack&user2ID=${id}">Attack</a></div>${medLine(id)}</li>`;
      }).join('');
    return `${liveAttacksHtml()}${modeHtml()}
      <p class="small help" style="margin:0 0 8px">Hit at will: no queue. Dib targets on the Enemy tab.</p>
      ${rows ? `<ul class="enemy">${rows}</ul>` : '<p class="muted">Nobody has dibs right now.</p>'}
      ${q.paused ? `<p class="small">${q.paused} queue ${q.paused === 1 ? 'entry' : 'entries'} kept for Queue mode.</p>` : ''}`;
  }

  // ---- Live attacks (the user's request, 2026-12-10) ----
  // The faction's attacks, ours and against us, from the server's reading of the faction attack log
  // (server/liveattacks.js: every 10 s while someone has this tab open). Torn lists an attack once it
  // has ended, so that's when it shows. At the top of the tab; collapsed, it isn't read (cfg.atkOpen).
  const ATK_WIN = new Set(['Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Special', 'Bounty']);
  const agoS = ms => { const s = Math.max(0, Math.round((Date.now() - ms) / SEC)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`; };
  // Finished attacks against us: Attack whoever hit us (not shown when they were stealthed: Torn doesn't
  // say who). Ours have no button: the fight is over (the user, 2026-12-10); Assist is on the Live tab.
  function atkButton(x) {
    const id = x.dir === 'in' ? x.a && x.a.id : 0;
    if (!id) return '';
    return `<a class="btn primary ab" href="https://www.torn.com/page.php?sid=attack&user2ID=${id}" title="Attack back: ${esc(x.a.name)}">Attack</a>`;
  }
  function liveAttacksHtml() {
    const A = board.attacks;
    const help = board.help || [];
    // Members on an attack page now (their boards say so; Torn doesn't list fights in progress). Someone
    // asking for help shows as that instead.
    const asking = new Set(help.map(h => h.by));
    // Only while their target is out of hospital (the user's request, 2026-12-10): on the attack page of
    // someone in hospital is waiting, not attacking. The board's own enemy list if it has them (Live
    // keeps it fresher), else the server's reading; not known yet = shown.
    const now = Date.now();
    const hospUntil = f => {
      const m = board.enemy && board.enemy.members && board.enemy.members.find(x => x.id === f.target);
      if (m) return m.state === 'Hospital' ? m.until || 0 : 0;
      return f.hosp || 0;
    };
    const fights = (board.fights || []).filter(f => !asking.has(f.by) && !(hospUntil(f) > now));
    if (!A && !help.length && !fights.length) return '';
    // Tabs (the user's request, 2026-12-10): Live = fights going on now (asking for help, attacking);
    // All / Ours / Against us = the finished attacks from the attack log.
    const show = ['live', 'all', 'out', 'in'].includes(cfg.atkShow) ? cfg.atkShow : 'live';
    const open = cfg.atkOpen !== false;
    const title = `<h3 class="atkh"><button data-act="atktoggle" aria-expanded="${open}" title="${open ? 'Collapse' : 'Expand'}"><span class="chev" aria-hidden="true">${open ? '▾' : '▸'}</span> Live attacks</button>${fights.length ? ` <span class="pill fightc">${fights.length} attacking</span>` : ''}${help.length ? ` <span class="pill helpc">${help.length} asking for help</span>` : ''}</h3>`;
    if (!open) return `<div class="atkbox">${title}</div>`;
    // Members asking for help, first (their fight is still going: Assist joins it).
    const helpRows = help.map(h => `<li class="helpme"><span class="t">${agoS(h.at)}</span><span><b>${h.by === board.me.id ? 'You' : esc(h.name)}</b> ${h.by === board.me.id ? 'asked' : 'needs'} help on <a href="https://www.torn.com/profiles.php?XID=${h.target}">${esc(h.tname || `[${h.target}]`)}</a></span>${h.by === board.me.id
      ? '<button class="btn ab" data-act="helpcancel">Cancel</button>'
      : `<a class="btn primary ab" href="https://www.torn.com/page.php?sid=attack&user2ID=${h.target}" title="Join the fight on ${esc(h.tname || h.target)}">Assist</a>`}</li>`).join('');
    const fightRows = fights.map(f => `<li class="fight"><span class="t">${agoS(f.at)}</span><span><b>${f.by === board.me.id ? 'You' : esc(f.name)}</b> attacking <a href="https://www.torn.com/profiles.php?XID=${f.target}">${esc(f.tname || `[${f.target}]`)}</a></span>${f.by === board.me.id ? '' : `<a class="btn ab" href="https://www.torn.com/page.php?sid=attack&user2ID=${f.target}" title="Join the fight on ${esc(f.tname || f.target)}">Assist</a>`}</li>`).join('');
    const topRows = helpRows + fightRows;
    const head = `${title}<div class="filters" role="group" aria-label="Which attacks">${[['live', 'Live'], ['all', 'All'], ['out', 'Ours'], ['in', 'Against us']].map(([v, l]) => `<button data-act="atkshow" data-v="${v}" aria-pressed="${show === v}">${l}</button>`).join('')}</div>`;
    if (show === 'live') return `<div class="atkbox">${head}${topRows ? `<ul class="atk">${topRows}</ul>` : '<p class="muted">Nobody is attacking right now.</p>'}</div>`;
    if (!A) return `<div class="atkbox">${head}<p class="muted">Reading…</p></div>`;
    if (A.status === 'denied') return `<div class="atkbox">${head}<p class="small bad">The server's API key can't read the faction attack log (needs faction API access).</p></div>`;
    const who = p => (p ? `<a href="https://www.torn.com/profiles.php?XID=${p.id}">${esc(p.name)}</a>` : '<span class="muted">Someone</span>');
    // The 10 newest only (the user's request, 2026-12-10: finished attacks stayed on for hours).
    const rows = (A.list || []).filter(x => show === 'all' || x.dir === show).slice(0, 10).map(x => {
      const won = ATK_WIN.has(x.r);
      const tone = x.dir === 'in' ? (won ? 'bad' : 'ok') : won ? 'ok' : 'warn';
      const other = x.dir === 'out' ? x.d : x.dir === 'in' ? x.a : null;
      return `<li class="${x.dir}" title="${esc(`${tct(x.t)} TCT${x.ff ? ` · fair fight ${x.ff.toFixed(2)}` : ''}`)}"><span class="t">${agoS(x.t)}</span><span>${who(x.a)} → ${who(x.d)}${other && other.fn ? ` <span class="small">${esc(other.fn)}</span>` : ''}</span><span class="${tone}">${esc(x.r)}</span>${x.dir === 'out' && x.rg ? `<span class="small">+${x.rg.toFixed(2)}</span>` : ''}${x.ch ? `<span class="small">#${num(x.ch)}</span>` : ''}${x.rw ? '<span class="pill rw" title="Ranked war">RW</span>' : ''}${atkButton(x)}</li>`;
    }).join('');
    return `<div class="atkbox">${head}${rows ? `<ul class="atk">${rows}</ul>` : `<p class="muted">${A.status ? 'None in the last 6 hours.' : 'Reading…'}</p>`}
      <p class="small muted" style="margin:4px 0 0">Shown once they end${A.at ? ` · read ${agoS(A.at)} ago` : ''}</p></div>`;
  }

  function queueHtml() {
    if (willMode()) return dibsHtml();
    const q = board.queue;
    const est = chainInfo();
    const now = Date.now();
    const myId = board.me.id;
    const options = [];
    for (let s = 30; s <= 270; s += 15) options.push(`<option value="${s}" ${s === q.hitAt ? 'selected' : ''}>${mmss(s)}</option>`);
    const rows = q.entries.map((e, i) => {
      const mine = e.by === myId;
      const acts = [];
      if (mine || board.me.lead) acts.push(`<button class="btn" data-act="tgtedit" data-entry="${e.id}">${e.target ? 'Change target' : 'Add target'}</button>`);
      if (mine) {
        acts.push(`<button class="btn" data-act="done" data-entry="${e.id}">I hit</button>`);
        if (i < q.entries.length - 1) acts.push(`<button class="btn" data-act="later" data-entry="${e.id}">Let next go first</button>`);
        acts.push(`<button class="btn danger" data-act="leave" data-entry="${e.id}">Leave</button>`);
      } else {
        if (i === 0 && est.running && est.left <= q.hitAt - 30) acts.push(`<button class="btn danger" data-act="skip" data-entry="${e.id}">Skip ${esc(e.name)}</button>`);
        if (board.me.lead) acts.push(`<button class="btn danger" data-act="remove" data-entry="${e.id}" data-name="${esc(e.name)}">Remove</button>`);
      }
      return `<li class="${mine ? 'mine' : ''}"><div class="pos">${i + 1}</div>
        <div class="who"><b>${esc(e.name)}</b>${mine ? ' <span class="small">(you)</span>' : ''}${e.note ? ` <span class="small">${esc(e.note)}</span>` : ''}${e.addedBy ? ` <span class="small">· added by ${esc(e.addedBy)}</span>` : ''}${e.bumped ? `<div class="small warn">Moved back: in hospital until ${tct(e.bumped.out).slice(0, 5)} TCT (out <span data-until="${e.bumped.out}"></span>)</div>` : ''}${targetHtml(e, i)}</div>
        <div class="eta" data-eta="${i}"></div>
        ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
        ${editingTarget === e.id ? `<div class="acts tgtform"><input id="tgtin" inputmode="numeric" autocomplete="off" placeholder="Target ID or profile link" aria-label="Target for ${esc(e.name)}" value="${e.target || ''}"><button class="btn primary" data-act="tgtsave" data-entry="${e.id}">Save</button>${e.target ? `<button class="btn" data-act="tgtclear" data-entry="${e.id}">No target</button>` : ''}<button class="btn" data-act="tgtcancel">Cancel</button></div>` : ''}</li>`;
    }).join('');
    const recent = (q.recent || []).slice(0, 6).map(h => `<li>${esc(h.name)} · ${esc(h.how)}${h.chain ? ` (#${num(h.chain)})` : ''}${h.timerAt ? ` at ${mmss(h.timerAt)}` : ''} · <span class="muted">${ago(h.at)}</span></li>`).join('');
    const watching = (q.watching || []).map(w => esc(w.name)).join(', ');
    return `${liveAttacksHtml()}${modeHtml()}<div class="note" data-turn></div>
      <div class="pace"><label for="hitat">Hit speed: everyone hits at</label>${board.me.lead ? `<select id="hitat" data-act="hitAt">${options.join('')}</select>` : `<b>${mmss(q.hitAt)}</b>`}<span class="small">left on the timer${board.me.lead ? '' : ' (set by chain leads and subleads)'}</span></div>
      <div class="small">Timer refills to ${mmss(q.refill)}${q.refillSeen ? '' : ' (assumed)'} · a hit every ${mmss(est.step)}${q.pace !== null ? ` · landing at ~<b>${mmss(q.pace)}</b> (last ${q.paceCount})` : ''}${q.hitAtBy ? ` · set by ${esc(q.hitAtBy)}` : ''}</div>
      ${rows ? `<div class="join" style="margin-top:8px"><button class="btn" data-act="copyq" title="Names and targets, one line">Copy queue for chat</button></div><ol class="q">${rows}</ol>` : '<p class="muted">The queue is empty.</p>'}
      <div class="join"><input id="jt" inputmode="numeric" autocomplete="off" placeholder="Target ID or profile link (optional)" aria-label="Target ID or profile link (optional)"><button class="btn primary" data-act="join">Join the queue</button></div>
      ${addMemberHtml()}
      <div class="small help" style="margin-top:4px">Your hit comes off the queue by itself. Times follow the real timer. In hospital past your turn: moved back to when you're out (hits at 1:30 left). Queued target lands in hospital: that person comes off the queue.</div>
      ${recent ? `<h3>Recent hits</h3><ul class="recent">${recent}</ul>` : ''}
      ${watching ? `<p class="small" style="margin-top:10px">On the board now: ${watching}</p>` : ''}`;
  }

  // ---- Enemy ----
  function statusOf(m, now) {
    const left = m.until ? (m.until - now) / SEC : 0;
    if (m.state === 'Okay') return { tone: 'ok', html: 'Okay' };
    if (m.state === 'Hospital') return { tone: 'bad', html: `<span title="${esc(m.description)}">Hospital${left > 0 ? ` <span data-until="${m.until}"></span>` : ''}</span>` };
    if (m.state === 'Jail') return { tone: 'warn', html: `Jail${left > 0 ? ` <span data-until="${m.until}"></span>` : ''}` };
    if (m.state === 'Traveling') {
      const t = m.trip;
      const land = t && (t.expected || (t.landLo && t.landHi ? (t.landLo + t.landHi) / 2 : 0));
      return { tone: 'info', html: `${esc(m.description)}${land ? ` · lands ~${tct(land).slice(0, 5)} TCT` : ''}` };
    }
    return { tone: 'info', html: esc(m.description || m.state) };
  }
  // Filters and sorting as in Mentat's War tab (src/ui/war.js memberRows), plus Dibs.
  const FILTERS = [['all', 'All'], ['range', 'Around your range'], ['hittable', 'Hittable now'], ['soon', 'Out or landing within 15 min'], ['hospital', 'Hospital'], ['travel', 'Traveling / abroad'], ['online', 'Online / idle'], ['dibs', 'Dibs']];
  const SORTS = [['status', 'Status (hittable first)'], ['out', 'Out of hospital soonest'], ['level', 'Level'], ['stats', 'Est. stats'], ['active', 'Last active'], ['name', 'Name']];
  // Each sort's order in words, as it is (dir 1) and reversed (-1), for the order toggles (the
  // user's request, 2026-12-04: high to low / low to high for the second sort).
  const SORT_ORDER = {
    status: ['Hittable first', 'Hittable last'], out: ['Soonest first', 'Latest first'], level: ['High → low', 'Low → high'],
    stats: ['Low → high', 'High → low'], active: ['Recent first', 'Longest ago first'], name: ['A → Z', 'Z → A'],
  };
  const orderText = (key, d) => (SORT_ORDER[key] || SORT_ORDER.status)[d === -1 ? 1 : 0];
  function sortMembers(rows, p = '') {
    const o = { sort: cfg[`${p}sort`], dir: cfg[`${p}dir`], sort2: cfg[`${p}sort2`], dir2: cfg[`${p}dir2`] };
    const rank = m => (m.state === 'Okay' ? 0 : m.state === 'Hospital' ? 1 : m.state === 'Jail' ? 2 : m.state === 'Traveling' ? 3 : m.state === 'Abroad' ? 4 : 5);
    const actRank = m => (m.last === 'Online' ? 0 : m.last === 'Idle' ? 1 : 2);
    const bs = m => (ffOf(m.id) && ffOf(m.id).bs) || 0;
    const nextAt = m => (m.state === 'Hospital' || m.state === 'Jail' ? m.until : m.trip ? (m.trip.expected || m.trip.landHi) : 0);
    const sec = o.sort2 && o.sort2 !== o.sort ? o.sort2 : '';
    const timed = m => m.state === 'Hospital' || m.state === 'Jail' || m.state === 'Traveling';
    const sorters = {
      // Hospital and jail always by earliest release, travellers by earliest landing, even with a
      // second sort; the second sort orders the rest.
      status: (a, b) => rank(a) - rank(b) || (timed(a) ? nextAt(a) - nextAt(b) : 0) || (sec ? 0 : nextAt(a) - nextAt(b) || actRank(a) - actRank(b) || b.level - a.level),
      out: (a, b) => (a.state === 'Hospital' ? a.until : Infinity) - (b.state === 'Hospital' ? b.until : Infinity) || rank(a) - rank(b),
      level: (a, b) => b.level - a.level,
      stats: (a, b) => bs(a) - bs(b),
      active: (a, b) => actRank(a) - actRank(b) || b.lastAt - a.lastAt,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    const byKey = (key, d, a, b) => {
      if (key === 'stats' && (!bs(a) || !bs(b))) return (!bs(a)) - (!bs(b)); // no estimate: last
      return d * (sorters[key] || sorters.status)(a, b);
    };
    const dir = o.dir === -1 ? -1 : 1;
    const dir2 = o.dir2 === -1 ? -1 : 1;
    return rows.sort((a, b) => byKey(o.sort, dir, a, b) || (sec ? byKey(sec, dir2, a, b) : 0) || sorters.status(a, b) || a.name.localeCompare(b.name));
  }
  const LIVE = [[0, 'Off'], [3, '3 s'], [5, '5 s'], [10, '10 s']];
  // Online, Idle and Offline check boxes (the user's request, 2026-11-22): unticking one hides
  // those people, on top of the chosen filter. Each tab has its own.
  const activityOk = (m, p) => cfg[`${p}${m.last === 'Online' ? 'online' : m.last === 'Idle' ? 'idle' : 'offline'}`] !== false;
  const activityHtml = p => `<div class="actrow" role="group" aria-label="Show by activity"><span class="small">Show:</span>
      <label><input type="checkbox" data-activity="${p}online" ${cfg[`${p}online`] !== false ? 'checked' : ''}><span class="dot Online"></span>Online</label>
      <label><input type="checkbox" data-activity="${p}idle" ${cfg[`${p}idle`] !== false ? 'checked' : ''}><span class="dot Idle"></span>Idle</label>
      <label><input type="checkbox" data-activity="${p}offline" ${cfg[`${p}offline`] !== false ? 'checked' : ''}><span class="dot Offline"></span>Offline</label></div>`;
  function liveNote() {
    const calls = cfg.live ? Math.round(60 / cfg.live) : 0;
    if (!cfg.live) return cfg.tab === 'faction' ? 'Off: the list refreshes every couple of minutes from the server. Live refreshes it every 3, 5 or 10 s with your own API key while this tab is open.' : 'Off: the enemy refreshes every minute from the server. Live refreshes it every 3, 5 or 10 s with your own API key while this tab is open.';
    if (!liveKey) return `<span class="warn">Live uses your own API key</span> (Public is enough): about ${calls} calls a minute while this tab is open. It's kept in this script's storage on this device and only sent to api.torn.com.
      <span class="join"><input id="livekey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="Your API key" aria-label="Your API key for Live"><button class="btn primary" data-act="livekey">Use for Live</button></span>`;
    const e = cfg.tab === 'faction' ? board.ours : board.enemy;
    const err = liveError ? ` <span class="err">${esc(liveError)}</span>` : '';
    if (e && e.live) return `<span class="ok">Live with your key: every ${cfg.live} s</span> (about ${calls} calls a minute of your 100).${err}`;
    return `Live with your key is starting…${err}`;
  }
  function rangeNote() {
    if (!ffs.on) return `<span class="warn">Around your range needs FFScouter: turn it on in ${FFS_WHERE}.</span>`;
    const mine = myTotal();
    if (!mine) return 'Waiting for your own stats (from FFScouter)…';
    return `FF 3.00+ · est. stats up to 1.75× yours (${compact(mine.total)}, ${mine.from}): up to ${compact(mine.total * RANGE_MAX)}`;
  }
  // ---- Targets (FFScouter target search) ----
  function readTargetForm() {
    const v = id => panel.querySelector(`#${id}`);
    const p = cfg.tf;
    if (v('tfpreset')) p.preset = v('tfpreset').value;
    if (v('tfminl')) p.minl = v('tfminl').value;
    if (v('tfmaxl')) p.maxl = v('tfmaxl').value;
    if (v('tfminff')) p.minff = v('tfminff').value;
    if (v('tfmaxff')) p.maxff = v('tfmaxff').value;
    if (v('tfinactive')) p.inactive = v('tfinactive').checked;
    if (v('tffless')) p.fless = v('tffless').checked;
    saveCfg();
  }
  function targetsHtml() {
    if (!ffs.on) {
      return `<p class="muted">Needs your FFScouter key: turn FFScouter on in ${FFS_WHERE}.</p>
        <p class="small">${EMBED ? `<button class="btn" data-act="appffs">Open Mentat's Settings</button>` : `<a href="${SERVER}/pda/war.html#ffscouter">How to add your FFScouter key</a>`}</p>`;
    }
    const p = cfg.tf;
    const custom = !p.preset;
    const myId = board.me.id;
    const queued = new Set(board.queue.entries.filter(x => x.by === myId).map(x => x.target));
    const enemyIds = new Set(((board.enemy && board.enemy.members) || []).map(m => m.id));
    const now = Date.now();
    const shown = finder.results.filter(r => !(tStatus[r.id] && AWAY.has(tStatus[r.id].state)));
    const hidden = finder.results.length - shown.length;
    const checked = finder.results.filter(r => tStatus[r.id]).length;
    // Out now first, then hospital / jail by who's out soonest, then not checked yet, then the rest.
    const rankOf = r => { const x = tStatus[r.id]; if (!x) return 2; if (x.state === 'Okay') return 0; if ((x.state === 'Hospital' || x.state === 'Jail') && x.until) return 1; return 3; };
    const order = shown.map((r, i) => ({ r, i })).sort((a, b) => rankOf(a.r) - rankOf(b.r) || (rankOf(a.r) === 1 ? tStatus[a.r.id].until - tStatus[b.r.id].until : 0) || a.i - b.i).map(x => x.r);
    const statusHtml = r => {
      const x = tStatus[r.id];
      if (!x) return liveKey ? '<span class="muted">Checking status…</span>' : '<span class="muted">Status unknown</span>';
      const left = x.until ? x.until * 1000 - now : 0;
      if (x.state === 'Okay') return '<span class="ok">Okay</span>';
      if (x.state === 'Hospital') return left > 0 ? `<span class="bad" title="${esc(x.desc)}">Hospital · out in <span data-until="${x.until * 1000}"></span></span>` : '<span class="warn">Leaving hospital (checking…)</span>';
      if (x.state === 'Jail' || x.state === 'Federal') return `<span class="warn" title="${esc(x.desc)}">${x.state === 'Federal' ? 'Federal jail' : 'Jail'}${left > 0 ? ` · out in <span data-until="${x.until * 1000}"></span>` : ''}</span>`;
      return `<span class="info">${esc(x.desc || x.state)}</span>`;
    };
    const statusNote = !finder.results.length ? '' : !liveKey
      ? '<p class="small warn" style="margin:8px 0 0">Add your API key in Settings (⚙) to check who is abroad or in hospital.</p>'
      : `<p class="small" style="margin:8px 0 0">${checked < finder.results.length ? `Checking where they are with your key: ${checked} of ${finder.results.length}. ` : ''}${hidden ? `${hidden} abroad or flying, not shown. ` : ''}${tError ? `<span class="err">${esc(tError)}</span>` : ''}</p>`;
    const rows = order.map(r => `<li><div><div class="nm"><a href="https://www.torn.com/profiles.php?XID=${r.id}">${esc(r.name || `#${r.id}`)}</a> <span class="small">Lv ${r.level || '?'}</span>${ffHtml(r)}</div>
        <div class="st">${statusHtml(r)} · <span class="small">${r.lastAction ? `Last action ${ago(r.lastAction)}` : 'Last action unknown'}</span>${enemyIds.has(r.id) ? ' · <span class="warn">in the enemy faction</span>' : ''}</div></div>
        <div class="side">${willMode() ? '' : `<button class="btn" data-act="queueT" data-target="${r.id}" ${queued.has(r.id) ? 'disabled' : ''} title="Join the hit queue with this target">+ Queue</button>`}
          <a class="btn primary" href="https://www.torn.com/page.php?sid=attack&user2ID=${r.id}">Attack</a></div></li>`).join('');
    return `<div class="tf">
        <div class="sortrow"><label>List <select id="tfpreset"><option value="">Custom filters</option><option value="respect" ${p.preset === 'respect' ? 'selected' : ''}>Best respect</option><option value="level" ${p.preset === 'level' ? 'selected' : ''}>Level hunting</option></select></label></div>
        ${custom ? `<div class="sortrow"><label>Level <input id="tfminl" type="number" inputmode="numeric" min="1" max="100" placeholder="1" value="${esc(p.minl)}">–<input id="tfmaxl" type="number" inputmode="numeric" min="1" max="100" placeholder="100" value="${esc(p.maxl)}"></label>
          <label>Fair fight <input id="tfminff" type="number" inputmode="decimal" min="1" max="3" step="0.05" value="${esc(p.minff)}">–<input id="tfmaxff" type="number" inputmode="decimal" min="1" max="3" step="0.05" value="${esc(p.maxff)}"></label></div>
        <div class="sortrow"><label><input type="checkbox" id="tfinactive" ${p.inactive ? 'checked' : ''}> Inactive only</label><label><input type="checkbox" id="tffless" ${p.fless ? 'checked' : ''}> No faction</label></div>` : ''}
        <div class="join"><button class="btn primary" data-act="tfsearch" ${finderBusy ? 'disabled' : ''}>${finderBusy ? 'Searching…' : 'Search'}</button></div>
      </div>
      ${finder.error ? `<p class="err">${esc(finder.error)}</p>` : ''}
      ${finder.results.length ? `<p class="small" style="margin:8px 0 0">${finder.results.length} found ${ago(finder.at)}.</p>${statusNote}${rows ? `<ul class="enemy">${rows}</ul>` : '<p class="muted">Everyone found is abroad or flying.</p>'}` : ''}
      <p class="small help">Target lists from <a href="https://ffscouter.com">FFScouter</a> (${ffs.premium ? 'premium' : 'free'} account), with your FFScouter key. Searching doesn't use your Torn API limit; checking where each player is does (one request per player, only while this tab is open).</p>`;
  }

  function enemyHtml() {
    const e = board.enemy;
    if (!e) {
      const r = board.war && board.war.ranked;
      const own = board.own;
      const them = r && r.factions && r.factions.find(f => !own || f.id !== own.id);
      const ended = r && r.end && r.end <= Date.now() && them ? `The war with ${esc(them.name)} has ended. ` : '';
      return `<p class="muted">${ended}No enemy right now. Shows during a ranked war, raid or territory war, or a faction watched in Mentat's War tab.</p>`;
    }
    if (!e.members) return '<p class="muted">Loading members…</p>';
    const now = Date.now();
    const claims = (board.claims && board.claims.claims) || {};
    const myId = board.me.id;
    const pick = m => {
      const f = cfg.filter;
      if (f === 'hittable') return m.state === 'Okay';
      // Everyone available within 15 min (the user's correction, 2026-11-22): hittable now, out of
      // hospital or jail within 15 min, or landing within 15 min (likeliest landing when we saw
      // them leave, else the latest it could be).
      if (f === 'soon') {
        const soon = 15 * 60 * SEC;
        if (m.state === 'Okay') return true;
        if ((m.state === 'Hospital' || m.state === 'Jail') && m.until - now <= soon) return true;
        if (m.state === 'Traveling' && m.trip) return (m.trip.expected || m.trip.landHi) - now <= soon;
        return false;
      }
      if (f === 'hospital') return m.state === 'Hospital';
      if (f === 'travel') return m.state === 'Traveling' || m.state === 'Abroad';
      if (f === 'online') return m.last === 'Online' || m.last === 'Idle';
      if (f === 'dibs') return !!claims[m.id];
      if (f === 'range') return inRange(m.id);
      return true;
    };
    // Pinned enemies (the user's request, 2026-12-06): always at the top, whatever the filters.
    const pinSet = new Set(pinsOn() ? cfg.pins : []);
    const pinnedList = sortMembers(e.members.filter(m => pinSet.has(m.id)));
    const list = sortMembers(e.members.filter(m => !pinSet.has(m.id) && pick(m) && activityOk(m, '')));
    const filters = `<select id="efilter" aria-label="Show">${FILTERS.map(([id, label]) => `<option value="${id}" ${cfg.filter === id ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
    const sorts = `<label>Sort <select id="esort">${SORTS.map(([k, l]) => `<option value="${k}" ${cfg.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn" data-act="sortdir" title="${esc(orderText(cfg.sort, cfg.dir))}: tap to reverse" aria-label="Reverse the order">${cfg.dir === -1 ? '↑' : '↓'}</button>
      <label>then <select id="esort2"><option value="">—</option>${SORTS.filter(([k]) => k !== 'out').map(([k, l]) => `<option value="${k}" ${cfg.sort2 === k ? 'selected' : ''}>${l.replace(' (hittable first)', '')}</option>`).join('')}</select></label>
      ${cfg.sort2 && cfg.sort2 !== cfg.sort ? `<button class="btn" data-act="sortdir2" title="Tap to reverse the second sort" aria-label="Second sort: ${esc(orderText(cfg.sort2, cfg.dir2))}. Tap to reverse.">${esc(orderText(cfg.sort2, cfg.dir2))}</button>` : ''}`;
    const queued = new Set(board.queue.entries.filter(x => x.by === myId).map(x => x.target));
    const row = m => {
      const cl = claims[m.id] || [];
      const mine = cl.some(c => c.by === myId);
      const st = statusOf(m, now);
      const dibs = cl.length ? `<div class="dibs">Dibs: ${cl.map((c, i) => `${cl.length > 1 ? `${i + 1}. ` : ''}${c.by === myId ? 'you' : esc(c.name)}${c.queued ? ' (queued)' : ''}`).join(' · ')}${clearDibsButton(m.id, cl)}</div>` : '';
      return `<li class="${rowClass(m, cl.length)}${useOf(m.id) && !hidden('details') ? ' tappable" data-act="usex" data-target="' + m.id : ''}"><div><div class="nm">${pinButton(m.id)}<a href="https://www.torn.com/profiles.php?XID=${m.id}">${esc(m.name)}</a> <span class="small">Lv ${m.level}</span>${ffText(m.id)}${usePills(m.id)}</div>
        <div class="st"><span class="${st.tone}">${st.html}</span> · <span class="dot ${esc(m.last)}"></span><span class="small">${esc(m.last)}${m.last !== 'Online' && m.lastAt ? ` ${ago(m.lastAt)}` : ''}</span>${useEnergy(m.id)}</div></div>
        <div class="side">${medButton(m.id, m.name)}<button class="btn ${mine ? 'on' : ''}" data-act="dibs" data-target="${m.id}" data-on="${mine ? 0 : 1}" aria-pressed="${mine}">${mine ? 'Dibs ✓' : 'Dibs'}</button>
          ${willMode() ? '' : `<button class="btn" data-act="queueT" data-target="${m.id}" ${queued.has(m.id) ? 'disabled' : ''} title="Join the hit queue with this target">+ Queue</button>`}
          <a class="btn primary" href="https://www.torn.com/page.php?sid=attack&user2ID=${m.id}">Attack</a></div>${dibs}${medLine(m.id)}${useLine(m.id)}</li>`;
    };
    const rows = list.map(row).join('');
    const pinnedRows = pinnedList.map(row).join('');
    const age = e.fetchedAt ? Math.round((now - e.fetchedAt) / SEC) : null;
    return `<div class="small" style="margin-bottom:6px">${esc(e.name)} · ${e.counts ? `${e.counts.okay} okay, ${e.counts.hospital} in hospital, ${e.counts.travel + e.counts.abroad} away` : ''}${age !== null && age > 20 ? ` · updated ${ago(e.fetchedAt)}` : ''}</div>
      <div class="filters" role="group" aria-label="Live refresh"><span class="small" style="align-self:center">Live:</span>${LIVE.map(([v, l]) => `<button data-live="${v}" aria-pressed="${cfg.live === v}">${l}</button>`).join('')}</div>
      <div class="small help" style="margin:-2px 0 8px">${liveNote()}</div>
      <div class="sortrow">${filters}${sorts}</div>
      ${activityHtml('')}
      ${cfg.filter === 'range' ? `<p class="small help" style="margin:-2px 0 8px">${rangeNote()}</p>` : ''}
      ${pinnedRows ? `<div class="pinhead">★ Pinned (${pinnedList.length})</div><ul class="enemy">${pinnedRows}</ul><div class="pinhead rest">Everyone else</div>` : ''}
      ${rows ? `<ul class="enemy">${rows}</ul>` : '<p class="muted">Nobody matches.</p>'}
      ${ffs.on ? `<p class="small">Fair fight and estimated stats from <a href="https://ffscouter.com">FFScouter</a>${ffs.error ? ` · <span class="err">${esc(ffs.error)}</span>` : ''}.</p>` : `<p class="small">Add FFScouter in ${FFS_WHERE} for fair fight scores and estimated stats.</p>`}
      ${board.warEnergy && board.warEnergy.use ? `<p class="small help"><span class="eE">E</span>~ est. energy · purple letter: likely drug · <b>R</b> refill unused today. Tap an enemy for more (<a href="${GUIDE}#enemy-energy">guide</a>).</p>` : ''}
      <p class="small help"><b>M</b>: med deal with that player (row turns blue). Chain leads and admins can clear anyone's.</p>
      <p class="small help">One dib at a time. Queuing with a target dibs them while you wait. ${board.claims && board.claims.clearOn === 'hospital' ? 'A dib ends on hospital, when you drop it, or after 15 min.' : 'A dib ends when you hit them, on hospital, when you drop it, or after 15 min.'} Shared with Mentat's War tab claims.</p>`;
  }

  // ---- Our faction (the user's request, 2026-11-22) ----
  // Members with status, online status, a Revivable tag (Torn's is_revivable), estimated stats
  // (FFScouter, no fair fight) and a bounty button. Sorting and filters like the Enemy tab.
  const OFILTERS = [['all', 'All'], ['online', 'Online / idle'], ['okay', 'Okay'], ['hospital', 'Hospital'], ['revivable', 'Revivable'], ['travel', 'Traveling / abroad']];
  // Torn's own add-bounty form for a player (address from the user, 2026-11-22).
  const bountyUrl = id => `https://www.torn.com/bounties.php?p=add&XID=${id}`;
  const statPill = id => {
    const x = ffOf(id);
    return estHtml(x);
  };
  function factionHtml() {
    const o = board.ours;
    if (!o) return '<p class="muted">Loading your faction…</p>';
    if (o.denied && !o.members) return "<p class=\"muted\">The server's key can't read your faction's members.</p>";
    if (!o.members) return '<p class="muted">Loading members…</p>';
    const now = Date.now();
    const f = cfg.ofilter;
    const pick = m => {
      if (f === 'online') return m.last === 'Online' || m.last === 'Idle';
      if (f === 'okay') return m.state === 'Okay';
      if (f === 'hospital') return m.state === 'Hospital';
      if (f === 'revivable') return m.revivable;
      if (f === 'travel') return m.state === 'Traveling' || m.state === 'Abroad';
      return true;
    };
    const list = sortMembers(o.members.filter(m => pick(m) && activityOk(m, 'o')), 'o');
    const c = countsOf(o.members);
    const revivable = o.members.filter(m => m.revivable).length;
    const filters = `<select id="ofilter" aria-label="Show">${OFILTERS.map(([id, label]) => `<option value="${id}" ${f === id ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
    const sorts = `<label>Sort <select id="osort">${SORTS.map(([k, l]) => `<option value="${k}" ${cfg.osort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn" data-act="osortdir" title="${esc(orderText(cfg.osort, cfg.odir))}: tap to reverse" aria-label="Reverse the order">${cfg.odir === -1 ? '↑' : '↓'}</button>
      <label>then <select id="osort2"><option value="">—</option>${SORTS.filter(([k]) => k !== 'out').map(([k, l]) => `<option value="${k}" ${cfg.osort2 === k ? 'selected' : ''}>${l.replace(' (hittable first)', '')}</option>`).join('')}</select></label>
      ${cfg.osort2 && cfg.osort2 !== cfg.osort ? `<button class="btn" data-act="osortdir2" title="Tap to reverse the second sort" aria-label="Second sort: ${esc(orderText(cfg.osort2, cfg.odir2))}. Tap to reverse.">${esc(orderText(cfg.osort2, cfg.odir2))}</button>` : ''}`;
    const shared = (board.energy && board.energy.members) || {};
    const eChip = m => {
      const r = shared[m.id];
      if (!r) return '';
      const e = energyNow(r, now);
      const old = now - r.at > E_FRESH;
      const drugUntil = r.drug ? r.at + r.drug * SEC : 0;
      return `<div class="st"><span class="eng${old ? ' old' : ''}" title="Energy shared ${ago(r.at)}${old ? ' (too old to count in the total)' : ''}">E ${e}/${r.energy.maximum} · ${Math.floor(e / HIT_E)} hits</span>${refillAvail(r, now) ? '<span class="pill refill" title="Energy refill not used today">R</span>' : ''} <span class="small">${drugUntil > now ? `Drug <span data-until="${drugUntil}"></span>` : 'No drug cooldown'} · ${ago(r.at)}</span></div>`;
    };
    // The total: members sharing, online or idle now, with a reading from the last 15 minutes.
    let eTotal = 0;
    let hTotal = 0;
    let eCount = 0;
    for (const m of o.members) {
      const r = shared[m.id];
      if (!r || now - r.at > E_FRESH || (m.last !== 'Online' && m.last !== 'Idle')) continue;
      const e = energyNow(r, now);
      eTotal += e;
      hTotal += Math.floor(e / HIT_E);
      eCount++;
    }
    const sharing = o.members.filter(m => shared[m.id]).length;
    const totalHtml = `<div class="etotal" title="Sharing members online or idle, read in the last 15 min"><span>~Online E available</span> <b>${num(eTotal)}</b> <span>~${num(hTotal)} hits</span> <span class="small">${eCount} of ${sharing} sharing members${cfg.shareE ? '' : ' · <a href="#" data-act="settings">share yours</a>'}</span></div>`;
    const rows = list.map(m => {
      const st = statusOf(m, now);
      const rev = m.revivable ? ` <span class="tag rev" title="${esc(m.reviveSetting ? `Revivable (revive setting: ${m.reviveSetting})` : 'Revivable')}">Revivable</span>` : '';
      const ed = m.earlyDischarge ? ' <span class="tag pos" title="Can take an early discharge from hospital">Early discharge</span>' : '';
      return `<li><div><div class="nm"><a href="https://www.torn.com/profiles.php?XID=${m.id}">${esc(m.name)}</a> <span class="small">Lv ${m.level}${m.position ? ` · ${esc(m.position)}` : ''}</span>${statPill(m.id)}${rev}${ed}</div>
        <div class="st"><span class="${st.tone}">${st.html}</span> · <span class="dot ${esc(m.last)}"></span><span class="small">${esc(m.last)}${m.last !== 'Online' && m.lastAt ? ` ${ago(m.lastAt)}` : ''}</span></div>${eChip(m)}</div>
        <div class="side"><a class="btn" href="${bountyUrl(m.id)}" title="Place a bounty on ${esc(m.name)}">Add bounty</a></div></li>`;
    }).join('');
    const age = o.fetchedAt ? Math.round((now - o.fetchedAt) / SEC) : null;
    return `${totalHtml}<div class="small" style="margin-bottom:6px">${esc((board.own && board.own.name) || 'Your faction')} · ${o.members.length} members · ${c.online} online, ${c.idle} idle · ${c.okay} okay, ${c.hospital} in hospital${revivable ? ` (${revivable} revivable)` : ''}, ${c.travel + c.abroad} away${age !== null && age > 20 ? ` · updated ${ago(o.fetchedAt)}` : ''}</div>
      <div class="filters" role="group" aria-label="Live refresh"><span class="small" style="align-self:center">Live:</span>${LIVE.map(([v, l]) => `<button data-live="${v}" aria-pressed="${cfg.live === v}">${l}</button>`).join('')}</div>
      <div class="small help" style="margin:-2px 0 8px">${liveNote()}</div>
      <div class="sortrow">${filters}${sorts}</div>
      ${activityHtml('o')}
      ${rows ? `<ul class="enemy">${rows}</ul>` : '<p class="muted">Nobody matches.</p>'}
      ${ffs.on ? '<p class="small help">Estimated stats from <a href="https://ffscouter.com">FFScouter</a>.</p>' : `<p class="small">Add FFScouter in ${FFS_WHERE} for estimated stats.</p>`}`;
  }

  function signInHtml() {
    const refused = signError && /members of/i.test(signError);
    return `<div class="sign">
      <p><b>Sign in to your faction's Mentat server.</b></p>
      ${pdaKey ? '<p class="muted">Using the API key you gave Torn PDA.</p><div class="join"><button class="btn primary" data-act="signin">Sign in</button></div>'
        : `<p class="muted">Enter your Torn API key (Limited recommended; energy sharing needs at least Minimal). The Mentat server checks it once with Torn to see you're in the faction, then forgets it. This script keeps it on this device only, to read your own data from Torn (Live, energy sharing, your stats); it's never sent anywhere else. Signing out removes it.</p>
           <div class="join"><input id="key" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="API key" aria-label="Torn API key"><button class="btn primary" data-act="signin">Sign in</button></div>`}
      ${signError ? `<p class="err">${esc(signError)}</p>` : ''}
      ${refused ? '' : ''}<p class="small"><a href="${GUIDE}">How this works</a></p></div>`;
  }

  // Admin > Chain Lead > Chain Sublead. Admins tick the chain lead positions (Torn's API doesn't
  // give the order of positions); chain leads and admins add or remove chain subleads by name.
  function leadsHtml() {
    if (!board || !board.me) return '';
    const q = board.queue;
    const role = board.me.role || (board.me.lead ? 'lead' : '');
    const roleText = { admin: "You're an admin: you choose the chain lead positions and can do everything below.", lead: "You're a chain lead: you can set the hit speed, manage the queue, and add or remove chain subleads.", sublead: "You're a chain sublead: you can set the hit speed and manage the queue." }[role] || 'Chain leads and subleads set the hit speed and manage the queue.';
    let html = `<h3>Chain leads</h3><p class="small" style="margin:0 0 6px">${roleText}</p>`;
    if (board.me.admin) {
      const seen = [...new Set([...(board.positions || []), ...q.leadPositions])].sort((a, b) => a.localeCompare(b));
      html += seen.length
        ? `<p class="small" style="margin:0 0 4px"><b>Chain lead positions</b> (admins choose):</p>${seen.map(p => `<label><input type="checkbox" data-lead="${esc(p)}" ${q.leadPositions.some(x => x.toLowerCase() === p.toLowerCase()) ? 'checked' : ''}> ${esc(p)}</label>`).join('')}`
        : "<p class='small'>Positions not read yet (a minute or two).</p>";
    } else if (q.leadPositions.length) html += `<p class="small" style="margin:0 0 4px">Chain lead positions: ${q.leadPositions.map(esc).join(', ')}.</p>`;
    const manage = role === 'admin' || role === 'lead';
    const subs = q.subleads || [];
    html += `<p class="small" style="margin:10px 0 4px"><b>Chain subleads</b>${manage ? ' (added by chain leads):' : ':'}</p>`;
    html += subs.length
      ? `<ul class="recent">${subs.map(x => `<li>${esc(x.name)} <span class="muted">· added by ${esc(x.addedBy || '?')}</span>${manage ? ` <button class="btn danger" data-act="rmsub" data-player="${x.id}" data-name="${esc(x.name)}">Remove</button>` : ''}</li>`).join('')}</ul>`
      : '<p class="small" style="margin:0">None yet.</p>';
    if (manage) {
      const taken = new Set(subs.map(x => x.id));
      const roster = (board.roster || []).filter(m => !taken.has(m.id) && m.id !== board.me.id);
      html += roster.length
        ? `<div class="join"><select id="subwho" aria-label="Faction member to make a chain sublead"><option value="">Pick a member…</option>${roster.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><button class="btn primary" data-act="addsub">Make chain sublead</button></div>`
        : "<p class='small'>Member list not read yet (a minute or two).</p>";
    }
    return html;
  }

  function ffsHtml() {
    const intro = `<h3>FFScouter</h3><p class="small" style="margin:0 0 6px">Fair fight scores and estimated battle stats on the enemy list and queued targets, from <a href="https://ffscouter.com">FFScouter</a>. Uses your own FFScouter key (your Torn API key after signing up at ffscouter.com). Requests go only to ffscouter.com and don't use your Torn API limit.</p>`;
    if (EMBED) return `${intro}<p>${ffs.on ? `On (${ffs.premium ? 'premium' : 'free'} account), with the FFScouter key saved in Mentat.` : `Off: add your FFScouter key in ${FFS_WHERE}.`} <button class="btn" data-act="appffs">Open Mentat's Settings</button></p>${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}`;
    if (ffs.on) return `${intro}<p>On (${ffs.premium ? 'premium' : 'free'} account${ffs.pda ? ", Torn PDA's key" : ''}). <button class="btn" data-act="ffsoff">Turn off</button></p>${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}`;
    return `${intro}
      <div class="join"><input id="ffskey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="${pdaKey ? "Leave empty to use Torn PDA's key" : 'FFScouter key'}" aria-label="FFScouter key"></div>
      <label><input type="checkbox" id="ffsack"> <span>I have read FFScouter's current <a href="https://ffscouter.com/privacy">data policy</a> and agree to it.</span></label>
      <div class="join"><button class="btn primary" data-act="ffson">Turn on FFScouter</button></div>
      <p class="small">${pdaKey ? "Torn PDA's key is used as it is and isn't saved by this script." : "The key is kept in this script's storage in this browser and only sent to ffscouter.com."} FFScouter is free; <a href="https://ffscouter.com/premium">premium</a> gives more accurate estimates.</p>
      ${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}`;
  }

  // What the board's marks mean (the user's request, 2026-12-06: "all the info under settings in a
  // collapsible"): enemy rows, the energy estimate, Stacked, drugs, the refill and med deals.
  let infoOpen = false;
  // Show on the board (the user's request, 2026-12-06: hide things to declutter if a player wants).
  // Kept on this device in cfg.hide; everything shows unless switched off.
  const hidden = k => !!(cfg.hide && cfg.hide[k]);
  const SHOW_OPTS = [
    ['pins', 'Pin stars (☆) by enemy names'], ['med', 'Med deal button (M)'], ['outline', 'Online and idle outlines'], ['pills', 'Drug and refill letters by enemy names'],
    ['e', 'Estimated energy on enemies (E~)'], ['eline', 'Energy line at the top'], ['details', 'Details when you tap an enemy'],
    ['help', 'Explanation texts (like the note under Live)'],
  ];
  function showHtml() {
    return `<h3>Show on the board</h3>${SHOW_OPTS.map(([k, l]) => `<label><input type="checkbox" data-hide="${k}" ${hidden(k) ? '' : 'checked'}> ${l}</label>`).join('')}`;
  }
  const DRUG_INFO = [['X', 'Xanax', '360–480 min', '+250 energy'], ['V', 'Vicodin', '240–360 min', '+25% battle stats'], ['L', 'LSD', '400–450 min', ''], ['K', 'Ketamine', '45–60 min', ''],
    ['C', 'Cannabis', '60–90 min', ''], ['Ec', 'Ecstasy', '200–230 min', ''], ['O', 'Opium', '120–180 min', ''], ['P', 'PCP', '260–400 min', ''], ['Sh', 'Shrooms', '182–237 min', ''], ['Sp', 'Speed', '250–352 min', '']];
  function infoHtml() {
    const body = !infoOpen ? '' : `<div class="infobody small">
      <p><b>Enemy rows</b></p>
      <ul>
        <li>Outline: <b style="color:#5fc94f">green</b> online, <b style="color:#e8b04a">yellow</b> idle, <b style="color:#4f9ff0">blue</b> med deal. Gold left edge: dibs.</li>
        <li><b>☆</b>: pin to the top of the Enemy list (★), whatever the filters. Kept on this device.</li>
        <li><b>M</b>: med deal with that player. Chain leads and admins can clear anyone's.</li>
        <li><span class="eE">E</span>~840: estimated energy now (max 1,000).</li>
        <li>Purple letter: drug they're likely on; dashed: maybe. Green <span class="pill refill">R</span>: today's refill not used yet.</li>
        <li><b>Faction</b> tab, green <span class="pill refill">R</span> by shared energy: refill not used today.</li>
        <li>Tap an enemy: <b>Stacked: Yes/No</b> and est. energy at the war's start · <b>⚔</b> attacks this war (* from first reading, after the start) · drug and likely end · refill · Xanax and energy drinks this war (TCT).</li>
      </ul>
      <p><b>The energy estimate</b></p>
      <ul>
        <li>From each enemy's public Torn stats, read by the server (your key isn't used). Lags a few minutes; gym energy can't be seen.</li>
        <li>From 72 h before the war, read every 3 h, and again just before it starts. At the start: full bar + 250 per Xanax, 20 per energy drink (cans give 5–30), − 25 per attack, plus regen, up to 1,000. A refill tops up to their bar (150, or 100 for non-donators). <b>Stacked: Yes</b>: took Xanax, energy drinks or a refill and came out above a full bar; <b>?</b>: not read (counted as 1,000).</li>
        <li>In the war, online and idle enemies read every 10–20 min: each attack (any outcome, outside hits too) −25; Xanax, energy drinks and refills as above. An unused refill isn't in E~ (green R).</li>
        <li>Regen up to the bar: donators 5 per 10 min (150), others 5 per 15 min (100). Unknown counts as a donator.</li>
        <li>Not read yet: 1,000, less the faction's chain hits spread over all its members.</li>
        <li><b>Energy</b> line: online and idle enemies (est.) vs <b>Us</b> (shared energy only).</li>
      </ul>
      <p><b>Drugs</b>: each counted to last its cooldown. Solid letter: likely on it; dashed: maybe.</p>
      <table class="dinfo">${DRUG_INFO.map(([l, n, cd, fx]) => `<tr><td><span class="pill drug on">${l}</span></td><td>${n}</td><td class="muted">${cd}</td><td class="muted">${fx}</td></tr>`).join('')}</table>
      <p><a href="${GUIDE}#enemy-energy">The same in the guide</a></p>
    </div>`;
    return `<div class="info"><button class="btn infohead" data-act="info" aria-expanded="${infoOpen}">${infoOpen ? '▾' : '▸'} What the board's marks mean</button>${body}</div>`;
  }

  function turnSettingsHtml() {
    if (EMBED) return `<p><b>When it's my turn to hit</b>: sound, popup and heads-up are in Mentat's <button class="btn" data-act="turnsettings">Settings → Notifications</button></p>`;
    const soon = Number(cfg.turnSoon) || 0;
    return `<p style="margin-bottom:4px"><b>When it's my turn to hit</b> (board open or not)</p>
      <label><input type="checkbox" data-set="turnSound" ${cfg.turnSound ? 'checked' : ''}> Sound</label>
      <label><input type="checkbox" data-set="vibrate" ${cfg.vibrate ? 'checked' : ''}> Vibrate (phones)</label>
      ${isPda ? '' : `<label><input type="checkbox" data-set="turnNotify" ${cfg.turnNotify ? 'checked' : ''}> System notification</label>`}
      <label>Heads-up before my turn <select id="turnsoon">${[[0, 'Off'], [15, '15 s'], [30, '30 s'], [60, '1 min'], [120, '2 min']].map(([v, l]) => `<option value="${v}"${v === soon ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="join" style="margin:4px 0 8px"><button class="btn" data-act="turntest">Try it</button></div>`;
  }

  function settingsHtml() {
    return `<div class="settings">
      <p class="muted" style="margin-top:0">${me && me.name ? `Signed in as ${esc(me.name)}` : ''}${me && me.faction && me.faction.name ? ` · ${esc(me.faction.name)}` : ''}${EMBED ? `${me && me.name ? ' · ' : ''}Uses Mentat's sign-in to your faction's server and the API key saved in Mentat.` : ''}</p>
      ${turnSettingsHtml()}
      ${EMBED ? '' : `<label><input type="checkbox" data-set="attackLight" ${cfg.attackLight ? 'checked' : ''}> On attack pages, show a red light when it isn't my turn (green when it is)</label>`}
      ${EMBED ? '' : `<label><input type="checkbox" data-set="helpBtn" ${cfg.helpBtn !== false ? 'checked' : ''}> On attack pages, show Ask for help</label>`}
      ${EMBED ? '' : `<label><input type="checkbox" data-set="shareFight" ${cfg.shareFight !== false ? 'checked' : ''}> On attack pages, show the faction who I'm attacking (Live attacks)</label>`}
      ${energySettingsHtml()}
      ${!EMBED && !pdaKey && liveKey ? "<p class=\"small\">This device keeps the API key you signed in with, for Live, energy sharing and your stats. It's only sent to api.torn.com. Signing out removes it.</p>" : ''}
      ${leadsHtml()}
      ${ffsHtml()}
      ${showHtml()}
      ${infoHtml()}
      ${EMBED ? '' : `<div class="join" style="margin-top:12px"><button class="btn" data-act="resetpos">Reset places</button><a class="btn" href="${GUIDE}">Guide</a><button class="btn danger" data-act="signout">Sign out</button></div>`}
      <div class="join"${EMBED ? ' style="margin-top:12px"' : ''}><button class="btn primary" data-act="back">Back to the board</button></div>
      ${EMBED ? `<p class="small">War board ${VERSION}, built into Mentat.</p></div>` : `<p class="small">Mentat war board ${VERSION}${latestVersion() ? (updateReady() ? ` · <b>${esc(latestVersion())} is available</b>` : ' · up to date') : ''}. <button class="btn" data-act="checkupdate">Check for updates</button> It only shows and links: it never reads or clicks anything on Torn's pages.</p></div>`}`;
  }

  // The button shows your next hit, else the chain timer.
  function renderFab() {
    const t = fab.querySelector('.t');
    if (!session) { t.textContent = ''; fab.className = 'fab'; fab.title = 'War board: sign in'; return; }
    const est = chainInfo();
    if (!board || !est) { t.textContent = ''; fab.className = 'fab'; return; }
    const q = board.queue;
    const i = q.entries.findIndex(e => e.by === board.me.id);
    if (i >= 0 && est.running) {
      const s = (est.times[i] - Date.now()) / SEC;
      t.textContent = s <= 1 && i === 0 ? 'HIT' : `#${i + 1} ${mmss(s)}`;
      fab.className = `fab ${i === 0 && s <= 1 ? 'bad' : s < 60 ? 'warn' : 'ok'}`;
      fab.title = i === 0 && s <= 1 ? 'Your turn: hit now' : `You're #${i + 1} in the queue, hitting in ${mmss(s)}`;
    } else if (i >= 0) {
      t.textContent = `#${i + 1}`;
      fab.className = 'fab ok';
      fab.title = `You're #${i + 1} in the hit queue`;
    } else if (est.running) {
      t.textContent = mmss(est.left);
      fab.className = `fab ${est.left < 60 ? 'bad' : est.left < 120 ? 'warn' : ''}`;
      fab.title = `Chain ${q.chain.current}: ${mmss(est.left)} left`;
    } else { t.textContent = ''; fab.className = 'fab'; fab.title = 'War board'; }
    if (updateReady()) { fab.classList.add('upd'); fab.title = `${fab.title || 'War board'} · update ${latestVersion()} available`; }
    fab.setAttribute('aria-label', fab.title || 'War board');
  }
  // In Mentat the button's text goes to the tab's pop-out bubble instead.
  let lastBadge = '';
  function embedBadge() {
    if (!EMBED || !EMBED.badge) return;
    const text = fab.querySelector('.t').textContent;
    const tone = (/\b(ok|warn|bad)\b/.exec(fab.className) || [])[1] || '';
    const b = text ? { text, tone, title: fab.title || 'War board' } : null;
    const k = JSON.stringify(b);
    if (k !== lastBadge) { lastBadge = k; EMBED.badge(b); }
  }

  // ---- Taps ----
  const parseTarget = v => {
    const s = String(v || '').trim();
    if (!s) return 0;
    const m = /(?:XID=|user2ID=|ID=|\[)(\d+)/i.exec(s) || /^(\d+)$/.exec(s);
    return m ? Number(m[1]) : -1;
  };
  panel.addEventListener('click', async e => {
    if (e.target.closest('a[href="#"]')) e.preventDefault();
    // In Mentat: Torn links open in Mentat's Torn browser, others in the web browser.
    const link = EMBED && e.target.closest('a[href]');
    if (link && /^https?:/i.test(link.getAttribute('href'))) { e.preventDefault(); EMBED.open(link.href); return; }
    if (EMBED && e.target.closest('[data-act="appffs"]')) { EMBED.openSettings(); return; }
    if (e.target.matches && e.target.matches('[data-selectall]')) { e.target.select(); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { cfg.tab = tab.dataset.tab; view = 'main'; saveCfg(); render(true); if (cfg.tab !== 'queue') load(); if (cfg.tab === 'targets') statusTick(); return; }
    const lv = e.target.closest('[data-live]');
    if (lv) { cfg.live = Number(lv.dataset.live); liveLast = 0; saveCfg(); render(true); liveTick(); return; }
    const a = e.target.closest('[data-act]');
    if (!a || a.tagName === 'SELECT') return;
    const what = a.dataset.act;
    if (what === 'close') return togglePanel(false);
    if (what === 'settings') { view = view === 'settings' ? 'main' : 'settings'; return render(true); }
    if (what === 'back') { view = 'main'; return render(true); }
    if (what === 'update') {
      a.disabled = false;
      // A new address each version, so no cached copy of the old script is shown (Userscripts
      // only offers to install when the address ends in .user.js, so not there).
      window.open(/userscripts/i.test(handler) ? SCRIPT_URL : `${SCRIPT_URL}?v=${encodeURIComponent(latestVersion())}`, '_blank');
      updateHelp = true;
      return render(true);
    }
    if (what === 'updatehow') { a.disabled = false; updateHelp = !updateHelp; return render(true); }
    if (what === 'turntest') {
      a.disabled = false;
      if (cfg.turnSound) audioCtx(); // this tap is what lets the page play it
      turnAlert('go', { title: 'Your turn to hit (test)', body: 'This is how the war board tells you it\'s your turn.', url: '', tag: `mentat-turn-test-${Date.now()}` });
      return;
    }
    if (what === 'turnsettings') { a.disabled = false; if (EMBED && EMBED.openAlertSettings) EMBED.openAlertSettings(); return; }
    if (what === 'checkupdate') {
      await load();
      toast(updateReady() ? `Update available: ${latestVersion()}.` : `You have the newest version (${VERSION}).`);
      view = 'main';
      return render(true);
    }
    if (what === 'livekey') {
      const k = String((panel.querySelector('#livekey') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { toast('A Torn API key is 16 letters and numbers.'); a.disabled = false; return; }
      liveKey = k;
      await store.set('liveKey', k);
      liveError = '';
      liveLast = 0;
      render(true);
      liveTick();
      return;
    }
    if (what === 'forgetlive') { liveKey = ''; liveData.enemy = liveData.ours = null; await store.set('liveKey', ''); return render(true); }
    if (what === 'osortdir') { cfg.odir = cfg.odir === -1 ? 1 : -1; saveCfg(); return render(true); }
    if (what === 'sortdir') { cfg.dir = cfg.dir === -1 ? 1 : -1; saveCfg(); return render(true); }
    if (what === 'enote') { cfg.enote = !cfg.enote; saveCfg(); return renderEnergy(); }
    if (what === 'sortdir2') { cfg.dir2 = cfg.dir2 === -1 ? 1 : -1; saveCfg(); return render(true); }
    if (what === 'osortdir2') { cfg.odir2 = cfg.odir2 === -1 ? 1 : -1; saveCfg(); return render(true); }
    if (what === 'ffsoff') { await ffsOff(); return render(true); }
    if (what === 'tfsearch') { readTargetForm(); return ffsFind(); }
    if (what === 'ffson') {
      const typed = String((panel.querySelector('#ffskey') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      if (!(panel.querySelector('#ffsack') || {}).checked) { ffs.error = "Please confirm you've read FFScouter's data policy."; return render(true); }
      const key = typed || pdaKey;
      if (!key) { ffs.error = 'Enter your FFScouter key.'; return render(true); }
      a.disabled = true;
      await ffsEnable(key, !typed && !!pdaKey);
      render(true);
      ffsTick();
      return;
    }
    if (what === 'resetpos') { cfg.pos = null; cfg.panelPos = null; saveCfg(); placeFab(); placePanel(); return; }
    if (what === 'signout') { view = 'main'; return signOut(); }
    if (what === 'signin') {
      const k = pdaKey || String((panel.querySelector('#key') || {}).value || '').replace(/[^A-Za-z0-9]/g, '');
      if (!k) { signError = 'Enter your API key.'; return render(true); }
      a.disabled = true;
      const ok = await signIn(k);
      render(true);
      if (ok) { start(); load(); }
      return;
    }
    a.disabled = true;
    setTimeout(() => { a.disabled = false; }, 1500);
    if (what === 'info') { infoOpen = !infoOpen; return render(true); }
    if (what === 'usex') { if (e.target.closest('a')) return; const id = Number(a.dataset.target); if (useOpen.has(id)) useOpen.delete(id); else useOpen.add(id); return render(true); }
    if (what === 'pin') {
      const id = Number(a.dataset.target);
      const pins = (cfg.pins || []).filter(x => x !== id);
      if (pins.length === (cfg.pins || []).length) pins.unshift(id);
      cfg.pins = pins.slice(0, 50);
      saveCfg();
      return render(true);
    }
    if (what === 'meddeal') return act('war/meddeal', { target: Number(a.dataset.target), on: a.dataset.on === '1' });
    if (what === 'dibs') return act('war/claims', { target: Number(a.dataset.target), claim: a.dataset.on === '1' });
    if (what === 'helpcancel') { const h = myHelp(); if (h) askHelp(false, h.target); return; }
    if (what === 'atkshow') { cfg.atkShow = a.dataset.v; saveCfg(); return render(true); }
    if (what === 'atktoggle') { cfg.atkOpen = cfg.atkOpen === false; saveCfg(); render(true); if (cfg.atkOpen) { lastLoad = Date.now(); load(); } return; }
    if (what === 'dibsclear') return act('war/claims', { target: Number(a.dataset.target), clear: true });
    if (what === 'queueT') return act('war/queue', { act: 'join', target: Number(a.dataset.target) });
    if (what === 'mode') return act('war/queue', { act: 'mode', mode: a.dataset.mode });
    if (what === 'join') {
      const input = panel.querySelector('#jt');
      const t = parseTarget(input && input.value);
      if (t < 0) { toast('Use a player ID, or paste their profile link.'); a.disabled = false; return; }
      if (input) input.value = '';
      return act('war/queue', { act: 'join', target: t });
    }
    if (what === 'addmember') {
      const sel = panel.querySelector('#addwho');
      const who = Number(sel && sel.value);
      if (!who) { toast('Pick a member first.'); a.disabled = false; return; }
      const input = panel.querySelector('#addtgt');
      const t = parseTarget(input && input.value);
      if (t < 0) { toast('Use a player ID, or paste their profile link.'); a.disabled = false; return; }
      if (input) input.value = '';
      if (sel) sel.value = '';
      return act('war/queue', { act: 'join', for: who, target: t });
    }
    if (what === 'copyq') {
      a.disabled = false;
      const text = queueLine();
      if (await copyText(text)) toast(`Copied: ${text}`, 6000); else showCopyBox(text);
      return;
    }
    if (what === 'tgtedit') { a.disabled = false; editingTarget = Number(a.dataset.entry); render(true); const i = panel.querySelector('#tgtin'); if (i) { i.focus(); i.select(); } return; }
    if (what === 'tgtcancel') { a.disabled = false; editingTarget = 0; return render(true); }
    if (what === 'tgtsave' || what === 'tgtclear') {
      const t = what === 'tgtclear' ? 0 : parseTarget((panel.querySelector('#tgtin') || {}).value);
      if (t < 0) { toast('Use a player ID, or paste their profile link.'); a.disabled = false; return; }
      editingTarget = 0;
      return act('war/queue', { act: 'target', entry: Number(a.dataset.entry), target: t });
    }
    if (what === 'addsub') {
      const sel = panel.querySelector('#subwho');
      const who = Number(sel && sel.value);
      if (!who) { toast('Pick a member first.'); a.disabled = false; return; }
      return act('war/queue', { act: 'addSublead', player: who });
    }
    if (what === 'rmsub') {
      if (!window.confirm(`Remove ${a.dataset.name || 'them'} as a chain sublead?`)) { a.disabled = false; return; }
      return act('war/queue', { act: 'removeSublead', player: Number(a.dataset.player) });
    }
    if (what === 'remove') {
      if (!window.confirm(`Take ${a.dataset.name || 'them'} off the queue?`)) { a.disabled = false; return; }
      return act('war/queue', { act: 'leave', entry: Number(a.dataset.entry) });
    }
    if (['done', 'leave', 'skip', 'later'].includes(what)) {
      if (what === 'skip' && !window.confirm('Take them off the front of the queue so the next person goes?')) { a.disabled = false; return; }
      return act('war/queue', { act: what, entry: Number(a.dataset.entry) });
    }
  });
  panel.addEventListener('change', e => {
    if (e.target.id === 'hitat') act('war/queue', { act: 'hitAt', sec: Number(e.target.value) });
    if (e.target.id === 'efilter') { cfg.filter = e.target.value; saveCfg(); render(true); }
    if (e.target.closest('.tf')) { readTargetForm(); if (e.target.id === 'tfpreset') render(true); }
    if (e.target.id === 'ofilter') { cfg.ofilter = e.target.value; saveCfg(); render(true); }
    if (e.target.closest('[data-sharerefill]')) { cfg.shareRefill = e.target.checked; saveCfg(); eLast = 0; energyTick(true); }
    if (e.target.closest('[data-share]')) {
      if (e.target.checked) { e.target.checked = false; cfg.energyAsked = false; energyPopup(); }
      else setSharing(false);
    }
    const act2 = e.target.closest('[data-activity]');
    if (act2) { cfg[act2.dataset.activity] = act2.checked; saveCfg(); render(true); }
    if (e.target.id === 'osort') { cfg.osort = e.target.value; cfg.odir = 1; saveCfg(); render(true); }
    if (e.target.id === 'osort2') { cfg.osort2 = e.target.value; cfg.odir2 = 1; saveCfg(); render(true); }
    if (e.target.id === 'esort') { cfg.sort = e.target.value; cfg.dir = 1; saveCfg(); render(true); }
    if (e.target.id === 'esort2') { cfg.sort2 = e.target.value; cfg.dir2 = 1; saveCfg(); render(true); }
    if (e.target.id === 'turnsoon') { cfg.turnSoon = Number(e.target.value) || 0; saveCfg(); }
    const hd = e.target.closest('[data-hide]');
    if (hd) { cfg.hide = { ...(cfg.hide || {}), [hd.dataset.hide]: !hd.checked }; saveCfg(); render(true); }
    const s = e.target.closest('[data-set]');
    if (s) { cfg[s.dataset.set] = s.checked; saveCfg(); renderLight(); }
    if (e.target.closest('[data-lead]')) {
      const picked = [...panel.querySelectorAll('[data-lead]')].filter(x => x.checked).map(x => x.dataset.lead);
      act('war/queue', { act: 'leads', positions: picked });
    }
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'jt') panel.querySelector('[data-act="join"]').click();
    if (e.key === 'Enter' && /^tf/.test(e.target.id || '')) panel.querySelector('[data-act="tfsearch"]').click();
    if (e.key === 'Enter' && e.target.id === 'addtgt') panel.querySelector('[data-act="addmember"]').click();
    if (e.key === 'Enter' && e.target.id === 'tgtin') panel.querySelector('[data-act="tgtsave"]').click();
    if (e.key === 'Enter' && e.target.id === 'livekey') panel.querySelector('[data-act="livekey"]').click();
    if (e.key === 'Escape' && e.target.id === 'tgtin') { e.stopPropagation(); editingTarget = 0; render(true); return; }
    if (e.key === 'Enter' && e.target.id === 'key') panel.querySelector('[data-act="signin"]').click();
    if (e.key === 'Escape' && !EMBED) togglePanel(false);
  });

  // ---- Start ----
  let timer = null;
  let ticker = null;
  let lastLoad = 0;
  function start() {
    if (timer) return;
    // Every 3 s with the board open, every 15 s closed (for the button). In the background only for
    // your-turn alerts: the queue alone, every 15 s while you're in it, else each minute (to see a
    // lead add you or a chain start).
    timer = setInterval(() => {
      if (!session) return;
      if (away()) {
        if (EMBED) energyTick(); // in Mentat energy sharing goes on with the tab closed
        const wantsSound = EMBED || cfg.turnSound || cfg.turnNotify; // vibrating needs the page on show
        if (wantsSound && turnWanted() && Date.now() - lastLoad >= (myEntryAt() >= 0 ? 15 : 60) * SEC - 200) { lastLoad = Date.now(); load(); }
        return;
      }
      const every = panel.hidden && !((cfg.attackLight || cfg.shareFight !== false) && onAttackPage()) ? 15 * SEC : 3 * SEC;
      if (Date.now() - lastLoad >= every - 200) { lastLoad = Date.now(); load(); }
      ffsTick();
      myStatsTick();
      liveTick();
      statusTick();
      energyTick();
      energyPopup();
    }, 1000);
    ticker = setInterval(() => { renderFab(); embedBadge(); renderLight(); tickTimes(); turnCheck(); }, 1000);
    document.addEventListener('visibilitychange', () => { if (!away() && session) { lastLoad = Date.now(); load(); } });
  }

  // Mentat's tab: shown and hidden by the app (the board is read only while it's on show).
  if (EMBED) {
    EMBED.control = {
      show: () => { me = (EMBED.me && EMBED.me()) || me; ffsFromApp(); togglePanel(true); },
      hide: () => togglePanel(false),
      refresh: () => { lastLoad = Date.now(); load(); },
    };
    start();
    if (EMBED.visible()) { togglePanel(true); lastLoad = Date.now(); } else render();
    return;
  }

  // Someone the server turned away isn't asked again for 12 hours (the button stays hidden).
  if (!session && Date.now() - (await store.get('refusedAt', 0)) < 12 * 3600 * SEC) { host.remove(); return; }
  if (!session) { const k = pdaKey || await mentatKey.get(); if (k) await signIn(k); } // Torn PDA's key, or the all-in-one's shared one
  if (session) { start(); lastLoad = Date.now(); load(); }
  if (cfg.open) togglePanel(true); else render();
})();

// ======== Mentat Mugger 1.4.0 ========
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

// ======== Mentat Deal finder 1.0.10 ========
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

// ======== Mentat Racing 1.0.6 ========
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

// ======== Mentat OC manager 1.0.5 ========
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

// ======== Bounty Hunter 1.0.7 ========
// What it does (the user's request, 2026-12-19): a button over Torn pages opens a list of every open
// bounty, sortable by any column, that leaves out players in hospital, jail, flying or abroad (your
// choice) and, with FFScouter, players estimated above 1.5× your battle stats. Each row has an Attack
// link. It only displays and links: it never reads, changes or clicks anything on Torn's pages.
// Standalone: no Mentat needed. The same logic as Mentat's Bounties tab (src/ui/bounty-math.js, copied
// in below by scripts/pda-build.js).
// Data, only while the list is open, in one Torn tab at a time:
// - The bounty list: Torn's API with YOUR key (/v2/torn/bounties, cached by Torn for 5 minutes, so it's
//   read again only when it can have changed).
// - Each target's status (/user/{id}?selections=profile): only players your filters let through, at
//   most `rate` a minute (20 by default), the top of your list first.
// - Your battle stats (/v2/user/battlestats, Limited key) for the stat cap, every 30 minutes; or type them in.
// - FFScouter (optional, your FFScouter key): fair fight and estimated stats, up to 205 players a
//   request, each refreshed every 6 hours. No Torn calls.
// - Linked to Mentat (optional, faction members): the list and statuses you read go to your faction's
//   Mentat server and you get everyone else's (server/bounties.js), so each player is read once for all.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__bountyHunter) return;
  window.__bountyHunter = true;
  // One copy a page: the single script and "Mentat (all tools)" can both be installed (script managers
  // keep each in its own sandbox, so the page's DOM is what they share).
  if (document.documentElement.hasAttribute('data-bounty-hunter')) return;
  document.documentElement.setAttribute('data-bounty-hunter', '1');

  const VERSION = '1.0.7';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/bounty-hunter.html`;
  /* global MENTAT_ALL, mentatKey */
  // In "Mentat (all tools)" (the user's request, 2026-12-19): updates come with that script.
  const IN_ALL = typeof MENTAT_ALL !== 'undefined';
  const SCRIPT_URL = IN_ALL ? MENTAT_ALL.url : `${SERVER}/pda/bounty-hunter.user.js`;
  const SCRIPT_NAME = IN_ALL ? MENTAT_ALL.name : 'Bounty Hunter';
  // The all-in-one's shared API key (hub.js mentatKey): the key you gave any of its tools in a browser.
  const sharedKey = IN_ALL && typeof mentatKey !== 'undefined' ? mentatKey : null;
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM */
  const isPda = typeof PDA_httpGet === 'function';
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;
  /* global GM_info */
  const handler = (typeof GM_info !== 'undefined' && GM_info && GM_info.scriptHandler) || (GM4 && GM4.info && GM4.info.scriptHandler) || '';
  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;

  // ==BountyMath== (copied in from src/ui/bounty-math.js by scripts/pda-build.js; edit it there)
  /* exported BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace */
  // Bounty maths (the user's request, 2026-12-19), shared by Mentat's Bounties tab (ui/bounties.js,
  // features/bounties.js), the Bounty Hunter userscript (web/pda/bounty-hunter.user.js, copied in by
  // scripts/pda-build.js) and the Mentat server's shared status pool (server/bounties.js), so all of
  // them sort, filter and pick whom to check the same way.
  //
  // Sources (Torn API v2 spec, torn.com/swagger/openapi.json, read 2026-12-19):
  // - /v2/torn/bounties: target_id, target_name, target_level, lister_id/lister_name (null when
  //   is_anonymous), reward, reason, quantity, valid_until (s). Globally cached 5 minutes.
  // - /user/{id}?selections=profile (v1, it names the faction): status {state, description, details,
  //   until (s)}, life {current, maximum}, last_action {status, timestamp}, faction {faction_id,
  //   faction_name, faction_tag}, level, age.
  //
  // Defaults (the user, 2026-12-19): only players who are Okay, and FFScouter estimates up to 1.5× your
  // battle stats, so status reads go only to players you could fight. Sorted by each bounty's own reward
  // (the user, 2026-12-19: "by individual bounty on each person, not by total bounty amount").

  const BM_STATES = [['Okay', 'Okay'], ['Hospital', 'Hospital'], ['Jail', 'Jail'], ['Traveling', 'Traveling'], ['Abroad', 'Abroad'], ['Unchecked', 'Not checked'], ['NoEst', 'No estimate'], ['Faction', 'My faction']];
  const BM_HIDE = ['Hospital', 'Jail', 'Traveling', 'Abroad'];
  const BM_CAP = 1.5;
  const BM_ORDER = { Okay: 0, Out: 1, Abroad: 2, Traveling: 3, Jail: 4, Hospital: 5, Unchecked: 6, Gone: 7 };
  const BM_FOCUS_FRESH = 60e3; // the rows at the top of your list
  const BM_OTHER_FRESH = 10 * 60e3; // everyone else in range
  const BM_TIMER_GRACE = 3e3; // read a hospital/jail stay again this long after its timer ends

  const bmStrip = (s, max = 200) => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const bmInt = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

  // "1.5m", "500k", "2b" or plain digits.
  function bmAmount(v) {
    const m = String(v || '').trim().toLowerCase().replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
    return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1)) : 0;
  }

  // One bounty, as kept everywhere: { id, name, level, lister: { id, name } | null, reward, qty, reason, until (ms) }
  function bmCleanBounty(b) {
    if (!b || typeof b !== 'object') return null;
    const id = bmInt(b.id, 1, 1e10);
    if (!id) return null;
    const l = b.lister && typeof b.lister === 'object' ? { id: bmInt(b.lister.id, 1, 1e10) || 0, name: bmStrip(b.lister.name, 40) } : null;
    return { id, name: bmStrip(b.name, 40), level: bmInt(b.level, 0, 100) || 0, lister: l && l.id ? l : null, reward: bmInt(b.reward, 0, 1e13) || 0, qty: bmInt(b.qty, 1, 1e4) || 1, reason: bmStrip(b.reason, 200), until: bmInt(b.until, 0, 1e14) || 0 };
  }
  function bmParseBounties(d) {
    return ((d && d.bounties) || []).map(b => bmCleanBounty({
      id: b.target_id, name: b.target_name, level: b.target_level,
      lister: b.is_anonymous ? null : { id: b.lister_id, name: b.lister_name },
      reward: b.reward, qty: b.quantity, reason: b.reason, until: (Number(b.valid_until) || 0) * 1000,
    })).filter(Boolean);
  }

  // A target's status record: { at, name, level, age, status: { state, description, details, until (ms) }, life, last: { status, at }, faction }
  function bmParseProfile(d, now) {
    const st = (d && d.status) || {};
    const f = (d && d.faction) || {};
    return bmCleanPerson({
      at: now, name: d.name, level: d.level, age: d.age,
      status: { state: st.state, description: st.description, details: st.details, until: (Number(st.until) || 0) * 1000 },
      life: d.life ? { current: d.life.current, maximum: d.life.maximum } : null,
      last: d.last_action ? { status: d.last_action.status, at: (Number(d.last_action.timestamp) || 0) * 1000 } : null,
      faction: f.faction_id ? { id: f.faction_id, name: f.faction_name, tag: f.faction_tag } : null,
    }, now);
  }
  // Checked field by field (records also come from other members through the server): anything odd is dropped.
  const BM_STATE_OK = /^[A-Z][A-Za-z]{1,19}$/; // Okay, Hospital, Jail, Federal, Traveling, Abroad, Fallen…; Gone = not found
  function bmCleanPerson(x, now = Date.now()) {
    if (!x || typeof x !== 'object') return null;
    const at = bmInt(x.at, 1.5e12, now + 60e3);
    const s = x.status && typeof x.status === 'object' ? x.status : {};
    const state = BM_STATE_OK.test(String(s.state || '')) ? String(s.state) : '';
    if (!at || !state) return null;
    const life = x.life && typeof x.life === 'object' ? { current: bmInt(x.life.current, 0, 1e8) || 0, maximum: bmInt(x.life.maximum, 0, 1e8) || 0 } : null;
    const last = x.last && typeof x.last === 'object' ? { status: /^(Online|Idle|Offline)$/.test(String(x.last.status)) ? String(x.last.status) : '', at: bmInt(x.last.at, 0, now + 60e3) || 0 } : null;
    const f = x.faction && typeof x.faction === 'object' && bmInt(x.faction.id, 1, 1e8) ? { id: bmInt(x.faction.id, 1, 1e8), name: bmStrip(x.faction.name, 60), tag: bmStrip(x.faction.tag, 10) } : null;
    return {
      at, name: bmStrip(x.name, 40), level: bmInt(x.level, 0, 100) || 0, age: bmInt(x.age, 0, 1e5) || 0,
      status: { state, description: bmStrip(s.description, 120), details: bmStrip(s.details, 160), until: bmInt(s.until, 0, 1e14) || 0 },
      life, last, faction: f,
    };
  }
  // Merge records (yours or other members'): the newer reading of each player wins. -> how many changed
  function bmMerge(people, incoming, now = Date.now()) {
    let n = 0;
    for (const [id, x] of Object.entries(incoming || {})) {
      if (!bmInt(id, 1, 1e10)) continue;
      const r = bmCleanPerson(x, now);
      if (r && (!people[id] || people[id].at < r.at)) { people[id] = r; n++; }
    }
    return n;
  }

  // The state a row counts as: Out = a hospital/jail timer that has run out (not read again yet).
  function bmState(p, now) {
    if (!p) return 'Unchecked';
    const s = p.status && p.status.state;
    if (s === 'Federal') return 'Jail';
    if ((s === 'Hospital' || s === 'Jail') && p.status.until && p.status.until <= now) return 'Out';
    if (s === 'Fallen') return 'Gone';
    return s || 'Unchecked';
  }
  // Where they are: "Japan", "→ Mexico", "← Mexico" (status descriptions "In Japan", "Traveling to Mexico", "Returning to Torn from Mexico").
  const bmPlace = desc => String(desc || '').replace(/^In /, '').replace(/^Traveling to /, '→ ').replace(/^Returning to Torn from /, '← ');

  // Rows to show: one per bounty, or one per player (group). est: FFScouter estimates by id.
  function bmRows(list, people, est, { group = false, ownFaction = 0, me = 0 } = {}, now = Date.now()) {
    const onTarget = new Map(), count = new Map();
    list = list.filter(b => b.id !== me);
    for (const b of list) { onTarget.set(b.id, (onTarget.get(b.id) || 0) + b.reward * b.qty); count.set(b.id, (count.get(b.id) || 0) + 1); }
    let rows = list.map(b => ({ ...b, total: b.reward * b.qty, n: 1 }));
    if (group) {
      const by = new Map();
      for (const r of rows) {
        const g = by.get(r.id);
        if (!g) { by.set(r.id, { ...r, listers: r.lister ? [r.lister] : [], anon: r.lister ? 0 : 1, reasons: r.reason ? [r.reason] : [] }); continue; }
        g.reward = Math.max(g.reward, r.reward); g.qty += r.qty; g.total += r.total; g.n++;
        if (r.until && (!g.until || r.until < g.until)) g.until = r.until;
        if (r.lister) { if (!g.listers.some(l => l.id === r.lister.id)) g.listers.push(r.lister); } else g.anon++;
        if (r.reason && !g.reasons.includes(r.reason)) g.reasons.push(r.reason);
      }
      rows = [...by.values()].map(g => ({ ...g, lister: g.listers.length === 1 && !g.anon ? g.listers[0] : g.listers.length || g.anon > 1 ? { many: g.listers.length + g.anon, names: [...g.listers.map(l => l.name), ...(g.anon ? [`${g.anon} anonymous`] : [])] } : null, reason: g.reasons.join(' · ') }));
    }
    return rows.map(r => {
      const p = people[r.id] || null;
      return { ...r, p, e: (est && est[r.id]) || null, onTarget: onTarget.get(r.id), bounties: count.get(r.id), state: bmState(p, now), mine: !!(ownFaction && p && p.faction && p.faction.id === ownFaction) };
    });
  }

  // The stat cap: est. stats up to `cap` × yours. my: { total } | { denied: true } | null (not read yet).
  // off: no cap, no FFScouter, or your stats can't be read; wait: your stats aren't read yet.
  function bmCap(cap, ffsOn, my) {
    cap = Number(cap) || 0;
    if (!cap || !ffsOn || (my && my.denied)) return { mode: 'off', cap, denied: !!(cap && ffsOn && my && my.denied) };
    if (!my || !my.total) return { mode: 'wait', cap };
    return { mode: 'on', cap, max: cap * my.total };
  }
  // Filters that don't depend on status, which also decide who gets status reads.
  // f: { lvlMin, lvlMax, minReward (a bounty's own reward), maxFF, q } -> 'no' | 'over' (above the cap) | 'pending' (estimate
  // not here yet) | 'maybe' (no estimate) | 'yes'
  function bmEligible(r, f, cap, ffsOn, ffsErr) {
    const lo = Number(f.lvlMin) || 0, hi = Number(f.lvlMax) || 0, minR = bmAmount(f.minReward), maxFF = Number(f.maxFF) || 0;
    const q = String(f.q || '').trim().toLowerCase();
    if (lo && r.level < lo) return 'no';
    if (hi && r.level > hi) return 'no';
    if (minR && r.reward < minR) return 'no';
    if (maxFF && r.e && r.e.ff !== null && r.e.ff !== undefined && r.e.ff > maxFF) return 'no';
    if (q) {
      const l = r.lister || {};
      const pf = (r.p && r.p.faction) || {};
      const hay = [r.name, r.id, r.reason, l.name, l.names && l.names.join(' '), pf.name, pf.tag].join(' ').toLowerCase();
      if (!hay.includes(q)) return 'no';
    }
    if (ffsOn && !r.e) return ffsErr ? 'maybe' : 'pending'; // FFScouter down: don't wait for it
    if (cap.mode === 'on' && r.e && r.e.bs && r.e.bs > cap.max) return 'over';
    if (!r.e || !r.e.bs) return 'maybe';
    return cap.mode === 'wait' ? 'pending' : 'yes';
  }
  // -> { out: rows to show, hidden: { reason: n }, yes: Set of ids to check, maybe: Set (checked after) }
  function bmFilter(rows, f, hide, cap, ffsOn, ffsErr) {
    const hidden = {};
    const yes = new Set(), maybe = new Set();
    const out = rows.filter(r => {
      const el = bmEligible(r, f, cap, ffsOn, ffsErr);
      if (el === 'over') { hidden.Stats = (hidden.Stats || 0) + 1; return false; }
      if (el === 'no') return false;
      if (el === 'maybe' && hide.has('NoEst')) { hidden.NoEst = (hidden.NoEst || 0) + 1; return false; }
      if (el === 'yes') yes.add(r.id);
      if (el === 'maybe') maybe.add(r.id);
      const s = r.state === 'Out' ? 'Okay' : r.state === 'Gone' ? 'Unchecked' : r.state;
      const why = hide.has(s) ? s : r.mine && hide.has('Faction') ? 'Faction' : '';
      if (why) { hidden[why] = (hidden[why] || 0) + 1; return false; }
      return true;
    });
    return { out, hidden, yes, maybe };
  }

  const BM_SORT = {
    name: r => r.name.toLowerCase(), level: r => r.level, reward: r => r.reward, qty: r => r.qty, total: r => r.total, onTarget: r => r.onTarget,
    status: r => (BM_ORDER[r.state] === undefined ? 6 : BM_ORDER[r.state]), life: r => (r.p && r.p.life ? r.p.life.current : null), last: r => (r.p && r.p.last ? r.p.last.at : null),
    faction: r => (r.p && r.p.faction ? r.p.faction.name.toLowerCase() : null), ff: r => (r.e && r.e.ff !== undefined ? r.e.ff : null), bs: r => (r.e && r.e.bs) || null,
    lister: r => (r.lister ? (r.lister.many ? `~${r.lister.many}` : r.lister.name.toLowerCase()) : null), reason: r => (r.reason ? r.reason.toLowerCase() : null),
    expires: r => r.until || null, checked: r => (r.p ? r.p.at : null),
  };
  // First click on a column: A–Z for words, soonest for times, biggest first for numbers.
  const BM_ASC = new Set(['name', 'faction', 'lister', 'reason', 'expires', 'status']);
  function bmSort(rows, key, dir) {
    if (!BM_SORT[key]) key = 'reward';
    const get = BM_SORT[key];
    const sub = r => (r.p && r.p.status ? r.p.status.until || 0 : 0); // status ties: soonest out first
    return rows.sort((x, y) => {
      const a = get(x), b = get(y);
      if (a === null && b === null) return y.reward - x.reward || y.total - x.total;
      if (a === null) return 1; // no value: always at the bottom
      if (b === null) return -1;
      if (a !== b) return (a < b ? -1 : 1) * dir;
      return key === 'status' ? sub(x) - sub(y) : y.reward - x.reward || y.total - x.total;
    });
  }

  // Due for a status read: never read, out of hospital/jail by its timer since the last read, or older
  // than `fresh` (hospital/jail with time left: at least BM_OTHER_FRESH, little changes until then).
  function bmStale(p, now, fresh) {
    if (!p || !p.at) return true;
    const s = p.status || {};
    const timed = s.state === 'Hospital' || s.state === 'Jail';
    if (timed && s.until && s.until + BM_TIMER_GRACE <= now && p.at < s.until + BM_TIMER_GRACE) return true;
    return now - p.at >= (timed && s.until > now ? Math.max(fresh, BM_OTHER_FRESH) : fresh);
  }
  // Whom to read next (0: nobody). Only players the filters let through: rows you asked for; the top rows
  // you see (focus) when due; eligible never read (biggest single bounty first); maybe never read; then eligible,
  // then maybe, oldest first. eligible null: the list isn't filtered yet, so only asked ones.
  // pick: how many of the best to choose from at random (linked devices then rarely read the same player).
  function bmNext({ list, people, asked = [], focus = [], eligible = null, maybe = new Set(), now = Date.now(), pick = 1 }) {
    const on = new Set(list.map(b => b.id));
    for (const id of asked) if (on.has(id)) return id;
    if (!eligible) return 0;
    const any = a => (a.length ? a[Math.floor(Math.random() * Math.min(pick, a.length))] : 0);
    const fNew = focus.filter(id => on.has(id) && !people[id]);
    if (fNew.length) return any(fNew);
    const fDue = focus.filter(id => on.has(id) && bmStale(people[id], now, BM_FOCUS_FRESH)).sort((a, b) => people[a].at - people[b].at);
    if (fDue.length) return any(fDue);
    const total = new Map();
    for (const b of list) total.set(b.id, Math.max(total.get(b.id) || 0, b.reward)); // their biggest single bounty
    const ids = [...total.keys()];
    const yes = ids.filter(id => eligible.has(id)), mb = ids.filter(id => maybe.has(id) && !eligible.has(id));
    const unread = a => a.filter(id => !people[id]).sort((x, y) => total.get(y) - total.get(x));
    const at = id => (people[id] ? people[id].at : 0);
    const oldest = a => a.filter(id => bmStale(people[id], now, BM_OTHER_FRESH)).sort((x, y) => at(x) - at(y));
    for (const c of [() => unread(yes), () => unread(mb), () => oldest(yes), () => oldest(mb)]) { const ids = c(); if (ids.length) return any(ids); }
    return 0;
  }

  if (typeof module !== 'undefined') {
    module.exports = { BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace };
  }
  // ==/BountyMath==

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`bh.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`bh.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`bh.${k}`, d)) ?? d;
        const v = localStorage.getItem(`bountyhunter.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`bh.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`bh.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`bh.${k}`, v);
        else localStorage.setItem(`bountyhunter.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  const DEF = { pos: null, open: false, view: 'list', sort: 'reward', dir: -1, hide: BM_HIDE.slice(), f: { lvlMin: '', lvlMax: '', minReward: '', maxFF: '', q: '' }, cap: String(BM_CAP), group: false, rate: 20, myManual: '', more: false, paused: false, upd: { latest: '', at: 0, err: '' } };
  const cfg = Object.assign(structuredClone(DEF), await store.get('cfg', {}));
  cfg.f = Object.assign(structuredClone(DEF.f), cfg.f || {});
  const saveCfg = () => store.set('cfg', cfg);
  // Sorted by each bounty's own reward (the user, 2026-12-19); 1.0.0's default (total) moves once.
  if (!cfg.byReward) { if (cfg.sort === 'total') cfg.sort = 'reward'; cfg.byReward = true; saveCfg(); }
  let liveKey = pdaKey ? '' : (await store.get('key', '')) || (sharedKey ? await sharedKey.get() : '');
  const myKey = () => pdaKey || liveKey;
  // list, listAt, nextAt, people: as Mentat's Bounties tab (bounty-math.js)
  let data = Object.assign({ list: [], listAt: 0, nextAt: 0, people: {} }, await store.get('data', {}));
  let me = await store.get('me', null); // { id, name, faction, at, total, statsAt, denied }
  let saveTimer = 0;
  const saveData = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('data', data), 3 * SEC); };

  // ---- HTTP: Torn PDA's handler, the script manager's, or fetch ----
  function gmRequest(method, url, headers, body) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method, url, headers, data: body, timeout: 20000,
      onload: r => resolve({ status: r.status, text: r.responseText }),
      onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')),
    }));
  }
  async function xhr(method, url, headers = {}, body) {
    if (isPda) {
      const x = method === 'POST' ? await PDA_httpPost(url, headers, body) : await PDA_httpGet(url, headers);
      return { status: Number(x.status), text: x.responseText };
    }
    if (typeof GM_xmlhttpRequest === 'function') return gmRequest(method, url, headers, body);
    if (GM4 && typeof GM4.xmlHttpRequest === 'function') {
      const x = await GM4.xmlHttpRequest({ method, url, headers, data: body, timeout: 20000 });
      return { status: Number(x.status), text: x.responseText };
    }
    const x = await fetch(url, { method, headers, body });
    return { status: x.status, text: await x.text() };
  }
  const parse = t => { try { return JSON.parse(t); } catch (e) { return null; } };

  // ---- Torn API with your key (api.torn.com allows any origin) ----
  let calls = (await store.get('calls', [])).filter(t => Date.now() - t < MIN); // profile reads, last minute
  let tornPausedUntil = 0;
  let tornError = '';
  async function torn(path, count = false) {
    const key = myKey();
    if (!key) throw Object.assign(new Error('No API key'), { kind: 'nokey' });
    if (count) { calls = calls.filter(t => Date.now() - t < MIN); calls.push(Date.now()); store.set('calls', calls); }
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(`https://api.torn.com${path}${sep}key=${key}&comment=BountyHunter`);
    const d = await r.json();
    if (d && d.error) {
      const code = d.error.code;
      if (code === 2 && !pdaKey) { liveKey = ''; await store.set('key', ''); tornError = 'Torn rejected your API key. Enter it again in Settings.'; }
      if (code === 5) { tornPausedUntil = Date.now() + MIN; tornError = 'Torn says too many requests: pausing a minute.'; }
      if ([8, 9, 14].includes(code)) { tornPausedUntil = Date.now() + 5 * MIN; tornError = `Torn says: ${d.error.error}. Pausing 5 minutes.`; }
      throw Object.assign(new Error(d.error.error || 'Torn error'), { kind: [6, 7, 16].includes(code) ? 'soft' : 'torn', code });
    }
    tornError = '';
    return d;
  }

  // Only one open Torn tab does the reading (two tabs don't use your API calls twice).
  const TAB = Math.random().toString(36).slice(2);
  async function leader() {
    const l = await store.get('lock', null);
    if (!l || l.tab === TAB || Date.now() - l.at > 15 * SEC) { await store.set('lock', { tab: TAB, at: Date.now() }); return true; }
    return false;
  }

  // ---- You: id, faction (to mark faction-mates), battle stats (the stat cap) ----
  async function readMe() {
    const d = await torn('/v2/user/profile');
    const p = (d && d.profile) || {};
    const was = me && me.id === p.id ? me : {};
    me = { ...was, id: Number(p.id) || 0, name: p.name || '', faction: Number(p.faction_id) || 0, at: Date.now() };
    await store.set('me', me);
  }
  async function readStats() {
    try {
      const d = await torn('/v2/user/battlestats');
      const b = (d && d.battlestats) || {};
      const v = k => (b[k] && b[k].value) || 0;
      me.total = (typeof b.total === 'number' ? b.total : 0) || v('strength') + v('defense') + v('speed') + v('dexterity');
      me.denied = false;
    } catch (e) {
      if (e.kind !== 'soft') throw e;
      me.denied = true; me.total = 0; // a Public key: type your stats in Settings
    }
    me.statsAt = Date.now();
    await store.set('me', me);
  }
  const myStats = () => {
    const manual = bmAmount(cfg.myManual);
    if (manual) return { total: manual };
    if (!me || !me.statsAt) return null;
    return me.denied ? { denied: true } : { total: me.total };
  };

  // ---- The bounty list ----
  let listBusy = false, listErr = '', listErrAt = 0, listDueAt = 0;
  async function readList() {
    listBusy = true;
    render();
    try {
      const out = [];
      let stamp = 0, delay = 0;
      for (let page = 0; page < 30; page++) {
        const d = await torn(`/v2/torn/bounties?limit=100&offset=${page * 100}`);
        if (!page) { stamp = Number(d.bounties_timestamp) || 0; delay = Number(d.bounties_delay) || 0; }
        out.push(...bmParseBounties(d));
        const next = d && d._metadata && d._metadata.links && d._metadata.links.next;
        if (((d && d.bounties) || []).length < 100 || !next) break;
      }
      const now = Date.now();
      const due = stamp ? (stamp + Math.max(delay, 0)) * SEC + 5 * SEC : now + 5 * MIN;
      setList(out, now, Math.max(now + MIN, Math.min(due, now + 5 * MIN)));
      listErr = '';
      if (linked()) poolSend({ list: { rows: out, at: now, nextAt: data.nextAt } });
    } catch (e) {
      listErr = e.message; listErrAt = Date.now();
    } finally { listBusy = false; render(); }
  }
  function setList(rows, at, nextAt) {
    Object.assign(data, { list: rows, listAt: at, nextAt });
    listDueAt = 0;
    const on = new Set(rows.map(b => String(b.id)));
    for (const [id, p] of Object.entries(data.people)) if (!on.has(id) && Date.now() - p.at > 2 * 24 * HOUR) delete data.people[id];
    for (const id of Object.keys(est)) if (!on.has(id)) delete est[id];
    saveData();
  }

  // ---- Statuses ----
  let asked = [];
  let checkErr = '';
  const outbox = {}; // linked: reads not sent to the pool yet
  async function check(id) {
    try {
      const d = await torn(`/user/${id}?selections=profile`, true);
      const rec = bmParseProfile(d, Date.now());
      if (rec) { data.people[id] = rec; outbox[id] = rec; }
      checkErr = '';
    } catch (e) {
      if (e.kind === 'soft' && (e.code === 6 || e.code === 7)) { const rec = { at: Date.now(), status: { state: 'Gone', description: 'Not found', details: '', until: 0 } }; data.people[id] = rec; outbox[id] = rec; } else checkErr = e.message;
    } finally {
      asked = asked.filter(x => x !== id);
      saveData();
    }
  }

  // ---- FFScouter (optional): fair fight and estimated battle stats, your FFScouter key ----
  const FFS = 'https://ffscouter.com/api/v1';
  const FFS_KEY_ERRORS = { 2: 'invalid key format', 6: 'key not registered at ffscouter.com', 4010: 'your account is banned from FFScouter', 4011: 'your faction is banned from FFScouter' };
  const ffs = Object.assign({ on: false, pda: false, premium: false, error: '' }, await store.get('ffs', {}));
  let ffsKey = ffs.on ? (ffs.pda ? pdaKey : await store.get('ffsKey', '')) : '';
  let est = await store.get('est', {}); // id -> { ff, bs, bsHuman, at }
  let ffsLast = 0, ffsPausedUntil = 0;
  async function ffsCall(path, params) {
    const r = await xhr('GET', `${FFS}/${path}?${new URLSearchParams(params)}`, { Accept: 'application/json' });
    const d = parse(r.text);
    if (r.status !== 200 || (d && d.error)) throw Object.assign(new Error((d && d.error) || `FFScouter returned HTTP ${r.status}`), { code: d && d.code, retry: d && d.retry_after_seconds });
    return d;
  }
  async function ffsOn(key, viaPda) {
    ffs.error = '';
    let info;
    try { info = await ffsCall('check-key', { key }); } catch (e) { ffs.error = `FFScouter: ${e.message}`; return false; }
    if (!info.is_registered) { ffs.error = "That key isn't registered with FFScouter yet. Sign up at ffscouter.com first."; return false; }
    Object.assign(ffs, { on: true, pda: !!viaPda, premium: !!info.is_premium, error: '', ackAt: Date.now() });
    ffsKey = key;
    await store.set('ffsKey', viaPda ? '' : key);
    await store.set('ffs', ffs);
    ffsLast = 0;
    return true;
  }
  async function ffsOff(reason = '') {
    Object.assign(ffs, { on: false, pda: false, error: reason });
    ffsKey = ''; est = {};
    await store.set('ffsKey', '');
    await store.set('ffs', ffs);
    await store.set('est', {});
  }
  const ffsDue = now => (ffs.on && ffsKey && now >= ffsPausedUntil && now - ffsLast >= 20 * SEC ? [...new Set(data.list.map(b => b.id))].filter(id => !est[id] || now - est[id].at > 6 * HOUR) : []);
  async function ffsFetch(need) {
    ffsLast = Date.now();
    try {
      for (let i = 0; i < need.length; i += 205) {
        const chunk = need.slice(i, i + 205);
        const d = await ffsCall('get-stats', { key: ffsKey, targets: chunk.join(',') });
        for (const p of d || []) est[p.player_id] = { ff: p.fair_fight ?? null, bs: p.bs_estimate ?? null, bsHuman: p.bs_estimate_human || '', at: Date.now() };
        for (const id of chunk) if (!est[id]) est[id] = { ff: null, bs: null, at: Date.now() };
      }
      await store.set('est', est);
      ffs.error = '';
    } catch (e) {
      if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`);
      else { const wait = e.code === 21 ? Math.max(15, e.retry || 60) : 300; ffsPausedUntil = Date.now() + wait * SEC; ffs.error = `FFScouter: ${e.message}. Trying again in ${Math.ceil(wait / 60)} min.`; }
    }
  }

  // ---- Link to Mentat (optional): your faction's Mentat server shares the list and statuses ----
  const link = Object.assign({ session: '', name: '', on: false, error: '' }, await store.get('link', {}));
  const pool = { rev: 0, at: 0, sentAt: 0, from: 0, err: '' };
  const linked = () => !!(link.on && link.session);
  const saveLink = () => store.set('link', link);
  async function server(method, path, body) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (link.session) headers.Authorization = `Bearer ${link.session}`;
    const r = await xhr(method, `${SERVER}/api/v1/${path}`, headers, method === 'POST' ? JSON.stringify(body || {}) : undefined);
    const json = parse(r.text);
    if (r.status === 401 && path !== 'login') { link.session = ''; link.on = false; link.error = 'Mentat signed you out: link again.'; saveLink(); }
    if (r.status !== 200) throw Object.assign(new Error((json && json.error) || `Mentat server: HTTP ${r.status}`), { status: r.status });
    return json;
  }
  async function linkOn() {
    link.error = '';
    if (!myKey()) { link.error = 'Add your API key first.'; return; }
    try {
      // The server checks once that you're in the faction (or its allow-list), then forgets the key.
      const r = await server('POST', 'login', { key: myKey(), device: isPda ? 'Bounty Hunter (Torn PDA)' : 'Bounty Hunter (browser)' });
      Object.assign(link, { session: r.session, name: (r.me && r.me.name) || '', on: true });
      pool.rev = 0; pool.at = 0;
    } catch (e) { link.error = e.status === 403 ? (e.message || "This Mentat server is for its faction's members only.") : `Couldn't link: ${e.message}`; }
    await saveLink();
  }
  async function linkOff() {
    if (link.session) server('POST', 'logout', {}).catch(() => {});
    Object.assign(link, { session: '', name: '', on: false, error: '' });
    await saveLink();
  }
  async function poolPull() {
    try {
      const d = await server('GET', `bounties?since=${pool.rev}`);
      if (Array.isArray(d.list) && d.listAt > data.listAt) setList(d.list.map(bmCleanBounty).filter(Boolean), d.listAt, Math.max(Number(d.nextAt) || 0, Date.now() + 10 * SEC));
      const n = bmMerge(data.people, d.people || {});
      pool.from += n;
      if (n) saveData();
      pool.rev = Number(d.rev) || pool.rev;
      pool.err = '';
    } catch (e) { pool.err = e.message; } finally { pool.at = Date.now(); }
  }
  async function poolSend(extra) {
    const people = { ...outbox };
    for (const id of Object.keys(people)) delete outbox[id];
    pool.sentAt = Date.now();
    try { await server('POST', 'bounties', { ...(extra || {}), people }); } catch (e) {
      for (const [id, r] of Object.entries(people)) if (!outbox[id]) outbox[id] = r;
      pool.err = e.message;
    }
  }

  // ---- Updates: the newest version is the @version in the script's header file on the Mentat server
  // (no Torn calls). Checked when you press Check for updates, and once a day while the list is open.
  const newer = (a, b) => {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };
  let updBusy = false;
  async function checkUpdate() {
    updBusy = true;
    try {
      const r = await xhr('GET', `${SERVER}/pda/bounty-hunter.meta.js?t=${Date.now()}`, { Accept: 'text/javascript' });
      const m = r.status === 200 && /^\/\/ @version\s+([\d.]+)/m.exec(r.text || '');
      if (!m) throw new Error(`HTTP ${r.status}`);
      cfg.upd = { latest: m[1], at: Date.now(), err: '' };
    } catch (e) { cfg.upd = { ...cfg.upd, at: Date.now(), err: `Couldn't check for updates (${e.message}).` }; }
    updBusy = false;
    saveCfg();
  }
  const updateReady = () => newer(cfg.upd.latest, VERSION);

  // ---- The loop: one thing at a time, only while the list is open (and in one tab) ----
  let view = { yes: null, maybe: new Set(), top: [] }; // from the last drawing: who's in range
  let busy = false, lastFollow = 0;
  async function step(now) {
    if (linked() && now - pool.at >= 15 * SEC) return poolPull();
    if (linked() && Object.keys(outbox).length && now - pool.sentAt >= 5 * SEC) return poolSend();
    if (now < tornPausedUntil) return;
    if (!me || me.id === 0 || now - me.at > 6 * HOUR) return readMe();
    if (ffs.on && cfg.cap && !bmAmount(cfg.myManual) && (!me.statsAt || now - me.statsAt > (me.denied ? 6 * HOUR : 30 * MIN))) return readStats();
    if (!listBusy && now >= data.nextAt && (!listErr || now - listErrAt > MIN)) {
      // Linked: someone else may read it first; wait a moment, ask the pool, then read it if still due.
      if (linked() && pool.at) {
        if (!listDueAt) { listDueAt = now + Math.random() * 20 * SEC; return; }
        if (now < listDueAt) return;
        if (pool.at < listDueAt) return poolPull();
      }
      return readList();
    }
    const need = ffsDue(now);
    if (need.length) return ffsFetch(need);
    calls = calls.filter(t => now - t < MIN);
    if (!asked.length && calls.length >= cfg.rate) return;
    const id = bmNext({ list: data.list, people: data.people, asked, focus: view.top, eligible: view.yes, maybe: view.maybe, now, pick: linked() ? 4 : 1 });
    if (id) return check(id);
  }
  async function tick() {
    if (busy || !cfg.open || cfg.paused || document.hidden || !myKey()) return;
    busy = true;
    try {
      if (Date.now() - (cfg.upd.at || 0) > 24 * HOUR && !updBusy) await checkUpdate();
      if (await leader()) await step(Date.now());
      else if (Date.now() - lastFollow > 5 * SEC) { // another tab reads: show what it saved
        lastFollow = Date.now();
        data = Object.assign(data, await store.get('data', {}));
        est = await store.get('est', est);
      }
    } catch (e) {
      if (e.kind === 'nokey') return;
      checkErr = e.message;
    } finally { busy = false; renderSoon(); }
  }

  // ---- Drawing ----
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('en-US');
  function money(n) {
    const a = Math.abs(Number(n) || 0);
    if (a >= 1e9) return `$${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B`;
    if (a >= 1e6) return `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
    if (a >= 1e4) return `$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
    return `$${Math.round(a).toLocaleString('en-US')}`;
  }
  const compact = n => { const a = Math.abs(n); return a >= 1e12 ? `${(a / 1e12).toFixed(2)}t` : a >= 1e9 ? `${(a / 1e9).toFixed(2)}b` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}m` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : String(Math.round(a)); };
  function dur(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  const ago = ms => { const s = Math.floor((Date.now() - ms) / 1000); return s < 60 ? `${Math.max(0, s)}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
  const until = (t, done) => `<span data-until="${t}" data-done="${esc(done)}">${t > Date.now() ? dur(t - Date.now()) : esc(done)}</span>`;
  const profileUrl = id => `https://www.torn.com/profiles.php?XID=${id}`;
  const attackUrl = id => `https://www.torn.com/page.php?sid=attack&user2ID=${id}`;
  const SORTS = [['reward', 'Reward'], ['total', 'Total'], ['onTarget', 'On player'], ['qty', 'Quantity'], ['level', 'Level'], ['name', 'Name'], ['status', 'Status'], ['ff', 'Fair fight'], ['bs', 'Est. stats'], ['life', 'Life'], ['last', 'Last action'], ['faction', 'Faction'], ['lister', 'Lister'], ['reason', 'Reason'], ['expires', 'Expires'], ['checked', 'Checked']];
  // Estimated stats vs yours, coloured as Mentat's war board (WTFight's bands).
  const BANDS = [[1.15, '#e5534b'], [0.8, '#e0823d'], [0.6, '#4ea1e8'], [0.4, '#57b65a'], [0.25, '#f6f1e9'], [0.15, '#bdb3a5'], [0, '#8a8072']];
  const bandColor = (bs, mine) => (bs && mine ? (BANDS.find(([m]) => bs / mine >= m) || BANDS[BANDS.length - 1])[1] : '');

  const host = document.createElement('div');
  host.id = 'bounty-hunter';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; } /* the toolbar and list are flex boxes: hidden must win */
    .fab { position: fixed; width: 46px; height: 46px; border-radius: 50%; background: #1a1714; border: 2px solid #b07a22; pointer-events: auto; cursor: pointer;
      display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; box-shadow: 0 3px 10px rgba(0,0,0,.55); }
    .fab svg { width: 24px; height: 24px; fill: #e9cf9f; pointer-events: none; }
    .fab .n { position: absolute; top: -6px; right: -8px; min-width: 18px; height: 18px; border-radius: 9px; background: #57a64a; color: #fff; font: 700 11px/18px -apple-system, "Segoe UI", Roboto, sans-serif; text-align: center; padding: 0 4px; }
    .fab .n:empty { display: none; }
    .fab.paused { opacity: .6; }
    .sw { position: relative; width: 42px; height: 24px; flex: none; display: inline-block; }
    .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
    .sw span { position: absolute; inset: 0; border-radius: 12px; background: #4a4339; transition: background .15s; cursor: pointer; }
    .sw span::after { content: ''; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%; background: #f6f1e9; transition: transform .15s; }
    .sw input:checked + span { background: #57a64a; }
    .sw input:checked + span::after { transform: translateX(18px); }
    .sw input:focus-visible + span { outline: 2px solid #e9cf9f; outline-offset: 2px; }
    .fab.paused .n { background: #6b6052; }
    .note { margin: 8px 10px 0; padding: 8px 10px; border-radius: 8px; font-size: 12.5px; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
    .note.upd { background: #16263a; border: 1px solid #4ea1e8; }
    .note.pause { background: #2c2924; border: 1px solid #6b6052; }
    .set .note { margin: 6px 0; }
    .panel { position: fixed; top: 8px; right: 8px; bottom: 8px; width: min(520px, calc(100vw - 16px)); pointer-events: auto; display: flex; flex-direction: column;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.6); font: 13.5px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
    .panel[hidden] { display: none; }
    .hd { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid #3a352e; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .rz { position: absolute; right: 0; bottom: 0; width: 22px; height: 22px; cursor: nwse-resize; touch-action: none; z-index: 2;
      background: linear-gradient(135deg, transparent 0 55%, #8a7a62 55% 62%, transparent 62% 72%, #8a7a62 72% 79%, transparent 79%); border-bottom-right-radius: 12px; }
    .hd b { color: #e9cf9f; font-size: 15px; flex: 1; }
    .btn { padding: 5px 10px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 12.5px/1.2 inherit; font-family: inherit; cursor: pointer; text-decoration: none; display: inline-block; }
    .btn.on, .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .btn.att { background: #3f7a35; border-color: #57a64a; color: #fff; }
    .btn[disabled] { opacity: .45; cursor: default; }
    .bar { padding: 8px 10px 4px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; border-bottom: 1px solid #2f2c27; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; width: 100%; }
    .chips .btn { padding: 2px 8px; border-radius: 12px; font-weight: 500; font-size: 12px; }
    select, input[type=text], input[type=number], input[type=password], input[type=search] { background: #14120f; color: #f6f1e9; border: 1px solid #6b6052; border-radius: 7px; padding: 5px 7px; font: 13px inherit; font-family: inherit; }
    .flt { display: flex; flex-wrap: wrap; gap: 6px 10px; width: 100%; font-size: 12.5px; color: #ded4c6; }
    .flt label { display: flex; align-items: center; gap: 4px; }
    .sum { padding: 4px 10px; font-size: 12px; color: #c4b8a8; border-bottom: 1px solid #2f2c27; }
    .body { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
    .row { padding: 7px 10px; border-bottom: 1px solid #2a2722; display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; }
    .row.down { opacity: .6; }
    .l1 { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
    .l1 a.nm { color: #f6f1e9; font-weight: 700; text-decoration: none; }
    .tot { color: #e9cf9f; font-weight: 700; }
    .l2, .l3 { grid-column: 1; font-size: 12.5px; color: #c4b8a8; display: flex; flex-wrap: wrap; gap: 2px 10px; }
    .l3 { font-size: 12px; color: #a99d8c; }
    .acts { grid-row: 1 / span 3; grid-column: 2; display: flex; flex-direction: column; gap: 4px; align-items: stretch; justify-content: center; }
    .pill { display: inline-block; padding: 0 7px; border-radius: 9px; font-size: 11.5px; background: #3a352e; white-space: nowrap; }
    .ok { background: #23402a; color: #8fdc8a; } .bad { background: #4a2323; color: #ff9a92; } .info { background: #1c3550; color: #9ccdf5; } .warn { background: #4a3a1c; color: #f3c46b; }
    .on-l { color: #8fdc8a; } .idle { color: #f3c46b; }
    a { color: #9ccdf5; }
    .muted { color: #a99d8c; } .err { color: #ff9a92; } .small { font-size: 12px; }
    .empty { padding: 24px 12px; text-align: center; color: #a99d8c; }
    .set { padding: 10px 12px; overflow-y: auto; flex: 1; }
    .set h3 { margin: 14px 0 6px; font-size: 14px; color: #e9cf9f; }
    .set h3:first-child { margin-top: 0; }
    .set p { margin: 4px 0 8px; }
    .join { display: flex; gap: 6px; margin: 6px 0; align-items: center; flex-wrap: wrap; }
    .join input { flex: 1; min-width: 120px; }
    .tos { border-collapse: collapse; font-size: 12px; margin: 6px 0; }
    .tos th, .tos td { border: 1px solid #3a352e; padding: 4px 6px; text-align: left; vertical-align: top; }
    .tos th { color: #e9cf9f; font-weight: 600; white-space: nowrap; }
    label.ck { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; }
    label.ck input { width: 18px; height: 18px; flex: none; accent-color: #b07a22; }
  </style>
  <div class="fab" role="button" aria-label="Bounty Hunter" title="Bounty Hunter"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z"/></svg><span class="n"></span></div>
  <div class="panel" hidden role="dialog" aria-label="Bounty Hunter">
    <div class="hd"><b>Bounty Hunter</b><label class="sw" title="On: reads while the list is open. Off: no API calls"><input type="checkbox" data-onoff aria-label="Bounty Hunter on"><span></span></label><button class="btn" data-act="list">List</button><button class="btn" data-act="settings" aria-label="Settings">⚙</button><button class="btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="notes"></div><div class="bar"></div><div class="sum"></div><div class="body"></div><div class="set" hidden></div>
    <div class="rz" title="Drag to resize" aria-hidden="true"></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const fab = $('.fab'), panel = $('.panel'), bar = $('.bar'), sum = $('.sum'), body = $('.body'), set = $('.set'), notes = $('.notes'), onoff = $('[data-onoff]');
  // Update available: how to get it (as the other Mentat scripts say it).
  function updateHtml(inSettings) {
    if (!updateReady()) return '';
    const how = isPda ? 'Torn PDA updates its scripts by itself. To update now: Settings → Advanced browser settings → Manage scripts, open <b>${esc(SCRIPT_NAME)}</b> and load it again from its address, then reload this page.'
      : /userscripts/i.test(handler) ? 'Userscripts (Safari): open the script address in Safari, then the Userscripts extension, and install the update.'
        : 'Your script manager opens its update screen: click <b>Update</b>, then reload this page.';
    return `<div class="note upd"><b>Update available: ${esc(cfg.upd.latest)}</b> <span class="small">(you have ${VERSION})</span>${isPda ? '' : '<button class="btn primary" data-act="update">Update now</button>'}${inSettings ? `<span class="small" style="width:100%">${how}</span>` : ''}</div>`;
  }

  function barHtml() {
    const dirBtn = `<button class="btn" data-act="dir" title="Reverse">${cfg.dir === 1 ? '▲' : '▼'}</button>`;
    return `<select data-cfg="sort" aria-label="Sort by">${SORTS.map(([k, l]) => `<option value="${k}" ${cfg.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${dirBtn}
      <button class="btn ${cfg.more ? 'on' : ''}" data-act="more">Filters</button>
      <button class="btn" data-act="refresh" title="Read the bounty list again">↻</button>
      <div class="chips"><span class="muted small">Hide:</span>${BM_STATES.map(([k, l]) => `<button class="btn ${cfg.hide.includes(k) ? 'on' : ''}" data-hide="${k}" aria-pressed="${cfg.hide.includes(k)}">${l}</button>`).join('')}</div>
      ${cfg.more ? `<div class="flt">
        <input type="search" data-f="q" placeholder="Name, lister, reason, faction" value="${esc(cfg.f.q)}" style="flex:1;min-width:160px">
        <label>Level <input type="number" data-f="lvlMin" min="1" max="100" value="${esc(cfg.f.lvlMin)}" style="width:56px">–<input type="number" data-f="lvlMax" min="1" max="100" value="${esc(cfg.f.lvlMax)}" style="width:56px"></label>
        <label>Min reward <input type="text" data-f="minReward" placeholder="1m" value="${esc(cfg.f.minReward)}" style="width:64px"></label>
        <label title="FFScouter estimate, as a multiple of your battle stats. Empty: no cap">Max stats <input type="number" data-cfg="cap" min="0.1" max="100" step="0.1" value="${esc(cfg.cap)}" style="width:58px">× yours</label>
        <label title="FFScouter fair fight">Max FF <input type="number" data-f="maxFF" min="1" max="10" step="0.1" value="${esc(cfg.f.maxFF)}" style="width:58px"></label>
        <label><input type="checkbox" data-cfg="group" ${cfg.group ? 'checked' : ''}> One row per player</label>
      </div>` : ''}`;
  }

  function rowHtml(r, mine) {
    const p = r.p, st = p && p.status;
    const status = !p ? '<span class="pill" title="Not checked yet">–</span>'
      : r.state === 'Out' ? '<span class="pill ok">Out</span>'
        : r.state === 'Gone' ? '<span class="pill">Not found</span>'
          : `<span class="pill ${{ Okay: 'ok', Hospital: 'bad', Jail: 'bad', Federal: 'bad', Traveling: 'info', Abroad: 'info' }[st.state] || 'warn'}" title="${esc(st.description)}">${esc(st.state)}${(st.state === 'Hospital' || st.state === 'Jail') && st.until > Date.now() ? ` ${until(st.until, 'out')}` : ''}</span>${st.state === 'Abroad' || st.state === 'Traveling' ? ` <span class="muted">${esc(bmPlace(st.description))}</span>` : ''}`;
    const e = r.e;
    const ff = e && e.ff !== null && e.ff !== undefined ? `<span class="pill ${e.ff < 2 ? 'ok' : e.ff < 2.75 ? 'warn' : 'bad'}">FF ${e.ff.toFixed(2)}</span>` : '';
    const bs = e && e.bs ? `<span style="color:${bandColor(e.bs, mine) || 'inherit'}" title="${mine ? `${Math.round(e.bs / mine * 100)}% of yours` : ''}">${esc(e.bsHuman || compact(e.bs))}</span>` : '';
    const last = p && p.last && p.last.at ? `<span class="${p.last.status === 'Online' ? 'on-l' : p.last.status === 'Idle' ? 'idle' : ''}">${esc(p.last.status)}</span> ${ago(p.last.at)}` : '';
    const life = p && p.life ? `Life ${num(p.life.current)}/${num(p.life.maximum)}` : '';
    const fac = p && p.faction ? `<a href="https://www.torn.com/factions.php?step=profile&ID=${p.faction.id}">${esc(p.faction.tag || p.faction.name)}</a>${r.mine ? ' <span class="pill info">yours</span>' : ''}` : '';
    const lister = !r.lister ? 'Anonymous' : r.lister.many ? `<span title="${esc(r.lister.names.join(', '))}">${r.lister.many} listers</span>` : `<a href="${profileUrl(r.lister.id)}">${esc(r.lister.name)}</a>`;
    return `<div class="row ${r.state === 'Hospital' || r.state === 'Jail' ? 'down' : ''}">
      <div class="l1"><a class="nm" href="${profileUrl(r.id)}">${esc(r.name)}</a><span class="muted small">[${r.id}] · Lv ${r.level}</span>${status}${ff}${bs}</div>
      <div class="l2"><span><span class="tot">${money(r.reward)}</span>${r.qty > 1 ? ` <span class="muted">× ${r.qty} = ${money(r.total)}</span>` : ''}</span>${r.onTarget > r.total ? `<span title="All bounties on them">${money(r.onTarget)} on player</span>` : ''}${last ? `<span>${last}</span>` : ''}${life ? `<span>${life}</span>` : ''}${fac ? `<span>${fac}</span>` : ''}</div>
      <div class="l3"><span>${lister}</span>${r.reason ? `<span>“${esc(r.reason)}”</span>` : ''}${r.until ? `<span>ends in ${until(r.until, 'now')}</span>` : ''}${p ? `<span>checked ${ago(p.at)}</span>` : ''}</div>
      <div class="acts"><a class="btn att" href="${attackUrl(r.id)}">Attack</a><button class="btn" data-check="${r.id}" title="Check status now">↻</button></div>
    </div>`;
  }

  let limit = 100, renderTimer = 0;
  const renderSoon = () => { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 300); };
  function render() {
    panel.hidden = !cfg.open;
    const now = Date.now();
    // Who's in range, also when the list is closed (the button's count).
    const ffsOk = !!(ffs.on && ffsKey);
    const mine = (myStats() || {}).total || 0;
    const all = bmRows(data.list, data.people, ffsOk ? est : {}, { group: cfg.group, ownFaction: (me && me.faction) || 0, me: (me && me.id) || 0 }, now);
    const cap = bmCap(cfg.cap, ffsOk, myStats());
    const hide = new Set(cfg.hide);
    const { out, hidden, yes, maybe } = bmFilter(all, cfg.f, hide, cap, ffsOk, !!ffs.error);
    bmSort(out, cfg.sort, cfg.dir);
    view = { yes, maybe, top: [...new Set(out.slice(0, 30).map(r => r.id))].filter(id => yes.has(id) || maybe.has(id)) };
    $('.n').textContent = cfg.paused ? 'off' : data.list.length ? String(new Set(out.filter(r => r.state === 'Okay' || r.state === 'Out').map(r => r.id)).size) : '';
    fab.classList.toggle('paused', !!cfg.paused);
    // With the Mentat button on the page: "One button" hides this button (open it from there), and so does
    // Off, like the other Mentat tools (the user, 2026-12-19); back on from the Mentat tools list. Alone,
    // Off keeps the dimmed button: there's no other way to switch it back on.
    fab.hidden = !!(hubHere() && (hubRead().solo || cfg.paused));
    fab.title = cfg.paused ? 'Bounty Hunter (off)' : 'Bounty Hunter';
    onoff.checked = !cfg.paused;
    if (!cfg.open) return;
    const settings = cfg.view === 'settings' || !myKey();
    set.hidden = !settings;
    bar.hidden = sum.hidden = body.hidden = settings;
    notes.innerHTML = settings ? '' : (cfg.paused ? '<div class="note pause"><b>Off</b><span class="small">No API calls. Showing the last list.</span></div>' : '') + updateHtml(false);
    if (settings) { if (!set.dataset.drawn) { set.innerHTML = settingsHtml(); set.dataset.drawn = '1'; } return; }
    set.dataset.drawn = '';
    if (!bar.dataset.drawn) { bar.innerHTML = barHtml(); bar.dataset.drawn = '1'; }
    const players = new Set(all.map(r => r.id)).size;
    const range = new Set([...yes, ...maybe]);
    const label = k => (k === 'Stats' ? `over ${cap.cap}× your stats` : (BM_STATES.find(s => s[0] === k) || [k, k])[1].toLowerCase());
    const hid = Object.entries(hidden).map(([k, n]) => `${n} ${label(k)}`).join(', ');
    sum.innerHTML = [
      `${num(data.list.length)} bounties · ${num(players)} players · showing ${num(out.length)}`,
      hid ? `hidden: ${esc(hid)}` : '',
      cap.mode === 'wait' ? 'reading your battle stats…' : cap.denied ? '<span class="idle">no stat cap: your key can\'t read your stats (Settings)</span>' : '',
      `checked ${num([...range].filter(id => data.people[id]).length)}/${num(range.size)} · ${calls.filter(t => now - t < MIN).length}/${cfg.rate} a min`,
      linked() ? `Mentat: ${num(pool.from)} shared${pool.err ? ` <span class="err">(${esc(pool.err)})</span>` : ''}` : '',
      listBusy ? 'reading list…' : data.listAt ? `list ${ago(data.listAt)}` : '',
      [tornError, listErr, checkErr, ffs.error].filter(Boolean).map(e => `<span class="err">${esc(e)}</span>`).join(' '),
    ].filter(Boolean).join(' · ');
    if (!data.list.length) { body.innerHTML = `<div class="empty">${listBusy || !data.listAt ? 'Reading the bounty list…' : 'No bounties right now.'}</div>`; return; }
    const shown = out.slice(0, limit);
    const top = body.scrollTop;
    body.innerHTML = out.length ? shown.map(r => rowHtml(r, mine)).join('') + (out.length > shown.length ? `<div class="empty"><button class="btn" data-act="morerows">Show ${Math.min(100, out.length - shown.length)} more</button></div>` : '')
      : '<div class="empty">No bounties match.</div>';
    body.scrollTop = top;
  }

  // ---- Settings ----
  const TOS_ROWS = [
    ['Data Storage', 'Only on this device (the script\'s own storage). Linked to Mentat: the bounty list and the statuses you read are kept on your faction\'s Mentat server for up to 2 days.'],
    ['Data Sharing', 'None. Linked to Mentat: with members of your faction\'s Mentat server.'],
    ['Purpose of Use', 'Public community tool: finding bounty targets'],
    ['Key Storage & Sharing', `${pdaKey ? "Torn PDA's key, used as it is and not saved." : 'Kept in this script\'s storage on this device and sent only to Torn.'} Linking sends it once to the Mentat server, which checks you're a member and doesn't keep it.`],
    ['Key Access Level', 'Public (bounties, players\' profiles). Limited reads your battle stats for the stat cap (or type them in).'],
  ];
  function settingsHtml() {
    const tos = `<table class="tos" aria-label="Torn API terms for Bounty Hunter">${TOS_ROWS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
    const key = pdaKey ? '<p class="muted">Using the API key you gave Torn PDA.</p>'
      : liveKey ? `<p>API key saved on this device. <button class="btn" data-act="keyoff">Remove</button></p>`
        : `<p>Your Torn API key (Public is enough; Limited also reads your battle stats).</p><div class="join"><input id="key" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="API key" aria-label="Torn API key"><button class="btn primary" data-act="keyon">Save</button></div>`;
    const ffsHtml = ffs.on ? `<p>On (${ffs.premium ? 'premium' : 'free'} account${ffs.pda ? ", Torn PDA's key" : ''}). <button class="btn" data-act="ffsoff">Turn off</button></p>`
      : `<p class="small">Fair fight and estimated stats from <a href="https://ffscouter.com">FFScouter</a>, for the stat cap. Your FFScouter key (your Torn key after signing up at ffscouter.com); requests go only to ffscouter.com.</p>
        <div class="join"><input id="ffskey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="${pdaKey ? "Empty: Torn PDA's key" : 'FFScouter key'}" aria-label="FFScouter key"></div>
        <label class="ck"><input type="checkbox" id="ffsack"> <span>I have read FFScouter's current <a href="https://ffscouter.com/privacy">data policy</a> and agree to it.</span></label>
        <div class="join"><button class="btn primary" data-act="ffson">Turn on FFScouter</button></div>`;
    const statsLine = bmAmount(cfg.myManual) ? `Using ${num(bmAmount(cfg.myManual))} (typed in).` : me && me.statsAt ? (me.denied ? "Your key can't read them: type your total in." : `${num(me.total)} from your key.`) : 'Not read yet.';
    const linkHtml = linked() ? `<p>Linked${link.name ? ` as <b>${esc(link.name)}</b>` : ''}. ${num(pool.from)} statuses from other members so far. <button class="btn" data-act="linkoff">Unlink</button></p>`
      : `<p class="small">For members of the faction that runs this Mentat server: share the bounty list and status checks with the other members' Bounty Hunter and Mentat, so each player is checked once for everyone.</p>
        <div class="join"><button class="btn primary" data-act="linkon">Link to Mentat</button></div>`;
    return `<h3>Your API key</h3>${key}${tornError ? `<p class="err">${esc(tornError)}</p>` : ''}
      <h3>Status checks</h3><div class="join"><label>Checks a minute <select data-cfg="rate">${[10, 20, 30, 40].map(n => `<option value="${n}" ${cfg.rate === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <h3>FFScouter</h3>${ffsHtml}${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}
      <h3>Your battle stats</h3><p class="small">${statsLine}</p><div class="join"><input type="text" data-cfg="myManual" placeholder="Total, e.g. 1.2b (empty: from your key)" value="${esc(cfg.myManual)}" aria-label="Your total battle stats"></div>
      <h3>Mentat</h3>${linkHtml}${link.error ? `<p class="err">${esc(link.error)}</p>` : ''}
      <h3>Updates</h3>${updateHtml(true)}<p class="small">Bounty Hunter ${VERSION}${cfg.upd.at ? ` · ${updateReady() ? '' : cfg.upd.err ? '' : 'up to date · '}checked ${ago(cfg.upd.at)}` : ''}</p>${cfg.upd.err ? `<p class="err">${esc(cfg.upd.err)}</p>` : ''}
      <div class="join"><button class="btn" data-act="checkupdate" ${updBusy ? 'disabled' : ''}>Check for updates</button></div>
      <h3>Torn API terms</h3>${tos}
      <p class="small muted">Bounty Hunter ${VERSION} · <a href="${GUIDE}">Guide</a>${myKey() ? ' · <button class="btn" data-act="list">Back to the list</button>' : ''}</p>`;
  }
  const redrawSettings = () => { set.dataset.drawn = ''; render(); };
  const redrawBar = () => { bar.dataset.drawn = ''; render(); };

  // ---- Events ----
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-act],[data-hide],[data-check]');
    if (!t) return;
    if (t.dataset.hide) {
      const k = t.dataset.hide;
      cfg.hide = cfg.hide.includes(k) ? cfg.hide.filter(x => x !== k) : [...cfg.hide, k];
      saveCfg(); return redrawBar();
    }
    if (t.dataset.check) { const id = Number(t.dataset.check); if (!asked.includes(id)) asked.push(id); t.disabled = true; return; }
    const act = t.dataset.act;
    if (act === 'close') { cfg.open = false; saveCfg(); return render(); }
    if (act === 'checkupdate') { t.disabled = true; t.textContent = 'Checking…'; await checkUpdate(); return redrawSettings(); }
    if (act === 'update') { window.open(`${SCRIPT_URL}?v=${encodeURIComponent(cfg.upd.latest)}`, '_blank'); return; }
    if (act === 'list' || act === 'settings') { cfg.view = act; saveCfg(); set.dataset.drawn = ''; bar.dataset.drawn = ''; return render(); }
    if (act === 'dir') { cfg.dir = -cfg.dir; saveCfg(); return redrawBar(); }
    if (act === 'more') { cfg.more = !cfg.more; saveCfg(); return redrawBar(); }
    if (act === 'morerows') { limit += 100; return render(); }
    if (act === 'refresh') { data.nextAt = 0; listDueAt = 0; listErr = ''; return render(); }
    if (act === 'keyon') {
      const k = (root.querySelector('#key').value || '').trim();
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { tornError = 'An API key is 16 letters and numbers.'; return redrawSettings(); }
      liveKey = k; me = null;
      try { await readMe(); await store.set('key', k); if (sharedKey) await sharedKey.set(k); tornError = ''; cfg.view = 'list'; saveCfg(); } catch (x) { liveKey = ''; tornError = x.message; }
      return redrawSettings();
    }
    if (act === 'keyoff') { liveKey = ''; await store.set('key', ''); if (sharedKey) await sharedKey.clear(); await linkOff(); return redrawSettings(); }
    if (act === 'ffson') {
      if (!root.querySelector('#ffsack').checked) { ffs.error = "Please confirm you've read FFScouter's data policy."; return redrawSettings(); }
      const k = (root.querySelector('#ffskey').value || '').trim();
      t.disabled = true;
      await ffsOn(k || pdaKey, !k && !!pdaKey);
      return redrawSettings();
    }
    if (act === 'ffsoff') { await ffsOff(''); return redrawSettings(); }
    if (act === 'linkon') { t.disabled = true; await linkOn(); return redrawSettings(); }
    if (act === 'linkoff') { await linkOff(); return redrawSettings(); }
  });
  let typing = 0;
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.f !== undefined) cfg.f[t.dataset.f] = t.value;
    else if (t.dataset.cfg === 'cap' || t.dataset.cfg === 'myManual') cfg[t.dataset.cfg] = t.value.trim();
    else return;
    saveCfg(); limit = 100;
    clearTimeout(typing); typing = setTimeout(render, 250);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-onoff]')) { cfg.paused = !t.checked; saveCfg(); hubSync(); return render(); } // off: no API calls
    if (t.dataset.cfg === 'sort') { cfg.sort = t.value; cfg.dir = BM_ASC.has(t.value) ? 1 : -1; saveCfg(); return redrawBar(); }
    if (t.dataset.cfg === 'group') { cfg.group = t.checked; saveCfg(); return render(); }
    if (t.dataset.cfg === 'rate') { cfg.rate = Number(t.value) || 20; saveCfg(); }
    if (t.dataset.cfg === 'myManual') redrawSettings();
  });

  // The button: tap to open or close, drag to move (kept as a share of the screen).
  let drag = null;
  const place = () => {
    const p = cfg.pos;
    fab.style.left = `${Math.max(4, Math.min(window.innerWidth - 50, p ? p.x * window.innerWidth : window.innerWidth - 58))}px`;
    fab.style.top = `${Math.max(4, Math.min(window.innerHeight - 50, p ? p.y * window.innerHeight : window.innerHeight * 0.55))}px`;
  };
  fab.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, left: fab.offsetLeft, top: fab.offsetTop, moved: false }; fab.setPointerCapture(e.pointerId); });
  fab.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    fab.style.left = `${Math.max(4, Math.min(window.innerWidth - 50, drag.left + dx))}px`;
    fab.style.top = `${Math.max(4, Math.min(window.innerHeight - 50, drag.top + dy))}px`;
  });
  fab.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved) { cfg.pos = { x: fab.offsetLeft / window.innerWidth, y: fab.offsetTop / window.innerHeight }; saveCfg(); return; }
    cfg.open = !cfg.open;
    if (cfg.open) { bar.dataset.drawn = ''; set.dataset.drawn = ''; }
    saveCfg(); render();
  });
  fab.addEventListener('pointercancel', () => { drag = null; });
  window.addEventListener('resize', place);
  place();

  // ---- The Mentat button (the user's request, 2026-12-19): with other Mentat scripts on the page,
  // Bounty Hunter joins their Mentat tools list (web/pda/hub.js: page events 'mentat-hub', switches in
  // torn.com's localStorage 'mentat.hub'). It never draws that button itself, so on its own nothing
  // changes. Its switch there is the same as the one in Bounty Hunter's header (off: no API calls),
  // live both ways; Open opens the list; "One button" hides Bounty Hunter's own button.
  const HUB_EV = 'mentat-hub', HUB_KEY = 'mentat.hub', HUB_ID = 'bounty';
  const hubRead = () => { try { const v = JSON.parse(localStorage.getItem(HUB_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const hubWrite = v => { try { localStorage.setItem(HUB_KEY, JSON.stringify(v)); } catch (e) { /* storage off */ } };
  const hubSend = (type, d) => document.dispatchEvent(new CustomEvent(HUB_EV, { detail: JSON.stringify({ ...(d || {}), type }) }));
  const hubHere = () => document.documentElement.hasAttribute('data-mentat-hub');
  const hubInfo = () => ({ id: HUB_ID, name: 'Bounty Hunter', version: VERSION, guide: GUIDE, panel: true, on: !cfg.paused, order: 7, live: true });
  function hubSync() { // Bounty Hunter's own switch -> the Mentat tools list
    const v = hubRead();
    v.off = v.off || {};
    if (cfg.paused) v.off[HUB_ID] = true; else delete v.off[HUB_ID];
    hubWrite(v);
    hubSend('register', hubInfo());
  }
  function setOn(on) { cfg.paused = !on; saveCfg(); render(); }
  document.addEventListener(HUB_EV, e => {
    let m;
    try { m = JSON.parse(e.detail); } catch (x) { return; }
    if (!m) return;
    if (m.type === 'hello') { hubSend('register', hubInfo()); render(); } // the button has just been drawn
    else if (m.type === 'solo') render();
    else if (m.id === HUB_ID && m.type === 'off') { cfg.open = false; setOn(false); } // gone from the page, as the other tools
    else if (m.id === HUB_ID && m.type === 'on') setOn(true);
    else if (m.id === HUB_ID && m.type === 'open') { cfg.open = true; bar.dataset.drawn = ''; set.dataset.drawn = ''; saveCfg(); render(); }
  });
  hubSync();

  // The window moves and resizes (the user's request, 2026-12-19, for every tool): drag the header to
  // move it, the corner grip to resize it, with a mouse or a finger. Kept in cfg.box (left, top, width,
  // height in px) and kept on screen when the window changes; until moved it sits on the right.
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function fit() {
    const b = cfg.box;
    if (!b) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    b.w = clamp(b.w || 480, 280, Math.max(280, vw - 8));
    b.h = clamp(b.h || vh - 16, 220, Math.max(220, vh - 8));
    b.x = clamp(b.x, 0, Math.max(0, vw - b.w));
    b.y = clamp(b.y, 0, Math.max(0, vh - 60));
    Object.assign(panel.style, { left: `${b.x}px`, top: `${b.y}px`, right: 'auto', bottom: 'auto', width: `${b.w}px`, height: `${Math.min(b.h, vh - b.y - 4)}px` });
  }
  function dragger(el, onMove) {
    let st = null;
    el.addEventListener('pointerdown', ev => {
      if (ev.button > 0 || ev.target.closest('button,a,input,select,label')) return;
      const r = panel.getBoundingClientRect();
      st = { x: ev.clientX, y: ev.clientY, moved: false, r };
      try { el.setPointerCapture(ev.pointerId); } catch (x) { /* older browsers */ }
    });
    el.addEventListener('pointermove', ev => {
      if (!st) return;
      const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
      if (!st.moved && Math.hypot(dx, dy) < 6) return;
      st.moved = true;
      ev.preventDefault();
      onMove(st.r, dx, dy);
      fit();
    });
    const end = () => { if (st && st.moved) saveCfg(); st = null; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  dragger($('.hd'), (r, dx, dy) => { cfg.box = { x: r.left + dx, y: r.top + dy, w: r.width, h: r.height }; });
  dragger($('.rz'), (r, dx, dy) => { cfg.box = { x: r.left, y: r.top, w: r.width + dx, h: r.height + dy }; });
  window.addEventListener('resize', fit);
  fit();
  document.documentElement.appendChild(host);
  render();

  // Countdowns every second; the loop every second; a redraw every 5 s for the "ago"s.
  setInterval(() => {
    for (const el of root.querySelectorAll('[data-until]')) {
      const left = Number(el.dataset.until) - Date.now();
      el.textContent = left > 0 ? dur(left) : el.dataset.done;
    }
    tick();
  }, SEC);
  setInterval(() => { if (cfg.open && !document.hidden) render(); }, 5 * SEC);
})();
