'use strict';
/* global S, $, panel, esc, num, cmd, money, pct, signClass, fmtAgo, ago, link, marketUrl, prefs,
   CATALOG, loadCatalog, itemName, itemMV, itemType, lineChart, CHART_COLORS, BAZAAR, priceSource, SOURCE_LABEL,
   bazaarUrl, marketLowest, bazaarLowest, cheapest, wherePill, syncSettingInputs, itemLink, renderSafe, deferred, restockAlerts, tct */
// Market & trading: item lookup with live listings and price history, a watchlist with
// price alerts, a category deal scanner, a trade calculator and the points market.

const histCache = new Map(); // id -> { at, data }
async function getHistory(id) {
  const c = histCache.get(id);
  if (c && Date.now() - c.at < 120000) return c.data;
  const data = await cmd('market.history', id);
  histCache.set(id, { at: Date.now(), data });
  return data;
}

function findItem(text) {
  text = String(text || '').trim().toLowerCase();
  if (!text) return 0;
  if (/^\d+$/.test(text) && CATALOG.items[text]) return Number(text);
  if (CATALOG.byName[text]) return CATALOG.byName[text];
  const hit = Object.entries(CATALOG.byName).find(([n]) => n.includes(text));
  return hit ? hit[1] : 0;
}

function itemDatalist() {
  if ($('#item-names')) return;
  const dl = document.createElement('datalist');
  dl.id = 'item-names';
  for (const it of Object.values(CATALOG.items)) if (it[4]) {
    const o = document.createElement('option');
    o.value = it[0];
    dl.appendChild(o);
  }
  document.body.appendChild(dl);
}

// Listing stats for one item: lowest, spread vs market value, depth near the lowest price.
function listingStats(id) {
  const l = (S.features.market && S.features.market.live[id]) || null;
  const mv = itemMV(id);
  if (!l || !l.listings) return { l, mv };
  const lowest = l.lowest || 0;
  const depth5 = l.listings.filter(x => x.price <= lowest * 1.05).reduce((s, x) => s + x.amount, 0);
  const underMv = l.listings.filter(x => mv && x.price < mv);
  return {
    l, mv, lowest, depth5,
    vsMv: mv && lowest ? lowest / mv - 1 : null,
    underQty: underMv.reduce((s, x) => s + x.amount, 0),
    underGain: underMv.reduce((s, x) => s + (mv - x.price) * x.amount, 0),
  };
}

function renderMarket() {
  const el = panel('market');
  if (!el.classList.contains('active')) return;
  const m = S.features.market;
  if (!S.api.hasKey) { el.innerHTML = '<div class="empty">Add an API key in Settings to load market data.</div>'; return; }
  if (!m || !m.catalogAt) { el.innerHTML = '<div class="empty">Loading the item list from Torn…</div>'; return; }
  loadCatalog().then(() => {
    itemDatalist();
    const sub = navView('market');
    const p = m.points;
    const bz = S.features.bazaar || {};
    el.innerHTML = `
      ${navSubnav('market', 'msub', '', { watch: `Watchlist (${m.watch.length})` })}
      <div class="toolbar">
        <label>Prices from <select data-set="market.priceSource"><option value="both">Market + bazaars</option><option value="market">Item market</option><option value="bazaar">Bazaars</option></select></label>
        <span class="muted small">${!bz.enabled ? 'Bazaar prices are off (Settings).' : bz.error ? `<span class="neg">${esc(bz.error)}</span>` : bz.summaryAt ? `Bazaar prices from Weav3r, ${ago(bz.summaryAt)}` : 'Loading bazaar prices…'}</span>
        ${bz.enabled ? '<a data-cmd="bazaar.refresh">refresh bazaars</a>' : ''}
      </div>
      <div class="grid3" style="margin-bottom:8px">
        <div class="stat"><div class="k">Points (lowest)</div><div class="v">${p && p.lowest ? money(p.lowest) : '…'}</div></div>
        <div class="stat"><div class="k">Cheapest 5 listings</div><div class="v small">${p && p.listings ? p.listings.map(x => `${money(x.cost)}×${num(x.quantity)}`).join(' · ') || '–' : '…'}</div></div>
        <div class="stat"><div class="k">Item list</div><div class="v small">${num(m.catalogCount)} items · ${ago(m.catalogAt)} <a data-cmd="market.points.refresh">refresh points</a></div></div>
      </div>
      <div id="market-body"></div>`;
    const body = $('#market-body');
    if (sub === 'lookup') renderLookup(body);
    else if (sub === 'watch') renderWatch(body);
    else if (sub === 'deals') renderDeals(body);
    else renderTrade(body);
    syncSettingInputs();
  });
}

// ---- Lookup ----
function renderLookup(body) {
  const id = prefs.get('market.item', 0);
  body.innerHTML = `
    <form class="keyrow" data-mform="lookup"><input list="item-names" name="q" placeholder="Item name or ID" value="${id ? esc(itemName(id)) : ''}" spellcheck="false"><button class="primary">Look up</button></form>
    <div id="lookup-out" style="margin-top:8px"></div>`;
  if (!id) { $('#lookup-out').innerHTML = '<div class="empty">Search any tradable item.</div>'; return; }
  renderItemDetail($('#lookup-out'), id);
}

