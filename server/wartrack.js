'use strict';
// Chain Details records (Leadership → Chain Details, was Dibs/Queue Tracker; the user's request, 2026-12-04): what the
// leadership tool needs to judge dibs etiquette that Torn doesn't keep.
//   dibs:     every dib (claims.js keeps only the current ones, in memory): target, who, when it
//             started and ended, and whether the hit queue gave it. Read from the live claims once a
//             second, so a dib that lasted under a second could be missed.
//   status:   each enemy member's online status (Online / Idle / Offline from Torn's last_action)
//             whenever it changes, from the server's own enemy member checks (war.js, every ~30 s
//             in a war, faster when the war board is open). `coverage` says when those checks ran,
//             so a hit at a time nobody was checking is "unknown", not "offline".
//   queue:    the hit queue whenever it changes (hitqueue.js keeps only the live one): whether it's
//             enforced (Queue mode, not Hit at will) and who's in it, in order. The tracker flags
//             chain hits made out of turn while it was enforced (the user's request, 2026-12-04).
// The rule the tracker checks (the user's, 2026-12-04): hit the player you dibbed; don't hit
// someone else's dib or an offline player without a dib; online players are fair game for anyone
// (encouraged), dibs or not. The judging happens on the leader's device (ui/tracker-math.js) with
// the war's attacks read with their own key. Kept in wartrack.json, 60 days.

const path = require('path');
const { Store } = require('../src/main/store');

const KEEP = 60 * 86400e3;
const GAP = 3 * 60e3;          // checks further apart than this break the coverage
const MAX_DIBS = 50000;
const CODE = { Online: 'O', Idle: 'I', Offline: 'F' };

class WarTrack {
  constructor({ dataDir }) {
    this.db = new Store(path.join(dataDir, 'wartrack.json'), { since: 0, dibs: [], status: {}, coverage: {}, queue: [] }, { debounceMs: 30000 });
    if (!this.db.data.since) this.db.set('since', Date.now());
    this.open = new Map(); // `${target}:${by}:${from}` -> dib record (still running)
    for (const d of this.db.data.dibs) if (!d.to) this.open.set(`${d.t}:${d.by}:${d.from}`, d);
  }

  // The live dibs (claims.byTarget) compared with what's recorded: new ones start, gone ones end.
  syncDibs(claims, now = Date.now()) {
    const live = new Map();
    for (const [target, list] of claims.byTarget) for (const c of list) live.set(`${target}:${c.by}:${c.at}`, { target, c });
    let changed = false;
    for (const [k, { target, c }] of live) {
      const rec = this.open.get(k);
      if (!rec) {
        const d = { t: Number(target), by: c.by, n: String(c.name || '').slice(0, 40), from: c.at, to: 0, q: !!c.q };
        this.db.data.dibs.push(d);
        this.open.set(k, d);
        changed = true;
      } else if (c.q && !rec.q) { rec.q = true; changed = true; }
    }
    for (const [k, d] of this.open) {
      if (live.has(k)) continue;
      d.to = now;
      this.open.delete(k);
      changed = true;
    }
    if (changed) {
      if (this.db.data.dibs.length > MAX_DIBS) this.db.data.dibs.splice(0, this.db.data.dibs.length - MAX_DIBS);
      this.db.save();
    }
  }

  // The live queue (hitqueue.js view()): kept when the mode or the order of people changes.
  // Each record: [ms, 'queue'|'will', [[player id, name], …] in queue order].
  noteQueue(view, now = Date.now()) {
    const mode = view.mode === 'will' ? 'will' : 'queue';
    const people = (view.entries || []).map(e => [e.by, String(e.name || '').slice(0, 40)]);
    const log = this.db.data.queue || (this.db.data.queue = []);
    const last = log[log.length - 1];
    const sig = JSON.stringify([mode, people.map(p => p[0])]);
    if (last && JSON.stringify([last[1], last[2].map(p => p[0])]) === sig) return;
    log.push([now, mode, people]);
    if (log.length > 50000) log.splice(0, log.length - 50000);
    this.db.save();
  }

  // One check of a faction's members (the enemy's): status changes and when checks ran.
  noteMembers(factionId, members, now = Date.now()) {
    const st = this.db.data.status;
    for (const m of members || []) {
      if (!m || !m.id) continue;
      const code = CODE[m.last] || 'F';
      const list = st[m.id] || (st[m.id] = []);
      const last = list[list.length - 1];
      if (!last || last[1] !== code) list.push([now, code]);
    }
    const cov = this.db.data.coverage[factionId] || (this.db.data.coverage[factionId] = []);
    const c = cov[cov.length - 1];
    if (c && now - c[1] <= GAP) c[1] = now; else cov.push([now, now]);
    this.db.save();
  }

  // Everything that touches [from, to] (ms), for the tracker.
  view(from, to) {
    const dibs = this.db.data.dibs.filter(d => d.from <= to && (d.to || Infinity) >= from); // a running dib overlaps anything after its start
    const status = {};
    for (const [id, list] of Object.entries(this.db.data.status)) {
      // The last change before the window too: that's their status when it starts.
      let i = list.findIndex(p => p[0] >= from);
      if (i < 0) i = list.length;
      const part = list.slice(Math.max(0, i - 1)).filter(p => p[0] <= to);
      if (part.length) status[id] = part;
    }
    const coverage = {};
    for (const [fid, cov] of Object.entries(this.db.data.coverage)) {
      const part = cov.filter(c => c[1] >= from && c[0] <= to);
      if (part.length) coverage[fid] = part;
    }
    // The queue from its last change before the window to the window's end.
    const ql = this.db.data.queue || [];
    let qi = ql.findIndex(q => q[0] >= from);
    if (qi < 0) qi = ql.length;
    const queueLog = ql.slice(Math.max(0, qi - 1)).filter(q => q[0] <= to);
    return { since: this.db.data.since, dibs, status, coverage, queueLog };
  }

  prune(now = Date.now()) {
    const cut = now - KEEP;
    const d = this.db.data;
    d.dibs = d.dibs.filter(x => (x.to || now) >= cut);
    for (const [id, list] of Object.entries(d.status)) {
      const keep = list.filter(p => p[0] >= cut);
      if (keep.length) d.status[id] = keep; else delete d.status[id];
    }
    if (d.queue) { const keepQ = d.queue.filter(q => q[0] >= cut); d.queue = keepQ.length ? keepQ : d.queue.slice(-1); }
    for (const [fid, cov] of Object.entries(d.coverage)) {
      const keep = cov.filter(c => c[1] >= cut);
      if (keep.length) d.coverage[fid] = keep; else delete d.coverage[fid];
    }
    this.db.save();
  }

  // Names changed on Torn (the user's report, 2026-12-04: an old name stayed after a name change):
  // nameOf(pid) gives a player's current name ('' = unknown); stored names that differ are updated.
  // The history keeps what happened, but under people's current names.
  syncNames(nameOf) {
    let n = 0;
    for (const d of this.db.data.dibs) { const name = nameOf(d.by); if (name && d.n !== name) { d.n = name; n++; } }
    for (const q of this.db.data.queue || []) for (const p of q[2]) { const name = nameOf(p[0]); if (name && p[1] !== name) { p[1] = name; n++; } }
    if (n) this.db.save();
    return n;
  }

  flush() { this.db.flush(); }
}

module.exports = { WarTrack };
