'use strict';
// Leadership tools (the user's request, 2026-12-04): who counts as faction leadership on this
// server, and what the leadership-only tools keep here. Leadership = Mentat admins (the owner and
// server admins) plus members whose faction position an admin ticked (Leadership → Access in the
// app). Every leadership route in server.js checks it; later tools add their routes behind the
// same check and keep their data here.
//
// War payouts (the first tool): the leader's device works the payout out with their own key; this
// keeps the leadership's shared presets, and each published payout: a read-only page for the
// faction (/payout/<warId>-<sig>, an HMAC like the war report links, so it can't be guessed) and
// who has been paid. Kept in leadership.json (in the backups).

const path = require('path');
const { Store } = require('../src/main/store');

const MAX_PRESETS = 40;
const MAX_PUBLISHED = 60;
const METRICS = ['totalHits', 'warHits', 'outsideHits', 'respect', 'score', 'assists', 'hosps', 'stealthed', 'mugs', 'losses'];
const fail = (status, message) => Object.assign(new Error(message), { status });
const num = (v, lo = -1e15, hi = 1e15) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0; };
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

class Leadership {
  constructor({ dataDir }) {
    this.db = new Store(path.join(dataDir, 'leadership.json'), { positions: [], presets: [], payouts: {}, payoutDefaults: null, boardUse: {} }, { debounceMs: 2000 });
  }

  // ---- War board use (the user's request, 2026-12-31) ----
  // When each player last used the war board plugin or Mentat itself, wherever (the user, 2026-12-31:
  // "as long as they've used any of it it counts"; server.js BOARD_DEVICE says which sign-ins).
  noteBoard(pid, at = Date.now()) {
    const t = this.db.data.boardUse;
    if (!pid || at - (t[pid] || 0) < 60e3) return; // to the minute
    t[pid] = at;
    this.db.save();
  }

  // Each faction member with their last use (0 = none known).
  boardUse(roster) {
    return roster.map(m => ({ ...m, at: this.db.data.boardUse[m.id] || 0 }));
  }

  // ---- Access ----
  positions() { return this.db.data.positions || []; }

  setPositions(list) {
    const clean = [...new Set((Array.isArray(list) ? list : []).map(x => str(x, 40).trim()).filter(Boolean))].slice(0, 20);
    this.db.set('positions', clean);
    return clean;
  }

  isLeaderPosition(position) {
    const p = String(position || '').trim().toLowerCase();
    return !!p && this.positions().some(x => x.toLowerCase() === p);
  }

  // ---- War payouts: presets ----
  presets() { return this.db.data.presets || []; }

  savePreset(name, settings, by) {
    name = str(name, 60).trim();
    if (!name) throw fail(400, 'Give the preset a name.');
    if (!settings || typeof settings !== 'object' || JSON.stringify(settings).length > 30000) throw fail(400, 'Those settings are too big.');
    // Per-member adjustments and the cutoff belong to one war, not a preset.
    const { adjust, cutoff, chainsOff, ...keep } = settings;
    const list = this.presets().filter(p => p.name.toLowerCase() !== name.toLowerCase());
    list.unshift({ id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name, settings: keep, by: str(by, 40), at: Date.now() });
    this.db.set('presets', list.slice(0, MAX_PRESETS));
    return list[0];
  }

  // The faction's defaults: where every new war's payout starts (any leader can change them).
  defaults() { return this.db.data.payoutDefaults || null; }

  setDefaults(settings, by) {
    if (settings === null) { this.db.set('payoutDefaults', null); return null; }
    if (!settings || typeof settings !== 'object' || JSON.stringify(settings).length > 30000) throw fail(400, 'Those settings are too big.');
    const { adjust, cutoff, chainsOff, ...keep } = settings;
    const rec = { settings: keep, by: str(by, 40), at: Date.now() };
    this.db.set('payoutDefaults', rec);
    return rec;
  }

  deletePreset(id) {
    this.db.set('presets', this.presets().filter(p => p.id !== String(id)));
  }

  // ---- War payouts: published ----
  payout(warId) { return (this.db.data.payouts || {})[Number(warId)] || null; }

  list() {
    return Object.values(this.db.data.payouts || {}).sort((a, b) => b.war.end - a.war.end).map(p => ({
      warId: p.war.id, opponent: p.war.opponent, end: p.war.end, publishedAt: p.publishedAt, by: p.by,
      paid: p.totals.paid, members: p.rows.length, paidCount: p.rows.filter(r => p.paidOf[r.id]).length,
    }));
  }

