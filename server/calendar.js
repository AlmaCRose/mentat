'use strict';
// Faction calendar events (the user's request, 2026-12-04): leadership adds them like a normal
// calendar (one-off or repeating daily, weekly or monthly; a single date of a repeating event can
// be dropped), every member sees them in the app's Calendar tab and can RSVP to each date: going,
// maybe or can't. Torn's own events and the faction's wars are added by the app itself
// (src/main/features/calendar.js), which also shares expand() with this file, so both agree on a
// repeating event's dates. Kept in calendar.json (in the backups).

const path = require('path');
const { Store } = require('../src/main/store');
const { expand, isOccurrence, CATEGORIES, REPEATS } = require('../src/main/features/calendar');

const MAX_EVENTS = 500;
const DAY = 86400e3;
const fail = (status, message) => Object.assign(new Error(message), { status });
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const STATUSES = ['yes', 'maybe', 'no'];

class FactionCalendar {
  constructor({ dataDir }) {
    this.db = new Store(path.join(dataDir, 'calendar.json'), { events: {} }, { debounceMs: 2000 });
  }

  // Every event that still has a date from 120 days ago on (older ones are tidied away).
  list(now = Date.now()) {
    return Object.values(this.db.data.events || {}).filter(ev => expand(ev, now - 120 * DAY, now + 5 * 365 * DAY).length || ev.start > now);
  }

  // Add (no id) or change an event. Changing the dates of a repeating event keeps the RSVPs of
  // dates that are still in it.
  save(input, by, now = Date.now()) {
    if (!input || typeof input !== 'object') throw fail(400, 'Nothing to save.');
    const all = this.db.data.events || {};
    const old = input.id ? all[String(input.id)] : null;
    if (input.id && !old) throw fail(404, 'That event is gone (someone deleted it).');
    if (!old && Object.keys(all).length >= MAX_EVENTS) throw fail(400, `The calendar holds up to ${MAX_EVENTS} events: delete some old ones first.`);
    const title = str(input.title, 80).trim();
    if (!title) throw fail(400, 'Give the event a title.');
    const start = Math.floor(Number(input.start));
    let end = Math.floor(Number(input.end) || start);
    if (!Number.isFinite(start) || start < now - 365 * DAY || start > now + 3 * 365 * DAY) throw fail(400, 'Pick a start date within the next three years.');
    if (end < start) throw fail(400, 'The end is before the start.');
    if (end - start > 31 * DAY) throw fail(400, 'An event can last at most 31 days.');
    const every = REPEATS.includes(input.repeat && input.repeat.every) ? input.repeat.every : 'none';
    const until = every === 'none' ? 0 : Math.max(0, Math.floor(Number(input.repeat && input.repeat.until) || 0));
    if (until && until < start) throw fail(400, 'The repeat ends before the event starts.');
    const link = str(input.link, 300).trim();
    if (link && !/^https:\/\/[^\s]+$/i.test(link)) throw fail(400, 'Links need to start with https:// (a Torn page, say).');
    const ev = {
      id: old ? old.id : `e${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      title, desc: str(input.desc, 2000), start, end, allDay: !!input.allDay,
      cat: CATEGORIES.includes(input.cat) ? input.cat : 'other', link,
      repeat: { every, until }, rsvp: input.rsvp !== false,
      skip: old ? (old.skip || []).filter(t => isOccurrence({ start, end, repeat: { every, until } }, t)) : [],
      createdBy: old ? old.createdBy : str(by, 40), createdAt: old ? old.createdAt : now,
      updatedBy: str(by, 40), updatedAt: now,
      rsvps: {},
    };
    // RSVPs: kept for dates that are still dates of the event.
    for (const [occ, map] of Object.entries((old && old.rsvps) || {})) if (isOccurrence(ev, Number(occ))) ev.rsvps[occ] = map;
    this.db.set('events', { ...all, [ev.id]: ev });
    return ev;
  }

  // Delete an event, or (occ given, a repeating event) just that date.
  remove(id, occ) {
    const all = { ...(this.db.data.events || {}) };
    const ev = all[String(id)];
    if (!ev) throw fail(404, 'That event is gone already.');
    if (occ && ev.repeat && ev.repeat.every !== 'none') {
      if (!isOccurrence(ev, Number(occ))) throw fail(400, "That isn't one of the event's dates.");
      all[ev.id] = { ...ev, skip: [...new Set([...(ev.skip || []), Number(occ)])] };
      delete all[ev.id].rsvps[occ];
    } else delete all[ev.id];
    this.db.set('events', all);
  }

  // A member's answer for one date: 'yes', 'maybe', 'no', or null to take it back.
  rsvp(id, occ, pid, name, status, now = Date.now()) {
    const all = this.db.data.events || {};
    const ev = all[String(id)];
    if (!ev) throw fail(404, 'That event is gone (someone deleted it).');
    if (ev.rsvp === false) throw fail(400, "This event doesn't take RSVPs.");
    occ = Number(occ);
    if (!isOccurrence(ev, occ) || (ev.skip || []).includes(occ)) throw fail(400, "That isn't one of the event's dates.");
    if (!pid) throw fail(400, 'Sign in with your API key to RSVP.');
    const map = { ...((ev.rsvps || {})[occ] || {}) };
    if (status === null || status === '') delete map[pid];
    else if (STATUSES.includes(status)) map[pid] = { s: status, n: str(name, 40), at: now };
    else throw fail(400, 'Going, maybe or can\'t?');
    const rsvps = { ...(ev.rsvps || {}), [occ]: map };
    if (!Object.keys(map).length) delete rsvps[occ];
    this.db.set('events', { ...all, [ev.id]: { ...ev, rsvps } });
  }

  // Names changed on Torn (the user's report, 2026-12-04: an old name stayed after a name change):
  // nameOf(pid) gives a player's current name ('' = unknown); stored names that differ are updated.
  syncNames(nameOf) {
    let n = 0;
    for (const ev of Object.values(this.db.data.events || {})) {
      for (const map of Object.values(ev.rsvps || {})) for (const [pid, r] of Object.entries(map)) { const name = nameOf(Number(pid)); if (name && r.n !== name) { r.n = name; n++; } }
    }
    if (n) this.db.save();
    return n;
  }

  flush() { this.db.flush(); }
}

module.exports = { FactionCalendar };