// One item's prices side by side: item market listings and bazaar listings (each bazaar
// links to that seller's bazaar), plus value, trends, Torn shops and price history. Used by
// Item lookup and by the item pop-up that opens when you click an item name anywhere.
function renderItemDetail(out, id) {
  const it = CATALOG.items[id];
  const st = listingStats(id);
  const src = priceSource();
  const m = S.features.market || {};
  const pending = (m.pending || []).includes(id);
  const bz = S.features.bazaar || {};
  const bl = bz.listings && bz.listings[id];
  const bPending = (bz.pending || []).includes(id);
  const bsum = BAZAAR.items[id];
  const best = cheapest(id);
  const shops = (it && it[5]) || [];
  const vs = p => (st.mv && p ? p / st.mv - 1 : null);
  const vsCell = p => `<td class="num ${signClass(-(vs(p) || 0))}">${pct(vs(p))}</td>`;
  const bazaarLow = bl && bl.listings.length ? bl.listings[0].price : bsum && bsum[0] ? bsum[0] : 0;
  out.innerHTML = `
    <div class="row between wrap"><div><b style="font-size:15px">${esc(it ? it[0] : `Item ${id}`)}</b> <span class="muted">${esc(it ? it[1] : '')} · ID ${id}</span></div>
      <span class="row"><button data-mrefresh="${id}" ${pending || bPending ? 'disabled' : ''}>${pending || bPending ? 'Checking…' : 'Refresh prices'}</button><button data-mwatch="${id}">Watch</button><button data-mtrade="${id}">Add to trade</button>${link(marketUrl(id), 'Open item market')}</span></div>
    <div class="grid4" style="margin:8px 0">
      <div class="stat"><div class="k">Market value</div><div class="v">${money(st.mv)}</div><div class="small muted" title="Median of each day's cheapest bazaar price, last 90 days">${BAZAAR.typ[id] ? `typical ${money(BAZAAR.typ[id][0])} · ${BAZAAR.typ[id][1]} d` : ''}</div></div>
      <div class="stat"><div class="k">Cheapest (${esc(SOURCE_LABEL[src].toLowerCase())})</div><div class="v">${best.price ? money(best.price) : '…'}</div><div class="small">${wherePill(best.where)} <span class="${signClass(-(vs(best.price) || 0))}">${pct(vs(best.price))}</span></div></div>
      <div class="stat"><div class="k">Item market lowest</div><div class="v">${st.lowest ? money(st.lowest) : pending ? '…' : '–'}</div><div class="small muted">${st.l && st.l.average ? `avg sold ${money(st.l.average, true)}` : ''}</div></div>
      <div class="stat"><div class="k">Bazaar lowest</div><div class="v">${bz.enabled ? (bazaarLow ? money(bazaarLow) : bPending ? '…' : '–') : '<span class="muted small">off</span>'}</div><div class="small muted">${bz.enabled && bsum ? `${num(bsum[2])} bazaars · avg ${money(bsum[1], true)}` : ''}</div></div>
      <div class="stat"><div class="k">Market: within 5% of lowest</div><div class="v">${st.l ? num(st.depth5) : '–'}</div></div>
      <div class="stat"><div class="k">Market: listed under value</div><div class="v">${st.l ? num(st.underQty) : '–'}</div></div>
      <div class="stat"><div class="k">In circulation</div><div class="v">${it ? num(it[3]) : '–'}</div></div>
      <div class="stat"><div class="k">Value trend 1d / 7d</div><div class="v" data-trend>…</div></div>
      ${sellTile(id)}
    </div>
    <div class="cols2">
      <div><div class="chart-title">Item market listings</div>
        ${st.l && st.l.listings.length ? `<div class="list-scroll"><table class="data"><tr><th class="num">Price</th><th class="num">Qty</th><th class="num">vs value</th></tr>
          ${st.l.listings.map(x => `<tr><td class="num">${money(x.price)}</td><td class="num">${num(x.amount)}</td>${vsCell(x.price)}</tr>`).join('')}</table></div>
          <div class="note">Checked ${ago(st.l.fetchedAt)} · ${link(marketUrl(id), 'Buy on the item market')}</div>` : `<div class="muted small">${pending ? 'Loading…' : 'No item market listings.'}</div>`}</div>
      <div><div class="chart-title">Bazaar listings</div>
        ${!bz.enabled ? '<div class="muted small">Bazaar prices are off (Settings).</div>'
          : bl && bl.listings.length ? `<div class="list-scroll"><table class="data"><tr><th>Bazaar</th><th class="num">Price</th><th class="num">Qty</th><th class="num">vs value</th><th class="num">Seen</th></tr>
          ${bl.listings.map(x => `<tr><td>${link(bazaarUrl(x.player), esc(x.name || `#${x.player}`))}</td><td class="num">${money(x.price)}</td><td class="num">${num(x.quantity)}</td>${vsCell(x.price)}<td class="num muted small">${x.checked ? fmtAgo(x.checked) : '–'}</td></tr>`).join('')}</table></div>
          <div class="note">Cheapest ${bl.listings.length} of ${num(bl.total)} bazaars · ${ago(bl.fetchedAt)}</div>`
          : `<div class="muted small">${bPending ? 'Loading…' : bl && bl.error ? esc(bl.error) : 'No bazaars are listing it.'}</div>`}</div>
    </div>
    ${abroadStockHtml(id)}
    ${shops.length ? `<div class="chart-title">Torn shops</div><table class="data"><tr><th>Where</th><th class="num">Buy</th><th class="num">Sell to shop</th></tr>
      ${shops.map(s => `<tr><td>${esc(s[1])}, ${esc(s[0])}</td><td class="num">${s[2] ? money(s[2]) : '–'}</td><td class="num">${s[3] ? money(s[3]) : '–'}</td></tr>`).join('')}</table>` : ''}
    <div class="chart-title">Price history</div><div data-chart></div>`;
  // Typing in the selling tile only redraws the tile's figures, so the field keeps focus.
  out.oninput = e => {
    const tile = e.target.closest('[data-sell]');
    if (!tile) return;
    const f = tile.querySelector.bind(tile);
    const all = prefs.get('market.sell', {});
    const cost = Number(f('[data-sellcost]').value) || 0;
    const qty = Math.max(1, Math.floor(Number(f('[data-sellqty]').value) || 1));
    if (cost || qty > 1) all[id] = { cost, qty }; else delete all[id];
    prefs.set('market.sell', all);
    prefs.set('market.sellAnon', f('[data-sellanon]').checked);
    f('[data-sellout]').innerHTML = sellBody(id);
  };
  if (!st.l && !pending) cmd('market.live', [id]);
  if (bz.enabled && !bl && !bPending) cmd('bazaar.listings', [id]);
  getHistory(id).then(h => {
    const c = out.querySelector('[data-chart]');
    const series = [
      { name: 'Market value', points: h.mv },
      { name: 'Item market lowest', points: h.low, color: CHART_COLORS[1] },
    ];
    if (bz.enabled) series.push({ name: 'Bazaar lowest', points: h.baz || [], color: CHART_COLORS[2] });
    if (h.day && h.day.length) series.push({ name: 'Bazaar daily median', points: h.day, color: '#9b7bd4' });
    if (c) lineChart(c, { series, yFmt: v => money(v, true), tipFmt: v => money(v), empty: 'No history yet.' });
  });
  cmd('market.trends', [id]).then(t => {
    const e = out.querySelector('[data-trend]');
    if (e) e.innerHTML = t[id] ? `<span class="${signClass(t[id].d1)}">${pct(t[id].d1)}</span> / <span class="${signClass(t[id].d7)}">${pct(t[id].d7)}</span>` : '<span class="muted small">building…</span>';
  });
}

// ---- Selling profit ----
// Sales fees from the Torn wiki (checked 2026-11-23): the item market takes a 5% sales tax
// from the seller since 2025-06-22 (10% for an anonymous listing), deducted at the sale
// (wiki.torn.com/wiki/Item_Market); bazaar sales pay no sales fee (wiki.torn.com/wiki/Bazaar).
const MARKET_FEE = 0.05;
const MARKET_FEE_ANON = 0.10;

// What one unit nets in each place at today's prices: list $1 under the cheapest listing
// (or at market value when nobody lists it), minus the market's fee; shops pay their price.
function sellOptions(id, anon = prefs.get('market.sellAnon', false)) {
  const mv = itemMV(id);
  const ml = marketLowest(id);
  const bl = bazaarLowest(id);
  const bzOn = !!(S.features.bazaar || {}).enabled;
  const shops = ((CATALOG.items[id] || [])[5] || []).filter(s => s[3] > 0);
  const shop = shops.sort((a, b) => b[3] - a[3])[0];
  const fee = anon ? MARKET_FEE_ANON : MARKET_FEE;
  const opts = [];
  const mList = ml ? Math.max(1, ml.price - 1) : mv;
  if (mList) opts.push({ key: 'market', name: anon ? 'Item market (anonymous)' : 'Item market', list: mList, basis: ml ? `$1 under the lowest (${money(ml.price)})` : 'no listings, at market value', fee, feeAmt: Math.round(mList * fee), net: mList - Math.round(mList * fee), at: ml && ml.at });
  const bList = bl ? Math.max(1, bl.price - 1) : mv;
  if (bList) opts.push({ key: 'bazaar', name: 'Your bazaar', list: bList, basis: bl ? `$1 under the cheapest bazaar (${money(bl.price)})` : bzOn ? 'no bazaars list it, at market value' : 'bazaar prices off, at market value', fee: 0, feeAmt: 0, net: bList, at: bl && bl.at });
  if (shop) opts.push({ key: 'shop', name: 'Sell to a Torn shop', list: shop[3], basis: `${shop[1]}, ${shop[0]} · instant`, fee: 0, feeAmt: 0, net: shop[3] });
  const top = Math.max(0, ...opts.map(o => o.net));
  for (const o of opts) o.best = o.net === top;
  return { opts, top, mv, ml, bl, fee };
}

// Buying the cheapest listing and reselling it elsewhere, when that pays after fees.
function flipIdea(id, so) {
  const l = S.features.market && S.features.market.live[id];
  const bz = S.features.bazaar || {};
  const bzl = bz.listings && bz.listings[id];
  const buys = [];
  if (so.ml) buys.push({ key: 'market', where: 'on the item market', price: so.ml.price, qty: l && l.listings && l.listings[0] ? l.listings[0].amount : 0 });
  if (so.bl) buys.push({ key: 'bazaar', where: 'in a bazaar', price: so.bl.price, qty: bzl && bzl.listings && bzl.listings[0] ? bzl.listings[0].quantity : 0 });
  let best = null;
  for (const b of buys) for (const s of so.opts) {
    if (s.key === b.key) continue; // relisting where you bought just undercuts yourself
    const gain = s.net - b.price;
    if (gain > 0 && (!best || gain > best.gain)) best = { b, s, gain };
  }
  return best;
}

function sellBody(id) {
  const so = sellOptions(id);
  if (!so.opts.length) return '<div class="muted small">No prices to work from yet.</div>';
  const mine = prefs.get('market.sell', {})[id] || {};
  const cost = mine.cost || 0;
  const qty = mine.qty || 1;
  const bests = so.opts.filter(o => o.best);
  const cell = o => {
    const profit = cost ? o.net - cost : null;
    return `<div class="sell-opt${o.best ? ' best' : ''}">
      <div class="row between"><b>${esc(o.name)}</b>${o.best ? `<span class="pill ok">${bests.length > 1 ? 'tied best' : 'best'}</span>` : ''}</div>
      <div class="small muted">${o.key === 'shop' ? 'Pays' : 'List at'} ${money(o.list)} · ${esc(o.basis)}</div>
      ${o.fee ? `<div class="small">Fee ${Math.round(o.fee * 100)}%: <span class="neg">−${money(o.feeAmt)}</span></div>` : `<div class="small muted">${o.key === 'shop' ? 'No fee, sells now' : 'No sales fee'}</div>`}
      <div>You get <b>${money(o.net)}</b>${qty > 1 ? ` <span class="small muted">· ×${num(qty)} = ${money(o.net * qty)}</span>` : ''}</div>
      ${cost ? `<div class="${signClass(profit)}"><b>${profit >= 0 ? '+' : ''}${money(profit)}</b> each <span class="small">(${pct(profit / cost)})</span>${qty > 1 ? ` <span class="small">· ${profit >= 0 ? '+' : ''}${money(profit * qty)} total</span>` : ''}</div>`
        : so.mv ? `<div class="small muted">${pct(o.net / so.mv - 1)} vs market value</div>` : ''}
    </div>`;
  };
  const flip = flipIdea(id, so);
  const others = so.opts.filter(o => !o.best);
  const lead = others.length ? so.top - Math.max(...others.map(o => o.net)) : 0;
  const verdict = bests.length > 1 ? `${bests.map(o => esc(o.name)).join(' and ')} net the same. `
    : others.length ? `${esc(bests[0].name)} nets ${money(lead)} more per unit than the next best. ` : '';
  return `<div class="sell-grid">${so.opts.map(cell).join('')}</div>
    <div class="note" style="margin-top:4px">${verdict}${flip ? `<span class="pos">Flip: buy${flip.b.qty ? ` up to ${num(flip.b.qty)}` : ''} at ${money(flip.b.price)} ${flip.b.where}, then ${flip.s.key === 'shop' ? 'sell to the shop' : `list in ${flip.s.key === 'bazaar' ? 'your bazaar' : 'the item market'} at ${money(flip.s.list)}`} → +${money(flip.gain)} each${flip.s.fee ? ' after the fee' : ''}.</span> ` : ''}Market fee ${Math.round(MARKET_FEE * 100)}% (${Math.round(MARKET_FEE_ANON * 100)}% anonymous), bazaars none.</div>`;
}

function sellTile(id) {
  const mine = prefs.get('market.sell', {})[id] || {};
  return `<div class="stat sell-tile" data-sell="${id}">
    <div class="row between wrap"><div class="k">Selling profit at current prices</div>
      <span class="row wrap small">
        <label>Paid each $<input type="number" min="0" step="1" style="width:100px" value="${mine.cost || ''}" placeholder="optional" data-sellcost></label>
        <label>Qty <input type="number" min="1" step="1" style="width:64px" value="${mine.qty || 1}" data-sellqty></label>
        <label><input type="checkbox" data-sellanon ${prefs.get('market.sellAnon', false) ? 'checked' : ''}> Anonymous listing</label>
      </span></div>
    <div data-sellout>${sellBody(id)}</div>
  </div>`;
}

// ---- Abroad stock of one item (YATA readings via Travel) ----
function abroadStockHtml(id) {
  const T = S.features.travel;
  const rows = [];
  for (const c of (T && T.countries) || []) {
    const i = c.items.find(x => x.id === id);
    if (i && i.cost) rows.push({ c, i });
  }
  if (!rows.length) return '';
  const now = Date.now();
  return `<div class="chart-title">Abroad stock</div>
    <table class="data abroad-stock"><tr><th>Country</th><th class="num">In stock</th><th class="num">Shop price</th><th>Next restock (TCT)</th><th>Alerts</th></tr>
    ${rows.map(({ c, i }) => {
      const st = i.stats || {};
      const next = (st.next || []).find(t => t > now - 60000);
      return `<tr><td>${esc(c.name)}</td><td class="num">${num(i.quantity)}<div class="muted small">${fmtAgo(c.update)}</div></td><td class="num">${money(i.cost)}</td>
        <td>${next ? `~${tct(next)}${st.cadence ? ` <span class="muted small">±${Math.ceil(st.cadence.uncertainty / 60000)} min, ${esc(st.cadence.confidence)}</span>` : ''}` : '<span class="muted small">not learned yet</span>'}</td>
        <td>${restockAlerts(`${c.code}:${id}`, `${i.name} in ${c.name}`)}</td></tr>`;
    }).join('')}</table>`;
}

// ---- Item pop-up ----
// Opens over whatever panel you are on, so you keep your place in the planner or deal list.
let modalItem = 0;
let modalSig = '';
function itemModalSig(id) {
  const l = S.features.market && S.features.market.live[id];
  const bz = S.features.bazaar || {};
  const b = bz.listings && bz.listings[id];
  return [l && l.fetchedAt, (S.features.market.pending || []).includes(id), b && b.fetchedAt, (bz.pending || []).includes(id), bz.enabled, priceSource()].join('|');
}
async function openItem(id) {
  id = Number(id);
  if (!id) return;
  await loadCatalog();
  modalItem = id;
  modalSig = '';
  $('#item-modal').hidden = false;
  renderItemModal(true);
  $('#item-modal .modal-card').scrollTop = 0;
}
function closeItem() {
  modalItem = 0;
  $('#item-modal').hidden = true;
  $('#item-modal-body').innerHTML = '';
}
// Redraws only when this item's prices changed, so the chart doesn't flicker on unrelated updates.
function renderItemModal(force = false) {
  if (!modalItem) return;
  const sig = itemModalSig(modalItem);
  if (!force && sig === modalSig) return;
  // Wait while a field in the pop-up (selling tile) has focus; redraws once you leave it.
  const a = document.activeElement;
  if (!force && a && a.tagName === 'INPUT' && a.type !== 'checkbox' && $('#item-modal').contains(a)) { deferred.add(renderItemModal); return; }
  modalSig = sig;
  renderItemDetail($('#item-modal-body'), modalItem);
}

// Buttons inside an item view (Market tab or pop-up).
function itemButton(t) {
  const d = t.dataset;
  if (d.mrefresh) {
    const id = Number(d.mrefresh);
    const jobs = [cmd('market.live', [id])];
    if ((S.features.bazaar || {}).enabled) jobs.push(cmd('bazaar.listings', [id]));
    t.textContent = 'Checking…';
    t.disabled = true;
    // Prices checked in the last minute or two aren't fetched again (keeps request use low).
    Promise.all(jobs).then(rs => {
      if (rs.some(r => r && r.queued)) return;
      t.textContent = 'Up to date';
      setTimeout(() => { t.textContent = 'Refresh prices'; t.disabled = false; }, 1500);
    }).catch(() => { t.textContent = 'Refresh prices'; t.disabled = false; });
  } else if (d.mwatch) { cmd('market.watch.add', Number(d.mwatch), 0); t.textContent = 'Watching'; t.disabled = true; }
  else if (d.mtrade) { const rows = tradeRows(); const id = Number(d.mtrade); const ex = rows.find(r => r.id === id); if (ex) ex.qty++; else rows.push({ id, qty: 1 }); prefs.set('market.trade', rows); t.textContent = 'Added'; }
  else return false;
  return true;
}
function initItemModal() {
  const m = $('#item-modal');
  m.addEventListener('click', e => {
    if (e.target === m || e.target.closest('[data-item-close]')) return closeItem();
    const t = e.target.closest('[data-mrefresh],[data-mwatch],[data-mtrade]');
    if (t && itemButton(t) && t.dataset.mtrade) renderSafe('market', renderMarket);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalItem) closeItem(); });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-item]');
    if (a) { e.preventDefault(); openItem(a.dataset.item); }
  });
}

