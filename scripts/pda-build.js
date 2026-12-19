// Mentat userscripts (web/pda): copies the shared Mentat hub (web/pda/hub.js) into every script
// between its "// ==MentatHub==" and "// ==/MentatHub==" lines, and builds web/pda/mentat-all.user.js,
// "Mentat (all tools)": every tool in one script, its header the union of theirs, one copy of the
// hub. The all-in-one's version goes up by one whenever its contents change.
// Run after editing hub.js or any mentat-*.user.js: node scripts/pda-build.js (npm run pda).
// --check: only report whether anything is out of date (exit 1 if so).
const fs = require('fs');
const path = require('path');

const PDA = path.join(__dirname, '..', 'web', 'pda');
// Mentat bubbles is shelved (2026-12-04, shelved/bubbles): Torn PDA already shows most of it.
const TOOLS = ['mentat-war', 'mentat-mugger', 'mentat-deals', 'mentat-racing', 'mentat-oc'];
// Standalone scripts (Bounty Hunter, 2026-12-19): shared code copied in and versions checked, but no
// Mentat hub and not part of the all-in-one (they work without Mentat).
const STANDALONE = ['bounty-hunter'];
// Standalone scripts that are also parts of the all-in-one (the user, 2026-12-19). They join the hub
// through its page events themselves (they carry no hub block), so their body goes in as it is.
const ALL_EXTRA = ['bounty-hunter'];
const ALL = 'mentat-all';
const HUB_RE = /^ *\/\/ ==MentatHub==[\s\S]*?^ *\/\/ ==\/MentatHub==\n/m;
const HEAD_RE = /^\/\/ ==UserScript==\n[\s\S]*?^\/\/ ==\/UserScript==\n/m;
// Shared code from the app copied into a script between marker lines (the Racing script's racing maths,
// src/ui/racing-math.js, so the box on Torn's racing page says what the app says).
// The OC manager script's flags and suggestions: src/ui/oc-math.js, the app's own.
// Bounty Hunter's sorting, filters and check order: src/ui/bounty-math.js (Mentat's Bounties tab too).
const SHARED = [{ name: 'RacingMath', file: path.join(__dirname, '..', 'src', 'ui', 'racing-math.js') }, { name: 'OcMath', file: path.join(__dirname, '..', 'src', 'ui', 'oc-math.js') }, { name: 'BountyMath', file: path.join(__dirname, '..', 'src', 'ui', 'bounty-math.js') }];
const sharedRe = name => new RegExp(`^ *\\/\\/ ==${name}==[^\\n]*\\n[\\s\\S]*?^ *\\/\\/ ==\\/${name}==\\n`, 'm');
function sharedBlock({ name, file }) {
  const src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/^'use strict';\n/, '');
  const rel = path.relative(path.join(__dirname, '..'), file).replace(/\\/g, '/');
  return `  // ==${name}== (copied in from ${rel} by scripts/pda-build.js; edit it there)\n${src.replace(/^(?=.)/gm, '  ').trimEnd()}\n  // ==/${name}==\n`;
}

const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

