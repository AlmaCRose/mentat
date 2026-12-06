'use strict';
// Enemy energy estimate (the user's request, 2026-12-04, reworked 2026-12-06): a rough guess of the
// energy the enemy's online and idle members hold, for the war board. Our own side is not estimated
// (the user, 2026-12-06): the board shows only the energy our members share themselves (energy.js).
//
// What the server reads, all public (verified in Torn's openapi.json and with the user's Public Only
// key, 2026-12-06):
//   /v2/faction/{id}/chain, /chains          the enemy's chain hits since the war began (fallback)
//   /v2/user/{id}/personalstats?cat=attacking  attacks won/lost/stalemate, escapes
//                               ?cat=drugs      xanax, vicodin taken
//                               ?cat=items      energy drinks, boosters used
//                               ?cat=other      refills.energy
//   /v2/user/{id}/personalstats?stat=…&timestamp=  the same counters from Torn's daily snapshot
// The live test showed: asking by name (?stat=) gives the daily snapshot (each value stamped with a
// midnight TCT), the categories are newer but not instant (an attack hadn't shown 2 minutes later).
// So a member's figures trail their real play by some minutes.
//
// Stacking (the user's request, 2026-12-06): most people stack in the 72 hours before a war. The
// server reads each enemy's counters as they were 72 hours before the start (the daily snapshot,
// so give or take half a day), then reads them live every 3 hours until the last 45 minutes, when
// everyone is read again (their counts at the start). The difference over the window is what they
// took to stack: their energy at the start is guessed as a full bar (BAR) plus XAN_E per Xanax,
// CAN_E per energy drink, less COST per attack, a refill topping them up to the bar. Energy used in the gym
// can't be seen, so it's what they'd have if none of it went there. During the war the online and
// idle members are read about every 10-20 minutes: attacks since the start take COST each, Xanax,
// cans and refills since add as above. A member never read in the window is assumed to have
// stacked STACK; one not read at all gets the chain hits spread over all members.
//
// Refill: once a day, reset at 00:00 TCT (Torn wiki: Point). Whether they've used today's is shown
// on the board (R), not added to their energy (the user, 2026-12-06).
//
// Energy cap (the user, 2026-12-06): nobody can hold more than 1000E, so stacks and estimates stop
// there, the refill included.
//
// Drugs (the user's request, 2026-12-06): all ten are read (cat=drugs). Only one drug works at a time
// and the drug cooldown blocks the next one, so a drug is taken to last its cooldown (likely, not
// confirmed: sources give the cooldowns but not the effect length). The latest one taken is shown
// as on (taken, and even the shortest cooldown since its window's start hasn't passed) or maybe
// (the longest cooldown since the window's end hasn't passed). Cooldowns in minutes, from the Torn
// wiki's Drug, Xanax and Vicodin pages and community guides citing it: see DRUGS.
//
// Natural regen (the user's request, 2026-12-06): below their bar, energy comes back by itself; above
// it, none. Community guides (Torn's wiki blocks automated reads): non-donators have a 100 bar and
// get 5E every 15 minutes, donators and subscribers a 150 bar and 5E every 10 minutes. Whether an
// enemy is a donator comes from their public profile (/v2/user/{id}/profile donator_status: Donator,
// Subscriber or null), read once per war; unknown counts as a donator (the higher figures). So each
// enemy's energy is a running figure: at each reading, regen since the last one (only below the
// bar, up to it), then a refill if they used one (it tops them up to the bar, never past it: at 140
// a refill gives 10), then the Xanax, energy drinks and attacks since. A refill not used yet today
// isn't added (the user, 2026-12-06): the board's R shows when they still have it. It starts at a full bar at their first reading in the 72 hours (or STACK if first read
// after the start), and the 72 h snapshot adds what they took before that first reading.
//
// Torn wiki figures: an attack costs 25E (Attack); Xanax gives 250E, drug cooldown 6-8 h (Drug);
// Vicodin +25% to all battle stats for a while, cooldown 4-6 h; energy drink cans 5-30E each, 2 h of
// booster cooldown each (Energy Drink). Which can isn't known, so a can counts as CAN_E.

