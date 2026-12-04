'use strict';
// War payout maths (Leadership → War payouts; the user's request 2026-12-04, modelled on TC
// ArmaSync's War Payout Calculator): each member's numbers for one ranked war from Torn's own
// records, and what they're paid under the leadership's settings. Pure functions, no DOM:
// leadership.js calls payCalc(); Node tests require this file.
//
// The data (features/leadership.js fetches it with the leader's own key). Field names are from
// Torn's API v2 spec (www.torn.com/swagger/openapi.json, checked 2026-12-04):
//   rankedwarreport: start, end, winner, factions[].{id, name, score, attacks, rank, rewards
//     {respect, points, items[{id, name, quantity}]}, members[{id, name, level, attacks, score}]}
//   faction chains + chainreport: id, start, end, details.chain, bonuses[{attacker_id, chain, respect}]
//   faction attacks with filters=outgoing: started, attacker{id, name}, defender{id, faction{id}},
//     result (None, Attacked, Mugged, Hospitalized, Arrested, Looted, Lost, Stalemate, Assist,
//     Escape, Timeout, Special, Bounty, Interrupted), respect_gain, chain (0 = not in a chain),
//     is_ranked_war, is_stealthed
// Compact attack rows: [started (s), attacker id, defender id, defender faction id, result index,
//   respect, chain position, flags (1 = ranked war hit, 2 = stealthed)].

const PAY_RESULTS = ['None', 'Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Lost', 'Stalemate', 'Assist', 'Escape', 'Timeout', 'Special', 'Bounty', 'Interrupted'];
const PAY_WIN = new Set(['Attacked', 'Mugged', 'Hospitalized', 'Arrested', 'Looted', 'Special', 'Bounty']);
// An attack the member made and didn't win (the target beat them, held them off, or got away).
const PAY_LOSS = new Set(['Lost', 'Stalemate', 'Timeout', 'Escape']);

// [key, label, what it counts]
const PAY_METRICS = [
  ['totalHits', 'Total hits', 'War hits plus the outside hits that count'],
  ['warHits', 'Attacks made', 'War hits: wins on the enemy faction that counted toward the ranked war'],
  ['outsideHits', 'Outside hits', 'Non-war wins during the war: in the chains ticked under War filters, or all of them'],
  ['respect', 'Respect', 'Respect from war hits, plus outside hits unless "non-war respect" is excluded'],
  ['score', 'War score', "Each member's score in Torn's war report (the cutoff doesn't change it)"],
  ['assists', 'Assists', 'Assists on the enemy, plus outside assists unless excluded'],
  ['hosps', 'Hospitalizations', 'War hits that put the target in hospital'],
  ['stealthed', 'Stealthed', 'Stealthed war hits'],
  ['mugs', 'Mugs', 'Mugs among the hits that count'],
  ['losses', 'Losses', "Attacks the member made and didn't win (lost, stalemate, timed out, target escaped), on the enemy plus outside unless excluded. Deducted in flat rate mode"],
];
const PAY_KEYS = PAY_METRICS.map(m => m[0]);

function payDefaults() {
  const zero = () => Object.fromEntries(PAY_KEYS.map(k => [k, 0]));
  return {
    mode: 'percent', budget: 0, minAttacks: 1, roundTo: 1,
    expenses: [],
    // The faction's way (the user's call, 2026-12-04): attacks made (war hits that counted), respect
    // earned from war and outside hits without chain bonus respect, outside hits and assists; an even
    // split until leadership sets its own.
    weights: { ...zero(), warHits: 25, respect: 25, outsideHits: 25, assists: 25 },
    rates: zero(),
    cutoff: 0,                 // unix seconds, 0 = the whole war
    outsideScope: 'chains',    // 'chains' (hits in ticked chains of 10+) or 'all'
    chainsOff: [],             // chain ids not ticked
    exclude: { chainBonusRespect: true, nonWarRespect: false, nonWarAssists: true, nonWarLosses: true },
    bonusRules: [],            // { metric, kind: 'top'|'atleast', n, amount }
    penaltyRules: [],          // { metric, kind: 'atleast'|'below', n, amount }
    adjust: {},                // member id -> { bonus, penalty, note }
  };
}

