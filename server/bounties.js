'use strict';
// Shared bounty pool (the user's request, 2026-12-19: Bounty Hunter "can link into Mentat to save API
// calls"). Members' devices (Mentat's Bounties tab, the Bounty Hunter userscript) read Torn's bounty
// list and the targets' statuses with their OWN keys and send what they read here; every linked device
// pulls the pool, so each player's status is read once for everyone instead of once per member, and the
// list by whichever device finds it due first. This server reads nothing from Torn for it.
//
// Statuses are public profile data (where a player is, their life, last action, faction). A device
// only sends once its person has linked it (Bounty Hunter's "Link to Mentat", Mentat's "Share with
// Mentat" box). Members only: cat-only sessions never reach these routes (server.js).
//
// GET  bounties?since=<rev>  -> { rev, list?, listAt, nextAt, people: { id: record changed since rev } }
//      (list only when it changed since rev; rev 0 = everything)
// POST bounties { list?: { rows, at, nextAt }, people: { id: record } } -> { rev }
// Records are checked field by field (ui/bounty-math.js bmCleanPerson / bmCleanBounty); the newer
// reading of a player wins.

const path = require('path');
const { Store } = require('../src/main/store');
const { bmCleanPerson, bmCleanBounty } = require('../src/ui/bounty-math');

const MAX_ROWS = 3000;
const MAX_PEOPLE = 300;
const KEEP_MS = 2 * 86400e3; // players off the list
const fail = (status, message) => Object.assign(new Error(message), { status });

class BountyPool {
  constructor({ dataDir }) {
    // people: { id: record + rx (the rev it came in at) }
    this.db = new Store(path.join(dataDir, 'bounty-pool.json'), { rev: 1, list: [], listAt: 0, nextAt: 0, listRev: 0, people: {}, by: {} }, { debounceMs: 15000 });
  }

  get(since) {
    const d = this.db.data;
    since = Number.isInteger(since) && since >= 0 ? since : 0;
    if (since > d.rev) since = 0; // the pool was reset: everything
    const people = {};
    for (const [id, p] of Object.entries(d.people)) if (p.rx > since) { const { rx, ...r } = p; people[id] = r; }
    const out = { rev: d.rev, listAt: d.listAt, nextAt: d.nextAt, people };
    if (d.listRev > since) out.list = d.list;
    return out;
  }

  post(pid, body) {
    if (!body || typeof body !== 'object') throw fail(400, 'Nothing sent.');
    const d = this.db.data;
    const now = Date.now();
    let changed = false;
    const l = body.list;
    if (l && typeof l === 'object' && Array.isArray(l.rows)) {
      if (l.rows.length > MAX_ROWS) throw fail(400, 'Too many bounties.');
      const at = Number(l.at);
      if (Number.isFinite(at) && at > d.listAt && at <= now + 60e3) {
        const rows = l.rows.map(bmCleanBounty).filter(Boolean);
        const nextAt = Math.min(Math.max(Number(l.nextAt) || 0, at + 60e3), at + 10 * 60e3);
        Object.assign(d, { list: rows, listAt: at, nextAt, listRev: d.rev + 1 });
        changed = true;
        const on = new Set(rows.map(b => String(b.id)));
        for (const [id, p] of Object.entries(d.people)) if (!on.has(id) && now - p.at > KEEP_MS) delete d.people[id];
      }
    }
    const people = body.people && typeof body.people === 'object' ? Object.entries(body.people) : [];
    if (people.length > MAX_PEOPLE) throw fail(400, 'Too many players at once.');
    let n = 0;
    for (const [id, x] of people) {
      if (!/^\d{1,10}$/.test(id)) continue;
      const r = bmCleanPerson(x, now);
      if (!r || (d.people[id] && d.people[id].at >= r.at)) continue;
      d.people[id] = { ...r, rx: d.rev + 1 };
      n++;
    }
    if (n || changed) {
      d.rev++;
      d.by[pid] = { at: now, n: ((d.by[pid] || {}).n || 0) + n };
      this.db.save();
    }
    return { rev: d.rev, took: n };
  }

  flush() { this.db.flush(); }
}

module.exports = { BountyPool };
