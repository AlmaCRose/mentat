'use strict';
// OC manager (the user's request, 2026-12-15): an overview of the faction's organized crimes for
// leadership and the players an admin made OC managers (Leadership → Access). Flags members below
// the success-chance threshold, members missing their slot's item, and members not in an OC.
//
// The server reads the OCs with its own key (faction API access), so OC managers don't need faction
// API access themselves. Fields from Torn's openapi.json (checked 2026-12-15):
//   /v2/faction/crimes?cat=available   Recruiting + Planning crimes; each slot: position_info.label,
//     user {id, name, joined_at, progress} or null, checkpoint_pass_rate (the joined member's CPR),
//     item_requirement {id, is_reusable, is_available} or null ("is_available": the member has it)
//   /v2/faction/crimes?cat=completed   Successful + Failure, newest executed_at first; cat=expired too
//     (the history: who joined when (slot user joined_at), level, outcome)
//   /v2/faction/members                is_in_oc ("currently participating in an organized crime")
//   /v2/torn/organizedcrimes           every OC's name and level (difficulty), once a day: the settings' lists
// Read when someone has the page open (at most once a minute); the completed list once an hour.
// Kept in oc.json: OC managers, the thresholds, excused members, each member's last OC.

const path = require('path');
const { Store } = require('../src/main/store');
const { parseTrip, COUNTRY_BY_NAME } = require('../src/main/features/war');

const FRESH = 60e3;
const HISTORY_EVERY = 60 * 60e3;
const HISTORY_DAYS = 60; // read back this far the first time
const KEEP_DAYS = 90;
const PAST_V = 2;
const CATALOG_EVERY = 86400e3;
// When someone away can be back in Torn (the user, 2026-12-15: a level 1 OC didn't fire because a
// member was in China; flag OCs that will fire late). Hospital and jail: Torn's own release time.
// Abroad: one private island airstrip flight home (the user's basis). Flying: the flight's length
// by plane (light aircraft = airstrip, private jet = WLT, airliner = Business..Standard; flight
// minutes from the Torn wiki, in travel.js), from the take-off the server saw (members read a
// minute or less apart) or, unseen, from any time up to now; a travel book can cut it by a
// quarter; flying out adds the airstrip flight home. earliest/latest are ms times.
const PLANE_METHODS = { light_aircraft: [1], private_jet: [2], airliner: [3, 0] };
const SEEN_GAP = 10 * 60e3;
function awayOf(m, trip, now) {
  if (['Hospital', 'Jail', 'Federal'].includes(m.state)) return m.until > now ? { kind: m.state.toLowerCase(), earliest: m.until, latest: m.until } : null;
  if (m.state === 'Abroad') {
    const c = COUNTRY_BY_NAME.get(String(m.description || '').replace(/^In\s+/i, '').trim().toLowerCase());
    if (!c) return { kind: 'abroad', country: '', earliest: now, latest: null };
    const t = now + c.times[1] * 60e3;
    return { kind: 'abroad', country: c.name, earliest: t, latest: t };
  }
  if (m.state === 'Traveling') {
    const p = parseTrip(m.description);
    if (!p || !p.country) return { kind: 'flying', country: '', earliest: now, latest: null };
    const ts = (PLANE_METHODS[m.plane] || [0, 1, 2, 3]).map(i => p.country.times[i] * 60e3);
    const lo = Math.min(...ts) * 0.75 * 0.97, hi = Math.max(...ts) * 1.03;
    const seen = trip && trip.departLo;
    let land0 = seen ? trip.departLo + lo : now;
    let land1 = (seen ? trip.departHi : now) + hi;
    land0 = Math.max(land0, now);
    land1 = Math.max(land1, land0);
    const home = p.back ? 0 : p.country.times[1] * 60e3;
    return { kind: p.back ? 'flyingBack' : 'flyingOut', country: p.country.name, earliest: land0 + home, latest: land1 + home, seen: !!seen };
  }
  return null;
}

const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const pct = v => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : null; };