// Settings from anywhere (a preset, a draft, an older version) with every field there and sane.
function payClean(s) {
  const d = payDefaults();
  s = s && typeof s === 'object' ? s : {};
  const n = (v, lo = 0, hi = 1e15) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0; };
  const out = { ...d };
  out.mode = s.mode === 'flat' ? 'flat' : 'percent';
  out.budget = n(s.budget);
  out.minAttacks = Math.floor(n(s.minAttacks, 0, 1e6));
  out.roundTo = [1, 1000, 10000, 100000, 1000000].includes(Number(s.roundTo)) ? Number(s.roundTo) : 1;
  out.expenses = (Array.isArray(s.expenses) ? s.expenses : []).slice(0, 30).map(e => ({ label: String((e && e.label) || '').slice(0, 60), amount: n(e && e.amount) }));
  out.weights = Object.fromEntries(PAY_KEYS.map(k => [k, n(s.weights && s.weights[k], 0, 100)]));
  out.rates = Object.fromEntries(PAY_KEYS.map(k => [k, n(s.rates && s.rates[k])]));
  out.cutoff = Math.floor(n(s.cutoff, 0, 4e9));
  out.outsideScope = s.outsideScope === 'all' ? 'all' : 'chains';
  out.chainsOff = (Array.isArray(s.chainsOff) ? s.chainsOff : []).map(Number).filter(Number.isFinite).slice(0, 200);
  const ex = s.exclude || {};
  out.exclude = Object.fromEntries(Object.keys(d.exclude).map(k => [k, ex[k] === undefined ? d.exclude[k] : !!ex[k]]));
  const rule = (r, kinds) => ({ metric: PAY_KEYS.includes(r && r.metric) ? r.metric : 'warHits', kind: kinds.includes(r && r.kind) ? r.kind : kinds[0], n: n(r && r.n, 0, 1e9), amount: n(r && r.amount), label: String((r && r.label) || '').slice(0, 60) });
  out.bonusRules = (Array.isArray(s.bonusRules) ? s.bonusRules : []).slice(0, 30).map(r => rule(r, ['top', 'atleast']));
  out.penaltyRules = (Array.isArray(s.penaltyRules) ? s.penaltyRules : []).slice(0, 30).map(r => rule(r, ['atleast', 'below']));
  out.adjust = {};
  for (const [id, a] of Object.entries(s.adjust && typeof s.adjust === 'object' ? s.adjust : {})) {
    if (!/^\d{1,10}$/.test(id) || !a) continue;
    const x = { bonus: n(a.bonus), penalty: n(a.penalty), note: String(a.note || '').slice(0, 80) };
    if (x.bonus || x.penalty || x.note) out.adjust[id] = x;
  }
  return out;
}

// Chains during the war that can pay outside hits (10+ hits), and whether each is ticked.
function payChains(data, s) {
  return (data.chains || []).filter(c => c.length >= 10).map(c => ({ ...c, on: !s.chainsOff.includes(c.id) }));
}

