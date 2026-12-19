'use strict';
/* exported BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace */
// Bounty maths (the user's request, 2026-12-19), shared by Mentat's Bounties tab (ui/bounties.js,
// features/bounties.js), the Bounty Hunter userscript (web/pda/bounty-hunter.user.js, copied in by
// scripts/pda-build.js) and the Mentat server's shared status pool (server/bounties.js), so all of
// them sort, filter and pick whom to check the same way.
//
// Sources (Torn API v2 spec, torn.com/swagger/openapi.json, read 2026-12-19):
// - /v2/torn/bounties: target_id, target_name, target_level, lister_id/lister_name (null when
//   is_anonymous), reward, reason, quantity, valid_until (s). Globally cached 5 minutes.
// - /user/{id}?selections=profile (v1, it names the faction): status {state, description, details,
//   until (s)}, life {current, maximum}, last_action {status, timestamp}, faction {faction_id,
//   faction_name, faction_tag}, level, age.
//
// Defaults (the user, 2026-12-19): only players who are Okay, and FFScouter estimates up to 1.5× your
// battle stats, so status reads go only to players you could fight. Sorted by each bounty's own reward
// (the user, 2026-12-19: "by individual bounty on each person, not by total bounty amount").

const BM_STATES = [['Okay', 'Okay'], ['Hospital', 'Hospital'], ['Jail', 'Jail'], ['Traveling', 'Traveling'], ['Abroad', 'Abroad'], ['Unchecked', 'Not checked'], ['NoEst', 'No estimate'], ['Faction', 'My faction']];
const BM_HIDE = ['Hospital', 'Jail', 'Traveling', 'Abroad'];
const BM_CAP = 1.5;
const BM_ORDER = { Okay: 0, Out: 1, Abroad: 2, Traveling: 3, Jail: 4, Hospital: 5, Unchecked: 6, Gone: 7 };
const BM_FOCUS_FRESH = 60e3; // the rows at the top of your list
const BM_OTHER_FRESH = 10 * 60e3; // everyone else in range
const BM_TIMER_GRACE = 3e3; // read a hospital/jail stay again this long after its timer ends

const bmStrip = (s, max = 200) => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const bmInt = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

// "1.5m", "500k", "2b" or plain digits.
function bmAmount(v) {
  const m = String(v || '').trim().toLowerCase().replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
  return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1)) : 0;
}

// One bounty, as kept everywhere: { id, name, level, lister: { id, name } | null, reward, qty, reason, until (ms) }
function bmCleanBounty(b) {
  if (!b || typeof b !== 'object') return null;
  const id = bmInt(b.id, 1, 1e10);
  if (!id) return null;
  const l = b.lister && typeof b.lister === 'object' ? { id: bmInt(b.lister.id, 1, 1e10) || 0, name: bmStrip(b.lister.name, 40) } : null;
  return { id, name: bmStrip(b.name, 40), level: bmInt(b.level, 0, 100) || 0, lister: l && l.id ? l : null, reward: bmInt(b.reward, 0, 1e13) || 0, qty: bmInt(b.qty, 1, 1e4) || 1, reason: bmStrip(b.reason, 200), until: bmInt(b.until, 0, 1e14) || 0 };
}
function bmParseBounties(d) {
  return ((d && d.bounties) || []).map(b => bmCleanBounty({
    id: b.target_id, name: b.target_name, level: b.target_level,
    lister: b.is_anonymous ? null : { id: b.lister_id, name: b.lister_name },
    reward: b.reward, qty: b.quantity, reason: b.reason, until: (Number(b.valid_until) || 0) * 1000,
  })).filter(Boolean);
}

