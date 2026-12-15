'use strict';
/* global $, panel, esc, cmd, prefs, fmtAgo, link, profileUrl, countdown, navView, tct, loadCatalog, itemName, itemLink, itemIcon, ocAnalyze, ocHistory, ocShuffle */
/* exported renderLdOc, initLdOc */
// Leadership → OC manager (the user's request, 2026-12-15): the faction's organized crimes, who's in
// each slot, and flags: success chance below the threshold, a missing item, members not in an OC.
// 2026-12-15 (the user): two lists, Recruiting (fewest open slots first) and In progress (least time
// left first), each OC collapsible (closed when it has no flags and every slot filled); suggestions
// to shuffle people so more OCs fill (ocShuffle); and an OC history per member (ocHistory).
// For leadership and the players an admin made OC managers (Leadership → Access). The Mentat server
// reads the OCs with its key (server/oc.js); oc-math.js finds the flags. Refreshes every minute
// while on show.

const OC = { view: null, result: null, busy: false, err: '', loadedAt: 0, timer: 0, editing: false, dirty: false, open: new Map(), hist: null, histBusy: false, histErr: '', histAt: 0, shuffle: null };
const ocOpts = () => { const o = Object.assign({ days: 30, hsort: 'inOc' }, prefs.get('lead.oc', {})); o.days = Number(o.days) || 30; return o; };
const ocDay = ms => new Date(ms).toUTCString().slice(5, 11);
// Days once it's over two days ("12d ago", not "288h ago").
const ocAgo = ms => { const d = (Date.now() - ms) / 86400e3; return d >= 2 ? `${Math.floor(d)}d ago` : fmtAgo(ms); };
// A length of time: "3d 4h", "5h", "40m".
const ocDur = ms => { const m = Math.round(ms / 60e3); return m >= 2880 ? `${Math.floor(m / 1440)}d` : m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h` : `${m}m`; };
const ocClean = e => String((e && e.message) || e).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, '');

async function ocLoad(fresh = false) {
  if (OC.busy) return;
  OC.busy = true; OC.err = '';
  ocRender();
  try {
    const [v] = await Promise.all([cmd('oc.view', fresh), loadCatalog().catch(() => null)]);
    OC.view = v;
    OC.loadedAt = Date.now();
    ocWork();
  } catch (e) { OC.err = ocClean(e); }
  OC.busy = false;
  ocRender();
}

// Each member's last OC from the history once it's here (completed and expired; the list's order
// and the history table then agree), else the server's last completed one. Then the flags.
function ocWork() {
  if (!OC.view) return;
  const lastOf = new Map();
  for (const x of (OC.hist && OC.hist.crimes) || []) for (const [id] of x.members || []) if (!lastOf.has(id) || lastOf.get(id).at < x.at) lastOf.set(id, { at: x.at, name: x.name, status: x.status });
  if (lastOf.size) for (const m of OC.view.members) m.lastOc = lastOf.get(m.id) || m.lastOc || null;
  OC.result = ocAnalyze(OC.view, Date.now());
}

// A TCT time, with the date when it isn't today.
const ocT = ms => `${tct(ms)}${new Date(ms).toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10) ? ` ${ocDay(ms)}` : ''}`;
// Where someone is ("in China", "in hospital", "flying to China") and the late text for a flag.
function ocAwayWhere(a) {
  return a.kind === 'abroad' ? `in ${a.country || 'another country'}` : a.kind === 'hospital' ? 'in hospital' : a.kind === 'jail' ? 'in jail' : a.kind === 'federal' ? 'in federal jail'
    : a.kind === 'flyingOut' ? `flying to ${a.country || 'another country'}` : a.kind === 'flyingBack' ? `flying back from ${a.country || 'abroad'}` : 'flying';
}
function ocLateText(f) {
  const a = f.away;
  const back = ['hospital', 'jail', 'federal'].includes(a.kind) ? `out ${ocT(a.earliest)} TCT` : f.sure ? `back ${ocT(a.earliest)} TCT at the earliest` : `back by ${ocT(a.latest)} TCT`;
  const ready = f.crime.readyAt <= Date.now() ? 'OC ready now' : `OC ready ${ocT(f.crime.readyAt)}`;
  return `<b class="neg">${f.sure ? `Late ≥${ocDur(f.by)}` : 'May be late'}</b> <span class="muted">${esc(ocAwayWhere(a))} · ${back}${a.kind === 'abroad' ? ' (airstrip)' : ''} · ${ready}</span>`;
}

function ocRender() {
  const body = $('#ld-body');
  if (body && navView('leadership') === 'oc' && !OC.editing && !OC.dirty) renderLdOc(body);
}

const ocDot = s => `<span class="la-dot ${s === 'Online' ? 'on' : s === 'Idle' ? 'idle' : 'off'}"></span>`;
const ocNow = m => (m && m.state && m.state !== 'Okay' ? `<div class="muted small">${esc(m.description || m.state)}</div>` : '');
const ocLastOc = m => (m.lastOc ? `${esc(ocAgo(m.lastOc.at))}<div class="muted small">${esc(m.lastOc.name)}${m.lastOc.status === 'Failure' ? ' · failed' : m.lastOc.status === 'Expired' ? ' · expired' : ''}</div>` : '<span class="muted">none seen</span>');

function renderLdOc(body) {
  if (!OC.view && !OC.err) { body.innerHTML = '<div class="empty">Loading your faction\'s OCs…</div>'; ocLoad(); return; }
  if (!OC.hist && !OC.histBusy) ocLoadHistory();
  const v = OC.view || { crimes: [], members: [], settings: { minCpr: 70, perCrime: {} } };
  const r = OC.result || ocAnalyze(v);
  const o = ocOpts();
  const c = r.counts;
  const st = v.settings;
  // Every OC Torn has (with its level), plus any running or saved that the list lacks.
  const levelOf = new Map((v.catalog || []).map(([n, l]) => [n, l]));
  for (const x of r.crimes) if (!levelOf.has(x.name)) levelOf.set(x.name, x.difficulty);
  for (const n of Object.keys(st.perCrime || {})) if (!levelOf.has(n)) levelOf.set(n, 0);
  const names = [...levelOf.keys()].sort((a, b) => levelOf.get(a) - levelOf.get(b) || a.localeCompare(b));
  const ign = st.ignoreLevels || [];
  const levels = [...new Set([...levelOf.values(), ...ign])].filter(l => l > 0).sort((a, b) => a - b);
  const memberOf = id => v.members.find(m => m.id === id);
  const hist = OC.hist ? ocHistory(OC.hist.crimes, r.crimes, v.members, o.days, Date.now(), OC.hist.from) : null;
  const sh = hist ? ocShuffle(r, new Map(hist.map(h => [h.id, h.top]))) : null;

  OC.shuffle = sh;
  const tile = (k, val, sub, cls = '') => `<div class="stat"><div class="k">${k}</div><div class="v ${cls}">${val}</div><div class="small muted">${sub}</div></div>`;
  const slotRow = (cr, s) => {
    const m = s.user ? memberOf(s.user.id) : null;
    return `<tr class="${s.low || s.missing || s.late ? 'oc-bad' : ''}">
      <td>${esc(s.pos)}</td>
      <td>${s.user ? `${m ? ocDot(m.last) : ''}${link(profileUrl(s.user.id), esc((m && m.name) || s.user.name))}${ocNow(m)}` : '<span class="muted">open</span>'}</td>
      <td class="num">${s.user && s.cpr !== null ? (cr.ignored ? `<span class="muted">${s.cpr}%</span>` : `<b class="${s.low ? 'neg' : ''}">${s.cpr}%</b>`) : ''}</td>
      <td>${s.item ? `<span class="${s.user && !s.item.have ? 'neg' : s.item.have && s.user ? 'pos' : 'muted'}">${s.user ? (s.item.have ? '✓' : '✗') : ''}</span> ${itemIcon(s.item.id)}${itemLink(s.item.id, esc(itemName(s.item.id)))}${s.item.reusable ? '' : ' <span class="muted small">single use</span>'}` : ''}</td>
      <td class="num">${s.user ? `${Math.round(s.user.progress)}%` : ''}</td></tr>`;
  };
  // Collapsed when there's nothing to see: no flags and every slot filled (the user's rule). A row
  // someone opened or closed stays that way across refreshes.
  const isOpen = cr => (OC.open.has(cr.id) ? OC.open.get(cr.id) : cr.issues > 0 || cr.open > 0);
  // Each OC is a box: a header (name, level, problem pills; timing; a bar for slots filled while
  // recruiting, planning done while in progress) over its slots.
  const crimeRow = cr => {
    const prog = cr.status === 'Planning';
    const bar = prog ? cr.progress : (cr.filled / Math.max(1, cr.slots.length)) * 100;
    const pills = [
      cr.late ? `<span class="pill bad">${cr.lateBy ? `late ≥${ocDur(cr.lateBy)}` : 'may be late'}</span>` : '',
      cr.low ? `<span class="pill bad">${cr.low} low</span>` : '',
      cr.missing ? `<span class="pill warn">${cr.missing} missing item${cr.missing === 1 ? '' : 's'}</span>` : '',
      prog && cr.ready && !cr.late ? '<span class="pill warn">past ready</span>' : '',
    ].join('');
    return `<details class="oc-row${cr.issues ? ' oc-has' : ''}" data-oc-id="${cr.id}"${isOpen(cr) ? ' open' : ''}>
    <summary>
      <div class="oc-top"><span class="oc-chev" aria-hidden="true"></span><b class="oc-title">${esc(cr.name)}</b><span class="pill">Level ${cr.difficulty}</span><span class="oc-pills">${pills}</span></div>
      <div class="oc-sub small"><span>${prog
        ? (cr.ready ? `<span class="neg">ready ${esc(fmtAgo(cr.readyAt))}</span>` : cr.readyAt ? `ready in <b>${countdown(cr.readyAt, 'now')}</b> <span class="muted">· ${tct(cr.readyAt)} TCT</span>` : '')
        : `<b>${cr.filled}/${cr.slots.length}</b> filled · <b>${cr.open}</b> open <span class="muted">· expires in ${countdown(cr.expiredAt, 'now')}</span>`}</span>
        <span class="muted">${prog ? `planned ${Math.round(cr.progress)}% · ` : ''}${cr.ignored ? 'success not checked' : `min ${cr.need}%`}</span></div>
      <div class="oc-bar"><i style="width:${Math.max(0, Math.min(100, bar)).toFixed(1)}%"></i></div>
    </summary>
    <table class="data oc-slots"><tr><th>Role</th><th>Member</th><th class="num">Success</th><th>Item</th><th class="num">Planned</th></tr>
      ${cr.slots.map(s => slotRow(cr, s)).join('')}</table></details>`;
  };
  const flagRow = f => `<tr>
    <td>${ocDot(f.member.last)}${link(profileUrl(f.member.id), esc(f.member.name))}${ocNow(f.member)}</td>
    <td>${f.kind === 'late' ? ocLateText(f) : f.kind === 'cpr' ? `<b class="neg">${f.cpr}%</b> <span class="muted">min ${f.need}%</span>` : `<b class="neg">Missing</b> ${itemIcon(f.itemId)}${itemLink(f.itemId, `<b>${esc(itemName(f.itemId))}</b>`)}${f.reusable ? '' : ' <span class="muted small">single use</span>'}`}</td>
    <td>${esc(f.crime.name)} <span class="muted small">· ${esc(f.slot.pos)}</span></td>
    <td class="small">${f.crime.status === 'Planning' ? (f.crime.readyAt ? (f.crime.readyAt <= Date.now() ? '<span class="neg">ready</span>' : `ready in ${countdown(f.crime.readyAt, 'now')}`) : 'in progress') : 'recruiting'}</td></tr>`;
  const freeRow = (m, excused) => `<tr>
    <td>${ocDot(m.last)}${link(profileUrl(m.id), esc(m.name))}${m.position ? `<div class="muted small">${esc(m.position)}</div>` : ''}</td>
    <td class="small">${esc(m.last)}${m.lastAt ? ` · ${esc(ocAgo(m.lastAt))}` : ''}${ocNow(m)}</td>
    <td class="small">${ocLastOc(m)}</td>
    <td class="num">${m.days}</td>
    <td>${excused ? `<span class="muted small">${esc(m.excuse.note || 'excused')}${m.excuse.by ? ` · ${esc(m.excuse.by)}` : ''}</span> <button class="small" data-oc-excuse="${m.id}" data-on="0">Un-excuse</button>`
      : `<button class="small" data-oc-excuse="${m.id}" data-on="1" title="Leave them off this list">Excuse</button>`}</td></tr>`;
  const who = (id, name) => link(profileUrl(id), esc((memberOf(id) || {}).name || name));
  const shuffleHtml = !sh ? '' : sh.plans.length ? `
    <h3>Suggestions <span class="muted small">fills ${sh.filled} OC${sh.filled === 1 ? '' : 's'}</span></h3>
    <div class="oc-plans">${sh.plans.map(p => `<div class="oc-plan"><b>${esc(p.oc.name)}</b> <span class="muted small">level ${p.oc.difficulty} · ${p.oc.open} open</span>
      <ul>${p.moves.map(m => `<li>${who(m.id, m.name)} → <b>${esc(m.to)}</b>${m.from ? ` <span class="muted">from ${esc(m.from.oc.name)} (${esc(m.from.pos)}${m.from.progress ? `, ${Math.round(m.from.progress)}% planned` : ''})</span>` : ' <span class="muted">not in an OC</span>'}${m.item ? ` <span class="muted">· needs</span> ${itemLink(m.item.id, esc(itemName(m.item.id)))}` : ''}</li>`).join('')}</ul></div>`).join('')}</div>
    ${sh.emptied.length ? `<div class="muted small">Leaves empty: ${sh.emptied.map(x => esc(x.name)).join(', ')}.</div>` : ''}
    ${sh.unknown.length ? `<div class="muted small">No OC history, level unknown: ${sh.unknown.map(m => who(m.id, m.name)).join(', ')}.</div>` : ''}
    <div class="muted small" style="margin-bottom:6px">Only at or below each member's highest OC level so far. Success in a new role shows once they join.</div>`
    : r.recruiting.filter(x => x.filled).length > 1 || (r.recruiting.some(x => x.filled) && r.notInOc.length) ? `<h3>Suggestions</h3><div class="muted">No moves fill another OC.${sh.unknown.length ? ` No OC history, level unknown: ${sh.unknown.map(m => who(m.id, m.name)).join(', ')}.` : ''}</div>` : '';
  const sorters = { inOc: (a, b) => a.inOc - b.inOc || b.free - a.free, ocs: (a, b) => b.ocs - a.ocs || b.inOc - a.inOc, gap: (a, b) => (b.gap || 0) - (a.gap || 0), name: (a, b) => a.name.localeCompare(b.name) };
  const hrows = hist ? [...hist].sort(sorters[o.hsort] || sorters.inOc) : [];
  const pctCls = x => (x >= 0.8 ? 'pos' : x < 0.5 ? 'neg' : '');
  const clipped = hist && OC.hist.from && OC.hist.from > Date.now() - o.days * 86400e3;
  const histHtml = `
    <h3>OC history</h3>
    <div class="toolbar" style="margin-top:0">
      <label class="small">Last <select data-oc-opt="days">${[7, 14, 30, 60, 90].map(d => `<option value="${d}" ${o.days === d ? 'selected' : ''}>${d} days</option>`).join('')}</select></label>
      <label class="small">Sort <select data-oc-opt="hsort">${[['inOc', 'Least time in an OC'], ['ocs', 'Most OCs'], ['gap', 'Longest gaps'], ['name', 'Name']].map(([k, l]) => `<option value="${k}" ${o.hsort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${clipped ? `<span class="muted small">History starts ${esc(ocDay(OC.hist.from))}.</span>` : ''}
      ${OC.histErr ? `<span class="neg small">${esc(OC.histErr)}</span>` : ''}
    </div>
    ${!hist ? `<div class="muted">${OC.histBusy ? 'Loading…' : ''}</div>` : `<div class="table-wrap"><table class="data oc-hist">
      <tr><th>Member</th><th class="num" title="OCs that ended in this period">OCs</th><th class="num">Succeeded</th><th class="num">Failed</th><th class="num" title="Joined, but the OC expired before it ran">Expired</th>
        <th class="num" title="Share of the period spent in an OC slot (from when they joined the faction, if later)">Time in an OC</th><th class="num" title="Average time between leaving one OC and joining the next">Avg gap</th><th>Now</th><th class="num" title="Highest OC level joined">Top level</th></tr>
      ${hrows.map(h => `<tr><td>${ocDot(h.last)}${who(h.id, h.name)}${h.position ? `<div class="muted small">${esc(h.position)}</div>` : ''}</td>
        <td class="num"><b>${h.ocs || ''}</b></td><td class="num">${h.ok || ''}</td><td class="num ${h.failed ? 'neg' : ''}">${h.failed || ''}</td><td class="num muted">${h.expired || ''}</td>
        <td class="num"><b class="${pctCls(h.inOc)}">${Math.round(h.inOc * 100)}%</b></td>
        <td class="num">${h.gap === null ? '' : ocDur(h.gap)}</td>
        <td class="small">${h.running ? '<span class="pos">in an OC</span>' : h.free ? `<span class="neg">free ${ocDur(h.free)}</span>` : '<span class="muted">none seen</span>'}</td>
        <td class="num">${h.top || ''}</td></tr>`).join('')}
    </table></div>`}`;
  body.innerHTML = `
    <div class="toolbar">
      <button data-oc-act="reload" ${OC.busy ? 'disabled' : ''}>${OC.busy ? 'Loading…' : 'Refresh'}</button>
      ${v.at ? `<span class="muted small">Checked ${esc(fmtAgo(v.at))}</span>` : ''}
      ${OC.err ? `<span class="neg small">${esc(OC.err)}</span>` : ''}
      <span style="flex:1"></span>
      <button class="small" data-oc-act="copy" ${r.flags.length || r.notInOc.length || (sh && sh.plans.length) ? '' : 'disabled'}>Copy for Discord</button>
    </div>
    ${v.denied ? '<div class="note" style="border-color:var(--orange)">The Mentat server\'s key can\'t read the faction\'s OCs: it needs faction API access.</div>' : ''}
    ${v.error ? `<div class="note" style="border-color:var(--orange)">Torn: ${esc(v.error)}</div>` : ''}
    <div class="grid4 oc-tiles" style="margin-bottom:8px">
      ${tile('Recruiting', c.recruiting, c.open ? `${c.open} open slots` : 'no open slots')}
      ${tile('In progress', c.planning, c.late ? `<span class="neg">${c.late} will fire late</span>` : r.inProgress.some(x => x.ready) ? `<span class="neg">${r.inProgress.filter(x => x.ready).length} past ready</span>` : 'OCs')}
      ${tile('In an OC', `${c.inOc} / ${c.members}`, 'members')}
      ${tile('Low success', c.low, 'below the minimum', c.low ? 'neg' : 'pos')}
      ${tile('Missing items', c.missing, 'joined without the item', c.missing ? 'neg' : 'pos')}
      ${tile('Not in an OC', c.notInOc, c.excused ? `${c.excused} excused` : 'members', c.notInOc ? 'neg' : 'pos')}
    </div>
    <details class="card oc-set"${OC.editing ? ' open' : ''}><summary>Minimum success: <b>${st.minCpr}%</b>${Object.keys(st.perCrime || {}).length ? ` · ${Object.keys(st.perCrime).length} OC${Object.keys(st.perCrime).length === 1 ? '' : 's'} set on their own` : ''}${ign.length ? ` · level${ign.length === 1 ? '' : 's'} ${ign.join(', ')} not checked` : ''}</summary>
      <div class="row" style="margin:8px 0"><label>Default <input type="number" min="0" max="100" step="1" data-oc-min value="${st.minCpr}" style="width:70px">%</label></div>
      ${levels.length ? `<div class="row small" style="margin:0 0 8px;flex-wrap:wrap">Don't flag low success on level ${levels.map(l => `<label class="row"><input type="checkbox" data-oc-ign="${l}" ${ign.includes(l) ? 'checked' : ''}> ${l}</label>`).join('')}</div>` : ''}
      ${names.length ? `<div class="oc-per">${names.map(n => `<label class="row small"><span>${esc(n)}${levelOf.get(n) ? ` <span class="muted">· ${levelOf.get(n)}</span>` : ''}</span> <span class="nowrap"><input type="number" min="0" max="100" step="1" data-oc-per="${esc(n)}" value="${Number.isFinite((st.perCrime || {})[n]) ? st.perCrime[n] : ''}" placeholder="${st.minCpr}" style="width:64px">%</span></label>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:8px"><button class="primary" data-oc-act="saveSet">Save</button><button data-oc-act="cancelSet" hidden>Cancel</button><span class="muted small" id="oc-set-msg">Shared with leadership and OC managers.</span></div>
    </details>
    <h3>Needs attention</h3>
    ${r.flags.length ? `<div class="table-wrap"><table class="data oc-flags"><tr><th>Member</th><th>Problem</th><th>OC</th><th>OC status</th></tr>${r.flags.map(flagRow).join('')}</table></div>` : `<div class="muted">${OC.view ? 'Nobody below the minimum or missing an item.' : ''}</div>`}
    ${shuffleHtml}
    <div class="oc-lists">
      <section class="oc-col rec"><div class="oc-col-head"><h3>Recruiting</h3><span class="pill info">${r.recruiting.length}</span>${c.open ? `<span class="muted small">${c.open} open slot${c.open === 1 ? '' : 's'}</span>` : ''}</div>
        ${r.recruiting.length ? r.recruiting.map(crimeRow).join('') : '<div class="muted">None.</div>'}</section>
      <section class="oc-col prog"><div class="oc-col-head"><h3>In progress</h3><span class="pill ok">${r.inProgress.length}</span>${c.late ? `<span class="neg small">${c.late} will fire late</span>` : ''}</div>
        ${r.inProgress.length ? r.inProgress.map(crimeRow).join('') : '<div class="muted">None.</div>'}</section>
    </div>
    <h3>Not in an OC <span class="muted small">${c.notInOc}</span></h3>
    ${r.notInOc.length ? `<div class="table-wrap"><table class="data oc-free"><tr><th>Member</th><th>Last action</th><th>Last OC</th><th class="num">Days in faction</th><th></th></tr>${r.notInOc.map(m => freeRow(m, false)).join('')}</table></div>` : `<div class="muted">${OC.view ? 'Everyone is in an OC.' : ''}</div>`}
    ${r.excused.length ? `<details style="margin-top:6px"><summary class="small">Excused (${r.excused.length})</summary><div class="table-wrap"><table class="data oc-free"><tr><th>Member</th><th>Last action</th><th>Last OC</th><th class="num">Days in faction</th><th></th></tr>${r.excused.map(m => freeRow(m, true)).join('')}</table></div></details>` : ''}
    ${histHtml}`;
}

async function ocLoadHistory() {
  if (OC.histBusy) return;
  OC.histBusy = true; OC.histErr = '';
  try { OC.hist = await cmd('oc.history'); OC.histAt = Date.now(); ocWork(); } catch (e) { OC.histErr = ocClean(e); }
  OC.histBusy = false;
  ocRender();
}

function ocDiscordText() {
  const r = OC.result;
  if (!r) return '';
  const lines = [`**OC check** · ${ocDay(Date.now())} ${tct(Date.now())} TCT`];
  const late = r.flags.filter(f => f.kind === 'late');
  if (late.length) lines.push('', '**OCs firing late**', ...late.map(f => `- ${f.member.name}: ${ocAwayWhere(f.away)}, ${['hospital', 'jail', 'federal'].includes(f.away.kind) ? 'out' : 'back'} ${f.sure ? '' : 'by '}${ocT(f.sure ? f.away.earliest : f.away.latest)} TCT · ${f.crime.name} ${f.crime.readyAt <= Date.now() ? 'is ready now' : `ready ${ocT(f.crime.readyAt)}`}${f.sure ? ` (≥${ocDur(f.by)} late)` : ' (may be late)'}`));
  const low = r.flags.filter(f => f.kind === 'cpr');
  const items = r.flags.filter(f => f.kind === 'item');
  if (low.length) lines.push('', '**Low success**', ...low.map(f => `- ${f.member.name}: ${f.cpr}% (min ${f.need}%) · ${f.crime.name}, ${f.slot.pos}`));
  if (items.length) lines.push('', '**Missing items**', ...items.map(f => `- ${f.member.name}: ${itemName(f.itemId)} · ${f.crime.name}, ${f.slot.pos}`));
  if (OC.shuffle && OC.shuffle.plans.length) {
    lines.push('', '**Suggested moves**');
    for (const p of OC.shuffle.plans) for (const m of p.moves) lines.push(`- ${m.name} → ${p.oc.name}, ${m.to}${m.from ? ` (from ${m.from.oc.name})` : ''}`);
  }
  if (r.notInOc.length) lines.push('', `**Not in an OC** (${r.notInOc.length})`, r.notInOc.map(m => m.name).join(', '));
  return lines.join('\n').slice(0, 1900);
}

function initLdOc(el) {
  el.addEventListener('focusin', e => { if (e.target.closest('.oc-set input')) OC.editing = true; });
  // Unsaved threshold changes hold the redraws (and the minute refresh) until Save or Cancel.
  const setDirty = e => { if (e.target.closest('.oc-set') && !OC.dirty) { OC.dirty = true; const m = $('#oc-set-msg'); if (m) m.textContent = 'Not saved yet.'; const c = el.querySelector('[data-oc-act="cancelSet"]'); if (c) c.hidden = false; } };
  el.addEventListener('input', setDirty);
  el.addEventListener('change', setDirty);
  el.addEventListener('focusout', e => { if (e.target.closest('.oc-set input')) setTimeout(() => { if (!document.activeElement || !document.activeElement.closest('.oc-set')) OC.editing = false; }, 0); });
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.ocOpt) {
      const o = ocOpts();
      o[t.dataset.ocOpt] = t.type === 'checkbox' ? t.checked : t.dataset.ocOpt === 'days' ? Number(t.value) : t.value;
      prefs.set('lead.oc', o);
      ocRender();
    }
  });
  el.addEventListener('click', async e => {
    const ex = e.target.closest('[data-oc-excuse]');
    if (ex) {
      const on = ex.dataset.on === '1';
      let note = '';
      if (on) {
        // An inline note (Electron has no window.prompt): the button turns into a field.
        if (!ex.dataset.asking) {
          ex.dataset.asking = '1';
          ex.outerHTML = `<span class="row" style="display:inline-flex"><input data-oc-note="${ex.dataset.ocExcuse}" placeholder="Why (optional)" maxlength="80" style="width:150px"><button class="small primary" data-oc-excuse="${ex.dataset.ocExcuse}" data-on="1" data-asking="1">Excuse</button></span>`;
          const inp = el.querySelector(`[data-oc-note="${ex.dataset.ocExcuse}"]`);
          if (inp) inp.focus();
          OC.editing = true;
          return;
        }
        const inp = el.querySelector(`[data-oc-note="${ex.dataset.ocExcuse}"]`);
        note = inp ? inp.value : '';
      }
      ex.disabled = true;
      try {
        const res = await cmd('oc.excuse', Number(ex.dataset.ocExcuse), on, note);
        if (OC.view) { OC.view.excused = res.excused; OC.result = ocAnalyze(OC.view); }
      } catch (err) { OC.err = ocClean(err); }
      OC.editing = false;
      return ocRender();
    }
    const b = e.target.closest('[data-oc-act]');
    if (!b) return;
    const act = b.dataset.ocAct;
    if (act === 'reload') return ocLoad(true);
    if (act === 'cancelSet') { OC.dirty = false; OC.editing = false; return ocRender(); }
    if (act === 'copy') {
      try { await navigator.clipboard.writeText(ocDiscordText()); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy for Discord'; }, 1500); } catch (err) { OC.err = 'Copy failed.'; ocRender(); }
      return;
    }
    if (act === 'saveSet') {
      const minCpr = Number(el.querySelector('[data-oc-min]').value);
      const perCrime = {};
      for (const i of el.querySelectorAll('[data-oc-per]')) if (i.value !== '') perCrime[i.dataset.ocPer] = Number(i.value);
      const ignoreLevels = [...el.querySelectorAll('[data-oc-ign]')].filter(i => i.checked).map(i => Number(i.dataset.ocIgn));
      b.disabled = true;
      try {
        const res = await cmd('oc.settings', { minCpr, perCrime, ignoreLevels });
        if (OC.view) { OC.view.settings = res.settings; OC.result = ocAnalyze(OC.view); }
        OC.editing = false; OC.dirty = false;
        ocRender();
      } catch (err) {
        const m = $('#oc-set-msg'); if (m) { m.textContent = ocClean(err); m.className = 'neg small'; }
        b.disabled = false;
      }
    }
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.dataset.ocNote) { const btn = e.target.parentElement.querySelector('[data-oc-excuse]'); if (btn) btn.click(); }
    if (e.key === 'Escape' && e.target.dataset.ocNote) { OC.editing = false; ocRender(); }
  });
  // An OC row opened or closed by hand stays that way (a click on its summary: open is still the old state here).
  el.addEventListener('click', e => {
    const sum = e.target.closest('.oc-row > summary');
    if (sum && !e.target.closest('a')) { const d = sum.parentElement; OC.open.set(Number(d.dataset.ocId), !d.open); }
  });
  // Every minute while on show (the server reads Torn at most once a minute); history every 10 minutes.
  clearInterval(OC.timer);
  OC.timer = setInterval(() => {
    const p = panel('leadership');
    if (!p || !p.classList.contains('active') || navView('leadership') !== 'oc' || document.hidden || OC.editing || OC.dirty) return;
    if (!OC.busy && Date.now() - OC.loadedAt > 60e3) ocLoad();
    if (OC.hist && !OC.histBusy && Date.now() - OC.histAt > 10 * 60e3) ocLoadHistory();
  }, 5e3);
}
