'use strict';
/* global $, panel, esc, cmd, link, profileUrl, navView, ocAgo, ocClean */
/* exported renderLdBoard, initLdBoard */
// Leadership → War board use (the user's request, 2026-12-31): faction members who use the war board,
// anywhere (plugin, all-in-one, Mentat for Windows, the site, the phone app), and when they last did; and
// those who never have, or not in 30 days. The Mentat server records it (server/leadership.js).

const BU = { data: null, busy: false, err: '', at: 0, timer: 0 };
const BU_DAYS = 30;

async function buLoad() {
  if (BU.busy) return;
  BU.busy = true;
  buRender();
  try { BU.data = await cmd('lead.board'); BU.err = ''; } catch (e) { BU.err = ocClean(e); }
  BU.at = Date.now();
  BU.busy = false;
  buRender();
}

function buRender() {
  const body = $('#ld-body');
  if (body && navView('leadership') === 'board') renderLdBoard(body);
}

// Members split at BU_DAYS: recent (newest first), and the rest (longest ago first, then never).
function buSplit(members, now) {
  const cut = now - BU_DAYS * 86400e3;
  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    recent: members.filter(m => m.at >= cut).sort((a, b) => b.at - a.at || byName(a, b)),
    rest: members.filter(m => m.at < cut).sort((a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || a.at - b.at || byName(a, b)),
  };
}

function buTable(list, empty) {
  if (!list.length) return `<div class="muted">${empty}</div>`;
  const when = t => (t ? `<span title="${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} TCT">${esc(ocAgo(t))}</span>` : '<span class="muted">never</span>');
  return `<div class="table-wrap"><table class="data">
    <tr><th>Member</th><th>Position</th><th>Last used</th></tr>
    ${list.map(m => `<tr><td>${link(profileUrl(m.id), esc(m.name || `#${m.id}`))}</td><td class="small">${esc(m.position)}</td><td>${when(m.at)}</td></tr>`).join('')}
  </table></div>`;
}

function renderLdBoard(body) {
  if (!BU.data && !BU.err) { body.innerHTML = '<div class="empty">Loading…</div>'; buLoad(); return; }
  const d = BU.data;
  const s = d && buSplit(d.members, d.now);
  body.innerHTML = `
    <div class="toolbar">
      <button data-bu-reload ${BU.busy ? 'disabled' : ''}>${BU.busy ? 'Loading…' : 'Refresh'}</button>
      ${BU.err ? `<span class="neg small">${esc(BU.err)}</span>` : ''}
    </div>
    ${!d ? '' : !d.members.length ? '<div class="empty">The Mentat server hasn\'t read the faction\'s members yet.</div>' : `
    <h3>Used in the last ${BU_DAYS} days <span class="muted small">${s.recent.length} of ${d.members.length}</span></h3>
    ${buTable(s.recent, 'Nobody.')}
    <h3>Never used, or not in ${BU_DAYS} days <span class="muted small">${s.rest.length}</span></h3>
    ${buTable(s.rest, 'Nobody.')}`}`;
}

function initLdBoard(el) {
  el.addEventListener('click', e => { if (e.target.closest('[data-bu-reload]')) buLoad(); });
  clearInterval(BU.timer);
  BU.timer = setInterval(() => {
    if (!el.classList.contains('active') || navView('leadership') !== 'board' || document.hidden) return;
    if (Date.now() - BU.at > 60e3) buLoad();
  }, 5e3);
}
