'use strict';
// Leadership tools (the user's request, 2026-12-04): a tab only faction leadership sees, for tools
// only they use. Who counts as leadership is the Mentat server's call (server/leadership.js):
// Mentat admins (the owner and server admins) plus members whose faction position an admin ticked.
// More tools will join this tab; each checks the same access.
//
// First tool, War payouts (modelled on TC ArmaSync's War Payout Calculator): this device fetches the
// war's records with YOUR key (leaders have faction API access), the sums run in the tab
// (ui/payout-math.js), and a finished payout can be published on the Mentat server for the
// faction: a read-only page members open from a link, where leadership ticks off who's been paid.
//   /v2/faction/{warId}/rankedwarreport   result, rewards, members' war hits and score
//   /v2/faction/chains + /{chainId}/chainreport   chains during the war (outside hits, chain bonuses)
//   /v2/faction/attacks?filters=outgoing&from&to   every attack our members made during the war
// Fetched data is kept on this device (payouts.json, the 6 newest wars), as are drafts (your
// settings per war). Presets are shared with leadership through the server.

const { EventEmitter } = require('events');
const { Store } = require('../store');

const PRIORITY = 6;
const MAX_ATTACK_PAGES = 120; // 12,000 attacks
const ACCESS_EVERY = 5 * 60e3;
const KEEP_WARS = 6;
const KEEP_REPORTS = 300; // finished chain reports kept on this device (Chain Details)
const CHAIN_PAGES = 3; // our chains listed: up to 300, newest first
const RESULTS = ['None', 'Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Lost', 'Stalemate', 'Assist', 'Escape', 'Timeout', 'Special', 'Bounty', 'Interrupted'];

class LeadershipFeature extends EventEmitter {
  constructor({ api, sync, war, warreport, dataDir }) {
    super();
    this.api = api;
    this.sync = sync;
    this.war = war;
    this.warreport = warreport;
    this.db = new Store(`${dataDir}/payouts.json`, { wars: {}, drafts: {}, chainReports: {} }, { debounceMs: 3000 });
    this.access = null;          // the server's answer: { allowed, admin, role, position, ... }
    this.accessAt = 0;
    this.accessBusy = false;
    this.loading = null;         // { warId, progress }
    this.error = '';
    this.server = null;          // { presets, published } (leadership only)
    this.emitTimer = null;
  }

  // A leadership route on the Mentat server: its answer, or an Error with the server's own message.
  async srv(method, p, body = null) {
    const r = await this.sync.call(method, p, body);
    if (r.status === 200) return r.json;
    const msg = r.json && r.json.error;
    if (r.status === 404 && (!msg || msg === 'Not found' || /war board/.test(msg))) throw new Error('Your Mentat server needs an update for leadership tools.');
    throw new Error(msg || (r.status ? `The Mentat server said ${r.status}.` : "Can't reach the Mentat server."));
  }

  // ---- Access ----
  allowed() { return !!(this.access && this.access.allowed); }
  // OC managers get only the OC manager; leadership gets every tool.
  has(tool) { return this.allowed() && (this.access.tools || []).includes(tool); }

  async refreshAccess(force = false) {
    if (this.accessBusy || (!force && Date.now() - this.accessAt < ACCESS_EVERY)) return this.access;
    if (!this.sync.signedIn()) { this.setAccess(null); return null; }
    this.accessBusy = true;
    this.accessAt = Date.now();
    try {
      const a = await this.srv('GET', 'lead/access');
      this.setAccess(a && typeof a === 'object' ? a : null);
      if (this.has('payouts')) this.loadServer().catch(() => {});
    } catch (e) {
      // An older server (no leadership routes) or no connection: no access.
      this.setAccess(/needs an update/.test(e.message) ? { allowed: false, outdated: true } : this.access);
    } finally {
      this.accessBusy = false;
    }
    return this.access;
  }

  setAccess(a) {
    const before = JSON.stringify(this.access);
    this.access = a;
    if (JSON.stringify(a) !== before) this.emitSoon();
  }

  need(tool = 'payouts') {
    if (!this.has(tool)) throw new Error(tool === 'oc' ? 'The OC manager is for leadership and OC managers only.' : 'Leadership tools are for faction leadership only.');
  }

