'use strict';
/* global $, panel, esc, num, cmd, prefs, fmtAgo, link, profileUrl, countdown, navView, TRK_KINDS, trkCalc */
/* exported renderLdTracker, initLdTracker */
// Leadership → Dibs/Queue Tracker (the user's request, 2026-12-04): every member of the faction, their war
// activity, how they keep to dibs (tracker-math.js), and their place in the hit queue now.
// The current war refreshes every minute while this is on show.

const TR = { wars: null, war: 0, data: null, result: null, busy: false, err: '', open: new Set(), loadedAt: 0, timer: 0 };
const trOpts = () => Object.assign({ activeOnly: false, sort: 'warHits' }, prefs.get('lead.tracker', {}));
const trTime = t => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
const trPct = x => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);

async function trLoadWars() {
  if (TR.wars || TR.busy) return;
  TR.busy = true;
  try {
    const w = await cmd('trk.wars');
    TR.wars = [...(w.current ? [{ ...w.current, current: true }] : []), ...(w.past || []).filter(x => !w.current || x.id !== w.current.id)];
    if (!TR.war && TR.wars.length) TR.war = TR.wars[0].id;
  } catch (e) { TR.err = e.message; TR.wars = []; }
  TR.busy = false;
  trLoad();
}

async function trLoad() {
  if (!TR.war || TR.busy) return trRender();
  TR.busy = true; TR.err = '';
  trRender();
  try {
    TR.data = await cmd('trk.data', TR.war);
    TR.loadedAt = Date.now();
    trRecalc();
  } catch (e) { TR.err = String(e.message || e).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); }
  TR.busy = false;
  trRender();
}

function trRecalc() {
  const d = TR.data;
  if (!d) { TR.result = null; return; }
  TR.result = trkCalc({ attacks: d.attacks, srv: d.srv, enemyId: d.war.enemyId, from: d.war.start, to: d.to, now: d.srv.now || Date.now() });
}

function trRender() {
  const body = $('#ld-body');
  if (body && navView('leadership') === 'tracker') renderLdTracker(body);
}

