'use strict';
/* global panel, esc, num, cmd, svgEl, niceTicks, makeTooltip, compactNum, CHART_COLORS, GM_STATS, GM_JUMP_MIN_E, gmMs, gmDays, gmWeeks, gmSummary, gmLastDays, copyText */
/* exported renderGym, initGym */
// Gym tab (the user's request, 2026-12-12; first a one-off report, 2026-12-10): battle stat gains
// each week since signup, which weeks had happy jumps, gym energy each week and stats per energy each
// day. Data: features/gym.js (your daily personal-stat snapshots); maths: gym-math.js.

const GY = { data: null, err: '', busy: false, sig: '', timer: 0, resize: 0 };
const GY_JUMP = 'var(--happy)'; // Torn's happy colour; normal training in the chart blue
const GY_OTHER = CHART_COLORS[0];
const GY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const gyDay = key => { const d = new Date(gmMs(key)); return `${d.getUTCDate()} ${GY_MONTHS[d.getUTCMonth()]}`; };
const GY_HEAD = { strength: 'Str', defense: 'Def', speed: 'Spd', dexterity: 'Dex' };
const gyPct = v => (v === null || v === undefined ? '' : `${Math.abs(v) >= 100 ? num(Math.round(v)) : v.toFixed(1)}%`);
const gyRange = w => `${gyDay(w.from)} – ${gyDay(w.to)}`;
const GY_NAMES = { strength: 'Strength', defense: 'Defense', speed: 'Speed', dexterity: 'Dexterity' };
const gySigned = (gain, pct) => `${gain >= 0 ? '+' : ''}${num(gain)} (${pct === null ? '–' : `${pct >= 0 ? '+' : ''}${gyPct(pct)}`})`;

// The Copy button's text: the last 7 days' gains per stat and in total, and the gym energy.
function gyCopyText(r) {
  return [
    `Stat gains ${gyRange(r)}`,
    ...GM_STATS.map(k => `${GY_NAMES[k]}: ${gySigned(r.stats[k].gain, r.stats[k].pct)}`),
    `Total: ${gySigned(r.total.gain, r.total.pct)}`,
    `Energy trained: ${num(r.energy)}`,
  ].join('\n');
}

async function gyLoad() {
  if (GY.busy) return;
  GY.busy = true;
  try {
    GY.data = await cmd('gym.data');
    GY.err = GY.data.err || '';
  } catch (e) { GY.err = String(e.message || e).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); }
  GY.busy = false;
  const p = panel('gym');
  if (p && p.classList.contains('active')) renderGym();
}

// Columns with stacked segments ({ v, color }, bottom first), 2px apart, the top one rounded.
// cap: values above it are cut off, with a break mark and their value printed above.
function gyColumns(host, { items, segs, cap = 0, yFmt = compactNum, label, title, rows, height = 190 }) {
  host.textContent = '';
  host.classList.add('chart');
  if (!items.length) { host.innerHTML = '<div class="chart-empty">Not enough data yet</div>'; return; }
  const W = Math.max(240, host.clientWidth || 320), H = height;
  const totals = items.map(it => segs(it).reduce((a, s) => a + Math.max(0, s.v), 0));
  const hi = Math.max(...totals) || 1;
  const ticks = niceTicks(0, cap ? Math.min(cap, hi) : hi, 4);
  const top = ticks[ticks.length - 1];
  const over = totals.some(t => t > top);
  const M = { l: 44, r: 6, t: over ? 32 : 8, b: 18 };
  const Y = v => M.t + (1 - Math.min(v, top) / top) * (H - M.t - M.b);
  const slot = (W - M.l - M.r) / items.length;
  const bw = Math.max(1, Math.min(24, slot * 0.78));
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });
  for (const v of ticks) {
    svg.appendChild(svgEl('line', { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: 'chart-grid' }));
    const tx = svgEl('text', { x: M.l - 6, y: Y(v) + 4, class: 'chart-axis', 'text-anchor': 'end' });
    tx.textContent = yFmt(v);
    svg.appendChild(tx);
  }
  const every = Math.max(1, Math.ceil(items.length / Math.max(2, Math.floor((W - M.l - M.r) / 52))));
  const tip = makeTooltip(host);
  let overN = 0;
  items.forEach((it, i) => {
    const cx = M.l + slot * i + slot / 2, x = cx - bw / 2;
    const ss = segs(it).filter(s => s.v > 0);
    let base = 0;
    ss.forEach((s, j) => {
      const bottom = Y(base) - (j ? 2 : 0), y = Y(base + s.v);
      base += s.v;
      const h = bottom - y;
      if (h <= 0) return;
      const r = j === ss.length - 1 ? Math.min(4, h, bw / 2) : 0;
      const p = svgEl('path', { d: `M${x},${bottom}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${bottom}Z`, class: 'chart-bar' });
      p.style.fill = s.color;
      svg.appendChild(p);
    });
    if (totals[i] > top) {
      const by = Y(top * 0.86);
      const brk = svgEl('line', { x1: x - 1, x2: x + bw + 1, y1: by + 2, y2: by - 2, class: 'gy-break' });
      svg.appendChild(brk);
      const tx = svgEl('text', { x: cx, y: M.t - 6 - (overN++ % 2) * 12, class: 'gy-label', 'text-anchor': cx < M.l + 24 ? 'start' : cx > W - M.r - 24 ? 'end' : 'middle' });
      tx.textContent = yFmt(totals[i]);
      svg.appendChild(tx);
    }
    if (i % every === 0) {
      const tx = svgEl('text', { x: cx, y: H - 4, class: 'chart-axis', 'text-anchor': i === 0 ? 'start' : 'middle' });
      tx.textContent = label(it);
      svg.appendChild(tx);
    }
    const hit = svgEl('rect', { x: M.l + slot * i, y: 0, width: slot, height: H - M.b, fill: 'transparent' });
    hit.addEventListener('pointermove', e => { const rr = svg.getBoundingClientRect(); tip.show(cx, e.clientY - rr.top, rows(it), title(it)); });
    hit.addEventListener('pointerleave', () => tip.hide());
    svg.appendChild(hit);
  });
  host.appendChild(svg);
}