// ---- Watchlist ----
function renderWatch(body) {
  const m = S.features.market;
  const src = priceSource();
  const rows = m.watch.map(w => ({ w, st: listingStats(w.id), best: cheapest(w.id), ml: marketLowest(w.id), bl: bazaarLowest(w.id) }));
  body.innerHTML = `
    <div class="toolbar"><label>Check item market every <select data-set="market.watchInterval" data-num>${[60, 120, 300, 600, 1800].map(v => `<option value="${v}">${v < 120 ? '1 min' : `${v / 60} min`}</option>`).join('')}</select></label>
      <span class="muted small">Alerts use the cheapest price from <b>${esc(SOURCE_LABEL[src].toLowerCase())}</b>. Item market checks use one Torn request per item; bazaar prices come from Weav3r every 10 min (no Torn requests).</span></div>
    ${rows.length ? `<div class="table-wrap"><table class="data">
      <tr><th>Item</th><th class="num">Cheapest</th><th class="num">Item market</th><th class="num">Bazaar</th><th class="num">Value</th><th class="num">vs value</th><th class="num">24h low / high</th><th class="num">Alert at or below</th><th></th></tr>
      ${rows.map(({ w, st, best, ml, bl }) => `<tr>
        <td>${itemLink(w.id, esc(itemName(w.id)))}</td>
        <td class="num ${w.below && best.price && best.price <= w.below ? 'pos' : ''}"><b>${best.price ? money(best.price) : '…'}</b> ${wherePill(best.where)}</td>
        <td class="num">${ml ? money(ml.price) : '–'}<div class="muted small">${ml ? fmtAgo(ml.at) : ''}</div></td>
        <td class="num">${bl ? money(bl.price) : '–'}<div class="muted small">${bl ? fmtAgo(bl.at) : ''}</div></td>
        <td class="num">${money(st.mv)}</td><td class="num ${signClass(-((best.price && st.mv ? best.price / st.mv - 1 : 0)))}">${best.price && st.mv ? pct(best.price / st.mv - 1) : '–'}</td>
        <td class="num" data-range="${w.id}">…</td>
        <td class="num"><input type="number" min="0" step="1" style="width:110px" value="${w.below || ''}" placeholder="no alert" data-mbelow="${w.id}"></td>
        <td><button class="danger" data-mremove="${w.id}" title="Stop watching">&times;</button></td></tr>`).join('')}
    </table></div>` : '<div class="empty">Nothing watched yet. Look up an item and press Watch.</div>'}`;
  for (const { w } of rows) {
    getHistory(w.id).then(h => {
      const e = $(`[data-range="${w.id}"]`);
      if (!e) return;
      const pts = [...(src !== 'bazaar' ? h.low : []), ...(src !== 'market' ? h.baz || [] : [])];
      const day = pts.filter(p => Date.now() - p[0] < 86400000).map(p => p[1]);
      e.textContent = day.length ? `${money(Math.min(...day), true)} / ${money(Math.max(...day), true)}` : '–';
    });
  }
}

