'use strict';
// Local price history, built from data the app already fetches (no extra requests):
// - Torn's market value for every tradable item, each time the item catalog refreshes
// - The lowest item-market listing, each time an item's listings are fetched
// - The cheapest bazaar price (Weav3r), every 2 hours for all items, and whenever one
//   item's bazaar listings are fetched
// - Per item and day, the median of that day's cheapest bazaar prices, kept 90 days: the "typical
//   price" (median of those days) that deals are measured against (the user, 2026-12-08)
// Stored in history.json and bazaar-history.json in the app's data folder.

const path = require('path');
const { Store } = require('./store');

const MV_KEEP = 90 * 86400 * 1000;
const LOW_KEEP = 30 * 86400 * 1000;
const LOW_MIN_GAP = 5 * 60 * 1000;
const LOW_MAX_SAMPLES = 3000;
const BAZ_KEEP = 14 * 86400 * 1000;
const BAZ_ALL_GAP = 2 * 3600 * 1000;
const BAZ_MAX_SAMPLES = 1500;
const DAY = 86400 * 1000;
const DAY_KEEP = 90 * DAY;
const TYP_MIN_DAYS = 5;   // fewer days than this: no typical price (Torn's market value is used)
// Not trusted beyond this factor of Torn's market value either way: items only troll-priced in bazaars
// (seen 2026-12-08: typical $86m vs value $109k) or with a few odd cheap days.
const TYP_MAX_FACTOR = 2;

