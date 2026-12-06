'use strict';
// Dibs/Queue Tracker maths (Leadership → Dibs/Queue Tracker; the user's request 2026-12-04): each member's war
// activity and how they keep to dibs. Pure functions, no DOM: leadership.js calls trkCalc(); Node
// tests require this file.
//
// The faction's dibs rule (the user's, 2026-12-04): hit the player you dibbed; don't hit someone
// else's dib, or an offline player without dibbing them first. Online players are fair game for
// anyone, dibs or not (allowed and encouraged). Each war hit (a win that counted toward the ranked
// war) is one of:
//   own        on a player they had dibs on                                  good
//   online     on an online player nobody had dibbed                         good
//   onlineDib  on an online player someone else had dibbed (allowed)         good
//   sniped     on an offline player someone else had dibbed                  breach
//   undibbed   on an offline player nobody had dibbed                        breach
//   unknown    no status check of the enemy ran around then, so we can't tell
// Idle always counts as online (the faction's rule, the user 2026-12-04).
//
// Queue order (the user's request, 2026-12-04): while the hit queue is enforced (Queue mode, not Hit
// at will, with people in it), every chain hit should come from the person whose turn it is. A hit
// is in order when the hitter is first, or everyone ahead of them has just hit (within TRK_GRACE:
// the queue moves up a few seconds after a hit); otherwise it's out of order, with who was due.
// Hits on online or idle enemies never count either way: they're free game and should be hit as
// soon as possible, whoever's turn it is (the user, 2026-12-04).
//
// Inputs: attacks are the compact rows of features/leadership.js ([started (s), attacker,
// defender, defender faction, result index, respect, chain, flags]); srv is the server's
// lead/tracker answer (server/wartrack.js): dibs [{ t, by, n, from, to, q }], status
// { playerId: [[ms, 'O'|'I'|'F'], …] }, coverage { factionId: [[from, to], …] }, queueLog
// [[ms, 'queue'|'will', [[id, name], …]], …], roster, queue (now).

const TRK_RESULTS = ['None', 'Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Lost', 'Stalemate', 'Assist', 'Escape', 'Timeout', 'Special', 'Bounty', 'Interrupted'];
const TRK_WIN = new Set(['Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Special', 'Bounty']);
const TRK_LOSS = new Set(['Lost', 'Stalemate', 'Timeout', 'Escape']);
// A dib ends a little after the hit that used it (the server sees the hit up to ~30 s later), so a
// hit this soon after a dib ended still counts as during it.
const TRK_GRACE = 90e3;
const TRK_COVER = 3 * 60e3; // a status check this close to the hit tells us their status
const TRK_KINDS = [
  ['own', 'Own dib', 'Hit a player they had dibs on', 'good'],
  ['online', 'Online', 'Hit an online player nobody had dibbed', 'good'],
  ['onlineDib', "Online, others' dib", "Hit an online player someone else had dibbed (allowed)", 'good'],
  ['sniped', 'Sniped dib', "Hit an offline player someone else had dibbed", 'bad'],
  ['undibbed', 'Offline, no dib', 'Hit an offline player without dibbing them', 'bad'],
  ['unknown', 'Unknown', "No check of the enemy's status ran around then", ''],
];

// A player's status at time t: 'online' (Online or Idle), 'offline' or '' (unknown).
function trkStatusAt(srv, factionId, playerId, t) {
  const cov = (srv.coverage && srv.coverage[factionId]) || [];
  if (!cov.some(c => t >= c[0] - TRK_COVER && t <= c[1] + TRK_COVER)) return '';
  const list = (srv.status && srv.status[playerId]) || [];
  let code = '';
  for (const p of list) { if (p[0] <= t) code = p[1]; else break; }
  if (!code) return '';
  return code === 'O' || code === 'I' ? 'online' : 'offline';
}

// The queue at time t (its last change at or before t), or null.
function trkQueueAt(log, t) {
  let q = null;
  for (const x of log || []) { if (x[0] <= t) q = x; else break; }
  return q;
}

// Was a chain hit by `att` at t in turn? null when the queue wasn't enforced then, else
// { ok, next (who was due), inQueue }. chainHits: attacker id -> times (ms) of their chain hits.
function trkOrder(log, chainHits, att, t) {
  const q = trkQueueAt(log, t);
  if (!q || q[1] !== 'queue' || !q[2].length) return null;
  const inQueue = q[2].some(p => p[0] === att);
  for (const [by, name] of q[2]) {
    if (by === att) return { ok: true, next: '', inQueue };
    const justHit = (chainHits.get(by) || []).some(x => x <= t && t - x <= TRK_GRACE);
    if (!justHit) return { ok: false, next: name, inQueue };
  }
  return { ok: false, next: '', inQueue }; // everyone queued had hit; they weren't in it
}

