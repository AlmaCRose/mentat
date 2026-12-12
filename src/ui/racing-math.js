'use strict';
/* exported RC_TRACKS, RC_TYPES, RC_BEST, RC_ORDER, RC_CLASSES, RC_RANK, RC_CARD_CSS, rcClassOf, rcClassFrom, rcRecommend, rcCardHtml, rcStockPick, rcCarBuild, rcFullBuild, rcProgress, rcFit, rcBestFit, rcTrackStatus, rcOrderStatus, rcRaceSummary, rcLap, RC_ICON, rcRaceIcon, rcWaiting, rcPickRace */
// Racing helper maths (the user's request, 2026-12-12), from torn.ing's "Racing: the complete guide"
// (the user pasted it): track types, the best stock car per class, the community's best fully
// upgraded car per track and the garage build order. Parts, cars and tracks themselves come from
// Torn (/v2/racing: cars, carupgrades, tracks), so names, costs and effects are always current.
// Shared by the page (ui/racing.js) and tests.

// Track name → [length in miles (wiki track list, via the guide), type].
const RC_TRACKS = {
  Uptown: [2.25, 'long'], Withdrawal: [3.40, 'long'], Speedway: [0.90, 'long'], Convict: [1.64, 'long'],
  Docks: [3.81, 'docks'],
  Underdog: [1.73, 'short'], Commerce: [1.09, 'short'], Industrial: [1.35, 'short'], Vector: [1.16, 'short'], Sewage: [1.50, 'short'], Meltdown: [1.20, 'short'],
  Parkland: [3.43, 'dirtmix'], 'Two Islands': [2.71, 'dirtmix'], Mudpit: [1.06, 'dirt'], Hammerhead: [1.16, 'dirtmix'], 'Stone Park': [2.08, 'dirtmix'],
};
const RC_TYPES = { long: 'Long tarmac', docks: 'Tarmac, mixed', short: 'Short tarmac', dirt: 'Dirt', dirtmix: 'Dirt, mixed' };
const RC_CLASSES = [['E', 0], ['D', 25], ['C', 100], ['B', 250], ['A', 475]]; // racing points earned

// Best fully upgraded car per track: [car, surface, ratio, turbo, note].
const RC_BEST = {
  Uptown: ['Lambrini Torobravo', 'T', 'LR', 'T3', 'LFA can post a faster single lap; the Torobravo wins on total race time.'],
  Withdrawal: ['Veloria LFA', 'T', 'LR', 'T3', ''],
  Speedway: ['Veloria LFA', 'T', 'LR', 'T3', 'Stormatti Casteon if money is no object.'],
  Convict: ['Mercia SLR', 'T', 'LR', 'T3', 'LFA is a fine stand-in.'],
  Docks: ['Volt GT', 'T', 'LR', 'T3', 'Small gap to a tarmac NSX or LFA; worth it if you farm long Docks races.'],
  Underdog: ['Edomondo NSX', 'T', 'SR', 'T2', ''], Commerce: ['Edomondo NSX', 'T', 'SR', 'T2', ''], Sewage: ['Edomondo NSX', 'T', 'SR', 'T2', ''],
  Industrial: ['Edomondo NSX', 'T', 'SR', 'T3', ''], Vector: ['Edomondo NSX', 'T', 'SR', 'T3', ''], Meltdown: ['Edomondo NSX', 'T', 'SR', 'T3', ''],
  Parkland: ['Edomondo NSX', 'D', 'SR', 'T3', 'Covers every dirt track until you specialise.'],
  'Two Islands': ['Edomondo NSX', 'D', 'LR', 'T3', 'The only long-ratio dirt build.'],
  Hammerhead: ['Edomondo NSX', 'D', 'SR', 'T2', 'Tight corners favour T2.'],
  'Stone Park': ['Echo R8', 'D', 'SR', 'T3', 'Dirt NSX works well until you own one.'],
  Mudpit: ['Colina Tanprice', 'D', 'LR', 'T3', 'Some builds run SR.'],
};

