'use strict';
// War claims, also called dibs (the user's request, 2026-11-21): who is going for which enemy,
// from the War tab's Claim button and the war board's Dibs button. Shared with everyone signed in
// to this server. Kept in memory only: a restart clears them, which is fine for something this short.
//
// One dib per person at a time (the user's rule, 2026-11-22): claiming someone new moves your dib.
// One dib per enemy too (the user's rule, 2026-12-09): dibbing a player someone else has dibs on is
// refused, and so is queuing them (server.js war/queue). Chain leads and subleads can clear anyone's
// dibs on a player (clear).
// A dib ends when:
//   - its owner hits that player: read from the faction's attack log (/v2/faction/attacks, needs
//     a key with faction API access) every 15 s while there are dibs; on the server through the
//     faction feed (factionfeed.js, liveattacks.js), which calls fed();
//   - the server's own member checks see that player land in hospital (anyone's hit);
//   - its owner drops it, or after CLAIM_MS.
//
// Queuing applies dibs (the user's rule, 2026-11-26): see followQueue. Those dibs (q: true) don't
// run out while their queue entry is waiting.

const CLAIM_MS = 15 * 60e3;
const NEW_STAY_MS = 30e3; // a hospital release time this much later than last seen = hospitalised again
const MAX_TRACKED = 5000;
const ATTACKS_EVERY = 15e3;
const DENIED_RETRY = 6 * 3600e3;
// Attack results that count as hitting them (losses, stalemates, escapes, timeouts, assists and
// interrupted attacks don't).
const HIT_RESULTS = new Set(['Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Special', 'Bounty']);

class Claims {
  constructor({ api = null, log = () => {} } = {}) {
    this.api = api;
    this.log = log;
    this.byTarget = new Map(); // enemy id -> [{ by, name, at }] in claim order
    this.seen = new Map(); // player id -> { state, until } the server last saw ('Okay', 'Hospital'…)
    this.rev = 0;
    this.last = 0; // last attack log read
    this.busy = false;
    this.attackLog = ''; // '' not tried yet, 'ok', 'denied' (key without faction API access)
    this.deniedAt = 0;
    this.fromQueue = new Map(); // player id -> { target, entry }: the dib their queue entry gave them
    this.fedAt = 0; // the live attacks reading's last pass (then no reading of our own)
  }

  // Our members' attacks from the live attacks reading (liveattacks.js).
  fed(attacks, now = Date.now()) {
    this.fedAt = now;
    this.attackLog = 'ok';
    return this.byTarget.size ? this.hits(attacks) : 0;
  }

  prune(now) {
    for (const [t, list] of this.byTarget) {
      const keep = list.filter(c => c.q || now - c.at < CLAIM_MS);
      if (keep.length === list.length) continue;
      this.rev++;
      if (keep.length) this.byTarget.set(t, keep); else this.byTarget.delete(t);
    }
  }

  list(now = Date.now()) {
    this.prune(now);
    const claims = {};
    for (const [t, l] of this.byTarget) claims[t] = l.map(c => ({ by: c.by, name: c.name, at: c.at, ...(c.q ? { queued: true } : {}) }));
    // How a dib ends when its owner hits: 'attacks' (attack log) or 'hospital' (no log access).
    return { claims, rev: this.rev, now, expiresAfter: CLAIM_MS, perPlayer: 1, clearOn: this.attackLog === 'denied' ? 'hospital' : 'attacks' };
  }

  drop(pid, id) {
    const list = this.byTarget.get(id) || [];
    const rest = list.filter(c => c.by !== pid);
    if (rest.length === list.length) return false;
    if (rest.length) this.byTarget.set(id, rest); else this.byTarget.delete(id);
    this.rev++;
    return true;
  }

