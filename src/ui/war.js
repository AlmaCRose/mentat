'use strict';
/* global S, $, panel, esc, num, cmd, money, signClass, tct, fmtDur, fmtMin, ago, countdown, link, statusPill,
   profileUrl, attackUrl, prefs, lineChart, CHART_COLORS, syncSettingInputs, renderSafe, chainClass, openWarReport */
// War tools: ranked war overview with live scores and a score chart, raids/territory wars, and the
// war board (warboard.js) where the enemy table used to be (the user's request, 2026-12-06).

const HOUR = 3600e3;

// Lead change per hour over the last `windowMs` of the score history.
function leadRate(points, windowMs = HOUR) {
  if (!points || points.length < 2) return null;
  const last = points[points.length - 1];
  const from = points.find(p => p[0] >= last[0] - windowMs) || points[0];
  const dt = (last[0] - from[0]) / HOUR;
  if (dt < 0.05) return null;
  return {
    lead: ((last[1] - last[2]) - (from[1] - from[2])) / dt,
    us: (last[1] - from[1]) / dt,
    them: (last[2] - from[2]) / dt,
  };
}

// ---- Chains: yours and theirs, side by side ----
const CHAIN_BONUSES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
function chainBox(label, c, note) {
  const now = Date.now();
  if (!c) return `<div class="war-chain"><div class="muted small">${label}</div><div class="time mono muted">–</div><div class="small muted">${note || 'Loading…'}</div></div>`;
  const active = c.current > 0 && !c.cooldown && c.expiresAt > now;
  const next = CHAIN_BONUSES.find(b => b > c.current);
  if (active) {
    return `<div class="war-chain"><div class="muted small">${label}</div>
      <div class="time mono ${chainClass((c.expiresAt - now) / 1000)}" data-chain-until="${c.expiresAt}">${fmtDur((c.expiresAt - now) / 1000)}</div>
      <div class="small"><b>${num(c.current)}</b> hits${c.modifier && c.modifier !== 1 ? ` · ×${c.modifier}` : ''}${next ? ` · next bonus ${num(next)} <span class="muted">(${num(next - c.current)} to go)</span>` : ''}</div></div>`;
  }
  if (c.cooldown && c.cooldownUntil > now) {
    return `<div class="war-chain"><div class="muted small">${label}</div><div class="time mono muted">${countdown(c.cooldownUntil, '0:00')}</div><div class="small muted">cooldown after a ${num(c.current)} chain</div></div>`;
  }
  return `<div class="war-chain"><div class="muted small">${label}</div><div class="time mono muted">0:00</div><div class="small muted">no chain running</div></div>`;
}
function chainsCard(w) {
  const ours = S.features.chain && S.features.chain.chain;
  const enemyName = (w.enemy && w.enemy.name) || (w.target && w.target.name) || 'Enemy';
  const ourNote = !(S.settings && S.settings.chain && S.settings.chain.enabled) ? 'Chain timer is off (Chain tab)' : ours && ours.noFaction ? 'No faction' : '';
  return `<div class="war-card war-chains">
    ${chainBox(`Your chain${w.own ? ` · ${esc(w.own.name)}` : ''}`, ours && !ours.noFaction ? ours : null, ourNote)}
    ${chainBox(`Their chain · ${esc(enemyName)}`, w.enemyChain && !w.enemyChain.none ? w.enemyChain : null, w.target ? '' : 'No opponent')}
  </div>`;
}

// ---- Estimated stats vs yours, coloured like WTFight (the user's request 2026-12-04, fitted to their
// WTFight screenshot and rounded): greys for far weaker, white, green, blue = the best targets, orange
// around your own stats, red well above. Same bands as the war board (web/pda/mentat-war.user.js).
const EST_BANDS = [
  [1.15, 'rd', 'over 115% of yours'], [0.8, 'or', '80–115% of yours'], [0.6, 'bl', '60–80% of yours'], [0.4, 'gn', '40–60% of yours'],
  [0.25, 'w', '25–40% of yours'], [0.15, 'g2', '15–25% of yours'], [0.01, 'g1', '1–15% of yours'], [0, 'g0', 'under 1% of yours'],
];
function estBand(bs, mine) {
  if (!bs || !mine) return null;
  const ratio = bs / mine;
  const band = EST_BANDS.find(([min]) => ratio >= min) || EST_BANDS[EST_BANDS.length - 1];
  return { ratio, cls: `est-${band[1]}`, label: band[2] };
}
// Share of your stats: a percentage, or a multiple once it's 10× or more.
const ratioText = r => (r >= 10 ? `${r >= 100 ? Math.round(r) : r.toFixed(1)}×` : `${Math.round(r * 100)}%`);