// Garage build order: [car, surface, ratio, turbo, why]. `any` = the ratio doesn't matter for "done".
const RC_ORDER = [
  ['Edomondo NSX', 'T', 'SR', 'T3', 'Competitive on every tarmac track while you build the rest'],
  ['Edomondo NSX', 'D', 'SR', 'T3', 'Covers all five dirt tracks for now'],
  ['Veloria LFA', 'T', 'LR', 'T3', 'Withdrawal and Speedway; decent on Uptown, Convict, Docks'],
  ['Volt GT', 'T', 'LR', 'T3', 'Docks, especially if you farm skill there'],
  ['Edomondo NSX', 'T', 'SR', 'T2', 'Underdog, Commerce, Sewage'],
  ['Colina Tanprice', 'D', 'LR', 'T3', 'Mudpit (skip if you built one in Class B)', { any: true }],
  ['Mercia SLR', 'T', 'LR', 'T3', 'Convict'],
  ['Lambrini Torobravo', 'T', 'LR', 'T3', 'Uptown'],
  ['Echo R8', 'D', 'SR', 'T3', 'Stone Park'],
  ['Edomondo NSX', 'D', 'LR', 'T3', 'Two Islands'],
  ['Edomondo NSX', 'D', 'SR', 'T2', 'Hammerhead'],
];

const rcClassOf = points => { let c = 'E'; for (const [k, p] of RC_CLASSES) if ((points || 0) >= p) c = k; return c; };
const RC_RANK = { E: 0, D: 1, C: 2, B: 3, A: 4 };

// The guide's stock car (upgrades off) for a track at a class: { car, why } or null.
function rcStockPick(cls, track) {
  const ty = (RC_TRACKS[track] || [])[1] || '';
  const dirt = ty === 'dirt' || ty === 'dirtmix';
  if (cls === 'E') return dirt ? { car: 'Vita Bravo', why: 'Dirt' } : ty === 'long' ? { car: 'Papani Colé', why: 'Long tarmac' } : { car: 'Bedford Racer', why: 'Short tarmac' };
  if (cls === 'D') return { car: 'Tabata RM2', why: 'One-car pick' };
  if (cls === 'C') return { car: 'Edomondo IR', why: 'One-car pick (long-ratio tarmac)' };
  if (cls === 'B') return dirt ? { car: 'Colina Tanprice', why: 'Dirt' } : null;
  if (track === 'Mudpit') return { car: 'Colina Tanprice', why: 'Mudpit' };
  if (dirt) return { car: 'Edomondo NSX', why: 'Dirt' };
  if (track === 'Withdrawal' || track === 'Speedway') return { car: 'Veloria LFA', why: 'Top pick here' };
  if (ty === 'long' || ty === 'docks') return { car: 'Veloria LFA', why: 'Strong here (NSX also competitive)' };
  return { car: 'Edomondo NSX', why: 'Best handling and braking' };
}

// What an enlisted car's parts say about its setup.
const rcScore = e => (e.top_speed || 0) + (e.acceleration || 0) + (e.braking || 0) + (e.handling || 0);
const rcSafetyOnly = u => u.category === 'Safety' || (rcScore(u.effects) === 0 && (u.effects.safety || 0) > 0);
function rcCarBuild(car, ups) {
  const byId = ups instanceof Map ? ups : new Map((ups || []).map(u => [u.id, u]));
  let t = 0, d = 0, ratio = '', turbo = '', safety = 0, known = 0;
  for (const id of car.parts || []) {
    const u = byId.get(id);
    if (!u) continue;
    known++;
    if (rcSafetyOnly(u)) safety++;
    if ((u.effects.tarmac || 0) > 0) t++;
    if ((u.effects.dirt || 0) > 0) d++;
    if (u.subcategory === 'Gearbox') ratio = /long/i.test(u.name) ? 'LR' : /short/i.test(u.name) ? 'SR' : ratio;
    if (u.subcategory === 'Turbo') turbo = /three/i.test(u.name) ? 'T3' : /two/i.test(u.name) ? 'T2' : /one/i.test(u.name) ? 'T1' : turbo;
  }
  const surface = t && d ? 'mixed' : t ? 'T' : d ? 'D' : '';
  return { surface, ratio, turbo, safety, parts: known, label: [surface === 'mixed' ? 'T+D mixed' : surface, ratio, turbo].filter(Boolean).join(' ') };
}

