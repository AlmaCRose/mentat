'use strict';
/* global S, $, panel, esc, cmd, prefs, link, countdown, num, showPanel, renderSafe, syncSettingInputs */
/* exported renderCalendar, initCalendar */
// Calendar tab (the user's request, 2026-12-04), for everyone: Torn's competitions and events, the
// faction's ranked wars, and faction events leadership adds (features/calendar.js gathers them).
// Members RSVP to faction events; leadership adds, changes and deletes them. Times are TCT (UTC),
// weeks start on Monday.

const CAL = { month: '', sel: null, form: null, msg: '' };
const CAL_KINDS = [['comp', 'Competitions'], ['torn', 'Torn events'], ['war', 'Wars'], ['faction', 'Faction events']];
const CAL_CATS = { chain: 'Chain', war: 'War', training: 'Training', meeting: 'Meeting', social: 'Social', other: 'Other' };
const CAL_REPEAT = { none: "Doesn't repeat", daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };
const calPad = n => String(n).padStart(2, '0');
const calDay = t => new Date(t).toISOString().slice(0, 10);              // YYYY-MM-DD (TCT)
const calHM = t => new Date(t).toISOString().slice(11, 16);
const calDate = t => new Date(t).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const calMonthName = ym => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const calFilters = () => Object.assign({ comp: true, torn: true, war: true, faction: true }, prefs.get('cal.show', {}));

function calWhen(it) {
  if (it.personal) return `${calDate(it.earliest || it.start)} – ${calDate((it.latest || it.end) - 1)} · starts at the time you picked in Torn${it.personal !== 'your chosen time' ? ` (${esc(it.personal)})` : ''}`;
  if (it.allDay) return calDay(it.start) === calDay(it.end - 1 || it.start) ? `${calDate(it.start)}, all day` : `${calDate(it.start)} – ${calDate(it.end - 1)}`;
  const same = calDay(it.start) === calDay(it.end);
  if (it.open) return `${calDate(it.start)} ${calHM(it.start)} TCT → until it ends`;
  return same ? `${calDate(it.start)} ${calHM(it.start)}–${calHM(it.end)} TCT` : `${calDate(it.start)} ${calHM(it.start)} → ${calDate(it.end)} ${calHM(it.end)} TCT`;
}
const calCls = it => (it.kind === 'faction' ? `cal-c-${it.cat || 'other'}` : `cal-c-${it.kind}`);
const calKindLabel = it => (it.kind === 'faction' ? `Faction · ${CAL_CATS[it.cat] || 'Other'}` : it.kind === 'war' ? 'Ranked war' : it.kind === 'comp' ? 'Torn competition' : 'Torn event');

function calItems() {
  const C = S.features.calendar;
  const f = calFilters();
  return ((C && C.items) || []).filter(it => f[it.kind]);
}

