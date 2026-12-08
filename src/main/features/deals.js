'use strict';
// Deal alerts (Market → Deal finder → Alerts; the user's request, 2026-12-04): tell me when any
// item, one item, or every item in a category hits a deal threshold. A rule can use any of:
//   pct    the cheapest price is at least pct% under the item's value
//   price  the cheapest price is at or below $price
//   unit   value − price is at least $unit (gain on one unit)
//   total  the gain over every listing under value is at least $total (needs quantities:
//          item market listings, or bazaar listings from Weav3r, loaded for candidates)
//   hist   the price is in the cheapest hist% of the item's recorded prices over the last `days`
//          days (price history: bazaar lows for every item every 2 h, item market lows when fetched;
//          the Mentat server's copy when signed in to one)
// "Value" (rule.base): 'typ' = the typical price, the median of the daily cheapest bazaar prices over 90
// days (history.js; the user, 2026-12-08), else Torn's market value while an item has under 5 days of
// it; 'mv' = Torn's market value. Every threshold that is set must be met. Prices come from the chosen price source (item market,
// bazaars or both), like the watchlist. Synced as 'market.dealAlerts'; the Mentat Deal finder
// userscript (web/pda/mentat-deals.user.js) reads and edits the same rules and uses the same tests.
//
// Item market prices cost Torn requests, so they're only fetched for rules that ask (rule.market),
// and only for one item or one category (up to MARKET_CAP items), every rule.every minutes. Bazaar
// prices for every item come from Weav3r every 10 minutes (no Torn requests).
//
// An alert fires once per rule and item, again only if the price drops further; an item that stops
// qualifying for 30 minutes can alert again. What was alerted is kept on this device
// ('market.dealAlerted'), so restarting doesn't repeat alerts.

const { EventEmitter } = require('events');

const marketUrl = id => `https://www.torn.com/page.php?sid=ItemMarket#/market/view=search&itemID=${id}`;
const bazaarUrl = player => `https://www.torn.com/bazaar.php?userId=${player}#/`;

const SCOPES = ['any', 'item', 'type'];
// Percentiles a rule can use: the server sends cut-off prices for exactly these (deals/history).
const PERCENTILES = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50];
const DAYS = [3, 7, 14, 30];
const MARKET_CAP = 40;           // item market checks for at most this many items per rule
const EVAL_EVERY = 30e3;
const CLEAR_AFTER = 30 * 60e3;   // not qualifying this long: may alert again
const LIVE_FRESH = 30 * 60e3;    // item market prices older than this aren't used
const BZ_ASK_GAP = 10 * 60e3;    // bazaar listings for one item, at most this often
const MAX_RULES = 50;
const MAX_HITS = 60;