// One crime from the API, as the page uses it.
function compactCrime(c) {
  return {
    id: c.id, name: str(c.name, 60), difficulty: c.difficulty || 0, status: c.status || '',
    createdAt: (c.created_at || 0) * 1000, planningAt: (c.planning_at || 0) * 1000,
    readyAt: (c.ready_at || 0) * 1000, expiredAt: (c.expired_at || 0) * 1000,
    slots: (c.slots || []).map(s => {
      const u = s.user;
      const it = s.item_requirement;
      return {
        pos: (s.position_info && s.position_info.label) || s.position || '',
        user: u ? { id: u.id, name: str(u.name, 40), joinedAt: (u.joined_at || 0) * 1000, progress: Number(u.progress) || 0 } : null,
        cpr: u ? (Number.isFinite(s.checkpoint_pass_rate) ? s.checkpoint_pass_rate : null) : null,
        item: it ? { id: it.id, reusable: !!it.is_reusable, have: !!it.is_available } : null,
      };
    }),
  };
}

function compactMember(m) {
  const st = m.status || {};
  const la = m.last_action || {};
  return {
    id: m.id, name: m.name || `#${m.id}`, position: m.position || '', level: m.level || 0, days: m.days_in_faction || 0,
    inOc: !!m.is_in_oc, state: st.state || '', description: st.description || '', until: (st.until || 0) * 1000, plane: st.plane_image_type || '',
    last: la.status || 'Offline', lastAt: (la.timestamp || 0) * 1000,
  };
}

class OrganizedCrimes {
  constructor({ api, dataDir, log = () => {} }) {
    this.api = api;
    this.log = log;
    this.db = new Store(path.join(dataDir, 'oc.json'), {
      managers: [],                 // [{ id, name, addedBy, at }]
      settings: { minCpr: 70, perCrime: {}, ignoreLevels: [] },
      excused: {},                  // pid -> { by, at, note }
      lastOc: {},                   // pid -> { at, name, status }
      historyNewest: 0,             // newest executed_at (ms) read so far
      historyFrom: 0,               // last OCs are known from this time on
      expiredNewest: 0,             // newest expired_at (ms) read so far
      past: [],                     // [{ id, name, level, status, at, members: [[pid, joinedAt]] }] (90 days)
      pastV: 0,
      historyAt: 0,
      catalog: [],                  // [[name, level]] from /v2/torn/organizedcrimes
      catalogAt: 0,
    }, { debounceMs: 2000 });
    this.live = null;               // { crimes, members, at, error, denied }
    this.seen = new Map();          // pid -> { state, at }: the last status read (take-off times)
    this.trips = new Map();         // pid -> { desc, departLo, departHi }
    this.liveBusy = null;
    this.historyBusy = false;
  }

  // ---- OC managers (chosen by Mentat admins) ----
  managers() { return this.db.data.managers || []; }
  isManager(pid) { return !!pid && this.managers().some(m => m.id === Number(pid)); }