function renderCalendar() {
  const el = panel('calendar');
  if (!el || !el.classList.contains('active')) return;
  const C = S.features.calendar;
  if (!C) { el.innerHTML = '<div class="empty">Loading the calendar…</div>'; return; }
  if (!CAL.month) CAL.month = new Date().toISOString().slice(0, 7);
  const items = calItems();
  const f = calFilters();
  // The month grid: 6 weeks from the Monday on or before the 1st.
  const first = Date.parse(`${CAL.month}-01T00:00:00Z`);
  const dow = (new Date(first).getUTCDay() + 6) % 7;
  const gridStart = first - dow * 86400e3;
  const today = calDay(Date.now());
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d0 = gridStart + i * 86400e3, d1 = d0 + 86400e3;
    const day = calDay(d0);
    const on = items.filter(it => it.start < d1 && Math.max(it.end, it.start + 1) > d0);
    const shown = on.slice(0, 4);
    cells.push(`<div class="cal-day${day.slice(0, 7) !== CAL.month ? ' out' : ''}${day === today ? ' today' : ''}${CAL.sel && CAL.sel.day === day ? ' sel' : ''}" data-cal-day="${day}">
      <div class="cal-num">${new Date(d0).getUTCDate()}</div>
      ${shown.map(it => `<div class="cal-chip ${calCls(it)}${it.mine === 'yes' ? ' going' : ''}" data-cal-item="${esc(it.key)}" title="${esc(`${it.title} · ${calWhen(it)}`)}">${it.allDay || it.personal || it.start < d0 ? '' : `<b>${calHM(it.start)}</b> `}${esc(it.title)}</div>`).join('')}
      ${on.length > shown.length ? `<div class="cal-more">+${on.length - shown.length} more</div>` : ''}
    </div>`);
  }
  el.innerHTML = `
    <div class="toolbar cal-top">
      <button data-cal="prev" title="Previous month">‹</button><b class="cal-month">${esc(calMonthName(CAL.month))}</b><button data-cal="next" title="Next month">›</button>
      <button data-cal="today">Today</button>
      <span class="cal-filters">${CAL_KINDS.map(([k, l]) => `<label class="row small"><input type="checkbox" data-cal-show="${k}" ${f[k] ? 'checked' : ''}><span class="cal-dot cal-c-${k === 'faction' ? 'meeting' : k}"></span>${l}</label>`).join('')}</span>
      <span style="flex:1"></span>
      ${C.canEdit ? '<button class="primary" data-cal="add">+ Add event</button>' : ''}
      <button data-cal="refresh" title="Load the calendar again">Refresh</button>
    </div>
    ${C.error ? `<div class="note" style="border-color:var(--orange)">${esc(C.error)}</div>` : !C.signedIn ? '<div class="note">Faction events and RSVPs need your faction\'s Mentat server: sign in under Settings → Data source. Torn\'s events and your wars show either way.</div>' : ''}
    <div class="cal-wrap">
      <div class="cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="cal-head">${d}</div>`).join('')}${cells.join('')}</div>
      <div class="cal-side card">${calSideHtml(items)}</div>
    </div>
    <div class="toolbar small" style="margin-top:8px">
      <label>Remind me before faction events I'm going to <select data-set="calendar.remind" data-num>${[[0, 'off'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [180, '3 hours'], [1440, '1 day']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <label class="row"><input type="checkbox" data-set="calendar.tornAlerts"> Alert me when Torn's own events start</label>
      <span class="muted">Times are TCT. Torn's calendar is read with your API key twice a day.</span>
    </div>`;
  syncSettingInputs();
}

function calSideHtml(items) {
  if (CAL.form) return calFormHtml();
  const now = Date.now();
  if (CAL.sel && CAL.sel.key) {
    const it = ((S.features.calendar || {}).items || []).find(x => x.key === CAL.sel.key);
    if (it) return calDetailHtml(it);
  }
  let list, head;
  if (CAL.sel && CAL.sel.day) {
    const d0 = Date.parse(`${CAL.sel.day}T00:00:00Z`), d1 = d0 + 86400e3;
    list = items.filter(it => it.start < d1 && Math.max(it.end, it.start + 1) > d0);
    head = `${calDate(d0)}${CAL.sel.day === calDay(now) ? ' (today)' : ''}`;
  } else {
    list = items.filter(it => Math.max(it.end, it.start) >= now && it.start < now + 21 * 86400e3);
    head = 'Coming up (3 weeks)';
  }
  return `<div class="row between"><h3 style="margin:0">${esc(head)}</h3>${CAL.sel ? '<a data-cal="clear">upcoming</a>' : ''}</div>
    ${list.length ? `<ul class="cal-list">${list.map(it => `<li data-cal-item="${esc(it.key)}"><span class="cal-dot ${calCls(it)}"></span><div><b>${esc(it.title)}</b>${it.mine ? ` <span class="pill ${it.mine === 'yes' ? 'ok' : it.mine === 'maybe' ? 'warn' : ''}">${{ yes: 'going', maybe: 'maybe', no: "can't" }[it.mine]}</span>` : ''}<div class="muted small">${calWhen(it)}${it.start > now && it.start - now < 2 * 86400e3 ? ` · ${countdown(it.start, 'now')}` : it.start <= now && it.end > now ? ' · <span class="pos">now</span>' : ''}</div></div></li>`).join('')}</ul>`
      : `<div class="muted" style="margin-top:8px">Nothing ${CAL.sel ? 'on this day' : 'in the next three weeks'}.</div>`}
    ${CAL.sel && CAL.sel.day && (S.features.calendar || {}).canEdit ? `<button data-cal="add" data-day="${CAL.sel.day}" style="margin-top:8px">+ Add an event on this day</button>` : ''}`;
}

function calDetailHtml(it) {
  const C = S.features.calendar || {};
  const now = Date.now();
  const w = it.war;
  const names = list => (list.length ? list.map(p => link(`https://www.torn.com/profiles.php?XID=${p.id}`, esc(p.name))).join(', ') : '<span class="muted">nobody yet</span>');
  return `<div class="row between"><span class="pill">${esc(calKindLabel(it))}</span><a data-cal="clear">back</a></div>
    <h3 style="margin:8px 0 2px">${esc(it.title)}</h3>
    <div class="small">${calWhen(it)}</div>
    ${!it.allDay && !it.personal ? `<div class="muted small">Your time: ${new Date(it.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
    ${it.start > now ? `<div class="small" style="margin-top:4px">Starts in ${countdown(it.start, 'now')}</div>` : it.end > now ? '<div class="small pos" style="margin-top:4px">Happening now</div>' : ''}
    ${w ? `<div style="margin-top:8px">${w.live && w.start <= now ? `Score <b>${num(w.us)}</b> – ${num(w.them)}` : w.end && w.end <= now ? `<span class="${w.us >= w.them ? 'pos' : 'neg'}">${w.us >= w.them ? 'Won' : 'Lost'} ${num(w.us)}–${num(w.them)}</span>` : 'Announced'}</div>
      <div class="row" style="margin-top:6px"><button data-cal-go="war">Open the War tab</button></div>` : ''}
    ${it.desc ? `<div class="cal-desc">${esc(it.desc).replace(/\n/g, '<br>')}</div>` : ''}
    ${it.kind === 'torn' || it.kind === 'comp' ? `<div style="margin-top:6px">${link('https://www.torn.com/calendar.php', "Torn's calendar")}</div>` : ''}
    ${it.link ? `<div style="margin-top:6px">${link(it.link, 'Open the link')}</div>` : ''}
    ${it.kind === 'faction' ? `
      ${it.repeat && it.repeat.every !== 'none' ? `<div class="muted small" style="margin-top:6px">${esc(CAL_REPEAT[it.repeat.every])}${it.repeat.until ? ` until ${calDate(it.repeat.until)}` : ''}</div>` : ''}
      ${it.rsvp ? `<div class="cal-rsvp">
        <div class="row">${C.signedIn ? [['yes', 'Going'], ['maybe', 'Maybe'], ['no', "Can't"]].map(([s, l]) => `<button data-cal-rsvp="${s}" class="${it.mine === s ? 'primary' : ''}">${l}</button>`).join('') : '<span class="muted small">Sign in to your Mentat server to RSVP.</span>'}${it.mine ? '<a data-cal-rsvp="" class="small">take back</a>' : ''}</div>
        <div class="small" style="margin-top:6px"><b>Going (${it.rsvps.yes.length})</b>: ${names(it.rsvps.yes)}</div>
        <div class="small"><b>Maybe (${it.rsvps.maybe.length})</b>: ${names(it.rsvps.maybe)}</div>
        <div class="small"><b>Can't (${it.rsvps.no.length})</b>: ${names(it.rsvps.no)}</div>
      </div>` : ''}
      <div class="muted small" style="margin-top:8px">Added by ${esc(it.by || 'leadership')}${it.updatedBy && it.updatedBy !== it.by ? `, changed by ${esc(it.updatedBy)}` : ''}</div>
      ${C.canEdit ? `<div class="row wrap" style="margin-top:8px"><button data-cal="edit">Edit</button>${it.repeat && it.repeat.every !== 'none' ? '<button class="danger" data-cal="delOne">Delete this date</button><button class="danger" data-cal="delAll">Delete every date</button>' : '<button class="danger" data-cal="delAll">Delete</button>'}</div>` : ''}` : ''}
    ${CAL.msg ? `<div class="neg small" style="margin-top:6px">${esc(CAL.msg)}</div>` : ''}`;
}

// ---- Add / edit (leadership) ----
function calFormHtml() {
  const f = CAL.form;
  const opt = (v, cur, l) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  return `<h3 style="margin-top:0">${f.id ? 'Edit event' : 'New faction event'}</h3>
    <form data-cal-form class="cal-form">
      <label>Title<input name="title" maxlength="80" value="${esc(f.title)}" required></label>
      <label>Kind<select name="cat">${Object.entries(CAL_CATS).map(([k, l]) => opt(k, f.cat, l)).join('')}</select></label>
      <label class="row"><input type="checkbox" name="allDay" ${f.allDay ? 'checked' : ''}> All day</label>
      <div class="cal-two"><label>Starts (TCT)<input type="date" name="sd" value="${f.sd}" required></label>${f.allDay ? '' : `<label>&nbsp;<input type="time" name="st" value="${f.st}" required></label>`}</div>
      <div class="cal-two"><label>Ends (TCT)<input type="date" name="ed" value="${f.ed}" required></label>${f.allDay ? '' : `<label>&nbsp;<input type="time" name="et" value="${f.et}" required></label>`}</div>
      <div class="cal-two"><label>Repeats<select name="every">${Object.entries(CAL_REPEAT).map(([k, l]) => opt(k, f.every, l)).join('')}</select></label>${f.every !== 'none' ? `<label>Until (optional)<input type="date" name="until" value="${f.until}"></label>` : ''}</div>
      <label class="row"><input type="checkbox" name="rsvp" ${f.rsvp ? 'checked' : ''}> Members can RSVP</label>
      <label>Link (optional)<input name="link" placeholder="https://www.torn.com/…" value="${esc(f.link)}" maxlength="300"></label>
      <label>Details<textarea name="desc" rows="5" maxlength="2000">${esc(f.desc)}</textarea></label>
      <div class="row"><button class="primary">${f.id ? 'Save' : 'Add event'}</button><button type="button" data-cal="cancel">Cancel</button></div>
      ${CAL.msg ? `<div class="neg small">${esc(CAL.msg)}</div>` : ''}
    </form>`;
}

function calFormFrom(it, day) {
  const now = Date.now();
  if (!it) {
    const d = day || calDay(now);
    return { id: '', title: '', cat: 'chain', allDay: false, sd: d, st: '18:00', ed: d, et: '20:00', every: 'none', until: '', rsvp: true, link: '', desc: '' };
  }
  // A repeating event is edited from its first date.
  return {
    id: it.id, title: it.title, cat: it.cat, allDay: it.allDay,
    sd: calDay(it.seriesStart), st: calHM(it.seriesStart), ed: calDay(it.seriesStart + (it.end - it.start)), et: calHM(it.seriesStart + (it.end - it.start)),
    every: (it.repeat && it.repeat.every) || 'none', until: it.repeat && it.repeat.until ? calDay(it.repeat.until) : '', rsvp: it.rsvp, link: it.link || '', desc: it.desc || '',
  };
}

function calReadForm(form) {
  const g = n => form.elements.namedItem(n);
  const f = CAL.form;
  for (const k of ['title', 'cat', 'sd', 'st', 'ed', 'et', 'every', 'until', 'link', 'desc']) if (g(k)) f[k] = g(k).value;
  f.allDay = g('allDay').checked;
  f.rsvp = g('rsvp').checked;
  return f;
}

function initCalendar() {
  const el = panel('calendar');
  if (!el) return;
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-cal],[data-cal-item],[data-cal-day],[data-cal-rsvp],[data-cal-go]');
    if (!b) return;
    const d = b.dataset;
    const C = S.features.calendar || {};
    try {
      if (d.calItem) {
        const it = (C.items || []).find(x => x.key === d.calItem);
        CAL.sel = { key: d.calItem, day: it ? calDay(it.start) : '' };
        CAL.form = null; CAL.msg = '';
      } else if (d.calDay) {
        CAL.sel = { day: d.calDay }; CAL.form = null; CAL.msg = '';
      } else if (d.calGo) { showPanel(d.calGo); cmd('settings.set', 'ui.panel', d.calGo); return; }
      else if (d.calRsvp !== undefined) {
        const it = (C.items || []).find(x => x.key === CAL.sel.key);
        if (!it) return;
        CAL.msg = '';
        b.disabled = true;
        await cmd('cal.rsvp', it.id, it.occ, d.calRsvp || null);
      } else if (d.cal === 'prev' || d.cal === 'next') {
        const [y, m] = CAL.month.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1 + (d.cal === 'next' ? 1 : -1), 1));
        CAL.month = dt.toISOString().slice(0, 7);
      } else if (d.cal === 'today') { CAL.month = new Date().toISOString().slice(0, 7); CAL.sel = null; }
      else if (d.cal === 'clear') { CAL.sel = null; CAL.msg = ''; }
      else if (d.cal === 'refresh') { cmd('cal.refresh'); b.textContent = 'Loading…'; return; }
      else if (d.cal === 'add') { CAL.form = calFormFrom(null, d.day); CAL.msg = ''; }
      else if (d.cal === 'cancel') { CAL.form = null; CAL.msg = ''; }
      else if (d.cal === 'edit' || d.cal === 'delOne' || d.cal === 'delAll') {
        const it = (C.items || []).find(x => x.key === CAL.sel.key);
        if (!it) return;
        if (d.cal === 'edit') CAL.form = calFormFrom(it);
        else {
          if (!confirm(d.cal === 'delOne' ? `Delete ${calDate(it.start)} of "${it.title}"? Its other dates stay.` : `Delete "${it.title}"${it.repeat && it.repeat.every !== 'none' ? ' and every date of it' : ''}? RSVPs go with it.`)) return;
          await cmd('cal.delete', it.id, d.cal === 'delOne' ? it.occ : 0);
          CAL.sel = d.cal === 'delOne' ? { day: calDay(it.start) } : null;
        }
      } else return;
    } catch (err) {
      CAL.msg = String(err.message || err).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, '');
    }
    renderCalendar();
  });
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.calShow) { const f = calFilters(); f[t.dataset.calShow] = t.checked; prefs.set('cal.show', f); renderCalendar(); return; }
    const form = t.closest('[data-cal-form]');
    if (form) { calReadForm(form); if (['allDay', 'every', 'sd'].includes(t.name)) { if (t.name === 'sd' && CAL.form.ed < CAL.form.sd) CAL.form.ed = CAL.form.sd; renderCalendar(); } }
  });
  el.addEventListener('input', e => { const form = e.target.closest('[data-cal-form]'); if (form) calReadForm(form); });
  el.addEventListener('submit', async e => {
    const form = e.target.closest('[data-cal-form]');
    if (!form) return;
    e.preventDefault();
    const f = calReadForm(form);
    const start = Date.parse(`${f.sd}T${f.allDay ? '00:00' : f.st}:00Z`);
    const end = f.allDay ? Date.parse(`${f.ed}T00:00:00Z`) + 86400e3 - 60e3 : Date.parse(`${f.ed}T${f.et}:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end)) { CAL.msg = 'Fill in the dates.'; return renderCalendar(); }
    const ev = { id: f.id || undefined, title: f.title, cat: f.cat, allDay: f.allDay, start, end, repeat: { every: f.every, until: f.every !== 'none' && f.until ? Date.parse(`${f.until}T23:59:00Z`) : 0 }, rsvp: f.rsvp, link: f.link.trim(), desc: f.desc };
    const btn = form.querySelector('button.primary');
    btn.disabled = true;
    try {
      const r = await cmd('cal.save', ev);
      const saved = r && r.event;
      CAL.form = null; CAL.msg = '';
      if (saved) { CAL.month = calDay(saved.start).slice(0, 7); CAL.sel = { key: `fac:${saved.id}:${saved.start}`, day: calDay(saved.start) }; }
    } catch (err) {
      CAL.msg = String(err.message || err).replace(/^Error( invoking remote method '[^']+')?: (Error: )?/, '');
      btn.disabled = false;
    }
    renderCalendar();
  });
}
