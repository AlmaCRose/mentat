'use strict';
/* global $, panel, esc, num, cmd, prefs, fmtAgo, link, profileUrl, countdown, navView, TRK_KINDS, trkCalc, trkGroupChains, trkChainMembers, trkChainTotals */
/* exported renderLdTracker, initLdTracker */
// Leadership → Chain Details (called Dibs/Queue Tracker until 2026-12-12; the user's requests 2026-12-04 and
// 2026-12-12): every member of the faction, their war activity, how they keep to dibs (tracker-math.js),
// their place in the hit queue now, and their chain figures. Pick a war (every chain that overlapped it,
// added up: a war can have several) or a chain that wasn't in a war (Torn records every chain of 10+ hits).
// A running war or chain refreshes every minute while this is on show.

const TR = { list: null, sel: '', data: null, result: null, chain: null, busy: false, err: '', open: new Set(), loadedAt: 0, timer: 0 };
const trOpts = () => Object.assign({ activeOnly: false, sort: 'warHits' }, prefs.get('lead.tracker', {}));
const trTime = t => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
const trPct = x => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const trDate = ms => new Date(ms).toISOString().slice(0, 10);

async function trLoadWars() {
  if (TR.list || TR.busy) return;
  TR.busy = true;
  try {
    const w = await cmd('trk.wars');
    const wars = [...(w.current ? [{ ...w.current, current: true }] : []), ...(w.past || []).filter(x => !w.current || x.id !== w.current.id)];
    const g = trkGroupChains(w.chains || [], wars);
    TR.list = { wars, chains: g.alone, byWar: g.byWar };
    if (!TR.sel) TR.sel = wars.length ? `w:${wars[0].id}` : g.alone.length ? `c:${g.alone[0].id}` : '';
  } catch (e) { TR.err = e.message; TR.list = { wars: [], chains: [], byWar: {} }; }
  TR.busy = false;
  trLoad();
}

async function trLoad() {
  if (!TR.sel || TR.busy) return trRender();
  TR.busy = true; TR.err = '';
  trRender();
  try {
    TR.data = await cmd('trk.data', TR.sel);
    TR.loadedAt = Date.now();
    trRecalc();
  } catch (e) { TR.err = String(e.message || e).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); }
  TR.busy = false;
  trRender();
}

function trRecalc() {
  const d = TR.data;
  if (!d) { TR.result = null; TR.chain = null; return; }
  TR.result = trkCalc({ attacks: d.attacks, srv: d.srv, enemyId: d.war.enemyId, from: d.war.start, to: d.to, now: d.srv.now || Date.now() });
  TR.chain = { members: trkChainMembers(d.chains), totals: trkChainTotals(d.chains), reports: d.chains || [] };
}

function trRender() {
  const body = $('#ld-body');
  if (body && navView('leadership') === 'tracker') renderLdTracker(body);
}