// The full build (no safety parts): one part per subcategory, the one that adds most speed,
// acceleration, braking and handling, on the setup's surface; gearbox by ratio, turbo by stage, and
// the Stage Three remap whatever the turbo (the guide). Returns [{ sub, cat, part }].
function rcFullBuild(ups, { surface = 'T', ratio = 'SR', turbo = 'T3' } = {}) {
  const subs = new Map();
  for (const u of ups || []) {
    if (rcSafetyOnly(u)) continue;
    const wrong = surface === 'T' ? (u.effects.dirt || 0) > 0 : (u.effects.tarmac || 0) > 0;
    if (wrong) continue;
    if (!subs.has(u.subcategory)) subs.set(u.subcategory, []);
    subs.get(u.subcategory).push(u);
  }
  const bias = u => (surface === 'T' ? (u.effects.tarmac || 0) : (u.effects.dirt || 0));
  const out = [];
  for (const [sub, list] of subs) {
    let pool = list;
    if (sub === 'Gearbox') { const r = list.filter(u => (ratio === 'LR' ? /long/i : /short/i).test(u.name)); if (r.length) pool = r; }
    if (sub === 'Turbo') { const r = list.filter(u => (turbo === 'T2' ? /stage two/i : /stage three/i).test(u.name)); if (r.length) pool = r; }
    const best = pool.slice().sort((a, b) => rcScore(b.effects) - rcScore(a.effects) || bias(b) - bias(a) || RC_RANK[b.class_required] - RC_RANK[a.class_required] || b.cost.points - a.cost.points)[0];
    out.push({ sub, cat: best.category, part: best });
  }
  const CATS = ['Engine', 'Exhaust and Induction', 'Transmission', 'Suspension', 'Wheels and Tyres', 'Brakes', 'Aerodynamics', 'Weight Reduction', 'Fuel'];
  return out.sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.sub.localeCompare(b.sub));
}

// An enlisted car against a full build: parts done, parts still to buy (and their cost), parts that
// would have to be replaced (another part in the same subcategory), wasted safety parts.
function rcProgress(car, ups, setup) {
  const byId = new Map((ups || []).map(u => [u.id, u]));
  const build = rcFullBuild(ups, setup);
  const have = new Set((car && car.parts) || []);
  const bySub = new Map();
  for (const id of have) { const u = byId.get(id); if (u) bySub.set(u.subcategory, u); }
  let done = 0, points = 0, cash = 0;
  const rows = build.map(b => {
    const ok = have.has(b.part.id);
    const cur = bySub.get(b.sub);
    if (ok) done++; else { points += b.part.cost.points; cash += b.part.cost.cash; }
    return { ...b, ok, replace: !ok && cur ? cur : null };
  });
  const safety = [...have].map(id => byId.get(id)).filter(u => u && rcSafetyOnly(u));
  return { rows, done, total: build.length, points, cash, safety };
}

// Does an enlisted car fit a wanted setup? 'built' (all parts), 'building' (no clash), 'other' (a clash).
function rcFit(car, ups, want) {
  const b = rcCarBuild(car, ups);
  const clash = (b.surface && b.surface !== want.surface) || (b.ratio && !want.any && b.ratio !== want.ratio) || (b.turbo && b.turbo !== want.turbo);
  if (clash) return { state: 'other', build: b };
  const p = rcProgress(car, ups, want);
  return { state: p.points === 0 && p.done === p.total ? 'built' : 'building', build: b, progress: p };
}
const RC_STATE_RANK = { built: 0, building: 1, other: 2 };
function rcBestFit(cars, ups, carName, want) {
  let best = null;
  for (const c of cars || []) {
    if (c.is_removed || c.car_item_name !== carName) continue;
    const f = { car: c, ...rcFit(c, ups, want) };
    if (!best || RC_STATE_RANK[f.state] < RC_STATE_RANK[best.state] || (f.state === best.state && f.progress && best.progress && f.progress.done > best.progress.done)) best = f;
  }
  return best;
}