  // ---- OC manager (server/oc.js reads the OCs with the server's key) ----
  async ocView(fresh = false) {
    this.need('oc');
    return this.srv('GET', `lead/oc${fresh ? '?fresh=1' : ''}`);
  }
  async ocHistory() {
    this.need('oc');
    return this.srv('GET', 'lead/oc/history');
  }
  async ocSettings(settings) {
    this.need('oc');
    return this.srv('POST', 'lead/oc/settings', settings);
  }
  async ocExcuse(id, excused, note = '') {
    this.need('oc');
    return this.srv('POST', 'lead/oc/excuse', { id: Number(id), excused: !!excused, note: String(note || '').slice(0, 80) });
  }
  // Admins only (the server checks): add or remove an OC manager.
  async ocManager(id, add) {
    this.need('oc');
    const r = await this.srv('POST', add ? 'lead/oc/manager-add' : 'lead/oc/manager-remove', { id: Number(id) });
    this.accessAt = 0;
    await this.refreshAccess(true);
    return r;
  }

  // War board use: each member and when they last used it (server/leadership.js).
  async boardUse() {
    this.need('board');
    return this.srv('GET', 'lead/board');
  }

  async setPositions(positions) {
    const r = await this.srv('POST', 'lead/positions', { positions });
    this.accessAt = 0;
    await this.refreshAccess(true);
    return r;
  }

  // ---- War payouts: data ----
  ownId() { return (this.war.state.own && this.war.state.own.id) || 0; }

  wars() { return this.warreport.listWars(); }

  data(warId) {
    this.need();
    return this.db.data.wars[Number(warId)] || null;
  }

  // Fetch one war's records (fresh = again). The war must have ended.
  async load(warId, { fresh = false } = {}) {
    this.need();
    const id = Number(warId);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Which war?');
    const kept = this.db.data.wars[id];
    if (kept && !fresh) return kept;
    if (this.loading) throw new Error('Already loading a war: wait for it to finish.');
    const own = this.ownId();
    if (!own) throw new Error('Your faction is still loading; try again in a moment.');
    this.loading = { warId: id, progress: 'War report…' };
    this.error = '';
    this.emitSoon();
    const step = p => { this.loading = { warId: id, progress: p }; this.emitSoon(); };
    try {
      const d = await this.api.request(`/v2/faction/${id}/rankedwarreport`, { soft: [6, 7], priority: PRIORITY });
      const r = d.rankedwarreport;
      if (!r || !r.end) throw new Error("That war hasn't finished: Torn makes its report when it ends.");
      const us = (r.factions || []).find(f => f.id === own);
      if (!us) throw new Error("Your faction wasn't in that war.");
      const them = (r.factions || []).find(f => f.id !== own) || {};
      step('Chains…');
      const c = await this.api.request(`/v2/faction/chains?from=${r.start - 86400}&to=${r.end + 3600}&limit=100`, { soft: [6, 7], priority: PRIORITY });
      const during = (c.chains || []).filter(x => x.end >= r.start && x.start <= r.end);
      const chains = [];
      for (const [i, ch] of during.entries()) {
        step(`Chain reports ${i + 1}/${during.length}…`);
        let bonuses = [];
        try {
          const cr = await this.api.request(`/v2/faction/${ch.id}/chainreport`, { soft: [6, 7], priority: PRIORITY });
          bonuses = ((cr.chainreport && cr.chainreport.bonuses) || []).map(b => [b.attacker_id, b.chain, b.respect]);
        } catch (e) { /* this chain's bonuses stay unknown */ }
        chains.push({ id: ch.id, start: ch.start, end: ch.end, length: ch.chain || 0, respect: ch.respect || 0, bonuses });
      }
      // Every attack our members made during the war (faction API access only).
      let attacks = [];
      let attacksOk = true;
      const names = {};
      const targets = {}; // defender id -> name (Chain Details)
      const seen = new Set();
      let from = r.start;
      for (let page = 0; page < MAX_ATTACK_PAGES; page++) {
        step(`Attacks${attacks.length ? ` (${attacks.length.toLocaleString('en-US')})` : ''}…`);
        let a;
        try {
          a = await this.api.request(`/v2/faction/attacks?filters=outgoing&from=${from}&to=${r.end}&limit=100&sort=ASC`, { soft: [6, 7, 16], priority: PRIORITY });
        } catch (e) {
          if (e.kind === 'soft') { attacksOk = false; attacks = []; break; } // the key has no faction API access
          throw e;
        }
        const list = (a.attacks || []).filter(x => !seen.has(x.id));
        for (const x of list) {
          seen.add(x.id);
          if (!x.attacker || !x.attacker.faction || x.attacker.faction.id !== own) continue;
          names[x.attacker.id] = x.attacker.name;
          if (x.defender && x.defender.id) targets[x.defender.id] = x.defender.name;
          const flags = (x.is_ranked_war ? 1 : 0) | (x.is_stealthed ? 2 : 0);
          const def = x.defender || {};
          attacks.push([x.started, x.attacker.id, def.id || 0, (def.faction && def.faction.id) || 0, Math.max(0, RESULTS.indexOf(x.result)), Math.round((Number(x.respect_gain) || 0) * 100) / 100, Number(x.chain) || 0, flags]);
        }
        if ((a.attacks || []).length < 100 || !list.length) break;
        from = Math.max(from, ...list.map(x => x.started));
      }
      const members = {};
      for (const m of us.members || []) members[m.id] = { name: m.name, level: m.level || 0, attacks: m.attacks || 0, score: Number(m.score) || 0 };
      const data = {
        id, start: r.start, end: r.end, fetchedAt: Date.now(), ownId: own,
        won: r.winner === own, forfeit: !!r.forfeit,
        us: { id: us.id, name: us.name, score: us.score || 0, attacks: us.attacks || 0, rankBefore: (us.rank && us.rank.before) || '', rankAfter: (us.rank && us.rank.after) || '' },
        enemy: { id: them.id || 0, name: them.name || '', score: them.score || 0, attacks: them.attacks || 0 },
        rewards: { respect: (us.rewards && us.rewards.respect) || 0, points: (us.rewards && us.rewards.points) || 0, items: ((us.rewards && us.rewards.items) || []).map(i => ({ id: i.id, name: i.name, quantity: i.quantity || 1 })) },
        members, names, targets, chains, attacks, attacksOk,
      };
      const all = this.db.data.wars;
      all[id] = data;
      for (const k of Object.keys(all).map(Number).sort((a, b) => b - a).slice(KEEP_WARS)) delete all[k];
      this.db.save();
      return data;
    } catch (e) {
      this.error = e.message;
      throw e;
    } finally {
      this.loading = null;
      this.emitSoon();
    }
  }

