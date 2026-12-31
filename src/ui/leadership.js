'use strict';
/* global S, $, panel, esc, num, cmd, money, prefs, fmtAgo, link, profileUrl, navSubnav, navView, renderNav, loadCatalog, itemMV,
   PAY_METRICS, PAY_KEYS, payDefaults, payClean, payCalc, payRewardValue, renderLdTracker, initLdTracker, renderLdOc, initLdOc, renderLdBoard, initLdBoard */
/* exported renderLeadership, initLeadership */
// Leadership tab (the user's request, 2026-12-04): tools only faction leadership sees. The Mentat
// server decides who that is (admins, plus the faction positions ticked under Access); the tab is
// hidden from everyone else (nav.js NAV_GATES). Sub-tabs: War payouts, Access. More tools later.
//
// War payouts (modelled on TC ArmaSync's War Payout Calculator): pick a finished ranked war, load
// its records with your own key, set the budget, weights or rates, filters, bonuses and penalties;
// the payout is worked out as you type (payout-math.js). Publish it for the faction (a read-only
// page at a link) and tick off who's been paid.

const LD = { war: 0, wars: null, data: null, settings: null, result: null, published: null, pointPrice: 0, msg: '', busy: '', draftTimer: 0, loadedFor: 0 };
const ldAccess = () => (S.features.leadership && S.features.leadership.access) || null;
// Short column heads for the results table.
const LD_SHORT = { warHits: 'Attacks', outsideHits: 'Outside', respect: 'Respect', score: 'Score', assists: 'Assists', hosps: 'Hosps', stealthed: 'Stealth', mugs: 'Mugs', losses: 'Losses' };
const ldMetricLabel = k => (PAY_METRICS.find(m => m[0] === k) || [k, k])[1];
const ldDate = s => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ') : '');
const ldDur = s => { const m = Math.round(s / 60); return m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : `${Math.floor(m / 60)}h ${m % 60}m`; };

function renderLeadership() {
  const el = panel('leadership');
  if (!el || !el.classList.contains('active')) return;
  const a = ldAccess();
  if (!a || !a.allowed) {
    el.innerHTML = `<div class="empty">${a && a.outdated ? 'Your Mentat server needs an update for leadership tools.' : 'Leadership tools are for faction leadership (Mentat admins and the faction positions an admin chose) and OC managers. Sign in to your faction\'s Mentat server (Settings → Data source).'}</div>`;
    return;
  }
  const sub = navView('leadership');
  el.innerHTML = `${navSubnav('leadership', 'ldsub')}<div id="ld-body"></div>`;
  if (sub === 'access') renderLdAccess($('#ld-body'));
  else if (sub === 'tracker') renderLdTracker($('#ld-body'));
  else if (sub === 'oc') renderLdOc($('#ld-body'));
  else if (sub === 'board') renderLdBoard($('#ld-body'));
  else renderLdPayouts($('#ld-body'));
}

// ---- Access ----
function renderLdAccess(body) {
  const a = ldAccess();
  const have = new Set((a.leaderPositions || []).map(p => p.toLowerCase()));
  const all = [...new Set([...(a.factionPositions || []), ...(a.leaderPositions || [])])].sort();
  body.innerHTML = `<div class="card" style="max-width:720px">
    <h3 style="margin-top:0">Who sees the Leadership tab</h3>
    <p>Mentat admins (the server owner and the admins in Settings → Account → Members) always do. So does everyone whose faction position is ticked below. The Mentat server checks this on every change, so the tools and what they keep stay with leadership.</p>
    <p class="muted small">You're here as ${a.role === 'admin' ? '<b>a Mentat admin</b>' : `<b>${esc(a.position || 'leadership')}</b>`}.</p>
    ${a.admin ? `${all.length ? `<div class="ld-pos">${all.map(p => `<label class="row"><input type="checkbox" data-ld-pos="${esc(p)}" ${have.has(p.toLowerCase()) ? 'checked' : ''}> ${esc(p)}</label>`).join('')}</div>
      <div class="row" style="margin-top:8px"><button class="primary" data-ld-act="savePos">Save positions</button><span class="muted small" id="ld-pos-msg"></span></div>`
      : '<p class="muted">Your faction\'s positions show here once the Mentat server has read the faction\'s members.</p>'}`
      : `<p>Leadership positions: ${(a.leaderPositions || []).length ? a.leaderPositions.map(esc).join(', ') : 'none (admins only)'}. Only Mentat admins can change them.</p>`}
  </div>
  ${ldOcManagersCard(a)}`;
}

