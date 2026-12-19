'use strict';
// Bounties tab (the user's request, 2026-12-19): Torn's bounty list, sortable by every column, with
// each target's status so players in hospital (or jail, flying…) drop off the list by themselves.
// Maths shared with the Bounty Hunter userscript and the server: ui/bounty-math.js (sources there).
//
// Your own key, only while the tab is on show, at most `bounties.rate` profile reads a minute (the
// shared queue keeps Mentat under Torn's limit anyway). Only players the tab's filters let through are
// read (the user, 2026-12-19: "only waste API calls on people you can actually fight"): the tab sends
// `eligible` (FFScouter estimate within your stat cap, level, total…) and `maybe` (no estimate);
// players whose estimate hasn't arrived yet, or who are over the cap, aren't read at all. Order:
// bmNext (bounty-math.js). Statuses are kept on this device (bounties.json).
//
// Linked to the Mentat server (signed in, `bounties.share` on; the user's request 2026-12-19, "link
// into Mentat to save API calls"): the bounty list and every status that any member's Mentat or Bounty
// Hunter read go into one pool on the server (server/bounties.js). This device pulls it every
// POOL_MS while the tab is open, reads only what nobody read recently, and sends its own reads back.
// The list is read by whichever device finds it due first (after a random wait, so they don't all).

const { EventEmitter } = require('events');
const { Store } = require('../store');
const { bmParseBounties, bmParseProfile, bmMerge, bmNext, bmCleanBounty } = require('../../ui/bounty-math');

const PAGE = 100;
const MAX_PAGES = 30;
const LIST_MIN_MS = 60e3; // never read the list more often than this
const LIST_FALLBACK_MS = 5 * 60e3;
const LIST_JITTER_MS = 20e3; // linked: wait up to this long before reading a due list (someone else may)
const KEEP_MS = 2 * 86400e3; // statuses of players no longer on the list
const ERR_RETRY = 60e3;
const POOL_MS = 15e3;
const SEND_MS = 5e3;
const PRIORITY = 7;

class BountiesFeature extends EventEmitter {
  constructor({ api, store, dataDir, viewing = () => false }) {
    super();
    this.api = api;
    this.store = store;
    this.viewing = viewing;
    // list: [bounty]; listAt: when read; nextAt: earliest next read; people: { id: status record }
    this.db = new Store(`${dataDir}/bounties.json`, { list: [], listAt: 0, nextAt: 0, people: {} }, { debounceMs: 4000 });
    this.listBusy = false;
    this.listErr = '';
    this.listErrAt = 0;
    this.listDueAt = 0; // linked: when this device reads a due list itself
    this.checkBusy = false;
    this.checkErr = '';
    this.calls = [];
    this.focus = [];
    this.eligible = null; // null: the tab hasn't said yet, so nothing is read but Check
    this.maybe = new Set();
    this.asked = [];
    this.emitTimer = null;
    this.meId = () => 0;
    this.ownFaction = () => 0;
    // The Mentat server's pool (core.js sets these): serverOn() signed in to one; server(method, path, body).
    this.serverOn = () => false;
    this.server = null;
    this.pool = { rev: 0, at: 0, busy: false, err: '', out: {}, sentAt: 0, sending: false, fromPool: 0 };
  }

  rate() { return Number(this.store.get('bounties.rate')) || 20; }
  linked() { return this.store.get('bounties.share') !== false && !!this.server && this.serverOn(); }

  emitSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit('state'); }, 800);
  }

  // Player ids on the list, for FFScouter's estimates.
  ffIds() { return [...new Set(this.db.data.list.map(b => b.id))]; }

  async readList() {
    this.listBusy = true;
    this.emitSoon();
    try {
      const out = [];
      let stamp = 0, delay = 0;
      for (let page = 0; page < MAX_PAGES; page++) {
        const d = await this.api.request(`/v2/torn/bounties?limit=${PAGE}&offset=${page * PAGE}`, { priority: PRIORITY });
        const rows = bmParseBounties(d);
        if (!page) { stamp = Number(d.bounties_timestamp) || 0; delay = Number(d.bounties_delay) || 0; }
        out.push(...rows);
        const next = d && d._metadata && d._metadata.links && d._metadata.links.next;
        if (((d && d.bounties) || []).length < PAGE || !next) break;
      }
      const now = Date.now();
      // Next read once Torn's cache can have changed (a few seconds after), else in 5 minutes.
      const due = stamp ? (stamp + Math.max(delay, 0)) * 1000 + 5e3 : now + LIST_FALLBACK_MS;
      this.setList(out, now, Math.max(now + LIST_MIN_MS, Math.min(due, now + LIST_FALLBACK_MS)));
      this.listErr = '';
      if (this.linked()) this.send({ list: { rows: out, at: now, nextAt: this.db.data.nextAt } });
    } catch (e) {
      this.listErr = String((e && e.message) || e);
      this.listErrAt = Date.now();
    } finally {
      this.listBusy = false;
      this.emitSoon();
    }
  }

  setList(rows, at, nextAt) {
    Object.assign(this.db.data, { list: rows, listAt: at, nextAt });
    this.listDueAt = 0;
    // Forget statuses of players who've been off the list a while.
    const on = new Set(rows.map(b => String(b.id)));
    for (const [id, p] of Object.entries(this.db.data.people)) if (!on.has(id) && Date.now() - (p.at || 0) > KEEP_MS) delete this.db.data.people[id];
    this.db.save();
    this.emit('list');
  }

  async check(id) {
    this.checkBusy = true;
    this.calls.push(Date.now());
    try {
      const d = await this.api.request(`/user/${id}?selections=profile`, { soft: [6, 7], priority: this.asked.includes(id) ? 4 : PRIORITY });
      this.emit('profile', id, d);
      const rec = bmParseProfile(d, Date.now());
      if (rec) { this.db.data.people[id] = rec; this.pool.out[id] = rec; }
      this.checkErr = '';
    } catch (e) {
      if (e && e.kind === 'soft') { // 6/7: no such player (or not shown)
        const rec = { at: Date.now(), status: { state: 'Gone', description: 'Not found', details: '', until: 0 } };
        this.db.data.people[id] = rec;
        this.pool.out[id] = rec;
      } else this.checkErr = String((e && e.message) || e);
    } finally {
      this.asked = this.asked.filter(x => x !== id);
      this.db.save();
      this.checkBusy = false;
      this.emitSoon();
    }
  }

  // ---- The Mentat server's pool ----
  async pull() {
    if (this.pool.busy) return;
    this.pool.busy = true;
    try {
      const d = await this.server('GET', `bounties?since=${this.pool.rev}`);
      if (!d || typeof d !== 'object') throw new Error('No answer');
      if (Array.isArray(d.list) && d.listAt > this.db.data.listAt) {
        this.setList(d.list.map(bmCleanBounty).filter(Boolean), d.listAt, Math.max(Number(d.nextAt) || 0, Date.now() + 10e3));
      }
      const n = bmMerge(this.db.data.people, d.people || {});
      this.pool.fromPool += n;
      if (n) this.db.save();
      this.pool.rev = Number(d.rev) || this.pool.rev;
      this.pool.err = '';
      if (n || d.list) this.emitSoon();
    } catch (e) {
      this.pool.err = String((e && e.message) || e);
    } finally {
      this.pool.at = Date.now();
      this.pool.busy = false;
    }
  }

  async send(extra = null) {
    const ids = Object.keys(this.pool.out);
    if (!extra && !ids.length) return;
    const people = this.pool.out;
    this.pool.out = {};
    this.pool.sentAt = Date.now();
    try {
      await this.server('POST', 'bounties', { ...(extra || {}), people });
    } catch (e) {
      for (const [id, r] of Object.entries(people)) if (!this.pool.out[id]) this.pool.out[id] = r; // try again later
      this.pool.err = String((e && e.message) || e);
    }
  }

  tick(now) {
    if (!this.api.hasKey() || !this.viewing('bounties')) return;
    const linked = this.linked();
    if (linked) {
      if (!this.pool.busy && now - this.pool.at >= POOL_MS) this.pull();
      if (now - this.pool.sentAt >= SEND_MS && Object.keys(this.pool.out).length) this.send();
    }
    if (!this.listBusy && now >= this.db.data.nextAt && (!this.listErr || now - this.listErrAt > ERR_RETRY)) {
      // Linked: someone else may read it first; wait a moment, ask the pool, then read it if still due.
      if (linked) {
        if (!this.pool.at) return; // the first pull isn't back yet: it may bring the list
        if (!this.listDueAt) { this.listDueAt = now + Math.random() * LIST_JITTER_MS; return; }
        if (now < this.listDueAt) return;
        if (this.pool.at < this.listDueAt) { if (!this.pool.busy) this.pull(); return; }
      }
      this.readList();
      return;
    }
    if (this.checkBusy || this.listBusy) return;
    this.calls = this.calls.filter(t => now - t < 60e3);
    if (!this.asked.length && this.calls.length >= this.rate()) return;
    const id = bmNext({ list: this.db.data.list, people: this.db.data.people, asked: this.asked, focus: this.focus, eligible: this.eligible, maybe: this.maybe, now, pick: linked ? 4 : 1 });
    if (id) this.check(id);
  }

  // The tab: the ids at the top of what it shows, who's in range, and a row's Check button.
  setFocus(ids, eligible, maybe) {
    const clean = (v, max) => (Array.isArray(v) ? v : []).map(Number).filter(n => n > 0).slice(0, max);
    this.focus = clean(ids, 40);
    this.eligible = new Set(clean(eligible, 5000));
    this.maybe = new Set(clean(maybe, 5000));
  }
  checkNow(id) { id = Number(id) || 0; if (id && !this.asked.includes(id)) this.asked.push(id); }
  refresh() { this.db.data.nextAt = 0; this.listDueAt = 0; this.listErr = ''; }

  snapshot() {
    const people = {};
    const on = new Set(this.db.data.list.map(b => b.id));
    for (const [id, p] of Object.entries(this.db.data.people)) if (on.has(Number(id))) people[id] = p;
    this.calls = this.calls.filter(t => Date.now() - t < 60e3);
    return {
      list: this.db.data.list, listAt: this.db.data.listAt, nextAt: this.db.data.nextAt, people,
      listBusy: this.listBusy, err: this.listErr || this.checkErr, rate: this.rate(), used: this.calls.length,
      me: this.meId(), ownFaction: this.ownFaction(),
      pool: { can: !!this.server && this.serverOn(), on: this.linked(), fromPool: this.pool.fromPool, err: this.pool.err },
    };
  }

  flush() { this.db.flush(); }
}

module.exports = { BountiesFeature };
