// Dump finds (web/pda/dump.html): reads the player's Dump logs (log category 20) with their own Full
// Access key, straight from the browser to api.torn.com, and values every find at Torn's market value.
// Log types (from /v2/torn/logtypes): 1400 Dump add (legacy), 1401 Dump find (legacy),
// 1402 Dump find none, 1403 Dump add, 1404 Dump find.
(function () {
  'use strict';
  const API = 'https://api.torn.com';
  const DUMP_CAT = 20;
  const FIND = new Set([1401, 1404]);
  const NONE = 1402;
  const ADD = new Set([1400, 1403]);
  const PAGE = 100;
  const MAX_PAGES = 300; // 30,000 logs
  const KEY_STORE = 'mentat.dump.key';

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Math.round(n || 0).toLocaleString('en-US');
  const num = n => Math.round(n || 0).toLocaleString('en-US');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tct = (t, withDate = true) => {
    const d = new Date(t * 1000).toISOString();
    return withDate ? `${d.slice(0, 10)} ${d.slice(11, 16)}` : d.slice(11, 16);
  };
  const dayName = day => new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  let result = null;

  // ------------------------------------------------------------ key + form
  try {
    const saved = localStorage.getItem(KEY_STORE);
    if (saved) { $('key').value = saved; $('remember').checked = true; }
  } catch (e) { /* storage blocked */ }
  // TCT is UTC: datetime-local values are read and written as UTC.
  const toInput = t => new Date(t * 1000).toISOString().slice(0, 16);
  const fromInput = v => { const t = Date.parse(`${v}:00Z`); return Number.isFinite(t) ? Math.floor(t / 1000) : null; };

  // The chosen dates as { from, to } in seconds (to = null means up to now).
  function chosenRange() {
    const now = Math.floor(Date.now() / 1000);
    const today = Math.floor(now / 86400) * 86400;
    const v = $('range').value;
    if (v === 'today') return { from: today, to: null };
    if (v === 'yesterday') return { from: today - 86400, to: today - 1 };
    if (v === 'all') return { from: 0, to: null };
    if (v === 'custom') {
      const from = $('from').value ? fromInput($('from').value) : 0;
      const to = $('to').value ? fromInput($('to').value) : null;
      if (from == null || ($('to').value && to == null)) return null;
      return { from, to: to != null && to >= now ? null : to };
    }
    return { from: now - Number(v) * 86400, to: null };
  }
  $('range').addEventListener('change', () => {
    const custom = $('range').value === 'custom';
    if (custom && !$('from').value) {
      const today = Math.floor(Date.now() / 86400000) * 86400;
      $('from').value = toInput(today - 7 * 86400);
      $('to').value = toInput(Math.floor(Date.now() / 1000));
    }
    $('customBox').hidden = !custom;
  });

  function status(text, bad) {
    $('status').textContent = text;
    $('status').className = bad ? 'bad' : '';
  }

  // ------------------------------------------------------------ Torn API
  const ERRORS = {
    1: 'Enter your API key.',
    2: 'That key is wrong.',
    5: 'Too many requests. Wait a minute and try again.',
    10: 'This key\'s owner is in federal jail.',
    13: 'This key is turned off while its owner is inactive.',
    16: 'This key can\'t read logs. Use a Full Access key.',
    18: 'This key is paused.',
  };
  async function get(path, key) {
    const url = `${API}${path}${path.includes('?') ? '&' : '?'}comment=Mentat&key=${encodeURIComponent(key)}`;
    for (let tries = 0; ; tries++) {
      let r;
      try {
        r = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
      } catch (e) {
        if (tries < 2) { await sleep(2000); continue; }
        throw new Error('Couldn\'t reach Torn. Check your connection.');
      }
      const j = await r.json().catch(() => ({}));
      if (j && j.error) {
        if (j.error.code === 5 && tries < 2) { status('Torn asked to slow down; waiting 30 s…'); await sleep(30000); continue; }
        if (j.error.code === 17 && tries < 2) { await sleep(3000); continue; }
        throw new Error(ERRORS[j.error.code] || `Torn says: ${j.error.error}`);
      }
      return j;
    }
  }

  async function readLogs(key, from, until) {
    const logs = new Map();
    let to = until || 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = `/v2/user/log?cat=${DUMP_CAT}&limit=${PAGE}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`;
      const j = await get(q, key);
      const list = (j && j.log) || [];
      const before = logs.size;
      for (const e of list) logs.set(e.id, e);
      status(`Reading your dump logs… ${num(logs.size)} so far`);
      if (list.length < PAGE) return { logs: [...logs.values()], capped: false };
      // 'to' includes that second, so logs sharing the oldest second aren't skipped (ids dedupe).
      if (logs.size === before) return { logs: [...logs.values()], capped: false };
      to = Math.min(...list.map(e => e.timestamp));
      await sleep(700); // well under Torn's 100 calls a minute
    }
    return { logs: [...logs.values()], capped: true };
  }

  async function readItems(key) {
    const j = await get('/v2/torn/items', key);
    const map = new Map();
    for (const it of (j && j.items) || []) {
      map.set(it.id, { name: it.name, type: it.type || 'Other', value: (it.value && it.value.market_price) || 0, image: it.image || '' });
    }
    return map;
  }

  // Each find holds an item list; older logs may hold a single item id instead.
  function logItems(data) {
    if (!data) return [];
    const raw = data.item != null ? data.item : data.items;
    if (Array.isArray(raw)) return raw.map(x => (typeof x === 'object' ? { id: Number(x.id), qty: Number(x.qty || x.quantity || 1) } : { id: Number(x), qty: 1 }));
    if (raw != null) return [{ id: Number(typeof raw === 'object' ? raw.id : raw), qty: Number(data.qty || data.quantity || 1) }];
    return [];
  }

  // ------------------------------------------------------------ crunch
  function analyse(logs, items, from, until) {
    const info = id => items.get(id) || { name: `Item ${id}`, type: 'Other', value: 0, image: '' };
    const finds = [];
    const dumped = new Map();
    let searches = 0, empty = 0, energy = 0;
    for (const e of logs.sort((a, b) => a.timestamp - b.timestamp)) {
      const type = e.details && e.details.id;
      const d = e.data || {};
      if (FIND.has(type) || type === NONE) {
        searches++;
        energy += Number(d.energy_used || 0);
      }
      if (type === NONE) { empty++; continue; }
      if (FIND.has(type)) {
        for (const it of logItems(d)) {
          const i = info(it.id);
          finds.push({ t: e.timestamp, id: it.id, qty: it.qty, name: i.name, type: i.type, each: i.value, value: i.value * it.qty, image: i.image, dumper: d.dumper || null });
        }
      } else if (ADD.has(type)) {
        for (const it of logItems(d)) {
          const i = info(it.id);
          const o = dumped.get(it.id) || { id: it.id, name: i.name, type: i.type, each: i.value, qty: 0, value: 0, image: i.image };
          o.qty += it.qty; o.value += i.value * it.qty;
          dumped.set(it.id, o);
        }
      }
    }
    const group = (keyOf, base) => {
      const m = new Map();
      for (const f of finds) {
        const k = keyOf(f);
        const o = m.get(k) || base(f);
        o.qty += f.qty; o.value += f.value; o.n++;
        m.set(k, o);
      }
      return [...m.values()];
    };
    const byItem = group(f => f.id, f => ({ id: f.id, name: f.name, type: f.type, each: f.each, image: f.image, qty: 0, value: 0, n: 0 }));
    const byType = group(f => f.type, f => ({ type: f.type, qty: 0, value: 0, n: 0 }));
    const byDay = group(f => tct(f.t).slice(0, 10), f => ({ day: tct(f.t).slice(0, 10), qty: 0, value: 0, n: 0 }));
    const byHour = group(f => new Date(f.t * 1000).getUTCHours(), f => ({ hour: new Date(f.t * 1000).getUTCHours(), qty: 0, value: 0, n: 0 }));
    const total = finds.reduce((s, f) => s + f.value, 0);
    const qty = finds.reduce((s, f) => s + f.qty, 0);
    const best = finds.reduce((b, f) => (!b || f.value > b.value ? f : b), null);
    const sortedVals = finds.map(f => f.value).sort((a, b) => a - b);
    const median = sortedVals.length ? sortedVals[Math.floor((sortedVals.length - 1) / 2)] : 0;
    // How much of the total the few best finds carry (dump luck is lumpy).
    const top = [...finds].sort((a, b) => b.value - a.value);
    let topN = 0, topVal = 0;
    for (const f of top) { if (topVal >= total * 0.8 || !total) break; topVal += f.value; topN++; }
    return {
      from, until, finds, byItem, byType, byDay, byHour, dumped: [...dumped.values()].sort((a, b) => b.value - a.value),
      total, qty, searches, empty, energy, best, median, topN, topVal,
      first: finds.length ? finds[0].t : null, last: finds.length ? finds[finds.length - 1].t : null,
    };
  }

  // ------------------------------------------------------------ draw
  const icon = r => (r.image ? `<img class="ic" src="${esc(r.image)}" alt="" loading="lazy">` : '');
  const itemLink = r => `<a href="https://www.torn.com/page.php?sid=ItemMarket#/market/view=search&amp;itemID=${r.id}" target="_blank" rel="noopener">${esc(r.name)}</a>`;

  // A sortable table: cols = [{ key, label, num, html(row) }].
  function table(el, cols, rows, sortKey, desc = true) {
    let key = sortKey, down = desc;
    const draw = () => {
      const col = cols.find(c => c.key === key);
      const val = r => (col.sort ? col.sort(r) : r[key]);
      const list = [...rows].sort((a, b) => {
        const x = val(a), y = val(b);
        const c = typeof x === 'string' ? x.localeCompare(y) : x - y;
        return down ? -c : c;
      });
      el.innerHTML = `<thead><tr>${cols.map(c => `<th class="${c.num ? 'n' : ''}"${c.key === key ? ` aria-sort="${down ? 'descending' : 'ascending'}"` : ''}>${c.nosort ? esc(c.label) : `<button type="button" data-k="${c.key}">${esc(c.label)}</button>`}</th>`).join('')}</tr></thead>`
        + `<tbody>${list.map(r => `<tr>${cols.map(c => `<td class="${c.num ? 'n' : ''} ${c.cls || ''}">${c.html ? c.html(r) : esc(r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody>`;
    };
    el.onclick = ev => {
      const b = ev.target.closest('button[data-k]');
      if (!b) return;
      if (b.dataset.k === key) down = !down;
      else { key = b.dataset.k; down = typeof rows[0]?.[key] !== 'string'; }
      draw();
    };
    draw();
  }

  function share(v, total) {
    if (!total) return '–';
    const p = v / total * 100;
    return p > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(p < 10 ? 1 : 0)}%`;
  }

  function draw(r) {
    $('out').hidden = false;
    const when = rangeText(r);
    $('span').textContent = r.finds.length
      ? `${when}. First find ${tct(r.first)}, last ${tct(r.last)} TCT.`
      : `${when}: no dump finds.`;
    const perE = r.energy ? r.total / r.energy : 0;
    const tiles = [
      ['Items found', num(r.qty), r.searches ? `${num(r.searches)} searches${r.empty ? `, ${num(r.empty)} found nothing` : ''}` : ''],
      ['Worth', money(r.total), r.qty ? `${money(r.total / r.qty)} a find on average` : ''],
      ['Energy used', num(r.energy), perE ? `${money(perE)} an energy` : ''],
      ['Best find', r.best ? money(r.best.value) : '–', r.best ? `${r.best.name}, ${tct(r.best.t)}` : ''],
      ['Typical find', money(r.median), 'median'],
      ['Luck', r.total ? `${r.topN} find${r.topN === 1 ? '' : 's'}` : '–', r.total ? `make ${share(r.topVal, r.total)} of the value` : ''],
    ];
    $('tiles').innerHTML = tiles.map(([k, v, s]) => `<div class="tile"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}</div>`).join('');

    table($('items'), [
      { key: 'name', label: 'Item', cls: 'item', html: x => icon(x) + itemLink(x) },
      { key: 'type', label: 'Category' },
      { key: 'qty', label: 'Qty', num: true, html: x => num(x.qty) },
      { key: 'each', label: 'Each', num: true, html: x => money(x.each) },
      { key: 'value', label: 'Total', num: true, html: x => money(x.value) },
      { key: 'share', label: 'Share', num: true, sort: x => x.value, html: x => share(x.value, r.total) },
    ], r.byItem, 'value');

    const maxType = Math.max(1, ...r.byType.map(x => x.value));
    table($('types'), [
      { key: 'type', label: 'Category' },
      { key: 'qty', label: 'Items', num: true, html: x => num(x.qty) },
      { key: 'value', label: 'Worth', num: true, html: x => money(x.value) },
      { key: 'bar', label: '', nosort: true, cls: 'barc', html: x => `<div class="bar" style="width:${(x.value / maxType * 100).toFixed(1)}%"></div>` },
    ], r.byType, 'value');

    $('daysWrap').hidden = r.byDay.length < 2;
    const maxDay = Math.max(1, ...r.byDay.map(x => x.value));
    table($('days'), [
      { key: 'day', label: 'Day', html: x => esc(dayName(x.day)) },
      { key: 'qty', label: 'Items', num: true, html: x => num(x.qty) },
      { key: 'value', label: 'Worth', num: true, html: x => money(x.value) },
      { key: 'bar', label: '', nosort: true, cls: 'barc', html: x => `<div class="bar" style="width:${(x.value / maxDay * 100).toFixed(1)}%"></div>` },
    ], r.byDay, 'day');

    const maxHourQ = Math.max(1, ...r.byHour.map(x => x.qty));
    table($('hours'), [
      { key: 'hour', label: 'Hour', html: x => `${String(x.hour).padStart(2, '0')}:00` },
      { key: 'qty', label: 'Items', num: true, html: x => num(x.qty) },
      { key: 'value', label: 'Worth', num: true, html: x => money(x.value) },
      { key: 'avg', label: 'Each', num: true, sort: x => x.value / x.qty, html: x => money(x.value / x.qty) },
      { key: 'bar', label: '', nosort: true, cls: 'barc', html: x => `<div class="bar" style="width:${(x.qty / maxHourQ * 100).toFixed(1)}%"></div>` },
    ], r.byHour, 'hour', false);

    $('dumpedWrap').hidden = !r.dumped.length;
    if (r.dumped.length) {
      table($('dumped'), [
        { key: 'name', label: 'Item', cls: 'item', html: x => icon(x) + itemLink(x) },
        { key: 'qty', label: 'Qty', num: true, html: x => num(x.qty) },
        { key: 'value', label: 'Worth', num: true, html: x => money(x.value) },
      ], r.dumped, 'value');
    }

    $('allSum').textContent = `Show all ${num(r.finds.length)}`;
    table($('all'), [
      { key: 't', label: 'Time (TCT)', html: x => esc(tct(x.t)) },
      { key: 'name', label: 'Item', cls: 'item', html: x => icon(x) + itemLink(x) + (x.qty > 1 ? ` ×${x.qty}` : '') },
      { key: 'value', label: 'Worth', num: true, html: x => money(x.value) },
      { key: 'dumper', label: 'Dumped by', html: x => (x.dumper ? `<a href="https://www.torn.com/profiles.php?XID=${Number(x.dumper)}" target="_blank" rel="noopener">[${Number(x.dumper)}]</a>` : '–') },
    ], r.finds, 't');
  }

  // ------------------------------------------------------------ export
  function rangeText(r) {
    const from = r.from ? `${tct(r.from)} TCT` : 'your first log';
    return `From ${from} to ${r.until != null ? `${tct(r.until)} TCT` : 'now'}`;
  }
  function summaryText(r) {
    const lines = [`Dump finds ${rangeText(r).replace(/^From/, 'from')}: ${num(r.qty)} items worth ${money(r.total)} (Torn market value)`];
    if (r.energy) lines.push(`${num(r.energy)} energy, ${money(r.total / r.energy)} an energy`);
    lines.push('');
    for (const x of [...r.byItem].sort((a, b) => b.value - a.value).slice(0, 10)) lines.push(`${x.qty}× ${x.name}: ${money(x.value)}`);
    if (r.byItem.length > 10) lines.push(`+ ${r.byItem.length - 10} more kinds`);
    return lines.join('\n');
  }
  function csv(r) {
    const q = s => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['time_tct', 'item_id', 'item', 'category', 'qty', 'value_each', 'value', 'dumped_by']];
    for (const f of r.finds) rows.push([tct(f.t), f.id, f.name, f.type, f.qty, f.each, f.value, f.dumper || '']);
    return rows.map(x => x.map((v, i) => (i === 2 || i === 3 ? q(v) : v)).join(',')).join('\n') + '\n';
  }
  $('copy').addEventListener('click', async () => {
    if (!result) return;
    try { await navigator.clipboard.writeText(summaryText(result)); status('Summary copied.'); }
    catch (e) { status('Copying isn\'t allowed here.', true); }
  });
  $('csv').addEventListener('click', () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv(result)], { type: 'text/csv' }));
    a.download = `dump-finds-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  // ------------------------------------------------------------ run
  $('form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const key = $('key').value.trim();
    if (!/^[A-Za-z0-9]{16}$/.test(key)) return status('A Torn API key is 16 letters and numbers.', true);
    const range = chosenRange();
    if (!range) return status('Pick both dates.', true);
    if (range.to != null && range.to < range.from) return status('The To date is before the From date.', true);
    const { from, to } = range;
    try {
      if ($('remember').checked) localStorage.setItem(KEY_STORE, key);
      else localStorage.removeItem(KEY_STORE);
    } catch (e) { /* storage blocked */ }
    $('go').disabled = true;
    try {
      status('Reading your dump logs…');
      const [{ logs, capped }, items] = await Promise.all([readLogs(key, from, to), readItems(key)]);
      result = analyse(logs, items, from, to);
      draw(result);
      status(capped ? `Showing the newest ${num(PAGE * MAX_PAGES)} logs only.` : '');
    } catch (e) {
      status(e.message || String(e), true);
    } finally {
      $('go').disabled = false;
    }
  });
})();
