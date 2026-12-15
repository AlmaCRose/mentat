'use strict';
/* exported ocAnalyze, ocNeed, ocHistory, ocShuffle */
// OC manager maths (ui/ocmanager.js shows it): flags in the faction's organized crimes, from the
// Mentat server's reading (server/oc.js, GET lead/oc).
//   low CPR    a joined member's checkpoint pass rate is below the threshold (per OC name, else the default),
//              except in OCs of the levels set to be ignored (settings.ignoreLevels)
//   item       a joined member's slot needs an item they don't have (item_requirement.is_available false)
//   not in OC  a member Torn doesn't count as in an OC (is_in_oc) who isn't in any open or planning slot
//   late       an in-progress OC whose member can't be back in Torn by the time it's ready (the user,
//              2026-12-15: OCs don't fire while a member is abroad, in jail or in hospital): sure =
//              their earliest return (server/oc.js awayOf: release time, or airstrip flight home) is
//              after it; maybe = only their latest return is. Every level (ignoreLevels is for success).

// The minimum success chance for an OC by name.
const ocNeed = (settings, name) => {
  const p = (settings && settings.perCrime) || {};
  return Number.isFinite(p[name]) ? p[name] : (settings && Number.isFinite(settings.minCpr) ? settings.minCpr : 70);
};

function ocAnalyze(v, now = Date.now()) {
  const settings = (v && v.settings) || { minCpr: 70, perCrime: {} };
  const excused = (v && v.excused) || {};
  const members = (v && v.members) || [];
  const byId = new Map(members.map(m => [m.id, m]));
  const flags = [];
  const inCrime = new Map(); // pid -> [{ crime, slot }]
  const crimes = ((v && v.crimes) || []).filter(c => c.status === 'Recruiting' || c.status === 'Planning').map(c => {
    const need = ocNeed(settings, c.name);
    const ignored = (settings.ignoreLevels || []).includes(c.difficulty);
    let low = 0, missing = 0, filled = 0, progress = 0, late = 0, lateBy = 0;
    const fireAt = Math.max(c.readyAt || 0, now);
    const slots = c.slots.map(s => {
      const out = { ...s, low: false, missing: false };
      if (s.user) {
        filled++;
        progress += s.user.progress || 0;
        if (!inCrime.has(s.user.id)) inCrime.set(s.user.id, []);
        inCrime.get(s.user.id).push({ crime: c, slot: s });
        const m = byId.get(s.user.id) || { id: s.user.id, name: s.user.name };
        if (!ignored && s.cpr !== null && s.cpr !== undefined && s.cpr < need) {
          out.low = true; low++;
          flags.push({ kind: 'cpr', member: m, crime: c, slot: s, cpr: s.cpr, need });
        }
        if (s.item && !s.item.have) {
          out.missing = true; missing++;
          flags.push({ kind: 'item', member: m, crime: c, slot: s, itemId: s.item.id, reusable: s.item.reusable });
        }
        const a = m.away;
        if (c.status === 'Planning' && c.readyAt && a) {
          const sure = a.earliest > fireAt + 60e3;
          if (sure || (a.latest && a.latest > fireAt + 60e3)) {
            out.late = sure ? 'sure' : 'maybe'; late++;
            if (sure) lateBy = Math.max(lateBy, a.earliest - c.readyAt);
            flags.push({ kind: 'late', member: m, crime: c, slot: s, away: a, sure, by: (sure ? a.earliest : a.latest) - c.readyAt });
          }
        }
      }
      return out;
    });
    const open = slots.length - filled;
    return {
      ...c, slots, need, ignored, low, missing, late, lateBy, filled, open,
      progress: filled ? progress / filled : 0,
      ready: c.status === 'Planning' && c.readyAt && c.readyAt <= now,
      issues: low + missing + late,
    };
  });
  // Two lists (the user, 2026-12-15): recruiting by open slots (fewest first), in progress by time
  // left (least first; past ready first of all).
  const recruiting = crimes.filter(c => c.status === 'Recruiting')
    .sort((a, b) => a.open - b.open || (a.expiredAt || Infinity) - (b.expiredAt || Infinity) || b.difficulty - a.difficulty);
  const inProgress = crimes.filter(c => c.status === 'Planning')
    .sort((a, b) => (a.readyAt || Infinity) - (b.readyAt || Infinity) || b.difficulty - a.difficulty);
  // Late first (sure before maybe, then the soonest OC), then low chance (lowest first), then missing items.
  const rank = f => (f.kind === 'late' ? (f.sure ? 0 : 1) : f.kind === 'cpr' ? 2 : 3);
  flags.sort((a, b) => rank(a) - rank(b) || (a.kind === 'late' ? a.crime.readyAt - b.crime.readyAt : 0) || (a.kind === 'cpr' ? (a.cpr - a.need) - (b.cpr - b.need) : 0) || String(a.member.name).localeCompare(String(b.member.name)));
  const free = members.filter(m => !m.inOc && !inCrime.has(m.id));
  // Longest without an OC first; never seen in one before anyone with a date.
  const freeSort = (a, b) => ((a.lastOc && a.lastOc.at) || 0) - ((b.lastOc && b.lastOc.at) || 0) || a.name.localeCompare(b.name);
  const notInOc = free.filter(m => !excused[m.id]).sort(freeSort);
  const excusedList = free.filter(m => excused[m.id]).sort(freeSort).map(m => ({ ...m, excuse: excused[m.id] }));
  return {
    crimes: [...inProgress, ...recruiting], recruiting, inProgress, flags, notInOc, excused: excusedList, inCrime,
    counts: {
      planning: crimes.filter(c => c.status === 'Planning').length,
      recruiting: crimes.filter(c => c.status === 'Recruiting').length,
      open: crimes.reduce((a, c) => a + c.open, 0),
      members: members.length,
      inOc: members.filter(m => m.inOc || inCrime.has(m.id)).length,
      low: flags.filter(f => f.kind === 'cpr').length,
      missing: flags.filter(f => f.kind === 'item').length,
      late: new Set(flags.filter(f => f.kind === 'late').map(f => f.crime.id)).size,
      notInOc: notInOc.length,
      excused: excusedList.length,
    },
  };
}