// ---- Deal alerts (features/deals.js) ----
// Rules: any item, one item or a category; thresholds: % under value, price at or below, gain per
// unit, total gain, cheapest N% of recent prices. Every threshold that's filled in must be met.
const DEAL_BLANK = { scope: 'type', item: 0, itemText: '', type: '', minValue: 0, pct: 15, base: 'typ', price: 0, unit: 0, total: 0, hist: 0, days: 14, market: false, every: 10, urgent: false, name: '' };
function dealDraft() {
  if (!S.dealDraft) S.dealDraft = { ...DEAL_BLANK };
  return S.dealDraft;
}
const dealScopeText = r => (r.scope === 'item' ? itemName(r.item) : r.scope === 'type' ? r.type : 'Any item') + (r.scope !== 'item' && r.minValue ? ` worth ${money(r.minValue, true)}+` : '');
function dealRuleText(r) {
  const t = [];
  if (r.pct) t.push(`${r.pct}% under ${r.base === 'mv' ? 'Torn value' : 'typical'}`);
  if (r.price) t.push(`at or below ${money(r.price)}`);
  if (r.unit) t.push(`+${money(r.unit, true)} a unit`);
  if (r.total) t.push(`+${money(r.total, true)} in total`);
  if (r.hist) t.push(`cheapest ${r.hist}% of ${r.days} days`);
  return t.join(' · ');
}

