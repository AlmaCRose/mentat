'use strict';
// Med deals (the user's request, 2026-12-06): any member can flag an enemy as med-dealt with
// them (the small M button on the war board's Enemy tab). The board shows the enemy with a blue
// border and who the deal is with. The member who set it can take it off; chain leads and admins
// can clear anyone's. Deals belong to a ranked war: when another war comes up they're dropped.

const path = require('path');
const { Store } = require('../src/main/store');

const fail = (status, message) => Object.assign(new Error(message), { status });

class MedDeals {
  constructor({ dataDir }) {
    // { war: ranked war id (0 = none), deals: { targetId: { by, name, at } } }
    this.db = new Store(path.join(dataDir, 'meddeals.json'), { war: 0, deals: {} }, { debounceMs: 5000 });
    this.rev = 0;
  }

  // A new ranked war (another id): the last war's deals go.
  forWar(warId) {
    const id = Number(warId) || 0;
    if (!id || this.db.data.war === id) return;
    const had = Object.keys(this.db.data.deals).length;
    this.db.data.war = id;
    this.db.data.deals = {};
    this.db.save();
    if (had) this.rev++;
  }

  // on: set the deal as the signed-in member's (refused when someone else has it); off: take it
  // off (their own, or anyone's for chain leads and admins).
  set(pid, name, target, on, canClearAny, now = Date.now()) {
    const t = Math.round(Number(target));
    if (!Number.isInteger(t) || t <= 0 || t > 1e10) throw fail(400, 'Which player?');
    const d = this.db.data.deals[t];
    if (on) {
      if (d && d.by !== pid) throw fail(409, `${d.name} already has a med deal with them. A chain lead or admin can clear it.`);
      this.db.data.deals[t] = { by: pid, name: String(name || `#${pid}`).slice(0, 40), at: d ? d.at : now };
    } else {
      if (!d) return this.list();
      if (d.by !== pid && !canClearAny) throw fail(403, `Only ${d.name}, chain leads and admins can clear this med deal.`);
      delete this.db.data.deals[t];
    }
    this.db.save();
    this.rev++;
    return this.list();
  }

  list() { return { deals: this.db.data.deals, rev: this.rev }; }

  // Names changed on Torn: see energy.js syncNames.
  syncNames(nameOf) {
    let n = 0;
    for (const d of Object.values(this.db.data.deals)) { const name = nameOf(d.by); if (name && d.name !== name) { d.name = name; n++; } }
    if (n) { this.db.save(); this.rev++; }
    return n;
  }

  flush() { try { this.db.flush(); } catch (e) { /* next time */ } }
}

module.exports = { MedDeals };