  // Your settings for a war, kept on this device.
  draft(warId) { return this.db.data.drafts[Number(warId)] || null; }
  saveDraft(warId, settings) {
    this.need();
    const d = this.db.data.drafts;
    d[Number(warId)] = settings && typeof settings === 'object' ? settings : null;
    const keep = Object.keys(d).map(Number).sort((a, b) => b - a).slice(0, 20);
    for (const k of Object.keys(d)) if (!keep.includes(Number(k)) || !d[k]) delete d[k];
    this.db.save();
  }

  // ---- War payouts: shared with leadership through the server ----
  async loadServer() {
    this.need();
    this.server = await this.srv('GET', 'lead/payouts');
    this.emitSoon();
    return this.server;
  }

  async savePreset(name, settings) {
    this.need();
    await this.srv('POST', 'lead/payouts/preset', { name, settings });
    return this.loadServer();
  }

  // The faction's defaults for new wars (null = back to Mentat's own).
  async setDefaults(settings) {
    this.need();
    await this.srv('POST', 'lead/payouts/defaults', { settings });
    return this.loadServer();
  }

  async deletePreset(id) {
    this.need();
    await this.srv('POST', 'lead/payouts/preset-delete', { id });
    return this.loadServer();
  }

  // Publish (or update) a war's payout for the faction. payout: what the tab worked out.
  async publish(warId, payout) {
    this.need();
    const r = await this.srv('POST', 'lead/payouts/publish', { warId: Number(warId), payout });
    this.loadServer().catch(() => {});
    return r;
  }

  async unpublish(warId) {
    this.need();
    await this.srv('POST', 'lead/payouts/unpublish', { warId: Number(warId) });
    return this.loadServer();
  }

  async published(warId) {
    this.need();
    return this.srv('GET', `lead/payouts/war?war=${Number(warId) || 0}`);
  }

  async setPaid(warId, memberId, paid) {
    this.need();
    return this.srv('POST', 'lead/payouts/paid', { warId: Number(warId), id: Number(memberId), paid: !!paid });
  }

  // ---- Chain Details (was Dibs/Queue Tracker, renamed 2026-12-12: each member's war activity, dibs
  // etiquette and chain figures; ui/tracker-math.js judges) ----
  // The current or announced war, and past ones; and our chains (Torn records every chain of 10+ hits),
  // with the one running now if it has 10+. The page groups chains into the wars they overlapped.
  async trackerWars() {
    this.need();
    const r = this.war.ranked();
    const own = this.ownId();
    const them = r ? (r.factions || []).find(f => f.id !== own) || {} : {};
    let past = [];
    try { past = await this.warreport.listWars(); } catch (e) { /* the current war only */ }
    let chains = [];
    try { chains = await this.chainsList(); } catch (e) { /* wars only */ }
    return { current: r && r.id ? { id: r.id, start: r.start, end: r.end || 0, opponent: them.name || '' } : null, past, chains };
  }