function rankedCard(w, r) {
  const now = Date.now();
  const own = w.own ? w.own.id : 0;
  const us = r.factions.find(f => f.id === own) || r.factions[0];
  const them = r.factions.find(f => f !== us) || r.factions[1] || { name: '?', score: 0, chain: 0 };
  const lead = us.score - them.score;
  const h = w.history;
  const rate = h ? leadRate(h.points) : null;
  const factionLink = f => link(`https://www.torn.com/factions.php?step=profile&ID=${f.id}`, esc(f.name));
  if (w.phase === 'upcoming') {
    return `<div class="war-card">
      <div class="war-title">Ranked war vs ${factionLink(them)}</div>
      <div class="war-big">Starts in ${countdown(r.start, 'now')}</div>
      <div class="muted">${tct(r.start)} TCT · target lead ${num(r.target)}</div></div>`;
  }
  const ended = w.phase === 'ended';
  const won = ended && r.winner === us.id;
  const pctToTarget = r.target ? Math.max(0, Math.min(1, lead / r.target)) : 0;
  const eta = !ended && rate && rate.lead > 0 && lead < r.target ? (r.target - lead) / rate.lead : null;
  return `<div class="war-card">
    <div class="row between wrap"><div class="war-title">Ranked war${ended ? ` · ended ${ago(r.end)}` : ''}</div>
      <span class="muted small">${ended ? `${tct(r.start)} → ${tct(r.end)} TCT` : `running ${fmtDur((now - r.start) / 1000)} · since ${tct(r.start)} TCT`}</span></div>
    <div class="war-sides">
      <div class="war-side us"><div class="muted small">${esc(us.name)} (you)</div><div class="war-score">${num(us.score)}</div><div class="small">chain ${num(us.chain)}${rate ? ` · +${num(Math.round(rate.us))}/h` : ''}</div></div>
      <div class="war-mid"><div class="war-lead ${signClass(lead)}">${lead > 0 ? '+' : ''}${num(lead)}</div><div class="muted small">lead · target ${num(r.target)}</div></div>
      <div class="war-side them"><div class="muted small">${factionLink(them)}</div><div class="war-score">${num(them.score)}</div><div class="small">chain ${num(them.chain)}${rate ? ` · +${num(Math.round(rate.them))}/h` : ''}</div></div>
    </div>
    <div class="war-progress" title="Lead towards the target"><span style="width:${(pctToTarget * 100).toFixed(1)}%"></span></div>
    <div class="small muted" style="margin-top:4px">${ended ? (r.winner ? (won ? '<span class="pos">You won.</span>' : '<span class="neg">You lost.</span>') : 'Ended.') : `${lead >= 0 ? `${(pctToTarget * 100).toFixed(1)}% of the target lead` : `${num(-lead)} behind`}${rate ? ` · lead ${rate.lead >= 0 ? 'growing' : 'shrinking'} ${num(Math.abs(Math.round(rate.lead)))}/h (last hour)` : ''}${eta ? ` · at this pace the target is reached in ~${fmtMin(eta * 60)} (the target also drops over time)` : ''}`}</div>
    <div class="chart-title" style="margin-top:10px">Score</div><div id="war-score-chart"></div>
  </div>`;
}

function otherWars(w) {
  if (!w.wars) return '';
  const own = w.own ? w.own.id : 0;
  const rows = [
    ...w.wars.raids.map(x => ({ kind: 'Raid', ...x })),
    ...w.wars.territory.map(x => ({ kind: `Territory ${x.territory}`, ...x })),
  ];
  if (!rows.length) return '';
  return `<h3>Raids &amp; territory wars</h3><table class="data">
    <tr><th>War</th><th>Opponent</th><th class="num">Score</th><th class="num">Chain</th><th>Status</th><th></th></tr>
    ${rows.map(x => {
      const us = x.factions.find(f => f.id === own) || {};
      const them = x.factions.find(f => f.id !== own) || {};
      return `<tr><td>${esc(x.kind)}</td><td>${esc(them.name || '?')}</td><td class="num">${num(us.score || 0)} – ${num(them.score || 0)}</td><td class="num">${num(us.chain || 0)} – ${num(them.chain || 0)}</td>
        <td>${x.end ? `ended ${ago(x.end)}` : `since ${tct(x.start)} TCT`}</td><td><button data-war-watch="${them.id}">Watch</button></td></tr>`;
    }).join('')}</table>`;
}