  addManager(id, name, by) {
    const pid = Math.floor(Number(id));
    if (!Number.isInteger(pid) || pid <= 0) throw fail(400, 'Who?');
    const list = this.managers();
    if (list.some(m => m.id === pid)) throw fail(400, `${name || `#${pid}`} is already an OC manager.`);
    if (list.length >= 30) throw fail(429, 'There are already 30 OC managers.');
    this.db.set('managers', [...list, { id: pid, name: str(name, 40), addedBy: str(by, 40), at: Date.now() }]);
    return this.managers();
  }

  removeManager(id) {
    this.db.set('managers', this.managers().filter(m => m.id !== Number(id)));
    return this.managers();
  }

  // ---- Thresholds and excused members (any OC manager or leader) ----
  settings() {
    const s = this.db.data.settings || {};
    // ignoreLevels: OC levels whose low success isn't flagged (the user, 2026-12-15: they ignore levels 1 and 2).
    return { minCpr: pct(s.minCpr) ?? 70, perCrime: s.perCrime || {}, ignoreLevels: Array.isArray(s.ignoreLevels) ? s.ignoreLevels : [] };
  }

  setSettings(body) {
    const minCpr = pct(body && body.minCpr);
    if (minCpr === null) throw fail(400, 'Give a success chance from 0 to 100.');
    const perCrime = {};
    for (const [name, v] of Object.entries((body && body.perCrime) || {}).slice(0, 60)) {
      const n = pct(v);
      if (name && n !== null && v !== '' && v !== null) perCrime[str(name, 60)] = n;
    }
    const ignoreLevels = [...new Set((Array.isArray(body && body.ignoreLevels) ? body.ignoreLevels : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 50))].sort((a, b) => a - b).slice(0, 50);
    this.db.set('settings', { minCpr, perCrime, ignoreLevels });
    return this.settings();
  }

  excuse(id, on, note, by) {
    const pid = Math.floor(Number(id));
    if (!Number.isInteger(pid) || pid <= 0) throw fail(400, 'Who?');
    const all = { ...(this.db.data.excused || {}) };
    if (on) all[pid] = { by: str(by, 40), at: Date.now(), note: str(note, 80) };
    else delete all[pid];
    this.db.set('excused', all);
    return all;
  }

  // Members' statuses, from any read of our members (this module's, or the war feature's): when someone
  // took off, if a read just before saw them on the ground.
  noteStatus(list, now = Date.now()) {
    for (const m of list || []) {
      if (!m || !m.id) continue;
      const prev = this.seen.get(m.id);
      if (m.state === 'Traveling') {
        const t = this.trips.get(m.id);
        if (!t || t.desc !== m.description) {
          const sawGround = prev && prev.state !== 'Traveling' && now - prev.at < SEEN_GAP;
          this.trips.set(m.id, { desc: m.description, departLo: sawGround ? prev.at : 0, departHi: now });
        }
      } else this.trips.delete(m.id);
      this.seen.set(m.id, { state: m.state, at: now });
    }
  }

  // ---- Reading Torn ----
  async readLive(now = Date.now()) {
    const crimes = [];
    let denied = false;
    let error = '';
    try {
      for (let page = 0; page < 3; page++) {
        const d = await this.api.request(`/v2/faction/crimes?cat=available&limit=100&offset=${page * 100}&timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7, 16], priority: 4 });
        const list = d.crimes || [];
        crimes.push(...list.map(compactCrime));
        if (list.length < 100) break;
      }
    } catch (e) {
      if (e.kind === 'soft') denied = true;
      else error = e.message || 'Torn API error';
    }
    let members = this.live ? this.live.members : [];
    try {
      const d = await this.api.request(`/v2/faction/members?striptags=true&timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7, 16], priority: 4 });
      members = (d.members || []).map(compactMember);
      this.noteStatus(members, now);
    } catch (e) {
      if (!error) error = e.message || 'Torn API error';
    }
    this.live = { crimes: denied || error ? (this.live ? this.live.crimes : []) : crimes, members, at: now, denied, error };
    return this.live;
  }

  // Past OCs: completed (Successful, Failure; newest executed_at first) and expired (newest expired_at
  // first), read back to the newest one already kept. Each keeps its level and who joined when, for
  // the history (OCs per member, time spent in one) and the shuffle suggestions (highest level done).
  async readHistory(now = Date.now()) {
    if (this.historyBusy) return;
    this.historyBusy = true;
    try {
      // Kept before 2026-12-15's history: only each member's last OC. Read it all again once.
      if (this.db.data.pastV !== PAST_V) { this.db.data.historyNewest = 0; this.db.data.expiredNewest = 0; this.db.data.past = []; this.db.data.historyFrom = 0; }
      const start = now - HISTORY_DAYS * 86400e3;
      const past = new Map((this.db.data.past || []).map(c => [c.id, c]));
      const last = { ...(this.db.data.lastOc || {}) };
      const read = async (cat, since, when) => {
        let newest = since;
        for (let page = 0; page < 10; page++) {
          const d = await this.api.request(`/v2/faction/crimes?cat=${cat}&limit=100&offset=${page * 100}`, { soft: [6, 7, 16], priority: 7 });
          const list = d.crimes || [];
          let older = false;
          for (const c of list) {
            const at = when(c) * 1000;
            if (!at) continue;
            if (at <= since) { older = true; continue; }
            newest = Math.max(newest, at);
            const members = (c.slots || []).filter(x => x.user && x.user.id).map(x => [x.user.id, (x.user.joined_at || 0) * 1000]);
            past.set(c.id, { id: c.id, name: str(c.name, 60), level: c.difficulty || 0, status: c.status || cat, at, members });
            if (cat === 'completed') for (const [id] of members) if (!last[id] || last[id].at < at) last[id] = { at, name: str(c.name, 60), status: c.status || '' };
          }
          if (older || list.length < 100) break;
        }
        return newest;
      };
      const doneFrom = this.db.data.historyNewest || start;
      const expFrom = this.db.data.expiredNewest || start;
      const newest = await read('completed', doneFrom, c => c.executed_at || c.ready_at || 0);
      const expNewest = await read('expired', expFrom, c => c.expired_at || 0);
      const keep = [...past.values()].filter(c => c.at >= now - KEEP_DAYS * 86400e3).sort((a, b) => b.at - a.at).slice(0, 5000);
      if (!this.db.data.historyFrom) this.db.set('historyFrom', doneFrom);
      this.db.set('past', keep);
      this.db.set('lastOc', last);
      this.db.set('historyNewest', newest);
      this.db.set('expiredNewest', expNewest);
      this.db.set('pastV', PAST_V);
      this.db.set('historyAt', now);
    } catch (e) {
      this.db.set('historyAt', now); // try again in an hour
      if (e.kind !== 'soft') this.log('OC history error:', e.message);
    } finally {
      this.historyBusy = false;
    }
  }