// ---- History (the user, 2026-12-15: "how many OCs they've been in and how consistent they are") ----
// past: the server's past OCs [{ id, name, level, status, at, members: [[pid, joinedAt]] }];
// current: the running OCs (ocAnalyze().crimes). Per member over the last `days` (from when they
// joined the faction, or when the history starts, if later):
//   ocs / ok / failed / expired   OCs that ended in the window (expired = never ran)
//   inOc        share of that time spent in an OC slot (joined → ended, or → now for a running one)
//   gap         average time between leaving one OC and joining the next (ms; null with < 2 OCs)
//   free        time since their last OC ended, if they're in none now
//   top         highest OC level they've joined (also used by ocShuffle)
function ocHistory(past, current, members, days, now = Date.now(), from = 0) {
  const spans = new Map(); // pid -> [[start, end, status, level]]
  const add = (pid, start, end, status, level) => { if (!spans.has(pid)) spans.set(pid, []); spans.get(pid).push([start, end, status, level]); };
  for (const c of past || []) for (const [pid, joined] of c.members || []) add(pid, joined || c.at, c.at, c.status, c.level || 0);
  for (const c of current || []) for (const s of c.slots || []) if (s.user) add(s.user.id, s.user.joinedAt || now, now, 'running', c.difficulty || 0);
  const rows = (members || []).map(m => {
    const w0 = Math.max(now - days * 86400e3, now - (m.days || 0) * 86400e3 - 86400e3, from || 0);
    const all = (spans.get(m.id) || []).sort((a, b) => a[0] - b[0]);
    const inWin = all.filter(x => x[1] > w0);
    const ended = inWin.filter(x => x[2] !== 'running');
    // Time in a slot: overlapping spans merged, clipped to the window.
    let covered = 0, cs = 0, ce = 0;
    for (const [a, b] of inWin) {
      const s0 = Math.max(a, w0), e0 = Math.min(b, now);
      if (e0 <= s0) continue;
      if (s0 > ce) { covered += ce - cs; cs = s0; ce = e0; } else ce = Math.max(ce, e0);
    }
    covered += ce - cs;
    const gaps = [];
    for (let i = 1; i < inWin.length; i++) { const g = inWin[i][0] - Math.max(...inWin.slice(0, i).map(x => x[1])); if (g > 0) gaps.push(g); }
    const running = all.some(x => x[2] === 'running');
    const lastEnd = all.length ? Math.max(...all.map(x => x[1])) : 0;
    return {
      id: m.id, name: m.name, position: m.position, days: m.days, last: m.last,
      ocs: ended.length,
      ok: ended.filter(x => x[2] === 'Successful').length,
      failed: ended.filter(x => x[2] === 'Failure').length,
      expired: ended.filter(x => x[2] === 'Expired' || x[2] === 'expired').length,
      running,
      inOc: now > w0 ? covered / (now - w0) : 0,
      gap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      free: running || !lastEnd ? 0 : now - lastEnd,
      top: all.reduce((a, x) => Math.max(a, x[3]), 0),
      since: w0,
    };
  });
  return rows;
}

