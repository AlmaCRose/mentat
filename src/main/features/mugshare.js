'use strict';
// Mug sharing (the user's request, 2026-12-09): the pieces Mugger (features/mugger.js) and the Mugger
// userscript (web/pda/mentat-mugger.user.js keeps a copy of these) use to turn your own mugs into the
// faction's mug log (server/mugs.js). Opt-in; read with your own key on your own device:
//   /v2/user/attacks (Limited): your outgoing attacks; result "Mugged" is a mug.
//   /v2/torn/attacklog?log=<code> (Public): the fight, ending "Someone mugged X for $6,002 (+3.81)"
//     (seen live 2026-12-09; "Someone" when stealthed). Its lines name who acted and with what item.
// Where you were comes from your own status, kept as a short log of places with times (tripLog).

const MUG_LINE = /\bmugged\b.*?\bfor \$([\d,]+)/i;
const PLACE_GAP = 3 * 60e3; // status is read about once a minute: a mug this close to a reading counts
const PLACE_KEEP = 40 * 86400e3;
const SNAP_KEEP = 86400e3;

// The fight from Torn's attack log for one mug (sorted newest first, so the mug line is on the page).
function parseMugLog(resp, targetId) {
  const al = resp && resp.attacklog;
  if (!al) return null;
  const log = Array.isArray(al.log) ? al.log : [];
  let amt = null;
  for (const x of log) {
    if (!x || x.action !== 'mug') continue;
    const m = MUG_LINE.exec(String(x.text || ''));
    if (m) amt = Number(m[1].replace(/,/g, ''));
  }
  const sum = Array.isArray(al.summary) ? al.summary : [];
  const them = sum.find(s => s && Number(s.id) === Number(targetId)) || {};
  const us = sum.find(s => s && s !== them) || {};
  const tw = [];
  for (const x of log) {
    const a = x && x.attacker;
    const name = a && Number(a.id) === Number(targetId) && a.item && a.item.name;
    if (name && !tw.includes(name)) tw.push(String(name));
  }
  return {
    amt,
    fight: {
      turns: log.length, hits: Number(us.hits) || 0, miss: Number(us.misses) || 0, dmg: Number(us.damage) || 0,
      thits: Number(them.hits) || 0, tmiss: Number(them.misses) || 0, tdmg: Number(them.damage) || 0, tw: tw.slice(0, 4),
    },
  };
}

// Where you were: { c, from, to } stays, from your status readings ('' = flying or not known).
function notePlace(log, place, now = Date.now()) {
  const out = (log || []).filter(e => now - e.to < PLACE_KEEP);
  const last = out[out.length - 1];
  if (!place) { if (last) last.open = false; return out; }
  if (last && last.open && last.c === place && now - last.to < 15 * 60e3) last.to = now;
  else { if (last) last.open = false; out.push({ c: place, from: now, to: now, open: true }); }
  return out.slice(-200);
}
function placeAt(log, ms) {
  for (let i = (log || []).length - 1; i >= 0; i--) {
    const e = log[i];
    if (ms >= e.from - PLACE_GAP && ms <= e.to + PLACE_GAP) return e.c;
  }
  return '';
}

// What Mugger knew about them from a scan (kept a day, newest last; the one before the mug is sent).
function noteSnap(p, snap, now = Date.now()) {
  p.snaps = (p.snaps || []).filter(s => now - s.at < SNAP_KEEP).concat(snap).slice(-4);
}
function snapBefore(p, ms) {
  const list = (p && p.snaps) || [];
  for (let i = list.length - 1; i >= 0; i--) if (list[i].at <= ms + 60e3) return list[i];
  return null;
}

// One mug, ready for the server (server/mugs.js checks every field again).
function mugRecord(a, parsed, { country = '', looting = 0, plunder = 0, pre = null } = {}) {
  const d = a.defender || {};
  const f = d.faction || null;
  const mod = a.modifiers || {};
  const fx = (Array.isArray(a.finishing_hit_effects) ? a.finishing_hit_effects : []).map(e => (e && e.name ? `${e.name}:${Number(e.value) || 0}` : String(e || ''))).filter(Boolean);
  // The Plunder actually used: the finishing hit's own bonus when it had one, else your setting.
  const pl = (Array.isArray(a.finishing_hit_effects) ? a.finishing_hit_effects : []).find(e => e && e.name === 'plunder');
  return {
    id: a.id, code: a.code, at: a.started, end: a.ended,
    t: d.id, tn: d.name || '', tl: d.level || 0, tf: f ? f.id : 0, tfn: f ? f.name : '',
    amt: parsed ? parsed.amt : null, resp: Number(a.respect_gain) || 0,
    st: !!a.is_stealthed, ff: mod.fair_fight ?? null, ovs: mod.overseas ?? null, ch: Number(a.chain) || 0, fx,
    c: country || '', fight: parsed ? parsed.fight : null,
    mult: { loot: looting || 0, plu: pl ? Number(pl.value) || 0 : plunder || 0 },
    pre,
  };
}

module.exports = { parseMugLog, notePlace, placeAt, noteSnap, snapBefore, mugRecord, MUG_LINE };