// Checks a rule from the UI or another device; returns a clean copy or throws.
function cleanRule(r, now = Date.now()) {
  if (!r || typeof r !== 'object') throw new Error('Not a rule');
  const n = (v, lo, hi) => { v = Number(v) || 0; return v < lo ? lo : v > hi ? hi : v; };
  const out = {
    id: typeof r.id === 'string' && /^[\w-]{1,24}$/.test(r.id) ? r.id : `d${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    on: r.on !== false,
    name: String(r.name || '').slice(0, 60),
    scope: SCOPES.includes(r.scope) ? r.scope : 'any',
    item: Math.floor(n(r.item, 0, 1e7)),
    type: String(r.type || '').slice(0, 40),
    minValue: Math.floor(n(r.minValue, 0, 1e13)),
    pct: n(r.pct, 0, 100),
    price: Math.floor(n(r.price, 0, 1e13)),
    unit: Math.floor(n(r.unit, 0, 1e13)),
    total: Math.floor(n(r.total, 0, 1e14)),
    hist: PERCENTILES.includes(Number(r.hist)) ? Number(r.hist) : 0,
    days: DAYS.includes(Number(r.days)) ? Number(r.days) : 14,
    market: !!r.market,
    every: Math.floor(n(r.every || 10, 2, 120)),
    urgent: !!r.urgent,
    base: r.base === 'mv' ? 'mv' : 'typ',
    createdAt: Number(r.createdAt) || now,
    updatedAt: now,
  };
  if (out.scope === 'item' && !out.item) throw new Error('Pick an item');
  if (out.scope === 'type' && !out.type) throw new Error('Pick a category');
  if (!(out.pct || out.price || out.unit || out.total || out.hist)) throw new Error('Set at least one threshold');
  if (out.scope !== 'item') out.item = 0;
  if (out.scope !== 'type') out.type = '';
  return out;
}

// Cut-off price for "the cheapest p% of these prices" (nearest rank): a price at or below it is in
// the cheapest p%. Same definition here, on the server (deals/history) and in the userscript.
function cutoff(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

// Recorded prices of one item for a price source over the last `days` days, sorted. Not enough
// history (under 8 readings, or under a day of them) gives null: the percentile test can't pass.
function histPrices(h, src, days, now = Date.now()) {
  const from = now - days * 86400e3;
  const pts = [...(src !== 'bazaar' ? h.low || [] : []), ...(src !== 'market' ? h.baz || [] : [])].filter(p => p[0] >= from && p[1] > 0);
  if (pts.length < 8) return null;
  let lo = Infinity, hi = 0;
  for (const p of pts) { if (p[0] < lo) lo = p[0]; if (p[0] > hi) hi = p[0]; }
  if (hi - lo < 86400e3) return null;
  return pts.map(p => p[1]).sort((a, b) => a - b);
}

// Does one item's current price meet the rule? d: { price, mv, total (null = unknown), cut (the
// rule's percentile cut-off, 0 = unknown) }. Returns true, false, or null (unknown yet: total gain
// without quantities, or a percentile without history).
function meets(r, d) {
  if (!d.price) return false;
  if (r.price && d.price > r.price) return false;
  if ((r.pct || r.unit || r.total) && !d.mv) return false;
  if (r.pct && (1 - d.price / d.mv) * 100 < r.pct) return false;
  if (r.unit && d.mv - d.price < r.unit) return false;
  if (r.hist) { if (!d.cut) return null; if (d.price > d.cut) return false; }
  if (r.total) { if (d.total === null || d.total === undefined) return null; if (d.total < r.total) return false; }
  return true;
}

// The value a rule measures against: [value, 'typ' | 'mv'] (typ: id -> [typical price, days]).
function valueFor(r, tornValue, typ) {
  if (r.base !== 'mv' && typ && typ[0]) return [typ[0], 'typ'];
  return [tornValue || 0, 'mv'];
}

// Short text of a rule's thresholds: "15% off · ≤ $800K · cheapest 10% of 14 d".
function ruleText(r, money = v => `$${Number(v).toLocaleString('en-US')}`) {
  const t = [];
  if (r.pct) t.push(`${r.pct}% off${r.base === 'mv' ? ' Torn value' : ''}`);
  if (r.price) t.push(`≤ ${money(r.price)}`);
  if (r.unit) t.push(`+${money(r.unit)}/unit`);
  if (r.total) t.push(`+${money(r.total)} total`);
  if (r.hist) t.push(`cheapest ${r.hist}% of ${r.days} d`);
  return t.join(' · ');
}

class DealAlertsFeature extends EventEmitter {
  constructor({ store, notify, market, bazaar, history }) {
    super();
    this.store = store;
    this.notify = notify;
    this.market = market;
    this.bazaar = bazaar;
    this.history = history;
    this.evalAt = 0;
    this.dirty = true;
    this.matches = {};          // rule id -> [{ id, price, where, player, mv, total, cut }] (best first)
    this.waiting = {};          // rule id -> items whose total or percentile isn't known yet
    this.bzAsked = new Map();   // item id -> when its bazaar listings were asked for
    this.marketAt = new Map();  // `${rule}:${item}` -> last item market request
    this.emitTimer = null;
    market.extraKeep = () => this.marketIds();
    const soon = () => { this.dirty = true; };
    bazaar.on('summary', soon);
    bazaar.on('listings', soon);
    market.on('live', soon);
  }

  // Rules as saved (here, on another device or by the userscript): anything malformed is left out.
  rules() {
    const r = this.store.get('market.dealAlerts');
    return Array.isArray(r) ? r.filter(x => x && typeof x === 'object' && typeof x.id === 'string' && SCOPES.includes(x.scope)) : [];
  }

  setRules(rules) {
    this.store.set('market.dealAlerts', rules);
    this.dirty = true;
    this.evalAt = 0;
    this.emitSoon();
  }

  add(rule) {
    const rules = this.rules();
    if (rules.length >= MAX_RULES) throw new Error(`Up to ${MAX_RULES} deal alerts`);
    const r = cleanRule({ ...rule, id: undefined, createdAt: undefined });
    rules.push(r);
    this.setRules(rules);
    return r;
  }

  update(id, patch) {
    const rules = this.rules();
    const i = rules.findIndex(r => r.id === id);
    if (i < 0) throw new Error('No such alert');
    rules[i] = cleanRule({ ...rules[i], ...patch, id, createdAt: rules[i].createdAt });
    // A changed rule starts fresh: what it alerted on before no longer counts.
    const al = this.alerted();
    delete al[id];
    this.store.set('market.dealAlerted', al);
    this.setRules(rules);
    return rules[i];
  }

  remove(id) {
    this.setRules(this.rules().filter(r => r.id !== id));
    const al = this.alerted();
    delete al[id];
    this.store.set('market.dealAlerted', al);
    delete this.matches[id];
  }

  alerted() {
    const a = this.store.get('market.dealAlerted');
    return a && typeof a === 'object' && !Array.isArray(a) ? a : {};
  }

  hits() {
    const h = this.store.get('market.dealHits');
    return Array.isArray(h) ? h : [];
  }

  clearHits() {
    this.store.set('market.dealHits', []);
    this.emitSoon();
  }

  src() {
    return this.store.get('market.priceSource') || 'both';
  }

  // Items a rule covers: one item, one category, or every tradable item (worth at least minValue).
  scopeIds(r, c) {
    if (!c) return [];
    if (r.scope === 'item') return c.items[r.item] ? [r.item] : [];
    const out = [];
    for (const [id, it] of Object.entries(c.items)) {
      if (!it[4]) continue;
      if (r.scope === 'type' && it[1] !== r.type) continue;
      if (r.minValue && it[2] < r.minValue) continue;
      out.push(Number(id));
    }
    return out;
  }

  // Item market checks the rules ask for (one item, or a category's most valuable items).
  marketPlan(c = this.market.catalog()) {
    const out = [];
    if (!c || this.src() === 'bazaar') return out;
    for (const r of this.rules()) {
      if (!r.on || !r.market || r.scope === 'any') continue;
      const ids = this.scopeIds(r, c).sort((a, b) => (c.items[b][2] || 0) - (c.items[a][2] || 0)).slice(0, MARKET_CAP);
      out.push({ r, ids });
    }
    return out;
  }

  marketIds() {
    return [...new Set(this.marketPlan().flatMap(p => p.ids))];
  }

  // The cheapest price from the chosen source, where it is, and the gain over every listing under
  // market value at that place (null when quantities aren't known).
  best(id, mv, src) {
    let m = null, b = null;
    if (src !== 'bazaar') {
      const l = this.market.live.get(id);
      if (l && l.lowest && Date.now() - l.fetchedAt < LIVE_FRESH) {
        const under = mv ? l.listings.filter(x => x.price < mv) : [];
        m = { price: l.lowest, where: 'market', at: l.fetchedAt, total: mv ? under.reduce((s, x) => s + (mv - x.price) * x.amount, 0) : null };
      }
    }
    if (src !== 'market' && this.bazaar.enabled()) {
      const price = this.bazaar.lowest(id);
      if (price) {
        const bl = this.bazaar.listings.get(id);
        const fresh = bl && bl.listings.length && Date.now() - bl.fetchedAt < LIVE_FRESH;
        const under = fresh && mv ? bl.listings.filter(x => x.price < mv) : null;
        b = {
          price, where: 'bazaar', at: fresh ? bl.fetchedAt : this.bazaar.summary.fetchedAt,
          player: fresh ? bl.listings[0].player : 0,
          total: under ? under.reduce((s, x) => s + (mv - x.price) * x.quantity, 0) : null,
        };
      }
    }
    if (m && (!b || m.price <= b.price)) return m;
    return b;
  }

  evaluate(now) {
    this.evalAt = now;
    this.dirty = false;
    const c = this.market.catalog();
    if (!c) return;
    const src = this.src();
    const al = this.alerted();
    let alChanged = false;
    const fresh = [];
    const askBazaar = [];
    const matches = {}, waiting = {};
    const cuts = new Map(); // `${id}:${days}` -> sorted prices (or null)
    if (!this.typ || now - this.typ.at > 10 * 60e3) this.typ = { at: now, items: this.history.typicalAll(now) };
    for (const r of this.rules()) {
      if (!r.on) continue;
      const got = [];
      let wait = 0;
      for (const id of this.scopeIds(r, c)) {
        const [mv, vb] = valueFor(r, c.items[id][2], this.typ.items[id]);
        const b = this.best(id, mv, src);
        if (!b) continue;
        let cut = 0;
        if (r.hist) {
          const k = `${id}:${r.days}`;
          if (!cuts.has(k)) cuts.set(k, histPrices(this.history.item(id), src, r.days, now));
          const sorted = cuts.get(k);
          cut = sorted ? cutoff(sorted, r.hist) : 0;
        }
        const d = { price: b.price, mv, total: b.total, cut };
        const ok = meets(r, d);
        if (ok === null) {
          wait++;
          // The gain over every listing needs bazaar quantities: ask Weav3r for this item's listings.
          if (r.total && b.where === 'bazaar' && b.total === null) askBazaar.push(id);
        }
        if (ok) got.push({ id, ...b, mv, vb, cut });
      }
      got.sort((a, b) => (b.mv ? 1 - b.price / b.mv : 0) - (a.mv ? 1 - a.price / a.mv : 0));
      matches[r.id] = got.slice(0, 100);
      waiting[r.id] = wait;
      // Alert on new matches and on cheaper prices; forget items that stopped matching a while ago.
      const seen = al[r.id] || (al[r.id] = {});
      const now2 = now;
      const newOnes = [];
      const hit = new Set();
      for (const g of got) {
        hit.add(String(g.id));
        const s = seen[g.id];
        if (!s || g.price < s.p) { newOnes.push(g); seen[g.id] = { p: g.price, t: now2 }; alChanged = true; }
        else if (now2 - s.t > 60e3) { s.t = now2; alChanged = true; }
      }
      for (const [id, s] of Object.entries(seen)) {
        if (!hit.has(id) && now2 - s.t > CLEAR_AFTER) { delete seen[id]; alChanged = true; }
      }
      if (newOnes.length) fresh.push({ r, items: newOnes });
    }
    // Alert state of deleted rules goes too.
    const ids = new Set(this.rules().map(r => r.id));
    for (const k of Object.keys(al)) if (!ids.has(k)) { delete al[k]; alChanged = true; }
    if (alChanged) this.store.set('market.dealAlerted', al);
    this.matches = matches;
    this.waiting = waiting;
    for (const f of fresh) this.alert(f.r, f.items, c, now);
    const ask = [...new Set(askBazaar)].filter(id => now - (this.bzAsked.get(id) || 0) > BZ_ASK_GAP).slice(0, 3);
    for (const id of ask) this.bzAsked.set(id, now);
    if (ask.length) this.bazaar.requestListings(ask);
    this.emitSoon();
  }

  alert(r, items, c, now) {
    const name = id => (c.items[id] ? c.items[id][0] : `Item ${id}`);
    const money = v => `$${Math.round(v).toLocaleString('en-US')}`;
    const off = g => (g.mv ? `${((1 - g.price / g.mv) * 100).toFixed(1)}% off` : '');
    const where = g => (g.where === 'bazaar' ? 'bazaar' : 'item market');
    const urlOf = g => (g.where === 'bazaar' && g.player ? bazaarUrl(g.player) : marketUrl(g.id));
    const label = r.name || (r.scope === 'item' ? name(r.item) : r.scope === 'type' ? r.type : 'Any item');
    const top = items[0];
    let title, body;
    if (items.length === 1) {
      title = `Deal: ${name(top.id)} ${money(top.price)}${top.mv ? ` (${off(top)})` : ''}`;
      body = `In a ${where(top)}${top.mv ? `, ${top.vb === 'typ' ? 'typical' : 'value'} ${money(top.mv)}` : ''}. Alert "${label}": ${ruleText(r)}.`;
    } else {
      title = `${items.length} deals: ${label}`;
      body = `${items.slice(0, 3).map(g => `${name(g.id)} ${money(g.price)}${g.mv ? ` ${off(g)}` : ''}`).join(' · ')}${items.length > 3 ? ` · +${items.length - 3} more in Market → Deal finder` : ''}.`;
    }
    this.notify(title, body, urlOf(top), r.urgent ? true : 'market');
    const hits = this.hits();
    for (const g of items.slice(0, 20)) hits.unshift({ at: now, rule: r.id, label, id: g.id, price: g.price, mv: g.mv, vb: g.vb, where: g.where, player: g.player || 0 });
    this.store.set('market.dealHits', hits.slice(0, MAX_HITS));
  }

  tick(now) {
    // Item market checks for rules that ask for them (only when the item market is a price source).
    // Fed two at a time, like the scan, so a category never crowds out the rest of the app's requests.
    if (this.market.pending.size < 3) {
      let room = 2;
      for (const { r, ids } of this.marketPlan()) {
        for (const id of ids) {
          if (!room) break;
          const k = `${r.id}:${id}`;
          if (now - (this.marketAt.get(k) || 0) < r.every * 60e3) continue;
          this.marketAt.set(k, now);
          const l = this.market.live.get(id);
          if (l && now - l.fetchedAt < r.every * 60e3) continue; // fetched recently anyway (watchlist, lookup)
          this.market.requestLive([id], r.scope === 'item' ? 6 : 8);
          room--;
        }
      }
    }
    if ((this.dirty && now - this.evalAt >= 5e3) || now - this.evalAt >= EVAL_EVERY) {
      if (this.rules().some(r => r.on)) this.evaluate(now);
      else { this.evalAt = now; this.dirty = false; }
    }
  }

  emitSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit('state'); }, 200);
  }

  snapshot() {
    const status = {};
    for (const r of this.rules()) status[r.id] = { matches: (this.matches[r.id] || []).length, waiting: this.waiting[r.id] || 0 };
    return { rules: this.rules(), matches: this.matches, status, hits: this.hits(), evalAt: this.evalAt, percentiles: PERCENTILES, days: DAYS, marketCap: MARKET_CAP };
  }
}

module.exports = { DealAlertsFeature, cleanRule, cutoff, histPrices, meets, ruleText, valueFor, PERCENTILES, DAYS };