function renderLdTracker(body) {
  if (!TR.wars) { body.innerHTML = '<div class="empty">Loading your faction\'s wars…</div>'; trLoadWars(); return; }
  const o = trOpts();
  const d = TR.data, r = TR.result;
  const warOpt = w => `<option value="${w.id}" ${w.id === TR.war ? 'selected' : ''}>${w.current ? (w.start > Date.now() ? 'Upcoming: ' : w.end && w.end < Date.now() ? '' : 'Now: ') : ''}${esc(w.opponent || `War ${w.id}`)} · ${new Date(w.start).toISOString().slice(0, 10)}</option>`;
  const kinds = TRK_KINDS;
  const sorters = {
    warHits: (a, b) => b.warHits - a.warHits, adherence: (a, b) => (a.adherence === null) - (b.adherence === null) || (a.adherence || 0) - (b.adherence || 0),
    bad: (a, b) => (b.k.sniped + b.k.undibbed) - (a.k.sniped + a.k.undibbed) || b.warHits - a.warHits, name: (a, b) => a.name.localeCompare(b.name),
    queue: (a, b) => (a.queue ? a.queue.pos : 999) - (b.queue ? b.queue.pos : 999) || b.warHits - a.warHits,
    order: (a, b) => b.queueOut - a.queueOut || b.warHits - a.warHits,
  };
  const rows = r ? r.rows.filter(x => !o.activeOnly || x.warHits || x.assists || x.losses || x.dibsMade || x.queue).sort(sorters[o.sort] || sorters.warHits) : [];
  const dot = s => `<span class="la-dot ${s === 'Online' ? 'on' : s === 'Idle' ? 'idle' : 'off'}"></span>`;
  const kindCell = (x, k, cls) => `<td class="num ${x.k[k] ? cls : 'muted'}">${x.k[k] || ''}</td>`;
  body.innerHTML = `
    <div class="toolbar">
      <label>War <select data-tr-war>${(TR.wars || []).map(warOpt).join('') || '<option value="0">No wars found</option>'}</select></label>
      <button data-tr-act="reload" ${TR.busy ? 'disabled' : ''}>${TR.busy ? 'Loading…' : 'Refresh'}</button>
      ${d ? `<span class="muted small">${d.war.live ? 'Live: refreshes every minute' : 'Finished war'} · checked ${fmtAgo(TR.loadedAt)}</span>` : ''}
      ${TR.err ? `<span class="neg small">${esc(TR.err)}</span>` : ''}
      <span style="flex:1"></span>
      <label class="row small"><input type="checkbox" data-tr-opt="activeOnly" ${o.activeOnly ? 'checked' : ''}> Only members with war activity</label>
      <label class="small">Sort <select data-tr-opt="sort">${[['warHits', 'War hits'], ['bad', 'Dibs breaches'], ['order', 'Out of turn'], ['adherence', 'Lowest adherence'], ['queue', 'Queue'], ['name', 'Name']].map(([v, l]) => `<option value="${v}" ${o.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div class="note small" style="margin-top:0">The rule: hit the player you dibbed; don't hit someone else's dib or an offline player without dibbing them. Online and idle players are fair game for anyone, dibs or not. While the hit queue is enforced (Queue mode, not Hit at will), chain hits should come in queue order: a hit is out of turn when someone ahead of the hitter hadn't just hit. Hits on online or idle players never count as out of turn: they're free game and should be hit as soon as possible. Each war hit is judged by the dibs at that moment and the target's online status from the Mentat server's checks of the enemy (about every 30 s in a war; "unknown" when none ran around then).${r && r.recordingSince ? ` Dibs and status are recorded from ${esc(new Date(r.recordingSince).toISOString().slice(0, 10))}.` : ''}</div>
    ${!d ? `<div class="empty">${TR.busy ? 'Loading the war: attacks with your key, dibs and status from the Mentat server…' : 'Pick a war.'}</div>` : `
    ${d.attacksOk ? '' : '<div class="note" style="border-color:var(--orange)">Your key can\'t read the faction\'s attack log (it needs faction API access), so hits can\'t be judged.</div>'}
    ${r && !r.covered && r.totals.warHits ? '<div class="note" style="border-color:var(--orange)">The Mentat server has no status checks of the enemy for this war (it started recording after it, or the server wasn\'t checking), so hits without a dib show as unknown.</div>' : ''}
    <div class="grid4" style="margin-bottom:8px">
      <div class="stat"><div class="k">War</div><div class="v small">vs ${esc(d.war.opponent)}</div><div class="small muted">${d.war.live ? (d.war.start > Date.now() ? `starts in ${countdown(d.war.start, 'now')}` : 'running') : `${trTime(d.war.start)} → ${trTime(d.war.end)} TCT`}</div></div>
      <div class="stat"><div class="k">War hits</div><div class="v">${num(r.totals.warHits)}</div><div class="small muted">${num(r.totals.dibs)} dibs made</div></div>
      <div class="stat"><div class="k">Dibs adherence</div><div class="v ${r.totals.adherence === null ? '' : r.totals.adherence >= 0.9 ? 'pos' : r.totals.adherence < 0.7 ? 'neg' : ''}">${trPct(r.totals.adherence)}</div><div class="small muted">of judged hits</div></div>
      <div class="stat"><div class="k">Breaches</div><div class="v ${r.totals.k.sniped + r.totals.k.undibbed ? 'neg' : ''}">${num(r.totals.k.sniped + r.totals.k.undibbed)}</div><div class="small muted">${num(r.totals.k.sniped)} sniped · ${num(r.totals.k.undibbed)} offline without dib</div></div>
      <div class="stat"><div class="k">Queue</div><div class="v small">${d.srv.queue.mode === 'will' ? 'Hit at will' : `${d.srv.queue.entries.length} waiting`}</div><div class="small ${r.totals.queueOut ? 'neg' : 'muted'}">${num(r.totals.queueOut)} out of turn${r.totals.queueOk ? ` · ${num(r.totals.queueOk)} in turn` : ''}</div></div>
    </div>
    <div class="table-wrap"><table class="data tr-table">
      <tr><th>Member</th><th>Now</th><th class="num">Queue</th><th class="num" title="Chain hits made out of turn while the queue was enforced (in turn in grey); hits on online or idle players don't count">Out of turn</th><th class="num">War hits</th><th class="num">Respect</th><th class="num">Assists</th><th class="num">Losses</th>
        ${kinds.map(([k, l, t]) => `<th class="num" title="${esc(t)}">${esc(l)}</th>`).join('')}
        <th class="num" title="Dibs made · used (hit while dibbed) · ran out or dropped unused">Dibs</th><th class="num" title="Good hits ÷ judged hits (own dib, online, online with others' dib) ÷ (those + sniped + offline without dib)">Adherence</th></tr>
      ${rows.map(x => `<tr data-tr-row="${x.id}" class="${TR.open.has(x.id) ? 'open' : ''}">
        <td>${link(profileUrl(x.id), esc(x.name))}${x.position ? `<div class="muted small">${esc(x.position)}</div>` : ''}</td>
        <td class="small">${x.last ? `${dot(x.last)}${esc(x.last)}` : ''}${x.state && x.state !== 'Okay' ? `<div class="muted small">${esc(x.state)}</div>` : ''}</td>
        <td class="num">${x.queue ? `<b>#${x.queue.pos}</b>${x.queue.targetName ? `<div class="muted small">→ ${esc(x.queue.targetName)}</div>` : ''}` : ''}</td>
        <td class="num">${x.queueOut ? `<b class="neg">${x.queueOut}</b>` : ''}${x.queueOk ? `<div class="muted small">${x.queueOk} in turn</div>` : ''}</td>
        <td class="num"><b>${x.warHits || ''}</b>${x.outside ? `<div class="muted small">+${x.outside} outside</div>` : ''}</td><td class="num">${x.respect ? num(x.respect) : ''}</td><td class="num">${x.assists || ''}</td><td class="num">${x.losses || ''}</td>
        ${kindCell(x, 'own', 'pos')}${kindCell(x, 'online', 'pos')}${kindCell(x, 'onlineDib', '')}${kindCell(x, 'sniped', 'neg')}${kindCell(x, 'undibbed', 'neg')}${kindCell(x, 'unknown', 'muted')}
        <td class="num small">${x.dibsMade ? `${x.dibsMade} · ${x.dibsUsed} · ${x.dibsUnused}` : ''}</td>
        <td class="num ${x.adherence === null ? 'muted' : x.adherence >= 0.9 ? 'pos' : x.adherence < 0.7 ? 'neg' : ''}"><b>${trPct(x.adherence)}</b></td></tr>
        ${TR.open.has(x.id) ? `<tr class="tr-detail"><td colspan="${10 + kinds.length}">${x.hits.length ? `<div class="tr-hits">${x.hits.slice(0, 80).map(h => {
          const k = kinds.find(z => z[0] === h.kind) || [h.kind, 'Outside hit', '', ''];
          const out = h.order && !h.order.ok;
          return `<div class="tr-hit ${out ? 'bad' : k[3]}"><span class="muted">${trTime(h.t)}</span> ${link(profileUrl(h.target), esc((d.targets || {})[h.target] || `#${h.target}`))} <b>${esc(k[1])}</b>${h.status ? ` <span class="muted">(${h.status})</span>` : ''}${h.dibBy.length ? ` <span class="muted">dibbed by ${h.dibBy.map(esc).join(', ')}</span>` : ''}${out ? ` <b class="neg">· out of turn</b> <span class="muted">${h.order.next ? `(${esc(h.order.next)} was next${h.order.inQueue ? '' : "; they weren't in the queue"})` : "(they weren't in the queue)"}</span>` : ''}</div>`;
        }).join('')}${x.hits.length > 80 ? `<div class="muted small">…and ${x.hits.length - 80} more</div>` : ''}</div>` : '<span class="muted">No war hits.</span>'}</td></tr>` : ''}`).join('')}
    </table></div>
    <div class="muted small" style="margin-top:6px">Click a member for their hits. "Now" and Queue are as of the last refresh.</div>`}`;
}

function initLdTracker(el) {
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-tr-war]')) { TR.war = Number(t.value); TR.data = null; TR.result = null; TR.open.clear(); trLoad(); return; }
    if (t.dataset.trOpt) {
      const o = trOpts();
      o[t.dataset.trOpt] = t.type === 'checkbox' ? t.checked : t.value;
      prefs.set('lead.tracker', o);
      trRecalc();
      trRender();
    }
  });
  el.addEventListener('click', e => {
    if (e.target.closest('a,button,select,input,label')) {
      const b = e.target.closest('[data-tr-act]');
      if (b && b.dataset.trAct === 'reload') trLoad();
      return;
    }
    const row = e.target.closest('[data-tr-row]');
    if (!row) return;
    const id = Number(row.dataset.trRow);
    if (TR.open.has(id)) TR.open.delete(id); else TR.open.add(id);
    trRender();
  });
  // The current war: refresh every minute while the tracker is on show.
  clearInterval(TR.timer);
  TR.timer = setInterval(() => {
    const p = panel('leadership');
    if (!p || !p.classList.contains('active') || navView('leadership') !== 'tracker' || document.hidden) return;
    if (TR.data && TR.data.war.live && !TR.busy && Date.now() - TR.loadedAt > 60e3) trLoad();
  }, 5e3);
}
