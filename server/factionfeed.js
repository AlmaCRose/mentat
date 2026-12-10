'use strict';
// One read of our own faction for everything that needs it (the user's request, 2026-12-10): Torn's v2
// /faction takes several selections at once and counts it as one request (checked in Torn's key log
// 2026-12-10: "attacks,chain,members,wars" was one entry). Riders say what they read and when it's
// due; the hit queue's chain read (every 3-5 s while the board is in use) takes along whatever is due,
// and when the queue isn't reading, tick() reads the due ones together.
//
// Riders: { sel, due(now), take(d, now), fail(e, now) }. Every rider of a selection in an answer takes
// it, due or not (so the attack log read for one feeds all its users).

const DENIED_RETRY = 30 * 60e3;
const GATED = new Set(['attacks']); // needs a key with faction API access; the others are public
const OVERLAP = 360; // s read again before the newest attack's start (one started earlier may end later)

const fresh = now => `timestamp=${Math.floor(now / 1000)}`;

class FactionFeed {
  constructor({ api, log = () => {} }) {
    this.api = api;
    this.log = log;
    this.riders = [];
    this.busy = false;
    this.inFlight = new Set();
    this.denied = new Map(); // sel -> retry after
    this.newest = 0; // newest attack start seen (s)
    this.baseActive = () => false; // the hit queue is reading (it takes the riders along)
  }

  add(r) { this.riders.push(r); return r; }

  due(now) {
    const sels = new Set();
    for (const r of this.riders) {
      if (this.inFlight.has(r.sel) || (this.denied.get(r.sel) || 0) > now) continue;
      try { if (r.due(now)) sels.add(r.sel); } catch (e) { this.log('Faction feed:', e.message); }
    }
    return sels;
  }

  // One request: base (the caller's own selections) plus everything due. Resolves to the answer.
  async read(base, now = Date.now(), { priority = 2 } = {}) {
    const sels = new Set([...base, ...this.due(now)]);
    for (const s of [...sels]) if ((this.denied.get(s) || 0) > now) sels.delete(s);
    if (!sels.size) return null;
    const list = [...sels];
    const q = sels.has('attacks') ? `&limit=100&sort=DESC${this.newest ? `&from=${this.newest - OVERLAP}` : ''}` : '';
    for (const s of list) this.inFlight.add(s);
    let d;
    try {
      d = await this.api.request(`/v2/faction?selections=${list.join(',')}${q}&striptags=true&${fresh(now)}`, { soft: [6, 7, 16], priority });
    } catch (e) {
      for (const s of list) this.inFlight.delete(s);
      // A selection this key may not read takes the whole call down: drop it for a while and read the rest.
      const gated = list.filter(s => GATED.has(s));
      if (e.kind === 'soft' && gated.length && list.length > gated.length) {
        for (const s of gated) this.denied.set(s, Date.now() + DENIED_RETRY);
        this.log(`Faction feed: the server's key can't read ${gated.join(', ')} (needs faction API access); reading the rest.`);
        this.give(gated, null, e, Date.now());
        return this.read(base.filter(s => !GATED.has(s)), now, { priority });
      }
      this.give(list, null, e, Date.now());
      throw e;
    }
    for (const s of list) this.inFlight.delete(s);
    if (Array.isArray(d.attacks)) for (const a of d.attacks) if (a && a.started > this.newest) this.newest = a.started;
    this.give(list, d, null, Date.now());
    return d;
  }

  give(sels, d, err, now) {
    for (const r of this.riders) {
      if (!sels.includes(r.sel)) continue;
      try { if (d) r.take(d, now); else if (r.fail) r.fail(err, now); } catch (e) { this.log(`Faction feed (${r.sel}):`, e.stack || e.message); }
    }
  }

  // The due riders on their own, when the hit queue isn't reading (it would take them along).
  tick(now = Date.now()) {
    if (this.busy || !this.api.hasKey() || this.baseActive(now)) return;
    if (!this.due(now).size) return;
    this.busy = true;
    this.read([], now).catch(() => {}).finally(() => { this.busy = false; });
  }
}

module.exports = { FactionFeed, GATED };