function dealAlertsHtml(types) {
  const D = S.features.deals;
  if (!D) return '';
  const open = prefs.get('market.dealAlertsOpen', true);
  const rules = D.rules || [];
  const on = rules.filter(r => r.on).length;
  const head = `<div class="row between wrap" style="margin:4px 0 6px"><h3 style="margin:0">Deal alerts</h3>${rules.length ? `<span class="muted small" style="margin-left:8px">${on} of ${rules.length} on</span>` : ''}<span style="flex:1"></span>
    <span class="row"><button data-mdealtoggle>${open ? 'Hide' : 'Show'}</button></span></div>`;
  if (!open) return `<div class="card" style="margin-bottom:10px">${head}</div>`;
  const d = dealDraft();
  const editing = S.dealEditing || '';
  const opt = (v, cur, label) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
  const src = priceSource();
  const matchRows = [];
  for (const r of rules) for (const m of ((D.matches || {})[r.id] || []).slice(0, r.scope === 'item' ? 1 : 15)) matchRows.push({ r, m });
  matchRows.sort((a, b) => (b.m.mv ? 1 - b.m.price / b.m.mv : 0) - (a.m.mv ? 1 - a.m.price / a.m.mv : 0));
  const hits = D.hits || [];
  return `<div class="card" style="margin-bottom:10px">${head}
    <div class="note" style="margin-top:0">Every threshold you fill in must be met. Prices from <b>${esc(SOURCE_LABEL[src].toLowerCase())}</b>. Bazaar prices for every item arrive from Weav3r every 10 minutes at no cost; item market prices cost one Torn request per item, so they're only checked for rules that ask. Also runs in the Mentat Deal finder script (Torn PDA).</div>
    ${rules.length ? `<div class="table-wrap"><table class="data">
      <tr><th>On</th><th>Alert</th><th>When</th><th class="num">Matching now</th><th>Item market</th><th></th></tr>
      ${rules.map(r => {
        const st = (D.status || {})[r.id] || {};
        return `<tr><td><input type="checkbox" data-mdealon="${esc(r.id)}" ${r.on ? 'checked' : ''}></td>
          <td>${r.name ? `<b>${esc(r.name)}</b><div class="muted small">${esc(dealScopeText(r))}</div>` : esc(dealScopeText(r))}${r.urgent ? ' <span class="pill warn">urgent</span>' : ''}</td>
          <td class="small">${esc(dealRuleText(r))}</td>
          <td class="num">${r.on ? num(st.matches || 0) : '–'}${r.on && st.waiting ? `<div class="muted small" title="Items whose total gain or price history isn't known yet">${num(st.waiting)} checking</div>` : ''}</td>
          <td class="small">${r.market && r.scope !== 'any' ? `every ${r.every} min${r.scope === 'type' ? ` (top ${D.marketCap || 40})` : ''}` : '<span class="muted">bazaars + recent checks</span>'}</td>
          <td class="row"><button data-mdealedit="${esc(r.id)}">Edit</button><button class="danger" data-mdealrm="${esc(r.id)}" title="Delete this alert">&times;</button></td></tr>`;
      }).join('')}</table></div>` : ''}
    <form class="alert-form" data-mdealform style="margin-top:8px">
      <b>${editing ? 'Edit alert' : 'New alert'}</b>
      <span>for</span>
      <select name="scope">${opt('any', d.scope, 'Any item')}${opt('item', d.scope, 'One item')}${opt('type', d.scope, 'A category')}</select>
      ${d.scope === 'item' ? `<input list="item-names" name="itemText" placeholder="Item name or ID" value="${esc(d.itemText || (d.item ? itemName(d.item) : ''))}" spellcheck="false" style="width:200px">` : ''}
      ${d.scope === 'type' ? `<select name="type">${opt('', d.type, 'Pick a category')}${Object.keys(types).sort().map(t => opt(t, d.type, t)).join('')}</select>` : ''}
      ${d.scope !== 'item' ? `<label title="Skip items worth less than this">worth at least $<input type="number" name="minValue" min="0" step="1000" style="width:100px" value="${d.minValue || ''}" placeholder="any"></label>` : ''}
      <span class="muted small" style="flex-basis:100%">when (leave a box empty to skip it):</span>
      <label><input type="number" name="pct" min="0" max="100" step="0.5" style="width:64px" value="${d.pct || ''}">% under <select name="base" title="Also used for the gain boxes">${opt('typ', d.base || 'typ', 'typical price (90 d)')}${opt('mv', d.base, 'Torn market value')}</select></label>
      <label>price at or below $<input type="number" name="price" min="0" step="1" style="width:110px" value="${d.price || ''}"></label>
      <label>gain a unit $<input type="number" name="unit" min="0" step="1000" style="width:100px" value="${d.unit || ''}"></label>
      <label title="Value − price, over every listing under value">total gain $<input type="number" name="total" min="0" step="10000" style="width:110px" value="${d.total || ''}"></label>
      <label title="Price among the cheapest N% of this item's recorded prices">in the cheapest <select name="hist">${opt(0, d.hist, '–')}${(D.percentiles || []).map(p => opt(p, d.hist, `${p}%`)).join('')}</select> of the last <select name="days">${(D.days || []).map(n => opt(n, d.days, `${n} days`)).join('')}</select></label>
      <span class="muted small" style="flex-basis:100%"></span>
      ${d.scope !== 'any' ? `<label title="Uses one Torn API request per item per check (a category: its ${D.marketCap || 40} most valuable items)"><input type="checkbox" name="market" ${d.market ? 'checked' : ''}> check the item market every <input type="number" name="every" min="2" max="120" style="width:56px" value="${d.every || 10}"> min</label>` : ''}
      <label title="Large popup that stays until dismissed"><input type="checkbox" name="urgent" ${d.urgent ? 'checked' : ''}> urgent</label>
      <input name="name" placeholder="Name (optional)" value="${esc(d.name || '')}" maxlength="60" style="width:160px">
      <button class="primary">${editing ? 'Save' : 'Add alert'}</button>${editing ? '<button type="button" data-mdealcancel>Cancel</button>' : ''}
      <span class="neg small" data-mdealerr>${esc(S.dealError || '')}</span>
    </form>
    ${matchRows.length ? `<div class="chart-title">Matching now</div><div class="table-wrap list-scroll"><table class="data">
      <tr><th>Item</th><th class="num">Price</th><th class="num">Value</th><th class="num">Discount</th><th>Alert</th><th></th></tr>
      ${matchRows.slice(0, 40).map(({ r, m }) => `<tr><td>${itemLink(m.id, esc(itemName(m.id)))}</td><td class="num"><b>${money(m.price)}</b> ${wherePill(m.where)}</td><td class="num">${money(m.mv)}${m.vb === 'mv' ? '<div class="muted small">Torn value</div>' : ''}</td>
        <td class="num pos">${m.mv ? `${((1 - m.price / m.mv) * 100).toFixed(1)}% off` : '–'}${m.cut ? `<div class="muted small">≤ ${money(m.cut, true)} = cheapest ${r.hist}%</div>` : ''}</td>
        <td class="small">${esc(r.name || dealScopeText(r))}</td><td>${m.where === 'bazaar' && m.player ? link(bazaarUrl(m.player), 'Bazaar') : link(marketUrl(m.id), m.where === 'bazaar' ? 'Market' : 'Market')}</td></tr>`).join('')}
    </table></div>` : ''}
    ${hits.length ? `<div class="row between" style="margin-top:8px"><div class="chart-title" style="margin:0">Recent alerts</div><a data-mdealclear>clear</a></div>
      <div class="table-wrap list-scroll"><table class="data"><tr><th>When</th><th>Item</th><th class="num">Price</th><th class="num">Discount</th><th>Alert</th><th></th></tr>
      ${hits.slice(0, 30).map(h => `<tr><td class="muted small">${fmtAgo(h.at)}</td><td>${itemLink(h.id, esc(itemName(h.id)))}</td><td class="num">${money(h.price)} ${wherePill(h.where)}</td>
        <td class="num">${h.mv ? `${((1 - h.price / h.mv) * 100).toFixed(1)}%` : '–'}</td><td class="small">${esc(h.label)}</td>
        <td>${h.where === 'bazaar' && h.player ? link(bazaarUrl(h.player), 'Bazaar') : link(marketUrl(h.id), 'Market')}</td></tr>`).join('')}</table></div>` : ''}
  </div>`;
}

// The form's current values -> the draft (kept across redraws).
function readDealForm(form) {
  const d = dealDraft();
  const f = n => form.elements.namedItem(n);
  d.scope = f('scope') ? f('scope').value : d.scope;
  if (f('itemText')) { d.itemText = f('itemText').value; d.item = findItem(d.itemText); }
  if (f('type')) d.type = f('type').value;
  if (f('minValue')) d.minValue = Number(f('minValue').value) || 0;
  for (const k of ['pct', 'price', 'unit', 'total', 'hist', 'days', 'every']) if (f(k)) d[k] = Number(f(k).value) || 0;
  if (f('base')) d.base = f('base').value === 'mv' ? 'mv' : 'typ';
  if (f('market')) d.market = f('market').checked;
  d.urgent = f('urgent').checked;
  d.name = f('name').value;
  return d;
}