// OC managers (the user's request, 2026-12-15): players an admin picks by name. They see the
// Leadership tab with only the OC manager in it.
function ldOcManagersCard(a) {
  const list = a.ocManagers || [];
  const have = new Set(list.map(m => m.id));
  const roster = (a.roster || []).filter(m => !have.has(m.id));
  return `<div class="card" style="max-width:720px;margin-top:10px">
    <h3 style="margin-top:0">OC managers</h3>
    <p class="muted small">They see the OC manager only.</p>
    ${list.length ? `<div class="ld-pos">${list.map(m => `<span class="row">${link(profileUrl(m.id), esc(m.name || `#${m.id}`))}${a.admin ? ` <button class="small" data-ld-ocm="${m.id}" data-add="0" title="Remove">✕</button>` : ''}</span>`).join('')}</div>` : '<p class="muted">None yet.</p>'}
    ${a.admin ? (roster.length ? `<div class="row" style="margin-top:8px"><select data-ld-ocm-pick><option value="">Add a member…</option>${roster.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><button data-ld-ocm-add>Add</button><span class="neg small" id="ld-ocm-msg"></span></div>`
      : '<p class="muted small">Your faction\'s members show here once the Mentat server has read them.</p>') : '<p class="muted small">Only Mentat admins can change them.</p>'}
  </div>`;
}

// ---- War payouts ----
async function ldLoadWars() {
  if (LD.wars || LD.busy === 'wars') return;
  LD.busy = 'wars';
  try { LD.wars = await cmd('pay.wars'); } catch (e) { LD.msg = e.message; LD.wars = []; }
  LD.busy = '';
  if (!LD.war && LD.wars.length) { LD.war = Number(prefs.get('lead.war', 0)) || LD.wars[0].id; }
  renderLeadership();
}

// The chosen war's data and your draft settings, from this device.
async function ldOpenWar(id) {
  LD.war = Number(id) || 0;
  prefs.set('lead.war', LD.war);
  LD.data = null; LD.result = null; LD.published = null; LD.msg = ''; LD.loadedFor = LD.war;
  if (!LD.war) return renderLeadership();
  const [data, draft, server] = await Promise.all([cmd('pay.data', LD.war), cmd('pay.draft', LD.war), cmd('pay.server').catch(() => null)]);
  if (LD.war !== Number(id)) return;
  LD.data = data;
  // Where a war starts: its saved settings, else the faction's defaults, else Mentat's own.
  LD.settings = payClean(draft || ldFactionDefaults(server) || payDefaults());
  if (!draft) { LD.settings.adjust = {}; LD.settings.cutoff = 0; LD.settings.chainsOff = []; }
  if (data) {
    await loadCatalog();
    if (!LD.pointPrice) cmd('pay.pointPrice').then(p => { LD.pointPrice = p || 0; ldRecalc(); renderLeadership(); }).catch(() => {});
    cmd('pay.published', LD.war).then(p => { LD.published = p; ldRecalc(); renderLeadership(); }).catch(() => {});
  }
  ldRecalc();
  renderLeadership();
}

// The faction's defaults (set by leadership on the Mentat server), or null.
function ldFactionDefaults(server = (S.features.leadership || {}).server) {
  const d = server && server.defaults;
  return d && d.settings ? { ...d.settings } : null;
}

function ldRecalc() {
  LD.result = LD.data ? payCalc(LD.data, LD.settings) : null;
}

// Your settings changed: work it out again, redraw the figures, keep the draft (on this device).
function ldChanged({ full = false } = {}) {
  ldRecalc();
  if (full) renderLeadership(); else ldRenderLive();
  clearTimeout(LD.draftTimer);
  const war = LD.war, s = LD.settings;
  LD.draftTimer = setTimeout(() => cmd('pay.saveDraft', war, s), 800);
}

function renderLdPayouts(body) {
  const L = S.features.leadership || {};
  if (!LD.wars) { body.innerHTML = '<div class="empty">Loading your faction\'s ranked wars…</div>'; ldLoadWars(); return; }
  if (LD.war && LD.loadedFor !== LD.war) { ldOpenWar(LD.war); return; }
  const loading = L.loading && L.loading.warId === LD.war ? L.loading : null;
  const d = LD.data;
  const warOpt = w => `<option value="${w.id}" ${w.id === LD.war ? 'selected' : ''}>${esc(w.opponent || `War ${w.id}`)} · ${new Date(w.end || w.start).toISOString().slice(0, 10)}${w.end ? ` · ${w.us >= w.them ? 'W' : 'L'} ${num(w.us)}–${num(w.them)}` : ' · running'}</option>`;
  body.innerHTML = `
    <div class="toolbar">
      <label>War <select data-ld-war>${LD.wars.length ? LD.wars.map(warOpt).join('') : '<option value="0">No ranked wars found</option>'}</select></label>
      ${LD.war ? `<button data-ld-act="load" ${loading ? 'disabled' : ''}>${loading ? esc(loading.progress) : d ? 'Load again' : 'Load this war'}</button>` : ''}
      ${d ? `<span class="muted small">Loaded ${fmtAgo(d.fetchedAt)}${d.attacksOk ? ` · ${num(d.attacks.length)} attacks` : ''}</span>` : ''}
      ${LD.msg || L.error ? `<span class="neg small">${esc(LD.msg || L.error)}</span>` : ''}
    </div>
    ${!d ? `<div class="empty">${loading ? `Loading: ${esc(loading.progress)}` : 'Load the war to work out its payout. It reads Torn\'s war report, your chains and every attack your members made during the war, with your API key (the attack log needs faction API access).'}</div>` : ldPayoutHtml()}`;
  if (d) ldRenderLive();
}

function ldPayoutHtml() {
  const d = LD.data, s = LD.settings, r = LD.result;
  const rv = payRewardValue(d, id => itemMV(id), LD.pointPrice);
  const opt = (v, cur, l) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`;
  const metricSel = (path, cur) => `<select data-ldf="${path}">${PAY_METRICS.map(([k, l]) => opt(k, cur, l)).join('')}</select>`;
  const presets = (S.features.leadership && S.features.leadership.server && S.features.leadership.server.presets) || [];
  const pub = LD.published && LD.published.payout;
  const ruleRows = (list, kind, kinds) => list.map((x, i) => `<div class="ld-rule">
      ${metricSel(`${kind}.${i}.metric`, x.metric)}
      <select data-ldf="${kind}.${i}.kind">${kinds.map(([v, l]) => opt(v, x.kind, l)).join('')}</select>
      <input type="number" min="0" step="1" style="width:80px" data-ldf="${kind}.${i}.n" value="${x.n}" title="${x.kind === 'top' ? 'How many people' : 'Threshold'}">
      <span>$</span><input type="number" min="0" step="1000" style="width:120px" data-ldf="${kind}.${i}.amount" value="${x.amount || ''}" placeholder="amount">
      <input data-ldf="${kind}.${i}.label" value="${esc(x.label)}" placeholder="Label (optional)" maxlength="60" style="width:150px">
      <button class="danger" data-ld-act="rm" data-list="${kind}" data-i="${i}" title="Remove">&times;</button></div>`).join('');
  return `
  <div class="grid4" style="margin-bottom:8px">
    <div class="stat"><div class="k">Against</div><div class="v">${esc(d.enemy.name)}</div><div class="small ${d.won ? 'pos' : 'neg'}">${d.won ? 'Won' : 'Lost'} ${num(d.us.score)}–${num(d.enemy.score)}${d.forfeit ? ' (forfeit)' : ''}</div></div>
    <div class="stat"><div class="k">War</div><div class="v small">${esc(ldDate(d.start))} → ${esc(ldDate(d.end))} TCT</div><div class="small muted">${ldDur(d.end - d.start)} · ${num(d.us.attacks)} war hits · ${d.us.rankBefore && d.us.rankAfter ? `${esc(d.us.rankBefore)} → ${esc(d.us.rankAfter)}` : ''}</div></div>
    <div class="stat"><div class="k">Rewards</div><div class="v small">${rv.items.map(i => `${i.quantity}× ${esc(i.name)}${i.value ? ` <span class="muted">${money(i.value, true)}</span>` : ''}`).join('<br>') || '–'}${rv.points ? `<br>${num(rv.points)} points${rv.pointsValue ? ` <span class="muted">${money(rv.pointsValue, true)}</span>` : ''}` : ''}</div><div class="small muted">${num(d.rewards.respect)} respect</div></div>
    <div class="stat"><div class="k">Estimated reward value</div><div class="v">${money(rv.total)}</div><div class="small"><button data-ld-act="useRewards" ${rv.total ? '' : 'disabled'} title="Set the budget to this">Use as budget</button></div><div class="small muted">Items at Torn's market value${rv.points ? ', points at the points market' : ''}</div></div>
  </div>
  ${d.attacksOk ? '' : '<div class="note" style="border-color:var(--orange)">Your key can\'t read the faction\'s attack log (it needs faction API access), so only attacks made and war score are known. Ask for faction API access, or have someone with it load the war.</div>'}

  <div class="ld-cols">
  <div class="ld-settings">
    <div class="card"><h3>Setup</h3>
      <div class="seg" role="group" aria-label="Payout mode" style="margin-bottom:8px"><button data-ld-mode="percent" class="${s.mode === 'percent' ? 'on' : ''}">Percentage</button><button data-ld-mode="flat" class="${s.mode === 'flat' ? 'on' : ''}">Flat rate</button></div>
      <div class="muted small" style="margin-bottom:8px">${s.mode === 'percent' ? 'Budget split by metric weights (%), then by each member\'s part of each metric.' : 'Fixed $ per unit of each metric; losses deducted.'}</div>
      <div class="ld-grid">
        <label>Total payout budget $<input type="number" min="0" step="1000000" data-ldf="budget" value="${s.budget || ''}" placeholder="0"></label>
        <label title="War hits needed for performance pay">Minimum attacks made<input type="number" min="0" step="1" data-ldf="minAttacks" value="${s.minAttacks}"></label>
        <label>Round payouts down to<select data-ldf="roundTo">${[[1, '$1'], [1000, '$1,000'], [10000, '$10,000'], [100000, '$100,000'], [1000000, '$1,000,000']].map(([v, l]) => opt(v, s.roundTo, l)).join('')}</select></label>
      </div>
    </div>

    <div class="card"><h3>Faction expenses <span class="muted small">taken from the budget first</span></h3>
      ${s.expenses.map((e, i) => `<div class="ld-rule"><input data-ldf="expenses.${i}.label" value="${esc(e.label)}" placeholder="What for (e.g. Xanax for the chain)" maxlength="60" style="flex:1"><span>$</span><input type="number" min="0" step="1000" data-ldf="expenses.${i}.amount" value="${e.amount || ''}" style="width:130px"><button class="danger" data-ld-act="rm" data-list="expenses" data-i="${i}">&times;</button></div>`).join('')}
      <button data-ld-act="add" data-list="expenses">+ Expense</button>
    </div>

    <div class="card"><h3>War filters</h3>
      <div class="ld-sub">Payout cutoff <span class="muted small">hits after this time (TCT) don't count</span></div>
      <div class="row"><input type="datetime-local" data-ldf="cutoff" value="${s.cutoff ? new Date(s.cutoff * 1000).toISOString().slice(0, 16) : ''}" min="${new Date(d.start * 1000).toISOString().slice(0, 16)}" max="${new Date(d.end * 1000).toISOString().slice(0, 16)}"> ${s.cutoff ? '<button data-ld-act="clearCutoff">Clear</button>' : '<span class="muted small">No cutoff: the whole war counts.</span>'}</div>
      <div class="ld-sub">Which outside hits get paid? <span class="muted small">non-war wins your members made during the war</span></div>
      <label class="row"><input type="radio" name="ld-scope" data-ldf="outsideScope" value="chains" ${s.outsideScope === 'chains' ? 'checked' : ''}> Hits in the faction's chains of 10+ (ticked below)</label>
      <label class="row"><input type="radio" name="ld-scope" data-ldf="outsideScope" value="all" ${s.outsideScope === 'all' ? 'checked' : ''}> All outside hits</label>
      ${s.outsideScope === 'chains' ? (r.chains.length ? `<div class="ld-chains">${r.chains.map(c => `<label class="row"><input type="checkbox" data-ld-chain="${c.id}" ${c.on ? 'checked' : ''}> ${num(c.length)}-hit chain <span class="muted small">${esc(ldDate(c.start))} – ${esc(ldDate(c.end))} TCT</span> ${link(`https://www.torn.com/war.php?step=chainreport&chainID=${c.id}`, 'report')}</label>`).join('')}</div>` : '<div class="muted small">No chains of 10+ during the war.</div>') : ''}
      <div class="ld-sub">Other exclusions</div>
      ${[['chainBonusRespect', 'Chain bonus respect', 'Leave out the respect from chain bonus hits (10, 25, 50 …)'], ['nonWarRespect', 'Non-war respect', 'Count only respect from war hits'], ['nonWarAssists', 'Non-war assists', 'Count only assists on the enemy'], ['nonWarLosses', 'Non-war losses', 'Count only losses against the enemy']].map(([k, l, t]) => `<label class="row" title="${esc(t)}"><input type="checkbox" data-ldf="exclude.${k}" ${s.exclude[k] ? 'checked' : ''}> Exclude ${esc(l.toLowerCase())}</label>`).join('')}
    </div>

    <div class="card"><h3>Performance metrics <span class="muted small">${s.mode === 'percent' ? 'weights add up to 100%' : '$ per unit'}</span></h3>
      <div class="ld-metrics">${PAY_METRICS.filter(([k]) => s.mode === 'flat' || k !== 'losses').map(([k, l, t]) => `<div class="ld-metric" title="${esc(t)}">
        <div class="row between"><b>${esc(l)}</b><span class="muted small" id="ld-mt-${k}"></span></div>
        <div class="row">${s.mode === 'percent' ? `<input type="number" min="0" max="100" step="1" data-ldf="weights.${k}" value="${s.weights[k] || ''}" placeholder="0" style="width:80px"><span>%</span>` : `<span>$</span><input type="number" min="0" step="1000" data-ldf="rates.${k}" value="${s.rates[k] || ''}" placeholder="0" style="width:120px"><span class="muted small">${k === 'losses' ? 'deducted per loss' : 'per unit'}</span>`}</div>
        <div class="muted small" id="ld-mi-${k}"></div></div>`).join('')}</div>
      ${s.mode === 'percent' ? '<div class="small" id="ld-wsum"></div>' : ''}
    </div>

    <div class="card"><h3>Bonus rules <span class="muted small">for members who meet the minimum</span></h3>
      ${ruleRows(s.bonusRules, 'bonusRules', [['top', 'top (how many)'], ['atleast', 'at least']])}
      <button data-ld-act="add" data-list="bonusRules">+ Bonus rule</button>
      <div class="muted small" style="margin-top:4px">Percentage mode: bonuses come out of the budget before the shares.</div>
    </div>

    <div class="card"><h3>Penalty rules</h3>
      ${ruleRows(s.penaltyRules, 'penaltyRules', [['atleast', 'at least'], ['below', 'below']])}
      <button data-ld-act="add" data-list="penaltyRules">+ Penalty rule</button>
      <div class="muted small" style="margin-top:4px">Nobody goes below $0. Individual bonuses and penalties: results table.</div>
    </div>

    <div class="card"><h3>Faction defaults <span class="muted small">where every new war's payout starts</span></h3>
      ${(() => { const fd = ((S.features.leadership || {}).server || {}).defaults; return fd ? `<div class="small">Set by <b>${esc(fd.by || 'leadership')}</b> ${fmtAgo(fd.at)}: ${esc(ldWeightsText(fd.settings))}.</div>` : `<div class="small muted">Mentat's own: ${esc(ldWeightsText(payDefaults()))}.</div>`; })()}
      <div class="row wrap" style="margin-top:6px">
        <button data-ld-act="setDefaults" title="Everything above except the cutoff, chain choices and individual adjustments">Make these the faction defaults</button>
        <button data-ld-act="useDefaults">Start over from the defaults</button>
        ${((S.features.leadership || {}).server || {}).defaults ? '<button data-ld-act="resetDefaults">Back to Mentat\'s defaults</button>' : ''}
      </div>
    </div>

    <div class="card"><h3>Presets <span class="muted small">shared with leadership; not the cutoff, chains or individual adjustments</span></h3>
      <div class="row wrap">
        <select data-ld-preset><option value="">Load a preset…</option>${presets.map(p => `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.by || '')})</option>`).join('')}</select>
        <button data-ld-act="presetDelete" ${presets.length ? '' : 'disabled'}>Delete</button>
        <input id="ld-preset-name" placeholder="Preset name" maxlength="60" style="width:170px"><button data-ld-act="presetSave">Save as preset</button>
      </div>
    </div>
  </div>

  <div class="ld-results">
    <div class="card" id="ld-alloc"></div>
    <div class="card">
      <div class="row between wrap"><h3 style="margin:0">Payouts</h3>
        <span class="row wrap">
          <button data-ld-act="copyDiscord">Copy for Discord</button><button data-ld-act="copyCsv">Copy CSV</button>
          <button class="primary" data-ld-act="publish">${pub ? 'Update the published payout' : 'Publish to faction'}</button>
          ${pub ? '<button class="danger" data-ld-act="unpublish">Unpublish</button>' : ''}
        </span></div>
      ${pub ? `<div class="note" style="margin-top:6px">Published ${fmtAgo(pub.publishedAt)} by ${esc(pub.by)}. <a data-ld-act="copyLink">Copy the faction link</a> · ${link(LD.published.url, 'Open the page')}. Members see it without signing in; changes here aren't on it until you update it.</div>` : '<div class="muted small" style="margin-top:6px">Publishing puts the payout on a read-only page for the faction (a link you share), where leadership ticks off who has been paid.</div>'}
      <div id="ld-warn"></div>
      <div id="ld-table"></div>
    </div>
  </div>
  </div>`;
}

// The figures that change as you type (the settings above stay put, so the field keeps focus).
function ldRenderLive() {
  const r = LD.result, s = LD.settings;
  if (!r || !$('#ld-table')) return;
  const t = r.totals;
  const seg = (v, cls) => (v > 0 && (t.budget || t.paid) ? `<div class="${cls}" style="width:${Math.min(100, (v / Math.max(t.budget || 0, t.paid + t.expenses)) * 100)}%"></div>` : '');
  $('#ld-alloc').innerHTML = `<div class="grid4">
      <div class="stat"><div class="k">Paid out</div><div class="v">${money(t.paid)}</div><div class="small muted">${r.rows.filter(x => x.total > 0).length} of ${t.members} members</div></div>
      <div class="stat"><div class="k">Performance</div><div class="v">${money(t.perf)}</div></div>
      <div class="stat"><div class="k">Bonuses / penalties</div><div class="v small"><span class="pos">+${money(t.bonus)}</span> / <span class="neg">−${money(t.penalty)}</span></div>${t.expenses ? `<div class="small muted">expenses ${money(t.expenses)}</div>` : ''}</div>
      <div class="stat"><div class="k">${t.remaining === null ? 'Budget' : t.remaining < 0 ? 'Over budget' : 'Left over'}</div><div class="v ${t.remaining !== null && t.remaining < 0 ? 'neg' : ''}">${t.remaining === null ? '–' : money(Math.abs(t.remaining))}</div>${t.budget ? `<div class="small muted">of ${money(t.budget)}</div>` : ''}</div>
    </div>
    <div class="ld-bar">${seg(t.expenses, 'b-exp')}${seg(t.paid, 'b-paid')}</div>`;
  $('#ld-warn').innerHTML = r.warnings.map(w => `<div class="note" style="border-color:var(--orange);margin:6px 0">${esc(w)}</div>`).join('');
  // Per metric: the faction's total among those paid, and what one unit is worth in Percentage mode.
  const pool = Math.max(0, t.budget - t.expenses - t.bonus);
  for (const [k] of PAY_METRICS) {
    const i = $(`#ld-mi-${k}`);
    if (!i) continue;
    const tot = t[k] || 0;
    i.textContent = `${num(Math.round(tot * 100) / 100)} total${s.mode === 'percent' && s.weights[k] && tot ? ` · ${money((pool * s.weights[k] / 100) / tot)} each` : s.mode === 'flat' && s.rates[k] ? ` · ${money(s.rates[k] * tot)}` : ''}`;
    const tt = $(`#ld-mt-${k}`);
    if (tt) tt.textContent = s.mode === 'percent' && s.weights[k] ? money(pool * s.weights[k] / 100, true) : '';
  }
  const ws = $('#ld-wsum');
  if (ws) { const sum = PAY_KEYS.filter(k => k !== 'losses').reduce((a, k) => a + s.weights[k], 0); ws.innerHTML = `Weights: <b class="${Math.abs(sum - 100) < 0.001 ? 'pos' : 'neg'}">${Math.round(sum * 100) / 100}%</b> of 100%`; }
  const pub = LD.published && LD.published.payout;
  const shown = ['warHits', 'outsideHits', 'respect', 'score', 'assists', 'hosps', 'stealthed', 'mugs', 'losses'].filter(k => r.rows.some(x => x.stats[k]));
  $('#ld-table').innerHTML = `<div class="table-wrap"><table class="data ld-table">
    <tr><th>Member</th>${shown.map(k => `<th class="num" title="${esc(ldMetricLabel(k))}">${esc(LD_SHORT[k] || ldMetricLabel(k))}</th>`).join('')}<th class="num">Performance</th><th class="num">Bonus</th><th class="num">Penalty</th><th class="num">Payout</th><th class="num">Share</th><th title="Individual bonus and penalty for this war">Adjust (+ / −)</th>${pub ? '<th>Paid</th>' : ''}</tr>
    ${r.rows.map(x => {
      const a = s.adjust[x.id] || {};
      const p = pub ? pub.rows.find(y => y.id === x.id) : null;
      return `<tr class="${x.eligible ? '' : 'dim'}"><td>${link(profileUrl(x.id), esc(x.name))}${x.eligible ? '' : `<div class="muted small">under ${s.minAttacks} attacks made</div>`}${x.why.length ? `<div class="muted small">${x.why.map(esc).join(' · ')}</div>` : ''}</td>
        ${shown.map(k => `<td class="num">${num(x.stats[k])}</td>`).join('')}
        <td class="num">${money(x.perf)}</td><td class="num pos">${x.bonus ? money(x.bonus) : ''}</td><td class="num neg">${x.penalty ? `−${money(x.penalty)}` : ''}</td>
        <td class="num"><b>${money(x.total)}</b>${p && p.total !== x.total ? `<div class="muted small" title="On the published page">${money(p.total)} published</div>` : ''}</td><td class="num muted">${x.total ? `${(x.share * 100).toFixed(1)}%` : ''}</td>
        <td class="ld-adj"><input type="number" min="0" step="1000" data-ld-adj="${x.id}" data-k="bonus" value="${a.bonus || ''}" placeholder="+$"><input type="number" min="0" step="1000" data-ld-adj="${x.id}" data-k="penalty" value="${a.penalty || ''}" placeholder="−$"><input data-ld-adj="${x.id}" data-k="note" value="${esc(a.note || '')}" placeholder="why" maxlength="80"></td>
        ${pub ? `<td>${p && p.total ? `<label class="row"><input type="checkbox" data-ld-paid="${x.id}" ${pub.paidOf[x.id] ? 'checked' : ''}> ${pub.paidOf[x.id] ? `<span class="muted small">${esc(pub.paidOf[x.id].by)}</span>` : ''}</label>` : ''}</td>` : ''}</tr>`;
    }).join('')}
    <tr class="total"><td>Total</td>${shown.map(k => `<td class="num">${num(Math.round(r.rows.reduce((a, x) => a + (x.stats[k] || 0), 0) * 100) / 100)}</td>`).join('')}<td class="num">${money(t.perf)}</td><td class="num">${money(t.bonus)}</td><td class="num">${t.penalty ? `−${money(t.penalty)}` : ''}</td><td class="num"><b>${money(t.paid)}</b></td><td></td><td></td>${pub ? '<td></td>' : ''}</tr>
  </table></div>`;
}

// "Attacks made 25%, respect 25% …" (or the flat rates) for a set of settings.
function ldWeightsText(settings) {
  const s = payClean(settings);
  const parts = s.mode === 'percent'
    ? PAY_KEYS.filter(k => k !== 'losses' && s.weights[k]).map(k => `${ldMetricLabel(k).toLowerCase()} ${s.weights[k]}%`)
    : PAY_KEYS.filter(k => s.rates[k]).map(k => `${ldMetricLabel(k).toLowerCase()} ${money(s.rates[k])}`);
  return `${s.mode === 'percent' ? 'Percentage' : 'Flat rate'}: ${parts.join(', ') || 'nothing set'}${s.exclude.chainBonusRespect ? ', no chain bonus respect' : ''}`;
}

// What the faction sees: the result plus a plain summary of how it was worked out.
function ldPayload() {
  const d = LD.data, r = LD.result, s = r.settings;
  const sum = [];
  sum.push(s.mode === 'percent' ? `Percentage mode: ${money(s.budget)} budget${r.totals.expenses ? ` less ${money(r.totals.expenses)} expenses` : ''}${r.totals.bonus ? ` and ${money(r.totals.bonus)} bonuses` : ''}, shared by ${PAY_KEYS.filter(k => k !== 'losses' && s.weights[k]).map(k => `${ldMetricLabel(k).toLowerCase()} ${s.weights[k]}%`).join(', ') || 'no metrics'}.`
    : `Flat rate: ${PAY_KEYS.filter(k => s.rates[k]).map(k => `${money(s.rates[k])} per ${ldMetricLabel(k).toLowerCase().replace(/s$/, '')}${k === 'losses' ? ' (deducted)' : ''}`).join(', ') || 'no rates'}.`);
  if (s.minAttacks) sum.push(`Members need at least ${s.minAttacks} attack${s.minAttacks === 1 ? '' : 's'} made (war hits that counted).`);
  if (s.cutoff) sum.push(`Hits after ${ldDate(s.cutoff)} TCT don't count.`);
  sum.push(s.outsideScope === 'all' ? 'All outside hits during the war count.' : `Outside hits count in the faction's chains of 10+${r.chains.some(c => !c.on) ? ' (some chains left out)' : ''}.`);
  const ex = Object.entries(s.exclude).filter(([, v]) => v).map(([k]) => ({ chainBonusRespect: 'chain bonus respect', nonWarRespect: 'non-war respect', nonWarAssists: 'non-war assists', nonWarLosses: 'non-war losses' }[k]));
  if (ex.length) sum.push(`Left out: ${ex.join(', ')}.`);
  for (const b of s.bonusRules) if (b.amount) sum.push(`Bonus ${money(b.amount)}: ${b.label || (b.kind === 'top' ? `top ${b.n} by ${ldMetricLabel(b.metric).toLowerCase()}` : `at least ${b.n} ${ldMetricLabel(b.metric).toLowerCase()}`)}.`);
  for (const p of s.penaltyRules) if (p.amount) sum.push(`Penalty ${money(p.amount)}: ${p.label || `${p.kind === 'atleast' ? 'at least' : 'below'} ${p.n} ${ldMetricLabel(p.metric).toLowerCase()}`}.`);
  if (s.roundTo > 1) sum.push(`Payouts rounded down to ${money(s.roundTo)}.`);
  return {
    war: { id: d.id, opponent: d.enemy.name, start: d.start, end: d.end, won: d.won, score: `${num(d.us.score)}–${num(d.enemy.score)}` },
    mode: s.mode, summary: sum, expenses: s.expenses.filter(e => e.amount),
    totals: { budget: s.budget, expenses: r.totals.expenses, paid: r.totals.paid, bonus: r.totals.bonus, penalty: r.totals.penalty, remaining: r.totals.remaining },
    rows: r.rows.map(x => ({ id: x.id, name: x.name, eligible: x.eligible, stats: Object.fromEntries(PAY_KEYS.map(k => [k, x.stats[k] || 0])), perf: x.perf, bonus: x.bonus, penalty: x.penalty, total: x.total, why: x.why })),
  };
}

function ldDiscordText() {
  const d = LD.data, r = LD.result;
  const head = `**War payout: ${d.won ? 'won' : 'lost'} against ${d.enemy.name} (${num(d.us.score)}–${num(d.enemy.score)})**\n${money(r.totals.paid)} to ${r.rows.filter(x => x.total > 0).length} members`;
  const lines = r.rows.filter(x => x.total > 0).map((x, i) => `${i + 1}. ${x.name}: ${money(x.total)} (${x.stats.warHits} attacks)`);
  const url = LD.published && LD.published.url ? `\n${LD.published.url}` : '';
  return `${head}\n${lines.join('\n')}${url}`;
}

function ldCsv() {
  const r = LD.result;
  const q = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const cols = ['id', 'name', ...PAY_KEYS, 'performance', 'bonus', 'penalty', 'payout', 'eligible', 'notes'];
  return [cols.join(','), ...r.rows.map(x => [x.id, x.name, ...PAY_KEYS.map(k => x.stats[k] || 0), x.perf, x.bonus, x.penalty, x.total, x.eligible ? 'yes' : 'no', x.why.join('; ')].map(q).join(','))].join('\n');
}

// Set one setting from a field: data-ldf="weights.respect", "expenses.2.amount", "cutoff", …
function ldSet(path, el) {
  const s = LD.settings;
  const parts = path.split('.');
  let v;
  if (el.type === 'checkbox') v = el.checked;
  else if (el.type === 'radio') { if (!el.checked) return false; v = el.value; }
  else if (path === 'cutoff') v = el.value ? Math.floor(Date.parse(`${el.value}:00Z`) / 1000) : 0;
  else if (el.type === 'number' || el.tagName === 'SELECT' && /^(roundTo)$/.test(path)) v = Number(el.value) || 0;
  else if (/\.(n|amount)$/.test(path)) v = Number(el.value) || 0;
  else v = el.value;
  let o = s;
  for (const p of parts.slice(0, -1)) o = o[/^\d+$/.test(p) ? Number(p) : p];
  o[parts[parts.length - 1]] = v;
  return true;
}

function initLeadership() {
  const el = panel('leadership');
  if (!el) return;
  initLdTracker(el);
  initLdOc(el);
  initLdBoard(el);
  el.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.ldf && t.type !== 'checkbox' && t.type !== 'radio' && t.tagName !== 'SELECT' && t.dataset.ldf !== 'cutoff') { ldSet(t.dataset.ldf, t); ldChanged(); }
  });
  el.addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('[data-ld-war]')) return ldOpenWar(t.value);
    if (t.dataset.ldf) {
      if (!ldSet(t.dataset.ldf, t)) return;
      // Changes that add or remove parts of the form redraw it all.
      ldChanged({ full: t.tagName === 'SELECT' || t.type === 'radio' || t.dataset.ldf === 'cutoff' || /\.kind$/.test(t.dataset.ldf) });
      return;
    }
    if (t.dataset.ldChain) {
      const id = Number(t.dataset.ldChain);
      LD.settings.chainsOff = t.checked ? LD.settings.chainsOff.filter(x => x !== id) : [...LD.settings.chainsOff, id];
      return ldChanged();
    }
    if (t.dataset.ldAdj) {
      const a = LD.settings.adjust[t.dataset.ldAdj] || { bonus: 0, penalty: 0, note: '' };
      a[t.dataset.k] = t.dataset.k === 'note' ? t.value : Number(t.value) || 0;
      LD.settings.adjust[t.dataset.ldAdj] = a;
      return ldChanged();
    }
    if (t.dataset.ldPaid) {
      t.disabled = true;
      try {
        const r = await cmd('pay.paid', LD.war, Number(t.dataset.ldPaid), t.checked);
        if (LD.published && LD.published.payout) LD.published.payout.paidOf = r.paidOf;
      } catch (err) { t.checked = !t.checked; alert(err.message); }
      return ldRenderLive();
    }
    if (t.dataset.ldPreset !== undefined && t.value) {
      const p = ((S.features.leadership.server || {}).presets || []).find(x => x.id === t.value);
      if (p) { LD.settings = payClean({ ...p.settings, adjust: LD.settings.adjust, cutoff: LD.settings.cutoff, chainsOff: LD.settings.chainsOff }); ldChanged({ full: true }); }
    }
  });
  el.addEventListener('click', async e => {
    const ocm = e.target.closest('[data-ld-ocm], [data-ld-ocm-add]');
    if (ocm) {
      const id = ocm.dataset.ldOcm || (el.querySelector('[data-ld-ocm-pick]') || {}).value;
      if (!Number(id)) return;
      ocm.disabled = true;
      try { await cmd('oc.manager', Number(id), ocm.dataset.ldOcm === undefined); renderLeadership(); } catch (err) { const m = $('#ld-ocm-msg'); if (m) m.textContent = String(err.message || err).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''); ocm.disabled = false; }
      return;
    }
    const sub = e.target.closest('[data-ldsub]');
    if (sub) { prefs.set('lead.sub', sub.dataset.ldsub); renderLeadership(); return; }
    const mode = e.target.closest('[data-ld-mode]');
    if (mode) { LD.settings.mode = mode.dataset.ldMode; ldChanged({ full: true }); return; }
    const b = e.target.closest('[data-ld-act]');
    if (!b) return;
    const act = b.dataset.ldAct;
    const s = LD.settings;
    try {
      if (act === 'savePos') {
        const list = [...el.querySelectorAll('[data-ld-pos]')].filter(x => x.checked).map(x => x.dataset.ldPos);
        b.disabled = true;
        await cmd('lead.positions', list);
        const m = $('#ld-pos-msg'); if (m) m.textContent = 'Saved.';
        b.disabled = false;
      } else if (act === 'load') {
        LD.msg = '';
        await cmd('pay.load', LD.war, !!LD.data);
        LD.loadedFor = 0;
        renderLeadership();
      } else if (act === 'add') {
        const list = b.dataset.list;
        s[list].push(list === 'expenses' ? { label: '', amount: 0 } : { metric: 'warHits', kind: list === 'bonusRules' ? 'top' : 'atleast', n: list === 'bonusRules' ? 1 : 5, amount: 0, label: '' });
        ldChanged({ full: true });
      } else if (act === 'rm') {
        s[b.dataset.list].splice(Number(b.dataset.i), 1);
        ldChanged({ full: true });
      } else if (act === 'clearCutoff') { s.cutoff = 0; ldChanged({ full: true }); }
      else if (act === 'useRewards') {
        const rv = payRewardValue(LD.data, id => itemMV(id), LD.pointPrice);
        s.budget = Math.round(rv.total);
        ldChanged({ full: true });
      } else if (act === 'setDefaults') {
        if (!confirm(`Make these the faction's defaults for new wars?\n\n${ldWeightsText(s)}`)) return;
        b.disabled = true;
        await cmd('pay.setDefaults', s);
        renderLeadership();
      } else if (act === 'resetDefaults') {
        if (!confirm("Go back to Mentat's own defaults for new wars?")) return;
        await cmd('pay.setDefaults', null);
        renderLeadership();
      } else if (act === 'useDefaults') {
        if (!confirm('Replace your settings for this war with the defaults? Individual adjustments, the cutoff and chain choices stay.')) return;
        LD.settings = payClean({ ...(ldFactionDefaults() || payDefaults()), adjust: s.adjust, cutoff: s.cutoff, chainsOff: s.chainsOff });
        ldChanged({ full: true });
      } else if (act === 'presetSave') {
        const name = ($('#ld-preset-name') || {}).value || '';
        if (!name.trim()) { alert('Give the preset a name.'); return; }
        await cmd('pay.presetSave', name, s);
        renderLeadership();
      } else if (act === 'presetDelete') {
        const sel = el.querySelector('[data-ld-preset]');
        if (!sel || !sel.value) { alert('Pick the preset to delete first.'); return; }
        if (!confirm('Delete this preset for all of leadership?')) return;
        await cmd('pay.presetDelete', sel.value);
        renderLeadership();
      } else if (act === 'copyDiscord') {
        await navigator.clipboard.writeText(ldDiscordText());
        b.textContent = 'Copied';
      } else if (act === 'copyCsv') {
        await navigator.clipboard.writeText(ldCsv());
        b.textContent = 'Copied';
      } else if (act === 'copyLink') {
        await navigator.clipboard.writeText(LD.published.url);
        b.textContent = 'Copied';
      } else if (act === 'publish') {
        if (LD.result.totals.remaining !== null && LD.result.totals.remaining < 0 && !confirm('This is over budget. Publish anyway?')) return;
        if (!confirm(LD.published && LD.published.payout ? 'Replace the published payout with these numbers? Paid ticks stay.' : 'Publish this payout for the faction? Anyone with the link can see it.')) return;
        b.disabled = true;
        const r = await cmd('pay.publish', LD.war, ldPayload());
        LD.published = await cmd('pay.published', LD.war);
        if (r && r.url) { try { await navigator.clipboard.writeText(r.url); } catch (x) { /* shown anyway */ } }
        renderLeadership();
      } else if (act === 'unpublish') {
        if (!confirm('Take the payout page down? Its paid ticks go with it.')) return;
        await cmd('pay.unpublish', LD.war);
        LD.published = null;
        renderLeadership();
      }
    } catch (err) {
      b.disabled = false;
      alert(String(err.message || err).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, ''));
    }
  });
}