// A target's status record: { at, name, level, age, status: { state, description, details, until (ms) }, life, last: { status, at }, faction }
function bmParseProfile(d, now) {
  const st = (d && d.status) || {};
  const f = (d && d.faction) || {};
  return bmCleanPerson({
    at: now, name: d.name, level: d.level, age: d.age,
    status: { state: st.state, description: st.description, details: st.details, until: (Number(st.until) || 0) * 1000 },
    life: d.life ? { current: d.life.current, maximum: d.life.maximum } : null,
    last: d.last_action ? { status: d.last_action.status, at: (Number(d.last_action.timestamp) || 0) * 1000 } : null,
    faction: f.faction_id ? { id: f.faction_id, name: f.faction_name, tag: f.faction_tag } : null,
  }, now);
}
// Checked field by field (records also come from other members through the server): anything odd is dropped.
const BM_STATE_OK = /^[A-Z][A-Za-z]{1,19}$/; // Okay, Hospital, Jail, Federal, Traveling, Abroad, Fallen…; Gone = not found
function bmCleanPerson(x, now = Date.now()) {
  if (!x || typeof x !== 'object') return null;
  const at = bmInt(x.at, 1.5e12, now + 60e3);
  const s = x.status && typeof x.status === 'object' ? x.status : {};
  const state = BM_STATE_OK.test(String(s.state || '')) ? String(s.state) : '';
  if (!at || !state) return null;
  const life = x.life && typeof x.life === 'object' ? { current: bmInt(x.life.current, 0, 1e8) || 0, maximum: bmInt(x.life.maximum, 0, 1e8) || 0 } : null;
  const last = x.last && typeof x.last === 'object' ? { status: /^(Online|Idle|Offline)$/.test(String(x.last.status)) ? String(x.last.status) : '', at: bmInt(x.last.at, 0, now + 60e3) || 0 } : null;
  const f = x.faction && typeof x.faction === 'object' && bmInt(x.faction.id, 1, 1e8) ? { id: bmInt(x.faction.id, 1, 1e8), name: bmStrip(x.faction.name, 60), tag: bmStrip(x.faction.tag, 10) } : null;
  return {
    at, name: bmStrip(x.name, 40), level: bmInt(x.level, 0, 100) || 0, age: bmInt(x.age, 0, 1e5) || 0,
    status: { state, description: bmStrip(s.description, 120), details: bmStrip(s.details, 160), until: bmInt(s.until, 0, 1e14) || 0 },
    life, last, faction: f,
  };
}
// Merge records (yours or other members'): the newer reading of each player wins. -> how many changed
function bmMerge(people, incoming, now = Date.now()) {
  let n = 0;
  for (const [id, x] of Object.entries(incoming || {})) {
    if (!bmInt(id, 1, 1e10)) continue;
    const r = bmCleanPerson(x, now);
    if (r && (!people[id] || people[id].at < r.at)) { people[id] = r; n++; }
  }
  return n;
}

// The state a row counts as: Out = a hospital/jail timer that has run out (not read again yet).
function bmState(p, now) {
  if (!p) return 'Unchecked';
  const s = p.status && p.status.state;
  if (s === 'Federal') return 'Jail';
  if ((s === 'Hospital' || s === 'Jail') && p.status.until && p.status.until <= now) return 'Out';
  if (s === 'Fallen') return 'Gone';
  return s || 'Unchecked';
}
// Where they are: "Japan", "→ Mexico", "← Mexico" (status descriptions "In Japan", "Traveling to Mexico", "Returning to Torn from Mexico").
const bmPlace = desc => String(desc || '').replace(/^In /, '').replace(/^Traveling to /, '→ ').replace(/^Returning to Torn from /, '← ');

// Rows to show: one per bounty, or one per player (group). est: FFScouter estimates by id.
function bmRows(list, people, est, { group = false, ownFaction = 0, me = 0 } = {}, now = Date.now()) {
  const onTarget = new Map(), count = new Map();
  list = list.filter(b => b.id !== me);
  for (const b of list) { onTarget.set(b.id, (onTarget.get(b.id) || 0) + b.reward * b.qty); count.set(b.id, (count.get(b.id) || 0) + 1); }
  let rows = list.map(b => ({ ...b, total: b.reward * b.qty, n: 1 }));
  if (group) {
    const by = new Map();
    for (const r of rows) {
      const g = by.get(r.id);
      if (!g) { by.set(r.id, { ...r, listers: r.lister ? [r.lister] : [], anon: r.lister ? 0 : 1, reasons: r.reason ? [r.reason] : [] }); continue; }
      g.reward = Math.max(g.reward, r.reward); g.qty += r.qty; g.total += r.total; g.n++;
      if (r.until && (!g.until || r.until < g.until)) g.until = r.until;
      if (r.lister) { if (!g.listers.some(l => l.id === r.lister.id)) g.listers.push(r.lister); } else g.anon++;
      if (r.reason && !g.reasons.includes(r.reason)) g.reasons.push(r.reason);
    }
    rows = [...by.values()].map(g => ({ ...g, lister: g.listers.length === 1 && !g.anon ? g.listers[0] : g.listers.length || g.anon > 1 ? { many: g.listers.length + g.anon, names: [...g.listers.map(l => l.name), ...(g.anon ? [`${g.anon} anonymous`] : [])] } : null, reason: g.reasons.join(' · ') }));
  }
  return rows.map(r => {
    const p = people[r.id] || null;
    return { ...r, p, e: (est && est[r.id]) || null, onTarget: onTarget.get(r.id), bounties: count.get(r.id), state: bmState(p, now), mine: !!(ownFaction && p && p.faction && p.faction.id === ownFaction) };
  });
}