// Per track: the best build and how close your garage is to it.
function rcTrackStatus(track, cars, ups) {
  const b = RC_BEST[track];
  if (!b) return null;
  const want = { surface: b[1], ratio: b[2], turbo: b[3] };
  return { car: b[0], ...want, note: b[4], fit: rcBestFit(cars, ups, b[0], want) };
}

// The build order with what's done. A car only counts once (the first step it fits).
function rcOrderStatus(cars, ups) {
  const used = new Set();
  return RC_ORDER.map(([car, surface, ratio, turbo, why, opt]) => {
    const want = { surface, ratio, turbo, any: !!(opt && opt.any) };
    let fit = null;
    for (const c of cars || []) {
      if (c.is_removed || c.car_item_name !== car || used.has(c.id)) continue;
      const f = { car: c, ...rcFit(c, ups, want) };
      if (f.state === 'other') continue;
      if (!fit || RC_STATE_RANK[f.state] < RC_STATE_RANK[fit.state] || (f.progress.done > fit.progress.done)) fit = f;
    }
    if (fit) used.add(fit.car.id);
    return { car, surface, ratio, turbo, why, any: want.any, fit, done: !!(fit && fit.state === 'built') };
  });
}

// Your races added up: overall, per track, per car. `races` are /v2/user/races entries.
function rcRaceSummary(races, me, trackName) {
  const all = { n: 0, official: 0, wins: 0, podiums: 0, crashes: 0, posSum: 0, posN: 0, skill: 0 };
  const tracks = new Map(), cars = new Map();
  const add = (m, k, init) => { if (!m.has(k)) m.set(k, { ...init }); return m.get(k); };
  const rows = [];
  for (const r of races || []) {
    if (r.status !== 'finished') continue;
    const mine = (r.results || []).find(x => x.driver_id === me);
    if (!mine) continue;
    const t = add(tracks, r.track_id, { id: r.track_id, name: trackName(r.track_id), n: 0, wins: 0, posSum: 0, posN: 0, skill: 0, best: null, laps: 0 });
    const c = add(cars, mine.car_item_name, { name: mine.car_item_name, n: 0, wins: 0, posSum: 0, posN: 0, crashes: 0 });
    for (const s of [all, t, c]) {
      s.n++;
      if (mine.position === 1) s.wins++;
      if (mine.position) { s.posSum += mine.position; s.posN++; }
    }
    if (r.is_official) all.official++;
    if (mine.position && mine.position <= 3) all.podiums++;
    if (mine.has_crashed) { all.crashes++; c.crashes++; }
    all.skill += r.skill_gain || 0;
    t.skill += r.skill_gain || 0;
    t.laps += r.laps || 0;
    if (mine.best_lap_time && (t.best === null || mine.best_lap_time < t.best)) t.best = mine.best_lap_time;
    rows.push({ id: r.id, at: r.schedule.start * 1000, track: t.name, laps: r.laps, official: r.is_official, pos: mine.position, of: (r.results || []).length || r.participants.current, car: mine.car_item_name, crashed: !!mine.has_crashed, lap: mine.best_lap_time, time: mine.race_time, skill: r.skill_gain });
  }
  const avg = s => (s.posN ? s.posSum / s.posN : null);
  return {
    all: { ...all, avgPos: avg(all) },
    tracks: [...tracks.values()].map(t => ({ ...t, avgPos: avg(t), skillPerRace: t.n ? t.skill / t.n : 0 })).sort((a, b) => b.n - a.n),
    cars: [...cars.values()].map(c => ({ ...c, avgPos: avg(c) })).sort((a, b) => b.n - a.n),
    rows: rows.sort((a, b) => b.at - a.at),
  };
}

