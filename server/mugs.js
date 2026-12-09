'use strict';
// Faction mug log (the user's request, 2026-12-09): members who opt in share the mugs they make, read
// from Torn with their own key on their own device (Mugger: /v2/user/attacks for the mug, then
// /v2/torn/attacklog for the amount, "Someone mugged X for $6,002 (+3.81)", seen live 2026-12-09).
// Torn's API rules keep a key's data confidential "unless permitted by the key owner", so it's opt-in
// with Torn's ToS table shown first (as energy sharing), and turning it off deletes that member's mugs.
//
// Kept for good (the point is to build up data): one JSON line per mug in mugs.jsonl (appended, so it
// grows without rewriting), who shares and how far their device has read in mugshare.json. The server
// adds what its market database knew about the target when the mug arrived (trader scores).

const fs = require('fs');
const path = require('path');
const { Store } = require('../src/main/store');

const COUNTRIES = ['Mexico', 'Cayman Islands', 'Canada', 'Hawaii', 'United Kingdom', 'Argentina', 'Switzerland', 'Japan', 'China', 'UAE', 'South Africa', 'Torn'];
const BACKFILL = 30 * 86400; // a member who turns sharing on shares their mugs of the last 30 days too
const MAX_BATCH = 50;
const MUG = { base: [0.05, 0.10], loot: 0.05, clothing: 0.25 }; // Torn wiki "Mug" (as features/mugger.js)

const fail = (status, message) => Object.assign(new Error(message), { status });
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const int = (v, lo, hi) => { const n = num(v, lo, hi); return n === null ? null : Math.round(n); };
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max) : '');
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pctl = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// The mugger's share of the target's cash on hand (5-10% × Masterful Looting/Plunder, ×0.25 at a 7★
// Clothing Store when the scan before the mug saw one), so a mug's amount gives the cash it came from.
function takeShare(r) {
  const m = r.mult || {};
  const k = (1 + (m.loot || 0) * MUG.loot + (m.plu || 0) / 100) * (r.pre && r.pre.job && r.pre.job.cl && r.pre.job.r >= 7 ? MUG.clothing : 1);
  return [MUG.base[0] * k, MUG.base[1] * k];
}
function impliedCash(r) {
  if (!(r.amt > 0)) return null;
  const [lo, hi] = takeShare(r);
  return { lo: r.amt / hi, hi: r.amt / lo, mid: r.amt / ((lo + hi) / 2) };
}

// One mug from a member's device, checked field by field (anything odd is dropped, not trusted).
function clean(x, pid, name, now) {
  if (!x || typeof x !== 'object') return null;
  const id = int(x.id, 1, 1e12);
  const t = int(x.t, 1, 1e10);
  const at = int(x.at, 1.5e9, now / 1000 + 300);
  if (!id || !t || !at) return null;
  const r = {
    id, code: /^[a-f0-9]{8,64}$/i.test(String(x.code || '')) ? String(x.code) : '',
    at, end: int(x.end, at, at + 3600) || at,
    by: pid, bn: str(name, 40),
    t, tn: str(x.tn, 40), tl: int(x.tl, 1, 100) || 0, tf: int(x.tf, 1, 1e8) || 0, tfn: str(x.tfn, 60),
    amt: x.amt === null ? null : int(x.amt, 0, 1e13), resp: num(x.resp, 0, 1e5) || 0,
    st: !!x.st, ff: num(x.ff, 0, 10), ovs: num(x.ovs, 0, 10), ch: int(x.ch, 0, 1e6) || 0,
    fx: Array.isArray(x.fx) ? x.fx.map(v => str(v, 20)).filter(Boolean).slice(0, 6) : [],
    c: COUNTRIES.includes(x.c) ? x.c : '',
    rx: now,
  };
  const f = x.fight;
  if (f && typeof f === 'object') {
    r.fight = {
      turns: int(f.turns, 0, 1000) || 0, hits: int(f.hits, 0, 1000) || 0, miss: int(f.miss, 0, 1000) || 0, dmg: int(f.dmg, 0, 1e8) || 0,
      thits: int(f.thits, 0, 1000) || 0, tmiss: int(f.tmiss, 0, 1000) || 0, tdmg: int(f.tdmg, 0, 1e8) || 0,
      tw: Array.isArray(f.tw) ? f.tw.map(v => str(v, 60)).filter(Boolean).slice(0, 4) : [],
    };
  }
  const m = x.mult;
  r.mult = { loot: (m && int(m.loot, 0, 10)) || 0, plu: (m && int(m.plu, 20, 49)) || 0 };
  const p = x.pre;
  if (p && typeof p === 'object') {
    const pre = { at: int(p.at, 1.5e12, now + 300e3) || 0 };
    if (Array.isArray(p.life)) { const c = int(p.life[0], 0, 1e7), mx = int(p.life[1], 1, 1e7); if (c !== null && mx) pre.life = [c, mx]; }
    pre.state = str(p.state, 20);
    if (p.job && typeof p.job === 'object') pre.job = p.job.city ? { city: str(p.job.city, 40) } : { co: str(p.job.co, 60), r: int(p.job.r, 0, 10) || 0, cl: !!p.job.cl };
    pre.don = str(p.don, 30);
    pre.trips = int(p.trips, 0, 1e6);
    pre.here = int(p.here, 0, 1e6);
    pre.ff = num(p.ff, 0, 10);
    pre.bs = num(p.bs, 0, 1e15);
    pre.last = str(p.last, 10);
    if (p.cash && typeof p.cash === 'object') {
      const amt = int(p.cash.amt, 0, 1e13);
      if (amt) pre.cash = { k: p.cash.k === 'likely' ? 'likely' : 'guess', item: str(p.cash.item, 60), amt, conf: num(p.cash.conf, 0, 1) || 0 };
    }
    if (pre.at && pre.at <= at * 1000 + 60e3) r.pre = pre; // only a scan from before the mug
  }
  return r;
}

