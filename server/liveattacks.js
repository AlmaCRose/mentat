'use strict';
// Live attacks (the user's request, 2026-12-10): the faction's attacks, ours and against us, for the
// war board's Queue tab. Torn's API has no list of attacks still going on: /v2/faction/attacks (a key
// with faction API access) lists them once they've ended. Read through the faction feed
// (factionfeed.js): every 3 s while someone has the Queue tab open (the hit queue's chain read goes to
// every 3 s then and carries it), every 15 s while anyone has dibs, and with every chain read while a
// chain runs. Dibs (claims.js) and the hit queue use the same read.

const EVERY = 3e3; // the user's choice, 2026-12-10 (was 10 s)
const DIBS_EVERY = 15e3; // while anyone has dibs (their hit ends them)
const HELP_EVERY = 5e3; // while anyone is asking for help (their attack ending ends the request)
const HELP_MS = 5 * 60e3; // a request for help lasts this long at most
const WANT_MS = 45e3; // a board asks every 3 s; this long without one and the reading stops
const KEEP = 100;
const KEEP_MS = 6 * 3600e3;

const person = p => (p ? { id: p.id, name: p.name || '', lv: p.level || 0, f: p.faction ? p.faction.id : 0, fn: p.faction ? p.faction.name || '' : '' } : null);

class LiveAttacks {
  constructor({ log = () => {}, ownId = () => 0, onAttacks = () => {} } = {}) {
    this.log = log;
    this.ownId = ownId;
    this.onAttacks = onAttacks;
    this.list = []; // newest first
    this.rev = 1; // boards start with 0, so their first ask gets the list
    this.at = 0;
    this.wantedAt = 0;
    this.status = '';
    // Asking for help (the user's request, 2026-12-10): a member on an attack page asks the faction to
    // join their fight. One each; ends when the attack log shows their attack on that player ended,
    // when they cancel, or after 5 minutes.
    this.help = new Map(); // by -> { by, name, target, tname, at } // '' not read yet, 'ok', 'denied'
    this.deniedAt = 0;
  }

  want(now = Date.now()) { this.wantedAt = now; }
  wanted(now = Date.now()) { return now - this.wantedAt <= WANT_MS; }

  // The faction feed's rider for the attack log.
  rider(dibs = () => false) {
    return {
      sel: 'attacks',
      due: now => (now - this.wantedAt <= WANT_MS && now - this.at >= EVERY) || (dibs() && now - this.at >= DIBS_EVERY) || (this.helpList(now).length > 0 && now - this.at >= HELP_EVERY),
      take: (d, now) => { this.status = 'ok'; this.take((d && d.attacks) || [], now); },
      fail: (e, now) => {
        this.at = now;
        if (!e || e.kind !== 'soft') return;
        this.status = 'denied';
        this.deniedAt = now;
        this.rev++;
      },
    };
  }

  take(attacks, now = Date.now()) {
    const own = Number(this.ownId()) || 0;
    const have = new Map(this.list.map(a => [a.id, a]));
    let changed = false;
    for (const x of attacks) {
      if (!x || !x.id || !x.defender) continue;
      const a = {
        id: x.id, code: x.code || '', s: x.started || 0, e: x.ended || 0,
        a: person(x.attacker), d: person(x.defender), r: x.result || '',
        rg: Number(x.respect_gain) || 0, ch: Number(x.chain) || 0,
        st: !!x.is_stealthed, rw: !!x.is_ranked_war, raid: !!x.is_raid,
        ff: x.modifiers && Number.isFinite(Number(x.modifiers.fair_fight)) ? Number(x.modifiers.fair_fight) : null,
      };
      // Ours: our member attacked. Against us: one of ours was the defender.
      a.dir = own && a.a && a.a.f === own ? 'out' : own && a.d.f === own ? 'in' : '';
      const old = have.get(a.id);
      if (!old || old.e !== a.e || old.r !== a.r) { have.set(a.id, a); changed = true; }
    }
    this.at = now;
    if (changed) {
      const cut = now / 1000 - KEEP_MS / 1000;
      this.list = [...have.values()].filter(a => a.s >= cut).sort((p, q) => q.s - p.s || q.id - p.id).slice(0, KEEP);
      this.rev++;
    }
    // A request for help ends once that member's attack on that player has ended.
    for (const x of attacks) {
      const h = x && x.attacker && this.help.get(x.attacker.id);
      if (h && x.defender && x.defender.id === h.target && (x.ended || 0) * 1000 >= h.at - 60e3) this.help.delete(h.by);
    }
    try { this.onAttacks(attacks.filter(x => x && x.attacker && x.attacker.faction && x.attacker.faction.id === own), now); } catch (e) { this.log('Live attacks → dibs:', e.message); }
  }

  ask(by, name, target, tname = '', now = Date.now()) {
    target = Number(target);
    if (!Number.isInteger(target) || target <= 0 || target > 1e10) throw Object.assign(new Error('Which player?'), { status: 400 });
    this.help.set(by, { by, name: String(name || '').slice(0, 40), target, tname: String(tname || '').slice(0, 40), at: now });
  }
  cancel(by) { return this.help.delete(by); }
  helpList(now = Date.now()) {
    for (const [k, h] of this.help) if (now - h.at > HELP_MS) this.help.delete(k);
    return [...this.help.values()].sort((a, b) => b.at - a.at);
  }

  // For the board: the list only when it changed since the board's copy (rev).
  view(rev, now = Date.now()) {
    const reading = now - this.wantedAt <= WANT_MS;
    const out = { rev: this.rev, at: this.at, status: this.status, reading };
    if (Number(rev) !== this.rev) out.list = this.list.slice(0, 40);
    return out;
  }
}

module.exports = { LiveAttacks, EVERY };