function build({ check = false } = {}) {
  const hub = read(path.join(PDA, 'hub.js'));
  if (!/^ {2}\/\/ ==MentatHub==/.test(hub) || !hub.trimEnd().endsWith('// ==/MentatHub==')) throw new Error('hub.js must start and end with its marker lines');
  const changed = [];
  const parts = [];
  for (const name of TOOLS) {
    const file = path.join(PDA, `${name}.user.js`);
    const src = read(file);
    if (!HUB_RE.test(src)) throw new Error(`${name}.user.js has no // ==MentatHub== block`);
    // The script's own update notice compares const VERSION with the server's @version: if they differ
    // it says "Update available" forever while the script manager offers only "Reinstall" (Mugger 1.3.1).
    const sv = /^\/\/ @version\s+([\d.]+)/m.exec(src);
    const sc = /^ {2}const VERSION = '([\d.]+)';/m.exec(src);
    if (!sv || !sc || sv[1] !== sc[1]) throw new Error(`${name}.user.js: @version (${sv ? sv[1] : 'none'}) and const VERSION (${sc ? sc[1] : 'none'}) must match`);
    let out = src.replace(HUB_RE, () => hub.endsWith('\n') ? hub : `${hub}\n`);
    for (const sh of SHARED) if (sharedRe(sh.name).test(out)) out = out.replace(sharedRe(sh.name), () => sharedBlock(sh));
    if (out !== src) {
      // The hub changed: a new version, so script managers and Torn PDA see an update (they go by
      // @version) and the script's own update notice (const VERSION vs the server's) shows it too.
      const v = /^\/\/ @version\s+([\d.]+)/m.exec(out);
      const c = /^ {2}const VERSION = '([\d.]+)';/m.exec(out);
      if (!v || !c || v[1] !== c[1]) throw new Error(`${name}.user.js: @version and const VERSION must match`);
      const next = v[1].replace(/(\d+)$/, n => String(Number(n) + 1));
      out = out.replace(/^(\/\/ @version\s+)[\d.]+/m, `$1${next}`).replace(/^( {2}const VERSION = ')[\d.]+(';)/m, `$1${next}$2`);
      changed.push(`${name}.user.js (${next})`);
      if (!check) fs.writeFileSync(file, out);
    }
    const head = HEAD_RE.exec(out);
    if (!head) throw new Error(`${name}.user.js has no userscript header`);
    const meta = k => [...head[0].matchAll(new RegExp(`^// @${k}\\s+(.+)$`, 'gm'))].map(m => m[1].trim());
    parts.push({ name, title: meta('name')[0], version: meta('version')[0], grants: meta('grant'), connects: meta('connect'), body: out.slice(head.index + head[0].length).replace(HUB_RE, '') });
  }

  for (const name of STANDALONE) {
    const file = path.join(PDA, `${name}.user.js`);
    const src = read(file);
    const sv = /^\/\/ @version\s+([\d.]+)/m.exec(src);
    const sc = /^ {2}const VERSION = '([\d.]+)';/m.exec(src);
    if (!sv || !sc || sv[1] !== sc[1]) throw new Error(`${name}.user.js: @version (${sv ? sv[1] : 'none'}) and const VERSION (${sc ? sc[1] : 'none'}) must match`);
    let out = src;
    for (const sh of SHARED) if (sharedRe(sh.name).test(out)) out = out.replace(sharedRe(sh.name), () => sharedBlock(sh));
    if (out !== src) {
      // The shared code changed: a new version, so script managers and Torn PDA see an update. A first
      // fill (an empty block, as written) keeps the version.
      const empty = /^ *\/\/ ==(\w+)==[^\n]*\n *\/\/ ==\/\1==\n/m.test(src);
      if (!empty) {
        const next = sv[1].replace(/(\d+)$/, n => String(Number(n) + 1));
        out = out.replace(/^(\/\/ @version\s+)[\d.]+/m, `$1${next}`).replace(/^( {2}const VERSION = ')[\d.]+(';)/m, `$1${next}$2`);
      }
      changed.push(`${name}.user.js`);
      if (!check) fs.writeFileSync(file, out);
    }
    if (ALL_EXTRA.includes(name)) {
      const head = HEAD_RE.exec(out);
      if (!head) throw new Error(`${name}.user.js has no userscript header`);
      const meta = k => [...head[0].matchAll(new RegExp(`^// @${k}\\s+(.+)$`, 'gm'))].map(m => m[1].trim());
      parts.push({ name, title: meta('name')[0], version: meta('version')[0], grants: meta('grant'), connects: meta('connect'), body: out.slice(head.index + head[0].length) });
    }
  }

  const uniq = a => [...new Set(a)];
  const body = `
// Built by scripts/pda-build.js from ${[...TOOLS, ...ALL_EXTRA].map(n => `${n}.user.js`).join(', ')} and hub.js; don't edit.
// Each tool works and handles your data exactly as its own script does (see the notes at the top of
// each part below). The shared Mentat button (the hub) switches each one on or off.
const MENTAT_ALL = { url: 'https://mentat.example.com/pda/${ALL}.user.js', name: 'Mentat (all tools)', version: '__ALL_VERSION__' };
${hub.replace(/^ {2}/gm, '')}
${parts.map(p => `// ======== ${p.title} ${p.version} ========\n${p.body.trim()}\n`).join('\n')}`;

  const allFile = path.join(PDA, `${ALL}.user.js`);
  let version = '1.0.0';
  if (fs.existsSync(allFile)) {
    const old = read(allFile);
    const v = /^\/\/ @version\s+([\d.]+)/m.exec(old);
    const h = HEAD_RE.exec(old);
    const oldBody = h ? old.slice(h.index + h[0].length) : old;
    // Its own version is in its body (MENTAT_ALL.version, for its update check): compare without it.
    const same = v && oldBody.split(`version: '${v[1]}' };`).join("version: '__ALL_VERSION__' };") === body;
    if (v) version = same ? v[1] : v[1].replace(/(\d+)$/, n => String(Number(n) + 1));
  }
  const header = `// ==UserScript==
// @name         Mentat (all tools)
// @namespace    mentat.example.com
// @version      ${version}
// @description  Every Mentat tool in one script: ${parts.map(p => p.title.replace(/^Mentat /, '')).join(', ')}. Each has an on/off switch on the Mentat button. For members of the faction's Mentat server. Torn PDA and browsers (Tampermonkey, Greasemonkey, Userscripts on Safari).
// @author       Mentat
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
${uniq(parts.flatMap(p => p.grants)).map(g => `// @grant        ${g}`).join('\n')}
${uniq(['mentat.example.com', ...parts.flatMap(p => p.connects)]).map(c => `// @connect      ${c}`).join('\n')}
// @downloadURL  https://mentat.example.com/pda/${ALL}.user.js
// @updateURL    https://mentat.example.com/pda/${ALL}.meta.js
// ==/UserScript==
`;
  const all = header + body.replace("version: '__ALL_VERSION__' };", `version: '${version}' };`);
  const before = fs.existsSync(allFile) ? read(allFile) : '';
  if (all !== before) { changed.push(`${ALL}.user.js (${version})`); if (!check) fs.writeFileSync(allFile, all); }
  return { changed, version, tools: parts.map(p => `${p.title} ${p.version}`) };
}

module.exports = { build, TOOLS, STANDALONE };
if (require.main === module) {
  const check = process.argv.includes('--check');
  const r = build({ check });
  if (check) {
    if (r.changed.length) { console.error(`Out of date (run node scripts/pda-build.js): ${r.changed.join(', ')}`); process.exit(1); }
    console.log('Userscripts up to date.');
  } else console.log(r.changed.length ? `Updated ${r.changed.join(', ')}. All-in-one: ${r.tools.join(', ')}.` : 'Nothing to update.');
}
