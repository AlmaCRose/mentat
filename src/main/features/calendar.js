'use strict';
// Calendar (the user's request, 2026-12-04): one calendar for the faction in the main app, for
// everyone. It brings together:
//   - Torn's own calendar: the year's competitions and events (/v2/torn/calendar, any key, read with
//     your key twice a day). Events with fixed_start_time false start at a time each player picks;
//     yours comes from /v2/user/calendar (a minimal key) and is shown as Torn gives it.
//   - Your faction's ranked wars: the one announced or running now (War tab) and past ones
//     (/v2/faction/rankedwars, the War report's list).
//   - Faction events: added by leadership like a normal calendar (one-off or repeating daily,
//     weekly or monthly, a date can be skipped), kept on the Mentat server (server/calendar.js),
//     where every member can RSVP (going / maybe / can't) to each date.
// Times are TCT (UTC), as in Torn. You can be reminded before events you're going to
// (calendar.remind minutes; 0 = off), and when Torn's own events start (calendar.tornAlerts).
// expand() is shared with the server, so both agree on a repeating event's dates.

const { EventEmitter } = require('events');

const DAY = 86400e3;
const TORN_EVERY = 12 * 3600e3;
const WARS_EVERY = 6 * 3600e3;
const FACTION_EVERY = 5 * 60e3;
const FACTION_VIEWING = 60e3;
const PAST = 120 * DAY;           // items shown from this far back…
const AHEAD = 400 * DAY;          // …to this far ahead
const MAX_OCCURRENCES = 400;
const CATEGORIES = ['chain', 'war', 'training', 'meeting', 'social', 'other'];
const REPEATS = ['none', 'daily', 'weekly', 'monthly'];

// The dates (start ms) of one faction event between from and to, skipped dates left out.
function expand(ev, from, to) {
  const out = [];
  const dur = Math.max(0, (ev.end || ev.start) - ev.start);
  const rep = (ev.repeat && ev.repeat.every) || 'none';
  const until = (ev.repeat && ev.repeat.until) || Infinity;
  const skip = new Set(ev.skip || []);
  const push = t => { if (t + dur >= from && t <= to && t <= until && !skip.has(t)) out.push(t); };
  if (rep === 'none') { push(ev.start); return out; }
  if (rep === 'monthly') {
    const d0 = new Date(ev.start);
    for (let i = 0; i < 240 && out.length < MAX_OCCURRENCES; i++) {
      const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + i, d0.getUTCDate(), d0.getUTCHours(), d0.getUTCMinutes()));
      if (d.getUTCDate() !== d0.getUTCDate()) continue; // no 31st this month
      const t = d.getTime();
      if (t > to || t > until) break;
      push(t);
    }
    return out;
  }
  const step = rep === 'daily' ? DAY : 7 * DAY;
  // Jump to the first date that can be in range.
  let k = Math.max(0, Math.floor((from - dur - ev.start) / step));
  for (let t = ev.start + k * step; t <= to && t <= until && out.length < MAX_OCCURRENCES; k++, t = ev.start + k * step) push(t);
  return out;
}

// Is `occ` one of this event's dates (skipped or not)?
function isOccurrence(ev, occ) {
  return expand({ ...ev, skip: [] }, occ, occ).includes(occ);
}

class CalendarFeature extends EventEmitter {
  constructor({ api, store, sync, war, warreport, notify, viewing }) {
    super();
    this.api = api;
    this.store = store;
    this.sync = sync;
    this.war = war;
    this.warreport = warreport;
    this.notify = notify;
    this.viewing = viewing || (() => false);
    const kept = store.get('calendar.cache') || {};
    this.torn = kept.torn || { at: 0, competitions: [], events: [], mine: '' };
    this.wars = kept.wars || { at: 0, list: [] };
    this.faction = { at: 0, events: [], canEdit: false, me: 0, error: '' };
    this.busy = { torn: false, wars: false, faction: false };
    this.remindAt = 0;
    this.emitTimer = null;
    war.on('state', () => this.emitSoon()); // the current war's dates
  }

  keep() { this.store.set('calendar.cache', { torn: this.torn, wars: this.wars }); }

