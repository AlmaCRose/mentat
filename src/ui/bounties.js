'use strict';
/* global S, $, $$, esc, cmd, prefs, panel, money, num, ago, countdown, avatar, link, profileUrl, attackUrl, statusPill, ffPill, estBand, ratioText,
   BM_STATES, BM_HIDE, BM_CAP, BM_ASC, bmRows, bmCap, bmFilter, bmSort, bmPlace */
/* exported renderBounties, initBounties */
// Bounties tab (the user's request, 2026-12-19): every open bounty, sortable by any column, with players
// in hospital (and whatever else you pick) left out automatically. Data: features/bounties.js (the
// bounty list and each target's profile status, your key; shared through the Mentat server when
// linked); estimates from FFScouter (your key). Maths: bounty-math.js (shared with Bounty Hunter).

const BT = { built: false, limit: 250, focusSig: '', nextFlip: 0 };
const BT_COLS = [
  ['name', 'Target'], ['level', 'Lvl', 'num'], ['reward', 'Reward', 'num'], ['qty', 'Qty', 'num'], ['total', 'Total', 'num'], ['onTarget', 'On player', 'num'],
  ['status', 'Status'], ['life', 'Life', 'num'], ['last', 'Last action'], ['faction', 'Faction'], ['ff', 'FF', 'num'], ['bs', 'Est. stats', 'num'],
  ['lister', 'Lister'], ['reason', 'Reason'], ['expires', 'Expires'], ['checked', 'Checked'],
];

const btPref = (k, d) => prefs.get(`bounty.${k}`, d);
// Sorted by each bounty's own reward (the user, 2026-12-19); anyone left on the old default moves once.
if (!prefs.get('bounty.byReward', false)) { if (prefs.get('bounty.sort', 'reward') === 'total') prefs.set('bounty.sort', 'reward'); prefs.set('bounty.byReward', true); }
const btHidden = () => new Set(btPref('hide', BM_HIDE));
const btFilters = () => ({ lvlMin: btPref('lvlMin', ''), lvlMax: btPref('lvlMax', ''), minReward: btPref('minReward', ''), maxFF: btPref('maxFF', ''), q: btPref('q', '') });

function btLast(l) {
  if (!l || !l.at) return '<span class="muted">–</span>';
  const cls = l.status === 'Online' ? 'pos' : l.status === 'Idle' ? 'warn' : 'muted';
  return `<span class="${cls}">${esc(l.status || '')}</span> <span class="muted small">${ago(l.at)}</span>`;
}

function btStatus(r) {
  if (!r.p) return '<span class="pill" title="Not checked yet">–</span>';
  if (r.state === 'Out') return `<span class="pill ok" title="${esc(r.p.status.description)} · timer ended">Out</span>`;
  if (r.state === 'Gone') return '<span class="pill">Not found</span>';
  const st = r.p.status;
  const where = st.state === 'Abroad' || st.state === 'Traveling' ? ` <span class="muted small">${esc(bmPlace(st.description))}</span>` : '';
  return `${statusPill(st, st.until)}${where}`;
}

function btRow(r, myTotal) {
  const life = r.p && r.p.life ? r.p.life : null;
  const band = r.e && r.e.bs && myTotal ? estBand(r.e.bs, myTotal) : null;
  const lister = !r.lister ? '<span class="muted">Anonymous</span>'
    : r.lister.many ? `<span title="${esc(r.lister.names.join(', '))}">${r.lister.many} listers</span>`
      : link(profileUrl(r.lister.id), esc(r.lister.name));
  const fac = r.p && r.p.faction ? `${link(`https://www.torn.com/factions.php?step=profile&ID=${r.p.faction.id}`, esc(r.p.faction.tag || r.p.faction.name))}${r.mine ? ' <span class="pill info">yours</span>' : ''}` : r.p && r.p.status.state !== 'Gone' ? '<span class="muted">None</span>' : '';
  return `<tr class="${r.state === 'Hospital' || r.state === 'Jail' ? 'bt-down' : ''}">
    <td class="nowrap">${avatar(r.id)}${link(profileUrl(r.id), esc(r.name))} <span class="muted small">[${r.id}]</span>${r.bounties > 1 && !r.listers ? ` <span class="muted small" title="Bounties on this player">×${r.bounties}</span>` : ''}</td>
    <td class="num">${r.level}</td>
    <td class="num"><b>${money(r.reward, true)}</b></td>
    <td class="num">${num(r.qty)}</td>
    <td class="num">${money(r.total, true)}</td>
    <td class="num">${money(r.onTarget, true)}</td>
    <td class="nowrap">${btStatus(r)}</td>
    <td class="num">${life ? `<span class="${life.current < life.maximum ? 'warn' : ''}">${num(life.current)}</span><span class="muted">/${num(life.maximum)}</span>` : ''}</td>
    <td class="nowrap">${r.p ? btLast(r.p.last) : ''}</td>
    <td class="nowrap">${fac}</td>
    <td class="num">${r.e && r.e.ff !== null && r.e.ff !== undefined ? ffPill({ ...r.e, bsHuman: '' }) : ''}</td>
    <td class="num">${r.e && r.e.bs ? `<span class="est ${band ? band.cls : ''}" title="${band ? `${ratioText(band.ratio)} of yours` : ''}">${esc(r.e.bsHuman || num(r.e.bs))}</span>` : ''}</td>
    <td class="nowrap">${lister}</td>
    <td class="bt-reason" title="${esc(r.reason)}">${esc(r.reason)}</td>
    <td class="nowrap">${r.until ? countdown(r.until, 'ended') : ''}</td>
    <td class="nowrap small muted">${r.p ? ago(r.p.at) : ''}</td>
    <td class="nowrap bt-act"><button class="primary" data-open="${esc(attackUrl(r.id))}" title="Attack page in a new Torn tab">Attack</button><button class="bt-check" data-bt-check="${r.id}" title="Check status now">&#8635;</button></td>
  </tr>`;
}