  // on = true: claim (claiming again keeps your place; claiming someone new moves your dib);
  // false: drop your claim.
  set(pid, name, target, on, now = Date.now()) {
    const id = Number(target);
    if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error('Which player?'), { status: 400 });
    this.prune(now);
    const list = this.byTarget.get(id) || [];
    const had = list.some(c => c.by === pid);
    if (on && !had) {
      const other = this.holder(id, pid);
      if (other) throw Object.assign(new Error(`${other.name} has dibs on that player${other.q ? ' (in the hit queue)' : ''}.`), { status: 409 });
      for (const t of [...this.byTarget.keys()]) if (t !== id) this.drop(pid, t);
      this.byTarget.set(id, [...(this.byTarget.get(id) || []), { by: pid, name: String(name || `#${pid}`).slice(0, 40), at: now }]);
      this.rev++;
    } else if (!on && had) this.drop(pid, id);
    return this.list(now);
  }

  // Someone other than pid with dibs on that player (null if nobody).
  holder(target, pid, now = Date.now()) {
    this.prune(now);
    return (this.byTarget.get(Number(target)) || []).find(c => c.by !== pid) || null;
  }

  // A chain lead or sublead taking all dibs off a player. A queue dib cleared this way isn't put
  // back for that entry (followQueue keeps it in fromQueue). Returns the list.
  clear(target, now = Date.now()) {
    const id = Number(target);
    if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error('Which player?'), { status: 400 });
    if (this.byTarget.delete(id)) this.rev++;
    return this.list(now);
  }

  // Queuing applies dibs (the user's rule, 2026-11-26): each person's next hit in the queue (their
  // first entry with a target, when that player is in the enemy faction) is dibbed for them, by
  // whoever put them in the queue. As with any dib, that moves a dib they had on someone else
  // (one each). It lasts while the entry waits and goes when the entry leaves the queue (hit,
  // left, skipped, removed) or its target changes. A queue dib that ends the usual way (their hit,
  // the player landing in hospital) or that they drop or move themselves isn't put back for that
  // same entry and target. Called after every queue change and on the server's tick.
  followQueue(entries, isEnemy, now = Date.now()) {
    const want = new Map(); // player id -> { target, name, entry }
    for (const e of entries || []) {
      if (e.target && !want.has(e.by) && isEnemy(e.target)) want.set(e.by, { target: e.target, name: e.name, entry: e.id });
    }
    let changed = false;
    for (const [pid, had] of this.fromQueue) {
      const w = want.get(pid);
      if (w && w.entry === had.entry && w.target === had.target) continue;
      this.fromQueue.delete(pid);
      if ((this.byTarget.get(had.target) || []).some(c => c.by === pid && c.q)) { this.drop(pid, had.target); changed = true; }
    }
    for (const [pid, w] of want) {
      if (this.fromQueue.has(pid)) continue;
      if (this.holder(w.target, pid, now)) continue; // someone else's dib: tried again later
      this.fromQueue.set(pid, { target: w.target, entry: w.entry });
      this.set(pid, w.name, w.target, true, now);
      const c = (this.byTarget.get(w.target) || []).find(x => x.by === pid);
      if (c && !c.q) { c.q = true; this.rev++; }
      changed = true;
    }
    return changed;
  }

  // Hit at will (the queue switched off): dibs the queue gave become ordinary dibs, running out
  // 15 minutes from now like any other. Switching the queue back on gives them again.
  releaseQueue(now = Date.now()) {
    let changed = false;
    for (const list of this.byTarget.values()) for (const c of list) if (c.q) { delete c.q; c.at = now; changed = true; }
    if (this.fromQueue.size) { this.fromQueue.clear(); changed = true; }
    if (changed) this.rev++;
    return changed;
  }

  // The server's own enemy member checks (war 'members' events): an enemy who goes into
  // hospital since the last check was hit, so their claims are done.
  // Every time a player goes into hospital, all dibs on them clear (the user's rule, 2026-11-26):
  // seen going in since the last check, or a new stay while still in (a release time that moved
  // later by more than NEW_STAY_MS: hit again after a quick revive or medical out, between checks).
  // A dib on someone already in hospital (waiting for them to come out) stays until their next stay.
  // Sources: the enemy faction's members (war.js, every 30 s in a war) and the hit queue's reads
  // of queued targets (hitqueue.js readTarget).
  observe(members) {
    for (const m of members || []) {
      if (!m || !m.id || !m.state) continue;
      const prev = this.seen.get(m.id);
      const until = Number(m.until) || 0;
      this.seen.set(m.id, { state: m.state, until });
      const newStay = m.state === 'Hospital' && prev && (prev.state !== 'Hospital' || (until && prev.until && until > prev.until + NEW_STAY_MS));
      if (newStay && this.byTarget.has(m.id)) {
        this.byTarget.delete(m.id);
        this.rev++;
      }
    }
    if (this.seen.size > MAX_TRACKED) this.seen.clear();
  }

  // Attacks from the faction's log: a dib ends when its owner hits that player after dibbing.
  hits(attacks) {
    let n = 0;
    for (const a of attacks || []) {
      if (!a || !a.attacker || !a.defender || !HIT_RESULTS.has(a.result)) continue;
      const list = this.byTarget.get(a.defender.id);
      const mine = list && list.find(c => c.by === a.attacker.id);
      if (mine && (a.ended || a.started || 0) * 1000 >= mine.at - 5e3 && this.drop(a.attacker.id, a.defender.id)) n++;
    }
    return n;
  }

  // Names changed on Torn (the user's report, 2026-12-04: an old name stayed after a name change):
  // nameOf(pid) gives a player's current name ('' = unknown); stored names that differ are updated.
  syncNames(nameOf) {
    let n = 0;
    for (const list of this.byTarget.values()) for (const c of list) { const name = nameOf(c.by); if (name && c.name !== name) { c.name = name; n++; } }
    if (n) this.rev++;
    return n;
  }

  tick(now = Date.now()) {
    if (this.feedOwns) return; // the server's faction feed reads the attack log and calls fed()
    if (!this.api || !this.api.hasKey() || this.busy || !this.byTarget.size) return;
    if (this.attackLog === 'denied' && now - this.deniedAt < DENIED_RETRY) return;
    if (now - this.last < ATTACKS_EVERY || now - this.fedAt < ATTACKS_EVERY) return;
    this.last = now;
    this.busy = true;
    let oldest = now;
    for (const l of this.byTarget.values()) for (const c of l) oldest = Math.min(oldest, c.at);
    const from = Math.floor((oldest - 10e3) / 1000);
    this.api.request(`/v2/faction/attacks?filters=outgoing&limit=100&sort=DESC&from=${from}&timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7, 16], priority: 3 })
      .then(d => { this.attackLog = 'ok'; this.hits(d.attacks); })
      .catch(e => {
        if (e.kind === 'soft') {
          if (this.attackLog !== 'denied') this.log("Dibs: the server's key can't read the faction attack log, so dibs end when the player lands in hospital.");
          this.attackLog = 'denied';
          this.deniedAt = Date.now();
        }
      })
      .finally(() => { this.busy = false; });
  }
}

module.exports = { Claims, CLAIM_MS, HIT_RESULTS };