// Each member's numbers. Members: everyone in Torn's war report for our side, plus anyone in the
// faction who made a counted attack (an outside hit, say) without being in it.
function payStats(data, s) {
  const enemy = data.enemy ? data.enemy.id : 0;
  const start = data.start;
  const end = s.cutoff ? Math.min(s.cutoff, data.end) : data.end;
  const ticked = payChains(data, s).filter(c => c.on);
  const inTicked = t => ticked.some(c => t >= c.start && t <= c.end);
  // Chain bonus respect: bonus hits listed in the chain reports (attacker, chain position), per chain.
  const bonus = new Map();
  for (const c of data.chains || []) for (const b of c.bonuses || []) bonus.set(`${b[0]}:${b[1]}:${c.id}`, { respect: b[2], start: c.start, end: c.end });
  const bonusOf = (attacker, pos, t) => {
    if (!pos) return 0;
    for (const c of data.chains || []) {
      if (t < c.start || t > c.end) continue;
      const b = bonus.get(`${attacker}:${pos}:${c.id}`);
      if (b) return b.respect;
    }
    return 0;
  };
  const stats = new Map();
  const row = id => {
    let r = stats.get(id);
    if (!r) {
      const m = (data.members || {})[id] || {};
      r = { id, name: m.name || (data.names || {})[id] || `#${id}`, level: m.level || 0, warHits: 0, outsideHits: 0, totalHits: 0, respect: 0, score: Number(m.score) || 0, assists: 0, hosps: 0, stealthed: 0, mugs: 0, losses: 0, respectOutside: 0, reportAttacks: m.attacks || 0 };
      stats.set(id, r);
    }
    return r;
  };
  for (const id of Object.keys(data.members || {})) row(Number(id));
  if (data.attacksOk) {
    for (const a of data.attacks || []) {
      const [t, att, , defFac, ri, respect, pos, flags] = a;
      if (t < start || t > end) continue;
      const res = PAY_RESULTS[ri] || 'None';
      const onEnemy = enemy && defFac === enemy;
      const war = !!(flags & 1);
      const r = row(att);
      let resp = Number(respect) || 0;
      if (s.exclude.chainBonusRespect && pos) resp = Math.max(0, resp - bonusOf(att, pos, t));
      if (PAY_WIN.has(res)) {
        if (war) {
          r.warHits++;
          r.respect += resp;
          if (res === 'Hospitalized') r.hosps++;
          if (flags & 2) r.stealthed++;
          if (res === 'Mugged') r.mugs++;
        } else if (s.outsideScope === 'all' || (pos > 0 && inTicked(t))) {
          r.outsideHits++;
          r.respectOutside += resp;
          if (res === 'Mugged') r.mugs++;
        }
      } else if (res === 'Assist') {
        if (onEnemy || !s.exclude.nonWarAssists) r.assists++;
      } else if (PAY_LOSS.has(res)) {
        if (onEnemy || !s.exclude.nonWarLosses) r.losses++;
      }
    }
  } else {
    // Without the attack log (no faction API access): war hits from Torn's war report only.
    for (const r of stats.values()) r.warHits = r.reportAttacks;
  }
  for (const r of stats.values()) {
    if (!s.exclude.nonWarRespect) r.respect += r.respectOutside;
    r.respect = Math.round(r.respect * 100) / 100;
    r.totalHits = r.warHits + r.outsideHits;
  }
  // Leave out people with nothing at all (an outside hitter outside the scope, say).
  return [...stats.values()].filter(r => r.totalHits || r.score || r.assists || r.losses || (data.members || {})[r.id]);
}

// Top n by a metric (ties at the edge all count), among people with more than zero.
function payTop(rows, metric, n) {
  const sorted = rows.filter(r => r.stats[metric] > 0).sort((a, b) => b.stats[metric] - a.stats[metric]);
  if (!n || !sorted.length) return new Set();
  const edge = sorted[Math.min(n, sorted.length) - 1].stats[metric];
  return new Set(sorted.filter(r => r.stats[metric] >= edge).map(r => r.id));
}