  // What the leader's device worked out, checked and trimmed to what the page shows.
  publish(warId, payout, by) {
    const id = Number(warId);
    if (!Number.isInteger(id) || id <= 0) throw fail(400, 'Which war?');
    if (!payout || typeof payout !== 'object' || !Array.isArray(payout.rows)) throw fail(400, 'Nothing to publish.');
    if (JSON.stringify(payout).length > 400000) throw fail(400, 'That payout is too big.');
    const w = payout.war || {};
    const rows = payout.rows.slice(0, 200).map(r => ({
      id: Math.floor(num(r.id, 0)), name: str(r.name, 40), eligible: !!r.eligible,
      stats: Object.fromEntries(METRICS.map(k => [k, num(r.stats && r.stats[k], -1e12, 1e12)])),
      perf: num(r.perf), bonus: num(r.bonus), penalty: num(r.penalty), total: num(r.total, 0),
      why: (Array.isArray(r.why) ? r.why : []).slice(0, 10).map(x => str(x, 80)),
    })).filter(r => r.id > 0);
    const t = payout.totals || {};
    const prev = this.payout(id);
    const rec = {
      war: { id, opponent: str(w.opponent, 60), start: num(w.start, 0), end: num(w.end, 0), won: !!w.won, score: str(w.score, 30) },
      mode: payout.mode === 'flat' ? 'flat' : 'percent',
      summary: (Array.isArray(payout.summary) ? payout.summary : []).slice(0, 20).map(x => str(x, 140)),
      totals: { budget: num(t.budget, 0), expenses: num(t.expenses, 0), paid: num(t.paid, 0), bonus: num(t.bonus), penalty: num(t.penalty), remaining: t.remaining == null ? null : num(t.remaining) },
      expenses: (Array.isArray(payout.expenses) ? payout.expenses : []).slice(0, 30).map(e => ({ label: str(e && e.label, 60), amount: num(e && e.amount, 0) })),
      rows,
      publishedAt: Date.now(), by: str(by, 40),
      firstPublishedAt: prev ? prev.firstPublishedAt || prev.publishedAt : Date.now(),
      // Paid ticks stay for the members still in the payout.
      paidOf: prev ? Object.fromEntries(Object.entries(prev.paidOf || {}).filter(([pid]) => rows.some(r => String(r.id) === pid))) : {},
    };
    const all = { ...(this.db.data.payouts || {}), [id]: rec };
    const keep = Object.values(all).sort((a, b) => b.war.end - a.war.end).slice(0, MAX_PUBLISHED).map(p => p.war.id);
    this.db.set('payouts', Object.fromEntries(keep.map(k => [k, all[k]])));
    return rec;
  }

  unpublish(warId) {
    const all = { ...(this.db.data.payouts || {}) };
    delete all[Number(warId)];
    this.db.set('payouts', all);
  }

  setPaid(warId, memberId, paid, by) {
    const p = this.payout(warId);
    if (!p) throw fail(409, "That war's payout isn't published.");
    if (!p.rows.some(r => r.id === Number(memberId))) throw fail(400, "That member isn't in the payout.");
    if (paid) p.paidOf[Number(memberId)] = { at: Date.now(), by: str(by, 40) };
    else delete p.paidOf[Number(memberId)];
    this.db.set('payouts', { ...this.db.data.payouts, [p.war.id]: p });
    return p;
  }

  // Names changed on Torn (the user's report, 2026-12-04: an old name stayed after a name change):
  // nameOf(pid) gives a player's current name ('' = unknown); stored names that differ are updated.
  syncNames(nameOf) {
    let n = 0;
    for (const p of Object.values(this.db.data.payouts || {})) for (const r of p.rows) { const name = nameOf(r.id); if (name && r.name !== name) { r.name = name; n++; } }
    if (n) this.db.save();
    return n;
  }

  flush() { this.db.flush(); }
}

// ---- The faction's page: /payout/<warId>-<sig> (no sign-in, no scripts) ----
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const n0 = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const day = ms => (ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '');
const LABELS = { warHits: 'Attacks', outsideHits: 'Outside', respect: 'Respect', score: 'Score', assists: 'Assists', hosps: 'Hosps', stealthed: 'Stealth', mugs: 'Mugs', losses: 'Losses' };