// Your class: the higher of your last official race's class and what your racing points give.
function rcClassFrom(races, points) {
  const last = (races || []).filter(r => r.is_official && r.requirements && r.requirements.driver_class).sort((a, b) => b.schedule.start - a.schedule.start)[0];
  const a = last ? last.requirements.driver_class : 'E', b = rcClassOf(points);
  return RC_RANK[a] >= RC_RANK[b] ? a : b;
}

// The car to bring to a race you're in (Garage tab, the box on Torn's racing page in the app and in
// the userscript). Class A with upgrades: the best full build if you have that car (with a fitting
// setup), else the guide's Class A stock pick. Otherwise (Classes E–B, or a stock race): the guide's
// stock pick for the class the race allows. -> { track, type, laps, official, stock, status, start,
// mine, want: { car, carId, label, why, have } | null, swap, right, note }
function rcRecommend(race, { cars, ups, cls, meId, trackName }) {
  const track = trackName(race.track_id) || `Track ${race.track_id}`;
  const type = RC_TYPES[(RC_TRACKS[track] || [])[1]] || '';
  const req = race.requirements || {};
  const stock = !!req.requires_stock_car;
  const own = (cars || []).filter(c => !c.is_removed);
  const mineR = (race.results || []).find(x => x.driver_id === meId) || null;
  const out = { track, type, laps: race.laps, official: !!race.is_official, stock, status: race.status, start: (race.schedule && race.schedule.start) || 0, mine: mineR ? mineR.car_item_name : '', want: null, swap: false, right: false, note: '' };
  if (req.car_item_id) { out.note = 'This race sets the car.'; return out; }
  const eff = req.car_class || cls;
  const dirt = /dirt/i.test(type);
  // Which of your copies of a model: the one built for this surface, else an unbuilt one, else any.
  const copy = model => {
    const list = own.filter(c => c.car_item_name === model);
    if (stock) return list[0] || null;
    const b = c => rcCarBuild(c, ups).surface;
    return list.find(c => b(c) === (dirt ? 'D' : 'T')) || list.find(c => !b(c)) || list[0] || null;
  };
  // The best build counts once it's built, or nearly (80% of its parts); a car still far from it
  // loses to your car built for this surface.
  const best = !stock && eff === 'A' ? rcTrackStatus(track, own, ups) : null;
  const bp = best && best.fit && best.fit.state !== 'other' ? best.fit.progress : null;
  if (bp && bp.done >= 0.8 * bp.total) {
    out.want = { car: best.car, carId: best.fit.car.id, label: `${best.surface} ${best.ratio} ${best.turbo}`, why: best.fit.state === 'built' ? 'best full build' : `best build, ${bp.done}/${bp.total} parts`, have: true };
  }
  if (!out.want) {
    const s = rcStockPick(eff, track);
    if (!s) { out.note = `No guide pick for ${type.toLowerCase() || 'this track'} at Class ${eff}.`; return out; }
    const c = copy(s.car);
    out.want = { car: s.car, carId: c ? c.id : 0, label: '', why: s.why, have: !!c };
    if (best) out.note = `Best full build: ${best.car} ${best.surface} ${best.ratio} ${best.turbo}${bp ? ` (yours ${bp.done}/${bp.total})` : ''}.`;
  }
  if (mineR && out.want.have) {
    const same = out.want.carId && mineR.car_id ? mineR.car_id === out.want.carId : mineR.car_item_name === out.want.car;
    out.right = same;
    out.swap = !same && race.status === 'open';
  }
  return out;
}