const dayOf = t => Math.floor(t / DAY) * DAY;
function median(v) {
  if (!v.length) return 0;
  const s = v.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

class PriceHistory {
  constructor(dir) {
    this.store = new Store(path.join(dir, 'history.json'), { mv: {}, low: {} }, { debounceMs: 15000 });
    this.baz = new Store(path.join(dir, 'bazaar-history.json'), { baz: {}, day: {} }, { debounceMs: 10 * 60 * 1000 });
    // Daily values start from the bazaar readings already kept (up to 14 days back).
    if (!this.baz.data.day || !Object.keys(this.baz.data.day).length) this.buildDays();
  }

  // Per item and day: the median of that day's cheapest bazaar prices, from the raw readings.
  buildDays() {
    const day = (this.baz.data.day = {});
    for (const [id, s] of Object.entries(this.baz.data.baz || {})) {
      const by = new Map();
      for (const [t, v] of s) { if (!v) continue; const d = dayOf(t); if (!by.has(d)) by.set(d, []); by.get(d).push(v); }
      if (by.size) day[id] = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([d, v]) => [d, median(v)]);
    }
    this.baz.save();
  }

  // Recomputes the day of t and the day before for one item (readings can arrive late from sync).
  updateDay(id, t) {
    const s = this.baz.data.baz[id];
    if (!s || !s.length) return;
    const days = this.baz.data.day || (this.baz.data.day = {});
    const d = days[id] || (days[id] = []);
    for (const from of [dayOf(t) - DAY, dayOf(t)]) {
      const v = median(s.filter(p => p[0] >= from && p[0] < from + DAY && p[1] > 0).map(p => p[1]));
      if (!v) continue;
      const i = d.findIndex(p => p[0] === from);
      if (i >= 0) d[i] = [from, v];
      else { d.push([from, v]); d.sort((a, b) => a[0] - b[0]); }
    }
    while (d.length && t - d[0][0] > DAY_KEEP) d.shift();
  }

  // Typical price: the median of the daily values over the last 90 days; null with under TYP_MIN_DAYS
  // or more than TYP_MAX_FACTOR away from Torn's market value.
  typical(id, now = Date.now()) {
    const d = ((this.baz.data.day || {})[id] || []).filter(p => now - p[0] <= DAY_KEEP && p[1] > 0);
    if (d.length < TYP_MIN_DAYS) return null;
    const v = median(d.map(p => p[1]));
    const s = this.store.data.mv[id];
    const torn = s && s.length ? s[s.length - 1][1] : 0;
    if (torn && (v > torn * TYP_MAX_FACTOR || v * TYP_MAX_FACTOR < torn)) return null;
    return { v, days: d.length };
  }

  // Every item's typical price: id -> [price, days].
  typicalAll(now = Date.now()) {
    const out = {};
    for (const id of Object.keys(this.baz.data.day || {})) { const t = this.typical(id, now); if (t) out[id] = [t.v, t.days]; }
    return out;
  }

  // Cheapest bazaar price for every item (from the all-items summary).
  recordBazaar(items, t) {
    const baz = this.baz.data.baz;
    for (const [id, [lowest]] of Object.entries(items)) {
      if (!lowest) continue;
      const s = baz[id] || (baz[id] = []);
      const last = s[s.length - 1];
      if (last && t - last[0] < BAZ_ALL_GAP) continue;
      s.push([t, lowest]);
      while (s.length && (t - s[0][0] > BAZ_KEEP || s.length > BAZ_MAX_SAMPLES)) s.shift();
      this.updateDay(id, t);
    }
    this.baz.save();
  }

  // Cheapest bazaar price for one item (from a per-item fetch), at most every 5 minutes.
  recordBazaarOne(id, t, price) {
    if (!price) return;
    const baz = this.baz.data.baz;
    const s = baz[id] || (baz[id] = []);
    const last = s[s.length - 1];
    if (last && t - last[0] < LOW_MIN_GAP) { if (last[1] !== price) s[s.length - 1] = [t, price]; }
    else s.push([t, price]);
    while (s.length && (t - s[0][0] > BAZ_KEEP || s.length > BAZ_MAX_SAMPLES)) s.shift();
    this.updateDay(id, t);
    this.baz.save();
  }

  // items: id -> [name, type, marketValue, circulation, tradable]
  recordMarketValues(items, t) {
    const mv = this.store.data.mv;
    for (const [id, it] of Object.entries(items)) {
      if (!it[4] || !it[2]) continue;
      const series = mv[id] || (mv[id] = []);
      const last = series[series.length - 1];
      // Market values change about daily: keep a point when it changes, or every 12h.
      if (last && last[1] === it[2] && t - last[0] < 12 * 3600 * 1000) continue;
      series.push([t, it[2]]);
      while (series.length && t - series[0][0] > MV_KEEP) series.shift();
    }
    this.store.save();
  }

  recordLowest(id, t, price) {
    if (!price) return;
    const low = this.store.data.low;
    const series = low[id] || (low[id] = []);
    const last = series[series.length - 1];
    if (last && t - last[0] < LOW_MIN_GAP && last[1] === price) return;
    if (last && t - last[0] < LOW_MIN_GAP) series[series.length - 1] = [t, price];
    else series.push([t, price]);
    while (series.length && (t - series[0][0] > LOW_KEEP || series.length > LOW_MAX_SAMPLES)) series.shift();
    this.store.save();
  }

  item(id) {
    return { mv: this.store.data.mv[id] || [], low: this.store.data.low[id] || [], baz: this.baz.data.baz[id] || [], day: (this.baz.data.day || {})[id] || [], typical: this.typical(id) };
  }

  // Market value change over a period, as a fraction (0.05 = +5%). null if not enough history.
  mvChange(id, periodMs, now = Date.now()) {
    const s = this.store.data.mv[id];
    if (!s || s.length < 2) return null;
    const cur = s[s.length - 1][1];
    let base = null;
    for (const [t, v] of s) {
      if (now - t >= periodMs) base = v;
      else break;
    }
    if (base === null) return null;
    return base ? (cur - base) / base : null;
  }

  // Change summaries for many items at once (for tables).
  trends(ids, now = Date.now()) {
    const out = {};
    for (const id of ids) {
      const d1 = this.mvChange(id, 86400 * 1000, now);
      const d7 = this.mvChange(id, 7 * 86400 * 1000, now);
      if (d1 !== null || d7 !== null) out[id] = { d1, d7 };
    }
    return out;
  }

  flush() {
    this.store.flush();
    this.baz.flush();
  }
}

module.exports = { PriceHistory, TYP_MIN_DAYS };
