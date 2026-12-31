# Mentat

A free Windows app for playing Torn: browser tabs on torn.com, plus a sidebar of built-in tools
that use only the official Torn API.

## Run it

- Double-click **`Start Mentat.cmd`** (runs the code in this folder, so changes show up on restart). It starts
  Electron as `node_modules\electron\dist\Mentat.exe`, a copy with Mentat's name and icon (`scripts\brand-dev.js`),
  so Task Manager and the taskbar say Mentat.
- Or run the built app: `dist\win-unpacked\Mentat.exe` (rebuild after changes with `npm.cmd run pack`).
- From PowerShell use `npm.cmd start` (plain `npm` is blocked by PowerShell's script policy).

Build an installer (Start menu shortcut) and a portable .exe into `dist/`: `npm.cmd run dist`.

**Your Mentat server.** Signing in needs a Mentat server (`server/`, see `server/README.md`).
Copy `mentat.local.example.json` to `mentat.local.json` and put your server's address in it.
Running from source then signs in to it by default, and `npm.cmd run dist` / `pack` build it
into the app and take updates from `<server>/downloads/`. Without that file there's no default
server (enter one on the sign-in screen) and no automatic updates. `mentat.local.json` is not
in git.
Both ways share the same settings and data in `%APPDATA%\Mentat`. The first start after the rename
moves the old `%APPDATA%\Torn Desktop` folder there (or keeps using it while an old copy is still running).
The icons in `src/assets/` are made from the transparent Mentat symbol.

## Windows

- **Tools window**: Overview, Chain, Targets, Travel, Market, Settings. Closing it quits the app.
- **Torn browser**: opened with *Open Torn* (Ctrl+D), its own tabs, remembers them. Every Torn
  link in the tools, the *Pages* menu and notification clicks open there as new tabs.

## How it's put together

| Path | What it does |
|---|---|
| `src/main/main.js` | Window, layout, keyboard shortcuts, right-click menu, commands from the UI |
| `src/main/tabs.js` | Browser tabs. Plain sandboxed Chromium views of torn.com (see the exceptions under Rules) |
| `src/main/api.js` | The only Torn API client. One shared queue, rate-capped (default 40/min), error backoff, key encrypted with Windows DPAPI |
| `src/main/features/*.js` | One module per feature. Each has `tick(now)` (called every second), `snapshot()`, and emits `state` |
| `src/ui/` | The tab strip, address bar and sidebar (plain HTML/CSS/JS, no build step) |

To add a feature, create a module in `src/main/features/`, register it in `features` in
`main.js`, and add a renderer to `RENDER` in `src/ui/app.js`.

## Rules this app follows

- Torn pages load like a normal browser. The app never makes non-API requests to torn.com or
  performs game actions, and it doesn't read or change Torn pages, with these exceptions, each
  tied to something you choose:
  - the chat window's compact view (`chatwin.compact`) hides parts of Torn's chat page; display only.
  - right-click a player's link → **Add all players in this list to targets** reads the player
    links of that one list, once, when you pick it (`src/main/playerlist.js`, run in an isolated
    world). Nothing on the page changes.
  - with chat hidden in Torn tabs (`chatwin.hideInBrowser`), a listener in an isolated world waits
    for the one event a profile's **start a chat** button sends (`chat.openChannel`: player ID and
    name) and passes it to the chat window, where Torn's own chat opens that conversation.
    Nothing else on the page is read.
  - on Torn's abroad **People** list (`index.php?page=people`, the user's decision 2026-12-06) and
    **advanced search** results (`page.php?sid=UserList`, 2026-12-27) only, each player row gets a **Scan** button (shows them in the Mugger tab's scan card), an **Attack**
    link and a mark if you mugged them in the last 12 hours (`src/main/peoplepage.js`, an isolated
    world). Rows are found by their profile links; nothing is clicked or sent for you.
  - on Torn's **racing** page only (`page.php?sid=racing`, the user's request 2026-12-12), a box in
    the corner shows the race you're in and the car to bring, from your key's data
    (`src/main/racingpage.js`, an isolated world). Nothing on the page is read, changed or clicked.
- All data comes from `api.torn.com`, through one rate-limited queue.
- Data and the key stay on this PC.

## Features

