'use strict';
// Racing tab (the user's request, 2026-12-12): your garage against the community's best build per
// track, the build order, a full parts list for any build, and your race history (ui/racing.js,
// ui/racing-math.js). Reads with your own key, only while the tab is open:
//   - /v2/racing?selections=cars,carupgrades,tracks (public): once a week.
//   - /v2/user?selections=enlistedcars,races,racingrecords,personalstats,icons&cat=racing: one
//     request, at most once a minute (every minute while you're in a race and the tab is on show).
//   - Torn lists your race only once it's finished. While you wait for one, your Racing icon has its
//     start time, and /v2/racing/races?from=T&to=T (public, 1–2 requests) finds it: once a minute
//     while you're waiting, kept (as running) once it starts. Same rule as rcPickRace in
//     ui/racing-math.js (the userscript's copy); this file can't load the page's scripts.
// Finished races are kept on this device (racing.json, up to KEEP_RACES), so the history grows past
// the 100 a request returns; the first load goes back up to BACKFILL pages.

const { Store } = require('../store');

const STATIC_EVERY = 7 * 86400e3;
const ME_EVERY = 60e3;
const KEEP_RACES = 1000;
const BACKFILL = 5;
const PRIORITY = 7;

class RacingFeature {
  constructor({ api, user, dataDir }) {
    this.api = api;
    this.user = user;
    this.db = new Store(`${dataDir}/racing.json`, { static: null, races: {}, backfilled: false, me: null }, { debounceMs: 3000 });
    this.busy = null;
    this.waitRace = null; // { start, race, cat }: the race your Racing icon is waiting for
  }

  meId() { return (this.user && this.user.state && this.user.state.data && this.user.state.data.me && this.user.state.data.me.id) || 0; }

  async loadStatic(force) {
    const s = this.db.data.static;
    if (s && !force && Date.now() - s.at < STATIC_EVERY) return s;
    const d = await this.api.request('/v2/racing?selections=cars,carupgrades,tracks', { priority: PRIORITY });
    const out = { at: Date.now(), cars: d.cars || [], carupgrades: d.carupgrades || [], tracks: d.tracks || [] };
    this.db.data.static = out;
    this.db.save();
    return out;
  }

  keep(races) {
    const all = this.db.data.races;
    for (const r of races || []) if (r && r.id && r.status === 'finished') all[r.id] = r;
    const ids = Object.keys(all);
    if (ids.length > KEEP_RACES) {
      ids.sort((a, b) => all[b].schedule.start - all[a].schedule.start);
      for (const id of ids.slice(KEEP_RACES)) delete all[id];
    }
  }

  async loadMe(force) {
    const m = this.db.data.me;
    if (m && !force && Date.now() - m.at < ME_EVERY) return m;
    const base = '/v2/user?selections=enlistedcars,races,racingrecords,personalstats&cat=racing&limit=100&sort=DESC';
    let d;
    try { d = await this.api.request(base.replace('personalstats', 'personalstats,icons'), { priority: PRIORITY, soft: [16] }); } catch (e) {
      if (!e || e.code !== 16) throw e;
      d = await this.api.request(base, { priority: PRIORITY }); // a key that can't read icons
    }
    const races = d.races || [];
    this.keep(races);
    // The first time: older races, a page at a time, while pages come back full.
    if (!this.db.data.backfilled) {
      let page = races, n = 1;
      while (page.length >= 100 && n < BACKFILL) {
        const oldest = Math.min(...page.map(r => r.schedule.start));
        const p = await this.api.request(`/v2/user/races?limit=100&sort=DESC&to=${oldest - 1}`, { priority: PRIORITY });
        page = p.races || [];
        this.keep(page);
        n++;
      }
      this.db.data.backfilled = true;
    }
    const ps = (d.personalstats && d.personalstats.racing) || {};
    const out = {
      at: Date.now(),
      cars: d.enlistedcars || [],
      records: d.racingrecords || [],
      stats: { skill: ps.skill || 0, points: ps.points || 0, entered: (ps.races && ps.races.entered) || 0, won: (ps.races && ps.races.won) || 0 },
      // Races you're in now (joined, not finished): not kept, always from this read.
      current: races.filter(r => r.status === 'open' || r.status === 'in_progress'),
    };
    if (!out.current.length) out.current = await this.iconRace(d.icons);
    this.db.data.me = out;
    this.db.save();
    return out;
  }

  // The race your Racing icon says you're in, when Torn's own list doesn't have it yet.
  async iconRace(icons) {
    const icon = (Array.isArray(icons) ? icons : []).find(i => i && i.id === 17);
    if (!icon) { this.waitRace = null; return []; }
    const w = this.waitRace;
    if (!/wait/i.test(String(icon.description || ''))) return w && w.race ? [Object.assign({}, w.race, { status: 'in_progress' })] : []; // racing: the one found while waiting
    const start = Number(icon.until) || 0;
    if (!start) return [];
    const cats = w && w.start === start && w.cat === 'custom' ? ['custom', 'official'] : ['official', 'custom'];
    for (const cat of cats) {
      const r = await this.api.request(`/v2/racing/races?cat=${cat}&from=${start}&to=${start}&limit=100`, { priority: PRIORITY });
      const c = (r.races || []).filter(x => x && x.schedule && x.schedule.start === start && x.status !== 'finished');
      if (c.length && c.every(x => x.track_id === c[0].track_id && x.laps === c[0].laps)) { this.waitRace = { start, race: c[0], cat }; return [c[0]]; }
      if (c.length) break; // two different races that second: can't tell which
    }
    this.waitRace = null;
    return [];
  }

  // Everything the tab shows. force = the Refresh button.
  async data(force = false) {
    if (!this.api.hasKey()) throw new Error('Add your Torn API key in Settings first.');
    if (this.busy) return this.busy;
    this.busy = (async () => {
      try {
        const st = await this.loadStatic(false);
        const me = await this.loadMe(force);
        const races = Object.values(this.db.data.races).sort((a, b) => b.schedule.start - a.schedule.start);
        return { static: st, me, races, meId: this.meId() };
      } finally { this.busy = null; }
    })();
    return this.busy;
  }

  flush() { this.db.flush(); }
}

module.exports = { RacingFeature };