  async fetchTorn(now) {
    this.busy.torn = true;
    try {
      const d = await this.api.request('/v2/torn/calendar', { soft: [6, 7], priority: 2 });
      const c = d.calendar || {};
      const pick = a => ({ title: String(a.title || ''), desc: String(a.description || ''), start: (a.start || 0) * 1000, end: (a.end || 0) * 1000, earliest: (a.earliest_start || 0) * 1000, latest: (a.latest_end || 0) * 1000, fixed: a.fixed_start_time !== false });
      let mine = this.torn.mine || '';
      try {
        const u = await this.api.request('/v2/user/calendar', { soft: [6, 7, 16], priority: 2 });
        mine = (u.calendar && u.calendar.start_time) || '';
      } catch (e) { /* your own start time stays unknown */ }
      this.torn = { at: now, competitions: (c.competitions || []).map(pick), events: (c.events || []).map(pick), mine };
      this.keep();
    } catch (e) {
      this.torn = { ...this.torn, at: now - TORN_EVERY + 30 * 60e3 }; // try again in 30 min
    } finally {
      this.busy.torn = false;
      this.emitSoon();
    }
  }

  async fetchWars(now) {
    this.busy.wars = true;
    try {
      const list = await this.warreport.listWars();
      this.wars = { at: now, list: list.map(w => ({ id: w.id, start: w.start, end: w.end, opponent: w.opponent, us: w.us, them: w.them, winner: w.winner })) };
      this.keep();
    } catch (e) {
      this.wars = { ...this.wars, at: now - WARS_EVERY + 30 * 60e3 };
    } finally {
      this.busy.wars = false;
      this.emitSoon();
    }
  }

  // Faction events and RSVPs from the Mentat server.
  async fetchFaction(now = Date.now()) {
    if (!this.sync.signedIn()) { this.faction = { at: now, events: [], canEdit: false, me: 0, error: '' }; return; }
    this.busy.faction = true;
    try {
      const r = await this.sync.call('GET', 'calendar/events');
      if (r.status === 200 && r.json) this.faction = { at: now, events: r.json.events || [], canEdit: !!r.json.canEdit, me: r.json.me || 0, error: '' };
      else this.faction = { ...this.faction, at: now, error: r.status === 404 ? 'Your Mentat server needs an update for the calendar.' : (r.json && r.json.error) || `The Mentat server said ${r.status}.` };
    } finally {
      this.busy.faction = false;
      this.emitSoon();
    }
  }

  // A change on the server (leadership editing, an RSVP): its answer or an Error with its message.
  async post(p, body) {
    const r = await this.sync.call('POST', p, body);
    if (r.status !== 200) throw new Error(r.status === 404 ? 'Your Mentat server needs an update for the calendar.' : (r.json && r.json.error) || `The Mentat server said ${r.status}.`);
    await this.fetchFaction();
    return r.json;
  }
  saveEvent(ev) { return this.post('calendar/event', { event: ev }); }
  deleteEvent(id, occ) { return this.post('calendar/event-delete', { id, occ: occ || 0 }); }
  rsvp(id, occ, status) { return this.post('calendar/rsvp', { id, occ, status }); }