const path = require('path');
const { Store } = require('../src/main/store');

const STACK = 1000;   // energy assumed stacked when the window wasn't read (the user's figure)
const CAP = 1000;     // nobody holds more energy than this (the user, 2026-12-06)
const BAR = 150;      // a donator's full bar (the user's figure; unknown donator status counts as one)
const BAR_PLAIN = 100; // a non-donator's full bar
const REGEN = 5;       // energy per regen tick, below the bar
const TICK_DON = 10 * 60e3, TICK_PLAIN = 15 * 60e3;
const COST = 25;      // energy per attack
const XAN_E = 250;    // energy from a Xanax
const CAN_E = 20;     // energy counted per energy drink (cans give 5-30): a guess
const REFILL_E = 150; // a donator's refill (fills to the bar); not added to estimates, the board shows R
const EVERY = 5 * 60e3;            // the enemy's chain every 5 minutes during the war (2 calls)
const BASELINE_WINDOW = 15 * 60e3; // a pre-war chain seen this soon after the start: its count then is pre-war
const WINDOW = 72 * 3600e3;        // the stacking window before the start
const FINAL = 45 * 60e3;           // everyone is read again in the last 45 minutes before the start
const PRE_FRESH = 3 * 3600e3;      // in the window, each enemy is read every 3 hours
const STATS_GAP = 6e3;             // at most one personal stats call per 6 s on average (10 a minute)
const STATS_FRESH = 10 * 60e3;     // in the war, an online or idle enemy is read again after this long
const KEEP_EVENTS = 16;            // the last uses kept per member
const CATS = ['attacking', 'drugs', 'items', 'other'];
// Personal stat name (daily snapshot) -> our key. a = attacks made (won + lost + stalemated).
const STAT_KEYS = { attackswon: 'a', attackslost: 'a', attacksdraw: 'a', xantaken: 'x', victaken: 'v', energydrinkused: 'e', boostersused: 'b', refills: 'r' };
// The drugs: our key -> [letter on the board, name, cat=drugs field, cooldown min, max (minutes)].
const DRUGS = {
  x: ['X', 'Xanax', 'xanax', 360, 480], v: ['V', 'Vicodin', 'vicodin', 240, 360],
  can: ['C', 'Cannabis', 'cannabis', 60, 90], ecs: ['Ec', 'Ecstasy', 'ecstasy', 200, 230],
  ket: ['K', 'Ketamine', 'ketamine', 45, 60], lsd: ['L', 'LSD', 'lsd', 400, 450],
  opi: ['O', 'Opium', 'opium', 120, 180], pcp: ['P', 'PCP', 'pcp', 260, 400],
  shr: ['Sh', 'Shrooms', 'shrooms', 182, 237], spe: ['Sp', 'Speed', 'speed', 250, 352],
};
const USE_KEYS = [...Object.keys(DRUGS), 'e', 'b', 'r'];
const DAY = 86400e3;
const dayOf = t => Math.floor(t / DAY); // TCT is UTC

class WarEnergy {
  constructor({ dataDir, api = null, log = () => {} }) {
    this.api = api;
    this.log = log;
    // { war, sides: { factionId: { done, live, base, at } } (chains),
    //   stats: { playerId: { w: counts 72 h before (snapshot) | null, wTried, b: counts at the start, bAt,
    //     c: counts now, cAt, ev: [[key, n, from, to]], rDay, rStart (refill count when the TCT day began) } } }
    // counts: { a, x, v, e, b, r } (a key missing = not read / not public)
    this.db = new Store(path.join(dataDir, 'warenergy.json'), { war: 0, sides: {}, stats: {} }, { debounceMs: 30000 });
    if (!this.db.data.stats) this.db.data.stats = {};
    this.last = 0;
    this.busy = false;
    this.statLast = 0;
    this.statBusy = false;
    this.statFails = new Map(); // player -> when a read last failed (tried again after STATS_FRESH)
    // The enemy's members when the war feature hasn't read them yet (it starts 24 h before the war).
    this.roster = null; // { factionId, at, members: [{ id, last }] }
    this.rosterBusy = false;
  }

