'use strict';
// Toulouse-A-Gotchi playdates (web/pda/toulouse-a-gotchi.user.js; the user's request, 2026-12-13).
// A player's virtual cat can invite another player's cat over: once its owner accepts, the visitor
// shows up in both players' eggs for 30 minutes. Only players who can sign in to this server take
// part (the faction, the allow-list, admins). Invite from the faction list, by player ID, or from
// your pals (everyone you've had a playdate with).
// Stored per player: a pet card (how the cat looks: name, coat, eyes, outfit, level, and the
// owner's Torn name), invites and visits (kept a week after they end), pals. Kept in pets.json.
// The cloud save (the user's follow-up, the same day): the whole cat, so every device you sign in
// on shows the same one. Each upload says which revision it was based on; one based on an older
// revision is refused with the server's copy, and the script keeps whichever was changed last.
// Kept in pet-saves.json.

const path = require('path');
const { Store } = require('../src/main/store');

const VISIT_MS = 30 * 60e3;
const INVITE_MS = 24 * 3600e3;
const KEEP_MS = 7 * 86400e3;
const MAX_OUT = 10;
const MAX_IN = 30;
const MAX_PALS = 50;
const MAX_LIST = 100;
const PER_MINUTE = 60;
const SAVE_MAX = 64 * 1024;

const fail = (status, message) => Object.assign(new Error(message), { status });
const word = v => (/^[a-z]{1,12}$/.test(String(v || '')) ? String(v) : '');
const cleanName = v => String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);

class Pets {
  constructor({ dataDir }) {
    this.db = new Store(path.join(dataDir, 'pets.json'), { pets: {}, invites: {}, pals: {} }, { debounceMs: 2000 });
    this.saves = new Store(path.join(dataDir, 'pet-saves.json'), { saves: {} }, { debounceMs: 3000 });
    this.hits = new Map(); // pid -> [times], a simple per-player limit
  }

  // ---- The cloud save ----
  getSave(pid) {
    const v = this.saves.data.saves[pid];
    return v ? { rev: v.rev, at: v.at, data: v.data } : { rev: 0, at: 0, data: null };
  }

