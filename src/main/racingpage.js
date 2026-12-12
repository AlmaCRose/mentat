'use strict';
// The car to bring, on Torn's racing page (the user's request, 2026-12-12): a small box in the
// corner of page.php?sid=racing only, the fifth place Mentat adds to a Torn page (README Rules).
// It shows the race you're in (track, laps, when it starts), your car in it and the car to bring
// (ui/racing-math.js rcRecommend, the same as the Racing tab), and says when to swap. Everything
// comes from your key (features/racing.js, at most one request a minute while a racing page is
// open); nothing on the page is read, changed or clicked. It runs in an isolated world (Torn's
// scripts can't see it), inside a shadow root so Torn's styles don't touch it. A tap on its title
// folds it away (remembered in the page's localStorage).
// The same box as the Racing userscript (web/pda/mentat-racing.user.js).

const { rcClassFrom, rcRecommend, rcCardHtml, RC_CARD_CSS } = require('../ui/racing-math.js');

const RACE_WORLD = 1004;

function isRacingPage(url) {
  return /^https:\/\/(www\.)?torn\.com\/page\.php\?(?:[^#]*&)?sid=racing\b/i.test(String(url || ''));
}

// Runs in the page's isolated world: the box, once per page.
function mentatRacing(css) {
  if (window.__mentatRaceSet) return 1;
  const host = document.createElement('div');
  host.id = 'mentat-racing';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483001;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${css}</style><div class="c"></div>`;
  const card = root.querySelector('.c');
  const MIN = 'mentat.racing.min';
  const setMin = on => { card.classList.toggle('min', on); try { localStorage.setItem(MIN, on ? '1' : ''); } catch (e) { /* storage off */ } };
  try { card.classList.toggle('min', localStorage.getItem(MIN) === '1'); } catch (e) { /* storage off */ }
  card.addEventListener('click', e => { if (e.target.closest('[data-min]')) setMin(!card.classList.contains('min')); });
  document.documentElement.appendChild(host);
  window.__mentatRaceSet = html => { card.innerHTML = html; };
  return 1;
}

const raceScript = () => `(${mentatRacing.toString()})(${JSON.stringify(RC_CARD_CSS)})`;
const raceUpdate = html => `window.__mentatRaceSet && window.__mentatRaceSet(${JSON.stringify(String(html))}); 1`;

// The box's contents from the Racing feature's data (or its error).
function raceCard(d, error) {
  if (error) return rcCardHtml(null, { error });
  if (!d) return rcCardHtml(null, { loading: true });
  const trackName = new Map((d.static.tracks || []).map(t => [t.id, t.title]));
  const cls = rcClassFrom(d.races, d.me.stats.points);
  const race = (d.me.current || [])[0];
  if (!race) return rcCardHtml(null);
  const rec = rcRecommend(race, { cars: d.me.cars, ups: d.static.carupgrades || [], cls, meId: d.meId, trackName: id => trackName.get(id) });
  return rcCardHtml(rec);
}

module.exports = { RACE_WORLD, isRacingPage, raceScript, raceUpdate, raceCard, mentatRacing };
