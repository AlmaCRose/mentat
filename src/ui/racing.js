'use strict';
/* global $, panel, esc, num, cmd, prefs, fmtAgo, countdown, navView, navSubnav, navOpen, RC_TRACKS, RC_TYPES, RC_CLASSES, RC_RANK, rcClassFrom, rcRecommend, rcStockPick, rcCarBuild, rcFullBuild, rcProgress, rcBestFit, rcTrackStatus, rcOrderStatus, rcRaceSummary, rcLap */
/* exported renderRacing, initRacing */
// Racing tab (the user's request, 2026-12-12): a build helper from torn.ing's racing guide
// (racing-math.js) with your own garage, parts and races from Torn (features/racing.js).
//   Garage: your class, skill, the race you're in and the car to bring, your cars, the build order.
//   Tracks: per track the stock pick for a class, the best full build and how close you are.
//   Build sheet: every part of a build, ticked off against one of your cars, with what's left.
//   My races: your race history added up per track and per car.

const RC = { data: null, busy: false, err: '', loadedAt: 0, timer: 0, all: false };
const rcOpts = () => Object.assign({ car: 'Edomondo NSX', surface: 'T', ratio: 'SR', turbo: 'T3', own: 0, cls: '' }, prefs.get('racing.sheet', {}));
const rcSetOpts = patch => prefs.set('racing.sheet', Object.assign(rcOpts(), patch));
const rcBadge = (s, r, t) => `<span class="pill info mono">${esc([s, r, t].filter(Boolean).join(' '))}</span>`;
const rcTime = s => { const h = Math.floor(s / 3600); return h ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}` : rcLap(s); };
const rcDate = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

async function rcLoad(force) {
  if (RC.busy) return;
  RC.busy = true; RC.err = '';
  rcRender();
  try {
    RC.data = await cmd('race.data', !!force);
    RC.loadedAt = Date.now();
  } catch (e) { RC.err = String(e.message || e).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); }
  RC.busy = false;
  rcRender();
}

function rcRender() {
  const el = panel('racing');
  if (el && el.classList.contains('active')) renderRacing();
}

// Everything the views share, worked out from the data once per render.
function rcModel() {
  const d = RC.data;
  const ups = d.static.carupgrades || [];
  const trackName = new Map((d.static.tracks || []).map(t => [t.id, t.title]));
  const cars = (d.me.cars || []).filter(c => !c.is_removed);
  const cls = rcClassFrom(d.races, d.me.stats.points);
  const bestLap = new Map();
  for (const t of d.me.records || []) for (const r of t.records || []) {
    const s = r.lap_time / 100; // hundredths of a second
    const b = bestLap.get(t.track.name);
    if (!b || s < b.lap) bestLap.set(t.track.name, { lap: s, car: r.car_name });
  }
  return { d, ups, trackName, cars, cls, bestLap, names: Object.keys(RC_TRACKS) };
}

function rcClassCard(m) {
  const p = m.d.me.stats.points;
  const next = RC_CLASSES.find(([, need]) => need > p);
  return `<div class="stat"><div class="k">Class</div><div class="v">${esc(m.cls)}</div><div class="small muted">${num(p)} racing points${next ? ` · ${esc(next[0])} at ${num(next[1])}` : ''}</div></div>`;
}

function rcCurrent(m) {
  const cur = m.d.me.current || [];
  if (!cur.length) return '';
  return cur.map(r => {
    const x = rcRecommend(r, { cars: m.cars, ups: m.ups, cls: m.cls, meId: m.d.meId, trackName: id => m.trackName.get(id) });
    const w = x.want;
    return `<div class="rc-race">
      <b>${r.status === 'open' ? 'Next race' : 'Racing now'}: ${esc(x.track)}</b> · ${r.laps} laps · ${r.is_official ? 'official' : 'custom'}${x.stock ? ' · stock cars' : ''} · ${r.participants.current}/${r.participants.maximum} drivers
      · ${r.status === 'open' ? `starts ${countdown(r.schedule.start * 1000, 'now')}` : 'running'}
      ${x.mine ? `<br>Your car: <b>${esc(x.mine)}</b>` : ''}
      ${w ? `<br>Bring: <b>${esc(w.car)}</b>${w.label ? ` ${rcBadge(w.label)}` : ''} <span class="muted">(${esc(w.why)})</span>${w.have ? '' : ' <span class="muted">– not in your garage</span>'}` : ''}
      ${x.swap ? `<br><b class="neg">Swap to your ${esc(w.car)} before it starts.</b>` : x.right ? '<br><span class="pos">Right car.</span>' : ''}
      ${x.note ? `<br><span class="muted">${esc(x.note)}</span>` : ''}
    </div>`;
  }).join('');
}

// Tracks a car is the pick for: its best-build tracks (any progress) or, stock, your class's picks.
function rcBestFor(car, m) {
  const b = rcCarBuild(car, m.ups);
  if (!b.parts && m.cls === 'E' && (car.car_item_name === 'Edomondo Localé' || car.car_item_name === 'Stålhög 860')) return ['All tracks (one-car pick)'];
  const out = [];
  for (const t of m.names) {
    const s = rcTrackStatus(t, m.cars, m.ups);
    if (s.fit && s.fit.car.id === car.id && s.fit.state !== 'other' && (b.parts || m.cls === 'A')) out.push(t);
    else if (!b.parts) { const p = rcStockPick(m.cls, t); if (p && p.car === car.car_item_name) out.push(t); }
  }
  return out;
}

function rcGarage(body, m) {
  const st = m.d.me.stats;
  const sum = rcRaceSummary(m.d.races, m.d.meId, id => m.trackName.get(id) || `#${id}`);
  const order = rcOrderStatus(m.cars, m.ups);
  const nextStep = order.findIndex(o => !o.done);
  const classA = m.cls === 'A';
  body.innerHTML = `
    ${rcCurrent(m)}
    <div class="grid4" style="margin-bottom:8px">
      ${rcClassCard(m)}
      <div class="stat"><div class="k">Racing skill</div><div class="v">${num(st.skill)}</div><div class="small muted">${sum.all.n ? `+${sum.all.skill.toFixed(2)} in ${num(sum.all.n)} races` : ''}</div></div>
      <div class="stat"><div class="k">Races</div><div class="v">${num(st.entered)}</div><div class="small muted">${num(st.won)} won${sum.all.avgPos ? ` · avg ${sum.all.avgPos.toFixed(1)}` : ''}</div></div>
      <div class="stat"><div class="k">Cars</div><div class="v">${num(m.cars.length)}</div><div class="small muted">${num(order.filter(o => o.done).length)}/${order.length} builds done</div></div>
    </div>
    ${RC_RANK[m.cls] < RC_RANK.C ? `<div class="note" style="margin-bottom:8px">Class ${esc(m.cls)}: race stock cars and save points. A full Class A build is about 266 points; arrive in A with 250+.</div>` : ''}
    <h3>Your cars</h3>
    ${m.cars.length ? `<div class="table-wrap"><table class="data">
      <tr><th>Car</th><th>Class</th><th>Build</th><th class="num">Parts</th><th class="num">Points spent</th><th class="num">Races</th><th>Pick for</th><th></th></tr>
      ${m.cars.map(c => {
        const b = rcCarBuild(c, m.ups);
        const p = b.surface && b.surface !== 'mixed' ? rcProgress(c, m.ups, { surface: b.surface, ratio: b.ratio || 'SR', turbo: b.turbo === 'T2' ? 'T2' : 'T3' }) : null;
        const forT = rcBestFor(c, m);
        return `<tr>
          <td><b>${esc(c.car_item_name)}</b>${c.car_name ? `<div class="muted small">${esc(c.car_name)}</div>` : ''}</td>
          <td>${esc(c.class)}</td>
          <td>${b.parts ? (b.label ? rcBadge(b.label) : '<span class="muted">no T/D parts yet</span>') : '<span class="muted">Stock</span>'}${b.surface === 'mixed' ? ' <span class="pill warn">tarmac and dirt parts</span>' : ''}${b.safety ? ` <span class="pill warn" title="Safety parts don't make you faster">${b.safety} safety</span>` : ''}</td>
          <td class="num">${p ? `${p.done}/${p.total}${p.points ? `<div class="muted small">${num(p.points)} pts left</div>` : ''}` : num(b.parts)}</td>
          <td class="num">${num(c.points_spent)}</td>
          <td class="num">${num(c.races_entered)}${c.races_won ? `<div class="muted small">${num(c.races_won)} won</div>` : ''}</td>
          <td class="small">${forT.length ? esc(forT.join(', ')) : '<span class="muted">–</span>'}</td>
          <td><button data-rc-sheet="${c.id}">Parts</button></td></tr>`;
      }).join('')}
    </table></div>` : '<div class="empty">No cars enlisted. Buy one at the Docks or the Item Market and enlist it on the Raceway.</div>'}
    <h3>Build order${classA ? '' : ' <span class="muted small">(Class A)</span>'}</h3>
    <div class="table-wrap"><table class="data">
      <tr><th>#</th><th>Car</th><th>Build</th><th>For</th><th>You</th><th></th></tr>
      ${order.map((o, i) => `<tr class="${i === nextStep ? 'rc-next' : ''}">
        <td>${i + 1}</td><td><b>${esc(o.car)}</b></td><td>${rcBadge(o.surface, o.ratio, o.turbo)}</td><td class="small">${esc(o.why)}</td>
        <td class="small">${o.done ? '<span class="pill ok">Built</span>' : o.fit ? `${o.fit.progress.done}/${o.fit.progress.total} · ${num(o.fit.progress.points)} pts left` : i === nextStep ? '<b>Next</b>' : '<span class="muted">–</span>'}</td>
        <td><button data-rc-build="${esc(JSON.stringify({ car: o.car, surface: o.surface, ratio: o.ratio, turbo: o.turbo, own: o.fit ? o.fit.car.id : 0 }))}">Parts</button></td></tr>`).join('')}
    </table></div>
    <details class="rc-tips"><summary>Upgrade rules</summary><ul class="small">
      <li>T = tarmac (track tyres, paddle shift gearbox, adjustable coilovers), D = dirt (rally tyres, rally gearbox, Group N suspension).</li>
      <li>LR for long straights and top speed, SR for twisty tracks. T3 turbo adds top speed but costs some acceleration; T2 wins on tracks full of turns.</li>
      <li>Always the Stage Three remap, whatever the turbo.</li>
      <li>Skip safety parts (and Uprated Gaskets): they don't make you faster.</li>
      <li>Parts can't be removed, only replaced. Un-enlisting a car wipes its upgrades; a crash can knock some off.</li>
      <li>One setup per car: switching between tarmac and dirt pays for parts twice.</li>
      <li>Give a build 20+ races before judging it.</li>
    </ul><div class="muted small">From torn.ing's racing guide.</div></details>`;
}