function renderLdTracker(body) {
  if (!TR.list) { body.innerHTML = '<div class="empty">Loading your faction\'s wars and chains…</div>'; trLoadWars(); return; }
  const o = trOpts();
  const d = TR.data, r = TR.result, ch = TR.chain;
  const isChain = !!(d && d.war.chain);
  const now = Date.now();
  const byWar = TR.list.byWar || {};
  const warOpt = w => { const n = (byWar[w.id] || []).length; return `<option value="w:${w.id}" ${`w:${w.id}` === TR.sel ? 'selected' : ''}>${w.current ? (w.start > now ? 'Upcoming: ' : w.end && w.end < now ? '' : 'Now: ') : ''}vs ${esc(w.opponent || `War ${w.id}`)} · ${trDate(w.start)}${n ? ` · ${n} chain${n === 1 ? '' : 's'}` : ''}</option>`; };
  const chainOpt = c => `<option value="c:${c.id}" ${`c:${c.id}` === TR.sel ? 'selected' : ''}>${c.running ? 'Now: ' : ''}${trDate(c.start * 1000)} · ${num(c.chain)} hits${c.respect ? ` · ${num(Math.round(c.respect))} respect` : ''}</option>`;
  const picker = `${TR.list.wars.length ? `<optgroup label="Wars">${TR.list.wars.map(warOpt).join('')}</optgroup>` : ''}${TR.list.chains.length ? `<optgroup label="Chains (not in a war)">${TR.list.chains.map(chainOpt).join('')}</optgroup>` : ''}` || '<option value="">No wars or chains found</option>';
  const kinds = TRK_KINDS;
  const cm = id => (ch && ch.members.get(id)) || null;
  const sorters = {
    warHits: (a, b) => b.warHits - a.warHits, adherence: (a, b) => (a.adherence === null) - (b.adherence === null) || (a.adherence || 0) - (b.adherence || 0),
    bad: (a, b) => (b.k.sniped + b.k.undibbed) - (a.k.sniped + a.k.undibbed) || b.warHits - a.warHits, name: (a, b) => a.name.localeCompare(b.name),
    queue: (a, b) => (a.queue ? a.queue.pos : 999) - (b.queue ? b.queue.pos : 999) || b.warHits - a.warHits,
    order: (a, b) => b.queueOut - a.queueOut || b.warHits - a.warHits,
    chainHits: (a, b) => ((cm(b.id) || {}).hits || 0) - ((cm(a.id) || {}).hits || 0) || b.warHits - a.warHits,
    chainRespect: (a, b) => ((cm(b.id) || {}).respect || 0) - ((cm(a.id) || {}).respect || 0),
  };
  const sortList = isChain ? [['chainHits', 'Chain hits'], ['chainRespect', 'Respect'], ['order', 'Out of turn'], ['queue', 'Queue'], ['name', 'Name']]
    : [['warHits', 'War hits'], ['chainHits', 'Chain hits'], ['bad', 'Dibs breaches'], ['order', 'Out of turn'], ['adherence', 'Lowest adherence'], ['queue', 'Queue'], ['name', 'Name']];
  const sortKey = sortList.some(x => x[0] === o.sort) ? o.sort : sortList[0][0];
  const active = x => x.warHits || x.assists || x.losses || x.dibsMade || x.queue || x.queueOut || (cm(x.id) || {}).hits;
  const rows = r ? r.rows.filter(x => !o.activeOnly || active(x)).sort(sorters[sortKey]) : [];
  const dot = s => `<span class="la-dot ${s === 'Online' ? 'on' : s === 'Idle' ? 'idle' : 'off'}"></span>`;
  const kindCell = (x, k, cls) => `<td class="num ${x.k[k] ? cls : 'muted'}">${x.k[k] || ''}</td>`;
  const t = ch ? ch.totals : null;
  const chainCard = t ? `<div class="stat"><div class="k">${isChain ? 'Chain' : t.chains === 1 ? 'Chain' : `${t.chains} chains`}</div><div class="v">${num(t.hits)} hits</div><div class="small muted">${num(Math.round(t.respect))} respect · best ${num(t.best)}</div></div>` : '';
  const chainList = !isChain && t && t.chains ? `<div class="table-wrap" style="margin-bottom:8px"><table class="data"><tr><th>Chain</th><th>From → to (TCT)</th><th class="num">Hits</th><th class="num">Respect</th><th class="num">War hits</th><th class="num">Bonuses</th></tr>${ch.reports.map((c, i) => `<tr><td>#${i + 1}${c.end ? '' : ' <span class="pos small">running</span>'}</td><td class="small">${trTime(c.start * 1000)} → ${c.end ? trTime(c.end * 1000) : 'now'}</td><td class="num">${num(c.length)}</td><td class="num">${num(Math.round(c.respect))}</td><td class="num">${num(c.war)}</td><td class="num">${num((c.bonuses || []).length)}</td></tr>`).join('')}</table></div>` : '';
  const chainCells = x => { const m = cm(x.id); return `<td class="num"><b>${m && m.hits ? num(m.hits) : ''}</b>${m && m.best ? `<div class="muted small">best ${num(m.best)}</div>` : ''}</td>${isChain ? `<td class="num">${m && m.respect ? num(m.respect) : ''}</td>` : ''}<td class="num">${m && m.bonuses ? m.bonuses : ''}</td>`; };
  const cols = isChain ? 9 : 12 + kinds.length;
  body.innerHTML = `
    <div class="toolbar">
      <label>Show <select data-tr-sel>${picker}</select></label>
      <button data-tr-act="reload" ${TR.busy ? 'disabled' : ''}>${TR.busy ? 'Loading…' : 'Refresh'}</button>
      ${d ? `<span class="muted small">${d.war.live ? 'Live: refreshes every minute' : isChain ? 'Finished chain' : 'Finished war'} · checked ${fmtAgo(TR.loadedAt)}</span>` : ''}
      ${TR.err ? `<span class="neg small">${esc(TR.err)}</span>` : ''}
      <span style="flex:1"></span>
      <label class="row small"><input type="checkbox" data-tr-opt="activeOnly" ${o.activeOnly ? 'checked' : ''}> Only active members</label>
      <label class="small">Sort <select data-tr-opt="sort">${sortList.map(([v, l]) => `<option value="${v}" ${sortKey === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="note small" style="margin-top:0">${isChain ? 'A chain outside a war: Torn\'s chain report, and chain hits out of turn while the queue was in Queue mode.' : 'Breach: hitting someone else\'s dib, or an offline player without a dib. Online and idle players are fair game. Out of turn (Queue mode): a chain hit while someone ahead hadn\'t just hit; online and idle targets don\'t count. Chain figures add up every chain that overlapped the war.'}${r && r.recordingSince ? ` Dibs, queue and status recorded from ${esc(trDate(r.recordingSince))}.` : ''}</div>
    ${!d ? `<div class="empty">${TR.busy ? 'Loading: attacks and chain reports with your key, dibs and queue from the Mentat server…' : 'Pick a war or a chain.'}</div>` : `
    ${d.attacksOk ? '' : '<div class="note" style="border-color:var(--orange)">Your key can\'t read the faction\'s attack log (it needs faction API access), so hits can\'t be judged.</div>'}
    ${!isChain && r && !r.covered && r.totals.warHits ? '<div class="note" style="border-color:var(--orange)">No server status checks of the enemy for this war: hits without a dib show as unknown.</div>' : ''}
    <div class="grid4" style="margin-bottom:8px">
      ${isChain
        ? `<div class="stat"><div class="k">When</div><div class="v small">${trTime(d.war.start)}${d.war.end ? ` → ${trTime(d.war.end)}` : ' → now'}</div><div class="small muted">TCT</div></div>
      ${chainCard}
      <div class="stat"><div class="k">Bonuses</div><div class="v">${num(t ? t.bonuses : 0)}</div><div class="small muted">${t && t.bonusRespect ? `${num(t.bonusRespect)} respect` : ''}</div></div>
      <div class="stat"><div class="k">Members</div><div class="v">${num(t ? t.members : 0)}</div><div class="small muted">${t ? `${num(t.losses)} losses · ${num(t.assists)} assists` : ''}</div></div>
      <div class="stat"><div class="k">Queue</div><div class="v small">${d.srv.queue.mode === 'will' ? 'Hit at will' : `${d.srv.queue.entries.length} waiting`}</div><div class="small ${r.totals.queueOut ? 'neg' : 'muted'}">${num(r.totals.queueOut)} out of turn${r.totals.queueOk ? ` · ${num(r.totals.queueOk)} in turn` : ''}</div></div>`
        : `<div class="stat"><div class="k">War</div><div class="v small">vs ${esc(d.war.opponent)}</div><div class="small muted">${d.war.live ? (d.war.start > now ? `starts in ${countdown(d.war.start, 'now')}` : 'running') : `${trTime(d.war.start)} → ${trTime(d.war.end)} TCT`}</div></div>
      ${chainCard}
      <div class="stat"><div class="k">War hits</div><div class="v">${num(r.totals.warHits)}</div><div class="small muted">${num(r.totals.dibs)} dibs made</div></div>
      <div class="stat"><div class="k">Dibs adherence</div><div class="v ${r.totals.adherence === null ? '' : r.totals.adherence >= 0.9 ? 'pos' : r.totals.adherence < 0.7 ? 'neg' : ''}">${trPct(r.totals.adherence)}</div><div class="small muted">of judged hits</div></div>
      <div class="stat"><div class="k">Breaches</div><div class="v ${r.totals.k.sniped + r.totals.k.undibbed ? 'neg' : ''}">${num(r.totals.k.sniped + r.totals.k.undibbed)}</div><div class="small muted">${num(r.totals.k.sniped)} sniped · ${num(r.totals.k.undibbed)} offline without dib</div></div>
      <div class="stat"><div class="k">Queue</div><div class="v small">${d.srv.queue.mode === 'will' ? 'Hit at will' : `${d.srv.queue.entries.length} waiting`}</div><div class="small ${r.totals.queueOut ? 'neg' : 'muted'}">${num(r.totals.queueOut)} out of turn${r.totals.queueOk ? ` · ${num(r.totals.queueOk)} in turn` : ''}</div></div>`}
    </div>
    ${chainList}
    <div class="table-wrap"><table class="data tr-table">
      <tr><th>Member</th><th>Now</th><th class="num">Queue</th><th class="num" title="Chain hits out of turn in Queue mode (in turn in grey); online and idle targets excluded">Out of turn</th>
        <th class="num" title="Chain hits (left, mugged or hospitalised) from Torn's chain reports">Chain hits</th>${isChain ? '<th class="num">Respect</th>' : ''}<th class="num" title="Chain bonus hits">Bonuses</th>
        ${isChain ? '<th class="num">Assists</th><th class="num">Losses</th>' : `<th class="num">War hits</th><th class="num">Respect</th><th class="num">Assists</th><th class="num">Losses</th>
        ${kinds.map(([k, l, tt]) => `<th class="num" title="${esc(tt)}">${esc(l)}</th>`).join('')}
        <th class="num" title="Dibs made · used (hit while dibbed) · ran out or dropped unused">Dibs</th><th class="num" title="Good hits ÷ judged hits (own dib, online, online with others' dib) ÷ (those + sniped + offline without dib)">Adherence</th>`}</tr>
      ${rows.map(x => { const m = cm(x.id); return `<tr data-tr-row="${x.id}" class="${TR.open.has(x.id) ? 'open' : ''}">
        <td>${link(profileUrl(x.id), esc(x.name))}${x.position ? `<div class="muted small">${esc(x.position)}</div>` : ''}</td>
        <td class="small">${x.last ? `${dot(x.last)}${esc(x.last)}` : ''}${x.state && x.state !== 'Okay' ? `<div class="muted small">${esc(x.state)}</div>` : ''}</td>
        <td class="num">${x.queue ? `<b>#${x.queue.pos}</b>${x.queue.targetName ? `<div class="muted small">→ ${esc(x.queue.targetName)}</div>` : ''}` : ''}</td>
        <td class="num">${x.queueOut ? `<b class="neg">${x.queueOut}</b>` : ''}${x.queueOk ? `<div class="muted small">${x.queueOk} in turn</div>` : ''}</td>
        ${chainCells(x)}
        ${isChain ? `<td class="num">${m && m.assists ? m.assists : ''}</td><td class="num">${m && m.losses ? m.losses : ''}</td>` : `<td class="num"><b>${x.warHits || ''}</b>${x.outside ? `<div class="muted small">+${x.outside} outside</div>` : ''}</td><td class="num">${x.respect ? num(x.respect) : ''}</td><td class="num">${x.assists || ''}</td><td class="num">${x.losses || ''}</td>
        ${kindCell(x, 'own', 'pos')}${kindCell(x, 'online', 'pos')}${kindCell(x, 'onlineDib', '')}${kindCell(x, 'sniped', 'neg')}${kindCell(x, 'undibbed', 'neg')}${kindCell(x, 'unknown', 'muted')}
        <td class="num small">${x.dibsMade ? `${x.dibsMade} · ${x.dibsUsed} · ${x.dibsUnused}` : ''}</td>
        <td class="num ${x.adherence === null ? 'muted' : x.adherence >= 0.9 ? 'pos' : x.adherence < 0.7 ? 'neg' : ''}"><b>${trPct(x.adherence)}</b></td>`}</tr>
        ${TR.open.has(x.id) ? `<tr class="tr-detail"><td colspan="${cols}">${x.hits.length ? `<div class="tr-hits">${x.hits.slice(0, 80).map(h => {
          const k = kinds.find(z => z[0] === h.kind) || [h.kind, 'Outside hit', '', ''];
          const out = h.order && !h.order.ok;
          return `<div class="tr-hit ${out ? 'bad' : k[3]}"><span class="muted">${trTime(h.t)}</span> ${link(profileUrl(h.target), esc((d.targets || {})[h.target] || `#${h.target}`))} <b>${esc(k[1])}</b>${h.status ? ` <span class="muted">(${h.status})</span>` : ''}${h.dibBy.length ? ` <span class="muted">dibbed by ${h.dibBy.map(esc).join(', ')}</span>` : ''}${out ? ` <b class="neg">· out of turn</b> <span class="muted">${h.order.next ? `(${esc(h.order.next)} was next${h.order.inQueue ? '' : "; they weren't in the queue"})` : "(they weren't in the queue)"}</span>` : ''}</div>`;
        }).join('')}${x.hits.length > 80 ? `<div class="muted small">…and ${x.hits.length - 80} more</div>` : ''}</div>` : `<span class="muted">${isChain ? 'No hits out of turn.' : 'No war hits.'}</span>`}</td></tr>` : ''}`; }).join('')}
    </table></div>
    <div class="muted small" style="margin-top:6px">Click a member for their ${isChain ? 'hits out of turn' : 'hits'}.</div>`}`;
}

function initLdTracker(el) {
  el.addEventListener('change', e => {
    const tg = e.target;
    if (tg.matches('[data-tr-sel]')) { TR.sel = tg.value; TR.data = null; TR.result = null; TR.chain = null; TR.open.clear(); trLoad(); return; }
    if (tg.dataset.trOpt) {
      const o = trOpts();
      o[tg.dataset.trOpt] = tg.type === 'checkbox' ? tg.checked : tg.value;
      prefs.set('lead.tracker', o);
      trRecalc();
      trRender();
    }
  });
  el.addEventListener('click', e => {
    if (e.target.closest('a,button,select,input,label')) {
      const b = e.target.closest('[data-tr-act]');
      if (b && b.dataset.trAct === 'reload') { TR.list = null; trLoadWars(); }
      return;
    }
    const row = e.target.closest('[data-tr-row]');
    if (!row) return;
    const id = Number(row.dataset.trRow);
    if (TR.open.has(id)) TR.open.delete(id); else TR.open.add(id);
    trRender();
  });
  // A running war or chain: refresh every minute while this is on show.
  clearInterval(TR.timer);
  TR.timer = setInterval(() => {
    const p = panel('leadership');
    if (!p || !p.classList.contains('active') || navView('leadership') !== 'tracker' || document.hidden) return;
    if (TR.data && TR.data.war.live && !TR.busy && Date.now() - TR.loadedAt > 60e3) trLoad();
  }, 5e3);
}