// The stat cap: est. stats up to `cap` × yours. my: { total } | { denied: true } | null (not read yet).
// off: no cap, no FFScouter, or your stats can't be read; wait: your stats aren't read yet.
function bmCap(cap, ffsOn, my) {
  cap = Number(cap) || 0;
  if (!cap || !ffsOn || (my && my.denied)) return { mode: 'off', cap, denied: !!(cap && ffsOn && my && my.denied) };
  if (!my || !my.total) return { mode: 'wait', cap };
  return { mode: 'on', cap, max: cap * my.total };
}
// Filters that don't depend on status, which also decide who gets status reads.
// f: { lvlMin, lvlMax, minReward (a bounty's own reward), maxFF, q } -> 'no' | 'over' (above the cap) | 'pending' (estimate
// not here yet) | 'maybe' (no estimate) | 'yes'
function bmEligible(r, f, cap, ffsOn, ffsErr) {
  const lo = Number(f.lvlMin) || 0, hi = Number(f.lvlMax) || 0, minR = bmAmount(f.minReward), maxFF = Number(f.maxFF) || 0;
  const q = String(f.q || '').trim().toLowerCase();
  if (lo && r.level < lo) return 'no';
  if (hi && r.level > hi) return 'no';
  if (minR && r.reward < minR) return 'no';
  if (maxFF && r.e && r.e.ff !== null && r.e.ff !== undefined && r.e.ff > maxFF) return 'no';
  if (q) {
    const l = r.lister || {};
    const pf = (r.p && r.p.faction) || {};
    const hay = [r.name, r.id, r.reason, l.name, l.names && l.names.join(' '), pf.name, pf.tag].join(' ').toLowerCase();
    if (!hay.includes(q)) return 'no';
  }
  if (ffsOn && !r.e) return ffsErr ? 'maybe' : 'pending'; // FFScouter down: don't wait for it
  if (cap.mode === 'on' && r.e && r.e.bs && r.e.bs > cap.max) return 'over';
  if (!r.e || !r.e.bs) return 'maybe';
  return cap.mode === 'wait' ? 'pending' : 'yes';
}
// -> { out: rows to show, hidden: { reason: n }, yes: Set of ids to check, maybe: Set (checked after) }
function bmFilter(rows, f, hide, cap, ffsOn, ffsErr) {
  const hidden = {};
  const yes = new Set(), maybe = new Set();
  const out = rows.filter(r => {
    const el = bmEligible(r, f, cap, ffsOn, ffsErr);
    if (el === 'over') { hidden.Stats = (hidden.Stats || 0) + 1; return false; }
    if (el === 'no') return false;
    if (el === 'maybe' && hide.has('NoEst')) { hidden.NoEst = (hidden.NoEst || 0) + 1; return false; }
    if (el === 'yes') yes.add(r.id);
    if (el === 'maybe') maybe.add(r.id);
    const s = r.state === 'Out' ? 'Okay' : r.state === 'Gone' ? 'Unchecked' : r.state;
    const why = hide.has(s) ? s : r.mine && hide.has('Faction') ? 'Faction' : '';
    if (why) { hidden[why] = (hidden[why] || 0) + 1; return false; }
    return true;
  });
  return { out, hidden, yes, maybe };
}