function btBuild(el) {
  el.innerHTML = `<div class="toolbar bt-bar">
      <input type="search" data-bt-f="q" placeholder="Name, lister, reason, faction" value="${esc(btPref('q', ''))}" style="width:210px">
      <label class="small">Level <input type="number" data-bt-f="lvlMin" min="1" max="100" value="${esc(btPref('lvlMin', ''))}" style="width:52px">–<input type="number" data-bt-f="lvlMax" min="1" max="100" value="${esc(btPref('lvlMax', ''))}" style="width:52px"></label>
      <label class="small">Min reward <input type="text" data-bt-f="minReward" placeholder="e.g. 1m" value="${esc(btPref('minReward', ''))}" style="width:70px"></label>
      <label class="small" title="FFScouter estimate, as a multiple of your battle stats. Empty: no cap">Max stats <input type="number" data-bt-f="maxStats" min="0.1" max="100" step="0.1" value="${esc(btPref('maxStats', String(BM_CAP)))}" style="width:56px">× yours</label>
      <label class="small" title="FFScouter fair fight">Max FF <input type="number" data-bt-f="maxFF" min="1" max="10" step="0.1" value="${esc(btPref('maxFF', ''))}" style="width:56px"></label>
      <label class="small"><input type="checkbox" data-bt-group ${btPref('group', false) ? 'checked' : ''}> One row per player</label>
      <span class="spacer"></span>
      <label class="small bt-share" hidden title="Statuses you and other members read are shared through your Mentat server, so each player is read once for everyone"><input type="checkbox" data-bt-share> Share with Mentat</label>
      <label class="small">Checks/min <select data-bt-rate>${[10, 20, 30, 40].map(n => `<option value="${n}">${n}</option>`).join('')}</select></label>
      <button data-bt-refresh title="Read the bounty list again">Refresh</button>
    </div>
    <div class="chips bt-chips"><span class="muted small">Hide:</span>${BM_STATES.map(([k, l]) => `<button type="button" data-bt-hide="${k}">${l}</button>`).join('')}</div>
    <div id="bt-sum" class="note"></div>
    <div id="bt-body"></div>`;
  BT.built = true;
}

