'use strict';
// Gym tab (the user's request, 2026-12-10/12): weekly battle stat gains since signup, happy jumps and
// gym energy (ui/gym.js, ui/gym-math.js).
//
// Gym logs need a Full Access key; Torn's daily personal-stat snapshots work with a Limited one:
// /v2/user/personalstats?stat=…&timestamp=T gives each stat's latest snapshot at or before T. A
// snapshot stamped D 00:00 TCT holds the value at the END of day D (verified 2026-12-10: the signup
// day's snapshot already had that evening's trains; yesterday's is there the next morning).
//
// Your own key, the lowest priority, one request at a time and at most one every PACE_MS (one
// snapshot a request, saved on this device as it goes, gym.json):
//   1. Your signup day and the last day (Sunday) of every week since: the weekly view.
//   2. Every other day, newest first, back DAILY_DAYS: the daily view (jump days, stats per energy).
// Then one request a day. It starts the first time the tab opens and carries on until it's done.

const { Store } = require('../store');

const STATS = 'strength,defense,speed,dexterity,gymenergy,exttaken,boostersused,xantaken,refills,energydrinkused';
const FIELDS = STATS.split(',');
const DAY = 86400e3;
const DAILY_DAYS = 730;
const PACE_MS = 3000;
const SETTLE_MS = 6 * 3600e3; // a day's snapshot read this long after the day ended is final
const RECHECK_MS = 3600e3;
const RETRY_MS = 5 * 60e3;
const PRIORITY = 9;

const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
const dayMs = key => Date.parse(`${key}T00:00:00Z`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

class GymFeature {
  constructor({ api, user, dataDir }) {
    this.api = api;
    this.user = user;
    // snaps: { 'YYYY-MM-DD': { at, v: { strength, … } } } (at: when it was read)
    this.db = new Store(`${dataDir}/gym.json`, { player: 0, signup: 0, snaps: {} }, { debounceMs: 3000 });
    this.running = false;
    this.err = '';
    this.errAt = 0;
    this.need = 0;
  }

  meId() { return (this.user && this.user.state && this.user.state.data && this.user.state.data.me && this.user.state.data.me.id) || 0; }

  // Days still to read, in order: weekly first, then daily (newest first).
  todo(now) {
    const signup = this.db.data.signup;
    if (!signup) return [];
    const first = dayMs(dayKey(signup));
    const last = dayMs(dayKey(now)) - DAY; // yesterday: today's snapshot comes tomorrow
    if (last < first) return [];
    const snaps = this.db.data.snaps;
    // Read and final, or read in the last hour (yesterday's, early in the day: again later).
    const done = k => { const s = snaps[k]; return s && (s.at >= dayMs(k) + DAY + SETTLE_MS || now - s.at < RECHECK_MS); };
    const weekly = [first, last, Math.max(first, last - 7 * DAY)]; // + a week before yesterday: the last 7 days
    for (let t = last; t > first; t -= DAY) if (new Date(t).getUTCDay() === 0) weekly.push(t);
    const daily = [];
    for (let t = last; t >= Math.max(first, last - DAILY_DAYS * DAY); t -= DAY) daily.push(t);
    const out = [];
    for (const t of [...weekly.sort((a, b) => b - a), ...daily]) { const k = dayKey(t); if (!done(k) && !out.includes(k)) out.push(k); }
    this.need = new Set([...weekly, ...daily].map(dayKey)).size;
    return out;
  }

  async read(key) {
    const ts = Math.floor((dayMs(key) + DAY / 2) / 1000); // midday: that day's snapshot, whatever the clock
    const d = await this.api.request(`/v2/user/personalstats?stat=${STATS}&timestamp=${ts}`, { priority: PRIORITY, soft: [16] });
    const v = {};
    for (const s of d.personalstats || []) if (FIELDS.includes(s.name)) v[s.name] = Number(s.value) || 0;
    this.db.data.snaps[key] = { at: Date.now(), v };
    this.db.save();
  }

  async run() {
    if (this.running) return;
    this.running = true;
    this.err = '';
    try {
      const me = this.meId();
      if (me && this.db.data.player && this.db.data.player !== me) Object.assign(this.db.data, { player: 0, signup: 0, snaps: {} }); // another account
      if (!this.db.data.signup) {
        const p = await this.api.request('/v2/user/profile', { priority: PRIORITY });
        const pr = (p && p.profile) || {};
        this.db.data.signup = (Number(pr.signed_up) || 0) * 1000;
        this.db.data.player = Number(pr.id) || me;
        this.db.save();
      }
      for (;;) {
        const next = this.todo(Date.now())[0];
        if (!next) break;
        await this.read(next);
        await sleep(PACE_MS);
      }
    } catch (e) {
      this.err = e && e.code === 16 ? "Your key can't read personal stats." : String((e && e.message) || e);
      this.errAt = Date.now();
    } finally { this.running = false; }
  }

  // Everything the tab shows; starts or resumes reading.
  data() {
    if (!this.api.hasKey()) throw new Error('Add your Torn API key in Settings first.');
    if (!this.running && (!this.err || Date.now() - this.errAt > RETRY_MS)) this.run();
    const snaps = Object.entries(this.db.data.snaps).map(([date, s]) => ({ date, ...s.v })).sort((a, b) => (a.date < b.date ? -1 : 1));
    const left = this.db.data.signup ? this.todo(Date.now()).length : 0;
    return { signup: this.db.data.signup, snaps, running: this.running, left, need: this.need, err: this.err };
  }

  flush() { this.db.flush(); }
}

module.exports = { GymFeature };
