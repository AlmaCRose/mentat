# Mentat bubbles (shelved 2026-12-04)

Floating countdowns over Torn pages in Torn PDA: landing, chain, energy/nerve/life, cooldowns,
ranked war. Shelved because Torn PDA already shows most of this; may be revisited later.

- `mentat-bubbles.user.js` 1.2.0: the last version, already wired to the Mentat hub (switch id
  `bubbles`). Version 1.1.0 was the one live on the server.
- `bubbles.html`: its install guide.

To bring it back: move both into `web/pda/`, add `'mentat-bubbles'` to `TOOLS` in
`scripts/pda-build.js` and to the `scripts` route list in `server/server.js`, run `npm run pda`, and
add its card back to `web/pda/index.html`.