function renderBounties() {
  const el = panel('bounties');
  if (!el || !el.classList.contains('active')) return;
  const f = S.features.bounties;
  if (!BT.built || !el.querySelector('#bt-body')) btBuild(el);
  const now = Date.now();
  // Toolbar state that can change from elsewhere (the rate or sharing on another device, chips).
  const hide = btHidden();
  for (const b of $$('[data-bt-hide]', el)) { const on = hide.has(b.dataset.btHide); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  const sel = $('[data-bt-rate]', el);
  if (sel && document.activeElement !== sel) sel.value = String((f && f.rate) || 20);
  const share = $('.bt-share', el);
  if (share) { share.hidden = !(f && f.pool && f.pool.can); $('input', share).checked = !!(f && f.pool && f.pool.on); }
  const body = $('#bt-body', el), sum = $('#bt-sum', el);
  if (!S.api.hasKey) { body.innerHTML = '<div class="empty">Add your Torn API key in Settings first.</div>'; sum.textContent = ''; return; }
  if (!f || !f.list || (!f.list.length && !f.listAt)) { body.innerHTML = `<div class="empty">${f && f.err ? `<span class="neg">${esc(f.err)}</span>` : 'Reading the bounty list…'}</div>`; sum.textContent = ''; return; }
  const ffs = S.features.ffscouter || {};
  const war = S.features.war || {};
  const all = bmRows(f.list, f.people || {}, ffs.stats || {}, { group: btPref('group', false), ownFaction: f.ownFaction, me: f.me }, now);
  const cap = bmCap(btPref('maxStats', String(BM_CAP)), !!ffs.hasKey, war.myStats || null);
  const { out, hidden, yes, maybe } = bmFilter(all, btFilters(), hide, cap, !!ffs.hasKey, !!ffs.error);
  bmSort(out, btPref('sort', 'reward'), btPref('dir', -1));
  const myTotal = (war.myStats || {}).total || 0;
  const players = new Set(all.map(r => r.id)).size;
  const range = new Set([...yes, ...maybe]);
  const checked = [...range].filter(id => (f.people || {})[id]).length;
  const value = f.list.reduce((a, b) => a + b.reward * b.qty, 0);
  const label = k => (k === 'Stats' ? `over ${cap.cap}× your stats` : (BM_STATES.find(s => s[0] === k) || [k, k])[1].toLowerCase());
  const hid = Object.entries(hidden).map(([k, n]) => `${n} ${label(k)}`).join(', ');
  const pool = f.pool || {};
  sum.innerHTML = [
    `${num(f.list.length)} bounties on ${num(players)} players · ${money(value, true)}`,
    `showing ${num(out.length)}${hid ? ` · hidden: ${esc(hid)}` : ''}`,
    cap.mode === 'wait' ? 'waiting for your battle stats' : cap.denied ? '<span class="warn">your key can\'t read your battle stats: no stat cap</span>' : '',
    `checked ${num(checked)}/${num(range.size)} in range · ${f.used}/${f.rate} a min`,
    pool.on ? `<span title="Statuses from other members' reads">${num(pool.fromPool)} from Mentat</span>${pool.err ? ` <span class="neg">(${esc(pool.err)})</span>` : ''}` : '',
    `list ${f.listBusy ? 'reading…' : f.listAt ? ago(f.listAt) : '–'}`,
    f.err ? `<span class="neg">${esc(f.err)}</span>` : '',
  ].filter(Boolean).join(' · ');
  const sortKey = btPref('sort', 'reward'), dir = btPref('dir', -1);
  const th = ([k, l, cls = '']) => `<th class="${cls} rs-sort ${sortKey === k ? 'sorted' : ''}" data-bt-sort="${k}">${l}${sortKey === k ? (dir === 1 ? ' ▲' : ' ▼') : ''}</th>`;
  const shown = out.slice(0, BT.limit);
  body.innerHTML = out.length ? `<div class="table-wrap"><table class="data rs-table bt-table">
      <tr>${BT_COLS.map(th).join('')}<th></th></tr>
      ${shown.map(r => btRow(r, myTotal)).join('')}
    </table></div>${out.length > shown.length ? `<div class="row" style="justify-content:center;margin:8px 0"><button data-bt-more>Show ${num(Math.min(250, out.length - shown.length))} more</button><span class="muted small">${num(out.length - shown.length)} not shown</span></div>` : ''}`
    : '<div class="empty">No bounties match.</div>';
  // Only players in range get status reads: top rows, then `yes`, then `maybe` (features/bounties.js).
  const top = [...new Set(out.slice(0, 30).map(r => r.id))].filter(id => yes.has(id) || maybe.has(id));
  const sig = `${top.join(',')}|${[...yes].join(',')}|${[...maybe].join(',')}`;
  if (sig !== BT.focusSig) { BT.focusSig = sig; cmd('bounties.focus', top, [...yes], [...maybe]).catch(() => {}); }
  BT.nextFlip = Math.min(Infinity, ...all.filter(r => (r.state === 'Hospital' || r.state === 'Jail') && r.p.status.until > now).map(r => r.p.status.until));
}

function initBounties() {
  const el = panel('bounties');
  if (!el) return;
  el.addEventListener('click', e => {
    const th = e.target.closest('[data-bt-sort]');
    if (th) {
      const k = th.dataset.btSort;
      prefs.set('bounty.dir', btPref('sort', 'reward') === k ? -btPref('dir', -1) : BM_ASC.has(k) ? 1 : -1);
      prefs.set('bounty.sort', k);
      renderBounties();
      return;
    }
    const h = e.target.closest('[data-bt-hide]');
    if (h) {
      const s = btHidden();
      if (s.has(h.dataset.btHide)) s.delete(h.dataset.btHide); else s.add(h.dataset.btHide);
      prefs.set('bounty.hide', [...s]);
      renderBounties();
      return;
    }
    const c = e.target.closest('[data-bt-check]');
    if (c) { c.disabled = true; cmd('bounties.check', Number(c.dataset.btCheck)); return; }
    if (e.target.closest('[data-bt-refresh]')) { cmd('bounties.refresh'); return; }
    if (e.target.closest('[data-bt-more]')) { BT.limit += 250; renderBounties(); }
  });
  let typing = 0;
  el.addEventListener('input', e => {
    const i = e.target.closest('[data-bt-f]');
    if (!i) return;
    prefs.set(`bounty.${i.dataset.btF}`, i.value);
    BT.limit = 250;
    clearTimeout(typing);
    typing = setTimeout(renderBounties, 200);
  });
  el.addEventListener('change', e => {
    if (e.target.matches('[data-bt-group]')) { prefs.set('bounty.group', e.target.checked); renderBounties(); }
    if (e.target.matches('[data-bt-rate]')) cmd('settings.set', 'bounties.rate', Number(e.target.value));
    if (e.target.matches('[data-bt-share]')) cmd('settings.set', 'bounties.share', e.target.checked);
  });
  // A hidden hospital/jail stay that ends puts the player back on the list without waiting for data.
  setInterval(() => { if (BT.nextFlip <= Date.now()) { BT.nextFlip = Infinity; renderBounties(); } }, 2000);
}