  // base: the revision the upload was made from. force: replace whatever is there (the script's
  // choice after a conflict).
  putSave(pid, base, data, { force = false, now = Date.now() } = {}) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.v !== 1) throw fail(400, 'That save is not a cat.');
    const json = JSON.stringify(data);
    if (json.length > SAVE_MAX) throw fail(413, 'That save is too big.');
    const cur = this.saves.data.saves[pid];
    if (cur && !force && Number(base) !== cur.rev) throw Object.assign(fail(409, 'Changed on another device.'), { save: this.getSave(pid) });
    const rev = (cur ? cur.rev : 0) + 1;
    this.saves.data.saves[pid] = { rev, at: now, data: JSON.parse(json) };
    this.saves.save();
    return { rev, at: now };
  }

  // At most PER_MINUTE requests a minute per player (the script asks once a minute, more while
  // its Friends tab is open).
  limited(pid, now = Date.now()) {
    const mine = (this.hits.get(pid) || []).filter(t => now - t < 60e3);
    if (mine.length >= PER_MINUTE) return true;
    mine.push(now);
    this.hits.set(pid, mine);
    if (this.hits.size > 5000) this.hits.clear();
    return false;
  }

  card(pid) {
    const p = this.db.data.pets[pid];
    return p ? { pid: Number(pid), name: p.name, coat: p.coat, eyeCol: p.eyeCol, outfit: p.outfit, level: p.level, owner: p.owner, shell: p.shell || '', flyBody: p.flyBody || '', trail: p.trail || '', trailColor: p.trailColor || '' } : null;
  }

  // Save how your cat looks (the script sends it when it changes).
  setMe(pid, owner, input, now = Date.now()) {
    if (!input || typeof input !== 'object') throw fail(400, 'Nothing to save.');
    const o = input.outfit && typeof input.outfit === 'object' ? input.outfit : {};
    this.db.data.pets[pid] = {
      name: cleanName(input.name) || 'Toulouse',
      coat: word(input.coat) || 'grey',
      eyeCol: word(input.eyeCol) || 'green',
      outfit: { hat: word(o.hat), neck: word(o.neck), face: word(o.face) },
      level: Math.max(1, Math.min(999, Math.floor(Number(input.level) || 1))),
      owner: String(owner || '').slice(0, 40),
      // The colour of the owner's egg (their device's shell), for the frame in friends' lists.
      shell: /^#[0-9a-f]{6}$/i.test(String(input.shell || '')) ? String(input.shell).toLowerCase() : '',
      // How it flies (the body it rides on and the trail), for playdates in the air.
      flyBody: word(input.flyBody),
      trail: word(input.trail),
      trailColor: /^#[0-9a-f]{6}$/i.test(String(input.trailColor || '')) ? String(input.trailColor).toLowerCase() : '',
      at: now,
    };
    this.db.save();
    return this.card(pid);
  }

  // Invites nobody answered expire after a day; finished ones are kept a week, then dropped.
  tidy(now = Date.now()) {
    const all = this.db.data.invites;
    let changed = false;
    for (const [id, v] of Object.entries(all)) {
      const old = v.status === 'pending' ? now > v.at + INVITE_MS + KEEP_MS
        : v.status === 'accepted' ? now > v.endAt + KEEP_MS
          : now > (v.doneAt || v.at) + KEEP_MS;
      if (old) { delete all[id]; changed = true; continue; }
      if (v.status === 'pending' && now > v.at + INVITE_MS) { v.status = 'expired'; v.doneAt = v.at + INVITE_MS; changed = true; }
    }
    if (changed) this.db.save();
  }

  visitOf(pid, now = Date.now()) {
    return Object.values(this.db.data.invites).find(v => v.status === 'accepted' && v.endAt > now && (v.from === pid || v.to === pid)) || null;
  }

  invite(from, toRaw, now = Date.now()) {
    this.tidy(now);
    const to = Math.floor(Number(toRaw));
    if (!Number.isFinite(to) || to <= 0) throw fail(400, 'Enter a Torn player ID.');
    if (to === from) throw fail(400, "That's you.");
    if (!this.db.data.pets[from]) throw fail(400, 'Your cat is still getting ready. Try again in a moment.');
    if (!this.db.data.pets[to]) throw fail(404, "That player hasn't got a cat here yet. They need Toulouse-A-Gotchi and to sign in to playdates.");
    const open = Object.values(this.db.data.invites).filter(v => v.status === 'pending');
    if (open.some(v => (v.from === from && v.to === to) || (v.from === to && v.to === from))) throw fail(409, "There's already an invite between you.");
    if (open.filter(v => v.from === from).length >= MAX_OUT) throw fail(429, `You can have ${MAX_OUT} invites waiting at once.`);
    if (open.filter(v => v.to === to).length >= MAX_IN) throw fail(429, 'That cat has too many invites waiting.');
    const id = `i${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    this.db.data.invites[id] = { id, from, to, at: now, status: 'pending' };
    this.db.save();
    return this.db.data.invites[id];
  }

  answer(pid, id, accept, now = Date.now()) {
    this.tidy(now);
    const v = this.db.data.invites[String(id)];
    if (!v || v.to !== pid || v.status !== 'pending') throw fail(404, 'That invite has gone (cancelled or expired).');
    if (!accept) {
      v.status = 'declined';
      v.doneAt = now;
    } else {
      if (this.visitOf(pid, now) || this.visitOf(v.from, now)) throw fail(409, 'One of you already has a playdate on. Try again when it ends.');
      v.status = 'accepted';
      v.startAt = now;
      v.endAt = now + VISIT_MS;
      this.addPal(pid, v.from, now);
      this.addPal(v.from, pid, now);
    }
    this.db.save();
    return v;
  }

  // Cancel an invite you sent, or end a playdate early (either cat).
  end(pid, id, now = Date.now()) {
    const v = this.db.data.invites[String(id)];
    if (v && v.status === 'pending' && v.from === pid) { v.status = 'cancelled'; v.doneAt = now; }
    else if (v && v.status === 'accepted' && v.endAt > now && (v.from === pid || v.to === pid)) v.endAt = now;
    else throw fail(404, 'Nothing to cancel.');
    this.db.save();
    return v;
  }

  addPal(a, b, now) {
    const pals = this.db.data.pals[a] || (this.db.data.pals[a] = {});
    pals[b] = now;
    const ids = Object.keys(pals).sort((x, y) => pals[y] - pals[x]);
    for (const k of ids.slice(MAX_PALS)) delete pals[k];
  }

  // Everything the script shows: your card, invites both ways, the playdate on now, your faction
  // mates' cats and your pals.
  state(pid, { rosterIds = [], now = Date.now() } = {}) {
    this.tidy(now);
    const inv = Object.values(this.db.data.invites);
    const mine = v => v.from === pid || v.to === pid;
    const visit = this.visitOf(pid, now);
    const other = visit ? (visit.from === pid ? visit.to : visit.from) : 0;
    const pals = Object.entries(this.db.data.pals[pid] || {}).sort((a, b) => b[1] - a[1]).map(([id, at]) => ({ ...this.card(id), lastAt: at })).filter(c => c.name);
    return {
      now,
      me: this.card(pid),
      visit: visit ? { id: visit.id, startAt: visit.startAt, endAt: visit.endAt, host: visit.from, other: this.card(other) } : null,
      incoming: inv.filter(v => v.to === pid && v.status === 'pending').map(v => ({ id: v.id, at: v.at, expires: v.at + INVITE_MS, from: this.card(v.from) })).filter(v => v.from),
      outgoing: inv.filter(v => v.from === pid && v.status === 'pending').map(v => ({ id: v.id, at: v.at, to: this.card(v.to) })).filter(v => v.to),
      // Your invites answered "no" or left to expire in the last day, so the script can say so once.
      answered: inv.filter(v => v.from === pid && ['declined', 'expired'].includes(v.status) && now - (v.doneAt || v.at) < INVITE_MS)
        .map(v => ({ id: v.id, status: v.status, to: this.card(v.to) })).filter(v => v.to),
      faction: rosterIds.map(Number).filter(id => id !== pid && this.db.data.pets[id]).slice(0, MAX_LIST).map(id => this.card(id)),
      pals: pals.slice(0, MAX_LIST),
      recent: inv.filter(v => mine(v) && v.status === 'accepted' && v.endAt <= now).length,
      saveRev: (this.saves.data.saves[pid] || {}).rev || 0,
    };
  }
}

module.exports = { Pets, VISIT_MS, INVITE_MS };
