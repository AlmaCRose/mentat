'use strict';
/* global S, $, esc, cmd, prefs, panel, money, num, ago, fmtAgo, tct, avatar, link, profileUrl, attackUrl, bazaarUrl, itemLink, statusPill, ffPill, companyUrl */
// Mugger tab (features/mugger.js + muggerdb.js do the collecting).
// In Torn: a preview from the market database (who trades a country's items), no API calls.
// Flying out or abroad: the players at or flying to your country, with their estimated cash on hand
// (trip money while still flying out, bazaar and item market sales since they left Torn), what a mug
// would take (Torn wiki formula), and the fight (your stats vs FFScouter's estimate).

const MUG_OPEN = new Set();
// A company's name, linked to its Torn page (jobs read before 2026-12-27 have no company id: plain text).
const mugCompany = j => (j.companyId ? link(companyUrl(j.companyId), esc(j.company)) : esc(j.company));

// Profile scan (the user's request, 2026-12-06): the player whose profile is open in the Torn
// browser, read by features/mugger.js (scanView). Desktop only: the web app has no Torn browser.
function mugScanDur(ms) {
  const m = Math.max(0, Math.round(ms / 60e3));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}
// The scanned player in the market database: scores and how likely they are to buy costly items
// where they are (muggerdb.js playerSummary).
function mugScanTrader(t) {
  if (!t) return { score: '<span class="muted">Market database not loaded</span>', likely: '' };
  if (!t.known) return { score: '<span class="muted">Not in the market database</span>', likely: '' };
  const score = t.here !== null && t.likely ? `<b>${num(t.here)}</b> for ${esc(t.likely.country)} · ${num(t.all)} overall` : `<b>${num(t.all)}</b> overall${t.topCountry ? ` · trades most from ${esc(t.topCountry)}` : ''}`;
  const l = t.likely;
  if (!l) return { score, likely: '' };
  const LV = { high: ['pos', 'High'], medium: ['warn', 'Medium'], low: ['neg', 'Low'], none: ['muted', 'No record'] }; // High green, Low red (the user, 2026-12-06)
  const [cls, word] = LV[l.level] || LV.none;
  const bits = [];
  if (l.restocked30) bits.push(`restocked ${num(l.restocked30)} in 30 days (${money(l.restockedValue30, true)} at shop prices)`);
  if (l.last) bits.push(`last listed ${ago(l.last)}`);
  if (l.items && l.items.length) bits.push(l.items.map(esc).join(', '));
  if (l.spec && l.spec.length && !bits.length) bits.push(`bazaar known for ${l.spec.map(x => esc(x[0])).join(', ')}`);
  const why = l.level === 'low' ? `trades abroad items, none from ${esc(l.country)}` : l.level === 'none' ? 'no trades on record' : bits.join(' · ');
  return { score, likely: `<span class="${cls}"><b>${word}</b></span>${why ? ` <span class="muted">· ${why}</span>` : ''}` };
}
// Likely buys where they are (the user's request, 2026-12-06): what they've traded from that country
// (market database, most first) and a full load of the first at the shop price: their slots by the
// Mugger's rule (features/mugger.js capacityOf: 15 base + airstrip/WLT/ticket, 10 faction excursions and
// 3 large suitcase both assumed, a Cruise Line job +2 from 3★ / +5 at 10★).
function mugScanCap(j) {
  const cruise = j && j.cruise ? (j.rating >= 10 ? 5 : j.rating >= 3 ? 2 : 0) : 0;
  return { n: 28 + cruise, text: `15 base + airstrip/WLT/ticket, 10 faction excursions (assumed), 3 large suitcase (assumed)${cruise ? `, ${cruise} from a ${j.rating}★ Cruise Line` : ''}` };
}
function mugScanBuys(v) {
  const l = v.trader && v.trader.known && v.trader.likely;
  if (!l) return '';
  const b = l.buys || [];
  if (!b.length) return `<span class="muted">Not known for ${esc(l.country)}</span>`;
  const cap = mugScanCap(v.job);
  const first = b[0];
  return `<b>${esc(first.name)}</b> ×${cap.n} ≈ <b title="${esc(`${cap.n} slots: ${cap.text}; ${money(first.cost)} each in the shop`)}">${money(first.cost * cap.n, true)}</b>${b.length > 1 ? ` <span class="muted">· also ${b.slice(1).map(x => esc(x.name)).join(', ')}</span>` : ''}`;
}
// Mug potential (the user's request, 2026-12-06): if they carry a full load's money, what a mug would
// take (Torn wiki "Mug": 5–10% × your Masterful Looting/Plunder, 75% less at a 7★ Clothing Store).
function mugScanTake(v, f) {
  const l = v.trader && v.trader.known && v.trader.likely;
  const b = l && l.buys && l.buys[0];
  const g = !b && v.cash && v.cash.kind === 'guess' ? v.cash : null; // the best guess (the user, 2026-12-07)
  if (!b && !g) return '';
  const cash = b ? b.cost * mugScanCap(v.job).n : g.amt;
  const mult = (f.mug && f.mug.mult) || 1;
  const cloth = !!(v.job && v.job.clothing && v.job.rating >= 7);
  const k = mult * (cloth ? 0.25 : 1);
  return `<b>${money(cash * 0.05 * k, true)}–${money(cash * 0.10 * k, true)}</b> <span class="muted">(${(5 * k).toFixed(1)}–${(10 * k).toFixed(1)}% of ${money(cash, true)}${cloth ? ', 7★ Clothing' : ''}${g ? ', best guess' : ''})</span>`;
}
// The shop's timing for that item: last restock, next predicted one (Travel's learned timer), stock now.
function mugScanShop(v) {
  const l = v.trader && v.trader.known && v.trader.likely;
  const own = l && l.shop && l.buys && l.buys[0];
  const g = !own && v.cash && v.cash.kind === 'guess' && v.cashNote && v.cashNote.id === v.cash.itemId ? v.cashNote : null;
  const sh = own ? l.shop : g ? g.shop : null;
  if (!sh) return '';
  const now = Date.now();
  const hm = t => tct(t).slice(0, 5);
  const bits = [];
  bits.push(sh.stock === 0 ? `<span class="neg">sold out${sh.soldOutSince ? ` since ${hm(sh.soldOutSince)}` : ''}</span>` : sh.stock !== null ? `${num(sh.stock)} in stock` : '');
  if (sh.last) bits.push(`restocked ${hm(sh.last)} TCT (${ago(sh.last)})`);
  bits.push(sh.next ? `next ~${hm(sh.next)} TCT (${sh.next > now ? `in ${mugScanDur(sh.next - now)}` : 'due now'}${sh.unc ? `, ±${Math.round(sh.unc / 60e3)}m` : ''})` : '<span class="muted">next restock not predicted yet</span>');
  return `${esc(own ? l.buys[0].name : g.item)}: ${bits.filter(Boolean).join(' · ')}`;
}
// Their travel record (the user's request, 2026-12-07): public, read on Scan every 6 hours.
function mugScanTravel(v) {
  const t = v.travel;
  if (!t) return '<span class="muted">Reading…</span>';
  if (t.error) return '<span class="muted">Not shown</span>';
  const here = v.country && v.country !== 'Torn' ? Number(t.per[v.country]) || 0 : null;
  const bits = [`${num(t.trips)} trips`];
  if (here !== null) bits.push(`<b>${t.trips ? Math.round(here / t.trips * 100) : 0}%</b> ${esc(v.country)}`);
  if (t.week && t.week.trips) bits.push(`${Math.round(t.week.items / t.week.trips)} items/trip last week`);
  else if (t.week) bits.push('no trips last week');
  return bits.join(' · ');
}
// Best guess (the user's request, 2026-12-07): only when there's nothing else, a load of what players
// there wait for that's sold out now, else of the country's main cash item, as sure as their travel
// record makes it.
function mugScanGuess(v) {
  const g = v.cash;
  if (!g || g.kind !== 'guess') return '';
  const why = g.share === null || g.share === undefined ? 'no travel record yet'
    : `${g.share >= 0.25 ? 'regular' : g.share >= 0.1 ? 'sometimes' : 'rarely'} here (${Math.round(g.share * 100)}%)`;
  const tip = g.wait ? `Waited for: ~${g.rush} bought in the 10 min after a restock` : `Main buy here (${Math.round((g.mainShare || 0) * 100)}% of shop sales)`;
  return `<b>${esc(g.item)}</b> ×${g.n} ≈ <b title="${esc(tip)}">${money(g.amt, true)}</b>${g.wait ? ' · <span class="warn">waiting for restock</span>' : ''} <span class="muted">· ${why}</span>`;
}
// Torn's own Faction icon (its side menu's fist), so faction-mates are marked as in the game.
const MUG_FIST = '<svg viewBox="0 0 13 17" width="12" height="16" fill="currentColor" aria-hidden="true" style="vertical-align:-2px"><path d="M2.9,3,5,4,6.17.66,4.68,0ZM7,5,8.77,1.73,6.87.92,6.05,4.16ZM9.51,6.21l1.57-3L9.37,2.35,8.27,6.21Zm1.25,1.18,1.71-1.51-.62-1.72L10.06,7ZM3.68,17h6V12a6.52,6.52,0,0,0,1.57-3.5l-1.75.07L7,7.39V8.57H5.77L8.26,9.74,7,13.27,6.41,10.4,2.47,7.92V7.26l3.3.13L7,6.21,2.24,4.11,0,7.52l3.68,4.56Z"/></svg>';
function mugScanCard(f) {
  if (document.documentElement.classList.contains('web')) return '';
  const ps = f.profileScan || { on: true, view: null };
  const v = ps.view;
  const now = Date.now();
  const head = `<div class="row between"><b>Profile scan</b><span class="row" style="gap:6px">${ps.on && v && !v.loading ? '<button data-cmd="mugger.scanProfile" title="Scan again now">&#8635;</button>' : ''}<button class="mug-scan-toggle${ps.on ? ' on' : ''}" data-mug-scan="${ps.on ? 0 : 1}" aria-pressed="${ps.on}" title="Scan the profile you open in the Torn browser">${ps.on ? 'On' : 'Off'}</button></span></div>`;
  let body;
  if (!ps.on) body = "<div class=\"muted small\">Off: profiles you open in the Torn browser aren't scanned.</div>";
  else if (!v) body = "<div class=\"muted small\">Open a profile in the Torn browser to scan it.</div>";
  else if (v.loading) body = `<div class="muted small">Scanning #${v.id}…</div>`;
  else if (v.error && !v.status) body = `<div class="neg small">${esc(v.error)}</div>`;
  else {
    const st = v.status || {}, pl = v.place || {};
    const life = v.life ? `${num(v.life.current)}/${num(v.life.maximum)}` : '–';
    const lifePct = v.life && v.life.maximum ? Math.round(v.life.current / v.life.maximum * 100) : 0;
    const pr = v.protect;
    // Fights lost (a mug is one): what Mentat's readings and Torn's daily count show.
    const lo = v.lost || {};
    const ev = (lo.events || []).slice(-1)[0];
    const lostLine = ev ? `<span class="warn">Lost ${ev[2] === 1 ? 'a fight' : `${ev[2]} fights`} between ${tct(ev[0]).slice(0, 5)} and ${tct(ev[1]).slice(0, 5)} TCT · maybe protected until ${tct(ev[1] + 12 * 3600e3).slice(0, 5)} TCT</span>`
      : lo.sinceDay ? (lo.sinceDay.n > 0 ? `<span class="warn">Lost ${lo.sinceDay.n === 1 ? 'a fight' : `${lo.sinceDay.n} fights`} since yesterday 00:00 TCT · maybe protected</span>` : '<span class="pos">No fights lost since yesterday 00:00 TCT</span>')
        : '';
    const mineLine = v.mine ? `<span class="neg">You mugged them ${ago(v.mine)} · protected until ${tct(v.mine + 12 * 3600e3).slice(0, 5)} TCT</span>` : '';
    const hurtLine = v.hurt ? `<span class="warn">${esc(v.hurt.why)} · ${v.hurt.est ? 'fight ~' : 'seen '}${ago(v.hurt.at)} · maybe protected until ${v.hurt.est ? '~' : ''}${tct(v.hurt.at + 12 * 3600e3).slice(0, 5)} TCT</span>` : '';
    const lostBad = !!ev || !!(lo.sinceDay && lo.sinceDay.n > 0);
    const prot = mineLine ? mineLine : !pr ? ((lostBad ? lostLine : hurtLine || lostLine) || '<span class="muted">None seen</span>')
      : pr.mugged ? `<span class="neg">Mugged ${ago(pr.at)} · protected until ${pr.est ? '~' : ''}${tct(pr.ends).slice(0, 5)} TCT</span>`
        : `<span class="warn">${esc(pr.text)} ${ago(pr.at)} · maybe protected until ${pr.est ? '~' : ''}${tct(pr.ends).slice(0, 5)} TCT</span>`;
    const j = v.job;
    const job = !j ? '<span class="muted">Reading…</span>' : j.error ? '<span class="muted">Not shown</span>'
      : j.company ? `${mugCompany(j)} ${j.rating}★${j.clothing ? (j.rating >= 7 ? ' · <span class="neg">Clothing Store −75%</span>' : ' · Clothing Store') : ''}`
        : j.job ? `${esc(j.job)}${j.position ? ` (${esc(j.position)})` : ''} <span class="muted">city job</span>` : '<span class="muted">None</span>';
    const don = v.donator ? `<b>${esc(v.donator)}</b>` : 'No';
    const tr = mugScanTrader(v.trader);
    // Fight: FFScouter's fair fight and estimated battle stats (your FFScouter key), against yours.
    const ffsOn = S.features.ffscouter && S.features.ffscouter.hasKey;
    const e = ((S.features.ffscouter || {}).stats || {})[v.id];
    const myTotal = (f.me && !f.me.denied && f.me.total) || ((S.features.war || {}).myStats || {}).total || 0;
    const fight = !ffsOn ? '<span class="muted">Add an FFScouter key in Settings</span>'
      : !e ? '<span class="muted">Reading…</span>'
        : [e.ff !== null && e.ff !== undefined ? ffPill(e) : '', e.bs ? (() => { const b = estBand(e.bs, myTotal); return `est. <b class="${b ? b.cls : ''}" title="${b ? `${ratioText(b.ratio)} of your ${num(myTotal)} (${b.label}), coloured as on the war board` : 'Your own stats not read yet'}">${esc(e.bsHuman || num(e.bs))}</b>${b ? ` <span class="muted">${ratioText(b.ratio)} of you</span>` : ''}`; })() : ''].filter(Boolean).join(' ') || '<span class="muted">No estimate</span>';
    body = `<div class="mug-scan-who">${link(profileUrl(v.id), esc(v.name || `#${v.id}`))} <span class="muted small">Lv ${num(v.level)} [${v.id}]</span></div>
      ${v.sameFaction ? `<div class="mug-fac">${MUG_FIST} In your faction</div>` : ''}
      <div class="mug-scan-grid">
        <span class="k">Life</span><span>${life}${v.life ? ` <span class="mug-hp"><i style="width:${lifePct}%"></i></span>` : ''}${st.state === 'Hospital' ? ` · <span class="neg">in hospital${st.until > now ? ` ${mugScanDur(st.until - now)}` : ''}</span>` : ''}</span>
        <span class="k">Fight</span><span>${fight}</span>
        <span class="k">Last action</span><span>${v.lastAction ? `${esc(v.lastAction.status)}${v.lastAction.at ? ` · ${ago(v.lastAction.at)} (${tct(v.lastAction.at).slice(0, 5)} TCT)` : ''}` : '–'}</span>
        <span class="k">Mug protection</span><span>${prot}</span>
        <span class="k">Job</span><span>${job}</span>
        <span class="k">Donator</span><span>${don}</span>
        <span class="k">Travel</span><span>${mugScanTravel(v)}</span>
        <span class="k">Trader</span><span>${tr.score}</span>
        ${tr.likely ? `<span class="k">Buys here</span><span>${tr.likely}</span>` : ''}
        ${mugScanBuys(v) ? `<span class="k">Likely buys</span><span>${mugScanBuys(v)}</span>` : ''}
        ${mugScanGuess(v) ? `<span class="k">Best guess</span><span>${mugScanGuess(v)}</span>` : ''}
        ${mugScanTake(v, f) ? `<span class="k">Mug potential</span><span>${mugScanTake(v, f)}</span>` : ''}
        ${mugScanShop(v) ? `<span class="k">Shop</span><span>${mugScanShop(v)}</span>` : ''}
        ${v.faction ? `<span class="k">Faction mugs</span><span>${mugScanFaction(v.faction)}</span>` : ''}
      </div>
      <div class="muted small">Read ${ago(v.at)}${v.error ? ` · <span class="neg">${esc(v.error)}</span>` : ''}</div>`;
  }
  return `<div class="card mug-scan">${head}${body}</div>`;
}
let MUG_PASTE_MSG = '';

// Their mugs by the faction (mug sharing, server/mugs.js): how many, the last, the best, and the cash
// on hand the mugs imply (median); each one in the tooltip.
function mugScanFaction(fm) {
  if (!fm.n) return '<span class="muted">None shared</span>';
  const l = fm.list[0];
  const tip = fm.list.map(m => `${tct(m.at * 1000).slice(0, 5)} ${new Date(m.at * 1000).toISOString().slice(5, 10)} · ${m.amt === null ? '?' : money(m.amt)}${m.c ? ` · ${m.c}` : ''} · ${m.by}`).join('\n');
  return `<span title="${esc(tip)}">${num(fm.n)}× · last <b>${l.amt === null ? '?' : money(l.amt, true)}</b> ${ago(l.at * 1000)}${l.c ? ` (${esc(l.c)})` : ''}${fm.n > 1 ? ` · best ${money(fm.max, true)}` : ''}</span>${fm.cashMed ? ` · <span class="muted" title="Cash on hand the mugs imply (median)">cash ~${money(fm.cashMed, true)}</span>` : ''}`;
}

// Share my mugs (opt-in; Torn's API terms shown first, as for energy sharing on the war board).
let MUG_SHARE_MSG = '';
let MUG_SHARE_OPEN = false; // the folded card stays open across redraws
const MUG_TOS = [
  ['Data Storage', "Kept on your faction's Mentat server; deleted at once if you turn sharing off"],
  ['Data Sharing', "Faction (members signed in to your faction's Mentat server)"],
  ['Purpose of Use', 'Public community tools: faction mug data (who carries cash, where and when)'],
  ['Key Storage & Sharing', 'Not stored or shared by the server. Your key stays in Mentat on this device and is sent only to Torn.'],
  ['Key Access Level', 'Limited (attacks; attack logs need only Public)'],
];
function mugShareCard(f) {
  const sh = f.share || {};
  if (!sh.server) return '';
  const m = sh.me;
  const msg = MUG_SHARE_MSG ? `<div class="small">${esc(MUG_SHARE_MSG)}</div>` : '';
  const err = sh.error ? `<div class="neg small">${esc(sh.error)}</div>` : '';
  if (!m) return err ? `<div class="card">${err}</div>` : '';
  if (m.on) return `<div class="card"><div class="row between"><span><b>Sharing my mugs</b> <span class="muted small">${num(m.n)} shared${m.sum ? ` · ${money(m.sum, true)}` : ''}${sh.busy ? ' · reading…' : ''}</span></span><button id="mug-share-off" title="Stops sharing and deletes your mugs from the server">Turn off</button></div>${err}${msg}</div>`;
  return `<details class="card mug-share"${MUG_SHARE_OPEN ? ' open' : ''}><summary><b>Share my mugs</b> <span class="muted small">off</span></summary>
    <div class="small" style="margin:4px 0">Sends your mugs to your faction's Mentat server: who, where, how much, the fight, and what Mugger knew about them before. Includes your last 30 days.</div>
    <table class="data mug-tos">${MUG_TOS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    <label class="small"><input type="checkbox" id="mug-share-agree"> I agree to share my mugs with my faction as described above.</label>
    <div class="row" style="gap:8px;margin-top:6px"><button class="primary" id="mug-share-on">Share my mugs</button></div>${err}${msg}</details>`;
}

// Copied from Torn's People list with its links: turn the links into "Name [id]" lines, so every
// player's ID comes along (plain text only has the names).
function mugPeopleFromHtml(html) {
  try {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const out = new Map();
    for (const a of doc.querySelectorAll('a[href]')) {
      const m = /[?&](?:XID|user2ID)=(\d+)/i.exec(a.getAttribute('href') || '');
      if (!m) continue;
      const name = (a.textContent || '').trim().replace(/\s+/g, '');
      if (!out.has(m[1]) || (!out.get(m[1]) && name)) out.set(m[1], /^[A-Za-z0-9_-]{1,20}$/.test(name) ? name : '');
    }
    return [...out].map(([id, name]) => (name ? `${name} [${id}]` : `XID=${id}`)).join('\n');
  } catch (e) { return ''; }
}

// Mugged here within 12 hours: off the list, not checked again until their protection ends.
function mugProtectedBox(f) {
  const list = f.mugged || [];
  if (!list.length) return '';
  const li = list.map(m => `<li>${link(profileUrl(m.id), esc(m.name || `#${m.id}`))} <span class="muted small">[${m.id}]${m.level ? ` · lvl ${m.level}` : ''}</span> · ${esc(m.text || 'Mugged')}${m.inHospital ? ' (in hospital)' : ''} · first seen ${fmtAgo(m.at)} · <b>protected until ${tct(m.ends)} TCT</b></li>`).join('');
  return `<div class="card mug-protected"><div><b>Mug protected</b> <span class="muted small">${num(list.length)} mugged in ${esc(f.country)} · off the list until protection ends</span></div><ul>${li}</ul></div>`;
}

// The People list box: paste, the list's state, who left.
function mugPasteCard(f) {
  const ps = f.paste;
  const c = esc(f.trip.country);
  let state;
  if (!ps) state = `Paste Torn's People list for ${c} (a page at a time), or in a Torn tab right-click a name in the list → <b>Add all players in this list to Mugger</b>. Once landed, only these people are checked.`;
  else {
    const bits = [];
    if (ps.active) bits.push(`Checking only the <b>${num(ps.count)}</b> people you pasted (${num(ps.traders)} in the market database)`);
    else bits.push(`<b>${num(ps.count)}</b> pasted; Mugger switches to them when you land`);
    if (ps.lookups) bits.push(`looking up ${num(ps.lookups)} name${ps.lookups === 1 ? '' : 's'}`);
    if (ps.leftCount) bits.push(`<span title="${esc(ps.left.map(x => `${x.name || `#${x.id}`}${x.to ? ` → ${x.to}` : ''} (${fmtAgo(x.at)})`).join('\n'))}">${num(ps.leftCount)} left: ${esc(ps.left.slice(0, 3).map(x => x.name || `#${x.id}`).join(', '))}${ps.leftCount > 3 ? '…' : ''}</span>`);
    if (ps.notFoundCount) bits.push(`<span class="muted" title="${esc(ps.notFound.join(', '))}">${num(ps.notFoundCount)} not found</span>`);
    state = bits.join(' · ');
  }
  return `<div class="card mug-paste">
    <div class="small" style="margin-bottom:6px">${state}</div>
    <textarea id="mug-paste" rows="2" spellcheck="false" placeholder="Paste Torn's People list for ${c}"></textarea>
    <div class="row" style="gap:6px;margin-top:6px"><button class="primary" id="mug-paste-add">Add to the list</button>${ps ? '<button id="mug-paste-clear" title="Back to the best traders">Clear list</button>' : ''}<span class="small muted">${esc(MUG_PASTE_MSG)}</span></div>
  </div>`;
}
// The country score's parts; the overall score has the same without fit, over every abroad item, scaled to 100.
const MUG_PARTS = { trading: ['Trading (30 days)', 30], stock: ['Stock now', 10], activity: ['Bazaar activity (Torn)', 10], fit: ['Fits this country', 15], travel: ['Items bought abroad (week)', 15], cash: ['Cash on hand (est.)', 20] };
const pctTxt = x => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

function mugWhere(r) {
  const pl = r.place || {};
  const st = r.status || {};
  if (pl.kind === 'flying') {
    const f = r.flight;
    let when = '';
    if (f && f.landHi) {
      const now = Date.now();
      if (f.landHi < now) when = 'should have landed';
      else if (f.landLo) when = `lands ${tct(Math.max(now, f.landLo))}–${tct(f.landHi)} TCT`;
      else when = `lands by ${tct(f.landHi)} TCT`;
    }
    const tip = `${st.description}${f && f.landLo ? '' : ' · departure not seen: latest landing only'}`;
    return `<span class="pill info" title="${esc(tip)}">Flying in</span><div class="muted small">${esc(when)}</div>`;
  }
  if (pl.kind === 'hospital') return `${statusPill(st, st.until)}<div class="muted small">in ${esc(pl.place)}</div>`;
  return `<span class="pill ok" title="${esc(st.description || '')}">In ${esc(pl.place)}</span>${r.awaySince ? `<div class="muted small">away since ${tct(r.awaySince)} TCT</div>` : ''}`;
}

function mugLast(r) {
  const la = r.lastAction;
  if (!la) return '';
  const cls = la.status === 'Online' ? 'on' : la.status === 'Idle' ? 'idle' : '';
  return `<div class="small"><span class="la-dot ${cls}"></span>${esc(la.status)}${la.at ? ` · ${ago(la.at)}` : ''}</div>`;
}

function mugScore(r, country) {
  const pill = (s, label, tip) => `<span class="pill ${s.total >= 60 ? 'ok' : s.total >= 35 ? 'warn' : ''} mono" title="${esc(tip)}">${label} ${s.total}</span>`;
  const hereTip = `For ${country}: items sold there only.\n` + Object.entries(MUG_PARTS).map(([k, [l, max]]) => `${l}: ${Math.round(r.score.parts[k])}/${max}`).join('\n');
  const o = r.overall;
  const allTip = 'Overall: every abroad item (no fit), scaled to 100.\n' + Object.entries(MUG_PARTS).filter(([k]) => k !== 'fit').map(([k, [l, max]]) => `${l}: ${Math.round(o.parts[k])}/${max}`).join('\n');
  return `<div class="mug-scores">${pill(r.score, 'here', hereTip)}${pill(o, 'all', allTip)}</div>`;
}

function mugCash(r) {
  const c = r.cash;
  const unk = c && c.tripUnknown ? `<div class="muted small" title="${esc(c.tripUnknown)}">trip money not known</div>` : '';
  if (!c || !c.total) return `<span class="muted small" title="No sales since they left Torn${r.place && r.place.kind === 'here' ? '; trip money likely spent' : ''}">none seen</span>${unk}`;
  const parts = [];
  const tc = r.tripCash;
  if (c.trip) parts.push(tc ? `<span title="${esc(`${num(Math.round(tc.items))} × ${tc.name} at ${money(tc.cost, true)}: ${tc.basis}; ${tc.why || ''}.`)}">trip money ${money(c.trip, true)} (${num(Math.round(tc.items))} × ${esc(tc.name)})</span>` : `trip money ${money(c.trip, true)}`);
  if (c.bazaar) parts.push(`bazaar ${money(c.bazaar, true)}`);
  if (c.market) parts.push(`market ${money(c.market, true)}`);
  return `<b>${money(c.total, true)}</b><div class="muted small">${parts.join(' + ')}</div>${unk}`;
}

// Possible mug protection: in hospital in this country within 12 hours (confirmed if the reason
// says "Mugged by"), or fights lost abroad since yesterday (country unknown).
function mugProtect(r) {
  const pr = r.protect;
  const out = { pills: [], line: '' };
  if (pr) {
    const when = `${pr.now ? 'In hospital' : 'Was in hospital'} in ${pr.place}, first seen ${fmtAgo(pr.at)}`;
    const tail = `protected until ${tct(pr.ends)} TCT`;
    if (pr.mugged) {
      out.pills.push(`<span class="pill warn" title="${esc(`${pr.text} · ${when} · ${tail}`)}">mugged ${fmtAgo(pr.at)}</span>`);
      out.line = `${esc(pr.text)} (${esc(when)}) · ${esc(tail)}`;
    } else {
      const why = `${when}${pr.text ? ` (${pr.text})` : ''} · if mugged, protected until ${tct(pr.ends)} TCT`;
      out.pills.push(`<span class="pill warn" title="${esc(why)}">may be mug-protected</span>`);
      out.line = esc(why);
    }
  }
  const lost = r.rec && r.rec.lostAbroad;
  if (lost && lost.n > 0) {
    const why = `Lost ${lost.n} fight${lost.n === 1 ? '' : 's'} abroad since yesterday (country unknown) · may be protected`;
    if (!pr) out.pills.push(`<span class="pill warn" title="${esc(why)}">lost ${lost.n} abroad</span>`);
    out.line = out.line ? `${out.line} · ${esc(why)}` : esc(why);
  }
  return out;
}

function mugTake(r) {
  const t = r.take;
  const warn = [];
  if (r.job && r.job.clothing && r.job.rating >= 7) warn.push('<span class="pill bad" title="7★ Clothing Store: mugs take 75% less">7★ Clothing −75%</span>');
  else if (r.job && r.job.clothing) warn.push(`<span class="pill warn" title="${r.job.rating}★ Clothing Store (−75% from 7★)">${r.job.rating}★ Clothing</span>`);
  if (r.live) warn.push(...mugProtect(r).pills);
  if (!t) return warn.join(' ') || '<span class="muted small">–</span>';
  return `<b title="${esc(`${pctTxt(t.pctLo)}–${pctTxt(t.pctHi)} of est. cash on hand · low rolls likelier`)}">${money(t.lo, true)}–${money(t.hi, true)}</b>${warn.length ? `<div>${warn.join(' ')}</div>` : ''}`;
}

function mugMarket(m, r) {
  if (!m) return '<span class="muted small">not in the market database</span>';
  const top = m.items.slice(0, 2).map(i => `${num(i.q)} ${esc(i.name)}`).join(', ');
  const more = m.items.length > 2 ? ` +${m.items.length - 2}` : '';
  const lines = [`<div title="${esc(`Abroad items in their bazaar at abroad shop prices (listed for ${money(m.listed, true)})`)}"><b>${money(m.value, true)}</b> <span class="muted small">${top || 'nothing listed now'}${more}</span></div>`];
  if (m.rc30) lines.push(`<div class="small" title="Restocks in the last 30 days at abroad prices, ${num(m.active)} active days">${money(m.rc30 / (30 / 7), true)}/week restocked</div>`);
  if (m.spec && m.spec.length) lines.push(`<div class="small" title="Top 10 bazaar for ${esc(m.spec[0].name)}">${num(m.spec[0].customers)} customers/week · top ${esc(m.spec[0].name)} bazaar</div>`);
  else if (m.busiest) lines.push(`<div class="small" title="Torn's weekly list of the busiest bazaars">${num(m.busiest)} customers/week (busiest bazaars)</div>`);
  const lr = m.lastRestock;
  if (lr) lines.push(`<div class="muted small" title="${esc(r.perTrip ? `${num(Math.round(r.perTrip.n))} items a trip (${r.perTrip.basis})` : '')}">last restock +${num(lr.dq)} ${esc(lr.name)}${lr.trips && lr.trips > 1.5 ? ` ≈ ${Math.round(lr.trips)} trips` : ''} · ${fmtAgo(lr.at)}</div>`);
  return lines.join('');
}

function mugTravel(r) {
  const rec = r.rec;
  if (!rec) return `<span class="muted small">${r.live ? 'loading…' : 'loads during a trip'}</span>`;
  const fav = rec.favourite ? `<div class="muted small">Most trips: ${esc(rec.favourite)}</div>` : '';
  if (rec.week) return `<div><b>${num(rec.week.items)}</b> items · ${num(rec.week.trips)} trips <span class="muted small">last 7 days</span></div>${fav}`;
  return `<div>${num(rec.now.items)} items · ${num(rec.now.trips)} trips <span class="muted small">all time</span></div>${fav}`;
}

function mugFight(r, est, me) {
  const e = est[r.id];
  const parts = [];
  if (e && e.ff !== null && e.ff !== undefined) parts.push(ffPill(e));
  if (e && e.bs && me && me.total) {
    const ratio = e.bs / me.total;
    const cls = ratio < 0.8 ? 'ok' : ratio < 1.25 ? 'warn' : 'bad';
    parts.push(`<span class="pill ${cls}" title="${esc(`${e.bsHuman || num(e.bs)} est. ÷ your ${num(me.total)}`)}">${ratio < 10 ? ratio.toFixed(2) : Math.round(ratio)}× you</span>`);
  }
  if (!parts.length) parts.push('<span class="muted small">no estimate</span>');
  const life = r.life && r.life.maximum ? `Life ${num(r.life.current)}/${num(r.life.maximum)} · ` : '';
  return `<div class="row" style="flex-wrap:wrap;gap:4px">${parts.join('')}</div><div class="muted small">${life}level ${r.level || '?'}</div>`;
}

function mugDetail(r, me, est, f) {
  const s = r.score;
  const o = r.overall;
  const bars = Object.entries(MUG_PARTS).map(([k, [l, max]]) => `<div class="mug-part"><span>${esc(l)}</span><span class="mug-track"><span style="width:${Math.round(100 * s.parts[k] / max)}%"></span></span><span class="mono">${Math.round(s.parts[k])}/${max}</span></div>`).join('');
  const c = r.cash, tc = r.tripCash;
  const lines = [];
  if (r.live) {
    if (c && c.trip && tc) lines.push(`Trip money ${money(c.trip, true)}: ${num(Math.round(tc.items))} items, ${esc(tc.basis)}, × ${money(tc.cost, true)} for ${esc(tc.name)} (${esc(tc.why || '')}).`);
    else if (c && c.tripUnknown) lines.push(`Trip money: not known. ${esc(c.tripUnknown)}`);
    else if (tc && r.place && r.place.kind !== 'flying') lines.push(`Trip money ~${money(tc.amount, true)} (${num(Math.round(tc.items))} × ${esc(tc.name)}): landed, not counted.`);
    if (c && c.since) lines.push(`Bazaar sales since ${tct(c.since)} TCT: ${money(c.bazaar, true)}${c.bazaarUnits ? ` (${num(c.bazaarUnits)} items)` : ''}.`);
    if (r.trade) lines.push(`Item market revenue less fees since ${tct(r.trade.since)} TCT: ${money(c ? c.market : 0, true)} (checked ${fmtAgo(r.trade.at)}).`);
    else lines.push(`Item market sales: checked every ${f.settings.market} min.`);
    if (r.take) lines.push(`Mug: ${pctTxt(r.take.pctLo)}–${pctTxt(r.take.pctHi)} of ${money(c.total, true)} = <b>${money(r.take.lo, true)}–${money(r.take.hi, true)}</b>${r.take.clothing ? ' (7★ Clothing −75%)' : ''} · low rolls likelier`);
    const prot = mugProtect(r);
    if (prot.line) lines.push(`<span class="neg">${prot.line}</span>`);
  } else if (tc) lines.push(`A trip to ${esc(f.country)} takes them about <b>${money(tc.amount, true)}</b>: ${num(Math.round(tc.items))} items, ${esc(tc.basis)}, × ${money(tc.cost, true)} for ${esc(tc.name)} (${esc(tc.why || '')}).`);
  else if (r.tripUnknown) lines.push(`A trip to ${esc(f.country)}: not known. ${esc(r.tripUnknown)}`);
  const job = r.job && !r.job.error ? (r.job.company ? `<div class="small">Works at ${mugCompany(r.job)} (${num(r.job.rating)}★${r.job.clothing ? ', Clothing Store' : ''}${r.job.cruise ? ', Cruise Line' : ''}).</div>` : `<div class="small">${r.job.job ? `Job: ${esc(r.job.job)}` : 'No company.'}</div>`) : '';
  const e = est[r.id];
  const fight = `<div class="small" style="margin-top:6px"><b>Fight.</b> ${e && e.bsHuman ? `${esc(e.bsHuman)} est. (FFScouter${e.updated ? `, ${new Date(e.updated).toLocaleDateString()}` : ''})` : 'No FFScouter estimate'}${me && me.total ? ` · yours ${num(me.total)}` : ''}${e && e.ff ? ` · FF ${e.ff.toFixed(2)}` : ''}</div>`;

  const m = r.market;
  const all = m ? [...m.items, ...(m.small || [])] : [];
  const items = all.length ? `<table class="data"><tr><th>In their bazaar</th><th class="num">Qty</th><th class="num">Their price</th><th class="num">Abroad</th><th>Sold in</th></tr>${all.map(i => `<tr${i.small ? ' class="dim" title="5 or fewer: not counted as trading"' : ''}><td>${itemLink(i.id, esc(i.name))}${i.small ? ' <span class="small">(not counted)</span>' : ''}</td><td class="num">${num(i.q)}</td><td class="num">${money(i.price)}</td><td class="num">${money(i.cost)}</td><td>${esc(i.countries.join(', '))}</td></tr>`).join('')}</table>` : '<div class="muted small">No abroad items in their bazaar now.</div>';
  const dirBits = m ? [
    ...(m.spec || []).map(x => `top ${esc(x.name)} bazaar, ${num(x.customers)} customers this week`),
    m.busiest ? `busiest bazaars list, ${num(m.busiest)} customers this week` : '',
    m.income ? `top grossing list, ${money(m.income, true)} this week` : '',
    m.bulk ? `bulk sales list, ${num(m.bulk)} this week` : '',
  ].filter(Boolean) : [];
  const dirLine = dirBits.length ? `<div class="small" style="margin-top:6px"><b>Torn's bazaar directory${m.bazaar ? ` (${esc(m.bazaar)})` : ''}:</b> ${dirBits.join('; ')}.</div>` : '';
  const act = m ? `${dirLine}<div class="small" style="margin-top:6px">Last 30 days: restocked ${num(m.r30)} items (${money(m.rc30, true)} at abroad prices${m.small30 ? `; plus ${num(m.small30)} in small restocks of 5 or fewer, not counted` : ''}), sold ${num(m.s30)} (${money(m.sv30, true)}), active on ${num(m.active)} days. In the database since ${new Date(m.first).toLocaleDateString()}.</div>` : '';
  const ev = m && m.ev.length ? `<div class="small" style="margin-top:6px"><b>Recent bazaar changes:</b> ${m.ev.slice().reverse().slice(0, 10).map(x => `<span class="${x.dq > 0 ? 'pos' : ''}">${x.dq > 0 ? '+' : ''}${num(x.dq)} ${esc(x.name)}${x.gone ? ' (sold out / removed)' : ''}${x.small ? ' (small, not counted)' : ''} · ${fmtAgo(x.at)}</span>`).join('; ')}</div>` : '';

  const rec = r.rec;
  let recHtml = `<div class="muted small">${r.live ? 'Travel record loads once per trip.' : 'Travel record loads during a trip.'}</div>`;
  if (rec) {
    const per = Object.entries(rec.per || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const max = per.length ? per[0][1] : 1;
    recHtml = `<div class="small"><b>${num(rec.now.items)}</b> items bought abroad in <b>${num(rec.now.trips)}</b> trips${rec.week ? `; last 7 days ${num(rec.week.items)} in ${num(rec.week.trips)}` : ''}. Defends lost abroad ${num(rec.now.defendsLost)}.</div>
      ${per.map(([n, v]) => `<div class="mug-part"><span>${esc(n)}</span><span class="mug-track"><span style="width:${Math.round(100 * v / max)}%"></span></span><span class="mono">${num(v)}</span></div>`).join('')}
      <div class="note">Loaded ${ago(rec.at)}.</div>`;
  }
  return `<div class="mug-detail">
    <div class="mug-dcol"><b class="small">For ${esc(f.country)}: ${s.total}/100</b> <span class="muted small">(items sold there)</span>${bars}<div class="small" style="margin-top:4px"><b>Overall: ${o.total}/100</b> <span class="muted">(every abroad item: trading ${Math.round(o.parts.trading)}, stock ${Math.round(o.parts.stock)}, activity ${Math.round(o.parts.activity)}, travel ${Math.round(o.parts.travel)}, cash ${Math.round(o.parts.cash)}, of 85, scaled)</span></div><div class="small" style="margin-top:8px">${lines.join('<br>')}</div>${job}${fight}</div>
    <div class="mug-dcol">${items}${act}${ev}</div>
    <div class="mug-dcol">${recHtml}</div>
  </div>`;
}

function renderMugger() {
  const el = panel('mugger');
  const f = S.features.mugger;
  if (!el) return;
  if (!f) { el.innerHTML = '<div class="card">Starting…</div>'; return; }
  const est = (S.features.ffscouter || {}).stats || {};
  const ffsKey = (S.features.ffscouter || {}).hasKey;
  const me = f.me && !f.me.denied && f.me.total ? f.me : null;
  const db = f.db || {};
  const sc = db.scan || {};
  const live = f.live;
  const flying = prefs.get('mugger.flying', true);
  const hosp = prefs.get('mugger.hosp', false);
  const sort = prefs.get('mugger.sort', 'score');
  let rows = f.rows.filter(r => !live || ((flying || r.place.kind !== 'flying') && (hosp || r.place.kind !== 'hospital')));
  const by = {
    score: (a, b) => b.score.total - a.score.total || b.overall.total - a.overall.total,
    overall: (a, b) => b.overall.total - a.overall.total || b.score.total - a.score.total,
    take: (a, b) => ((b.take && b.take.lo) || 0) - ((a.take && a.take.lo) || 0),
    trip: (a, b) => ((b.tripCash && b.tripCash.amount) || 0) - ((a.tripCash && a.tripCash.amount) || 0),
    ff: (a, b) => ((est[a.id] && est[a.id].ff) || 99) - ((est[b.id] && est[b.id].ff) || 99),
    bs: (a, b) => ((est[a.id] && est[a.id].bs) || 1e15) - ((est[b.id] && est[b.id].bs) || 1e15),
    landing: (a, b) => ((a.flight && a.flight.landHi) || 0) - ((b.flight && b.flight.landHi) || 0),
  };
  rows = rows.slice().sort(by[sort] || by.score);

  const opt = (v, l, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`;
  const trip = f.trip;
  const tripLine = trip
    ? `${trip.flying ? `Flying to <b>${esc(trip.country)}</b>` : `In <b>${esc(trip.country)}</b>`}${live ? ` · ${num(f.checked)}/${num(f.pool)} ${f.poolMode === 'paste' ? 'pasted people' : 'traders'} located` : !f.sweep ? ` · background checks off: <b>Scan</b> people on Torn's People list. Market database for ${esc(f.country)}:` : ` · showing ${esc(f.country)} from the database only (live checks are for ${esc(trip.country)})`}`
    : `In Torn · market database for <b>${esc(f.country)}</b> (no API calls)`;
  const dbLine = sc.running
    ? `Reading bazaars ${num(sc.done)}/${num(sc.total)} items…`
    : `${num(db.sellers || 0)} traders · ${num(db.days || 0)} day${db.days === 1 ? "" : "s"} of history${db.oldest ? ` since ${esc(db.oldest)}` : ''} · ${db.lastScan ? `read ${ago(db.lastScan)}` : 'not read yet'} · ${db.remote ? 'from the Mentat server' : 'collected on this device'}`;
  const watching = live && db.watching && db.watching.length ? ` · re-reading ${esc(db.watching.slice(0, 4).join(', '))}${db.watching.length > 4 ? ` +${db.watching.length - 4}` : ''} every 5 min` : '';
  const mug = f.mug || { mult: 1, looting: 0 };
  const mugLine = `Your mug: 5–10% × ${mug.mult.toFixed(2)} = <b>${pctTxt(0.05 * mug.mult)}–${pctTxt(0.10 * mug.mult)}</b> of cash on hand (Masterful Looting ${num(mug.looting)}/10${mug.lootingAuto ? (mug.merits && Number.isFinite(mug.merits.looting) ? ', from your merits' : ', merits read on your next trip') : ''}${mug.plunder ? `, Plunder ${mug.plunder}%` : ''})`;
  const meLine = f.me && f.me.denied ? '<span class="neg">Your battle stats need a Limited key.</span>'
    : me ? `Your battle stats <b>${num(me.total)}</b>` : (live ? '<span class="muted">Loading your battle stats…</span>' : '');
  const chips = live ? Object.entries(f.places || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
    const [p, fly] = k.split('|');
    return `<span class="chip-item" title="Checked traders ${fly ? 'flying to' : 'in'} ${esc(p)}">${fly ? '→ ' : ''}${esc(p)} <b>${n}</b></span>`;
  }).join('') : '';

  const head = live
    ? '<tr><th class="num">#</th><th>Player</th><th>Where</th><th class="num" title="Items of this country / every abroad item, 0–100">Score</th><th class="num" title="Est.: trip money while still flying out + bazaar and item market sales since leaving Torn">Cash on hand</th><th class="num" title="With your merits and Plunder">Mug take</th><th title="From the market database">Trading</th><th>Travel</th><th>Fight</th><th></th></tr>'
    : '<tr><th class="num">#</th><th>Player</th><th class="num" title="Items of this country / every abroad item, 0–100">Score</th><th class="num" title="Items a trip × the abroad price of what they stock most from this country">Cash a trip</th><th title="From the market database">Trading</th><th>Travel</th><th></th></tr>';
  const cols = live ? 10 : 7;
  const body = rows.length ? rows.map((r, i) => {
    const open = MUG_OPEN.has(r.id);
    const sub = [r.faction ? esc(r.faction.name) : (r.live ? 'No faction' : ''), r.age ? `${num(r.age)} days old` : ''].filter(Boolean).join(' · ');
    const who = `<td><div class="row" style="gap:6px">${avatar(r.id)}<div>${link(profileUrl(r.id), esc(r.name || `#${r.id}`))} <span class="muted small">[${r.id}]</span>${r.listed ? ' <span class="pill" title="On your Targets or Abroad list">listed</span>' : ''}${(f.myMugs && f.myMugs.ids && f.myMugs.ids[r.id]) ? ` <span class="pill bad" title="Protected until ${tct(f.myMugs.ids[r.id] + 12 * 3600e3).slice(0, 5)} TCT">mugged by you ${ago(f.myMugs.ids[r.id])}</span>` : ''}${sub ? `<div class="muted small">${sub}</div>` : ''}${mugLast(r)}</div></div></td>`;
    const acts = `<td class="mug-act">${live ? `<button class="primary" data-open="${esc(attackUrl(r.id))}" title="Opens the attack page in a Torn tab">Attack</button>` : ''}<button data-open="${esc(bazaarUrl(r.id))}" title="Their bazaar">Bazaar</button>${live && !r.listed ? `<button data-cmd="targets.add" data-arg="${r.id}" title="Add to your Abroad list">+ List</button>` : ''}${live ? `<button data-cmd="mugger.recheck" data-arg="${r.id}" title="Check where they are now">&#8635;</button>` : ''}</td>`;
    const tc = r.tripCash ? `<b>${money(r.tripCash.amount, true)}</b><div class="muted small">${num(Math.round(r.tripCash.items))} × ${esc(r.tripCash.name)}</div>` : r.tripUnknown ? `<span class="muted small" title="${esc(r.tripUnknown)}">not known</span>` : '<span class="muted small">–</span>';
    const cells = live
      ? `<td>${mugWhere(r)}</td><td class="num">${mugScore(r, f.country)}</td><td class="num">${mugCash(r)}</td><td class="num">${mugTake(r)}</td><td>${mugMarket(r.market, r)}</td><td>${mugTravel(r)}</td><td>${mugFight(r, est, me)}</td>`
      : `<td class="num">${mugScore(r, f.country)}</td><td class="num">${tc}</td><td>${mugMarket(r.market, r)}</td><td>${mugTravel(r)}</td>`;
    return `<tr class="clickable${open ? ' selected' : ''}" data-mug-row="${r.id}"><td class="num muted">${i + 1}</td>${who}${cells}${acts}</tr>${open ? `<tr class="detail"><td colspan="${cols}">${mugDetail(r, me, est, f)}</td></tr>` : ''}`;
  }).join('') : `<tr><td colspan="${cols}" class="muted" style="padding:14px">${live
    ? `Nobody from the ${num(f.pool)} ${f.poolMode === 'paste' ? 'people you pasted' : 'traders being checked'} is ${flying ? 'in or flying to' : 'in'} ${esc(f.country)} yet${f.checked < f.pool ? ` (${num(f.checked)}/${num(f.pool)} checked so far)` : ''}.`
    : db.sellers ? `No traders of ${esc(f.country)}'s items in the database yet.` : 'Market database empty: first read takes ~8 minutes.'}</td></tr>`;

  el.innerHTML = `
    ${mugScanCard(f)}
    <h3>Mugger <span class="muted small" style="text-transform:none;letter-spacing:0">${dbLine}${watching}</span></h3>
    <div class="card row between" style="flex-wrap:wrap">
      <span>${tripLine}${sc.error ? ` · <span class="neg">${esc(sc.error)}</span>` : ''}</span>
      <span>${meLine}${live && !ffsKey ? ' · <span class="muted">Add an FFScouter key in Settings for fight estimates</span>' : ''}${f.api ? ` · <span class="${f.api.n >= f.api.rate ? 'neg' : f.api.n >= f.api.rate * 0.8 ? 'mug-warn' : 'muted'}" title="Mugger's Torn calls in the last minute / its limit (Torn: 100/min per player)">API ${f.api.n}/${f.api.rate} this minute</span>` : ''}${f.myMugs && f.myMugs.denied ? ' · <span class="muted">Your own mugs need a Limited key</span>' : ''}</span>
    </div>
    <div class="toolbar">
      <label>Country <select id="mug-loc">${opt('auto', `Auto: your trip${trip ? ` (${trip.country})` : ''}`, f.choice)}${f.countries.map(c => opt(c, c, f.choice)).join('')}</select></label>
      <label title="Minimum abroad shop price">Items from <select id="mug-min">${[10000, 25000, 50000, 100000, 250000, 500000, 1000000].map(v => opt(v, money(v, true), f.settings.minCost)).join('')}</select></label>
      <label title="How many of the best traders Mentat checks with your API key during a trip">Check <select id="mug-pool">${[20, 40, 60, 100, 150].map(v => opt(v, `${v} traders`, f.settings.pool)).join('')}</select></label>
      <label title="Background checks while abroad: find which traders are in your country and estimate their cash on hand and mug take (about 1.2 calls a minute for each trader there). Off: use the People list's Scan buttons."><input type="checkbox" id="mug-sweep" ${f.sweep ? 'checked' : ''}> Background checks</label>
      <label title="How often players in your country are checked again (each check is one API call per player)">In your country every <select id="mug-here">${[1, 2, 3].map(v => opt(v, `${v} min`, f.settings.here)).join('')}</select></label>
      <label title="How often the item market sales of players in your country are checked (one API call per player)">Item market every <select id="mug-market">${[2, 5, 10].map(v => opt(v, `${v} min`, f.settings.market)).join('')}</select></label>
      <label title="Mugger's share of your Torn API calls per minute during a trip">Up to <select id="mug-rate">${[10, 20, 30, 40, 45].map(v => opt(v, `${v} calls/min`, f.settings.rate)).join('')}</select></label>
      <label title="Masterful Looting merit: +5% a level">Looting <select id="mug-loot">${opt('auto', 'from my merits', f.settings.looting)}${Array.from({ length: 11 }, (_, i) => opt(i, `${i}/10`, f.settings.looting)).join('')}</select></label>
      <label title="Weapon bonus: +20–49%">Plunder <select id="mug-plunder">${opt(0, 'none', f.settings.plunder)}${Array.from({ length: 30 }, (_, i) => opt(20 + i, `${20 + i}%`, f.settings.plunder)).join('')}</select></label>
    </div>
    <div class="note" style="margin-top:0">${mugLine} · 7★ Clothing Store −75%</div>
    ${mugShareCard(f)}
    ${live ? mugPasteCard(f) : ''}
    ${chips ? `<div class="chips" title="Where the checked traders are (→ = flying there)">${chips}</div>` : ''}
    ${live ? `<div class="toolbar">
      <label><input type="checkbox" id="mug-flying"${flying ? ' checked' : ''}> Include players flying in</label>
      <label><input type="checkbox" id="mug-hosp"${hosp ? ' checked' : ''}> Include hospital</label>
      <label>Sort <select id="mug-sort">${opt('score', `Score for ${f.country}`, sort)}${opt('overall', 'Overall score', sort)}${opt('take', 'Mug take', sort)}${opt('ff', 'Fair fight, easiest first', sort)}${opt('bs', 'Estimated stats, lowest first', sort)}${opt('landing', 'Landing soonest', sort)}</select></label>
      <span class="spacer"></span><button data-cmd="mugger.recheck" data-arg="0" title="Check where everyone is again">Re-check all</button>
    </div>` : `<div class="toolbar"><label>Sort <select id="mug-sort">${opt('score', `Score for ${f.country}`, sort)}${opt('overall', 'Overall score', sort)}${opt('trip', 'Cash a trip', sort)}</select></label></div>`}
    <table class="data mug-table">${head}${body}</table>
    ${live ? mugProtectedBox(f) : ''}
    <div class="note">Market database: bazaar listings of abroad items (Weav3r, every 30 minutes, 90 days) and Torn's bazaar directories (every 12 hours). Only while you're flying out or abroad does Mugger use your API key: where the best ${num(f.settings.pool)} traders for your country are (those in your country checked again every ${num(f.settings.here)} min, those flying in every 3, the rest every 20); for those near you, once per trip, their job, travel record and FFScouter estimate; every ${num(f.settings.market)} minutes, their item market revenue. Their bazaars are re-read every 5 minutes. Click a row for details.</div>`;

  const set = (id, key, conv) => { const s = $(id, el); if (s) s.addEventListener('change', e => cmd('settings.set', key, conv(e.target.value)).catch(() => {})); };
  set('#mug-loc', 'mugger.location', v => v);
  set('#mug-min', 'mugger.minCost', Number);
  set('#mug-pool', 'mugger.pool', Number);
  set('#mug-rate', 'mugger.rate', Number);
  set('#mug-here', 'mugger.here', Number);
  { const c = $('#mug-sweep', el); if (c) c.addEventListener('change', e => cmd('settings.set', 'mugger.sweep', e.target.checked).catch(() => {})); }
  set('#mug-market', 'mugger.market', Number);
  set('#mug-loot', 'mugger.looting', v => (v === 'auto' ? 'auto' : Number(v)));
  set('#mug-plunder', 'mugger.plunder', Number);
  const pref = (id, key) => { const c = $(id, el); if (c) c.addEventListener('change', e => { prefs.set(key, c.type === 'checkbox' ? e.target.checked : e.target.value); renderMugger(); }); };
  pref('#mug-flying', 'mugger.flying');
  pref('#mug-hosp', 'mugger.hosp');
  pref('#mug-sort', 'mugger.sort');
  { const d = $('details.mug-share', el); if (d) d.addEventListener('toggle', () => { MUG_SHARE_OPEN = d.open; }); }
  { const b = $('#mug-share-on', el); if (b) b.addEventListener('click', async () => {
    if (!$('#mug-share-agree', el).checked) { MUG_SHARE_MSG = 'Tick the box to agree first.'; renderMugger(); return; }
    b.disabled = true;
    const r = await cmd('mugger.share', true).catch(() => ({ error: "Couldn't turn it on." }));
    MUG_SHARE_MSG = r && r.error ? r.error : 'On: your mugs go to the faction from now on.';
    renderMugger();
  }); }
  { const b = $('#mug-share-off', el); if (b) b.addEventListener('click', async () => {
    if (!confirm('Stop sharing your mugs? Your mugs on the server are deleted.')) return;
    const r = await cmd('mugger.share', false).catch(() => ({ error: "Couldn't turn it off." }));
    MUG_SHARE_MSG = r && r.error ? r.error : 'Off: your mugs were deleted from the server.';
    renderMugger();
  }); }

  // The People list box. Buttons act on mousedown (keeping the box focused), so the page can't redraw
  // between pressing and releasing and swallow the click.
  const ta = $('#mug-paste', el);
  if (ta) {
    ta.addEventListener('paste', e => {
      const html = e.clipboardData && e.clipboardData.getData('text/html');
      const lines = html ? mugPeopleFromHtml(html) : '';
      if (!lines) return; // plain text: pasted as it is
      e.preventDefault();
      ta.value = (ta.value ? `${ta.value}\n` : '') + lines;
    });
    const btn = (id, fn) => { const b = $(id, el); if (b) b.addEventListener('mousedown', e => { e.preventDefault(); fn(); }); };
    btn('#mug-paste-add', async () => {
      const text = ta.value;
      if (!text.trim()) { MUG_PASTE_MSG = "Paste Torn's People list first."; ta.blur(); renderMugger(); return; }
      try {
        const r = await cmd('mugger.paste', text);
        MUG_PASTE_MSG = r && r.error ? r.error : `Added ${num(r.added)}${r.byName ? ` (${num(r.byName)} by name from the market database)` : ''}${r.lookups ? `; looking up ${num(r.lookups)} name${r.lookups === 1 ? '' : 's'} on Torn` : ''}. ${num(r.total)} on the list.`;
        if (r && !r.error) ta.value = '';
      } catch (e) { MUG_PASTE_MSG = "Couldn't add them."; }
      ta.blur();
      renderMugger();
    });
    btn('#mug-paste-clear', async () => {
      await cmd('mugger.pasteClear').catch(() => {});
      MUG_PASTE_MSG = 'List cleared: back to the best traders.';
      ta.value = '';
      ta.blur();
      renderMugger();
    });
  }
}

document.addEventListener('click', e => {
  const sc = e.target.closest('[data-mug-scan]');
  if (sc) { cmd('settings.set', 'mugger.profileScan', sc.dataset.mugScan === '1'); return; }
  const tr = e.target.closest('tr[data-mug-row]');
  if (!tr || e.target.closest('a, button, input, select')) return;
  const id = Number(tr.dataset.mugRow);
  if (MUG_OPEN.has(id)) MUG_OPEN.delete(id); else MUG_OPEN.add(id);
  renderMugger();
});