// ---- Deal finder ----
// Item descriptions (Torn's item list), loaded the first time one is opened.
const DEAL_INFO = { open: new Set(), text: null, ready: false, at: 0, busy: false };
function loadItemText() {
  const at = S.features.market ? S.features.market.catalogAt : 0;
  if (DEAL_INFO.busy || (DEAL_INFO.text && DEAL_INFO.at === at)) return;
  DEAL_INFO.busy = true;
  Promise.resolve(cmd('market.itemText')).then(r => { DEAL_INFO.text = (r && r.text) || {}; DEAL_INFO.ready = !!(r && r.fetchedAt); DEAL_INFO.at = at; })
    .catch(() => { DEAL_INFO.text = DEAL_INFO.text || {}; })
    .finally(() => { DEAL_INFO.busy = false; renderMarket(); });
}
// The wiki's search jumps straight to a page titled like the item, else lists matches.
const wikiUrl = id => `https://wiki.torn.com/wiki/Special:Search?search=${encodeURIComponent(itemName(id))}&go=Go`;
function itemTextHtml(id) {
  const wiki = link(wikiUrl(id), 'Wiki');
  if (!DEAL_INFO.text) return `<span class="muted">Loading…</span> · ${wiki}`;
  const [desc, effect, req] = DEAL_INFO.text[id] || [];
  const parts = [desc && esc(desc), effect && `<b>Effect:</b> ${esc(effect)}`, req && `<b>Requires:</b> ${esc(req)}`].filter(Boolean);
  return `${parts.length ? parts.join('<br>') : `<span class="muted">${DEAL_INFO.ready ? 'No description.' : 'Loading…'}</span>`}<div style="margin-top:3px">${wiki}</div>`;
}

// Categories picked for the list and the item market scan; [] = all. Older single pick: market.scanType.
let DEAL_CAT_OPEN = false;
function dealCats(types) {
  let c = prefs.get('market.scanTypes', null);
  if (!Array.isArray(c)) { const one = prefs.get('market.scanType', '*'); c = one && one !== '*' ? [one] : []; }
  return (types ? c.filter(t => types[t]) : c).slice().sort();
}

function renderDeals(body) {
  if (DEAL_INFO.open.size) loadItemText(); // again after the item list is refreshed
  const m = S.features.market;
  const types = {};
  for (const it of Object.values(CATALOG.items)) if (it[4] && it[2] > 0) types[it[1]] = (types[it[1]] || 0) + 1;
  const scan = m.scan;
  const minDisc = prefs.get('market.minDiscount', 5);
  const minValue = prefs.get('market.scanMin', 0);
  const sortBy = prefs.get('market.dealSort', 'disc');
  const basis = prefs.get('market.valueBasis', 'typ');
  const cats = dealCats(types);
  const inCat = t => !cats.length || cats.includes(t);
  const typeLabel = t => (t === '*' || (Array.isArray(t) && !t.length) ? 'All categories' : Array.isArray(t) ? t.join(', ') : t);
  // Requests the scan can realistically use: most of the per-minute budget, not all of it.
  const perMin = Math.max(5, Math.round((S.api.maxPerMinute || 40) * 0.8));

  // How many items a scan would cover with the current choices (shown before starting).
  const count = Object.values(CATALOG.items).filter(it => it[4] && it[2] > 0 && it[2] >= minValue && inCat(it[1])).length;

  const src = priceSource();
  const bz = S.features.bazaar || {};
  const useMarket = src !== 'bazaar';
  const useBazaar = src !== 'market' && bz.enabled && !!BAZAAR.fetchedAt;
  const inScope = id => {
    const it = CATALOG.items[id];
    return it && it[4] && it[2] > 0 && it[2] >= minValue && inCat(it[1]);
  };

  // Candidates: every in-scope item with a bazaar price (instant), plus scanned items.
  const ids = new Set();
  if (useBazaar) for (const id of Object.keys(BAZAAR.items)) if (inScope(id)) ids.add(Number(id));
  if (useMarket && scan) for (const id of scan.ids) ids.add(id);
  const rows = [];
  for (const id of ids) {
    const [mv, vb] = dealValue(id, basis);
    const ml = useMarket ? marketLowest(id) : null;
    const bl = useBazaar ? bazaarLowest(id) : null;
    const best = ml && (!bl || ml.price <= bl.price) ? { ...ml, where: 'market' } : bl ? { ...bl, where: 'bazaar' } : null;
    if (!best || !mv) continue;
    // Quantity and total gain are known from item market listings, or from bazaar listings
    // once they're loaded for that item; otherwise only the gain on one unit is known.
    let underQty = null, underGain = null;
    const st = listingStats(id);
    const bzl = bz.listings && bz.listings[id];
    if (best.where === 'market' && st.l) { underQty = st.underQty; underGain = st.underGain; }
    else if (best.where === 'bazaar' && bzl && bzl.listings.length) {
      const u = bzl.listings.filter(x => x.price < mv);
      underQty = u.reduce((s, x) => s + x.quantity, 0);
      underGain = u.reduce((s, x) => s + (mv - x.price) * x.quantity, 0);
    }
    rows.push({ id, mv, vb, ml, bl, best, disc: 1 - best.price / mv, underQty, underGain, perUnit: mv - best.price, bazaars: BAZAAR.items[id] ? BAZAAR.items[id][2] : 0 });
  }
  const gainOf = r => (r.underGain !== null ? r.underGain : r.perUnit);
  rows.sort(sortBy === 'gain' ? (a, b) => gainOf(b) - gainOf(a) : (a, b) => b.disc - a.disc);
  const shown = rows.filter(r => r.disc * 100 >= minDisc);
  const all = cats.length !== 1;
  const knownGain = shown.reduce((s, r) => s + (r.underGain || 0), 0);
  const byType = {};
  for (const r of shown) { const t = itemType(r.id); byType[t] = (byType[t] || 0) + 1; }
  const byWhere = { market: shown.filter(r => r.best.where === 'market').length, bazaar: shown.filter(r => r.best.where === 'bazaar').length };
  const done = scan ? scan.ids.length - scan.left : 0;
  const cols = 8 + (all ? 1 : 0) + (src === 'both' ? 2 : 0);
  const needDetail = shown.filter(r => r.best.where === 'bazaar' && r.underGain === null).slice(0, 6).map(r => r.id);

  body.innerHTML = `${dealAlertsHtml(types)}
    <div class="toolbar">
      <details class="cat-pick" ${DEAL_CAT_OPEN ? 'open' : ''}><summary>${esc(cats.length > 2 ? `${cats.length} categories` : typeLabel(cats))}</summary>
        <div class="cat-list">
          <label><input type="checkbox" data-mcat="*" ${cats.length ? '' : 'checked'}> All categories (${Object.values(types).reduce((a, b) => a + b, 0)})</label>
          ${Object.keys(types).sort().map(t => `<label><input type="checkbox" data-mcat="${esc(t)}" ${cats.includes(t) ? 'checked' : ''}> ${esc(t)} (${types[t]})</label>`).join('')}
        </div></details>
      <label title="Skip items worth less than this">Items worth at least $<input type="number" min="0" step="1000" style="width:100px" value="${minValue}" data-mpref="scanMin"></label>
      ${useMarket ? (scan && scan.left ? '<button data-mscan="stop">Stop item market scan</button>' : `<button class="primary" data-mscan="start">Scan item market (${count} items)</button><span class="muted small">≈ ${Math.max(1, Math.ceil(count / perMin))} min at ~${perMin} requests/min</span>`) : ''}
    </div>
    <div class="toolbar">
      <label>Show discounts of at least <input type="number" min="0" max="100" style="width:60px" value="${minDisc}" data-mpref="minDiscount">%</label>
      <label title="Typical: the median of each day's cheapest bazaar price over 90 days (Torn's value until an item has 5 days)">Value <select data-mpref="valueBasis"><option value="typ" ${basis !== 'mv' ? 'selected' : ''}>Typical price (90 d)</option><option value="mv" ${basis === 'mv' ? 'selected' : ''}>Torn market value</option></select></label>
      <label>Sort by <select data-mpref="dealSort"><option value="disc" ${sortBy === 'disc' ? 'selected' : ''}>Discount %</option><option value="gain" ${sortBy === 'gain' ? 'selected' : ''}>Gain $</option></select></label>
      ${needDetail.length ? `<button data-mbzload="${needDetail.join(',')}" title="Quantity and total gain for the top deals">Load bazaar details (${needDetail.length})</button>` : ''}
    </div>
    <div class="note" style="margin-top:0">${useBazaar ? `Bazaars: ${num(Object.keys(BAZAAR.items).length)} items priced instantly (Weav3r, ${fmtAgo(BAZAAR.fetchedAt)}).` : src !== 'market' ? 'Bazaar prices are loading or turned off.' : ''}
      ${useMarket ? (scan ? ` Item market: ${num(done)} / ${num(scan.ids.length)} ${esc(typeLabel(scan.type))} checked${scan.left ? `, ~${Math.ceil(scan.left / perMin)} min left` : ''}.` : ' Item market: not scanned yet (uses Torn requests).') : ''}</div>
    <div class="grid4" style="margin-bottom:8px">
      <div class="stat"><div class="k">Deals found</div><div class="v">${num(shown.length)}</div><div class="small muted">${src === 'both' ? `${byWhere.bazaar} bazaar · ${byWhere.market} market` : ''}</div></div>
      <div class="stat"><div class="k">Known total gain</div><div class="v pos">${money(knownGain, true)}</div><div class="small muted">where quantities are known</div></div>
      <div class="stat"><div class="k">Best discount</div><div class="v">${shown[0] ? `${(Math.max(...shown.map(r => r.disc)) * 100).toFixed(1)}% off` : '–'}</div></div>
      <div class="stat"><div class="k">Prices from</div><div class="v small">${esc(SOURCE_LABEL[src])}</div></div>
    </div>
    ${all && shown.length ? `<div class="note" style="margin-top:0">Deals by category: ${Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([t, n]) => `${esc(t)} ${n}`).join(' · ')}</div>` : ''}
    ${ids.size ? `<div class="table-wrap"><table class="data">
      <tr><th>Item</th>${all ? '<th>Type</th>' : ''}<th class="num">Cheapest</th><th class="num">Value</th><th class="num">Discount</th>${src === 'both' ? '<th class="num">Item market</th><th class="num">Bazaar</th>' : ''}<th class="num">Qty under value</th><th class="num">Gain</th><th class="num">Checked</th><th></th></tr>
      ${shown.slice(0, 300).map(r => `<tr><td class="item-cell">${itemIcon(r.id)}${itemLink(r.id, esc(itemName(r.id)))}</td>${all ? `<td class="muted">${esc(itemType(r.id))}</td>` : ''}
        <td class="num"><b>${money(r.best.price)}</b> ${wherePill(r.best.where)}</td><td class="num">${money(r.mv)}${r.vb === 'mv' && basis !== 'mv' ? '<div class="muted small" title="Under 5 days of bazaar prices">Torn value</div>' : ''}</td>
        <td class="num pos"><b>${(r.disc * 100).toFixed(1)}% off</b></td>
        ${src === 'both' ? `<td class="num">${r.ml ? money(r.ml.price) : '–'}</td><td class="num">${r.bl ? money(r.bl.price) : '–'}${r.bazaars ? `<div class="muted small">${r.bazaars} bazaars</div>` : ''}</td>` : ''}
        <td class="num">${r.underQty !== null ? num(r.underQty) : '–'}</td>
        <td class="num">${r.underGain !== null ? money(r.underGain, true) : `${money(r.perUnit, true)}<div class="muted small">per unit</div>`}</td>
        <td class="num muted small">${fmtAgo(r.best.at)}</td>
        <td class="row">${r.best.where === 'bazaar' && r.best.player ? link(bazaarUrl(r.best.player), 'Bazaar') : link(marketUrl(r.id), 'Market')}<button class="icon-btn" data-mdealinfo="${r.id}" title="Description"${DEAL_INFO.open.has(r.id) ? ' style="color:var(--text)"' : ''}>&#9432;</button><button class="icon-btn" data-mdealfor="${r.id}" title="Make a deal alert for this item">&#128276;</button></td></tr>${DEAL_INFO.open.has(r.id) ? `<tr class="deal-info"><td colspan="${cols}">${itemTextHtml(r.id)}</td></tr>` : ''}`).join('') || `<tr><td colspan="12" class="muted">No prices at ≥ ${minDisc}% under value${scan && scan.left ? ' yet' : ''}.</td></tr>`}
    </table></div>
    <div class="note">"Gain" = (value − price) × quantity for every listing under value; "per unit" when only the cheapest price is known.</div>`
    : `<div class="empty">${src === 'market' ? 'Scan the item market for listings under value. Each item uses one Torn API request.' : 'Waiting for bazaar prices from Weav3r…'}</div>`}`;
}