const BM_SORT = {
  name: r => r.name.toLowerCase(), level: r => r.level, reward: r => r.reward, qty: r => r.qty, total: r => r.total, onTarget: r => r.onTarget,
  status: r => (BM_ORDER[r.state] === undefined ? 6 : BM_ORDER[r.state]), life: r => (r.p && r.p.life ? r.p.life.current : null), last: r => (r.p && r.p.last ? r.p.last.at : null),
  faction: r => (r.p && r.p.faction ? r.p.faction.name.toLowerCase() : null), ff: r => (r.e && r.e.ff !== undefined ? r.e.ff : null), bs: r => (r.e && r.e.bs) || null,
  lister: r => (r.lister ? (r.lister.many ? `~${r.lister.many}` : r.lister.name.toLowerCase()) : null), reason: r => (r.reason ? r.reason.toLowerCase() : null),
  expires: r => r.until || null, checked: r => (r.p ? r.p.at : null),
};
// First click on a column: A–Z for words, soonest for times, biggest first for numbers.
const BM_ASC = new Set(['name', 'faction', 'lister', 'reason', 'expires', 'status']);
function bmSort(rows, key, dir) {
  if (!BM_SORT[key]) key = 'reward';
  const get = BM_SORT[key];
  const sub = r => (r.p && r.p.status ? r.p.status.until || 0 : 0); // status ties: soonest out first
  return rows.sort((x, y) => {
    const a = get(x), b = get(y);
    if (a === null && b === null) return y.reward - x.reward || y.total - x.total;
    if (a === null) return 1; // no value: always at the bottom
    if (b === null) return -1;
    if (a !== b) return (a < b ? -1 : 1) * dir;
    return key === 'status' ? sub(x) - sub(y) : y.reward - x.reward || y.total - x.total;
  });
}

// Due for a status read: never read, out of hospital/jail by its timer since the last read, or older
// than `fresh` (hospital/jail with time left: at least BM_OTHER_FRESH, little changes until then).
function bmStale(p, now, fresh) {
  if (!p || !p.at) return true;
  const s = p.status || {};
  const timed = s.state === 'Hospital' || s.state === 'Jail';
  if (timed && s.until && s.until + BM_TIMER_GRACE <= now && p.at < s.until + BM_TIMER_GRACE) return true;
  return now - p.at >= (timed && s.until > now ? Math.max(fresh, BM_OTHER_FRESH) : fresh);
}
// Whom to read next (0: nobody). Only players the filters let through: rows you asked for; the top rows
// you see (focus) when due; eligible never read (biggest single bounty first); maybe never read; then eligible,
// then maybe, oldest first. eligible null: the list isn't filtered yet, so only asked ones.
// pick: how many of the best to choose from at random (linked devices then rarely read the same player).
function bmNext({ list, people, asked = [], focus = [], eligible = null, maybe = new Set(), now = Date.now(), pick = 1 }) {
  const on = new Set(list.map(b => b.id));
  for (const id of asked) if (on.has(id)) return id;
  if (!eligible) return 0;
  const any = a => (a.length ? a[Math.floor(Math.random() * Math.min(pick, a.length))] : 0);
  const fNew = focus.filter(id => on.has(id) && !people[id]);
  if (fNew.length) return any(fNew);
  const fDue = focus.filter(id => on.has(id) && bmStale(people[id], now, BM_FOCUS_FRESH)).sort((a, b) => people[a].at - people[b].at);
  if (fDue.length) return any(fDue);
  const total = new Map();
  for (const b of list) total.set(b.id, Math.max(total.get(b.id) || 0, b.reward)); // their biggest single bounty
  const ids = [...total.keys()];
  const yes = ids.filter(id => eligible.has(id)), mb = ids.filter(id => maybe.has(id) && !eligible.has(id));
  const unread = a => a.filter(id => !people[id]).sort((x, y) => total.get(y) - total.get(x));
  const at = id => (people[id] ? people[id].at : 0);
  const oldest = a => a.filter(id => bmStale(people[id], now, BM_OTHER_FRESH)).sort((x, y) => at(x) - at(y));
  for (const c of [() => unread(yes), () => unread(mb), () => oldest(yes), () => oldest(mb)]) { const ids = c(); if (ids.length) return any(ids); }
  return 0;
}

if (typeof module !== 'undefined') {
  module.exports = { BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace };
}