- Overview: energy/nerve/happy/life, cooldowns, travel, refills, unread events/messages, quick links
- Chain: timer with beeps at 2:30/1:30/1:00/0:30, top hitters, your rank, online members
- Targets: status and hospital timers, attack links, auto refresh
- Desktop notifications for bars, cooldowns, landing, hospital release, events, messages, targets
- Travel (widen the sidebar with the ⇤ button):
  - Trip planner: every destination ranked by profit per hour for your method, capacity
    (from your key, incl. flower/plushie slots) and ticket cost; best loadout; optional
    outbound leg (items that sell abroad for more than they cost at home); stock projected
    to your landing time; departure times aligned to restocks; restock-minute chart
  - Abroad items: sortable table with ROI, measured sell rate, sell-out time, stock at
    landing and 7-day market value trend; per-item stock and price charts and restock log
  - Flights & settings: wiki flight times, auto-measured from your own flights, overrides
- Market: item lookup (live listings, spread, depth, Torn shop prices, price history chart),
  watchlist with desktop price alerts, category deal finder, trade calculator, points market
  - Deal alerts (Deal finder): any item, one item or a category; thresholds % under value,
    price at or below, gain a unit, total gain, cheapest N% of the last 3/7/14/30 days'
    prices. Synced (`market.dealAlerts`), shared with the Deal finder userscript
- Calendar (everyone): Torn's competitions and events (`/v2/torn/calendar`, your own start time for
  personal-time events from `/v2/user/calendar`), the faction's ranked wars, and faction events
  leadership adds (one-off or repeating daily/weekly/monthly, skip a date) with RSVPs per date
  (going / maybe / can't), kept on the Mentat server (`server/calendar.js`). Reminders before
  events you're going to, optional alerts when Torn's events start. Times in TCT
- Racing: a build helper from torn.ing's racing guide with your own garage (`/v2/racing` cars, parts,
  tracks weekly; `/v2/user` enlistedcars, races, racingrecords, racing stats in one request a minute
  at most). Garage: class, skill, the race you're in and the car to bring, your cars' builds
  (T/D, LR/SR, T2/T3 read from their parts), the build order. Tracks: stock pick per class, best
  full build per track, how close you are. Build sheet: every part of a build (no safety parts),
  ticked off against your car, points and cash left. My races: history per track and car, kept on
  the device past Torn's latest 100
  - The car to bring also shows in a box on Torn's racing page (Mentat's Torn tabs, and the Racing
    userscript `web/pda/mentat-racing.user.js` for Torn PDA and browsers, which copies in
    `src/ui/racing-math.js` at build time)
- Leadership tab (only for faction leadership: Mentat admins plus the faction positions an admin
  ticks under Leadership → Access; the server checks it on every change, `server/leadership.js`):
  - War payouts: pick a finished ranked war, load its records with your own key (war report,
    chains, every outgoing attack; needs faction API access), Percentage or Flat rate mode,
    budget (or the rewards' estimated value), expenses, minimum hits, cutoff, outside-hit chains,
    exclusions, bonus/penalty rules, per-member adjustments, shared presets; maths in
    `src/ui/payout-math.js`. Publish to a read-only faction page `/payout/<war>-<sig>` with paid ticks
  - War board use: when each faction member last used the war board plugin, the all-in-one, the
    app or the site, and who never has or not in 30 days
  - Chain Details: pick a war (every chain in it, added up) or a chain outside a war (10+ hits): each member's chain hits, respect and bonuses, hit-queue place and order, and dibs etiquette per war hit
    (own dib / online / online on someone else's dib = fine; sniped dib / offline without dib =
    breach; unknown when no status check ran), from the war's attacks (your key) plus the server's
    dibs history and enemy online-status history (`server/wartrack.js`, 60 days); maths in
    `src/ui/tracker-math.js`
- Userscripts for Torn PDA and browsers (`web/pda`): war board, Mugger, Deal finder (bubbles shelved in `shelved/`),
  each on its own or all in `mentat-all.user.js`. They share the Mentat hub button (on/off
  switch per tool), copied into each from `web/pda/hub.js` by `npm run pda`, which also builds
  the all-in-one (run it after editing any of them; `npm run check` fails when it's stale)

Data sources: api.torn.com, and YATA's public abroad-stock export (no key sent). Price and
stock history is recorded locally (`history.json`, `travel-history.json`) to build trends.