  // The OC history page: past OCs since historyFrom.
  history() {
    return { from: this.db.data.historyFrom || 0, at: this.db.data.historyAt || 0, crimes: this.db.data.past || [] };
  }

  // Torn's list of OCs (public): names and levels for the settings.
  async readCatalog(now = Date.now()) {
    this.db.set('catalogAt', now);
    try {
      const d = await this.api.request('/v2/torn/organizedcrimes', { soft: [6, 7, 16], priority: 8 });
      const list = (d.organizedcrimes || []).map(c => [str(c.name, 60), Number(c.difficulty) || 0]).filter(c => c[0]);
      if (list.length) this.db.set('catalog', list);
      // The items OC slots need, by id (slots[].required_item {id, name}): names for the OC userscript.
      const items = {};
      for (const c of d.organizedcrimes || []) for (const s of c.slots || []) if (s.required_item && s.required_item.id) items[s.required_item.id] = str(s.required_item.name, 60);
      if (Object.keys(items).length) this.db.set('items', items);
    } catch (e) {
      if (e.kind !== 'soft') this.log('OC list error:', e.message);
    }
  }

  tick(now = Date.now()) {
    // Hourly; at once for a store from before the full history (pastV), but not more than every 10 minutes.
    const since = now - (this.db.data.historyAt || 0);
    if (since >= HISTORY_EVERY || (this.db.data.pastV !== PAST_V && since >= 10 * 60e3)) this.readHistory(now).catch(() => {});
    if (now - (this.db.data.catalogAt || 0) >= CATALOG_EVERY || (!this.db.data.items && now - (this.db.data.catalogAt || 0) >= 10 * 60e3)) this.readCatalog(now).catch(() => {});
  }

  // What the OC manager page shows (fresh = read Torn again now).
  async view({ fresh = false, now = Date.now() } = {}) {
    if (fresh || !this.live || now - this.live.at >= FRESH) {
      if (!this.liveBusy) this.liveBusy = this.readLive(now).finally(() => { this.liveBusy = null; });
      await this.liveBusy;
    }
    const live = this.live || { crimes: [], members: [], at: 0 };
    const lastOc = this.db.data.lastOc || {};
    return {
      at: live.at, denied: !!live.denied, error: live.error || '',
      crimes: live.crimes,
      members: live.members.map(m => ({ ...m, lastOc: lastOc[m.id] || null, away: awayOf(m, this.trips.get(m.id), now) })),
      settings: this.settings(),
      catalog: this.db.data.catalog || [],
      items: this.db.data.items || {},
      excused: this.db.data.excused || {},
      historySince: this.db.data.historyFrom || 0,
      historyAt: this.db.data.historyAt || 0,
    };
  }

  syncNames(nameOf) {
    let n = 0;
    for (const m of this.managers()) { const name = nameOf(m.id); if (name && m.name !== name) { m.name = name; n++; } }
    if (n) this.db.save();
    return n;
  }

  flush() { this.db.flush(); }
}

module.exports = { OrganizedCrimes, compactCrime, compactMember, awayOf };