// The War page (the user's request, 2026-12-06: "all the features of the war board" here, the board
// in place of the enemy table): the toolbar, ranked war, chains and other wars at the top, then the
// war board itself (warboard.js mounts the PDA plugin in .war-board and keeps it there across
// redraws), then the availability chart. The board has the hit queue, dibs, med deals, the enemy
// and faction lists, energy, FFScouter search and its own Live.
function warParts() {
  const el = panel('war');
  if (!el) return null;
  if (!el.querySelector(':scope > .war-main')) el.innerHTML = '<div class="war-main"></div><div class="war-board"></div><div class="war-after"></div>';
  return { el, main: el.querySelector(':scope > .war-main'), board: el.querySelector(':scope > .war-board'), after: el.querySelector(':scope > .war-after') };
}

function renderWar() {
  const parts = warParts();
  if (!parts || !parts.el.classList.contains('active')) return;
  const { main, board, after } = parts;
  const blank = html => { main.innerHTML = html; after.innerHTML = ''; board.hidden = true; };
  if (!S.api.hasKey) return blank('<div class="empty">Add your Torn API key in Settings to use war tools.</div>');
  const w = S.features.war;
  if (!w) return blank('<div class="empty">Loading…</div>');
  board.hidden = false;
  const r = w.wars && w.wars.ranked;

  main.innerHTML = `
    <div class="toolbar">
      <span class="muted small">${w.own ? `${esc(w.own.name)}${w.own.tag ? ` [${esc(w.own.tag)}]` : ''}${w.own.rank ? ` · ${esc(w.own.rank)}` : ''}` : w.noFaction ? 'You are not in a faction.' : 'Loading your faction…'}</span>
      <span class="spacer"></span>
      <label>Refresh every <select data-set="war.interval" data-num><option value="15">15 s</option><option value="30">30 s</option><option value="60">1 min</option><option value="120">2 min</option></select></label>
      <button data-cmd="war.refresh">Refresh now</button>
      <button data-war-report title="A post-war report with accolades, ready for Discord">War report</button>
    </div>
    ${w.error ? `<div class="note neg">${esc(w.error)}</div>` : ''}
    ${w.watchId ? `<div class="note">This app is following faction #${w.watchId} (set earlier) instead of your war. <button data-war-watch="0">Follow my war</button></div>` : ''}
    ${r ? rankedCard(w, r) : `<div class="war-card"><div class="war-title">No ranked war right now</div><div class="muted small">${w.wars ? `Checked ${ago(w.wars.fetchedAt)}.` : 'Checking…'} When your faction is matched, the countdown and live scores show here.</div></div>`}
    ${w.own || w.target ? chainsCard(w) : ''}
    ${otherWars(w)}`;
  after.innerHTML = `
    ${w.history && w.history.avail.length > 1 ? '<div class="chart-title" style="margin-top:10px">Enemy availability during the war</div><div id="war-avail-chart"></div>' : ''}
    <div class="note">The war board above is the same one as in Torn PDA and browsers: the hit queue, dibs, med deals, the enemy and your faction with estimated energy and drugs, and FFScouter search. Attack opens the attack page in the Torn browser; nothing is done for you. Alerts → "War enemy out of hospital" can warn you before someone comes out.</div>`;
  syncSettingInputs();

  const h = w.history;
  const sc = $('#war-score-chart');
  if (sc && h) {
    lineChart(sc, {
      series: [
        { name: 'You', points: h.points.map(p => [p[0], p[1]]), color: CHART_COLORS[0] },
        { name: r ? ((r.factions.find(f => !w.own || f.id !== w.own.id) || {}).name || 'Enemy') : 'Enemy', points: h.points.map(p => [p[0], p[2]]), color: CHART_COLORS[1] },
      ],
      yFmt: v => num(Math.round(v)), empty: 'The score chart builds up while the app runs during the war.',
    });
  } else if (sc) sc.innerHTML = '<div class="muted small">The score chart builds up while the app runs during the war.</div>';
  const ac = $('#war-avail-chart');
  if (ac && h) {
    lineChart(ac, {
      series: [
        { name: 'Hittable', points: h.avail.map(p => [p[0], p[1]]), color: CHART_COLORS[2] },
        { name: 'In hospital', points: h.avail.map(p => [p[0], p[2]]), color: CHART_COLORS[1] },
        { name: 'Online / idle', points: h.avail.map(p => [p[0], p[3]]), color: CHART_COLORS[0] },
      ],
      yFmt: v => String(Math.round(v)), yZero: true,
    });
  }
}

function initWar() {
  const el = panel('war');
  el.addEventListener('click', e => {
    if (e.target.closest('[data-war-report]')) { openWarReport(); return; }
    const wch = e.target.closest('[data-war-watch]');
    if (wch) cmd('war.watch', Number(wch.dataset.warWatch) || 0);
  });
}