function rcTracks(body, m) {
  const o = rcOpts();
  const cls = o.cls || m.cls;
  body.innerHTML = `
    <div class="toolbar"><label>Stock pick for <select data-rc-opt="cls">${RC_CLASSES.map(([c]) => `<option value="${c}" ${c === cls ? 'selected' : ''}>Class ${c}${c === m.cls ? ' (you)' : ''}</option>`).join('')}</select></label></div>
    <div class="table-wrap"><table class="data">
      <tr><th>Track</th><th class="num">Length</th><th>Type</th><th>Stock pick</th><th>Best full build</th><th>Your garage</th><th class="num">Your best lap</th><th></th></tr>
      ${m.names.map(t => {
        const [len, ty] = RC_TRACKS[t];
        const s = rcStockPick(cls, t);
        const has = s && m.cars.some(c => c.car_item_name === s.car);
        const b = rcTrackStatus(t, m.cars, m.ups);
        const f = b.fit;
        const you = !f ? '<span class="muted">–</span>' : f.state === 'built' ? '<span class="pill ok">Built</span>'
          : f.state === 'building' ? `${f.progress.done}/${f.progress.total} · ${num(f.progress.points)} pts left`
          : `<span class="muted">Yours is ${esc(f.build.label || 'stock')}</span>`;
        const lap = m.bestLap.get(t);
        return `<tr>
          <td><b>${esc(t)}</b></td><td class="num">${len.toFixed(2)} mi</td><td class="small">${esc(RC_TYPES[ty])}</td>
          <td>${s ? `${esc(s.car)}${has ? ' <span class="pill ok">have</span>' : ''}<div class="muted small">${esc(s.why)}</div>` : '<span class="muted">–</span>'}</td>
          <td><b>${esc(b.car)}</b> ${rcBadge(b.surface, b.ratio, b.turbo)}${b.note ? `<div class="muted small">${esc(b.note)}</div>` : ''}</td>
          <td class="small">${you}</td>
          <td class="num">${lap ? `${rcLap(lap.lap)}<div class="muted small">${esc(lap.car)}</div>` : ''}</td>
          <td><button data-rc-build="${esc(JSON.stringify({ car: b.car, surface: b.surface, ratio: b.ratio, turbo: b.turbo, own: f && f.state !== 'other' ? f.car.id : 0 }))}">Parts</button></td></tr>`;
      }).join('')}
    </table></div>
    <div class="note">11 cars cover all 16 tracks with the best build. Stock picks are for races with upgrades off; Classes E–C race these in official races too.</div>`;
}

