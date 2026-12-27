'use strict';
// Mugger buttons on Torn's abroad People list (the user's request, 2026-12-06), the fourth place
// Mentat adds to a Torn page (README Rules), and only on that page (index.php?page=people) and Torn's
// advanced search results (page.php?sid=UserList; the user's request, 2026-12-27). People found by a
// search can be anywhere, so there what's about your country is left out: likely cash, how likely they
// are to buy there and the restock note.
// Each player row gets a "Scan" button (shows that player in the Mugger tab's scan card), an Attack
// link (opens the attack page; you attack yourself), their trader score and how likely they are to buy
// costly items here (High/Medium/Low, from the market database the app already has: no Torn calls)
// and, if you mugged them in the last 12 hours, a mark; once you've scanned them, any mug protection or
// 7★ Clothing Store job the scan found, for the rest of your trip. Rows are found by their profile links; nothing else on the page is read or changed, nothing is
// clicked or sent for you. It runs in an isolated world (Torn's scripts can't see it); a tap on "Scan"
// goes to main.js as a console message, like the profile chat button.
// The same rows and buttons as the Mugger userscript (web/pda/mentat-mugger.user.js decoratePeople).

const PEOPLE_WORLD = 1003;
const PEOPLE_TAG = '__mentat_mug__';

// Runs in the page's isolated world: sets up the buttons once per page.
function mentatPeople(tag) {
  if (window.__mentatPeople) return 1;
  window.__mentatPeople = true;
  const MARK = 'data-mentat-mug';
  const onSearch = /^\/page\.php$/i.test(location.pathname) && /[?&]sid=UserList\b/i.test(location.search);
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
  const PROTECT = 12 * 3600e3;
  const PB = 'font:600 11px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;padding:0 6px;border-radius:5px;cursor:pointer;text-decoration:none;';
  let mugged = {};
  let picked = 0;
  let info = {}; // id -> { s: score (null = not in the database), l: 'H' | 'M' | 'L' | '', tip, bs, b, ff, bc/bp/bl: stats band, pr: 's' | 'm', pt, jb }
  let opts = { sort: 'torn', show: 'all', hideMugged: false, maxBs: 0 }; // the sort/filter bar (kept by the app)
  let note = null; // the country's main cash item and its shop (mugger.js cashNote)
  let own = 0; // your faction's id
  // Torn's own Faction icon (its side menu's fist), so faction-mates are marked as in the game.
  const FIST = '<svg viewBox="0 0 13 17" width="9" height="12" fill="currentColor" aria-hidden="true" style="vertical-align:-2px"><path d="M2.9,3,5,4,6.17.66,4.68,0ZM7,5,8.77,1.73,6.87.92,6.05,4.16ZM9.51,6.21l1.57-3L9.37,2.35,8.27,6.21Zm1.25,1.18,1.71-1.51-.62-1.72L10.06,7ZM3.68,17h6V12a6.52,6.52,0,0,0,1.57-3.5l-1.75.07L7,7.39V8.57H5.77L8.26,9.74,7,13.27,6.41,10.4,2.47,7.92V7.26l3.3.13L7,6.21,2.24,4.11,0,7.52l3.68,4.56Z"/></svg>';
  // Their faction from the row's own faction link (the People page shows it), else what a scan found.
  const rowFaction = row => { const fa = row.querySelector('a[href*="factions.php"][href*="ID="]'); const m = fa && /[?&]ID=(\d+)/i.exec(fa.getAttribute('href') || ''); return m ? Number(m[1]) : 0; };
  const sameFaction = (id, row) => !!own && (rowFaction(row) === own || !!(info[id] && info[id].sf));
  let sentIds = '';
  let seq = 0;
  const RANK = { H: 3, M: 2, L: 1 };
  // "Stats below" (the user's request, 2026-12-08): 500k, 2.5m, 1b or a plain number; blank = off.
  const parseBs = v => { const m = /^\s*([\d.,]+)\s*([kmbt]?)\s*$/i.exec(String(v || '')); const n = m ? parseFloat(m[1].replace(/,/g, '')) * { '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2].toLowerCase()] : 0; return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  const shortBs = n => (!n ? '' : n >= 1e12 ? `${+(n / 1e12).toFixed(2)}t` : n >= 1e9 ? `${+(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(2)}k` : String(n));
  const SORTS = [['torn', "Torn's order"], ['cash', 'Likely carrying cash'], ['score', 'Trader score'], ['buys', 'Buys here'], ['stats', 'Weakest first']];
  const SHOWS = [['all', 'Everyone'], ['cash', 'Likely carrying cash'], ['known', 'Known traders'], ['hm', 'High or Medium'], ['high', 'High only']];
  // On the search page: only the choices that don't depend on your country.
  const choices = l => (onSearch ? l.filter(([v]) => !['cash', 'buys', 'hm', 'high'].includes(v)) : l);
  const sortBy = () => (choices(SORTS).some(([v]) => v === opts.sort) ? opts.sort : 'torn');
  const showBy = () => (choices(SHOWS).some(([v]) => v === opts.show) ? opts.show : 'all');
  const M = n => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}b` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}m` : `$${Math.round(n / 1e3)}k`);
  const hm = t => tct(t);
  const LC = { H: '#9fde8e', M: '#ffcf8f', L: '#ff8a84' };
  // Estimated stats coloured as on the war board (WTFight's bands, vs your stats; mugger.js estBand).
  const BC = { g0: '#80868d', g1: '#9fb1c4', g2: '#cfd3d8', w: '#ffffff', gn: '#4cd964', bl: '#4a90ff', or: '#ff9a2e', rd: '#ff4545' };
  const pct = r => (r >= 10 ? `${r >= 100 ? Math.round(r) : r.toFixed(1)}×` : `${Math.round(r * 100)}%`);
  const pad = n => String(n).padStart(2, '0');
  const tct = ms => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const ago = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`; };
  function rows() {
    const seen = new Map();
    for (const a of document.querySelectorAll('a[href*="profiles.php?XID="]')) {
      if (a.closest(`[${MARK}]`)) continue;
      const m = /XID=(\d+)/.exec(a.getAttribute('href') || '');
      const row = a.closest('tr') || a.closest('li');
      if (!m || !row || seen.has(row)) continue;
      seen.set(row, { id: Number(m[1]), a });
    }
    // Only lists: rows that share a parent with another row.
    const byParent = new Map();
    for (const [row, x] of seen) { const k = row.parentElement; if (!byParent.has(k)) byParent.set(k, []); byParent.get(k).push([row, x]); }
    return [...byParent.values()].filter(g => g.length >= 2);
  }
  const facts = id => { const i = info[id] || {}; return { known: i.s !== null && i.s !== undefined, score: i.s !== null && i.s !== undefined ? i.s : -1, lv: RANK[i.l] || 0, bs: i.b || Infinity, mugged: !!(mugged[id] && Date.now() - mugged[id] < PROTECT) || i.pr === 's', cash: (i.ca || 0) * (i.cc || 0), likelyCash: !!i.ca && (i.cc || 0) >= 0.3 }; }; // mugged by you, or a scan saw them "Mugged by" (the user, 2026-12-06)
  // The sort/filter bar above the list: sorting moves the rows, hiding sets them out of view, and
  // "Torn's order" puts them back as they first came.
  function bar(group) {
    const parent = group[0][0].parentElement;
    const host = parent.tagName === 'TBODY' && parent.closest('table') ? parent.closest('table') : parent;
    let b = host.previousElementSibling;
    if (!b || !b.hasAttribute('data-mentat-bar')) {
      b = document.createElement('div');
      b.setAttribute('data-mentat-bar', '1');
      b.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0;padding:5px 8px;border-radius:6px;background:#1e1c19;color:#f6f1e9;font:12px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;';
      const sel = 'background:#15130f;color:#f6f1e9;border:1px solid #6b6052;border-radius:5px;padding:2px 4px;font:inherit;';
      b.innerHTML = `<b style="color:#e9cf9f">Mentat</b><label>Sort <select data-mentat-psort style="${sel}">${choices(SORTS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
        + `<label>Show <select data-mentat-pshow style="${sel}">${choices(SHOWS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`
        + `<label title="FFScouter estimate. Players without one are hidden.">Stats below <input data-mentat-pmaxbs placeholder="any" inputmode="decimal" style="${sel}width:60px"></label>`
        + `<label title="Hides who you mugged and anyone marked Mug prot."><input type="checkbox" data-mentat-phide style="vertical-align:-2px"> Hide mugged &amp; protected</label><span data-mentat-pcount style="color:#c4b8a8"></span><span data-mentat-pnote style="flex-basis:100%;color:#e9cf9f"></span>`;
      host.insertAdjacentElement('beforebegin', b);
    }
    b.querySelector('[data-mentat-psort]').value = sortBy();
    b.querySelector('[data-mentat-pshow]').value = showBy();
    const mb = b.querySelector('[data-mentat-pmaxbs]');
    if (document.activeElement !== mb && mb.value !== shortBs(opts.maxBs)) mb.value = shortBs(opts.maxBs);
    b.querySelector('[data-mentat-phide]').checked = !!opts.hideMugged;
    // While the country's main cash item is sold out, anyone here to buy it waits holding the cash
    // (buying abroad is paid from cash on hand; the user's request, 2026-12-07).
    const nb = b.querySelector('[data-mentat-pnote]');
    const sh = note && note.shop;
    const txt = !note ? '' : sh && sh.stock === 0
      ? `${note.item} sold out${sh.soldOutSince ? ` since ${hm(sh.soldOutSince)}` : ''}${sh.next ? ` · restock ~${hm(sh.next)} TCT` : ''} · ${M(note.amt)} a load`
      : `${note.item} in stock${sh && sh.stock ? ` (${sh.stock})` : ''}${sh && sh.next ? ` · restock ~${hm(sh.next)} TCT` : ''}`;
    const tip = !note ? '' : note.wait ? `Waited for: ~${note.rush} bought in the 10 min after a restock · ${note.n} × ${M(note.cost)}` : `Main buy here (${Math.round(note.share * 100)}% of shop sales) · ${note.n} × ${M(note.cost)}`;
    if (nb.textContent !== txt) { nb.textContent = txt; nb.title = tip; }
    nb.style.display = txt ? '' : 'none';
    return b;
  }
  function arrange(group) {
    const parent = group[0][0].parentElement;
    for (const [row] of group) if (!row.hasAttribute('data-mentat-i')) row.setAttribute('data-mentat-i', String(seq++));
    const b = bar(group);
    const show = showBy();
    let shown = 0;
    for (const [row, { id }] of group) {
      const f = facts(id);
      const ok = (show === 'all' || (show === 'cash' && f.likelyCash) || (show === 'known' && f.known) || (show === 'hm' && f.lv >= 2) || (show === 'high' && f.lv >= 3)) && !(opts.hideMugged && f.mugged) && !(opts.maxBs && !(f.bs < opts.maxBs));
      if (ok) shown++;
      const want = ok ? '' : 'none';
      if (row.style.display !== want) row.style.display = want;
    }
    const c = b.querySelector('[data-mentat-pcount]');
    const ct = shown < group.length ? `${shown} of ${group.length}` : `${group.length}`;
    if (c.textContent !== ct) c.textContent = ct;
    const torn = x => Number(x[0].getAttribute('data-mentat-i'));
    const by = {
      cash: (x, y) => facts(y[1].id).cash - facts(x[1].id).cash,
      score: (x, y) => facts(y[1].id).score - facts(x[1].id).score,
      buys: (x, y) => (facts(y[1].id).lv - facts(x[1].id).lv) || (facts(y[1].id).score - facts(x[1].id).score),
      stats: (x, y) => facts(x[1].id).bs - facts(y[1].id).bs,
    }[sortBy()];
    const sorted = group.slice().sort((x, y) => (by ? by(x, y) : 0) || torn(x) - torn(y));
    const cur = [...parent.children].filter(el => group.some(x => x[0] === el));
    if (sorted.every((x, i) => x[0] === cur[i])) return;
    const after = cur[cur.length - 1].nextSibling;
    for (const [row] of sorted) parent.insertBefore(row, after);
  }
  function decorate() {
    const groups = rows();
    const list = groups.flat();
    // Tell the app which players are on the page (for their trader scores), when that changes.
    const ids = list.map(([, x]) => x.id).sort((a, b) => a - b).join(','); // the same players in a new order isn't news
    if (ids !== sentIds) { sentIds = ids; console.debug(tag + JSON.stringify({ ids: list.map(([, x]) => x.id) })); }
    for (const [row, { id, a }] of list) {
      let box = row.querySelector(`[${MARK}]`);
      if (!box) {
        box = document.createElement('span');
        box.setAttribute(MARK, String(id));
      }
      placeRowBox(row, a, box);
      const t = mugged[id] && Date.now() - mugged[id] < PROTECT ? mugged[id] : 0;
      const inf = info[id];
      const sf = sameFaction(id, row);
      const key = `${id}|${t}|${picked === id}|${sf}|${inf ? `${inf.s}|${inf.l}${inf.bs}${inf.ff}${inf.bc || ''}|${inf.pr || ''}${inf.jb ? 'j' : ''}|${inf.ca || ''}${inf.ck || ''}` : ''}`;
      if (box.dataset.k === key) continue;
      box.dataset.k = key;
      box.innerHTML = (sf ? `<span title="In your faction" style="${PB}cursor:default;background:#c4302b;color:#fff;border:1px solid #ff8a84;">${FIST} Your faction</span>` : '')
        + `<button type="button" data-mentat-pick="${id}" title="Show in Mentat's Mugger tab" style="${PB}background:${picked === id ? '#9a6a1f' : '#2c2924'};color:#f6f1e9;border:1px solid #c99a4a;">Scan</button>`
        + `<a href="https://www.torn.com/page.php?sid=attack&user2ID=${id}" title="Open the attack page" style="${PB}background:#7a2a24;color:#fff;border:1px solid #c4554e;">Attack</a>`
        + (inf && inf.bs ? `<span title="${inf.bs} est.${inf.bc ? ` · ${pct(inf.bp)} of yours` : ''}${inf.ff !== null && inf.ff !== undefined ? ` · FF ${Number(inf.ff).toFixed(2)}` : ''}" style="${PB}cursor:default;background:#2c2924;color:${(inf.bc && BC[inf.bc]) || '#cfd3d8'};${inf.bc === 'w' ? 'font-weight:700;' : ''}border:1px solid #6b6052;">${inf.bs}</span>` : '')
        + (!inf ? `<span title="Reading the market database…" style="${PB}cursor:default;background:#2c2924;color:#a99d8c;border:1px solid #6b6052;">…</span>`
          : inf.s === null || inf.s === undefined ? `<span title="Not in the market database" style="${PB}cursor:default;background:#2c2924;color:#a99d8c;border:1px solid #6b6052;">N/A</span>`
            : `<span title="${String(inf.tip || '').replace(/"/g, '&quot;')}" style="${PB}cursor:default;background:#2c2924;color:#f6f1e9;border:1px solid #6b6052;">${inf.s}${inf.l ? ` <b style="color:${LC[inf.l]}">${inf.l}</b>` : ''}</span>`)
        // What your scans this trip found (kept until you leave): mug protection and a 7★ Clothing Store job.
        + (inf && inf.pr && !(t && inf.pr === 's') ? `<span title="${String(inf.pt || '').replace(/"/g, '&quot;')}" style="${PB}cursor:default;background:${inf.pr === 's' ? '#45201d' : '#3a2c14'};color:${inf.pr === 's' ? '#ff9d96' : '#ffcf8f'};border:1px solid ${inf.pr === 's' ? '#c4554e' : '#b8893a'};">${inf.pr === 's' ? 'Mug prot.' : 'Prot.?'}</span>` : '')
        + (inf && inf.jb ? `<span title="${String(inf.jb).replace(/"/g, '&quot;')}" style="${PB}cursor:default;background:#45201d;color:#ff9d96;border:1px solid #c4554e;">7★ Clothing</span>` : '')
        // Likely cash: a load of what they buy here (their record), or a best guess ("?").
        + (inf && inf.ca ? `<span title="${String(inf.ct || '').replace(/"/g, '&quot;')}" style="${PB}cursor:default;background:#2c2924;color:${inf.ck === 'g' ? '#ffcf8f' : '#9fde8e'};border:1px ${inf.ck === 'g' ? 'dashed' : 'solid'} #6b6052;">${M(inf.ca)}${inf.ck === 'g' ? '?' : ''}</span>` : '')
        + (t ? `<span title="You mugged them ${ago(t)}: protected until ${tct(t + PROTECT)} TCT" style="${PB}cursor:default;background:#45201d;color:#ff9d96;border:1px solid #c4554e;">✓ mugged</span>` : '');
    }
    for (const g of groups) arrange(g);
  }
  // main.js passes in who you've mugged (the last 12 hours) and who's picked.
  window.__mentatPeopleSet = (m, p, i, o, n, f) => { mugged = m || {}; picked = Number(p) || 0; if (i) info = i; if (o) opts = { ...opts, ...o }; if (n !== undefined) note = n; if (f !== undefined) own = Number(f) || 0; decorate(); };
  document.addEventListener('change', e => {
    const el = e.target;
    if (!el || !el.closest || !el.closest('[data-mentat-bar]')) return;
    if (el.hasAttribute('data-mentat-psort')) opts.sort = el.value;
    else if (el.hasAttribute('data-mentat-pshow')) opts.show = el.value;
    else if (el.hasAttribute('data-mentat-phide')) opts.hideMugged = el.checked;
    else if (el.hasAttribute('data-mentat-pmaxbs')) { opts.maxBs = parseBs(el.value); el.value = shortBs(opts.maxBs); }
    else return;
    console.debug(tag + JSON.stringify({ opt: opts })); // the app keeps it
    decorate();
  }, true);
  let timer = 0;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(decorate, 300); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-mentat-pick]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    console.debug(tag + JSON.stringify({ pick: Number(b.dataset.mentatPick) }));
  }, true);
  decorate();
  return 1;
}

const peopleScript = () => `(${mentatPeople.toString()})(${JSON.stringify(PEOPLE_TAG)})`;
const peopleUpdate = (mugged, picked, info, opts, note, own) => `window.__mentatPeopleSet && window.__mentatPeopleSet(${JSON.stringify(mugged || {})}, ${Number(picked) || 0}, ${JSON.stringify(info || {})}, ${JSON.stringify(opts || null)}, ${note === undefined ? 'undefined' : JSON.stringify(note)}${own === undefined ? '' : `, ${Number(own) || 0}`}); 1`;

module.exports = { PEOPLE_WORLD, PEOPLE_TAG, peopleScript, peopleUpdate, mentatPeople };
