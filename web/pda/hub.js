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
    return api;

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
      </style><div class="m" role="button" aria-label="Mentat tools" title="Mentat tools"><svg viewBox="0 0 15 27" aria-hidden="true" fill="none" stroke="#e9cf9f" stroke-width="2.6" stroke-linejoin="round"><path d="M7.5 9.2 12.6 14.3 7.5 19.4 2.4 14.3Z"/><path d="M7.5 9.2 12.9 3.8M7.5 19.4 2.1 24.8"/></svg></div><div class="menu" hidden></div>`;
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
          <div class="muted">Install the tools one by one or all in one script; they share this button. Drag it anywhere.</div>`;
      }
      menu.addEventListener('click', e => {
        const t = e.target.closest('[data-close],[data-open],[data-reload]');
        if (!t) return;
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