// The box on Torn's racing page (app tabs and userscript): its style and contents.
const RC_CARD_CSS = `:host{all:initial}*{box-sizing:border-box}
.c{position:fixed;right:10px;bottom:10px;width:290px;max-width:calc(100vw - 20px);background:#1e1c19;color:#f6f1e9;border:1px solid #b07a22;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.55);font:13px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif;z-index:2147483001;pointer-events:auto}
.h{display:flex;align-items:center;gap:6px;padding:6px 10px;cursor:pointer;user-select:none}
.h b{flex:1;color:#e9cf9f;font-size:13px}.h span{color:#a99d8c;font-size:12px}
.b{padding:0 10px 9px}.c.min .b{display:none}
.m{color:#a99d8c;font-size:12px}.bad{color:#ff7b72;font-weight:600}.good{color:#7ee787;font-weight:600}
.k{display:inline-block;padding:0 6px;border-radius:8px;background:#16263a;color:#8cc4ff;font-size:11px;margin-left:4px}`;
function rcCardHtml(rec, opts = {}) {
  const e = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const head = sub => `<div class="h" data-min><b>Racing · Mentat</b><span>${e(sub)}</span></div>`;
  if (opts.error) return `${head('')}<div class="b"><span class="bad">${e(opts.error)}</span></div>`;
  if (!rec) return `${head('not in a race')}<div class="b m">${opts.loading ? 'Checking your races…' : 'Join a race: the car to bring shows here.'}</div>`;
  const now = opts.now || Date.now();
  const mins = rec.start ? Math.round((rec.start * 1000 - now) / 60000) : 0;
  const when = rec.status === 'open' ? (rec.start && mins > 0 ? `starts in ${mins} min` : 'starting') : 'racing now';
  const w = rec.want;
  return `${head(rec.track)}<div class="b">
    <div><b>${e(rec.track)}</b> · ${e(rec.laps)} laps${rec.type ? ` · ${e(rec.type)}` : ''}${rec.stock ? ' · stock' : ''}</div>
    <div class="m">${rec.official ? 'Official' : 'Custom'} · ${e(when)}</div>
    ${rec.mine ? `<div>Your car: <b>${e(rec.mine)}</b></div>` : ''}
    ${w ? `<div>Bring: <b>${e(w.car)}</b>${w.label ? `<span class="k">${e(w.label)}</span>` : ''} <span class="m">${e(w.why)}</span></div>` : ''}
    ${w && !w.have ? '<div class="m">Not in your garage.</div>' : ''}
    ${rec.swap ? `<div class="bad">Swap to your ${e(w.car)} before it starts.</div>` : rec.right ? '<div class="good">Right car.</div>' : ''}
    ${rec.note ? `<div class="m">${e(rec.note)}</div>` : ''}
  </div>`;
}

// Lap time: seconds → m:ss.cc
const rcLap = s => { if (s === null || s === undefined || !Number.isFinite(Number(s))) return ''; const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r.toFixed(2).padStart(5, '0')}`; };

// Your race before it finishes (verified live 2026-12-12): /v2/user races lists a race only once it's
// finished. While you wait, your Racing icon (/v2/user icons, id 17: "Waiting for a race to start")
// has the start time in `until`, and /v2/racing/races?cat=…&from=T&to=T lists the races starting that
// second (one, in the test). Two starting the same second only count if they're the same track and laps.
const RC_ICON = 17;
const rcRaceIcon = icons => (Array.isArray(icons) ? icons : []).find(i => i && i.id === RC_ICON) || null;
const rcWaiting = icon => !!icon && /wait/i.test(String(icon.description || ''));
function rcPickRace(races, start) {
  const c = (races || []).filter(r => r && r.schedule && r.schedule.start === start && r.status !== 'finished');
  if (!c.length) return null;
  return c.every(r => r.track_id === c[0].track_id && r.laps === c[0].laps) ? c[0] : null;
}

if (typeof module !== 'undefined') {
  module.exports = { RC_TRACKS, RC_TYPES, RC_BEST, RC_ORDER, RC_CLASSES, RC_RANK, RC_CARD_CSS, rcClassOf, rcClassFrom, rcRecommend, rcCardHtml, rcStockPick, rcCarBuild, rcFullBuild, rcProgress, rcFit, rcBestFit, rcTrackStatus, rcOrderStatus, rcRaceSummary, rcLap, RC_ICON, rcRaceIcon, rcWaiting, rcPickRace };
}