// ---- Trade calculator ----
function tradeRows() {
  return prefs.get('market.trade', []);
}
function renderTrade(body) {
  const rows = tradeRows();
  const payout = (S.settings.market && S.settings.market.payoutPct) || 95;
  let mvTotal = 0, lowTotal = 0, lowKnown = true;
  const lines = rows.map(r => {
    const st = listingStats(r.id);
    const best = cheapest(r.id);
    const mvT = st.mv * r.qty;
    mvTotal += mvT;
    if (best.price) lowTotal += best.price * r.qty;
    else lowKnown = false;
    return { ...r, st, best, mvT };
  });
  const pay = mvTotal * payout / 100;
  body.innerHTML = `
    <form class="keyrow" data-mform="trade"><input list="item-names" name="q" placeholder="Item" spellcheck="false"><input name="qty" type="number" min="1" value="1" style="flex:0 0 70px" title="Quantity"><button class="primary">Add</button></form>
    <div class="toolbar"><label>Pay <input type="number" min="1" max="150" step="0.5" style="width:64px" data-set="market.payoutPct" data-num>% of value</label>
      <button data-mlive="${rows.map(r => r.id).join(',')}" ${rows.length ? '' : 'disabled'}>Check live prices</button>
      <button data-mtradecopy ${rows.length ? '' : 'disabled'}>Copy summary</button>
      <button class="danger" data-mtradeclear ${rows.length ? '' : 'disabled'}>Clear</button></div>
    ${rows.length ? `<div class="table-wrap"><table class="data">
      <tr><th>Item</th><th class="num">Qty</th><th class="num">Value each</th><th class="num">Value total</th><th class="num">Cheapest each</th><th class="num">At ${payout}%</th><th></th></tr>
      ${lines.map((l, i) => `<tr><td>${itemLink(l.id, esc(itemName(l.id)))}</td><td class="num"><input type="number" min="1" style="width:64px" value="${l.qty}" data-mtradeqty="${i}"></td>
        <td class="num">${money(l.st.mv)}</td><td class="num">${money(l.mvT)}</td><td class="num">${l.best.price ? `${money(l.best.price)} ${wherePill(l.best.where)}` : '–'}</td>
        <td class="num">${money(l.mvT * payout / 100)}</td><td><button class="danger" data-mtraderm="${i}">&times;</button></td></tr>`).join('')}
      <tr class="total"><td>Total</td><td class="num">${num(rows.reduce((s, r) => s + r.qty, 0))}</td><td></td><td class="num">${money(mvTotal)}</td><td class="num">${lowKnown ? money(lowTotal) : '–'}</td><td class="num"><b>${money(pay)}</b></td><td></td></tr>
    </table></div>
    <div class="grid3" style="margin-top:8px">
      <div class="stat"><div class="k">You pay (${payout}%)</div><div class="v">${money(pay)}</div></div>
      <div class="stat"><div class="k">Margin vs value</div><div class="v pos">${money(mvTotal - pay)}</div></div>
      <div class="stat"><div class="k">Margin vs cheapest listings</div><div class="v ${lowKnown ? signClass(lowTotal - pay) : 'muted'}">${lowKnown ? money(lowTotal - pay) : 'check prices'}</div></div>
    </div>` : '<div class="empty">Add a trade\'s items to total their value and payout.</div>'}`;
}