function trkCalc({ attacks, srv, enemyId, from, to, now = Date.now() }) {
  const dibs = (srv.dibs || []).filter(d => d.from <= to && (d.to || now) >= from);
  const byTarget = new Map();
  for (const d of dibs) { const l = byTarget.get(d.t) || []; l.push(d); byTarget.set(d.t, l); }
  const roster = new Map((srv.roster || []).map(m => [m.id, m]));
  const rows = new Map();
  const row = (id, name) => {
    let r = rows.get(id);
    if (!r) {
      const m = roster.get(id) || {};
      r = { id, name: m.name || name || `#${id}`, position: m.position || '', last: m.last || '', state: m.state || '', queueOk: 0, queueOut: 0, warHits: 0, respect: 0, assists: 0, losses: 0, outside: 0, k: { own: 0, online: 0, onlineDib: 0, sniped: 0, undibbed: 0, unknown: 0 }, dibsMade: 0, dibsUsed: 0, dibsUnused: 0, hits: [], queue: null, lastHit: 0 };
      rows.set(id, r);
    }
    return r;
  };
  for (const m of roster.values()) row(m.id, m.name);
  const usedDib = new Set();
  // Everyone's successful chain hits, for "everyone ahead of them had just hit".
  const chainHits = new Map();
  for (const a of attacks || []) {
    if (!a[6] || !TRK_WIN.has(TRK_RESULTS[a[4]] || 'None')) continue;
    const l = chainHits.get(a[1]) || []; l.push(a[0] * 1000); chainHits.set(a[1], l);
  }
  const queueLog = srv.queueLog || [];
  for (const a of attacks || []) {
    const [ts, att, def, defFac, ri, respect, pos, flags] = a;
    const t = ts * 1000;
    if (t < from || t > to) continue;
    const res = TRK_RESULTS[ri] || 'None';
    const r = row(att);
    const onEnemy = defFac === enemyId;
    if (res === 'Assist' && onEnemy) { r.assists++; continue; }
    if (TRK_LOSS.has(res) && onEnemy) { r.losses++; continue; }
    if (!TRK_WIN.has(res)) continue;
    // Online and idle enemies are free game: hit them as soon as possible, queue or not.
    const status = flags & 1 ? trkStatusAt(srv, defFac, def, t) : '';
    const ord = pos && status !== 'online' ? trkOrder(queueLog, chainHits, att, t) : null;
    if (ord) { if (ord.ok) r.queueOk++; else r.queueOut++; }
    if (!(flags & 1)) {
      r.outside++;
      if (ord && !ord.ok) r.hits.push({ t, target: def, kind: 'outside', status: '', dibBy: [], respect: Number(respect) || 0, order: ord });
      continue;
    }
    r.warHits++;
    r.respect += Number(respect) || 0;
    r.lastHit = Math.max(r.lastHit, t);
    const active = (byTarget.get(def) || []).filter(d => d.from - 5e3 <= t && t <= (d.to || now) + TRK_GRACE);
    const mine = active.find(d => d.by === att);
    let kind;
    if (mine) { kind = 'own'; usedDib.add(mine); }
    else if (active.length) kind = status === 'online' ? 'onlineDib' : status === 'offline' ? 'sniped' : 'unknown';
    else kind = status === 'online' ? 'online' : status === 'offline' ? 'undibbed' : 'unknown';
    r.k[kind]++;
    r.hits.push({ t, target: def, kind, status, dibBy: active.filter(d => d.by !== att).map(d => d.n), respect: Number(respect) || 0, order: ord });
  }
  for (const d of dibs) {
    if (d.from < from - 5e3) continue; // made before the window: not counted as theirs this time
    const r = row(d.by, d.n);
    r.dibsMade++;
    if (usedDib.has(d)) r.dibsUsed++;
    else if (d.to) r.dibsUnused++;
  }
  for (const e of (srv.queue && srv.queue.entries) || []) {
    const r = row(e.by, e.name);
    if (!r.queue) r.queue = { pos: e.pos, target: e.target, targetName: e.targetName };
  }
  const list = [...rows.values()];
  for (const r of list) {
    r.respect = Math.round(r.respect * 100) / 100;
    const good = r.k.own + r.k.online + r.k.onlineDib, bad = r.k.sniped + r.k.undibbed;
    r.adherence = good + bad ? good / (good + bad) : null;
    r.hits.sort((a, b) => b.t - a.t);
  }
  const sum = k => list.reduce((s, r) => s + r.k[k], 0);
  const totals = { warHits: list.reduce((s, r) => s + r.warHits, 0), queueOut: list.reduce((s, r) => s + r.queueOut, 0), queueOk: list.reduce((s, r) => s + r.queueOk, 0), dibs: dibs.length, k: Object.fromEntries(TRK_KINDS.map(([k]) => [k, sum(k)])) };
  const good = totals.k.own + totals.k.online + totals.k.onlineDib, bad = totals.k.sniped + totals.k.undibbed;
  totals.adherence = good + bad ? good / (good + bad) : null;
  return { rows: list, totals, recordingSince: srv.since || 0, covered: !!Object.keys(srv.coverage || {}).length };
}

if (typeof module !== 'undefined') {
  module.exports = { TRK_KINDS, TRK_GRACE, trkStatusAt, trkQueueAt, trkOrder, trkCalc };
}