// Stats per energy on each day with GM_NORMAL_MIN_E (100) or more trained; jump days on top.
function gyDots(host, days) {
  host.textContent = '';
  host.classList.add('chart');
  const pts = days.filter(d => d.energy >= 100 && d.perE !== null).sort((a, b) => a.jump - b.jump);
  if (pts.length < 2) { host.innerHTML = '<div class="chart-empty">Not enough data yet</div>'; return; }
  const W = Math.max(240, host.clientWidth || 320), H = 190;
  const M = { l: 44, r: 10, t: 8, b: 18 };
  const x0 = Math.min(...pts.map(p => p.ms)), x1 = Math.max(...pts.map(p => p.ms)) || x0 + 1;
  const ticks = niceTicks(0, Math.max(...pts.map(p => p.perE)), 4);
  const top = ticks[ticks.length - 1];
  const X = t => M.l + ((t - x0) / (x1 - x0 || 1)) * (W - M.l - M.r);
  const Y = v => M.t + (1 - v / top) * (H - M.t - M.b);
  const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });
  for (const v of ticks) {
    svg.appendChild(svgEl('line', { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), class: 'chart-grid' }));
    const tx = svgEl('text', { x: M.l - 6, y: Y(v) + 4, class: 'chart-axis', 'text-anchor': 'end' });
    tx.textContent = v < 10 ? String(v) : compactNum(v);
    svg.appendChild(tx);
  }
  for (let i = 0; i <= 3; i++) {
    const t = x0 + ((x1 - x0) * i) / 3;
    const tx = svgEl('text', { x: X(t), y: H - 4, class: 'chart-axis', 'text-anchor': i === 0 ? 'start' : i === 3 ? 'end' : 'middle' });
    tx.textContent = gyDay(new Date(t).toISOString().slice(0, 10));
    svg.appendChild(tx);
  }
  for (const p of pts) {
    const c = svgEl('circle', { cx: X(p.ms), cy: Y(p.perE), r: 4, class: 'chart-dot' });
    c.style.fill = p.jump ? GY_JUMP : GY_OTHER;
    svg.appendChild(c);
  }
  const ring = svgEl('circle', { r: 7, class: 'gy-ring', visibility: 'hidden' });
  svg.appendChild(ring);
  const hit = svgEl('rect', { x: M.l, y: 0, width: W - M.l - M.r, height: H - M.b, fill: 'transparent' });
  svg.appendChild(hit);
  host.appendChild(svg);
  const tip = makeTooltip(host);
  hit.addEventListener('pointermove', e => {
    const rr = svg.getBoundingClientRect();
    const px = e.clientX - rr.left, py = e.clientY - rr.top;
    let best = null, bd = Infinity;
    for (const p of pts) { const d = (X(p.ms) - px) ** 2 + (Y(p.perE) - py) ** 2; if (d < bd) { bd = d; best = p; } }
    if (!best) return;
    ring.setAttribute('cx', X(best.ms));
    ring.setAttribute('cy', Y(best.perE));
    ring.setAttribute('visibility', 'visible');
    const rows = [
      { color: best.jump ? GY_JUMP : GY_OTHER, value: best.perE.toFixed(1), label: 'stats per energy' },
      { value: num(best.energy), label: `E · +${num(best.gain)} stats` },
    ];
    if (best.jump && best.mult) rows.push({ value: `${best.mult.toFixed(1)}×`, label: `normal days (${best.normal.toFixed(1)})` });
    if (best.ecstasy || best.boosters) rows.push({ value: `${best.ecstasy} / ${best.boosters}`, label: 'ecstasy / boosters' });
    tip.show(X(best.ms), py, rows, `${gyDay(best.date)}${best.jump ? ' · happy jump' : ''}`);
  });
  hit.addEventListener('pointerleave', () => { ring.setAttribute('visibility', 'hidden'); tip.hide(); });
}

