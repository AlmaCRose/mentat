// ==UserScript==
// @name         Bounty Hunter
// @namespace    mentat.example.com/bounty-hunter
// @version      1.0.7
// @description  Every Torn bounty, sortable by any column, with players in hospital, jail or flying left out, and only targets you can fight (FFScouter, optional). Uses your own API key. Can link to a Mentat server to share status checks with your faction and save API calls. Torn PDA and browsers (Tampermonkey, Violentmonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @connect      mentat.example.com
// @connect      api.torn.com
// @connect      ffscouter.com
// @downloadURL  https://mentat.example.com/pda/bounty-hunter.user.js
// @updateURL    https://mentat.example.com/pda/bounty-hunter.meta.js
// ==/UserScript==

// What it does (the user's request, 2026-12-19): a button over Torn pages opens a list of every open
// bounty, sortable by any column, that leaves out players in hospital, jail, flying or abroad (your
// choice) and, with FFScouter, players estimated above 1.5× your battle stats. Each row has an Attack
// link. It only displays and links: it never reads, changes or clicks anything on Torn's pages.
// Standalone: no Mentat needed. The same logic as Mentat's Bounties tab (src/ui/bounty-math.js, copied
// in below by scripts/pda-build.js).
// Data, only while the list is open, in one Torn tab at a time:
// - The bounty list: Torn's API with YOUR key (/v2/torn/bounties, cached by Torn for 5 minutes, so it's
//   read again only when it can have changed).
// - Each target's status (/user/{id}?selections=profile): only players your filters let through, at
//   most `rate` a minute (20 by default), the top of your list first.
// - Your battle stats (/v2/user/battlestats, Limited key) for the stat cap, every 30 minutes; or type them in.
// - FFScouter (optional, your FFScouter key): fair fight and estimated stats, up to 205 players a
//   request, each refreshed every 6 hours. No Torn calls.
// - Linked to Mentat (optional, faction members): the list and statuses you read go to your faction's
//   Mentat server and you get everyone else's (server/bounties.js), so each player is read once for all.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__bountyHunter) return;
  window.__bountyHunter = true;
  // One copy a page: the single script and "Mentat (all tools)" can both be installed (script managers
  // keep each in its own sandbox, so the page's DOM is what they share).
  if (document.documentElement.hasAttribute('data-bounty-hunter')) return;
  document.documentElement.setAttribute('data-bounty-hunter', '1');

  const VERSION = '1.0.7';
  const SERVER = 'https://mentat.example.com';
  const GUIDE = `${SERVER}/pda/bounty-hunter.html`;
  /* global MENTAT_ALL, mentatKey */
  // In "Mentat (all tools)" (the user's request, 2026-12-19): updates come with that script.
  const IN_ALL = typeof MENTAT_ALL !== 'undefined';
  const SCRIPT_URL = IN_ALL ? MENTAT_ALL.url : `${SERVER}/pda/bounty-hunter.user.js`;
  const SCRIPT_NAME = IN_ALL ? MENTAT_ALL.name : 'Bounty Hunter';
  // The all-in-one's shared API key (hub.js mentatKey): the key you gave any of its tools in a browser.
  const sharedKey = IN_ALL && typeof mentatKey !== 'undefined' ? mentatKey : null;
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_xmlhttpRequest, GM_getValue, GM_setValue, GM */
  const isPda = typeof PDA_httpGet === 'function';
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;
  /* global GM_info */
  const handler = (typeof GM_info !== 'undefined' && GM_info && GM_info.scriptHandler) || (GM4 && GM4.info && GM4.info.scriptHandler) || '';
  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;

  // ==BountyMath== (copied in from src/ui/bounty-math.js by scripts/pda-build.js; edit it there)
  /* exported BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace */
  // Bounty maths (the user's request, 2026-12-19), shared by Mentat's Bounties tab (ui/bounties.js,
  // features/bounties.js), the Bounty Hunter userscript (web/pda/bounty-hunter.user.js, copied in by
  // scripts/pda-build.js) and the Mentat server's shared status pool (server/bounties.js), so all of
  // them sort, filter and pick whom to check the same way.
  //
  // Sources (Torn API v2 spec, torn.com/swagger/openapi.json, read 2026-12-19):
  // - /v2/torn/bounties: target_id, target_name, target_level, lister_id/lister_name (null when
  //   is_anonymous), reward, reason, quantity, valid_until (s). Globally cached 5 minutes.
  // - /user/{id}?selections=profile (v1, it names the faction): status {state, description, details,
  //   until (s)}, life {current, maximum}, last_action {status, timestamp}, faction {faction_id,
  //   faction_name, faction_tag}, level, age.
  //
  // Defaults (the user, 2026-12-19): only players who are Okay, and FFScouter estimates up to 1.5× your
  // battle stats, so status reads go only to players you could fight. Sorted by each bounty's own reward
  // (the user, 2026-12-19: "by individual bounty on each person, not by total bounty amount").

  const BM_STATES = [['Okay', 'Okay'], ['Hospital', 'Hospital'], ['Jail', 'Jail'], ['Traveling', 'Traveling'], ['Abroad', 'Abroad'], ['Unchecked', 'Not checked'], ['NoEst', 'No estimate'], ['Faction', 'My faction']];
  const BM_HIDE = ['Hospital', 'Jail', 'Traveling', 'Abroad'];
  const BM_CAP = 1.5;
  const BM_ORDER = { Okay: 0, Out: 1, Abroad: 2, Traveling: 3, Jail: 4, Hospital: 5, Unchecked: 6, Gone: 7 };
  const BM_FOCUS_FRESH = 60e3; // the rows at the top of your list
  const BM_OTHER_FRESH = 10 * 60e3; // everyone else in range
  const BM_TIMER_GRACE = 3e3; // read a hospital/jail stay again this long after its timer ends

  const bmStrip = (s, max = 200) => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const bmInt = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

  // "1.5m", "500k", "2b" or plain digits.
  function bmAmount(v) {
    const m = String(v || '').trim().toLowerCase().replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)([kmb]?)$/);
    return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1)) : 0;
  }

  // One bounty, as kept everywhere: { id, name, level, lister: { id, name } | null, reward, qty, reason, until (ms) }
  function bmCleanBounty(b) {
    if (!b || typeof b !== 'object') return null;
    const id = bmInt(b.id, 1, 1e10);
    if (!id) return null;
    const l = b.lister && typeof b.lister === 'object' ? { id: bmInt(b.lister.id, 1, 1e10) || 0, name: bmStrip(b.lister.name, 40) } : null;
    return { id, name: bmStrip(b.name, 40), level: bmInt(b.level, 0, 100) || 0, lister: l && l.id ? l : null, reward: bmInt(b.reward, 0, 1e13) || 0, qty: bmInt(b.qty, 1, 1e4) || 1, reason: bmStrip(b.reason, 200), until: bmInt(b.until, 0, 1e14) || 0 };
  }
  function bmParseBounties(d) {
    return ((d && d.bounties) || []).map(b => bmCleanBounty({
      id: b.target_id, name: b.target_name, level: b.target_level,
      lister: b.is_anonymous ? null : { id: b.lister_id, name: b.lister_name },
      reward: b.reward, qty: b.quantity, reason: b.reason, until: (Number(b.valid_until) || 0) * 1000,
    })).filter(Boolean);
  }

  // A target's status record: { at, name, level, age, status: { state, description, details, until (ms) }, life, last: { status, at }, faction }
  function bmParseProfile(d, now) {
    const st = (d && d.status) || {};
    const f = (d && d.faction) || {};
    return bmCleanPerson({
      at: now, name: d.name, level: d.level, age: d.age,
      status: { state: st.state, description: st.description, details: st.details, until: (Number(st.until) || 0) * 1000 },
      life: d.life ? { current: d.life.current, maximum: d.life.maximum } : null,
      last: d.last_action ? { status: d.last_action.status, at: (Number(d.last_action.timestamp) || 0) * 1000 } : null,
      faction: f.faction_id ? { id: f.faction_id, name: f.faction_name, tag: f.faction_tag } : null,
    }, now);
  }
  // Checked field by field (records also come from other members through the server): anything odd is dropped.
  const BM_STATE_OK = /^[A-Z][A-Za-z]{1,19}$/; // Okay, Hospital, Jail, Federal, Traveling, Abroad, Fallen…; Gone = not found
  function bmCleanPerson(x, now = Date.now()) {
    if (!x || typeof x !== 'object') return null;
    const at = bmInt(x.at, 1.5e12, now + 60e3);
    const s = x.status && typeof x.status === 'object' ? x.status : {};
    const state = BM_STATE_OK.test(String(s.state || '')) ? String(s.state) : '';
    if (!at || !state) return null;
    const life = x.life && typeof x.life === 'object' ? { current: bmInt(x.life.current, 0, 1e8) || 0, maximum: bmInt(x.life.maximum, 0, 1e8) || 0 } : null;
    const last = x.last && typeof x.last === 'object' ? { status: /^(Online|Idle|Offline)$/.test(String(x.last.status)) ? String(x.last.status) : '', at: bmInt(x.last.at, 0, now + 60e3) || 0 } : null;
    const f = x.faction && typeof x.faction === 'object' && bmInt(x.faction.id, 1, 1e8) ? { id: bmInt(x.faction.id, 1, 1e8), name: bmStrip(x.faction.name, 60), tag: bmStrip(x.faction.tag, 10) } : null;
    return {
      at, name: bmStrip(x.name, 40), level: bmInt(x.level, 0, 100) || 0, age: bmInt(x.age, 0, 1e5) || 0,
      status: { state, description: bmStrip(s.description, 120), details: bmStrip(s.details, 160), until: bmInt(s.until, 0, 1e14) || 0 },
      life, last, faction: f,
    };
  }
  // Merge records (yours or other members'): the newer reading of each player wins. -> how many changed
  function bmMerge(people, incoming, now = Date.now()) {
    let n = 0;
    for (const [id, x] of Object.entries(incoming || {})) {
      if (!bmInt(id, 1, 1e10)) continue;
      const r = bmCleanPerson(x, now);
      if (r && (!people[id] || people[id].at < r.at)) { people[id] = r; n++; }
    }
    return n;
  }

  // The state a row counts as: Out = a hospital/jail timer that has run out (not read again yet).
  function bmState(p, now) {
    if (!p) return 'Unchecked';
    const s = p.status && p.status.state;
    if (s === 'Federal') return 'Jail';
    if ((s === 'Hospital' || s === 'Jail') && p.status.until && p.status.until <= now) return 'Out';
    if (s === 'Fallen') return 'Gone';
    return s || 'Unchecked';
  }
  // Where they are: "Japan", "→ Mexico", "← Mexico" (status descriptions "In Japan", "Traveling to Mexico", "Returning to Torn from Mexico").
  const bmPlace = desc => String(desc || '').replace(/^In /, '').replace(/^Traveling to /, '→ ').replace(/^Returning to Torn from /, '← ');

  // Rows to show: one per bounty, or one per player (group). est: FFScouter estimates by id.
  function bmRows(list, people, est, { group = false, ownFaction = 0, me = 0 } = {}, now = Date.now()) {
    const onTarget = new Map(), count = new Map();
    list = list.filter(b => b.id !== me);
    for (const b of list) { onTarget.set(b.id, (onTarget.get(b.id) || 0) + b.reward * b.qty); count.set(b.id, (count.get(b.id) || 0) + 1); }
    let rows = list.map(b => ({ ...b, total: b.reward * b.qty, n: 1 }));
    if (group) {
      const by = new Map();
      for (const r of rows) {
        const g = by.get(r.id);
        if (!g) { by.set(r.id, { ...r, listers: r.lister ? [r.lister] : [], anon: r.lister ? 0 : 1, reasons: r.reason ? [r.reason] : [] }); continue; }
        g.reward = Math.max(g.reward, r.reward); g.qty += r.qty; g.total += r.total; g.n++;
        if (r.until && (!g.until || r.until < g.until)) g.until = r.until;
        if (r.lister) { if (!g.listers.some(l => l.id === r.lister.id)) g.listers.push(r.lister); } else g.anon++;
        if (r.reason && !g.reasons.includes(r.reason)) g.reasons.push(r.reason);
      }
      rows = [...by.values()].map(g => ({ ...g, lister: g.listers.length === 1 && !g.anon ? g.listers[0] : g.listers.length || g.anon > 1 ? { many: g.listers.length + g.anon, names: [...g.listers.map(l => l.name), ...(g.anon ? [`${g.anon} anonymous`] : [])] } : null, reason: g.reasons.join(' · ') }));
    }
    return rows.map(r => {
      const p = people[r.id] || null;
      return { ...r, p, e: (est && est[r.id]) || null, onTarget: onTarget.get(r.id), bounties: count.get(r.id), state: bmState(p, now), mine: !!(ownFaction && p && p.faction && p.faction.id === ownFaction) };
    });
  }

  // The stat cap: est. stats up to `cap` × yours. my: { total } | { denied: true } | null (not read yet).
  // off: no cap, no FFScouter, or your stats can't be read; wait: your stats aren't read yet.
  function bmCap(cap, ffsOn, my) {
    cap = Number(cap) || 0;
    if (!cap || !ffsOn || (my && my.denied)) return { mode: 'off', cap, denied: !!(cap && ffsOn && my && my.denied) };
    if (!my || !my.total) return { mode: 'wait', cap };
    return { mode: 'on', cap, max: cap * my.total };
  }
  // Filters that don't depend on status, which also decide who gets status reads.
  // f: { lvlMin, lvlMax, minReward (a bounty's own reward), maxFF, q } -> 'no' | 'over' (above the cap) | 'pending' (estimate
  // not here yet) | 'maybe' (no estimate) | 'yes'
  function bmEligible(r, f, cap, ffsOn, ffsErr) {
    const lo = Number(f.lvlMin) || 0, hi = Number(f.lvlMax) || 0, minR = bmAmount(f.minReward), maxFF = Number(f.maxFF) || 0;
    const q = String(f.q || '').trim().toLowerCase();
    if (lo && r.level < lo) return 'no';
    if (hi && r.level > hi) return 'no';
    if (minR && r.reward < minR) return 'no';
    if (maxFF && r.e && r.e.ff !== null && r.e.ff !== undefined && r.e.ff > maxFF) return 'no';
    if (q) {
      const l = r.lister || {};
      const pf = (r.p && r.p.faction) || {};
      const hay = [r.name, r.id, r.reason, l.name, l.names && l.names.join(' '), pf.name, pf.tag].join(' ').toLowerCase();
      if (!hay.includes(q)) return 'no';
    }
    if (ffsOn && !r.e) return ffsErr ? 'maybe' : 'pending'; // FFScouter down: don't wait for it
    if (cap.mode === 'on' && r.e && r.e.bs && r.e.bs > cap.max) return 'over';
    if (!r.e || !r.e.bs) return 'maybe';
    return cap.mode === 'wait' ? 'pending' : 'yes';
  }
  // -> { out: rows to show, hidden: { reason: n }, yes: Set of ids to check, maybe: Set (checked after) }
  function bmFilter(rows, f, hide, cap, ffsOn, ffsErr) {
    const hidden = {};
    const yes = new Set(), maybe = new Set();
    const out = rows.filter(r => {
      const el = bmEligible(r, f, cap, ffsOn, ffsErr);
      if (el === 'over') { hidden.Stats = (hidden.Stats || 0) + 1; return false; }
      if (el === 'no') return false;
      if (el === 'maybe' && hide.has('NoEst')) { hidden.NoEst = (hidden.NoEst || 0) + 1; return false; }
      if (el === 'yes') yes.add(r.id);
      if (el === 'maybe') maybe.add(r.id);
      const s = r.state === 'Out' ? 'Okay' : r.state === 'Gone' ? 'Unchecked' : r.state;
      const why = hide.has(s) ? s : r.mine && hide.has('Faction') ? 'Faction' : '';
      if (why) { hidden[why] = (hidden[why] || 0) + 1; return false; }
      return true;
    });
    return { out, hidden, yes, maybe };
  }

  const BM_SORT = {
    name: r => r.name.toLowerCase(), level: r => r.level, reward: r => r.reward, qty: r => r.qty, total: r => r.total, onTarget: r => r.onTarget,
    status: r => (BM_ORDER[r.state] === undefined ? 6 : BM_ORDER[r.state]), life: r => (r.p && r.p.life ? r.p.life.current : null), last: r => (r.p && r.p.last ? r.p.last.at : null),
    faction: r => (r.p && r.p.faction ? r.p.faction.name.toLowerCase() : null), ff: r => (r.e && r.e.ff !== undefined ? r.e.ff : null), bs: r => (r.e && r.e.bs) || null,
    lister: r => (r.lister ? (r.lister.many ? `~${r.lister.many}` : r.lister.name.toLowerCase()) : null), reason: r => (r.reason ? r.reason.toLowerCase() : null),
    expires: r => r.until || null, checked: r => (r.p ? r.p.at : null),
  };
  // First click on a column: A–Z for words, soonest for times, biggest first for numbers.
  const BM_ASC = new Set(['name', 'faction', 'lister', 'reason', 'expires', 'status']);
  function bmSort(rows, key, dir) {
    if (!BM_SORT[key]) key = 'reward';
    const get = BM_SORT[key];
    const sub = r => (r.p && r.p.status ? r.p.status.until || 0 : 0); // status ties: soonest out first
    return rows.sort((x, y) => {
      const a = get(x), b = get(y);
      if (a === null && b === null) return y.reward - x.reward || y.total - x.total;
      if (a === null) return 1; // no value: always at the bottom
      if (b === null) return -1;
      if (a !== b) return (a < b ? -1 : 1) * dir;
      return key === 'status' ? sub(x) - sub(y) : y.reward - x.reward || y.total - x.total;
    });
  }

  // Due for a status read: never read, out of hospital/jail by its timer since the last read, or older
  // than `fresh` (hospital/jail with time left: at least BM_OTHER_FRESH, little changes until then).
  function bmStale(p, now, fresh) {
    if (!p || !p.at) return true;
    const s = p.status || {};
    const timed = s.state === 'Hospital' || s.state === 'Jail';
    if (timed && s.until && s.until + BM_TIMER_GRACE <= now && p.at < s.until + BM_TIMER_GRACE) return true;
    return now - p.at >= (timed && s.until > now ? Math.max(fresh, BM_OTHER_FRESH) : fresh);
  }
  // Whom to read next (0: nobody). Only players the filters let through: rows you asked for; the top rows
  // you see (focus) when due; eligible never read (biggest single bounty first); maybe never read; then eligible,
  // then maybe, oldest first. eligible null: the list isn't filtered yet, so only asked ones.
  // pick: how many of the best to choose from at random (linked devices then rarely read the same player).
  function bmNext({ list, people, asked = [], focus = [], eligible = null, maybe = new Set(), now = Date.now(), pick = 1 }) {
    const on = new Set(list.map(b => b.id));
    for (const id of asked) if (on.has(id)) return id;
    if (!eligible) return 0;
    const any = a => (a.length ? a[Math.floor(Math.random() * Math.min(pick, a.length))] : 0);
    const fNew = focus.filter(id => on.has(id) && !people[id]);
    if (fNew.length) return any(fNew);
    const fDue = focus.filter(id => on.has(id) && bmStale(people[id], now, BM_FOCUS_FRESH)).sort((a, b) => people[a].at - people[b].at);
    if (fDue.length) return any(fDue);
    const total = new Map();
    for (const b of list) total.set(b.id, Math.max(total.get(b.id) || 0, b.reward)); // their biggest single bounty
    const ids = [...total.keys()];
    const yes = ids.filter(id => eligible.has(id)), mb = ids.filter(id => maybe.has(id) && !eligible.has(id));
    const unread = a => a.filter(id => !people[id]).sort((x, y) => total.get(y) - total.get(x));
    const at = id => (people[id] ? people[id].at : 0);
    const oldest = a => a.filter(id => bmStale(people[id], now, BM_OTHER_FRESH)).sort((x, y) => at(x) - at(y));
    for (const c of [() => unread(yes), () => unread(mb), () => oldest(yes), () => oldest(mb)]) { const ids = c(); if (ids.length) return any(ids); }
    return 0;
  }

  if (typeof module !== 'undefined') {
    module.exports = { BM_STATES, BM_HIDE, BM_CAP, BM_ORDER, BM_SORT, BM_ASC, bmAmount, bmParseBounties, bmParseProfile, bmCleanPerson, bmCleanBounty, bmState, bmRows, bmCap, bmEligible, bmFilter, bmSort, bmStale, bmNext, bmMerge, bmPlace };
  }
  // ==/BountyMath==

  // ---- Storage: Torn PDA's script store, the script manager's, or localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') return (await PDA_storage.get(`bh.${k}`, d)) ?? d;
        if (typeof GM_getValue === 'function') return GM_getValue(`bh.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`bh.${k}`, d)) ?? d;
        const v = localStorage.getItem(`bountyhunter.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`bh.${k}`, v);
        else if (typeof GM_setValue === 'function') GM_setValue(`bh.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`bh.${k}`, v);
        else localStorage.setItem(`bountyhunter.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };
  const DEF = { pos: null, open: false, view: 'list', sort: 'reward', dir: -1, hide: BM_HIDE.slice(), f: { lvlMin: '', lvlMax: '', minReward: '', maxFF: '', q: '' }, cap: String(BM_CAP), group: false, rate: 20, myManual: '', more: false, paused: false, upd: { latest: '', at: 0, err: '' } };
  const cfg = Object.assign(structuredClone(DEF), await store.get('cfg', {}));
  cfg.f = Object.assign(structuredClone(DEF.f), cfg.f || {});
  const saveCfg = () => store.set('cfg', cfg);
  // Sorted by each bounty's own reward (the user, 2026-12-19); 1.0.0's default (total) moves once.
  if (!cfg.byReward) { if (cfg.sort === 'total') cfg.sort = 'reward'; cfg.byReward = true; saveCfg(); }
  let liveKey = pdaKey ? '' : (await store.get('key', '')) || (sharedKey ? await sharedKey.get() : '');
  const myKey = () => pdaKey || liveKey;
  // list, listAt, nextAt, people: as Mentat's Bounties tab (bounty-math.js)
  let data = Object.assign({ list: [], listAt: 0, nextAt: 0, people: {} }, await store.get('data', {}));
  let me = await store.get('me', null); // { id, name, faction, at, total, statsAt, denied }
  let saveTimer = 0;
  const saveData = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('data', data), 3 * SEC); };

  // ---- HTTP: Torn PDA's handler, the script manager's, or fetch ----
  function gmRequest(method, url, headers, body) {
    return new Promise((resolve, reject) => GM_xmlhttpRequest({
      method, url, headers, data: body, timeout: 20000,
      onload: r => resolve({ status: r.status, text: r.responseText }),
      onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')),
    }));
  }
  async function xhr(method, url, headers = {}, body) {
    if (isPda) {
      const x = method === 'POST' ? await PDA_httpPost(url, headers, body) : await PDA_httpGet(url, headers);
      return { status: Number(x.status), text: x.responseText };
    }
    if (typeof GM_xmlhttpRequest === 'function') return gmRequest(method, url, headers, body);
    if (GM4 && typeof GM4.xmlHttpRequest === 'function') {
      const x = await GM4.xmlHttpRequest({ method, url, headers, data: body, timeout: 20000 });
      return { status: Number(x.status), text: x.responseText };
    }
    const x = await fetch(url, { method, headers, body });
    return { status: x.status, text: await x.text() };
  }
  const parse = t => { try { return JSON.parse(t); } catch (e) { return null; } };

  // ---- Torn API with your key (api.torn.com allows any origin) ----
  let calls = (await store.get('calls', [])).filter(t => Date.now() - t < MIN); // profile reads, last minute
  let tornPausedUntil = 0;
  let tornError = '';
  async function torn(path, count = false) {
    const key = myKey();
    if (!key) throw Object.assign(new Error('No API key'), { kind: 'nokey' });
    if (count) { calls = calls.filter(t => Date.now() - t < MIN); calls.push(Date.now()); store.set('calls', calls); }
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetch(`https://api.torn.com${path}${sep}key=${key}&comment=BountyHunter`);
    const d = await r.json();
    if (d && d.error) {
      const code = d.error.code;
      if (code === 2 && !pdaKey) { liveKey = ''; await store.set('key', ''); tornError = 'Torn rejected your API key. Enter it again in Settings.'; }
      if (code === 5) { tornPausedUntil = Date.now() + MIN; tornError = 'Torn says too many requests: pausing a minute.'; }
      if ([8, 9, 14].includes(code)) { tornPausedUntil = Date.now() + 5 * MIN; tornError = `Torn says: ${d.error.error}. Pausing 5 minutes.`; }
      throw Object.assign(new Error(d.error.error || 'Torn error'), { kind: [6, 7, 16].includes(code) ? 'soft' : 'torn', code });
    }
    tornError = '';
    return d;
  }

  // Only one open Torn tab does the reading (two tabs don't use your API calls twice).
  const TAB = Math.random().toString(36).slice(2);
  async function leader() {
    const l = await store.get('lock', null);
    if (!l || l.tab === TAB || Date.now() - l.at > 15 * SEC) { await store.set('lock', { tab: TAB, at: Date.now() }); return true; }
    return false;
  }

  // ---- You: id, faction (to mark faction-mates), battle stats (the stat cap) ----
  async function readMe() {
    const d = await torn('/v2/user/profile');
    const p = (d && d.profile) || {};
    const was = me && me.id === p.id ? me : {};
    me = { ...was, id: Number(p.id) || 0, name: p.name || '', faction: Number(p.faction_id) || 0, at: Date.now() };
    await store.set('me', me);
  }
  async function readStats() {
    try {
      const d = await torn('/v2/user/battlestats');
      const b = (d && d.battlestats) || {};
      const v = k => (b[k] && b[k].value) || 0;
      me.total = (typeof b.total === 'number' ? b.total : 0) || v('strength') + v('defense') + v('speed') + v('dexterity');
      me.denied = false;
    } catch (e) {
      if (e.kind !== 'soft') throw e;
      me.denied = true; me.total = 0; // a Public key: type your stats in Settings
    }
    me.statsAt = Date.now();
    await store.set('me', me);
  }
  const myStats = () => {
    const manual = bmAmount(cfg.myManual);
    if (manual) return { total: manual };
    if (!me || !me.statsAt) return null;
    return me.denied ? { denied: true } : { total: me.total };
  };

  // ---- The bounty list ----
  let listBusy = false, listErr = '', listErrAt = 0, listDueAt = 0;
  async function readList() {
    listBusy = true;
    render();
    try {
      const out = [];
      let stamp = 0, delay = 0;
      for (let page = 0; page < 30; page++) {
        const d = await torn(`/v2/torn/bounties?limit=100&offset=${page * 100}`);
        if (!page) { stamp = Number(d.bounties_timestamp) || 0; delay = Number(d.bounties_delay) || 0; }
        out.push(...bmParseBounties(d));
        const next = d && d._metadata && d._metadata.links && d._metadata.links.next;
        if (((d && d.bounties) || []).length < 100 || !next) break;
      }
      const now = Date.now();
      const due = stamp ? (stamp + Math.max(delay, 0)) * SEC + 5 * SEC : now + 5 * MIN;
      setList(out, now, Math.max(now + MIN, Math.min(due, now + 5 * MIN)));
      listErr = '';
      if (linked()) poolSend({ list: { rows: out, at: now, nextAt: data.nextAt } });
    } catch (e) {
      listErr = e.message; listErrAt = Date.now();
    } finally { listBusy = false; render(); }
  }
  function setList(rows, at, nextAt) {
    Object.assign(data, { list: rows, listAt: at, nextAt });
    listDueAt = 0;
    const on = new Set(rows.map(b => String(b.id)));
    for (const [id, p] of Object.entries(data.people)) if (!on.has(id) && Date.now() - p.at > 2 * 24 * HOUR) delete data.people[id];
    for (const id of Object.keys(est)) if (!on.has(id)) delete est[id];
    saveData();
  }

  // ---- Statuses ----
  let asked = [];
  let checkErr = '';
  const outbox = {}; // linked: reads not sent to the pool yet
  async function check(id) {
    try {
      const d = await torn(`/user/${id}?selections=profile`, true);
      const rec = bmParseProfile(d, Date.now());
      if (rec) { data.people[id] = rec; outbox[id] = rec; }
      checkErr = '';
    } catch (e) {
      if (e.kind === 'soft' && (e.code === 6 || e.code === 7)) { const rec = { at: Date.now(), status: { state: 'Gone', description: 'Not found', details: '', until: 0 } }; data.people[id] = rec; outbox[id] = rec; } else checkErr = e.message;
    } finally {
      asked = asked.filter(x => x !== id);
      saveData();
    }
  }

  // ---- FFScouter (optional): fair fight and estimated battle stats, your FFScouter key ----
  const FFS = 'https://ffscouter.com/api/v1';
  const FFS_KEY_ERRORS = { 2: 'invalid key format', 6: 'key not registered at ffscouter.com', 4010: 'your account is banned from FFScouter', 4011: 'your faction is banned from FFScouter' };
  const ffs = Object.assign({ on: false, pda: false, premium: false, error: '' }, await store.get('ffs', {}));
  let ffsKey = ffs.on ? (ffs.pda ? pdaKey : await store.get('ffsKey', '')) : '';
  let est = await store.get('est', {}); // id -> { ff, bs, bsHuman, at }
  let ffsLast = 0, ffsPausedUntil = 0;
  async function ffsCall(path, params) {
    const r = await xhr('GET', `${FFS}/${path}?${new URLSearchParams(params)}`, { Accept: 'application/json' });
    const d = parse(r.text);
    if (r.status !== 200 || (d && d.error)) throw Object.assign(new Error((d && d.error) || `FFScouter returned HTTP ${r.status}`), { code: d && d.code, retry: d && d.retry_after_seconds });
    return d;
  }
  async function ffsOn(key, viaPda) {
    ffs.error = '';
    let info;
    try { info = await ffsCall('check-key', { key }); } catch (e) { ffs.error = `FFScouter: ${e.message}`; return false; }
    if (!info.is_registered) { ffs.error = "That key isn't registered with FFScouter yet. Sign up at ffscouter.com first."; return false; }
    Object.assign(ffs, { on: true, pda: !!viaPda, premium: !!info.is_premium, error: '', ackAt: Date.now() });
    ffsKey = key;
    await store.set('ffsKey', viaPda ? '' : key);
    await store.set('ffs', ffs);
    ffsLast = 0;
    return true;
  }
  async function ffsOff(reason = '') {
    Object.assign(ffs, { on: false, pda: false, error: reason });
    ffsKey = ''; est = {};
    await store.set('ffsKey', '');
    await store.set('ffs', ffs);
    await store.set('est', {});
  }
  const ffsDue = now => (ffs.on && ffsKey && now >= ffsPausedUntil && now - ffsLast >= 20 * SEC ? [...new Set(data.list.map(b => b.id))].filter(id => !est[id] || now - est[id].at > 6 * HOUR) : []);
  async function ffsFetch(need) {
    ffsLast = Date.now();
    try {
      for (let i = 0; i < need.length; i += 205) {
        const chunk = need.slice(i, i + 205);
        const d = await ffsCall('get-stats', { key: ffsKey, targets: chunk.join(',') });
        for (const p of d || []) est[p.player_id] = { ff: p.fair_fight ?? null, bs: p.bs_estimate ?? null, bsHuman: p.bs_estimate_human || '', at: Date.now() };
        for (const id of chunk) if (!est[id]) est[id] = { ff: null, bs: null, at: Date.now() };
      }
      await store.set('est', est);
      ffs.error = '';
    } catch (e) {
      if (e.code in FFS_KEY_ERRORS) await ffsOff(`FFScouter turned off: ${FFS_KEY_ERRORS[e.code]}.`);
      else { const wait = e.code === 21 ? Math.max(15, e.retry || 60) : 300; ffsPausedUntil = Date.now() + wait * SEC; ffs.error = `FFScouter: ${e.message}. Trying again in ${Math.ceil(wait / 60)} min.`; }
    }
  }

  // ---- Link to Mentat (optional): your faction's Mentat server shares the list and statuses ----
  const link = Object.assign({ session: '', name: '', on: false, error: '' }, await store.get('link', {}));
  const pool = { rev: 0, at: 0, sentAt: 0, from: 0, err: '' };
  const linked = () => !!(link.on && link.session);
  const saveLink = () => store.set('link', link);
  async function server(method, path, body) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (link.session) headers.Authorization = `Bearer ${link.session}`;
    const r = await xhr(method, `${SERVER}/api/v1/${path}`, headers, method === 'POST' ? JSON.stringify(body || {}) : undefined);
    const json = parse(r.text);
    if (r.status === 401 && path !== 'login') { link.session = ''; link.on = false; link.error = 'Mentat signed you out: link again.'; saveLink(); }
    if (r.status !== 200) throw Object.assign(new Error((json && json.error) || `Mentat server: HTTP ${r.status}`), { status: r.status });
    return json;
  }
  async function linkOn() {
    link.error = '';
    if (!myKey()) { link.error = 'Add your API key first.'; return; }
    try {
      // The server checks once that you're in the faction (or its allow-list), then forgets the key.
      const r = await server('POST', 'login', { key: myKey(), device: isPda ? 'Bounty Hunter (Torn PDA)' : 'Bounty Hunter (browser)' });
      Object.assign(link, { session: r.session, name: (r.me && r.me.name) || '', on: true });
      pool.rev = 0; pool.at = 0;
    } catch (e) { link.error = e.status === 403 ? (e.message || "This Mentat server is for its faction's members only.") : `Couldn't link: ${e.message}`; }
    await saveLink();
  }
  async function linkOff() {
    if (link.session) server('POST', 'logout', {}).catch(() => {});
    Object.assign(link, { session: '', name: '', on: false, error: '' });
    await saveLink();
  }
  async function poolPull() {
    try {
      const d = await server('GET', `bounties?since=${pool.rev}`);
      if (Array.isArray(d.list) && d.listAt > data.listAt) setList(d.list.map(bmCleanBounty).filter(Boolean), d.listAt, Math.max(Number(d.nextAt) || 0, Date.now() + 10 * SEC));
      const n = bmMerge(data.people, d.people || {});
      pool.from += n;
      if (n) saveData();
      pool.rev = Number(d.rev) || pool.rev;
      pool.err = '';
    } catch (e) { pool.err = e.message; } finally { pool.at = Date.now(); }
  }
  async function poolSend(extra) {
    const people = { ...outbox };
    for (const id of Object.keys(people)) delete outbox[id];
    pool.sentAt = Date.now();
    try { await server('POST', 'bounties', { ...(extra || {}), people }); } catch (e) {
      for (const [id, r] of Object.entries(people)) if (!outbox[id]) outbox[id] = r;
      pool.err = e.message;
    }
  }

  // ---- Updates: the newest version is the @version in the script's header file on the Mentat server
  // (no Torn calls). Checked when you press Check for updates, and once a day while the list is open.
  const newer = (a, b) => {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    return false;
  };
  let updBusy = false;
  async function checkUpdate() {
    updBusy = true;
    try {
      const r = await xhr('GET', `${SERVER}/pda/bounty-hunter.meta.js?t=${Date.now()}`, { Accept: 'text/javascript' });
      const m = r.status === 200 && /^\/\/ @version\s+([\d.]+)/m.exec(r.text || '');
      if (!m) throw new Error(`HTTP ${r.status}`);
      cfg.upd = { latest: m[1], at: Date.now(), err: '' };
    } catch (e) { cfg.upd = { ...cfg.upd, at: Date.now(), err: `Couldn't check for updates (${e.message}).` }; }
    updBusy = false;
    saveCfg();
  }
  const updateReady = () => newer(cfg.upd.latest, VERSION);

  // ---- The loop: one thing at a time, only while the list is open (and in one tab) ----
  let view = { yes: null, maybe: new Set(), top: [] }; // from the last drawing: who's in range
  let busy = false, lastFollow = 0;
  async function step(now) {
    if (linked() && now - pool.at >= 15 * SEC) return poolPull();
    if (linked() && Object.keys(outbox).length && now - pool.sentAt >= 5 * SEC) return poolSend();
    if (now < tornPausedUntil) return;
    if (!me || me.id === 0 || now - me.at > 6 * HOUR) return readMe();
    if (ffs.on && cfg.cap && !bmAmount(cfg.myManual) && (!me.statsAt || now - me.statsAt > (me.denied ? 6 * HOUR : 30 * MIN))) return readStats();
    if (!listBusy && now >= data.nextAt && (!listErr || now - listErrAt > MIN)) {
      // Linked: someone else may read it first; wait a moment, ask the pool, then read it if still due.
      if (linked() && pool.at) {
        if (!listDueAt) { listDueAt = now + Math.random() * 20 * SEC; return; }
        if (now < listDueAt) return;
        if (pool.at < listDueAt) return poolPull();
      }
      return readList();
    }
    const need = ffsDue(now);
    if (need.length) return ffsFetch(need);
    calls = calls.filter(t => now - t < MIN);
    if (!asked.length && calls.length >= cfg.rate) return;
    const id = bmNext({ list: data.list, people: data.people, asked, focus: view.top, eligible: view.yes, maybe: view.maybe, now, pick: linked() ? 4 : 1 });
    if (id) return check(id);
  }
  async function tick() {
    if (busy || !cfg.open || cfg.paused || document.hidden || !myKey()) return;
    busy = true;
    try {
      if (Date.now() - (cfg.upd.at || 0) > 24 * HOUR && !updBusy) await checkUpdate();
      if (await leader()) await step(Date.now());
      else if (Date.now() - lastFollow > 5 * SEC) { // another tab reads: show what it saved
        lastFollow = Date.now();
        data = Object.assign(data, await store.get('data', {}));
        est = await store.get('est', est);
      }
    } catch (e) {
      if (e.kind === 'nokey') return;
      checkErr = e.message;
    } finally { busy = false; renderSoon(); }
  }

  // ---- Drawing ----
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('en-US');
  function money(n) {
    const a = Math.abs(Number(n) || 0);
    if (a >= 1e9) return `$${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B`;
    if (a >= 1e6) return `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
    if (a >= 1e4) return `$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
    return `$${Math.round(a).toLocaleString('en-US')}`;
  }
  const compact = n => { const a = Math.abs(n); return a >= 1e12 ? `${(a / 1e12).toFixed(2)}t` : a >= 1e9 ? `${(a / 1e9).toFixed(2)}b` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}m` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : String(Math.round(a)); };
  function dur(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  const ago = ms => { const s = Math.floor((Date.now() - ms) / 1000); return s < 60 ? `${Math.max(0, s)}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
  const until = (t, done) => `<span data-until="${t}" data-done="${esc(done)}">${t > Date.now() ? dur(t - Date.now()) : esc(done)}</span>`;
  const profileUrl = id => `https://www.torn.com/profiles.php?XID=${id}`;
  const attackUrl = id => `https://www.torn.com/page.php?sid=attack&user2ID=${id}`;
  const SORTS = [['reward', 'Reward'], ['total', 'Total'], ['onTarget', 'On player'], ['qty', 'Quantity'], ['level', 'Level'], ['name', 'Name'], ['status', 'Status'], ['ff', 'Fair fight'], ['bs', 'Est. stats'], ['life', 'Life'], ['last', 'Last action'], ['faction', 'Faction'], ['lister', 'Lister'], ['reason', 'Reason'], ['expires', 'Expires'], ['checked', 'Checked']];
  // Estimated stats vs yours, coloured as Mentat's war board (WTFight's bands).
  const BANDS = [[1.15, '#e5534b'], [0.8, '#e0823d'], [0.6, '#4ea1e8'], [0.4, '#57b65a'], [0.25, '#f6f1e9'], [0.15, '#bdb3a5'], [0, '#8a8072']];
  const bandColor = (bs, mine) => (bs && mine ? (BANDS.find(([m]) => bs / mine >= m) || BANDS[BANDS.length - 1])[1] : '');

  const host = document.createElement('div');
  host.id = 'bounty-hunter';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; } /* the toolbar and list are flex boxes: hidden must win */
    .fab { position: fixed; width: 46px; height: 46px; border-radius: 50%; background: #1a1714; border: 2px solid #b07a22; pointer-events: auto; cursor: pointer;
      display: flex; align-items: center; justify-content: center; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; box-shadow: 0 3px 10px rgba(0,0,0,.55); }
    .fab svg { width: 24px; height: 24px; fill: #e9cf9f; pointer-events: none; }
    .fab .n { position: absolute; top: -6px; right: -8px; min-width: 18px; height: 18px; border-radius: 9px; background: #57a64a; color: #fff; font: 700 11px/18px -apple-system, "Segoe UI", Roboto, sans-serif; text-align: center; padding: 0 4px; }
    .fab .n:empty { display: none; }
    .fab.paused { opacity: .6; }
    .sw { position: relative; width: 42px; height: 24px; flex: none; display: inline-block; }
    .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
    .sw span { position: absolute; inset: 0; border-radius: 12px; background: #4a4339; transition: background .15s; cursor: pointer; }
    .sw span::after { content: ''; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%; background: #f6f1e9; transition: transform .15s; }
    .sw input:checked + span { background: #57a64a; }
    .sw input:checked + span::after { transform: translateX(18px); }
    .sw input:focus-visible + span { outline: 2px solid #e9cf9f; outline-offset: 2px; }
    .fab.paused .n { background: #6b6052; }
    .note { margin: 8px 10px 0; padding: 8px 10px; border-radius: 8px; font-size: 12.5px; display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
    .note.upd { background: #16263a; border: 1px solid #4ea1e8; }
    .note.pause { background: #2c2924; border: 1px solid #6b6052; }
    .set .note { margin: 6px 0; }
    .panel { position: fixed; top: 8px; right: 8px; bottom: 8px; width: min(520px, calc(100vw - 16px)); pointer-events: auto; display: flex; flex-direction: column;
      background: #1e1c19; color: #f6f1e9; border: 1px solid #5a5145; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.6); font: 13.5px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
    .panel[hidden] { display: none; }
    .hd { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid #3a352e; cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
    .rz { position: absolute; right: 0; bottom: 0; width: 22px; height: 22px; cursor: nwse-resize; touch-action: none; z-index: 2;
      background: linear-gradient(135deg, transparent 0 55%, #8a7a62 55% 62%, transparent 62% 72%, #8a7a62 72% 79%, transparent 79%); border-bottom-right-radius: 12px; }
    .hd b { color: #e9cf9f; font-size: 15px; flex: 1; }
    .btn { padding: 5px 10px; border-radius: 8px; border: 1px solid #6b6052; background: #2c2924; color: #f6f1e9; font: 600 12.5px/1.2 inherit; font-family: inherit; cursor: pointer; text-decoration: none; display: inline-block; }
    .btn.on, .btn.primary { background: #9a6a1f; border-color: #c99a4a; color: #fff; }
    .btn.att { background: #3f7a35; border-color: #57a64a; color: #fff; }
    .btn[disabled] { opacity: .45; cursor: default; }
    .bar { padding: 8px 10px 4px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; border-bottom: 1px solid #2f2c27; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; width: 100%; }
    .chips .btn { padding: 2px 8px; border-radius: 12px; font-weight: 500; font-size: 12px; }
    select, input[type=text], input[type=number], input[type=password], input[type=search] { background: #14120f; color: #f6f1e9; border: 1px solid #6b6052; border-radius: 7px; padding: 5px 7px; font: 13px inherit; font-family: inherit; }
    .flt { display: flex; flex-wrap: wrap; gap: 6px 10px; width: 100%; font-size: 12.5px; color: #ded4c6; }
    .flt label { display: flex; align-items: center; gap: 4px; }
    .sum { padding: 4px 10px; font-size: 12px; color: #c4b8a8; border-bottom: 1px solid #2f2c27; }
    .body { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }
    .row { padding: 7px 10px; border-bottom: 1px solid #2a2722; display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; }
    .row.down { opacity: .6; }
    .l1 { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
    .l1 a.nm { color: #f6f1e9; font-weight: 700; text-decoration: none; }
    .tot { color: #e9cf9f; font-weight: 700; }
    .l2, .l3 { grid-column: 1; font-size: 12.5px; color: #c4b8a8; display: flex; flex-wrap: wrap; gap: 2px 10px; }
    .l3 { font-size: 12px; color: #a99d8c; }
    .acts { grid-row: 1 / span 3; grid-column: 2; display: flex; flex-direction: column; gap: 4px; align-items: stretch; justify-content: center; }
    .pill { display: inline-block; padding: 0 7px; border-radius: 9px; font-size: 11.5px; background: #3a352e; white-space: nowrap; }
    .ok { background: #23402a; color: #8fdc8a; } .bad { background: #4a2323; color: #ff9a92; } .info { background: #1c3550; color: #9ccdf5; } .warn { background: #4a3a1c; color: #f3c46b; }
    .on-l { color: #8fdc8a; } .idle { color: #f3c46b; }
    a { color: #9ccdf5; }
    .muted { color: #a99d8c; } .err { color: #ff9a92; } .small { font-size: 12px; }
    .empty { padding: 24px 12px; text-align: center; color: #a99d8c; }
    .set { padding: 10px 12px; overflow-y: auto; flex: 1; }
    .set h3 { margin: 14px 0 6px; font-size: 14px; color: #e9cf9f; }
    .set h3:first-child { margin-top: 0; }
    .set p { margin: 4px 0 8px; }
    .join { display: flex; gap: 6px; margin: 6px 0; align-items: center; flex-wrap: wrap; }
    .join input { flex: 1; min-width: 120px; }
    .tos { border-collapse: collapse; font-size: 12px; margin: 6px 0; }
    .tos th, .tos td { border: 1px solid #3a352e; padding: 4px 6px; text-align: left; vertical-align: top; }
    .tos th { color: #e9cf9f; font-weight: 600; white-space: nowrap; }
    label.ck { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; }
    label.ck input { width: 18px; height: 18px; flex: none; accent-color: #b07a22; }
  </style>
  <div class="fab" role="button" aria-label="Bounty Hunter" title="Bounty Hunter"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z"/></svg><span class="n"></span></div>
  <div class="panel" hidden role="dialog" aria-label="Bounty Hunter">
    <div class="hd"><b>Bounty Hunter</b><label class="sw" title="On: reads while the list is open. Off: no API calls"><input type="checkbox" data-onoff aria-label="Bounty Hunter on"><span></span></label><button class="btn" data-act="list">List</button><button class="btn" data-act="settings" aria-label="Settings">⚙</button><button class="btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="notes"></div><div class="bar"></div><div class="sum"></div><div class="body"></div><div class="set" hidden></div>
    <div class="rz" title="Drag to resize" aria-hidden="true"></div>
  </div>`;
  const $ = s => root.querySelector(s);
  const fab = $('.fab'), panel = $('.panel'), bar = $('.bar'), sum = $('.sum'), body = $('.body'), set = $('.set'), notes = $('.notes'), onoff = $('[data-onoff]');
  // Update available: how to get it (as the other Mentat scripts say it).
  function updateHtml(inSettings) {
    if (!updateReady()) return '';
    const how = isPda ? 'Torn PDA updates its scripts by itself. To update now: Settings → Advanced browser settings → Manage scripts, open <b>${esc(SCRIPT_NAME)}</b> and load it again from its address, then reload this page.'
      : /userscripts/i.test(handler) ? 'Userscripts (Safari): open the script address in Safari, then the Userscripts extension, and install the update.'
        : 'Your script manager opens its update screen: click <b>Update</b>, then reload this page.';
    return `<div class="note upd"><b>Update available: ${esc(cfg.upd.latest)}</b> <span class="small">(you have ${VERSION})</span>${isPda ? '' : '<button class="btn primary" data-act="update">Update now</button>'}${inSettings ? `<span class="small" style="width:100%">${how}</span>` : ''}</div>`;
  }

  function barHtml() {
    const dirBtn = `<button class="btn" data-act="dir" title="Reverse">${cfg.dir === 1 ? '▲' : '▼'}</button>`;
    return `<select data-cfg="sort" aria-label="Sort by">${SORTS.map(([k, l]) => `<option value="${k}" ${cfg.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>${dirBtn}
      <button class="btn ${cfg.more ? 'on' : ''}" data-act="more">Filters</button>
      <button class="btn" data-act="refresh" title="Read the bounty list again">↻</button>
      <div class="chips"><span class="muted small">Hide:</span>${BM_STATES.map(([k, l]) => `<button class="btn ${cfg.hide.includes(k) ? 'on' : ''}" data-hide="${k}" aria-pressed="${cfg.hide.includes(k)}">${l}</button>`).join('')}</div>
      ${cfg.more ? `<div class="flt">
        <input type="search" data-f="q" placeholder="Name, lister, reason, faction" value="${esc(cfg.f.q)}" style="flex:1;min-width:160px">
        <label>Level <input type="number" data-f="lvlMin" min="1" max="100" value="${esc(cfg.f.lvlMin)}" style="width:56px">–<input type="number" data-f="lvlMax" min="1" max="100" value="${esc(cfg.f.lvlMax)}" style="width:56px"></label>
        <label>Min reward <input type="text" data-f="minReward" placeholder="1m" value="${esc(cfg.f.minReward)}" style="width:64px"></label>
        <label title="FFScouter estimate, as a multiple of your battle stats. Empty: no cap">Max stats <input type="number" data-cfg="cap" min="0.1" max="100" step="0.1" value="${esc(cfg.cap)}" style="width:58px">× yours</label>
        <label title="FFScouter fair fight">Max FF <input type="number" data-f="maxFF" min="1" max="10" step="0.1" value="${esc(cfg.f.maxFF)}" style="width:58px"></label>
        <label><input type="checkbox" data-cfg="group" ${cfg.group ? 'checked' : ''}> One row per player</label>
      </div>` : ''}`;
  }

  function rowHtml(r, mine) {
    const p = r.p, st = p && p.status;
    const status = !p ? '<span class="pill" title="Not checked yet">–</span>'
      : r.state === 'Out' ? '<span class="pill ok">Out</span>'
        : r.state === 'Gone' ? '<span class="pill">Not found</span>'
          : `<span class="pill ${{ Okay: 'ok', Hospital: 'bad', Jail: 'bad', Federal: 'bad', Traveling: 'info', Abroad: 'info' }[st.state] || 'warn'}" title="${esc(st.description)}">${esc(st.state)}${(st.state === 'Hospital' || st.state === 'Jail') && st.until > Date.now() ? ` ${until(st.until, 'out')}` : ''}</span>${st.state === 'Abroad' || st.state === 'Traveling' ? ` <span class="muted">${esc(bmPlace(st.description))}</span>` : ''}`;
    const e = r.e;
    const ff = e && e.ff !== null && e.ff !== undefined ? `<span class="pill ${e.ff < 2 ? 'ok' : e.ff < 2.75 ? 'warn' : 'bad'}">FF ${e.ff.toFixed(2)}</span>` : '';
    const bs = e && e.bs ? `<span style="color:${bandColor(e.bs, mine) || 'inherit'}" title="${mine ? `${Math.round(e.bs / mine * 100)}% of yours` : ''}">${esc(e.bsHuman || compact(e.bs))}</span>` : '';
    const last = p && p.last && p.last.at ? `<span class="${p.last.status === 'Online' ? 'on-l' : p.last.status === 'Idle' ? 'idle' : ''}">${esc(p.last.status)}</span> ${ago(p.last.at)}` : '';
    const life = p && p.life ? `Life ${num(p.life.current)}/${num(p.life.maximum)}` : '';
    const fac = p && p.faction ? `<a href="https://www.torn.com/factions.php?step=profile&ID=${p.faction.id}">${esc(p.faction.tag || p.faction.name)}</a>${r.mine ? ' <span class="pill info">yours</span>' : ''}` : '';
    const lister = !r.lister ? 'Anonymous' : r.lister.many ? `<span title="${esc(r.lister.names.join(', '))}">${r.lister.many} listers</span>` : `<a href="${profileUrl(r.lister.id)}">${esc(r.lister.name)}</a>`;
    return `<div class="row ${r.state === 'Hospital' || r.state === 'Jail' ? 'down' : ''}">
      <div class="l1"><a class="nm" href="${profileUrl(r.id)}">${esc(r.name)}</a><span class="muted small">[${r.id}] · Lv ${r.level}</span>${status}${ff}${bs}</div>
      <div class="l2"><span><span class="tot">${money(r.reward)}</span>${r.qty > 1 ? ` <span class="muted">× ${r.qty} = ${money(r.total)}</span>` : ''}</span>${r.onTarget > r.total ? `<span title="All bounties on them">${money(r.onTarget)} on player</span>` : ''}${last ? `<span>${last}</span>` : ''}${life ? `<span>${life}</span>` : ''}${fac ? `<span>${fac}</span>` : ''}</div>
      <div class="l3"><span>${lister}</span>${r.reason ? `<span>“${esc(r.reason)}”</span>` : ''}${r.until ? `<span>ends in ${until(r.until, 'now')}</span>` : ''}${p ? `<span>checked ${ago(p.at)}</span>` : ''}</div>
      <div class="acts"><a class="btn att" href="${attackUrl(r.id)}">Attack</a><button class="btn" data-check="${r.id}" title="Check status now">↻</button></div>
    </div>`;
  }

  let limit = 100, renderTimer = 0;
  const renderSoon = () => { if (!renderTimer) renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 300); };
  function render() {
    panel.hidden = !cfg.open;
    const now = Date.now();
    // Who's in range, also when the list is closed (the button's count).
    const ffsOk = !!(ffs.on && ffsKey);
    const mine = (myStats() || {}).total || 0;
    const all = bmRows(data.list, data.people, ffsOk ? est : {}, { group: cfg.group, ownFaction: (me && me.faction) || 0, me: (me && me.id) || 0 }, now);
    const cap = bmCap(cfg.cap, ffsOk, myStats());
    const hide = new Set(cfg.hide);
    const { out, hidden, yes, maybe } = bmFilter(all, cfg.f, hide, cap, ffsOk, !!ffs.error);
    bmSort(out, cfg.sort, cfg.dir);
    view = { yes, maybe, top: [...new Set(out.slice(0, 30).map(r => r.id))].filter(id => yes.has(id) || maybe.has(id)) };
    $('.n').textContent = cfg.paused ? 'off' : data.list.length ? String(new Set(out.filter(r => r.state === 'Okay' || r.state === 'Out').map(r => r.id)).size) : '';
    fab.classList.toggle('paused', !!cfg.paused);
    // With the Mentat button on the page: "One button" hides this button (open it from there), and so does
    // Off, like the other Mentat tools (the user, 2026-12-19); back on from the Mentat tools list. Alone,
    // Off keeps the dimmed button: there's no other way to switch it back on.
    fab.hidden = !!(hubHere() && (hubRead().solo || cfg.paused));
    fab.title = cfg.paused ? 'Bounty Hunter (off)' : 'Bounty Hunter';
    onoff.checked = !cfg.paused;
    if (!cfg.open) return;
    const settings = cfg.view === 'settings' || !myKey();
    set.hidden = !settings;
    bar.hidden = sum.hidden = body.hidden = settings;
    notes.innerHTML = settings ? '' : (cfg.paused ? '<div class="note pause"><b>Off</b><span class="small">No API calls. Showing the last list.</span></div>' : '') + updateHtml(false);
    if (settings) { if (!set.dataset.drawn) { set.innerHTML = settingsHtml(); set.dataset.drawn = '1'; } return; }
    set.dataset.drawn = '';
    if (!bar.dataset.drawn) { bar.innerHTML = barHtml(); bar.dataset.drawn = '1'; }
    const players = new Set(all.map(r => r.id)).size;
    const range = new Set([...yes, ...maybe]);
    const label = k => (k === 'Stats' ? `over ${cap.cap}× your stats` : (BM_STATES.find(s => s[0] === k) || [k, k])[1].toLowerCase());
    const hid = Object.entries(hidden).map(([k, n]) => `${n} ${label(k)}`).join(', ');
    sum.innerHTML = [
      `${num(data.list.length)} bounties · ${num(players)} players · showing ${num(out.length)}`,
      hid ? `hidden: ${esc(hid)}` : '',
      cap.mode === 'wait' ? 'reading your battle stats…' : cap.denied ? '<span class="idle">no stat cap: your key can\'t read your stats (Settings)</span>' : '',
      `checked ${num([...range].filter(id => data.people[id]).length)}/${num(range.size)} · ${calls.filter(t => now - t < MIN).length}/${cfg.rate} a min`,
      linked() ? `Mentat: ${num(pool.from)} shared${pool.err ? ` <span class="err">(${esc(pool.err)})</span>` : ''}` : '',
      listBusy ? 'reading list…' : data.listAt ? `list ${ago(data.listAt)}` : '',
      [tornError, listErr, checkErr, ffs.error].filter(Boolean).map(e => `<span class="err">${esc(e)}</span>`).join(' '),
    ].filter(Boolean).join(' · ');
    if (!data.list.length) { body.innerHTML = `<div class="empty">${listBusy || !data.listAt ? 'Reading the bounty list…' : 'No bounties right now.'}</div>`; return; }
    const shown = out.slice(0, limit);
    const top = body.scrollTop;
    body.innerHTML = out.length ? shown.map(r => rowHtml(r, mine)).join('') + (out.length > shown.length ? `<div class="empty"><button class="btn" data-act="morerows">Show ${Math.min(100, out.length - shown.length)} more</button></div>` : '')
      : '<div class="empty">No bounties match.</div>';
    body.scrollTop = top;
  }

  // ---- Settings ----
  const TOS_ROWS = [
    ['Data Storage', 'Only on this device (the script\'s own storage). Linked to Mentat: the bounty list and the statuses you read are kept on your faction\'s Mentat server for up to 2 days.'],
    ['Data Sharing', 'None. Linked to Mentat: with members of your faction\'s Mentat server.'],
    ['Purpose of Use', 'Public community tool: finding bounty targets'],
    ['Key Storage & Sharing', `${pdaKey ? "Torn PDA's key, used as it is and not saved." : 'Kept in this script\'s storage on this device and sent only to Torn.'} Linking sends it once to the Mentat server, which checks you're a member and doesn't keep it.`],
    ['Key Access Level', 'Public (bounties, players\' profiles). Limited reads your battle stats for the stat cap (or type them in).'],
  ];
  function settingsHtml() {
    const tos = `<table class="tos" aria-label="Torn API terms for Bounty Hunter">${TOS_ROWS.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
    const key = pdaKey ? '<p class="muted">Using the API key you gave Torn PDA.</p>'
      : liveKey ? `<p>API key saved on this device. <button class="btn" data-act="keyoff">Remove</button></p>`
        : `<p>Your Torn API key (Public is enough; Limited also reads your battle stats).</p><div class="join"><input id="key" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="API key" aria-label="Torn API key"><button class="btn primary" data-act="keyon">Save</button></div>`;
    const ffsHtml = ffs.on ? `<p>On (${ffs.premium ? 'premium' : 'free'} account${ffs.pda ? ", Torn PDA's key" : ''}). <button class="btn" data-act="ffsoff">Turn off</button></p>`
      : `<p class="small">Fair fight and estimated stats from <a href="https://ffscouter.com">FFScouter</a>, for the stat cap. Your FFScouter key (your Torn key after signing up at ffscouter.com); requests go only to ffscouter.com.</p>
        <div class="join"><input id="ffskey" type="password" autocomplete="off" spellcheck="false" maxlength="40" placeholder="${pdaKey ? "Empty: Torn PDA's key" : 'FFScouter key'}" aria-label="FFScouter key"></div>
        <label class="ck"><input type="checkbox" id="ffsack"> <span>I have read FFScouter's current <a href="https://ffscouter.com/privacy">data policy</a> and agree to it.</span></label>
        <div class="join"><button class="btn primary" data-act="ffson">Turn on FFScouter</button></div>`;
    const statsLine = bmAmount(cfg.myManual) ? `Using ${num(bmAmount(cfg.myManual))} (typed in).` : me && me.statsAt ? (me.denied ? "Your key can't read them: type your total in." : `${num(me.total)} from your key.`) : 'Not read yet.';
    const linkHtml = linked() ? `<p>Linked${link.name ? ` as <b>${esc(link.name)}</b>` : ''}. ${num(pool.from)} statuses from other members so far. <button class="btn" data-act="linkoff">Unlink</button></p>`
      : `<p class="small">For members of the faction that runs this Mentat server: share the bounty list and status checks with the other members' Bounty Hunter and Mentat, so each player is checked once for everyone.</p>
        <div class="join"><button class="btn primary" data-act="linkon">Link to Mentat</button></div>`;
    return `<h3>Your API key</h3>${key}${tornError ? `<p class="err">${esc(tornError)}</p>` : ''}
      <h3>Status checks</h3><div class="join"><label>Checks a minute <select data-cfg="rate">${[10, 20, 30, 40].map(n => `<option value="${n}" ${cfg.rate === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <h3>FFScouter</h3>${ffsHtml}${ffs.error ? `<p class="err">${esc(ffs.error)}</p>` : ''}
      <h3>Your battle stats</h3><p class="small">${statsLine}</p><div class="join"><input type="text" data-cfg="myManual" placeholder="Total, e.g. 1.2b (empty: from your key)" value="${esc(cfg.myManual)}" aria-label="Your total battle stats"></div>
      <h3>Mentat</h3>${linkHtml}${link.error ? `<p class="err">${esc(link.error)}</p>` : ''}
      <h3>Updates</h3>${updateHtml(true)}<p class="small">Bounty Hunter ${VERSION}${cfg.upd.at ? ` · ${updateReady() ? '' : cfg.upd.err ? '' : 'up to date · '}checked ${ago(cfg.upd.at)}` : ''}</p>${cfg.upd.err ? `<p class="err">${esc(cfg.upd.err)}</p>` : ''}
      <div class="join"><button class="btn" data-act="checkupdate" ${updBusy ? 'disabled' : ''}>Check for updates</button></div>
      <h3>Torn API terms</h3>${tos}
      <p class="small muted">Bounty Hunter ${VERSION} · <a href="${GUIDE}">Guide</a>${myKey() ? ' · <button class="btn" data-act="list">Back to the list</button>' : ''}</p>`;
  }
  const redrawSettings = () => { set.dataset.drawn = ''; render(); };
  const redrawBar = () => { bar.dataset.drawn = ''; render(); };

  // ---- Events ----
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-act],[data-hide],[data-check]');
    if (!t) return;
    if (t.dataset.hide) {
      const k = t.dataset.hide;
      cfg.hide = cfg.hide.includes(k) ? cfg.hide.filter(x => x !== k) : [...cfg.hide, k];
      saveCfg(); return redrawBar();
    }
    if (t.dataset.check) { const id = Number(t.dataset.check); if (!asked.includes(id)) asked.push(id); t.disabled = true; return; }
    const act = t.dataset.act;
    if (act === 'close') { cfg.open = false; saveCfg(); return render(); }
    if (act === 'checkupdate') { t.disabled = true; t.textContent = 'Checking…'; await checkUpdate(); return redrawSettings(); }
    if (act === 'update') { window.open(`${SCRIPT_URL}?v=${encodeURIComponent(cfg.upd.latest)}`, '_blank'); return; }
    if (act === 'list' || act === 'settings') { cfg.view = act; saveCfg(); set.dataset.drawn = ''; bar.dataset.drawn = ''; return render(); }
    if (act === 'dir') { cfg.dir = -cfg.dir; saveCfg(); return redrawBar(); }
    if (act === 'more') { cfg.more = !cfg.more; saveCfg(); return redrawBar(); }
    if (act === 'morerows') { limit += 100; return render(); }
    if (act === 'refresh') { data.nextAt = 0; listDueAt = 0; listErr = ''; return render(); }
    if (act === 'keyon') {
      const k = (root.querySelector('#key').value || '').trim();
      if (!/^[A-Za-z0-9]{16}$/.test(k)) { tornError = 'An API key is 16 letters and numbers.'; return redrawSettings(); }
      liveKey = k; me = null;
      try { await readMe(); await store.set('key', k); if (sharedKey) await sharedKey.set(k); tornError = ''; cfg.view = 'list'; saveCfg(); } catch (x) { liveKey = ''; tornError = x.message; }
      return redrawSettings();
    }
    if (act === 'keyoff') { liveKey = ''; await store.set('key', ''); if (sharedKey) await sharedKey.clear(); await linkOff(); return redrawSettings(); }
    if (act === 'ffson') {
      if (!root.querySelector('#ffsack').checked) { ffs.error = "Please confirm you've read FFScouter's data policy."; return redrawSettings(); }
      const k = (root.querySelector('#ffskey').value || '').trim();
      t.disabled = true;
      await ffsOn(k || pdaKey, !k && !!pdaKey);
      return redrawSettings();
    }
    if (act === 'ffsoff') { await ffsOff(''); return redrawSettings(); }
    if (act === 'linkon') { t.disabled = true; await linkOn(); return redrawSettings(); }
    if (act === 'linkoff') { await linkOff(); return redrawSettings(); }
  });
  let typing = 0;
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.f !== undefined) cfg.f[t.dataset.f] = t.value;
    else if (t.dataset.cfg === 'cap' || t.dataset.cfg === 'myManual') cfg[t.dataset.cfg] = t.value.trim();
    else return;
    saveCfg(); limit = 100;
    clearTimeout(typing); typing = setTimeout(render, 250);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-onoff]')) { cfg.paused = !t.checked; saveCfg(); hubSync(); return render(); } // off: no API calls
    if (t.dataset.cfg === 'sort') { cfg.sort = t.value; cfg.dir = BM_ASC.has(t.value) ? 1 : -1; saveCfg(); return redrawBar(); }
    if (t.dataset.cfg === 'group') { cfg.group = t.checked; saveCfg(); return render(); }
    if (t.dataset.cfg === 'rate') { cfg.rate = Number(t.value) || 20; saveCfg(); }
    if (t.dataset.cfg === 'myManual') redrawSettings();
  });

  // The button: tap to open or close, drag to move (kept as a share of the screen).
  let drag = null;
  const place = () => {
    const p = cfg.pos;
    fab.style.left = `${Math.max(4, Math.min(window.innerWidth - 50, p ? p.x * window.innerWidth : window.innerWidth - 58))}px`;
    fab.style.top = `${Math.max(4, Math.min(window.innerHeight - 50, p ? p.y * window.innerHeight : window.innerHeight * 0.55))}px`;
  };
  fab.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, left: fab.offsetLeft, top: fab.offsetTop, moved: false }; fab.setPointerCapture(e.pointerId); });
  fab.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    fab.style.left = `${Math.max(4, Math.min(window.innerWidth - 50, drag.left + dx))}px`;
    fab.style.top = `${Math.max(4, Math.min(window.innerHeight - 50, drag.top + dy))}px`;
  });
  fab.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved) { cfg.pos = { x: fab.offsetLeft / window.innerWidth, y: fab.offsetTop / window.innerHeight }; saveCfg(); return; }
    cfg.open = !cfg.open;
    if (cfg.open) { bar.dataset.drawn = ''; set.dataset.drawn = ''; }
    saveCfg(); render();
  });
  fab.addEventListener('pointercancel', () => { drag = null; });
  window.addEventListener('resize', place);
  place();

  // ---- The Mentat button (the user's request, 2026-12-19): with other Mentat scripts on the page,
  // Bounty Hunter joins their Mentat tools list (web/pda/hub.js: page events 'mentat-hub', switches in
  // torn.com's localStorage 'mentat.hub'). It never draws that button itself, so on its own nothing
  // changes. Its switch there is the same as the one in Bounty Hunter's header (off: no API calls),
  // live both ways; Open opens the list; "One button" hides Bounty Hunter's own button.
  const HUB_EV = 'mentat-hub', HUB_KEY = 'mentat.hub', HUB_ID = 'bounty';
  const hubRead = () => { try { const v = JSON.parse(localStorage.getItem(HUB_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const hubWrite = v => { try { localStorage.setItem(HUB_KEY, JSON.stringify(v)); } catch (e) { /* storage off */ } };
  const hubSend = (type, d) => document.dispatchEvent(new CustomEvent(HUB_EV, { detail: JSON.stringify({ ...(d || {}), type }) }));
  const hubHere = () => document.documentElement.hasAttribute('data-mentat-hub');
  const hubInfo = () => ({ id: HUB_ID, name: 'Bounty Hunter', version: VERSION, guide: GUIDE, panel: true, on: !cfg.paused, order: 7, live: true });
  function hubSync() { // Bounty Hunter's own switch -> the Mentat tools list
    const v = hubRead();
    v.off = v.off || {};
    if (cfg.paused) v.off[HUB_ID] = true; else delete v.off[HUB_ID];
    hubWrite(v);
    hubSend('register', hubInfo());
  }
  function setOn(on) { cfg.paused = !on; saveCfg(); render(); }
  document.addEventListener(HUB_EV, e => {
    let m;
    try { m = JSON.parse(e.detail); } catch (x) { return; }
    if (!m) return;
    if (m.type === 'hello') { hubSend('register', hubInfo()); render(); } // the button has just been drawn
    else if (m.type === 'solo') render();
    else if (m.id === HUB_ID && m.type === 'off') { cfg.open = false; setOn(false); } // gone from the page, as the other tools
    else if (m.id === HUB_ID && m.type === 'on') setOn(true);
    else if (m.id === HUB_ID && m.type === 'open') { cfg.open = true; bar.dataset.drawn = ''; set.dataset.drawn = ''; saveCfg(); render(); }
  });
  hubSync();

  // The window moves and resizes (the user's request, 2026-12-19, for every tool): drag the header to
  // move it, the corner grip to resize it, with a mouse or a finger. Kept in cfg.box (left, top, width,
  // height in px) and kept on screen when the window changes; until moved it sits on the right.
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function fit() {
    const b = cfg.box;
    if (!b) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    b.w = clamp(b.w || 480, 280, Math.max(280, vw - 8));
    b.h = clamp(b.h || vh - 16, 220, Math.max(220, vh - 8));
    b.x = clamp(b.x, 0, Math.max(0, vw - b.w));
    b.y = clamp(b.y, 0, Math.max(0, vh - 60));
    Object.assign(panel.style, { left: `${b.x}px`, top: `${b.y}px`, right: 'auto', bottom: 'auto', width: `${b.w}px`, height: `${Math.min(b.h, vh - b.y - 4)}px` });
  }
  function dragger(el, onMove) {
    let st = null;
    el.addEventListener('pointerdown', ev => {
      if (ev.button > 0 || ev.target.closest('button,a,input,select,label')) return;
      const r = panel.getBoundingClientRect();
      st = { x: ev.clientX, y: ev.clientY, moved: false, r };
      try { el.setPointerCapture(ev.pointerId); } catch (x) { /* older browsers */ }
    });
    el.addEventListener('pointermove', ev => {
      if (!st) return;
      const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
      if (!st.moved && Math.hypot(dx, dy) < 6) return;
      st.moved = true;
      ev.preventDefault();
      onMove(st.r, dx, dy);
      fit();
    });
    const end = () => { if (st && st.moved) saveCfg(); st = null; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  dragger($('.hd'), (r, dx, dy) => { cfg.box = { x: r.left + dx, y: r.top + dy, w: r.width, h: r.height }; });
  dragger($('.rz'), (r, dx, dy) => { cfg.box = { x: r.left, y: r.top, w: r.width + dx, h: r.height + dy }; });
  window.addEventListener('resize', fit);
  fit();
  document.documentElement.appendChild(host);
  render();

  // Countdowns every second; the loop every second; a redraw every 5 s for the "ago"s.
  setInterval(() => {
    for (const el of root.querySelectorAll('[data-until]')) {
      const left = Number(el.dataset.until) - Date.now();
      el.textContent = left > 0 ? dur(left) : el.dataset.done;
    }
    tick();
  }, SEC);
  setInterval(() => { if (cfg.open && !document.hidden) render(); }, 5 * SEC);
})();