  // Called every few seconds with the ranked war ({ id, start, end, factions }), its phase, our
  // faction id and the enemy's members ([{ id, last }] or null).
  tick(r, phase, now = Date.now(), enemy = null, ownId = 0) {
    if (!this.api || !this.api.hasKey() || !r) return;
    const near = phase === 'active' || (phase === 'upcoming' && r.start - now <= WINDOW);
    if (!near) return;
    if (this.db.data.war !== r.id) { this.db.data.war = r.id; this.db.data.sides = {}; this.db.data.stats = {}; this.db.save(); this.last = 0; this.statFails.clear(); }
    const them = (r.factions || []).find(f => f.id !== ownId);
    if (!them) return;
    if (!enemy) enemy = this.rosterFor(them.id, now);
    if (enemy) this.statTick(r, now, enemy);
    if (this.busy || phase !== 'active') return;
    if (now - this.last < EVERY) return;
    this.last = now;
    this.busy = true;
    this.read(them.id, r.start, now)
      .catch(e => this.log('War energy error:', e.message))
      .finally(() => { this.busy = false; this.db.save(); });
  }

  // The enemy's members, read hourly here while the war feature isn't reading them (more than 24 h
  // before the war): /v2/faction/{id}/members, last_action.status Online/Idle/Offline.
  rosterFor(fid, now) {
    const ro = this.roster && this.roster.factionId === fid ? this.roster : null;
    if (!this.rosterBusy && (!ro || now - ro.at >= 3600e3)) {
      this.rosterBusy = true;
      this.api.request(`/v2/faction/${fid}/members?timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7], priority: 7 })
        .then(d => {
          const list = Array.isArray(d && d.members) ? d.members : Object.values((d && d.members) || {});
          this.roster = { factionId: fid, at: now, members: list.filter(m => m && m.id).map(m => ({ id: m.id, last: (m.last_action && m.last_action.status) || '' })) };
        })
        .catch(() => { this.roster = { factionId: fid, at: now, members: ro ? ro.members : [] }; })
        .finally(() => { this.rosterBusy = false; });
    }
    return ro && ro.members.length ? ro.members : null;
  }

  // The next read wanted: { id, hist }. Before the start: anyone not read in the last 3 hours, and in
  // the last 45 minutes anyone not read since then (online and idle first). In the war: anyone not
  // read yet, then online or idle members read more than STATS_FRESH ago (oldest first). Then, once
  // each, their counters 72 hours before the start.
  nextStat(now, list, start) {
    const st = this.db.data.stats;
    const ok = id => { const f = this.statFails.get(id); return !f || now - f > STATS_FRESH; };
    const on = m => m.last === 'Online' || m.last === 'Idle';
    const due = m => {
      const x = st[m.id];
      if (!x) return true;
      if (now < start) return now >= start - FINAL ? x.cAt < start - FINAL : now - x.cAt >= PRE_FRESH;
      return on(m) && now - x.cAt >= STATS_FRESH;
    };
    const want = list.filter(m => ok(m.id) && due(m));
    if (want.length) {
      const age = m => (st[m.id] ? now - st[m.id].cAt : Infinity);
      want.sort((a, b) => (on(b) - on(a)) || (age(b) - age(a)));
      return { id: want[0].id, hist: false };
    }
    const h = list.find(m => st[m.id] && !st[m.id].wTried);
    if (h) return { id: h.id, hist: true };
    const d = list.find(m => st[m.id] && !st[m.id].donTried);
    return d ? { id: d.id, don: true } : null;
  }

  statTick(r, now, list) {
    if (this.statBusy || now < this.statLast) return;
    const next = this.nextStat(now, list, r.start);
    if (!next) return;
    this.statLast = now + (next.hist || next.don ? 1 : CATS.length) * STATS_GAP; // the next read waits for this one's calls
    this.statBusy = true;
    const job = next.don ? this.readDonator(next.id) : next.hist ? this.readWindow(next.id, r.start) : this.readCounts(next.id).then(c => {
      if (!c || c.a === undefined) { this.statFails.set(next.id, now); return; }
      this.noteStat(next.id, c, Date.now(), r.start);
    });
    job.catch(() => this.statFails.set(next.id, now)).finally(() => { this.statBusy = false; });
  }

  // A player's counters now, by category. No timestamp: on personal stats it asks for history.
  async readCounts(id) {
    const got = await Promise.all(CATS.map(cat =>
      this.api.request(`/v2/user/${id}/personalstats?cat=${cat}`, { soft: [6, 7], priority: 6 }).catch(e => (cat === 'attacking' ? Promise.reject(e) : null))));
    return Object.assign({}, ...got.map(parseCounts));
  }

  // A player's counters 72 hours before the start, from Torn's daily snapshot. If their first live
  // reading came well after the window began, what they took before it is added to their figure.
  async readWindow(id, warStart) {
    const x = this.db.data.stats[id];
    if (!x) return;
    x.wTried = true;
    const ts = Math.floor((warStart - WINDOW) / 1000);
    try {
      const d = await this.api.request(`/v2/user/${id}/personalstats?stat=${Object.keys(STAT_KEYS).join(',')}&timestamp=${ts}`, { soft: [6, 7], priority: 7 });
      const w = parseCounts(d);
      x.w = Object.keys(w).length ? w : null;
      if (x.w && x.first && x.firstAt < warStart && x.firstAt - (warStart - WINDOW) >= 6 * 3600e3) {
        const adj = gains(x.w, x.first); // a refill before it adds nothing to the full bar it starts with
        x.e0 = clampE(x.e0 + adj);
        if (x.sE !== null) x.sE = clampE(x.sE + adj);
      }
    } finally { this.db.save(); }
  }

  // Whether a player is a donator (their bar and regen), from their public profile, once per war.
  async readDonator(id) {
    const x = this.db.data.stats[id];
    if (!x) return;
    x.donTried = true;
    try {
      const d = await this.api.request(`/v2/user/${id}/profile`, { soft: [6, 7], priority: 7 });
      const p = d && d.profile;
      if (p && 'donator_status' in p) x.don = !!p.donator_status;
    } finally { this.db.save(); }
  }

  // A member's counts read at t: until the start they're also the counts at the start (each later
  // reading before the start replaces them); the first reading after the start is a late one. A
  // counter that went up since the last reading is a use in that window. The refill count when the
  // TCT day began is the last one read shortly before midnight.
  noteStat(id, c, t, warStart) {
    const st = this.db.data.stats;
    let x = st[id];
    if (!x) {
      // Their first reading: a full bar before the start (the stack is built from here), else the
      // assumed STACK.
      const e0 = t < warStart ? BAR : STACK;
      x = st[id] = { w: null, wTried: false, don: null, donTried: false, first: { ...c }, firstAt: t, b: { ...c }, bAt: t, c: { ...c }, cAt: t, ev: [], rDay: dayOf(t), rStart: null,
        e0, eAt: t, sE: t < warStart ? e0 : null, sAt: t < warStart ? t : 0 };
    } else {
      // The running figure: regen since the last reading, then what they did since.
      x.e0 = clampE(refillTo(regen(x.e0, x.eAt, t, x), countDiff(x.c, c, 'r') > 0, barOf(x)) + gains(x.c, c));
      x.eAt = t;
      for (const k of USE_KEYS) {
        if (c[k] === undefined) continue;
        if (x.c[k] !== undefined && c[k] > x.c[k]) x.ev.push([k, c[k] - x.c[k], x.cAt, t]);
        if (x.b[k] === undefined) x.b[k] = c[k];
      }
      if (x.ev.length > KEEP_EVENTS) x.ev.splice(0, x.ev.length - KEEP_EVENTS);
      // A new TCT day: the last reading counts as the day's start only if it was within 4 hours of
      // midnight (a refill between an older one and midnight would look like today's).
      if (dayOf(t) !== x.rDay) { x.rStart = dayOf(x.cAt) < dayOf(t) && x.cAt >= dayOf(t) * DAY - 4 * 3600e3 ? (x.c.r ?? null) : null; x.rDay = dayOf(t); }
      x.c = { ...x.c, ...c };
      x.cAt = t;
    }
    if (t < warStart) { x.b = { ...x.c }; x.bAt = t; x.sE = x.e0; x.sAt = t; }
    this.db.save();
  }

  // One enemy's figures: what they took in the window, their guessed stack at the start, what they
  // used since, today's refill, and their energy now (null if never read).
  member(x, warStart, now) {
    if (!x || x.c.a === undefined) return null;
    const diff = (from, to, k) => (from && to && from[k] !== undefined && to[k] !== undefined ? Math.max(0, to[k] - from[k]) : 0);
    const bar = barOf(x);
    // What they took in the 72 hours (from the snapshot, else from their first reading before the start).
    const from = x.w || (x.firstAt < warStart ? x.first : null);
    const pre = from ? Object.fromEntries(['a', 'x', 'v', 'e', 'b', 'r'].map(k => [k, diff(from, x.b, k)])) : null;
    const stackKnown = x.sE !== null && x.sE !== undefined;
    const stack = stackKnown ? Math.round(regen(x.sE, x.sAt, Math.min(now, warStart), x)) : STACK;
    const since = Object.fromEntries(['a', ...USE_KEYS].map(k => [k, diff(x.b, x.c, k)]));
    // Refill: used today when the count went up since the day began; unknown counts as still to come.
    const today = x.rDay === dayOf(now) && x.rStart !== null && x.c.r !== undefined ? x.c.r > x.rStart : null;
    const held = regen(x.e0, x.eAt, now, x);
    // A refill not used yet isn't in the figure (the user, 2026-12-06): the R on the board shows it.
    const energy = Math.round(held);
    const used = Object.fromEntries(Object.entries(since).filter(([, n]) => n > 0)); // only what went up
    return { pre, stack, stackKnown, bar, donator: x.don, since: used, refillToday: today, energy, late: x.bAt >= warStart, at: x.cAt, ev: x.ev, drug: drugNow(x.ev, now) };
  }

  async read(fid, warStart, now) {
    const s = this.db.data.sides[fid] || (this.db.data.sides[fid] = { done: {}, live: null, base: {}, at: 0 });
    const ts = `timestamp=${Math.floor(now / 1000)}`;
    const from = Math.floor(warStart / 1000) - 3 * 86400; // a chain still running at the start began before it
    const [c, l] = await Promise.all([
      this.api.request(`/v2/faction/${fid}/chain?${ts}`, { soft: [6, 7], priority: 4 }).catch(() => null),
      this.api.request(`/v2/faction/${fid}/chains?from=${from}&limit=100&sort=DESC&${ts}`, { soft: [6, 7], priority: 4 }).catch(() => null),
    ]);
    const warSec = warStart / 1000;
    if (l && Array.isArray(l.chains)) {
      for (const x of l.chains) if (x && x.id && (x.end || 0) >= warSec) s.done[x.id] = Number(x.chain) || 0;
    }
    if (c && c.chain) {
      const x = c.chain;
      s.live = x.id && x.current > 0 ? { id: x.id, current: Number(x.current) || 0, start: Number(x.start) || 0 } : null;
      // A chain that began before the war: what it held when first seen near the start was pre-war.
      if (s.live && s.live.start < warSec && !(s.live.id in s.base)) s.base[s.live.id] = now - warStart <= BASELINE_WINDOW ? s.live.current : 0;
    }
    if (c || l) s.at = now;
  }

  // { factionId: { hits, at } } for the war now, or null.
  hits(r) {
    if (!r || this.db.data.war !== r.id) return null;
    const out = {};
    for (const [fid, s] of Object.entries(this.db.data.sides)) {
      let hits = 0;
      for (const [id, n] of Object.entries(s.done)) hits += Math.max(0, n - (s.base[id] || 0));
      if (s.live && !(s.live.id in s.done)) hits += Math.max(0, s.live.current - (s.base[s.live.id] || 0));
      out[fid] = { hits, at: s.at };
    }
    return out;
  }

  // The board's figures for the ranked war (within the window or running), or null. ours is our
  // members ({ id, last }), shared is energy.js view().members, enemy the enemy's members.
  board({ r, phase, ownId, ours, enemy, shared, now = Date.now() }) {
    if (!r || !(phase === 'active' || phase === 'upcoming') || !r.factions || r.factions.length !== 2) return null;
    const them = r.factions.find(f => f.id !== ownId);
    if (!them) return null;
    const mine = this.db.data.war === r.id;
    const hits = (phase === 'active' && this.hits(r)) || {};
    const per = m => (mine ? this.member(this.db.data.stats[m.id], r.start, now) : null);
    const use = {};
    if (enemy) for (const m of enemy) { const x = per(m); if (x) use[m.id] = x; }
    return {
      stack: STACK, cap: CAP, bar: BAR, cost: COST, xanE: XAN_E, canE: CAN_E, refillE: REFILL_E, start: r.start,
      us: sharedSide(ours, shared, now),
      them: enemy ? estimate({ id: them.id, name: them.name, members: enemy, hits: hits[them.id] ? hits[them.id].hits : 0, use, now }) : null,
      use,
    };
  }

  flush() { try { this.db.flush(); } catch (e) { /* next time */ } }
}

// A player's bar and regen: 100 and 5E per 15 min for non-donators, else 150 and 5E per 10 min
// (unknown counts as a donator).
const barOf = x => (x && x.don === false ? BAR_PLAIN : BAR);
const clampE = e => Math.min(CAP, Math.max(0, e));
// Energy e at `from`, at `to`: below the bar it regenerates REGEN per tick up to the bar; above it, none.
function regen(e, from, to, x) {
  const bar = barOf(x);
  if (!(to > from) || e >= bar) return e;
  const ticks = Math.floor((to - from) / (x && x.don === false ? TICK_PLAIN : TICK_DON));
  return Math.min(bar, e + REGEN * ticks);
}
// The energy change between two sets of counts: plus Xanax and energy drinks, less COST per attack.
// Refills are applied separately (refillTo): they fill up to the bar, never past it.
const countDiff = (from, to, k) => (from && to && from[k] !== undefined && to[k] !== undefined ? Math.max(0, to[k] - from[k]) : 0);
function gains(from, to) {
  const d = k => countDiff(from, to, k);
  return d('x') * XAN_E + d('e') * CAN_E - d('a') * COST;
}
// A refill tops the bar up (the user, 2026-12-06: at 140 a refill gives 10; above the bar, nothing).
// Between two readings the order isn't known: the refill is taken first, then the rest.
const refillTo = (e, used, bar) => (used ? Math.max(e, bar) : e);

// The drug they're likely on now: the latest drug taken, { k, letter, name, from, to, lo, hi, state:
// 'on' | 'maybe' } while its longest cooldown since the window's end hasn't passed, else null.
function drugNow(ev, now) {
  const last = (ev || []).filter(e => DRUGS[e[0]]).pop();
  if (!last) return null;
  const [k, , from, to] = last;
  const [letter, name, , lo, hi] = DRUGS[k];
  if (now >= to + hi * 60e3) return null;
  return { k, letter, name, from, to, lo, hi, state: now < from + lo * 60e3 ? 'on' : 'maybe' };
}

// A shared reading's energy now (as the board's energyNow): Torn's bar regenerates `increment`
// every `interval` s (the first tick `tick` s after the reading) up to the maximum, not above it.
function energyNow(r, now) {
  const e = r.energy;
  let cur = e.current;
  if (cur < e.maximum && e.increment && e.interval) {
    const el = (now - r.at) / 1000;
    if (el >= e.tick) cur = Math.min(e.maximum, cur + e.increment * (1 + Math.floor((el - e.tick) / e.interval)));
  }
  return cur;
}

// Our side: only the energy members share themselves, from readings in the last 30 minutes.
const SHARED_FRESH = 30 * 60e3;
function sharedSide(ours, shared, now) {
  const inFaction = ours ? new Set(ours.map(m => m.id)) : null;
  let energy = 0, sharing = 0;
  for (const [pid, sr] of Object.entries(shared || {})) {
    if (!sr || !sr.energy || now - sr.at > SHARED_FRESH) continue;
    if (inFaction && !inFaction.has(Number(pid))) continue;
    energy += energyNow(sr, now);
    sharing++;
  }
  return { sharing, energy: Math.round(energy), attacks: Math.floor(energy / COST) };
}

// The enemy: each online or idle member's energy from their own figures (member()), or for anyone
// not read yet, STACK less the chain hits spread evenly over all members (and the refill).
function estimate({ id, name, members, hits, use, now }) {
  const list = members || [];
  const per = Math.max(0, STACK - (list.length ? hits * COST / list.length : 0));
  let energy = 0, online = 0, idle = 0, counted = 0, stacked = 0, late = 0, attacksMade = 0, xanax = 0, cans = 0, refills = 0;
  for (const m of list) {
    if (m.last !== 'Online' && m.last !== 'Idle') continue;
    if (m.last === 'Online') online++; else idle++;
    const x = use && use[m.id];
    if (x) {
      energy += x.energy;
      counted++;
      if (x.stackKnown) stacked++;
      if (x.late) late++;
      attacksMade += x.since.a || 0; xanax += x.since.x || 0; cans += x.since.e || 0;
      if (x.refillToday !== true) refills++;
    } else { energy += per; refills++; }
  }
  return { id, name: name || '', members: list.length, online, idle, hits, perMember: Math.round(per), counted, stacked, late, attacksMade, xanax, cans, refills, energy: Math.round(energy), attacks: Math.floor(energy / COST) };
}

// Counters from a personal stats answer: by name ([{ name, value }], the snapshot) or by category.
function parseCounts(d) {
  const ps = d && d.personalstats;
  const c = {};
  if (Array.isArray(ps)) {
    for (const x of ps) {
      const k = x && STAT_KEYS[x.name];
      const v = Number(x && x.value);
      if (!k || !Number.isFinite(v)) continue;
      c[k] = (c[k] || 0) + v;
    }
    return c;
  }
  if (!ps || typeof ps !== 'object') return c;
  const n = v => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  const at = ps.attacking && ps.attacking.attacks;
  if (at) c.a = (n(at.won) || 0) + (n(at.lost) || 0) + (n(at.stalemate) || 0) + ((ps.attacking.escapes && n(ps.attacking.escapes.player)) || 0);
  if (ps.drugs) for (const [k, d] of Object.entries(DRUGS)) if (n(ps.drugs[d[2]]) !== undefined) c[k] = n(ps.drugs[d[2]]);
  const u = ps.items && ps.items.used;
  if (u) { if (n(u.energy_drinks) !== undefined) c.e = n(u.energy_drinks); if (n(u.boosters) !== undefined) c.b = n(u.boosters); }
  const rf = ps.other && ps.other.refills;
  if (rf && n(rf.energy) !== undefined) c.r = n(rf.energy);
  return c;
}

module.exports = { WarEnergy, estimate, regen, gains, sharedSide, energyNow, parseCounts, drugNow, DRUGS, STACK, CAP, BAR, COST, XAN_E, CAN_E, REFILL_E, WINDOW, FINAL, PRE_FRESH, STATS_GAP, STATS_FRESH };