// ---- Events ----
function initMarket() {
  const el = panel('market');
  // Typing in the deal alert form keeps the draft, so a redraw doesn't lose it.
  el.addEventListener('input', e => { const df = e.target.closest('[data-mdealform]'); if (df) readDealForm(df); });
  el.addEventListener('submit', e => {
    const df = e.target.closest('[data-mdealform]');
    if (df) {
      e.preventDefault();
      const d = readDealForm(df);
      const rule = { ...d };
      delete rule.itemText;
      if (d.scope === 'item' && !d.item) { S.dealError = 'No item with that name.'; renderMarket(); return; }
      const job = S.dealEditing ? cmd('market.deal.update', S.dealEditing, rule) : cmd('market.deal.add', rule);
      Promise.resolve(job).then(() => { S.dealEditing = ''; S.dealError = ''; S.dealDraft = { ...DEAL_BLANK, scope: d.scope, type: d.type }; renderMarket(); })
        .catch(err => { S.dealError = String((err && err.message) || err).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); renderMarket(); });
      return;
    }
    const f = e.target.closest('[data-mform]');
    if (!f) return;
    e.preventDefault();
    const id = findItem(f.q.value);
    if (!id) { f.q.setCustomValidity('No item with that name'); f.q.reportValidity(); setTimeout(() => f.q.setCustomValidity(''), 1500); return; }
    if (f.dataset.mform === 'lookup') { prefs.set('market.item', id); cmd('market.live', [id]); renderMarket(); }
    else {
      const rows = tradeRows();
      const qty = Math.max(1, Number(f.qty.value) || 1);
      const ex = rows.find(r => r.id === id);
      if (ex) ex.qty += qty; else rows.push({ id, qty });
      prefs.set('market.trade', rows);
      renderMarket();
    }
  });
  el.addEventListener('click', e => {
    const pick = e.target.closest('.cat-pick');
    if (pick && e.target.closest('summary')) DEAL_CAT_OPEN = !pick.open;
    else if (!pick && DEAL_CAT_OPEN) { DEAL_CAT_OPEN = false; const p = $('.cat-pick'); if (p) p.open = false; }
    const t = e.target.closest('[data-msub],[data-mlive],[data-mrefresh],[data-mbzload],[data-mwatch],[data-mtrade],[data-mremove],[data-mshow],[data-mscan],[data-mtraderm],[data-mtradeclear],[data-mtradecopy],[data-mdealtoggle],[data-mdealedit],[data-mdealrm],[data-mdealcancel],[data-mdealclear],[data-mdealfor],[data-mdealinfo]');
    if (!t) return;
    const d = t.dataset;
    if (itemButton(t)) return;
    if (d.mdealtoggle !== undefined) { prefs.set('market.dealAlertsOpen', !prefs.get('market.dealAlertsOpen', true)); renderMarket(); return; }
    if (d.mdealedit) {
      const r = ((S.features.deals || {}).rules || []).find(x => x.id === d.mdealedit);
      if (r) { S.dealEditing = r.id; S.dealError = ''; S.dealDraft = { ...DEAL_BLANK, ...r, itemText: r.item ? itemName(r.item) : '' }; prefs.set('market.dealAlertsOpen', true); renderMarket(); }
      return;
    }
    if (d.mdealrm) { if (confirm('Delete this deal alert?')) cmd('market.deal.remove', d.mdealrm); if (S.dealEditing === d.mdealrm) S.dealEditing = ''; return; }
    if (d.mdealcancel !== undefined) { S.dealEditing = ''; S.dealError = ''; S.dealDraft = { ...DEAL_BLANK }; renderMarket(); return; }
    if (d.mdealclear !== undefined) { cmd('market.deal.hitsClear'); return; }
    if (d.mdealinfo) {
      const id = Number(d.mdealinfo);
      if (DEAL_INFO.open.has(id)) DEAL_INFO.open.delete(id); else DEAL_INFO.open.add(id);
      if (DEAL_INFO.open.size) loadItemText();
      renderMarket();
      return;
    }
    if (d.mdealfor) {
      // Prefill an alert for this item at (about) today's discount.
      const id = Number(d.mdealfor);
      const best = cheapest(id), [mv] = dealValue(id);
      const disc = best.price && mv && best.price < mv ? Math.max(1, Math.floor((1 - best.price / mv) * 100)) : 10;
      S.dealEditing = ''; S.dealError = '';
      S.dealDraft = { ...DEAL_BLANK, scope: 'item', item: id, itemText: itemName(id), pct: disc, market: priceSource() !== 'bazaar' };
      prefs.set('market.dealAlertsOpen', true);
      renderMarket();
      const f = $('[data-mdealform]');
      if (f) f.scrollIntoView({ block: 'center' });
      return;
    }
    if (d.msub) { prefs.set('market.sub', d.msub); renderMarket(); }
    else if (d.mlive) {
      const ids = d.mlive.split(',').map(Number);
      if (priceSource() !== 'bazaar') cmd('market.live', ids);
      if (priceSource() !== 'market') cmd('bazaar.listings', ids);
      t.textContent = 'Checking…';
      t.disabled = true;
    }
    else if (d.mbzload) { cmd('bazaar.listings', d.mbzload.split(',').map(Number)); t.textContent = 'Loading…'; t.disabled = true; }
    else if (d.mremove) cmd('market.watch.remove', Number(d.mremove));
    else if (d.mshow) { prefs.set('market.item', Number(d.mshow)); navOpen('market', 'lookup'); }
    else if (d.mscan === 'start') cmd('market.scan.start', dealCats(), prefs.get('market.scanMin', 0));
    else if (d.mscan === 'stop') cmd('market.scan.stop');
    else if (d.mtraderm) { const rows = tradeRows(); rows.splice(Number(d.mtraderm), 1); prefs.set('market.trade', rows); renderMarket(); }
    else if (d.mtradeclear !== undefined) { prefs.set('market.trade', []); renderMarket(); }
    else if (d.mtradecopy !== undefined) {
      const payout = (S.settings.market && S.settings.market.payoutPct) || 95;
      const rows = tradeRows();
      const total = rows.reduce((s, r) => s + itemMV(r.id) * r.qty, 0);
      const text = rows.map(r => `${r.qty}x ${itemName(r.id)} @ ${money(itemMV(r.id))}`).join('\n') + `\nTotal value: ${money(total)}\nPayout at ${payout}%: ${money(total * payout / 100)}`;
      navigator.clipboard.writeText(text).then(() => { t.textContent = 'Copied'; });
    }
  });
  el.addEventListener('change', e => {
    const t = e.target;
    const df = t.closest('[data-mdealform]');
    if (df) { readDealForm(df); if (t.name === 'scope') renderMarket(); return; }
    if (t.dataset.mcat) {
      const c = t.dataset.mcat === '*' ? [] : dealCats().filter(x => x !== t.dataset.mcat).concat(t.checked ? [t.dataset.mcat] : []);
      prefs.set('market.scanTypes', c);
      DEAL_CAT_OPEN = true;
      renderMarket();
      return;
    }
    if (t.dataset.mdealon) { cmd('market.deal.update', t.dataset.mdealon, { on: t.checked }); return; }
    if (t.dataset.mbelow) cmd('market.watch.below', Number(t.dataset.mbelow), Number(t.value) || 0);
    else if (t.dataset.mpref) { prefs.set(`market.${t.dataset.mpref}`, t.type === 'number' ? Number(t.value) : t.value); renderMarket(); }
    else if (t.dataset.mtradeqty) { const rows = tradeRows(); rows[Number(t.dataset.mtradeqty)].qty = Math.max(1, Number(t.value) || 1); prefs.set('market.trade', rows); renderMarket(); }
  });
}