// ---- Shuffle suggestions (the user, 2026-12-15) ----
// Fill as many recruiting OCs as possible: members not in an OC, and members moved from other
// recruiting OCs, into the open slots. Rule from the user: people usually can't go higher, but can go
// lower, so someone goes only into an OC at or below the highest level they've joined (top).
// Greedy: the OC with the fewest open slots that can be filled is filled first; free members before
// moves; moves come from the OC with the most open slots, least planned first; whoever has the lowest
// top that still fits goes first (keeps the high-level people for high-level OCs). Excused members
// aren't suggested. Members with no OC history have no known level: listed apart.
function ocShuffle(result, topOf) {
  const tops = topOf || new Map();
  const ocs = result.recruiting.map(c => ({
    c, level: c.difficulty || 0,
    open: c.slots.filter(s => !s.user).map(s => ({ pos: s.pos, item: s.item })),
    members: c.slots.filter(s => s.user).map(s => ({ id: s.user.id, name: s.user.name, pos: s.pos, progress: s.user.progress || 0 })),
    done: false, gave: false,
  }));
  const free = result.notInOc.map(m => ({ id: m.id, name: m.name, top: tops.get(m.id) || 0 }));
  const unknown = free.filter(m => !m.top);
  let pool = free.filter(m => m.top);
  for (const o of ocs) for (const m of o.members) m.top = Math.max(tops.get(m.id) || 0, o.level);
  const plans = [];
  for (;;) {
    const targets = ocs.filter(o => !o.done && !o.gave && o.open.length && o.members.length).sort((a, b) => a.open.length - b.open.length || b.level - a.level);
    let made = null;
    for (const t of targets) {
      const fits = x => x.top >= t.level;
      const cands = [
        ...pool.filter(fits).map(m => ({ m, from: null })),
        ...ocs.filter(o => o !== t && !o.done).flatMap(o => o.members.filter(fits).map(m => ({ m, from: o }))),
      ];
      if (cands.length < t.open.length) continue;
      cands.sort((a, b) => (a.from ? 1 : 0) - (b.from ? 1 : 0)
        || (a.from && b.from ? b.from.open.length - a.from.open.length || a.m.progress - b.m.progress : 0)
        || a.m.top - b.m.top || String(a.m.name).localeCompare(String(b.m.name)));
      const pick = cands.slice(0, t.open.length);
      made = { oc: t.c, moves: pick.map((p, i) => ({ id: p.m.id, name: p.m.name, to: t.open[i].pos, item: t.open[i].item, from: p.from ? { oc: p.from.c, pos: p.m.pos, progress: p.m.progress } : null })) };
      for (const p of pick) {
        if (p.from) { p.from.members = p.from.members.filter(x => x !== p.m); p.from.open.push({ pos: p.m.pos, item: null }); p.from.gave = true; }
        else pool = pool.filter(x => x !== p.m);
      }
      t.done = true;
      break;
    }
    if (!made) break;
    plans.push(made);
  }
  return {
    plans,
    filled: plans.length,
    emptied: ocs.filter(o => o.gave && !o.members.length).map(o => o.c),
    left: pool,
    unknown,
  };
}

if (typeof module !== 'undefined') module.exports = { ocAnalyze, ocNeed, ocHistory, ocShuffle };