const gyLegend = (a, b, dot) => `<div class="chart-legend"><span><span class="chart-key gy-key${dot ? ' gy-dotkey' : ''}" style="background:${GY_JUMP}"></span>${a}</span><span><span class="chart-key gy-key${dot ? ' gy-dotkey' : ''}" style="background:${GY_OTHER}"></span>${b}</span></div>`;

function renderGym() {
  const el = panel('gym');
  if (!el || !el.classList.contains('active')) return;
  if (!GY.data && !GY.busy && !GY.err) { gyLoad(); }
  const d = GY.data;
  const sig = d ? `${d.snaps.length}|${d.left}|${d.running}|${GY.err}|${el.clientWidth}` : `none|${GY.err}`;
  if (sig === GY.sig && el.firstChild) return; // nothing new (the poll): keep the charts and any tooltip
  GY.sig = sig;
  const status = !d ? (GY.err ? '' : 'Loading…')
    : d.left && d.need ? `Reading your history: ${num(Math.max(0, d.need - d.left))} of ${num(d.need)} days`
      : d.snaps.length ? `Through ${gyDay(d.snaps[d.snaps.length - 1].date)}` : '';
  const last7 = d ? gmLastDays(d.snaps, 7) : null;
  const bar = `<div class="toolbar">${last7 ? `<button data-gy-act="copy" title="${esc(gyRange(last7))}">Copy last 7 days</button>` : ''}${status ? `<span class="muted small">${esc(status)}</span>` : ''}${GY.err ? `<span class="neg small">${esc(GY.err)}</span>` : ''}</div>`;
  const snaps = d ? d.snaps : [];
  const days = gmDays(snaps);
  const weeks = gmWeeks(snaps, days);
  const s = gmSummary(snaps, days, weeks);
  if (!s || !weeks.length) { el.innerHTML = `${bar}<div class="empty">${d && d.running ? 'Reading your stats…' : 'No history yet.'}</div>`; return; }
  const lw = s.lastWeek;
  const daily = days.length > 0 && !d.left; // jump figures only once every day is read
  el.innerHTML = `${bar}
    <div class="grid4" style="margin-bottom:8px">
      <div class="stat"><div class="k">Battle stats</div><div class="v">${num(s.end)}</div><div class="small muted">${lw ? `${gyPct(lw.pct)} last week` : `from ${num(s.start)}`}</div></div>
      <div class="stat"><div class="k">Gym energy</div><div class="v">${num(s.energy)}</div><div class="small muted">${lw ? `${num(lw.energy)} last week` : 'since signup'}</div></div>
      ${daily ? `<div class="stat"><div class="k">Happy jumps</div><div class="v">${num(s.jumps)}</div><div class="small muted">${s.lastJump ? `last ${gyDay(s.lastJump)}` : 'none'}</div></div>
      <div class="stat"><div class="k">Jump payoff</div><div class="v">${s.mult ? `${s.mult.toFixed(1)}×` : '–'}</div><div class="small muted">vs normal days</div></div>
      <div class="stat"><div class="k">Jump share</div><div class="v">${gyPct(s.jumpGainPct)}</div><div class="small muted">of gains, ${gyPct(s.jumpEnergyPct)} of energy</div></div>` : ''}
    </div>
    <div class="chart-title">Battle stat gain each week</div>
    ${gyLegend('Happy jump', 'No jump')}
    <div id="gy-pct"></div>
    <div class="chart-title">Gym energy each week</div>
    ${gyLegend('On jump days', 'Other days')}
    <div id="gy-energy"></div>
    ${daily ? `<div class="chart-title">Stats per energy each day</div>${gyLegend('Happy jump', 'Other day', true)}<div id="gy-dots"></div>` : ''}
    <h3>Weeks</h3>
    <div class="table-wrap"><table class="data">
      <tr><th class="num">Week</th><th>Dates</th><th class="num">Total</th>${GM_STATS.map(k => `<th class="num">${GY_HEAD[k]}</th>`).join('')}<th class="num">Gained</th><th class="num">Gym E</th><th class="num">Per E</th><th class="num">Ecstasy</th><th class="num">Boosters</th><th class="num">Jumps</th></tr>
      ${weeks.slice().reverse().map(w => `<tr class="${w.jumpWeek ? 'gy-jump' : ''}"><td class="num">${w.n}</td><td class="small nowrap">${esc(gyRange(w))}${w.partial && w.n === weeks.length ? ' <span class="muted">so far</span>' : ''}</td>
        <td class="num"><b>${gyPct(w.pct)}</b></td>${GM_STATS.map(k => `<td class="num">${w.stats[k].gain ? gyPct(w.stats[k].pct) : '<span class="muted">–</span>'}</td>`).join('')}
        <td class="num">${num(w.gain)}</td><td class="num">${num(w.energy)}</td><td class="num">${w.perE === null ? '' : w.perE.toFixed(1)}</td>
        <td class="num">${w.ecstasy || ''}</td><td class="num">${w.boosters || ''}</td><td class="num">${w.jumps === null ? '<span class="muted">?</span>' : w.jumps || ''}</td></tr>`).join('')}
    </table></div>
    <div class="note">Weeks Mon–Sun TCT. Happy jump: ecstasy and ${num(GM_JUMP_MIN_E)}+ E trained the same day. Boosters include Erotic DVDs.${s.dailyFrom && gmMs(s.dailyFrom) > gmMs(s.from) + 86400e3 ? ` Daily detail from ${gyDay(s.dailyFrom)}.` : ''}</div>`;

  gyColumns(el.querySelector('#gy-pct'), {
    items: weeks, cap: 100, yFmt: v => `${num(Math.round(v))}%`,
    segs: w => [{ v: w.pct || 0, color: w.jumpWeek ? GY_JUMP : GY_OTHER }],
    label: w => gyDay(w.monday), title: w => `Week ${w.n} · ${gyRange(w)}`,
    rows: w => [
      { color: w.jumpWeek ? GY_JUMP : GY_OTHER, value: gyPct(w.pct), label: `+${num(w.gain)}` },
      { value: GM_STATS.map(k => gyPct(w.stats[k].pct) || '0%').join(' / '), label: 'str / def / spd / dex' },
      { value: num(w.energy), label: `E${w.jumps ? ` · ${w.jumps} jump${w.jumps > 1 ? 's' : ''}` : ''}` },
    ],
  });
  gyColumns(el.querySelector('#gy-energy'), {
    items: weeks,
    segs: w => (w.jumpEnergy === null ? [{ v: w.energy, color: GY_OTHER }] : [{ v: w.jumpEnergy, color: GY_JUMP }, { v: w.energy - w.jumpEnergy, color: GY_OTHER }]),
    label: w => gyDay(w.monday), title: w => `Week ${w.n} · ${gyRange(w)}`,
    rows: w => [
      { value: num(w.energy), label: 'E' },
      ...(w.jumpEnergy === null ? [] : [{ color: GY_JUMP, value: num(w.jumpEnergy), label: 'on jump days' }, { color: GY_OTHER, value: num(w.energy - w.jumpEnergy), label: 'other days' }]),
      { value: w.perE === null ? '–' : w.perE.toFixed(1), label: 'stats per energy' },
    ],
  });
  const dots = el.querySelector('#gy-dots');
  if (dots) gyDots(dots, days);
}

function initGym() {
  const el = panel('gym');
  if (el) el.addEventListener('click', async e => {
    const b = e.target.closest('[data-gy-act="copy"]');
    const r = b && GY.data && gmLastDays(GY.data.snaps, 7);
    if (!r) return;
    const ok = await copyText(gyCopyText(r));
    b.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => { if (b.isConnected) b.textContent = 'Copy last 7 days'; }, 2000);
  });
  // While the history is being read: check every 3 s; otherwise once a minute (the next day, a retry).
  clearInterval(GY.timer);
  GY.timer = setInterval(() => {
    const p = panel('gym');
    if (!p || !p.classList.contains('active') || document.hidden || GY.busy) return;
    if (!GY.data || GY.data.running || Date.now() % 60e3 < 3e3) gyLoad();
  }, 3e3);
  window.addEventListener('resize', () => {
    clearTimeout(GY.resize);
    GY.resize = setTimeout(() => { GY.sig = ''; renderGym(); }, 200);
  });
}
