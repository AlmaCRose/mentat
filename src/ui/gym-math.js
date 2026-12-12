'use strict';
/* exported GM_STATS, GM_JUMP_MIN_E, gmKey, gmMs, gmTotal, gmDays, gmWeeks, gmSummary */
// Gym tab maths (the user's request, 2026-12-10/12): weekly battle stat gains, happy jumps and gym
// energy from Torn's daily personal-stat snapshots (features/gym.js). Shared by the page (ui/gym.js)
// and tests.
//
// A snapshot is { date: 'YYYY-MM-DD', strength, defense, speed, dexterity, gymenergy, exttaken,
// boostersused, xantaken, refills, energydrinkused }: the values at the END of that TCT day.
// Erotic DVDs are item type Booster (/v2/torn/items), so Torn counts them in boostersused with every
// other booster; ecstasy has its own counter (exttaken).
//
// A happy-jump day: ecstasy taken and at least GM_JUMP_MIN_E gym energy trained that day. Its payoff:
// stats per energy against the median of normal days (GM_NORMAL_MIN_E or more) within GM_NEAR_DAYS.
// On the user's history (2026-12-10) every ecstasy day had ~1,000 E trained and 2–8× the stats per
// energy of the days around it.

const GM_STATS = ['strength', 'defense', 'speed', 'dexterity'];
const GM_JUMP_MIN_E = 500;
const GM_NORMAL_MIN_E = 100;
const GM_NEAR_DAYS = 7;
const GM_DAY = 86400e3;

const gmKey = ms => new Date(ms).toISOString().slice(0, 10);
const gmMs = key => Date.parse(`${key}T00:00:00Z`);
const gmTotal = s => GM_STATS.reduce((a, k) => a + (Number(s[k]) || 0), 0);
const gmN = v => Number(v) || 0;
const gmPct = (gain, base) => (base > 0 ? (100 * gain) / base : null);
const gmMonday = ms => ms - ((new Date(ms).getUTCDay() + 6) % 7) * GM_DAY;