  // Everything on the calendar from PAST ago to AHEAD from now, as one list.
  items(now = Date.now()) {
    const from = now - PAST, to = now + AHEAD;
    const out = [];
    for (const [kind, list] of [['comp', this.torn.competitions], ['torn', this.torn.events]]) {
      for (const a of list || []) {
        if (!a.start || a.end < from || a.start > to) continue;
        out.push({ key: `${kind}:${a.start}:${a.title}`, kind, title: a.title, desc: a.desc, start: a.start, end: a.end || a.start, allDay: !a.fixed, personal: a.fixed ? '' : this.torn.mine || 'your chosen time', earliest: a.earliest, latest: a.latest });
      }
    }
    const wars = new Map();
    for (const w of this.wars.list || []) wars.set(w.id, { id: w.id, start: w.start, end: w.end, opponent: w.opponent, us: w.us, them: w.them, won: w.winner ? w.us >= w.them : null });
    const r = this.war.ranked && this.war.ranked();
    if (r && r.id) {
      const own = this.war.state.own && this.war.state.own.id;
      const them = (r.factions || []).find(f => f.id !== own) || {};
      const us = (r.factions || []).find(f => f.id === own) || {};
      wars.set(r.id, { ...(wars.get(r.id) || {}), id: r.id, start: r.start, end: r.end || 0, opponent: them.name || (wars.get(r.id) || {}).opponent || '', us: us.score || 0, them: them.score || 0, live: !r.end || r.end > now });
    }
    for (const w of wars.values()) {
      if (!w.start || (w.end && w.end < from) || w.start > to) continue;
      out.push({ key: `war:${w.id}`, kind: 'war', title: `Ranked war vs ${w.opponent || 'unknown'}`, start: w.start, end: w.end || Math.max(w.start, now), open: !w.end, war: w });
    }
    for (const ev of this.faction.events || []) {
      const dur = Math.max(0, (ev.end || ev.start) - ev.start);
      for (const occ of expand(ev, from, to)) {
        const rs = (ev.rsvps && ev.rsvps[occ]) || {};
        const by = { yes: [], maybe: [], no: [] };
        for (const [pid, x] of Object.entries(rs)) if (by[x.s]) by[x.s].push({ id: Number(pid), name: x.n });
        const mineR = rs[this.faction.me];
        out.push({ key: `fac:${ev.id}:${occ}`, kind: 'faction', id: ev.id, occ, seriesStart: ev.start, title: ev.title, desc: ev.desc, start: occ, end: occ + dur, allDay: !!ev.allDay, cat: ev.cat, link: ev.link, repeat: ev.repeat, rsvp: ev.rsvp !== false, rsvps: by, mine: mineR ? mineR.s : '', by: ev.createdBy, updatedBy: ev.updatedBy });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  // Reminders: before faction events you're going to (or maybe), and Torn's own events starting.
  remind(now) {
    const mins = Number(this.store.get('calendar.remind'));
    const tornOn = !!this.store.get('calendar.tornAlerts');
    if (!(mins > 0) && !tornOn) return;
    const sent = this.store.get('calendar.reminded') || {};
    let changed = false;
    for (const it of this.items(now)) {
      let at, title, body, url;
      if (it.kind === 'faction' && mins > 0 && (it.mine === 'yes' || it.mine === 'maybe')) {
        at = it.start - mins * 60e3;
        title = `${it.title} in ${mins} min`;
        body = `${new Date(it.start).toISOString().slice(11, 16)} TCT${it.desc ? ` · ${it.desc.slice(0, 120)}` : ''}`;
        url = it.link || '';
      } else if ((it.kind === 'torn' || it.kind === 'comp') && tornOn && !it.personal) {
        at = it.start;
        title = `${it.title} has started`;
        body = it.desc.slice(0, 160);
        url = 'https://www.torn.com/calendar.php';
      } else continue;
      // Only around the moment itself, so opening the app late doesn't fire a pile of old ones.
      if (now < at || now - at > 10 * 60e3 || sent[it.key]) continue;
      sent[it.key] = now;
      changed = true;
      this.notify(title, body, url, 'calendar');
    }
    if (changed) {
      for (const k of Object.keys(sent)) if (now - sent[k] > 14 * DAY) delete sent[k];
      this.store.set('calendar.reminded', sent);
    }
  }

  tick(now) {
    if (this.api.hasKey()) {
      if (!this.busy.torn && now - this.torn.at >= TORN_EVERY) this.fetchTorn(now);
      if (!this.busy.wars && now - this.wars.at >= WARS_EVERY) this.fetchWars(now);
    }
    const every = this.viewing('calendar') ? FACTION_VIEWING : FACTION_EVERY;
    if (!this.busy.faction && now - this.faction.at >= every) this.fetchFaction(now).catch(() => { this.busy.faction = false; });
    if (now - this.remindAt >= 30e3) { this.remindAt = now; try { this.remind(now); } catch (e) { console.error(e); } }
  }

  refresh() {
    this.torn = { ...this.torn, at: 0 };
    this.wars = { ...this.wars, at: 0 };
    this.faction = { ...this.faction, at: 0 };
  }

  emitSoon() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit('state'); }, 200);
  }

  snapshot() {
    return {
      items: this.items(), canEdit: this.faction.canEdit, signedIn: this.sync.signedIn(), me: this.faction.me,
      error: this.faction.error, tornAt: this.torn.at, factionAt: this.faction.at, mine: this.torn.mine,
      categories: CATEGORIES, repeats: REPEATS,
    };
  }
}

module.exports = { CalendarFeature, expand, isOccurrence, CATEGORIES, REPEATS };