// The payout. Percentage mode: budget − expenses − bonuses is shared out by the metric weights
// (each metric's share split by each eligible member's part of it). Flat rate: $ per unit of each
// metric, losses deducted. Then rule and individual penalties; nobody goes below $0; totals are
// rounded down to `roundTo`.
function payCalc(data, settings) {
  const s = payClean(settings);
  const warnings = [];
  if (!data.attacksOk) warnings.push("Your key can't read the faction's attack log (it needs faction API access), so only attacks made and war score are known: everything else counts as 0.");
  const stats = payStats(data, s);
  const rows = stats.map(st => ({ id: st.id, name: st.name, level: st.level, stats: st, eligible: st.warHits >= s.minAttacks, perf: 0, bonus: 0, penalty: 0, total: 0, why: [] }));
  const eligible = rows.filter(r => r.eligible);
  const sum = k => eligible.reduce((a, r) => a + (r.stats[k] || 0), 0);
  const totals = Object.fromEntries(PAY_KEYS.map(k => [k, sum(k)]));
  const label = k => (PAY_METRICS.find(m => m[0] === k) || [k, k])[1];
  // Bonuses: rules (eligible members only), then individual ones (anyone).
  for (const rule of s.bonusRules) {
    if (!rule.amount) continue;
    const winners = rule.kind === 'top' ? payTop(eligible, rule.metric, rule.n) : new Set(eligible.filter(r => r.stats[rule.metric] >= rule.n).map(r => r.id));
    for (const r of eligible) if (winners.has(r.id)) { r.bonus += rule.amount; r.why.push(`+ ${rule.label || (rule.kind === 'top' ? `top ${rule.n} ${label(rule.metric).toLowerCase()}` : `${rule.n}+ ${label(rule.metric).toLowerCase()}`)}`); }
  }
  for (const r of rows) {
    const a = s.adjust[r.id];
    if (a && a.bonus) { r.bonus += a.bonus; r.why.push(`+ ${a.note || 'individual bonus'}`); }
  }
  const expenses = s.expenses.reduce((a, e) => a + e.amount, 0);
  const bonusTotal = rows.reduce((a, r) => a + r.bonus, 0);
  if (s.mode === 'percent') {
    const weightSum = PAY_KEYS.filter(k => k !== 'losses').reduce((a, k) => a + s.weights[k], 0);
    if (!s.budget) warnings.push('Set a total payout budget to share out.');
    else if (Math.abs(weightSum - 100) > 0.001) warnings.push(`The metric weights add up to ${Math.round(weightSum * 100) / 100}%, not 100%.`);
    const pool = Math.max(0, s.budget - expenses - bonusTotal);
    if (s.budget && s.budget - expenses - bonusTotal < 0) warnings.push('Expenses and bonuses are more than the budget: nothing is left for performance pay.');
    for (const k of PAY_KEYS) {
      if (k === 'losses' || !s.weights[k] || !totals[k]) continue;
      const part = pool * (s.weights[k] / 100);
      for (const r of eligible) r.perf += part * (r.stats[k] / totals[k]);
    }
    for (const k of PAY_KEYS) if (k !== 'losses' && s.weights[k] && !totals[k]) warnings.push(`Nobody has any ${label(k).toLowerCase()}, so its ${s.weights[k]}% isn't paid out.`);
  } else {
    for (const r of eligible) {
      for (const k of PAY_KEYS) if (k !== 'losses') r.perf += s.rates[k] * r.stats[k];
      r.perf -= s.rates.losses * r.stats.losses;
    }
  }
  // Penalties: rules (eligible members), then individual ones.
  for (const rule of s.penaltyRules) {
    if (!rule.amount) continue;
    for (const r of eligible) {
      const v = r.stats[rule.metric];
      if (rule.kind === 'atleast' ? v >= rule.n : v < rule.n) { r.penalty += rule.amount; r.why.push(`− ${rule.label || `${rule.kind === 'atleast' ? `${rule.n}+` : `under ${rule.n}`} ${label(rule.metric).toLowerCase()}`}`); }
    }
  }
  for (const r of rows) {
    const a = s.adjust[r.id];
    if (a && a.penalty) { r.penalty += a.penalty; r.why.push(`− ${a.note || 'individual penalty'}`); }
    const raw = r.perf + r.bonus - r.penalty;
    r.total = Math.max(0, Math.floor(raw / s.roundTo) * s.roundTo);
    r.perf = Math.round(r.perf);
  }
  rows.sort((a, b) => b.total - a.total || b.stats.warHits - a.stats.warHits || a.name.localeCompare(b.name));
  const paid = rows.reduce((a, r) => a + r.total, 0);
  for (const r of rows) r.share = paid ? r.total / paid : 0;
  const remaining = s.budget ? s.budget - expenses - paid : null;
  if (remaining !== null && remaining < 0) warnings.push(`Over budget by $${Math.round(-remaining).toLocaleString('en-US')}.`);
  if (s.mode === 'flat' && !PAY_KEYS.some(k => s.rates[k])) warnings.push('Set a $ rate for at least one metric.');
  return {
    settings: s, rows, warnings,
    totals: { ...totals, eligible: eligible.length, members: rows.length, perf: rows.reduce((a, r) => a + r.perf, 0), bonus: bonusTotal, penalty: rows.reduce((a, r) => a + r.penalty, 0), expenses, paid, budget: s.budget, remaining },
    chains: payChains(data, s),
  };
}

// Estimated value of the war's rewards: items at Torn's market value (itemValue(id) → $), points at
// the points market price.
function payRewardValue(data, itemValue, pointPrice) {
  const items = ((data.rewards && data.rewards.items) || []).map(i => ({ ...i, each: itemValue(i.id) || 0, value: (itemValue(i.id) || 0) * (i.quantity || 1) }));
  const points = (data.rewards && data.rewards.points) || 0;
  const pointsValue = points && pointPrice ? points * pointPrice : 0;
  return { items, itemsValue: items.reduce((a, i) => a + i.value, 0), points, pointPrice: pointPrice || 0, pointsValue, total: items.reduce((a, i) => a + i.value, 0) + pointsValue };
}

if (typeof module !== 'undefined') {
  module.exports = { PAY_RESULTS, PAY_WIN, PAY_LOSS, PAY_METRICS, PAY_KEYS, payDefaults, payClean, payChains, payStats, payCalc, payTop, payRewardValue };
}