function gmMedian(a) {
  const s = a.filter(v => v !== null && Number.isFinite(v)).sort((x, y) => x - y);
  const n = s.length;
  if (!n) return null;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

// Day-by-day changes, only between snapshots one day apart (older history may be weekly only).
function gmDays(snaps) {
  const out = [];
  for (let i = 1; i < snaps.length; i++) {
    const a = snaps[i - 1], b = snaps[i];
    if (gmMs(b.date) - gmMs(a.date) !== GM_DAY) continue;
    const r = {
      date: b.date, ms: gmMs(b.date),
      energy: gmN(b.gymenergy) - gmN(a.gymenergy),
      ecstasy: gmN(b.exttaken) - gmN(a.exttaken),
      boosters: gmN(b.boostersused) - gmN(a.boostersused),
      xanax: gmN(b.xantaken) - gmN(a.xantaken),
      refills: gmN(b.refills) - gmN(a.refills),
      before: gmTotal(a),
      gain: gmTotal(b) - gmTotal(a),
    };
    for (const k of GM_STATS) r[k] = gmN(b[k]) - gmN(a[k]);
    r.perE = r.energy > 0 ? r.gain / r.energy : null;
    r.jump = r.ecstasy > 0 && r.energy >= GM_JUMP_MIN_E;
    r.normal = null;
    r.mult = null;
    out.push(r);
  }
  for (const r of out) {
    if (!r.jump) continue;
    r.normal = gmMedian(out.filter(o => !o.jump && o.energy >= GM_NORMAL_MIN_E && Math.abs(o.ms - r.ms) <= GM_NEAR_DAYS * GM_DAY).map(o => o.perE));
    r.mult = r.normal && r.perE !== null ? r.perE / r.normal : null;
  }
  return out;
}

// Monday–Sunday TCT weeks, oldest first. Each runs from the last snapshot before it (the first: your
// signup day) to its own last snapshot. Jump counts need every day of the week; else null.
function gmWeeks(snaps, days) {
  if (snaps.length < 2) return [];
  const ends = new Map();
  for (const s of snaps) ends.set(gmMonday(gmMs(s.date)), s);
  const byDate = new Map(days.map(d => [d.date, d]));
  const weeks = [];
  let prev = snaps[0];
  for (const [mon, end] of [...ends].sort((a, b) => a[0] - b[0])) {
    if (end === prev || gmMs(end.date) <= gmMs(prev.date)) continue;
    const from = gmMs(prev.date) + GM_DAY, to = gmMs(end.date);
    const ds = [];
    for (let t = from; t <= to; t += GM_DAY) ds.push(byDate.get(gmKey(t)));
    const full = ds.every(Boolean);
    const jumps = full ? ds.filter(d => d.jump) : null;
    const w = {
      monday: gmKey(mon), from: gmKey(from), to: end.date, days: ds.length,
      partial: new Date(to).getUTCDay() !== 0 || gmMonday(from) !== mon,
      start: gmTotal(prev), end: gmTotal(end),
      energy: gmN(end.gymenergy) - gmN(prev.gymenergy),
      ecstasy: gmN(end.exttaken) - gmN(prev.exttaken),
      boosters: gmN(end.boostersused) - gmN(prev.boostersused),
      xanax: gmN(end.xantaken) - gmN(prev.xantaken),
      daily: full,
      jumps: jumps ? jumps.length : null,
      jumpEnergy: jumps ? jumps.reduce((a, d) => a + d.energy, 0) : null,
      jumpGain: jumps ? jumps.reduce((a, d) => a + d.gain, 0) : null,
    };
    w.gain = w.end - w.start;
    w.pct = gmPct(w.gain, w.start);
    w.perE = w.energy > 0 ? w.gain / w.energy : null;
    w.stats = {};
    for (const k of GM_STATS) { const g = gmN(end[k]) - gmN(prev[k]); w.stats[k] = { gain: g, pct: gmPct(g, gmN(prev[k])) }; }
    // A jump week: a jump day, or (weekly-only history) any ecstasy taken that week.
    w.jumpWeek = jumps ? jumps.length > 0 : w.ecstasy > 0;
    weeks.push(w);
    prev = end;
  }
  weeks.forEach((w, i) => { w.n = i + 1; });
  return weeks;
}

function gmSummary(snaps, days, weeks) {
  if (snaps.length < 2) return null;
  const first = snaps[0], last = snaps[snaps.length - 1];
  const jumps = days.filter(d => d.jump);
  const dayE = days.reduce((a, d) => a + d.energy, 0);
  const dayGain = days.reduce((a, d) => a + d.gain, 0);
  const jumpE = jumps.reduce((a, d) => a + d.energy, 0);
  const jumpGain = jumps.reduce((a, d) => a + d.gain, 0);
  const full = weeks.filter(w => !w.partial);
  const lastFull = full[full.length - 1] || null;
  return {
    from: first.date, to: last.date,
    start: gmTotal(first), end: gmTotal(last),
    energy: gmN(last.gymenergy) - gmN(first.gymenergy),
    jumps: jumps.length,
    jumpEnergyPct: gmPct(jumpE, dayE),
    jumpGainPct: gmPct(jumpGain, dayGain),
    mult: gmMedian(jumps.map(d => d.mult)),
    lastJump: jumps.length ? jumps[jumps.length - 1].date : null,
    dailyFrom: days.length ? days[0].date : null,
    lastWeek: lastFull,
  };
}

// Gains over the last n days: the latest snapshot against the one n days before it (null if missing).
function gmLastDays(snaps, n = 7) {
  const last = snaps[snaps.length - 1];
  if (!last) return null;
  const baseKey = gmKey(gmMs(last.date) - n * GM_DAY);
  const base = snaps.find(s => s.date === baseKey);
  if (!base) return null;
  const out = { from: gmKey(gmMs(baseKey) + GM_DAY), to: last.date, stats: {} };
  for (const k of GM_STATS) { const g = gmN(last[k]) - gmN(base[k]); out.stats[k] = { gain: g, pct: gmPct(g, gmN(base[k])) }; }
  const g = gmTotal(last) - gmTotal(base);
  out.total = { gain: g, pct: gmPct(g, gmTotal(base)) };
  out.energy = gmN(last.gymenergy) - gmN(base.gymenergy);
  return out;
}

if (typeof module !== 'undefined') {
  module.exports = { GM_STATS, GM_JUMP_MIN_E, gmKey, gmMs, gmTotal, gmDays, gmWeeks, gmSummary, gmMedian, gmLastDays };
}