function rcSheet(body, m) {
  const o = rcOpts();
  const carNames = [...new Set((m.d.static.cars || []).slice().sort((a, b) => RC_RANK[b.class] - RC_RANK[a.class] || a.car_item_name.localeCompare(b.car_item_name)).map(c => c.car_item_name))];
  const sameModel = m.cars.filter(c => c.car_item_name === o.car);
  const own = sameModel.find(c => c.id === o.own) || null;
  const setup = { surface: o.surface, ratio: o.ratio, turbo: o.turbo };
  const p = rcProgress(own, m.ups, setup);
  const build = own ? rcCarBuild(own, m.ups) : null;
  const clash = build && ((build.surface && build.surface !== o.surface) || (build.ratio && build.ratio !== o.ratio) || (build.turbo && build.turbo !== o.turbo));
  const fx = { top_speed: 0, acceleration: 0, braking: 0, handling: 0, tarmac: 0, dirt: 0, safety: 0 };
  for (const r of p.rows) for (const k of Object.keys(fx)) fx[k] += r.part.effects[k] || 0;
  const eff = e => [['top_speed', 'Speed'], ['acceleration', 'Accel'], ['braking', 'Brakes'], ['handling', 'Handling'], ['tarmac', 'Tarmac'], ['dirt', 'Dirt'], ['safety', 'Safety']].filter(([k]) => e[k]).map(([k, l]) => `${l} ${e[k] > 0 ? '+' : ''}${e[k]}`).join(', ');
  const sel = (key, opts) => `<select data-rc-opt="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(o[key]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  let cat = '';
  body.innerHTML = `
    <div class="toolbar">
      <label>Car ${sel('car', carNames.map(n => [n, n]))}</label>
      ${sel('surface', [['T', 'T tarmac'], ['D', 'D dirt']])}${sel('ratio', [['SR', 'SR short ratio'], ['LR', 'LR long ratio']])}${sel('turbo', [['T3', 'T3 turbo'], ['T2', 'T2 turbo']])}
      <label>Check against ${sel('own', [[0, 'none'], ...sameModel.map((c, i) => [c.id, `your ${c.car_item_name}${sameModel.length > 1 ? ` #${i + 1}` : ''}${c.car_name ? ` (${c.car_name})` : ''}`])])}</label>
    </div>
    ${clash ? `<div class="note" style="border-color:var(--orange)">Your car is built ${esc(build.label)}: this setup means replacing parts.</div>` : ''}
    <div class="grid4" style="margin-bottom:8px">
      <div class="stat"><div class="k">${own ? 'Left to buy' : 'Full build'}</div><div class="v">${num(own ? p.points : p.rows.reduce((s, r) => s + r.part.cost.points, 0))} points</div><div class="small muted">$${num(own ? p.cash : p.rows.reduce((s, r) => s + r.part.cost.cash, 0))}</div></div>
      <div class="stat"><div class="k">Parts</div><div class="v">${own ? `${p.done}/${p.total}` : p.total}</div><div class="small muted">no safety parts</div></div>
      <div class="stat" style="grid-column:span 2"><div class="k">Parts add</div><div class="v small">${esc(eff(fx))}</div></div>
      ${own && p.safety.length ? `<div class="stat"><div class="k">Safety parts</div><div class="v">${p.safety.length}</div><div class="small muted">${num(p.safety.reduce((s, u) => s + u.cost.points, 0))} points, no speed</div></div>` : ''}
    </div>
    <div class="table-wrap"><table class="data">
      <tr><th>Part</th><th>Adds</th><th>Class</th><th class="num">Points</th><th class="num">Cash</th>${own ? '<th>Yours</th>' : ''}</tr>
      ${p.rows.map(r => {
        const head = r.cat !== cat ? `<tr class="rc-cat"><td colspan="${own ? 6 : 5}">${esc(r.cat)}</td></tr>` : '';
        cat = r.cat;
        const above = RC_RANK[r.part.class_required] > RC_RANK[m.cls];
        return `${head}<tr class="${own && r.ok ? 'rc-have' : ''}">
          <td>${esc(r.part.name)}<div class="muted small">${esc(r.sub)}</div></td><td class="small">${esc(eff(r.part.effects))}</td>
          <td class="${above ? 'muted' : ''}">${esc(r.part.class_required)}</td><td class="num">${num(r.part.cost.points)}</td><td class="num">$${num(r.part.cost.cash)}</td>
          ${own ? `<td class="small">${r.ok ? '<span class="pill ok">have</span>' : r.replace ? `<span class="pill warn">replace</span> <span class="muted">${esc(r.replace.name)}</span>` : '<span class="muted">buy</span>'}</td>` : ''}</tr>`;
      }).join('')}
    </table></div>
    <div class="note">One part per slot, the one that adds most speed, acceleration, braking and handling on this surface. Parts and prices from Torn.</div>`;
}

function rcRaces(body, m) {
  const s = rcRaceSummary(m.d.races, m.d.meId, id => m.trackName.get(id) || `#${id}`);
  if (!s.all.n) { body.innerHTML = '<div class="empty">No finished races yet.</div>'; return; }
  const pos = x => (x === null || x === undefined ? '' : x.toFixed(1));
  const rows = RC.all ? s.rows : s.rows.slice(0, 50);
  body.innerHTML = `
    <div class="grid4" style="margin-bottom:8px">
      <div class="stat"><div class="k">Races</div><div class="v">${num(s.all.n)}</div><div class="small muted">${num(s.all.official)} official</div></div>
      <div class="stat"><div class="k">Wins</div><div class="v">${num(s.all.wins)}</div><div class="small muted">${num(s.all.podiums)} podiums</div></div>
      <div class="stat"><div class="k">Avg position</div><div class="v">${pos(s.all.avgPos)}</div></div>
      <div class="stat"><div class="k">Skill gained</div><div class="v">+${s.all.skill.toFixed(2)}</div><div class="small muted">${(s.all.skill / s.all.n).toFixed(4)} a race</div></div>
      <div class="stat"><div class="k">Crashes</div><div class="v ${s.all.crashes ? 'neg' : ''}">${num(s.all.crashes)}</div></div>
    </div>
    <h3>By track</h3>
    <div class="table-wrap"><table class="data">
      <tr><th>Track</th><th class="num">Races</th><th class="num">Wins</th><th class="num">Avg pos</th><th class="num">Skill a race</th><th class="num">Laps</th><th class="num">Best lap</th></tr>
      ${s.tracks.map(t => { const rec = m.bestLap.get(t.name); const best = rec && (t.best === null || rec.lap < t.best) ? rec.lap : t.best; return `<tr><td><b>${esc(t.name)}</b></td><td class="num">${num(t.n)}</td><td class="num">${t.wins || ''}</td><td class="num">${pos(t.avgPos)}</td><td class="num">${t.skillPerRace.toFixed(4)}</td><td class="num">${num(t.laps)}</td><td class="num">${rcLap(best)}</td></tr>`; }).join('')}
    </table></div>
    <h3>By car</h3>
    <div class="table-wrap"><table class="data">
      <tr><th>Car</th><th class="num">Races</th><th class="num">Wins</th><th class="num">Avg pos</th><th class="num">Crashes</th></tr>
      ${s.cars.map(c => `<tr><td><b>${esc(c.name)}</b></td><td class="num">${num(c.n)}</td><td class="num">${c.wins || ''}</td><td class="num">${pos(c.avgPos)}</td><td class="num">${c.crashes || ''}</td></tr>`).join('')}
    </table></div>
    <h3>Races</h3>
    <div class="table-wrap"><table class="data">
      <tr><th>Start (TCT)</th><th>Track</th><th class="num">Laps</th><th></th><th class="num">Place</th><th>Car</th><th class="num">Best lap</th><th class="num">Time</th><th class="num">Skill</th></tr>
      ${rows.map(r => `<tr><td class="small">${rcDate(r.at)}</td><td>${esc(r.track)}</td><td class="num">${r.laps}</td><td class="small muted">${r.official ? 'Official' : 'Custom'}</td>
        <td class="num ${r.pos === 1 ? 'pos' : ''}">${r.crashed ? '<span class="neg">Crashed</span>' : r.pos ? `${r.pos}/${r.of}` : ''}</td><td class="small">${esc(r.car)}</td>
        <td class="num">${rcLap(r.lap)}</td><td class="num">${r.time ? rcTime(r.time) : ''}</td><td class="num">${r.skill ? `+${r.skill.toFixed(4)}` : ''}</td></tr>`).join('')}
    </table></div>
    ${s.rows.length > 50 ? `<button data-rc-act="all" style="margin-top:6px">${RC.all ? 'Show the latest 50' : `Show all ${num(s.rows.length)}`}</button>` : ''}
    <div class="note">Finished races are kept on this device, so the history grows past Torn's latest 100.</div>`;
}

function renderRacing() {
  const el = panel('racing');
  if (!el || !el.classList.contains('active')) return;
  const sub = navView('racing');
  if (!RC.data && !RC.busy && !RC.err) rcLoad(false);
  else if (RC.data && !RC.busy && Date.now() - RC.loadedAt > 60e3) rcLoad(false);
  el.innerHTML = `
    ${navSubnav('racing', 'rcsub')}
    <div class="toolbar">
      <button data-rc-act="reload" ${RC.busy ? 'disabled' : ''}>${RC.busy ? 'Loading…' : 'Refresh'}</button>
      ${RC.data ? `<span class="muted small">checked ${fmtAgo(RC.loadedAt)}</span>` : ''}
      ${RC.err ? `<span class="neg small">${esc(RC.err)}</span>` : ''}
    </div>
    <div id="rc-body"></div>`;
  const body = $('#rc-body');
  if (!RC.data) { body.innerHTML = `<div class="empty">${RC.busy ? 'Loading your garage and races…' : RC.err ? '' : 'Loading…'}</div>`; return; }
  const m = rcModel();
  if (sub === 'tracks') rcTracks(body, m);
  else if (sub === 'build') rcSheet(body, m);
  else if (sub === 'races') rcRaces(body, m);
  else rcGarage(body, m);
}

function rcOpenSheet(patch) {
  rcSetOpts(patch);
  navOpen('racing', 'build');
}

function initRacing() {
  const el = panel('racing');
  if (!el) return;
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-rcsub],[data-rc-act],[data-rc-build],[data-rc-sheet]');
    if (!t) return;
    const d = t.dataset;
    if (d.rcsub) { prefs.set('racing.sub', d.rcsub); renderRacing(); return; }
    if (d.rcAct === 'reload') { rcLoad(true); return; }
    if (d.rcAct === 'all') { RC.all = !RC.all; renderRacing(); return; }
    if (d.rcBuild) { try { rcOpenSheet(JSON.parse(d.rcBuild)); } catch (_) { /* ignore */ } return; }
    if (d.rcSheet) {
      const c = RC.data && (RC.data.me.cars || []).find(x => String(x.id) === d.rcSheet);
      if (!c) return;
      const b = rcCarBuild(c, RC.data.static.carupgrades || []);
      const m = rcModel();
      const ts = m.names.map(n => rcTrackStatus(n, m.cars, m.ups)).find(s => s.fit && s.fit.car.id === c.id && s.fit.state !== 'other');
      const base = ts ? { surface: ts.surface, ratio: ts.ratio, turbo: ts.turbo } : { surface: 'T', ratio: 'SR', turbo: 'T3' };
      rcOpenSheet({ car: c.car_item_name, own: c.id, surface: b.surface === 'T' || b.surface === 'D' ? b.surface : base.surface, ratio: b.ratio || base.ratio, turbo: b.turbo === 'T2' || b.turbo === 'T3' ? b.turbo : base.turbo });
    }
  });
  el.addEventListener('change', e => {
    const t = e.target;
    const k = t.dataset.rcOpt;
    if (!k) return;
    const patch = { [k]: k === 'own' ? Number(t.value) || 0 : t.value };
    if (k === 'car') patch.own = 0;
    rcSetOpts(patch);
    renderRacing();
  });
  // In a race: check again every minute while the tab is on show (the race's car and track).
  clearInterval(RC.timer);
  RC.timer = setInterval(() => {
    const p = panel('racing');
    if (!p || !p.classList.contains('active') || document.hidden || RC.busy || !RC.data) return;
    if ((RC.data.me.current || []).length && Date.now() - RC.loadedAt > 60e3) rcLoad(false);
  }, 5e3);
}