  // Our chains of 10+ hits, newest first (kept 10 minutes), plus the running one.
  async chainsList(now = Date.now()) {
    if (this.chainsCache && now - this.chainsCache.at < 10 * 60e3) return this.chainsCache.list;
    const out = [];
    let to = 0;
    for (let page = 0; page < CHAIN_PAGES; page++) {
      const d = await this.api.request(`/v2/faction/chains?limit=100&sort=DESC${to ? `&to=${to}` : ''}`, { soft: [6, 7], priority: PRIORITY });
      const list = (d.chains || []).filter(c => c && c.id && !out.some(x => x.id === c.id));
      for (const c of list) out.push({ id: c.id, start: c.start, end: c.end, chain: c.chain || 0, respect: c.respect || 0 });
      if ((d.chains || []).length < 100 || !list.length) break;
      to = Math.min(...list.map(c => c.start)) - 1;
    }
    try {
      const c = (await this.api.request(`/v2/faction/chain?timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7], priority: PRIORITY })).chain || {};
      if (c.id && c.current >= 10 && !out.some(x => x.id === c.id)) out.unshift({ id: c.id, start: c.start, end: 0, chain: c.current, respect: 0, running: true });
    } catch (e) { /* no running chain */ }
    const list = out.filter(c => c.chain >= 10);
    this.chainsCache = { at: now, list };
    return list;
  }

  // One chain's report, compact (Torn's chain report: totals, bonuses, each member's attacks). Finished
  // ones are kept on this device; the running one is read again after a minute.
  async chainReport(c, now = Date.now()) {
    const kept = this.db.data.chainReports[c.id];
    if (kept && kept.end) return kept;
    if (!c.end && this.runningReport && this.runningReport.id === c.id && now - this.runningReport.at < 60e3) return this.runningReport.r;
    const d = await this.api.request(c.end ? `/v2/faction/${c.id}/chainreport` : `/v2/faction/chainreport?timestamp=${Math.floor(now / 1000)}`, { soft: [6, 7], priority: PRIORITY });
    const cr = d.chainreport || {};
    const x = cr.details || {};
    const r = {
      id: cr.id || c.id, start: cr.start || c.start, end: cr.end && c.end ? cr.end : 0, length: x.chain || c.chain || 0, respect: x.respect || c.respect || 0,
      best: x.best || 0, war: x.war || 0, members: x.members || 0, targets: x.targets || 0, assists: x.assists || 0,
      losses: (x.losses || 0) + (x.draws || 0) + (x.escapes || 0),
      bonuses: (cr.bonuses || []).map(b => [b.attacker_id, b.chain, b.respect]),
      attackers: (cr.attackers || []).map(a => { const t = a.attacks || {}, rs = a.respect || {}; return [a.id, (t.leave || 0) + (t.mug || 0) + (t.hospitalize || 0), Number(rs.total) || 0, Number(rs.best) || 0, t.bonuses || 0, t.assists || 0, (t.losses || 0) + (t.draws || 0) + (t.escapes || 0), t.war || 0]; }),
    };
    if (r.end) {
      const all = this.db.data.chainReports;
      all[r.id] = r;
      for (const k of Object.keys(all).sort((a, b) => (all[b].start || 0) - (all[a].start || 0)).slice(KEEP_REPORTS)) delete all[k];
      this.db.save();
    } else this.runningReport = { id: c.id, at: now, r };
    return r;
  }

  // The reports of the chains that overlapped [from, to] (ms; to 0 = running).
  async chainReportsBetween(from, to, now = Date.now()) {
    const list = (await this.chainsList()).filter(c => c.start * 1000 <= (to || now) && (c.end ? c.end * 1000 : now) >= from).sort((a, b) => a.start - b.start);
    const out = [];
    for (const c of list) { try { out.push(await this.chainReport(c, now)); } catch (e) { /* that chain's report stays out */ } }
    return out;
  }

  // Our members' outgoing attacks from a time (and up to `to`, s), read as they come (kept in memory).
  async liveAttacks(id, start, to = 0) {
    const t = this.trk && this.trk.id === id ? this.trk : (this.trk = { id, from: Math.floor(start / 1000), rows: [], seen: new Set(), targets: {}, attacksOk: true });
    const own = this.ownId();
    for (let page = 0; page < MAX_ATTACK_PAGES; page++) {
      let a;
      try {
        a = await this.api.request(`/v2/faction/attacks?filters=outgoing&from=${t.from}${to ? `&to=${to}` : ''}&limit=100&sort=ASC&timestamp=${Math.floor(Date.now() / 1000)}`, { soft: [6, 7, 16], priority: PRIORITY });
      } catch (e) {
        if (e.kind === 'soft') { t.attacksOk = false; break; }
        throw e;
      }
      const list = (a.attacks || []).filter(x => !t.seen.has(x.id));
      for (const x of list) {
        t.seen.add(x.id);
        if (!x.attacker || !x.attacker.faction || x.attacker.faction.id !== own) continue;
        const def = x.defender || {};
        if (def.id) t.targets[def.id] = def.name;
        t.rows.push([x.started, x.attacker.id, def.id || 0, (def.faction && def.faction.id) || 0, Math.max(0, RESULTS.indexOf(x.result)), Math.round((Number(x.respect_gain) || 0) * 100) / 100, Number(x.chain) || 0, (x.is_ranked_war ? 1 : 0) | (x.is_stealthed ? 2 : 0)]);
      }
      if (list.length) t.from = Math.max(t.from, ...list.map(x => x.started));
      if ((a.attacks || []).length < 100 || !list.length) break;
    }
    return t;
  }

  // Everything Chain Details needs for a war ('w:<id>' or a war id) or a chain on its own ('c:<id>'):
  // its window, our attacks (your key), the chain reports in it, and the server's dibs, enemy status
  // history, the live queue and our roster.
  async tracker(sel) {
    this.need();
    const own = this.ownId();
    if (!own) throw new Error('Your faction is still loading; try again in a moment.');
    const cm = /^c:(\d+)$/.exec(String(sel));
    if (cm) {
      const cid = Number(cm[1]);
      const c = (await this.chainsList()).find(x => x.id === cid);
      if (!c) throw new Error('That chain is no longer in your faction\'s list.');
      const report = await this.chainReport(c);
      const war = { id: cid, chain: true, start: c.start * 1000, end: c.end ? c.end * 1000 : 0, enemyId: 0, opponent: '', live: !c.end, length: report.length || c.chain };
      const t = await this.liveAttacks(`c:${cid}`, war.start, c.end || 0);
      const to = war.end || Date.now();
      const srv = await this.srv('GET', `lead/tracker?from=${war.start}&to=${to}`);
      return { war, attacks: t.rows, attacksOk: t.attacksOk, targets: t.targets, srv, to, chains: [report] };
    }
    const id = Number(String(sel).replace(/^w:/, ''));
    const r = this.war.ranked();
    let war, attacks, attacksOk = true, targets = {};
    if (r && r.id === id && (!r.end || r.end > Date.now())) {
      const them = (r.factions || []).find(f => f.id !== own) || {};
      war = { id, start: r.start, end: 0, enemyId: them.id || 0, opponent: them.name || '', live: true };
      if (r.start <= Date.now()) {
        const t = await this.liveAttacks(id, r.start);
        attacks = t.rows; attacksOk = t.attacksOk; targets = t.targets;
      } else attacks = [];
    } else {
      const d = await this.load(id); // the same records as War payouts (kept on this device)
      war = { id, start: d.start * 1000, end: d.end * 1000, enemyId: d.enemy.id, opponent: d.enemy.name, live: false };
      attacks = d.attacks; attacksOk = d.attacksOk; targets = d.targets || {};
    }
    const to = war.end || Date.now();
    const srv = await this.srv('GET', `lead/tracker?from=${war.start}&to=${to}`);
    // Every chain that overlapped the war, added up (a war can have several; the user, 2026-12-12).
    let chains = [];
    try { chains = war.start <= Date.now() ? await this.chainReportsBetween(war.start, war.end) : []; } catch (e) { /* without chain figures */ }
    return { war, attacks, attacksOk, targets, srv, to, chains };
  }

  // ---- Loop ----
  tick(now) {
    if (now - this.accessAt >= ACCESS_EVERY && !this.accessBusy) this.refreshAccess().catch(() => {});
  }

  emitSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit('state'); }, 150);
  }

  snapshot() {
    const wars = this.has('payouts') ? Object.values(this.db.data.wars).map(w => ({ id: w.id, start: w.start, end: w.end, fetchedAt: w.fetchedAt, enemy: w.enemy.name, attacksOk: w.attacksOk })) : [];
    return { access: this.access, loading: this.loading, error: this.error, loaded: wars, server: this.has('payouts') ? this.server : null };
  }

  flush() { this.db.flush(); }
}

module.exports = { LeadershipFeature };