function payoutPage(p, { highlight = 0 } = {}) {
  if (!p) return shell('Payout not found', '<p class="muted">This payout isn\'t published (any more). Ask leadership for a new link.</p>');
  const shown = Object.keys(LABELS).filter(k => p.rows.some(r => r.stats[k]));
  const paidCount = p.rows.filter(r => p.paidOf[r.id]).length;
  const paidSum = p.rows.filter(r => p.paidOf[r.id]).reduce((a, r) => a + r.total, 0);
  const body = `
  <p class="muted">${esc(p.war.won ? 'Won' : 'Lost')} against <b>${esc(p.war.opponent)}</b>${p.war.score ? ` · ${esc(p.war.score)}` : ''} · ended ${esc(day(p.war.end * 1000))} TCT</p>
  <div class="cards">
    <div class="card"><div class="k">Paid out</div><div class="v">${money(p.totals.paid)}</div><div class="muted small">${p.rows.filter(r => r.total > 0).length} members</div></div>
    ${p.totals.budget ? `<div class="card"><div class="k">Budget</div><div class="v">${money(p.totals.budget)}</div>${p.totals.expenses ? `<div class="muted small">${money(p.totals.expenses)} faction expenses</div>` : ''}</div>` : ''}
    <div class="card"><div class="k">Paid so far</div><div class="v">${paidCount} / ${p.rows.filter(r => r.total > 0).length}</div><div class="muted small">${money(paidSum)}</div></div>
  </div>
  ${p.summary.length ? `<details><summary>How it's worked out</summary><ul>${p.summary.map(x => `<li>${esc(x)}</li>`).join('')}${p.expenses.map(e => `<li>Faction expense: ${esc(e.label || 'expense')} ${money(e.amount)}</li>`).join('')}</ul></details>` : ''}
  <div class="tw"><table>
    <tr><th>Member</th>${shown.map(k => `<th class="n">${LABELS[k]}</th>`).join('')}<th class="n">Bonus</th><th class="n">Penalty</th><th class="n">Payout</th><th>Paid</th></tr>
    ${p.rows.map(r => `<tr class="${r.id === highlight ? 'me' : ''}${r.total ? '' : ' zero'}"><td><a href="https://www.torn.com/profiles.php?XID=${r.id}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>${r.why.length ? `<div class="muted small">${r.why.map(esc).join(' · ')}</div>` : ''}${r.eligible ? '' : '<div class="muted small">below the minimum</div>'}</td>
      ${shown.map(k => `<td class="n">${n0(r.stats[k])}</td>`).join('')}
      <td class="n">${r.bonus ? money(r.bonus) : '–'}</td><td class="n">${r.penalty ? `−${money(r.penalty)}` : '–'}</td><td class="n"><b>${money(r.total)}</b></td>
      <td>${r.total ? (p.paidOf[r.id] ? `<span class="ok">✓ paid</span><div class="muted small">${esc(day(p.paidOf[r.id].at))}</div>` : '<span class="muted">not yet</span>') : ''}</td></tr>`).join('')}
  </table></div>
  <p class="muted small">Published by ${esc(p.by || 'leadership')} on ${esc(day(p.publishedAt))} TCT${p.firstPublishedAt && p.firstPublishedAt !== p.publishedAt ? ` (first ${esc(day(p.firstPublishedAt))})` : ''}. From Torn's war report and the faction's attack log. Mentat · free tools for the faction.</p>`;
  return shell(`War payout · ${p.war.opponent || `war ${p.war.id}`}`, body);
}

function shell(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title><link rel="icon" href="/assets/mentat-mark.png"><style>
:root{color-scheme:dark;--bg:#17120d;--card:#211a13;--line:#3e3226;--text:#f6f1e9;--muted:#c4b8a8;--accent:#debca0;--ok:#9be3ad}
@media (prefers-color-scheme:light){:root{color-scheme:light;--bg:#f5f0e8;--card:#fffdf9;--line:#e0d5c6;--text:#1d1710;--muted:#5c5144;--accent:#7a5a36;--ok:#1d5e30}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:20px 16px 40px}a{color:var(--accent)}.muted{color:var(--muted)}.small{font-size:12.5px}.ok{color:var(--ok);font-weight:600}
header{display:flex;gap:12px;align-items:center;margin-bottom:6px}header img{width:36px}h1{font-size:22px;margin:0}
.cards{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-width:160px}
.card .k{color:var(--muted);font-size:13px}.card .v{font-size:20px;font-weight:700}
details{margin:8px 0 12px}summary{cursor:pointer;color:var(--accent)}
.tw{overflow-x:auto;border:1px solid var(--line);border-radius:10px}table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{background:var(--card);color:var(--muted);font-weight:600;white-space:nowrap}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}tr.zero td{opacity:.6}tr.me td{background:rgba(222,188,160,.12)}
</style></head><body><div class="wrap"><header><img src="/assets/mentat-mark.png" alt=""><h1>${esc(title)}</h1></header>${body}</div></body></html>`;
}

module.exports = { Leadership, payoutPage };