class MugLog {
  constructor({ dataDir, log = () => {} }) {
    this.file = path.join(dataDir, 'mugs.jsonl');
    this.log = log;
    this.share = new Store(path.join(dataDir, 'mugshare.json'), { members: {} }, { debounceMs: 5000 });
    this.mugs = new Map();
    this.rev = 0;
    try {
      for (const line of fs.readFileSync(this.file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try { const r = JSON.parse(line); if (r && r.id) this.mugs.set(r.id, r); } catch (e) { /* a torn last line */ }
      }
    } catch (e) { if (e.code !== 'ENOENT') log('Mug log unreadable:', e.message); }
  }

  flush() { if (this.share.timer) this.share.flush(); }

  me(pid) {
    const s = this.share.data.members[pid];
    let n = 0, sum = 0;
    for (const r of this.mugs.values()) if (r.by === pid) { n++; sum += r.amt || 0; }
    return { on: !!s, at: s ? s.at : 0, seen: s ? s.seen : 0, n, sum };
  }

  // Turning sharing on starts the device reading 30 days back; turning it off deletes their mugs.
  setShare(pid, name, on, now = Date.now()) {
    const m = this.share.data.members;
    if (on) {
      if (!m[pid]) m[pid] = { at: now, name: str(name, 40), seen: Math.floor(now / 1000) - BACKFILL };
    } else {
      delete m[pid];
      let gone = 0;
      for (const [id, r] of this.mugs) if (r.by === pid) { this.mugs.delete(id); gone++; }
      if (gone) this.rewrite();
      this.rev++;
    }
    this.share.set('members', m);
    return this.me(pid);
  }

  rewrite() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, [...this.mugs.values()].map(r => JSON.stringify(r)).join('\n') + (this.mugs.size ? '\n' : ''));
    fs.renameSync(tmp, this.file);
  }

  // A member's device sends what it read: mugs (new ones kept) and how far through their attacks it got.
  add(pid, name, body, enrich = () => null, now = Date.now()) {
    const s = this.share.data.members[pid];
    if (!s) throw fail(403, 'Mug sharing is off for you.');
    const list = Array.isArray(body && body.mugs) ? body.mugs.slice(0, MAX_BATCH) : [];
    const lines = [];
    for (const x of list) {
      const r = clean(x, pid, name, now);
      if (!r || this.mugs.has(r.id)) continue;
      try { const tr = enrich(r); if (tr) r.tr = tr; } catch (e) { /* without */ }
      this.mugs.set(r.id, r);
      lines.push(JSON.stringify(r));
    }
    if (lines.length) { fs.appendFileSync(this.file, lines.join('\n') + '\n'); this.rev++; }
    const seen = int(body && body.seen, 0, now / 1000 + 300);
    if (seen && seen > s.seen) s.seen = seen;
    if (name) s.name = str(name, 40);
    this.share.set('members', this.share.data.members);
    return { added: lines.length, ...this.me(pid) };
  }

  // One target's mugs by the faction (Mugger's scan card), newest first.
  target(id) {
    const list = [...this.mugs.values()].filter(r => r.t === id).sort((a, b) => b.at - a.at);
    const amts = list.map(r => r.amt).filter(v => v > 0);
    const cash = list.map(impliedCash).filter(Boolean).map(c => c.mid);
    return {
      id, n: list.length, sum: amts.reduce((a, v) => a + v, 0), max: amts.length ? Math.max(...amts) : 0,
      cashMed: median(cash),
      list: list.slice(0, 10).map(r => ({ at: r.at, amt: r.amt, c: r.c, by: r.bn, st: r.st, cash: impliedCash(r) })),
    };
  }

  // Everything put together (days: 0 = all), for whatever uses it later.
  summary(days = 0, now = Date.now()) {
    const from = days ? now / 1000 - days * 86400 : 0;
    const all = [...this.mugs.values()].filter(r => r.at >= from);
    const known = all.filter(r => r.amt > 0);
    const amts = known.map(r => r.amt);
    const group = (rows, keyOf) => {
      const g = new Map();
      for (const r of rows) { const k = keyOf(r); if (k === null || k === undefined) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
      return g;
    };
    const stats = rows => { const a = rows.map(r => r.amt).filter(v => v > 0); return { n: rows.length, sum: a.reduce((x, v) => x + v, 0), med: median(a), max: a.length ? Math.max(...a) : 0 }; };
    const byCountry = [...group(all, r => r.c || 'Unknown')].map(([c, rows]) => ({ c, ...stats(rows), cashMed: median(rows.map(impliedCash).filter(Boolean).map(x => x.mid)) })).sort((a, b) => b.sum - a.sum);
    const byHour = Array.from({ length: 24 }, (_, h) => { const rows = all.filter(r => new Date(r.at * 1000).getUTCHours() === h); return { h, ...stats(rows) }; });
    const byTrader = [...group(all, r => (r.tr ? (r.tr.known ? r.tr.level || 'none' : 'not in database') : 'unknown'))].map(([level, rows]) => ({ level, ...stats(rows) }));
    const byMember = [...group(all, r => r.by)].map(([by, rows]) => ({ by, name: rows[0].bn, ...stats(rows) })).sort((a, b) => b.sum - a.sum);
    const topTargets = [...group(known, r => r.t)].map(([t, rows]) => {
      const cs = group(rows, r => r.c || null);
      const c = [...cs].sort((a, b) => b[1].length - a[1].length)[0];
      return { t, name: rows.sort((a, b) => b.at - a.at)[0].tn, ...stats(rows), last: Math.max(...rows.map(r => r.at)), c: c ? c[0] : '' };
    }).sort((a, b) => b.sum - a.sum).slice(0, 25);
    // How Mugger's cash estimate before the mug compares with the cash the mug implies (implied ÷ estimate).
    const pred = {};
    for (const r of known) {
      const ic = impliedCash(r);
      if (!r.pre || !r.pre.cash || !ic) continue;
      (pred[r.pre.cash.k] ||= []).push(ic.mid / r.pre.cash.amt);
    }
    const prediction = Object.fromEntries(Object.entries(pred).map(([k, a]) => [k, { n: a.length, med: median(a), p25: pctl(a, 0.25), p75: pctl(a, 0.75) }]));
    return {
      days, n: all.length, amounts: known.length, sum: amts.reduce((a, v) => a + v, 0), med: median(amts), p90: pctl(amts, 0.9), max: amts.length ? Math.max(...amts) : 0,
      members: new Set(all.map(r => r.by)).size, targets: new Set(all.map(r => r.t)).size, sharing: Object.keys(this.share.data.members).length,
      first: all.length ? Math.min(...all.map(r => r.at)) : 0, last: all.length ? Math.max(...all.map(r => r.at)) : 0,
      byCountry, byHour, byTrader, byMember, topTargets, prediction,
      recent: all.sort((a, b) => b.at - a.at).slice(0, 25).map(r => ({ at: r.at, t: r.t, tn: r.tn, amt: r.amt, c: r.c, by: r.bn })),
    };
  }

  syncNames(nameOf) {
    let n = 0;
    for (const [pid, s] of Object.entries(this.share.data.members)) { const name = nameOf(Number(pid)); if (name && s.name !== name) { s.name = name; n++; } }
    if (n) this.share.set('members', this.share.data.members);
    return n;
  }
}

module.exports = { MugLog, clean, impliedCash, BACKFILL };
