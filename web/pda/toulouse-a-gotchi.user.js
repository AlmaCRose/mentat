// ==UserScript==
// @name         Toulouse-A-Gotchi
// @namespace    toulouse-a-gotchi
// @version      1.0.6
// @description  A pocket cat for Torn. Feed, play and clean while you wait for energy, fly or sit in hospital. Your cat reacts to what you're doing in Torn (optional, your own API key); signed in to the Mentat server (any Torn player) it's the same cat on all your devices and can have playdates with other players' cats. Torn PDA and browsers (Tampermonkey, Violentmonkey, Greasemonkey, Userscripts on Safari).
// @match        https://www.torn.com/*
// @run-at       document-end
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      api.torn.com
// @connect      mentat.example.com
// @downloadURL  https://mentat.example.com/pda/toulouse-a-gotchi.user.js
// @updateURL    https://mentat.example.com/pda/toulouse-a-gotchi.meta.js
// ==/UserScript==

// Toulouse-A-Gotchi: a virtual cat that lives in a small box on Torn's pages. Feed him, play the
// laser game, brush him, turn the lights off for a nap. He never dies: neglect makes him hungry,
// scruffy, grumpy or sick, and care always brings him back. Time away counts for less the longer
// you're gone, so a long flight or a night's sleep won't wreck him.
//
// Torn status (optional): with your API key he flies with you, sits by your hospital bed, waits
// behind bars with you, nags when energy or nerve is full, cheers on chains and collects a
// souvenir from every country you land in.
// Data: your key goes only to api.torn.com, to read your own status, bars and travel
// (/user/?selections=basic,bars,travel,timestamp), at most once a minute and only while a Torn page
// is open and showing.
// The Mentat server (this script is served from it; mentat.example.com is filled in then; any Torn
// player can sign in from the cat, not only the faction's members), only once you sign in to playdates in the Friends tab: your key goes to it once so it can
// ask Torn who you are (it isn't kept there); after that a session token. It keeps your cat's save
// (so every device you sign in on has the same cat), how your cat looks, and your invites and
// playdates, and is asked about once a minute while a Torn page is showing. The update check reads
// this script's header from the same server every 6 hours. Nothing else is sent anywhere.
// Torn PDA: uses PDA's key. Browsers: the key you enter in Settings (a Minimal key is plenty;
// with a Public key he still knows travel, hospital and jail).
// It only draws its own box: it never reads, changes or clicks anything on Torn's pages.

(async () => {
  'use strict';
  if (window.top !== window.self || window.__toulouseGotchi) return;
  window.__toulouseGotchi = true;

  const VERSION = '1.0.6';
  // Dev harness only (dev/harness.html): fake clock and fake API. Ignored on torn.com.
  const DEV = location.hostname !== 'www.torn.com' && window.__TG_DEV ? window.__TG_DEV : null;
  const now = () => (DEV && DEV.now ? DEV.now() : Date.now());
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = /^[A-Za-z0-9]{16}$/.test(PDA_KEY) ? PDA_KEY : '';
  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
  /* global PDA_storage, PDA_httpGet, PDA_httpPost, GM_getValue, GM_setValue, GM_xmlhttpRequest, GM */
  const GM4 = typeof GM !== 'undefined' && GM ? GM : null;

  // ---- Storage: Torn PDA's, the script manager's, or torn.com's localStorage ----
  const store = {
    async get(k, d) {
      try {
        if (typeof PDA_storage !== 'undefined') { const v = await PDA_storage.get(`tg.${k}`, null); return v == null ? d : typeof v === 'string' ? JSON.parse(v) : v; }
        if (typeof GM_getValue === 'function') return GM_getValue(`tg.${k}`, d) ?? d;
        if (GM4 && typeof GM4.getValue === 'function') return (await GM4.getValue(`tg.${k}`, d)) ?? d;
        const v = localStorage.getItem(`tg.${k}`);
        return v === null ? d : JSON.parse(v);
      } catch (e) { return d; }
    },
    async set(k, v) {
      try {
        if (typeof PDA_storage !== 'undefined') await PDA_storage.set(`tg.${k}`, JSON.stringify(v));
        else if (typeof GM_setValue === 'function') GM_setValue(`tg.${k}`, v);
        else if (GM4 && typeof GM4.setValue === 'function') await GM4.setValue(`tg.${k}`, v);
        else localStorage.setItem(`tg.${k}`, JSON.stringify(v));
      } catch (e) { /* keep going in memory */ }
    },
  };

  // ==Art== (pixel art: one character per pixel, '.' is see-through; colours in PAL)
  const PAL = {
    i: '#ffffff', k: '#2b2630', g: '#a7acb8', G: '#c6cad3', d: '#737985', w: '#f8f6f1', W: '#dcd7cd', p: '#f2a6b6', n: '#e27590',
    e: '#7fd26f', E: '#1d2a1d', r: '#d9434b', R: '#9c2a33', y: '#f2c94c', Y: '#c99a1e', b: '#5b8def', B: '#2f5fb8',
    o: '#ee8a4a', O: '#b75f26', t: '#8a5a32', T: '#5a3a20', s: '#a9def5', v: '#a6d99c', c: '#dfe6ee', m: '#6cbf5c',
    M: '#3f8a3a', l: '#b98be0', x: '#1b1b20', z: '#ffffff', q: '#9aa0aa', Q: '#5d636e',
  };
  // Toulouse sitting, 32 × 32: the head (rows 2–17) and the body (rows 18–29) are separate, so the
  // sleeping loaf can reuse the head. Eyes, mouth and outfits are drawn on top.
  const HEAD = [
    '.......k................k.......',
    '......kgk..............kgk......',
    '......kpgk............kgpk......',
    '.....kppggkkkkkkkkkkkkggppk.....',
    '....kgGGgggggdggggdgggggGGgk....',
    '....kgGggggggdgddgdggggggGgk....',
    '...kggggggggggdggdggggggggggk...',
    '...kggggggggggggggggggggggggk...',
    '...kdggggggggggggggggggggggdk...',
    '...kggggggggggggggggggggggggk...',
    '...kdgggggggwwwnnwwwgggggggdk...',
    '...kggggggwwwwwwwwwwwwggggggk...',
    '....kgggggwwwwwwwwwwwwgggggk....',
    '.....kgggggwwwwwwwwwwgggggk.....',
    '......kgggggwwwwwwwwgggggk......',
    '.......kkkkkkwwwwwwkkkkkk.......',
  ];
  const BODY = [
    '.......kgggggwwwwwwgggggk.......',
    '......kggggggwwwwwwggggggk......',
    '.....kgggggggwwwwwwgggggggk.....',
    '.....kgdgggggwwwwwwgggggdgk.....',
    '.....kgggggggwwwwwwgggggggk.....',
    '.....kgdgggggwwwwwwgggggdgk.....',
    '....kggggggggwwwwwwggggggggk....',
    '....kggggkwwwwkwwkwwwwkggggk....',
    '....kggggkwwwwkWWkwwwwkggggk....',
    '....kggggkwkwwkWWkwwkwkggggk....',
    '....kggggkwwwwkWWkwwwwkggggk....',
    '.....kkkkkkkkkkkkkkkkkkkkkk.....',
  ];
  // Tail, drawn behind the body at x 26, from row 13. Two frames for a lazy swish.
  const TAIL = [[
    '....k.',
    '...kdk',
    '...kdk',
    '...kdk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '..kggk',
    '.kggk.',
    '.kgk..',
    '.kk...',
  ], [
    '..kk..',
    '.kddk.',
    '..kdk.',
    '..kdkk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '...kgk',
    '..kggk',
    '.kggk.',
    '.kgk..',
    '.kk...',
  ]];
  // The loaf (asleep): a wide dome behind the head, paws tucked under the chin. Built from row
  // spans with the outline added automatically, then the details painted in.
  const LOAF = (() => {
    const W = 32, H = 12;
    const spans = [[7, 24], [4, 27], [2, 29], [1, 30], [1, 30], [1, 30], [1, 30], [1, 30], [1, 30], [1, 30], [2, 29], [3, 28]];
    const g = spans.map(([a, b]) => Array.from({ length: W }, (_, x) => (x >= a && x <= b ? 'g' : '.')));
    const inside = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '.';
    const out = g.map((row, y) => row.map((c, x) => (c !== '.' && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) ? 'k' : c)));
    for (const [x, y] of [[2, 4], [3, 4], [2, 6], [3, 6], [28, 4], [29, 4], [28, 6], [29, 6]]) out[y][x] = 'd';
    for (const x0 of [10, 18]) {
      for (let x = x0 - 1; x <= x0 + 4; x++) out[7][x] = 'k';
      for (let y = 8; y <= 10; y++) { out[y][x0 - 1] = 'k'; out[y][x0 + 4] = 'k'; for (let x = x0; x < x0 + 4; x++) out[y][x] = 'w'; }
      out[10][x0 + 1] = 'k';
    }
    for (let y = 8; y <= 10; y++) for (let x = 15; x <= 16; x++) out[y][x] = 'W';
    return out.map(r => r.join(''));
  })();
  // Eyes: 5 wide, rows 6–12 (rows 6–7 are brows). Left eye at x 7, right at x 20; a missing right
  // eye is the left one mirrored.
  const EYES = {
    open: { l: ['.....', '.....', '.kkk.', 'kwEek', 'keEek', 'keEek', '.kkk.'], r: ['.....', '.....', '.kkk.', 'kwEek', 'keEek', 'keEek', '.kkk.'] },
    lookL: { l: ['.....', '.....', '.kkk.', 'kEewk', 'kEeek', 'kEeek', '.kkk.'], r: ['.....', '.....', '.kkk.', 'kEewk', 'kEeek', 'kEeek', '.kkk.'] },
    lookR: { l: ['.....', '.....', '.kkk.', 'kweEk', 'keeEk', 'keeEk', '.kkk.'], r: ['.....', '.....', '.kkk.', 'kweEk', 'keeEk', 'keeEk', '.kkk.'] },
    wide: { l: ['.....', '.....', '.kkk.', 'kwwwk', 'kwEwk', 'kwwwk', '.kkk.'] },
    blink: { l: ['.....', '.....', '.....', '.....', 'kkkkk', '.....', '.....'] },
    happy: { l: ['.....', '.....', '.....', '..k..', '.k.k.', 'k...k', '.....'] },
    shut: { l: ['.....', '.....', '.....', '.....', 'k...k', '.kkk.', '.....'] },
    half: { l: ['.....', '.....', '.....', '.....', 'kkkkk', 'keEek', '.kkk.'] },
    grumpy: { l: ['kk...', '..kkk', '.....', '.....', 'kkkkk', 'keEek', '.kkk.'] },
    sad: { l: ['...kk', 'kkk..', '.kkk.', 'kwEek', 'keEek', 'keeek', '.kkk.'] },
    heart: { l: ['.....', '.....', '.r.r.', 'rrrrr', 'rrrrr', '.rrr.', '..r..'] },
    squint: { l: ['.....', '.....', 'k....', '.kk..', '...kk', '.kk..', 'k....'] },
    yell: { l: ['k....', '.kk..', '...kk', '.....', 'kkkkk', '.kEk.', '.....'] },
  };
  // Mouths: 6 wide, from row 13 at x 13 (the nose is in the head).
  const MOUTHS = {
    w: ['k.kk.k', '.k..k.'],
    open: ['k.kk.k', '.kppk.', '..kk..'],
    frown: ['..kk..', '..kk..', '.k..k.'],
    flat: ['..kk..', '.kkkk.'],
    chompA: ['k.kk.k', '.kppk.', '..kk..'],
    chompB: ['k.kk.k', '.kkkk.'],
    yawn: ['.kkkk.', 'kppppk', 'kppppk', '.kkkk.'],
    tongue: ['..kk..', '.kkkk.', '..pp..', '..pp..'],
    o: ['..kk..', '......', '..kk..', '.k..k.', '..kk..'],
    scream: ['k.kk.k', 'kkkkkk', 'kRRRRk', 'kRppRk', 'kRppRk', '.kkkk.'],
  };
  // Outfits, in cat coordinates. Slot: hat, neck or face. lv: the level that unlocks it; flights:
  // the flights together that unlock it.
  const OUTFITS = [
    { id: 'bell', slot: 'neck', name: 'Bell collar', lv: 2, x: 8, y: 17, rows: ['rrrrrrrrrrrrrrrr', '.......yy.......', '.......YY.......'] },
    { id: 'bow', slot: 'hat', name: 'Bow', lv: 3, x: 20, y: 3, rows: ['rr.rr', 'rrRrr', 'rr.rr'] },
    { id: 'party', slot: 'hat', name: 'Party hat', lv: 4, x: 12, y: -3, rows: ['...zz...', '...rr...', '..ryyr..', '..yrry..', '.rryyrr.', '.yyrryy.', 'rrryyrrr', 'kkkkkkkk'] },
    { id: 'scarf', slot: 'neck', name: 'Scarf', lv: 5, x: 7, y: 16, rows: ['..bbbbbbbbbbbbbb..', 'bbbbbbbbbbbbbbbbbb', '.BBBBBBBBBBBBBBBB.', '............bbb...', '............bBb...', '............bbb...', '............BBB...'] },
    { id: 'shades', slot: 'face', name: 'Shades', lv: 6, x: 6, y: 9, rows: ['xxxxxxxxxxxxxxxxxxxx', '.xzxxxx......xzxxxx.', '..xxxx........xxxx..'] },
    { id: 'flower', slot: 'hat', name: 'Flower crown', lv: 7, x: 8, y: 3, rows: ['.p.....y.....l..', 'pyp...yry...lyl.', 'mpmmmmmymmmmmlmm', '.m.m.m.m.m.m.m..'] },
    { id: 'pilot', slot: 'hat', name: 'Pilot cap', flights: 10, x: 5, y: 2, rows: ['.......tttttttt.......', '.....tttttttttttt.....', '....tttttttttttttt....', '...ttttttttttttttttt..', '..tQQQQttttttttQQQQt..', '..QssQQQQQQQQQQQssQ...', '...QQ..........QQ.....'] },
    { id: 'tophat', slot: 'hat', name: 'Top hat', lv: 9, x: 10, y: -3, rows: ['..xxxxxxxx..', '..xQxxxxxx..', '..xQxxxxxx..', '..xxxxxxxx..', '..rrrrrrrr..', '..xxxxxxxx..', 'xxxxxxxxxxxx'] },
    { id: 'bandana', slot: 'neck', name: 'Bandana', lv: 11, x: 8, y: 17, rows: ['rrrrrrrrrrrrrrrr', '.rrrzrrrrrrzrrr.', '..rrrrrrrrrrrr..', '....rrrzrrrr....', '......rrrr......'] },
    { id: 'crown', slot: 'hat', name: 'Crown', lv: 13, x: 11, y: 1, rows: ['y...yy...y', 'yy.yyyy.yy', 'yyyyyyyyyy', 'yYryYYyrYy', 'YYYYYYYYYY'] },
  ];
  const OVER = {
    bandage: { x: 5, y: 5, rows: ['................r.....', 'zzzzzzzzzzzzzzzrrrzzzz', 'WzzzzzzzzzzzzzzzrzzzzW'] },
    plaster: { x: 5, y: 13, rows: ['ccc', 'ccc'] },
    pillow: { x: 7, y: 15, rows: ['bb..............bb', 'bbb............bbb', '.bbbbbbbbbbbbbbbb.', '..BBBBBBBBBBBBBB..'] },
    thermo: { x: 18, y: 14, rows: ['Wzzzzr'] },
    sweat: { x: 28, y: 5, rows: ['.b.', 'bsb', 'bbb', '.b.'] },
    flag: { x: 32, y: 6, rows: ['Trrrrrr', 'Trrrrr.', 'Trrrr..', 'Trr....', 'T......', 'T......', 'T......', 'T......', 'T......', 'T......', 'T......', 'T......', 'T......', 'T......'] },
  };
  const PROP = {
    hairball: ['..kk..', '.kGgk.', 'kgGgdk', 'kgdgGk', '.kkkk.'],
    bowlFull: ['..t.Tt.t..', '.kttTttTk.', 'kbbbbbbbbk', '.kBBBBBBk.', '..kkkkkk..'],
    bowl: ['..........', '.k......k.', 'kbbbbbbbbk', '.kBBBBBBk.', '..kkkkkk..'],
    fish: ['.kkkk..kk', 'kozooookk', 'kooooook.', '.kkkk..kk'],
    heart: ['.r.r.', 'rrrrr', '.rrr.', '..r..'],
    spark: ['.z.', 'zyz', '.z.'],
    z: ['zzzzz', '...z.', '..z..', '.z...', 'zzzzz'],
    zs: ['zzzz', '..z.', '.z..', 'zzzz'],
    pill: ['.rzz.', 'rrzzz', '.rzz.'],
    dot: ['.r.', 'rrr', '.r.'],
    cloud: ['...zzzz.....', '.zzzzzzzzz..', 'zzzzzzzzzzzz', '.cccccccccc.'],
    plane: ['.......z.', 'zzzzzzzzz', '...zz....', '....z....'],
    dumbbell: ['qq.....qq', 'qqQQQQQqq', 'qq.....qq'],
    mask: ['xxxxxxxx', 'xzzxxzzx', '.xxxxxx.'],
    cross: ['..rr..', '..rr..', 'rrrrrr', 'rrrrrr', '..rr..', '..rr..'],
    paw: ['.W.W.', 'W.W.W', '.WWW.', '.WWW.'],
    note: ['..ll', '..lk', '..l.', 'lll.', 'll..'],
    note2: ['.bbbb', '.b..b', '.b..b', 'bb.bb', 'bb.bb'],
    flyA: ['ll.ll', 'lykyl', '.lkl.', '..k..'],
    flyB: ['.l.l.', '.ykl.', '..k..', '.....'],
  };
  // One souvenir per country (8 × 8), collected the first time you land there together.
  const COUNTRIES = ['Mexico', 'Cayman Islands', 'Canada', 'Hawaii', 'United Kingdom', 'Argentina', 'Switzerland', 'Japan', 'China', 'UAE', 'South Africa'];
  // Each country's souvenirs: its own Torn flower, then its plushies (the user's request,
  // 2026-12-18), as sold in its General Store; shown with Torn's own item pictures.
  const SOUVENIR_ITEMS = {
    'Mexico': [[260, 'Dahlia'], [258, 'Jaguar Plushie']],
    'Cayman Islands': [[617, 'Banana Orchid'], [618, 'Stingray Plushie']],
    'Canada': [[263, 'Crocus'], [261, 'Wolverine Plushie']],
    'Hawaii': [[264, 'Orchid']],
    'United Kingdom': [[267, 'Heather'], [266, 'Nessie Plushie'], [268, 'Red Fox Plushie']],
    'Argentina': [[271, 'Ceibo Flower'], [269, 'Monkey Plushie']],
    'Switzerland': [[272, 'Edelweiss'], [273, 'Chamois Plushie']],
    'Japan': [[277, 'Cherry Blossom']],
    'China': [[276, 'Peony'], [274, 'Panda Plushie']],
    'UAE': [[385, 'Tribulus Omanense'], [384, 'Camel Plushie']],
    'South Africa': [[282, 'African Violet'], [281, 'Lion Plushie']],
  };
  const itemImg = id => `https://www.torn.com/images/items/${Number(id)}/large.png`;
  const SOUVENIR = {
    'Mexico': { name: 'Cactus', wall: '#f6dcae', rows: ['...mm...', '.m.mM.m.', '.mmmMmm.', '...mM...', '...mM...', '.oooooo.', '..oOOo..', '..oooo..'] },
    'Cayman Islands': { name: 'Seashell', wall: '#c4ebf0', rows: ['...pp...', '..pzpp..', '.pzpzpp.', 'pzpzpzpp', 'pzpzpzpp', '.pppppp.', '..pnnp..', '........'] },
    'Canada': { name: 'Maple leaf', wall: '#f5dede', rows: ['...r....', '.r.rr.r.', '.rrrrrr.', 'rrrrrrrr', '.rrrrrr.', '..rrrr..', '...rT...', '...T....'] },
    'Hawaii': { name: 'Hibiscus', wall: '#ffdcc6', rows: ['.rr..rr.', 'rrrrrrrr', 'rrrRRrrr', '.rRyyRr.', '.rRyyRr.', 'rrrRRrrr', 'rrrrrrrr', '.rr..rr.'] },
    'United Kingdom': { name: 'Teacup', wall: '#dbe1f1', rows: ['..s.s...', '...s....', 'zzzzzz..', 'zbbbbzzz', 'zbzzbz.z', 'zzzzzzzz', '.zzzz...', 'WWWWWWW.'] },
    'Argentina': { name: 'Football', wall: '#d8ecf8', rows: ['..xxxx..', '.xzzzzx.', 'xzxxzzzx', 'xxxxzxzx', 'xzzzxxxx', 'xzxzzzzx', '.xzzzxx.', '..xxxx..'] },
    'Switzerland': { name: 'Cheese', wall: '#f3f0ee', rows: ['......y.', '....yyy.', '..yyYyy.', 'yyyyyyyy', 'yYyyyyYy', 'yyyyYyyy', 'yyYyyyyy', 'YYYYYYYY'] },
    'Japan': { name: 'Sushi', wall: '#f8e2e8', rows: ['........', '..oooo..', '.ozozozo', 'ooooooo.', '.xxxxxxx', 'zzxzzzzz', 'zzxzzzzz', '.zzzzzz.'] },
    'China': { name: 'Lantern', wall: '#f7d8cc', rows: ['...yy...', '..yyyy..', '.rrrrrr.', 'rrRrrRrr', 'rrRrrRrr', '.rrrrrr.', '..yyyy..', '...yy...'] },
    'UAE': { name: 'Palm tree', wall: '#f5e5c2', rows: ['.mm..mm.', 'mmmmmmmm', 'm..tt..m', '...tt...', '...tt...', '...Tt...', '...tt...', '.oooooo.'] },
    'South Africa': { name: 'Diamond', wall: '#e5efd2', rows: ['........', '.bbbbbb.', 'bszssbsb', 'bbbbbbbb', '.bsbbsb.', '..bbbb..', '...bb...', '........'] },
  };
  // Coats: the fur colours swapped in for g (fur), G (highlight), d (stripes); k optionally darker.
  const COATS = {
    // stripes: bold tabby stripes. w/W/n/p: muzzle, chest, nose and inner ears (the black cat has no white).
    grey: { name: 'Grey', g: '#a7acb8', G: '#c6cad3', d: '#737985', eyes: 'green' },
    tabby: { name: 'Tabby', g: '#a57f58', G: '#c19d78', d: '#4f3825', eyes: 'green', stripes: true },
    ginger: { name: 'Ginger', g: '#e39a55', G: '#f2bb82', d: '#b05f24', eyes: 'amber', stripes: true },
    black: { name: 'Black', g: '#2d2c33', G: '#3f3e47', d: '#24232a', k: '#0b0a0d', w: '#33323a', W: '#27262c', n: '#5a4049', p: '#7a5260', mouth: '#6a6475', eyes: 'yellow' },
    tuxedo: { name: 'Tuxedo', g: '#3b3a42', G: '#55545e', d: '#2c2b32', k: '#111014', eyes: 'yellow' },
    white: { name: 'White', g: '#efece6', G: '#ffffff', d: '#d8d2c8', eyes: 'blue' },
    blue: { name: 'Blue', g: '#8392a8', G: '#a2aec0', d: '#68768b', eyes: 'copper' },
    cream: { name: 'Cream', g: '#ecd2a6', G: '#f7e5c6', d: '#cda46c', eyes: 'blue' },
    silver: { name: 'Silver', g: '#d3d6dc', G: '#eceef1', d: '#5f646e', eyes: 'green', stripes: true },
  };
  // During a chain (the user's request, 2026-12-18): the tail comes up from behind him and coils
  // twice round the flag's pole, the pole showing between the coils. A 3-pixel brush along a path,
  // the outline added; drawn at cat x 26, y 10 (cat coordinates 26–37 × 10–28).
  const TAIL_FLAG = (() => {
    const X0 = 26, Y0 = 10, W = 12, H = 19;
    const g = Array.from({ length: H }, () => Array(W).fill('.'));
    const dot = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const gx = x + dx - X0, gy = y + dy - Y0; if (gx >= 0 && gx < W && gy >= 0 && gy < H) g[gy][gx] = 'g'; } };
    const path = [[28, 26], [29, 22], [29, 18], [30, 14], [31, 11], [33, 11], [35, 12], [35, 16], [34, 17], [32, 17], [30, 18]];
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i];
      const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
      for (let s = 0; s <= n; s++) dot(Math.round(ax + (bx - ax) * s / n), Math.round(ay + (by - ay) * s / n));
    }
    const inside = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '.';
    const o = g.map((row, y) => row.map((c, x) => (c !== '.' && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) ? 'k' : c)));
    for (const [x, y] of [[30, 18], [31, 18], [31, 17]]) if (o[y - Y0] && o[y - Y0][x - X0] === 'g') o[y - Y0][x - X0] = 'd'; // tip
    return o.map(r => r.join(''));
  })();
  // Tabby versions of the sprites: some fur pixels turned to stripes (only where there's fur).
  const striped = (rows, y0, on) => rows.map((r, i) => r.replace(/g/g, (ch, x) => (on(x, i + y0) ? 'd' : 'g')));
  const sides = (x, a, b) => (x >= a && x <= b) || (x >= 31 - b && x <= 31 - a);
  const TABBY = {
    head: striped(HEAD, 2, (x, y) => ((y === 10 || y === 12) && sides(x, 4, 6)) || (y >= 6 && y <= 8 && (x === 9 || x === 11 || x === 20 || x === 22)) || (y === 15 && sides(x, 7, 8))),
    body: striped(BODY, 18, (x, y) => ((y === 19 || y === 21 || y === 23) && sides(x, 6, 9)) || ((y === 25 || y === 27) && sides(x, 5, 7)) || (y === 18 && sides(x, 9, 10))),
    loaf: striped(LOAF, 18, (x, y) => (y % 2 === 0 && y >= 20 && y <= 26 && sides(x, 2, 5)) || (y === 19 && sides(x, 6, 8))),
    tail: TAIL.map(t => striped(t, 13, (x, y) => y % 3 === 0)),
    tailFlag: striped(TAIL_FLAG, 10, (x, y) => (y > 18 ? y % 3 === 0 : x % 3 === 0)),
  };
  const PLAIN = { head: HEAD, body: BODY, loaf: LOAF, tail: TAIL, tailFlag: TAIL_FLAG };
  // Flying (the user's request, 2026-12-18): his face looking at you, on a Torn item for a body
  // (S.flyBody, picked in the Wardrobe), four little legs paddling, the tail behind, a trail. The
  // head, legs and tail take his coat; the item bodies (20 × 14) keep their own colours.
  // i is an eye's white (never recoloured).
  const FLY_HEAD = [
    '..k........k..',
    '.kpk......kpk.',
    '.kppkkkkkkppk.',
    'kggggggggggggk',
    'kggggggggggggk',
    'kggieggggieggk',
    'kggeEggggeEggk',
    'kgwwwwnnwwwwgk',
    'kgwwkwkkwkwwgk',
    '.kgwwwwwwwwgk.',
    '..kkkkkkkkkk..',
  ];
  const FLY_HEAD_TABBY = striped(FLY_HEAD, 0, (x, y) => (y === 3 && (x === 4 || x === 6 || x === 7 || x === 9)) || (y === 4 && (x === 5 || x === 8)) || ((y === 5 || y === 7) && (x === 1 || x === 12)));
  const FLY_LEG = ['kgk', 'kgk', 'kwk', '.k.'];
  const FLY_TAIL = [['kk....', 'kdk...', '.kgkk.', '..kggk'], ['..kggk', '.kgkk.', 'kdk...', 'kk....']];
  const FLY_BODY_NAMES = [['xanax', 'Xanax'], ['vicodin', 'Vicodin'], ['can', 'Can of Taurine Elite'], ['blood', 'Blood Bag'], ['firstaid', 'First Aid Kit'], ['donator', 'Donator Pack'], ['suitcase', 'Suitcase'], ['fur', 'Just fur']];
  const FLY_BODIES = (() => {
    const W = 20, H = 14;
    const grid = () => Array.from({ length: H }, () => Array(W).fill('.'));
    const box = (g, x0, y0, x1, y1, ch, round = true) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (round && (x === x0 || x === x1) && (y === y0 || y === y1)) continue; g[y][x] = ch; } };
    const outline = g => { const inside = (x, y) => y >= 0 && y < H && x >= 0 && x < W && g[y][x] !== '.'; return g.map((r, y) => r.map((c, x) => (c !== '.' && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) ? 'k' : c))); };
    const set = (g, pts, ch) => { for (const [x, y] of pts) if (g[y] && g[y][x] !== undefined && g[y][x] !== '.' && g[y][x] !== 'k') g[y][x] = ch; };
    const rect = (x0, y0, x1, y1) => { const p = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) p.push([x, y]); return p; };
    const out = {};
    // A pill lying on its side: rounded ends (capsule), rows y0..y1.
    const capsule = (g, y0, y1, ch) => { const r = (y1 - y0) / 2, cy = (y0 + y1) / 2; for (let y = y0; y <= y1; y++) for (let x = 0; x < W; x++) { const dx = x < r ? r - x : x > W - 1 - r ? x - (W - 1 - r) : 0; if (dx * dx + (y - cy) ** 2 <= r * r + 0.6) g[y][x] = ch; } };
    // Torn's Xanax: a long white bar, scored into segments, X A N A X pressed into it.
    { let g = grid(); capsule(g, 3, 11, 'z'); g = outline(g); set(g, rect(1, 10, 18, 10), 'c'); for (const x of [5, 9, 13]) set(g, rect(x, 4, x, 10), 'c');
      set(g, [[2, 6], [4, 6], [3, 7], [2, 8], [4, 8], [7, 6], [6, 7], [8, 7], [6, 8], [7, 8], [8, 8], [10, 6], [10, 7], [10, 8], [11, 7], [12, 6], [12, 7], [12, 8]], 'q'); out.xanax = g; }
    // Torn's Vicodin: a plump white oval, VICODIN pressed into it.
    { let g = grid(); capsule(g, 1, 12, 'z'); g = outline(g); set(g, rect(2, 11, 17, 11), 'c'); set(g, rect(3, 3, 9, 3), 'c');
      set(g, [[3, 6], [5, 6], [3, 7], [5, 7], [4, 8], [7, 6], [7, 7], [7, 8], [9, 6], [10, 6], [9, 7], [9, 8], [10, 8], [12, 6], [13, 6], [12, 7], [13, 7], [12, 8], [13, 8]], 'q'); out.vicodin = g; }
    // Torn's Can of Taurine Elite, lying down: silver and white with the red emblem and lettering.
    { let g = grid(); box(g, 0, 1, 19, 12, 'c'); g = outline(g); set(g, rect(1, 2, 2, 11), 'q'); set(g, rect(17, 2, 18, 11), 'q'); set(g, [...rect(1, 2, 1, 11), ...rect(18, 2, 18, 11)], 'Q');
      set(g, rect(3, 2, 16, 3), 'z'); set(g, [[5, 4], [9, 4], [5, 5], [6, 5], [7, 5], [8, 5], [9, 5], [6, 6], [7, 6], [8, 6], [7, 7], [7, 8]], 'r'); set(g, [[4, 10], [5, 10], [7, 10], [8, 10], [9, 10], [11, 10], [12, 10]], 'r'); set(g, rect(3, 11, 16, 11), 'q');
      out.can = g; }
    // Torn's Blood Bag: a red bag in clear plastic, a white A+ label, the tube looped above.
    { let g = grid(); box(g, 1, 3, 15, 13, 'r'); g = outline(g);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === 'r' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => (g[y + dy] || [])[x + dx] === 'k')) g[y][x] = 'c';
      set(g, rect(2, 10, 14, 12), 'R'); set(g, rect(4, 4, 11, 10), 'z');
      set(g, [[5, 5], [4, 6], [6, 6], [4, 7], [5, 7], [6, 7], [4, 8], [6, 8], [4, 9], [6, 9], [9, 6], [8, 7], [9, 7], [10, 7], [9, 8]], 'x');
      for (const [x, y] of [[14, 2], [15, 1], [16, 0], [17, 0], [18, 1], [18, 2], [17, 3], [16, 2]]) g[y][x] = 'q';
      out.blood = g; }
    // Torn's First Aid Kit: a soft blue zip-up bag with a carry handle and a pale cross.
    { let g = grid(); box(g, 0, 3, 19, 13, 'b'); g[3][1] = '.'; g[3][18] = '.'; g[4][0] = '.'; g[4][19] = '.'; g = outline(g);
      set(g, rect(1, 5, 18, 5), 'B'); set(g, rect(1, 12, 18, 12), 'B'); set(g, [...rect(8, 6, 9, 11), ...rect(5, 8, 12, 9)], 'c');
      for (const [x, y] of [[6, 1], [7, 0], [8, 0], [9, 0], [10, 0], [11, 0], [12, 1], [6, 2], [12, 2]]) g[y][x] = 'B';
      out.firstaid = g; }
    // Torn's Donator Pack: a wooden crate, planks and dark bands, the gold star on the front.
    { let g = grid(); box(g, 0, 1, 19, 13, 't', false); g = outline(g); for (const y of [4, 9]) set(g, rect(1, y, 18, y), 'T'); set(g, [...rect(2, 2, 3, 12), ...rect(16, 2, 17, 12)], 'T'); set(g, [[2, 2], [3, 12], [16, 2], [17, 12]], 'Q');
      set(g, [[9, 5], [8, 6], [9, 6], [10, 6], [6, 7], [7, 7], [8, 7], [9, 7], [10, 7], [11, 7], [12, 7], [7, 8], [8, 8], [9, 8], [10, 8], [11, 8], [8, 9], [10, 9], [7, 10], [11, 10]], 'y'); out.donator = g; }
    // Torn's Suitcase: a silver hard-shell case, ribbed, with the telescopic handle pulled up.
    { let g = grid(); box(g, 0, 3, 19, 13, 'c'); g = outline(g);
      set(g, rect(1, 4, 18, 4), 'z'); for (const x of [4, 8, 12, 16]) set(g, rect(x, 5, x, 11), 'q'); set(g, rect(1, 12, 18, 12), 'q');
      for (const [x, y] of [[5, 0], [6, 0], [7, 0], [8, 0], [9, 0], [5, 1], [9, 1], [5, 2], [9, 2]]) g[y][x] = 'Q';
      out.suitcase = g; }
    { let g = grid(); box(g, 0, 0, 19, 13, 'g'); g = outline(g); for (const x of [4, 8, 12, 16]) set(g, [[x, 2], [x, 3], [x + 1, 2]], 'd'); set(g, rect(3, 10, 16, 12), 'w'); out.fur = g; }
    for (const k of Object.keys(out)) out[k] = out[k].map(r => r.join(''));
    return out;
  })();
  // A front paw lifted (licking, washing): the left leg leaves the floor, the paw and forearm come up.
  const PAW_UP = ['.kkkk.', 'kwwwwk', 'kwwwwk', 'kwkwkk', '.kkkk.'];
  const ARM = ['kwwk', 'kwwk', 'kwwk', 'kwwk'];
  const liftCache = new Map();
  const lifted = body => {
    if (!liftCache.has(body)) liftCache.set(body, body.map((r, i) => (i >= 7 && i <= 10 ? r.slice(0, 10) + 'WWWWW' + r.slice(15) : r)));
    return liftCache.get(body);
  };

  const EYE_COLS = { green: '#7fd26f', yellow: '#f2d04c', amber: '#f0a23c', copper: '#d9733a', blue: '#6fb8f2', odd: '' };
  // ==/Art==

  function spr(ctx, rows, x, y, flip = false, pal = PAL) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[flip ? row.length - 1 - c : c];
        if (ch === '.' || ch === ' ') continue;
        ctx.fillStyle = pal[ch];
        ctx.fillRect(x + c, y + r, 1, 1);
      }
    }
  }
  const outfit = id => OUTFITS.find(o => o.id === id);
  // The flying cat at x, y (the body's top left): tail, legs paddling, the body, his face.
  function drawFlyer(ctx, x, y, L, t, kind = 'xanax') {
    const P = catPal(L.coat, L.eyeCol);
    const f = Math.floor(t / 170) % 2;
    const tabby = !!(COATS[L.coat] || COATS.grey).stripes;
    spr(ctx, FLY_TAIL[f], x - 5, y + 4, false, P);
    [1, 5, 12, 16].forEach((lx, i) => spr(ctx, FLY_LEG, x + lx + ((i % 2) === f ? 1 : 0), y + 12, false, P));
    const body = FLY_BODIES[kind === 'cash' ? 'donator' : kind] || FLY_BODIES.xanax;
    spr(ctx, body, x, y, false, kind === 'fur' ? P : PAL);
    const hx = x + 14, hy = y + 4;
    spr(ctx, tabby ? FLY_HEAD_TABBY : FLY_HEAD, hx, hy, false, P);
    if (L.eyes === 'blink' || L.eyes === 'shut' || L.eyes === 'happy' || L.eyes === 'yell') {
      for (const ex of [3, 9]) { ctx.fillStyle = P.g; ctx.fillRect(hx + ex, hy + 5, 2, 2); ctx.fillStyle = P.k; ctx.fillRect(hx + ex, hy + (L.eyes === 'happy' ? 5 : 6), 2, 1); }
    }
    // The chain scream: mouth wide open.
    if (L.mouth === 'scream') spr(ctx, ['kkkk', 'kRRk', 'kRpk', '.kk.'], hx + 5, hy + 7, false, P);
  }
  // Flight trails, picked in the Wardrobe (S.trail): ribbons that wave behind, or things that
  // stream off behind. x0: where the trail meets the cat; y0: its top; 6 rows.
  const TRAILS = [['rainbow', 'Rainbow'], ['egg', 'My egg colour'], ['custom', 'Any colour'], ['sparkles', 'Sparkles'], ['hearts', 'Hearts'], ['stars', 'Stars'], ['fire', 'Fire'], ['bubbles', 'Bubbles'], ['none', 'None']];
  const RAINBOW = ['#e8414b', '#f39a33', '#f4d23c', '#5cc85a', '#3f8fe0', '#8b5ad6'];
  const TRAIL_SPR = {
    sparkles: [['.z.', 'zyz', '.z.'], ['z.z', '.y.', 'z.z']],
    hearts: [['r.r', 'rrr', '.r.'], ['p.p', 'ppp', '.p.']],
    stars: [['..y..', 'yyyyy', '.yyy.', '.y.y.'], ['..z..', 'zzyzz', '.zyz.', '.z.z.']],
    bubbles: [['.bb.', 'bz.b', 'b..b', '.bb.'], ['.bb.', 'b.zb', 'b..b', '.bb.']],
  };
  function ribbon(base) {
    return [mix(base, '#ffffff', 0.55), mix(base, '#ffffff', 0.3), base, base, mix(base, '#000000', 0.2), mix(base, '#000000', 0.38)];
  }
  function drawTrail(c, t, x0, y0, style, custom, shell) {
    if (!style || style === 'none') return;
    const wave = x => Math.round(Math.sin(t / 160 - (x0 - x) / 5) * 1.3);
    if (style === 'rainbow' || style === 'egg' || style === 'custom') {
      const cols = style === 'rainbow' ? RAINBOW : ribbon(style === 'egg' ? shell : custom || '#e86fa8');
      // 8 rows (about 30% taller than before; the user, 2026-12-18): the colours stretched over them.
      for (let x = 0; x <= x0; x++) { const oy = wave(x); for (let r = 0; r < 8; r++) { c.fillStyle = cols[Math.floor(r * cols.length / 8)]; c.fillRect(x, y0 + r + oy, 1, 1); } }
      return;
    }
    if (style === 'fire') {
      const fr = Math.floor(t / 90);
      for (let x = x0; x >= Math.max(0, x0 - 36); x--) {
        const d = x0 - x;
        const flick = Math.abs(Math.sin(x * 12.9898 + fr * 78.233)) * 2;
        const h = Math.max(0, Math.round(8 - d / 4.5 + flick - 1));
        if (!h) continue;
        const top = y0 + Math.round((8 - h) / 2) + wave(x);
        for (let r = 0; r < h; r++) {
          const core = r > 0 && r < h - 1 && d < 14;
          c.fillStyle = d < 5 ? (core ? '#fff3b0' : '#f4d23c') : d < 13 ? (core ? '#f4d23c' : '#f39a33') : d < 21 ? '#e8614b' : '#9c2a33';
          c.fillRect(x, top + r, 1, 1);
        }
      }
      return;
    }
    const sp = TRAIL_SPR[style];
    if (!sp) return;
    for (let i = 0; i < 9; i++) {
      const age = ((t / 1000) * 0.9 + i / 9) % 1;
      if (age > 0.9 && i % 2) continue;
      const x = Math.round(x0 - 2 - age * (x0 + 6));
      const y = y0 + 2 + Math.round(Math.sin(i * 2.3 + age * 5) * 5);
      spr(c, sp[(i + Math.floor(t / 260)) % 2], x, y);
    }
  }
  // The cat's palette for a coat and eye colour (odd eyes: blue left, yellow right).
  const palCache = {};
  function catPal(coat, eye, right = false) {
    const k = `${coat}|${eye}|${right}`;
    if (palCache[k]) return palCache[k];
    const c = COATS[coat] || COATS.grey;
    const e = eye === 'odd' ? (right ? EYE_COLS.yellow : EYE_COLS.blue) : EYE_COLS[eye] || EYE_COLS.green;
    const pal = Object.assign({}, PAL, { g: c.g, G: c.G, d: c.d, e });
    for (const ch of ['k', 'w', 'W', 'n', 'p']) if (c[ch]) pal[ch] = c[ch];
    pal.eye = Object.assign({}, pal, { w: PAL.w, W: PAL.W });
    pal.mouth = c.mouth ? Object.assign({}, pal, { k: c.mouth }) : pal;
    return (palCache[k] = pal);
  }

  // L: { pose: 'sit'|'loaf', eyes, mouth, blush, sick, tail, outfit: { hat, neck, face }, over: { bandage, pillow, thermo, sweat, flag } }
  function drawCat(ctx, x, y, L) {
    const dy = L.pose === 'loaf' ? 7 : 0;
    const o = L.outfit || {};
    const ov = L.over || {};
    const P = catPal(L.coat, L.eyeCol), P2 = catPal(L.coat, L.eyeCol, true);
    const put = (rows, px, py, flip = false, pal = P) => spr(ctx, rows, px, py, flip, pal);
    if (ov.flag) put(OVER.flag.rows, x + OVER.flag.x, y + OVER.flag.y);
    const A = (COATS[L.coat] || COATS.grey).stripes ? TABBY : PLAIN;
    if (L.pose === 'loaf') put(A.loaf, x, y + 18);
    else {
      if (ov.flag) put(A.tailFlag, x + 26, y + 10); // holding the chain flag
      else put(A.tail[L.tail || 0], x + 26, y + 13);
      put(L.paw ? lifted(A.body) : A.body, x, y + 18);
    }
    put(A.head, x, y + 2 + dy);
    const neck = o.neck && outfit(o.neck);
    if (neck && !ov.pillow) put(neck.rows, x + neck.x, y + neck.y + dy);
    if (ov.pillow) put(OVER.pillow.rows, x + OVER.pillow.x, y + OVER.pillow.y + dy);
    const E = EYES[L.eyes] || EYES.open;
    put(E.l, x + 7, y + 6 + dy, false, P.eye);
    put(E.r || E.l, x + 20, y + 6 + dy, !E.r, P2.eye);
    put(MOUTHS[L.mouth] || MOUTHS.w, x + 13, y + 13 + dy, false, P.mouth);
    if (L.blush || L.sick) {
      ctx.fillStyle = L.sick ? PAL.v : PAL.p;
      ctx.fillRect(x + 5, y + 13 + dy, 2, 1);
      ctx.fillRect(x + 25, y + 13 + dy, 2, 1);
    }
    const face = o.face && outfit(o.face);
    if (face) put(face.rows, x + face.x, y + face.y + dy);
    if (L.paw && L.pose !== 'loaf') {
      for (let ay = L.paw.y + 4; ay <= 21; ay += 4) put(ARM, x + L.paw.x + 1, y + ay);
      put(PAW_UP, x + L.paw.x, y + L.paw.y);
    }
    if (ov.bandage) { put(OVER.bandage.rows, x + OVER.bandage.x, y + OVER.bandage.y + dy); put(OVER.plaster.rows, x + OVER.plaster.x, y + OVER.plaster.y + dy); }
    const hat = o.hat && outfit(o.hat);
    if (hat && !ov.bandage) put(hat.rows, x + hat.x, y + hat.y + dy);
    if (ov.thermo) put(OVER.thermo.rows, x + OVER.thermo.x, y + OVER.thermo.y + dy);
    if (ov.sweat) put(OVER.sweat.rows, x + OVER.sweat.x, y + OVER.sweat.y + dy);
  }


  // ---- The cat: state and time ----
  const MAX_CATCHUP = 14 * DAY;
  const FLOOR = 5;
  const SLOTS = [2, 9, 50, 56];
  const clamp = (v, a = FLOOR, b = 100) => Math.max(a, Math.min(b, v));
  const xpFor = lv => 20 * lv * (lv - 1);
  const NAME_MAX = 16;
  const cleanName = v => String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  const petName = s => (s && s.name) || 'Toulouse';
  function newCat() {
    const t = now();
    return {
      v: 1, born: t, simAt: t, seenAt: t, name: 'Toulouse', named: false,
      food: 80, fun: 80, clean: 90, rest: 85, hairballs: [], asleep: false, lightsOff: false, sick: false, neglect: 0,
      coat: 'grey', eyeCol: 'green', xp: 0, level: 1, treats: 3, treatAt: t, outfit: { hat: '', neck: '', face: '' }, souvenirs: {},
      count: { fed: 0, treats: 0, games: 0, wins: 0, cleans: 0, pets: 0, meds: 0, flights: 0, hosp: 0, jail: 0, playdates: 0 }, edit: t, visits: {}, pals: {}, items: {},
      petAt: 0, petXpAt: 0, dayBonus: '', seed: (Math.random() * 4294967296) >>> 0,
      torn: null, tripSeen: '', eFull: false, nFull: false,
    };
  }
  // Deterministic per-minute randomness, so two tabs catching up the same minutes agree.
  function rnd(seed, n) {
    let x = (seed ^ Math.imul(n | 0, 0x9E3779B1)) >>> 0;
    x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }
  function tornKind(s, t) {
    const T = s.torn;
    if (!T) return '';
    if ((T.kind === 'hospital' || T.kind === 'jail') && T.until && t > T.until) return '';
    if (T.kind === 'flying' && T.until && t > T.until + MIN) return '';
    return T.kind;
  }
  // Rates per hour. Losses count in full while a Torn page is open, then for less the longer
  // you've been away (35% after 2 hours, 12% after 12). Nothing drops below FLOOR.
  function simulate(s, t1) {
    let t = s.simAt;
    if (!(t1 > t)) return;
    if (t1 - t > MAX_CATCHUP) t = t1 - MAX_CATCHUP;
    while (t < t1) {
      const edge = Math.floor(t / MIN) * MIN + MIN;
      const end = Math.min(t1, edge);
      const h = (end - t) / HOUR;
      const away = t - s.seenAt;
      const mul = away < 2 * HOUR ? 1 : away < 12 * HOUR ? 0.35 : 0.12;
      const tk = tornKind(s, t);
      let food = s.asleep ? -3 : -6, fun = s.asleep ? -1.5 : -5, clean = s.asleep ? -1 : -3;
      let rest = s.asleep ? (s.lightsOff ? 22 : 12) : -4;
      clean -= 1.5 * s.hairballs.length;
      if (s.sick) { food *= 1.3; fun *= 1.5; rest = rest > 0 ? rest * 0.6 : rest * 1.4; }
      if (tk === 'flying') { food *= 0.5; fun *= 0.5; clean *= 0.5; if (!s.asleep) rest = 3; }
      if (tk === 'hospital') fun *= 0.5;
      s.food = clamp(s.food + food * mul * h);
      s.fun = clamp(s.fun + fun * mul * h);
      s.clean = clamp(s.clean + clean * mul * h);
      s.rest = clamp(s.rest + (rest > 0 ? rest : rest * mul) * h);
      if (end === edge) {
        const n = end / MIN;
        if (!s.asleep && tk !== 'flying' && s.hairballs.length < SLOTS.length && rnd(s.seed, n) < mul / 240) {
          const free = SLOTS.map((_, i) => i).filter(i => !s.hairballs.includes(i));
          s.hairballs.push(free[Math.floor(rnd(s.seed ^ 0x5bd1e995, n) * free.length)]);
        }
        if (s.treats < 3 && end - s.treatAt >= 2 * HOUR) { s.treats++; s.treatAt += 2 * HOUR; }
        if (s.treats >= 3) s.treatAt = end;
        const bad = s.food < 20 || s.clean < 20 || s.fun < 12 || s.hairballs.length >= 3;
        s.neglect = bad ? s.neglect + 1 : Math.max(0, s.neglect - 2);
        if (!s.sick && s.neglect >= 90 && rnd(s.seed ^ 0x27d4eb2f, n) < 0.02) s.sick = true;
        if (!s.asleep && s.rest < 12) s.asleep = true;
        if (s.asleep && (s.rest >= 99.5 || (!s.lightsOff && s.rest >= 85))) s.asleep = false;
      }
      t = end;
    }
    s.simAt = t1;
  }
  function mood(s) {
    if (s.asleep) return 'sleep';
    if (s.sick) return 'sick';
    if (s.food < 25) return 'hungry';
    if (s.clean < 25 || s.hairballs.length >= 3) return 'scruffy';
    if (s.fun < 25) return 'grumpy';
    if (s.rest < 25) return 'sleepy';
    if ((s.food + s.fun + s.clean + s.rest) / 4 > 72) return 'happy';
    return 'ok';
  }
  const needsCare = s => ['sick', 'hungry', 'scruffy', 'grumpy'].includes(mood(s)) || s.hairballs.length >= 2;
  function addXp(s, n) {
    s.xp += n;
    let up = false;
    while (s.xp >= xpFor(s.level + 1)) { s.level++; up = true; }
    if (up) {
      const got = OUTFITS.filter(o => o.lv === s.level).map(o => o.name);
      say(got.length ? `Level ${s.level}! New: ${got.join(', ')}` : `Level ${s.level}!`, 5000, true);
    }
  }
  const unlocked = (s, o) => (o.lv ? s.level >= o.lv : s.count.flights >= o.flights);
  function dayBonus(s) {
    const d = new Date(now()).toISOString().slice(0, 10);
    if (s.dayBonus !== d) { s.dayBonus = d; addXp(s, 5); }
  }

  // ---- Save: every change re-reads the save first, so tabs don't undo each other ----
  let S = await store.get('cat', null);
  // Souvenirs by item (s.items, id → when): older saves had one per country (s.souvenirs), which
  // becomes that country's flower.
  function upgradeCat(s) {
    if (!s || s.items) return;
    s.items = {};
    for (const [c, t] of Object.entries(s.souvenirs || {})) { const f = SOUVENIR_ITEMS[c] && SOUVENIR_ITEMS[c][0]; if (f) s.items[f[0]] = t; }
  }
  const shelfImgs = new Map();
  const shelfImg = id => { if (!shelfImgs.has(id)) { const im = new Image(); im.src = itemImg(id); shelfImgs.set(id, im); } return shelfImgs.get(id); };
  if (!S || S.v !== 1) { S = newCat(); await store.set('cat', S); }
  else if (S.named === undefined) { S.name = S.name || 'Toulouse'; S.named = true; }
  upgradeCat(S);
  let queue = Promise.resolve();
  // A change made with fn marks the save as edited (uploaded to the server a few seconds later
  // when signed in); { edit: false } for bookkeeping that doesn't count (time passing, Torn status).
  function commit(fn, { edit = true } = {}) {
    queue = queue.then(async () => {
      const fresh = await store.get('cat', null);
      if (fresh && fresh.v === 1) S = fresh;
      upgradeCat(S);
      simulate(S, now());
      if (fn) { fn(S); if (edit) S.edit = now(); }
      await store.set('cat', S);
      if (fn && (S.edit || 0) > cloud.pushed) schedulePush();
      render();
    }).catch(() => {});
    return queue;
  }

  // ---- Updates ----
  // Script managers update by themselves from @updateURL; this notice is for everyone else (Torn
  // PDA, Safari Userscripts) and as a nudge. Reads only the script's header, every 6 hours at most.
  // The Mentat server, filled in when the server serves this script. A copy from
  // anywhere else still has the placeholder: no update check, playdates or cloud save.
  const SERVER = 'https://mentat.example.com';
  const SERVER_OK = DEV ? !!DEV.server : !SERVER.endsWith('.example' + '.com');
  const UPD = DEV && DEV.update ? DEV.update : SERVER_OK
    ? { meta: `${SERVER}/pda/toulouse-a-gotchi.meta.js`, install: `${SERVER}/pda/toulouse-a-gotchi.user.js` }
    : { meta: '', install: '' };
  // HTTP: Torn PDA's handler, the script manager's, or fetch (the same order as the Mentat scripts).
  async function http(method, url, headers = {}, body) {
    if (typeof PDA_httpGet === 'function') {
      const x = method === 'GET' ? await PDA_httpGet(url, headers) : await PDA_httpPost(url, headers, body || '');
      return { status: Number(x.status), text: x.responseText };
    }
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => GM_xmlhttpRequest({
        method, url, headers, data: body, timeout: 20000,
        onload: r => resolve({ status: r.status, text: r.responseText }),
        onerror: () => reject(new Error('network')), ontimeout: () => reject(new Error('timeout')),
      }));
    }
    if (GM4 && typeof GM4.xmlHttpRequest === 'function') { const x = await GM4.xmlHttpRequest({ method, url, headers, data: body, timeout: 20000 }); return { status: Number(x.status), text: x.responseText }; }
    const r = await fetch(url, { method, headers, body, cache: 'no-store' });
    return { status: r.status, text: await r.text() };
  }
  async function httpText(url) {
    if (DEV && DEV.http) return DEV.http(url);
    return http('GET', url);
  }
  const newer = (a, b) => {
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
    return false;
  };
  let upd = Object.assign({ at: 0, latest: '', dismissed: '', told: '' }, await store.get('upd', {}));
  let updBusy = false, updErr = '', updMsg = '';
  const updateReady = () => !!(UPD.install && upd.latest && newer(upd.latest, VERSION) && upd.dismissed !== upd.latest);
  async function checkUpdate(force = false) {
    if (!UPD.meta || updBusy || (!force && document.hidden)) return;
    const saved = Object.assign({}, upd, await store.get('upd', {}));
    upd = saved;
    if (!force && now() - upd.at < 6 * HOUR) { render(); return; }
    updBusy = true;
    upd.at = now();
    await store.set('upd', upd);
    try {
      const r = await httpText(`${UPD.meta}${UPD.meta.includes('?') ? '&' : '?'}t=${Math.floor(now() / HOUR)}`);
      const m = r.status === 200 && /^\/\/\s*@version\s+([\d.]+)/m.exec(r.text);
      if (m) { upd.latest = m[1]; updErr = ''; } else updErr = `Couldn't read the latest version (${r.status}).`;
      if (updateReady() && upd.told !== upd.latest) { upd.told = upd.latest; say(`New version ${upd.latest}!`, 5000, true); }
      await store.set('upd', upd);
    } catch (e) { updErr = "Couldn't reach the update address."; } finally { updBusy = false; render(); }
  }

  // ---- Playdates and the cloud save (the Mentat server, server/pets.js) ----
  // Anyone may sign in from here (scope 'pets', the user's request 2026-12-18): outside the
  // server's faction that's a cat-only session.
  let pdSession = await store.get('pd.session', '');
  const PD = { state: null, err: '', msg: '', busy: false, skew: 0, choice: null };
  // rev: the server revision this device's save is based on (-1: never synced here). pushed: the
  // edit time of the last upload.
  let cloud = Object.assign({ rev: -1, pushed: 0 }, await store.get('pd.cloud', {}));
  const saveCloud = () => store.set('pd.cloud', cloud);
  let pdSeen = new Set(await store.get('pd.seen', []));
  const VISIT_LINES = ['Best friends', '*sniffs {n}*', "Tag, you're it!", '*shares a treat with {n}*', '*chases {n}*', 'mrrp mrrp!', '{n}! {n}!'];
  const days = s => Math.floor((now() - s.born) / DAY) + 1;
  const isCat = d => !!(d && d.v === 1 && d.count && d.born && typeof d.food === 'number');
  async function api(method, route, body) {
    let r;
    try {
      if (DEV && DEV.server) r = await DEV.server(method, route, body, pdSession);
      else {
        const headers = { Accept: 'application/json' };
        if (body) headers['Content-Type'] = 'application/json';
        if (pdSession) headers.Authorization = `Bearer ${pdSession}`;
        const x = await http(method, `${SERVER}/api/v1/${route}`, headers, body ? JSON.stringify(body) : undefined);
        let json = null;
        try { json = JSON.parse(x.text); } catch (e) { /* not JSON */ }
        r = { status: x.status, json };
      }
    } catch (e) { r = { status: 0, json: null }; }
    if (r.status === 401 && route !== 'login' && pdSession) await pdSignedOut('Signed out: sign in again.');
    return r;
  }
  const errOf = (r, what) => (r.json && r.json.error) || (r.status ? `${what} (${r.status}).` : "Couldn't reach the server.");
  async function pdSignedOut(msg) {
    pdSession = ''; await store.set('pd.session', '');
    PD.state = null; PD.choice = null; PD.err = msg || '';
    cloud = { rev: -1, pushed: 0 }; saveCloud();
    await store.set('pd.state', null);
  }
  async function pdLogin() {
    if (!key) { PD.err = 'Add your Torn API key in Settings first.'; return renderSheet(true); }
    PD.busy = true; PD.err = ''; renderSheet(true);
    const r = await api('POST', 'login', { key, device: `Toulouse-A-Gotchi ${VERSION}`, scope: 'pets' });
    PD.busy = false;
    if (r.status === 200 && r.json && r.json.session) {
      pdSession = r.json.session;
      await store.set('pd.session', pdSession);
      cloud = { rev: -1, pushed: 0 }; saveCloud();
      sentCard = ''; await store.set('pd.card', '');
      await pdPoll(true);
    } else PD.err = errOf(r, 'Sign-in failed');
    renderSheet(true); render();
  }
  async function pdLogout() { await api('POST', 'logout', {}); await pdSignedOut(''); renderSheet(true); render(); }
  // How your cat looks to others.
  // shell: this device's egg colour, for the frame round your cat in friends' lists (a dark shell
  // uses its lighter end so the frame shows on the dark list).
  const shellFrame = () => { const sh = shellColors(); return lum(sh[1]) < 0.3 ? sh[0] : sh[1]; };
  const card = s => ({ name: petName(s), coat: s.coat || 'grey', eyeCol: s.eyeCol || 'green', outfit: s.outfit || {}, level: s.level || 1, shell: shellFrame(), flyBody: s.flyBody || 'xanax', trail: s.trail || 'rainbow', trailColor: s.trailColor || '' });
  let sentCard = await store.get('pd.card', '');
  async function pushCard() {
    const c = JSON.stringify(card(S));
    if (c === sentCard) return;
    const r = await api('POST', 'pets/me', { pet: card(S) });
    if (r.status === 200) { sentCard = c; store.set('pd.card', c); }
  }
  const local = t => (t ? t - PD.skew : 0); // a server time on this device's clock
  function visitNow(t = now()) {
    const v = PD.state && PD.state.visit;
    return v && v.other && local(v.endAt) > t ? v : null;
  }
  const guestShown = t => (!game ? visitNow(t) : null);
  let pdBusy = false;
  async function pdPoll(force = false) {
    if (!SERVER_OK || !pdSession || pdBusy || (!force && document.hidden)) return;
    pdBusy = true;
    try {
      // Tabs share one answer (the newest from the last 45 seconds).
      const cached = force ? null : await store.get('pd.state', null);
      let st = cached && cached.data && now() - cached.at < 45 * SEC ? cached.data : null;
      if (!st) {
        await pushCard();
        const r = await api('GET', 'pets/state');
        if (r.status !== 200 || !r.json) { if (pdSession) PD.err = errOf(r, 'The server said no'); return; }
        st = Object.assign(r.json, { localAt: now() });
        await store.set('pd.state', { at: now(), data: st });
      }
      PD.skew = (st.now || st.localAt) - st.localAt;
      PD.state = st;
      PD.err = '';
      pdEvents(st);
      await cloudCheck(st.saveRev || 0);
    } finally {
      pdBusy = false;
      render();
      if (sheet.classList.contains('on') && sheetTab === 'friends') renderSheet();
    }
  }
  function pdEvents(st) {
    let seen = false;
    for (const i of st.incoming || []) if (!pdSeen.has(`i:${i.id}`)) { pdSeen.add(`i:${i.id}`); seen = true; say(`${i.from.name} wants to play!`, 6000, true); }
    for (const a of st.answered || []) if (!pdSeen.has(`a:${a.id}`)) { pdSeen.add(`a:${a.id}`); seen = true; if (a.status === 'declined') say(`${a.to.name} can't play right now`, 5000); }
    const v = st.visit;
    if (v && v.other && local(v.endAt) > now()) {
      if (!pdSeen.has(`v:${v.id}`)) { pdSeen.add(`v:${v.id}`); seen = true; say(`${v.other.name}'s here!`, 6000, true); burst('heart', 4, 32, 14); nextIdleAnim = now() + 6 * SEC; }
      if (!(S.visits || {})[v.id]) {
        // A playdate: fun, XP and a pal, once per playdate (the save is shared, so once across devices).
        commit(s => {
          s.visits = s.visits || {};
          if (s.visits[v.id]) return;
          s.visits[v.id] = now();
          const ids = Object.keys(s.visits).sort((a, b) => s.visits[a] - s.visits[b]);
          for (const k of ids.slice(0, Math.max(0, ids.length - 60))) delete s.visits[k];
          s.fun = clamp(s.fun + 20);
          s.count.playdates = (s.count.playdates || 0) + 1;
          s.pals = s.pals || {};
          s.pals[v.other.pid] = { name: v.other.name, owner: v.other.owner, at: now() };
          addXp(s, 8);
        });
      }
    }
    if (seen) { pdSeen = new Set([...pdSeen].slice(-200)); store.set('pd.seen', [...pdSeen]); }
  }
  async function pdAct(route, body, okMsg) {
    PD.msg = ''; PD.err = '';
    const r = await api('POST', route, body);
    if (r.status === 200) { if (okMsg) PD.msg = okMsg; await pdPoll(true); }
    else PD.err = errOf(r, 'That failed');
    renderSheet(true);
  }

  // The cloud save: uploads a few seconds after a change; another device's newer save is taken on
  // the next check. Two devices that both changed the cat: the one changed last wins.
  let pushTimer = null;
  function schedulePush(ms = 4000) {
    if (!SERVER_OK || !pdSession || PD.choice || cloud.rev < 0) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { cloudPush(); }, ms);
  }
  async function cloudPush(force = false) {
    if (!pdSession || PD.choice || cloud.rev < 0) return;
    Object.assign(cloud, await store.get('pd.cloud', {}));
    const fresh = await store.get('cat', null);
    if (fresh && fresh.v === 1) S = fresh;
    const edit = S.edit || 0;
    if (!force && edit <= cloud.pushed) return;
    const r = await api('POST', 'pets/save', { base: cloud.rev, data: S, force });
    if (r.status === 200 && r.json) { cloud.rev = r.json.rev; cloud.pushed = edit; saveCloud(); return; }
    if (r.status === 409 && r.json) {
      if (isCat(r.json.data) && (r.json.data.edit || 0) > edit) await adopt(r.json);
      else if (!force) { cloud.rev = r.json.rev; saveCloud(); await cloudPush(true); }
    }
  }
  async function adopt(sv) {
    if (!isCat(sv && sv.data)) return;
    S = sv.data;
    await store.set('cat', S);
    cloud.rev = sv.rev; cloud.pushed = S.edit || 0; saveCloud();
    if (S.named && namebox.classList.contains('on')) { namebox.classList.remove('on'); lower.style.visibility = ''; }
    await commit(null);
    lastActsKey = '';
    render();
    if (sheet.classList.contains('on')) renderSheet(true);
  }
  async function cloudCheck(serverRev) {
    if (PD.choice) return;
    if (cloud.rev < 0) return cloudFirst();
    if ((S.edit || 0) > cloud.pushed) return cloudPush();
    if (serverRev && serverRev !== cloud.rev) {
      const r = await api('GET', 'pets/save');
      if (r.status === 200 && r.json && isCat(r.json.data)) await adopt(r.json);
    }
  }
  // The first time on this device: an empty server gets this cat; a new (or barely played) cat
  // here gives way to the saved one; the same cat keeps whichever copy changed last; two different
  // cats that have both been played with: ask which to keep.
  async function cloudFirst() {
    const r = await api('GET', 'pets/save');
    if (r.status !== 200 || !r.json) return;
    const sv = r.json;
    if (!isCat(sv.data)) { cloud.rev = sv.rev || 0; cloud.pushed = 0; saveCloud(); return cloudPush(true); }
    const C = S.count;
    if (!S.named || C.fed + C.pets + C.games + C.cleans + C.treats < 3) return adopt(sv);
    if (sv.data.born === S.born) {
      if ((sv.data.edit || 0) >= (S.edit || 0)) return adopt(sv);
      cloud.rev = sv.rev; saveCloud();
      return cloudPush(true);
    }
    PD.choice = sv;
    say('Two cats! Pick one in Friends', 6000, true);
    render();
  }
  async function keepCat(which) {
    const sv = PD.choice;
    if (!sv) return;
    PD.choice = null;
    if (which === 'server') await adopt(sv);
    else { cloud.rev = sv.rev; saveCloud(); await cloudPush(true); }
    renderSheet(true); render();
  }

  // ---- Torn status (optional) ----
  const COUNTRY_ALIAS = { 'united arab emirates': 'UAE', cayman: 'Cayman Islands' };
  const countryOf = name => {
    const n = String(name || '').trim().replace(/\.$/, '').toLowerCase();
    return COUNTRIES.find(c => c.toLowerCase() === n) || COUNTRY_ALIAS[n] || '';
  };
  let ui = Object.assign({ open: true, pos: null, torn: true, shell: 'lilac', chainShout: true, chainScream: true, chainEvery: 30 }, await store.get('ui', {}));
  // How often the chain is read with your own key during a chain, in seconds (Settings; the user's
  // request, 2026-12-18). Not used while Mentat's War board shares a fresh chain (mChain).
  const CHAIN_EVERY = [[10, '10 s'], [15, '15 s'], [30, '30 s'], [60, '1 min']];
  const chainEvery = () => (CHAIN_EVERY.some(([v]) => v === ui.chainEvery) ? ui.chainEvery : 30);
  const saveUi = () => store.set('ui', ui);
  let key = pdaKey || await store.get('key', '');
  let tornErr = '';
  let tornBusy = false;
  let pausedUntil = 0;
  const SELS = ['basic,bars,travel,timestamp', 'basic,travel,timestamp', 'basic,timestamp'];
  async function tornGet(sel) {
    const url = `https://api.torn.com/user/?selections=${sel}&key=${key}&comment=ToulouseGotchi`;
    if (DEV && DEV.api) return DEV.api(url);
    const r = await fetch(url);
    return r.json();
  }
  function readTorn(d, at) {
    const skew = d.timestamp ? d.timestamp * 1000 - at : 0;
    const local = t => (t ? t * 1000 - skew : 0);
    const st = d.status || {};
    const tr = d.travel && d.travel.destination ? d.travel : null;
    let kind = '', until = 0, place = '';
    if (st.state === 'Hospital') { kind = 'hospital'; until = local(st.until); }
    else if (st.state === 'Jail' || st.state === 'Federal') { kind = 'jail'; until = st.state === 'Jail' ? local(st.until) : 0; }
    else if (st.state === 'Traveling') {
      kind = 'flying';
      const m = /^(?:Traveling to|Returning to) (.+?)(?: from .+?)?\.?$/i.exec(String(st.description || '').trim());
      place = tr ? (tr.destination === 'Torn' ? 'Torn' : countryOf(tr.destination)) : m ? (/^torn$/i.test(m[1]) ? 'Torn' : countryOf(m[1])) : '';
      until = tr && tr.time_left ? at + tr.time_left * 1000 : 0;
    } else if (st.state === 'Abroad') {
      kind = 'abroad';
      const m = /^In (.+?)\.?$/i.exec(String(st.description || '').trim());
      place = countryOf(tr && tr.destination !== 'Torn' ? tr.destination : m ? m[1] : '');
    }
    const bar = b => (b && typeof b.current === 'number' ? { cur: b.current, max: b.maximum || 0 } : null);
    // Your faction's chain, from the bars selection (field names not yet confirmed live: read defensively).
    const c = d.chain && typeof d.chain.current === 'number' ? d.chain : null;
    const chain = c && c.current > 0 && c.timeout > 0 ? { n: c.current, until: at + c.timeout * 1000 } : null;
    return { at, kind, until, place, departed: tr ? tr.departed || 0 : 0, energy: bar(d.energy), nerve: bar(d.nerve), chain };
  }
  async function pollTorn(force = false) {
    if (!ui.torn || !key || tornBusy || document.hidden || now() < pausedUntil) return;
    const cached = await store.get('torn', null);
    if (!force && cached && cached.key === key.slice(-4) && now() - cached.at < (cached.data && cached.data.chain && !mChainFresh() ? chainEvery() - 3 : 55) * SEC) { takeTorn(cached.data); return; }
    tornBusy = true;
    try {
      let lvl = Math.min(cached && cached.lvl || 0, SELS.length - 1), d;
      for (;;) {
        d = await tornGet(SELS[lvl]);
        if (d && d.error && d.error.code === 16 && lvl < SELS.length - 1) { lvl++; continue; }
        break;
      }
      if (d && d.error) {
        const code = d.error.code;
        if (code === 2 && !pdaKey) { key = ''; await store.set('key', ''); tornErr = 'That key was refused.'; }
        else if (code === 5) { pausedUntil = now() + MIN; tornErr = ''; }
        else tornErr = d.error.error || `Torn error ${code}`;
        render();
        return;
      }
      tornErr = '';
      const T = readTorn(d, now());
      await store.set('torn', { at: now(), key: key.slice(-4), lvl, data: T });
      takeTorn(T);
    } catch (e) { tornErr = 'Torn API unreachable'; render(); } finally { tornBusy = false; }
  }
  let tornNow = null;
  function takeTorn(T) {
    tornNow = T;
    // Torn status is bookkeeping (edit: false); the things it changes on the cat mark an edit.
    commit(s => {
      const prev = s.torn;
      const was = prev ? prev.kind : '';
      if (T.kind === 'flying' && was !== 'flying') say(T.place === 'Torn' ? 'Home time' : pick(LINES.flying), 5000);
      if (T.kind === 'abroad' && T.place) {
        const land = T.departed ? `${T.place}|${T.departed}` : was === 'flying' ? `${T.place}|${T.at}` : '';
        if (land && land !== s.tripSeen) {
          s.tripSeen = land;
          s.count.flights++;
          s.edit = now();
          addXp(s, 5);
          // The country's flower the first time, then a plushie each trip after (while there are any).
          const next = (SOUVENIR_ITEMS[T.place] || []).find(([id]) => !s.items[id]);
          if (next) {
            s.items[next[0]] = now();
            if (!s.souvenirs[T.place]) s.souvenirs[T.place] = now(); // for older copies of the script
            addXp(s, 10); say(`Souvenir: ${next[1]}!`, 6000, true);
          } else say(pick(LINES.abroad), 5000);
          if (s.count.flights === 10) say('Pilot cap unlocked!', 6000, true);
        }
      }
      if (T.kind === 'hospital' && was !== 'hospital') { s.count.hosp++; s.edit = now(); say(pick(LINES.hospital), 6000); }
      if (T.kind === 'jail' && was !== 'jail') { s.count.jail++; s.edit = now(); say(pick(LINES.jail), 6000); }
      if (T.energy) { const full = T.energy.cur >= T.energy.max && T.energy.max > 0; if (full && !s.eFull) say('Energy full. Gym?', 6000); s.eFull = full; }
      if (T.nerve) { const full = T.nerve.cur >= T.nerve.max && T.nerve.max > 0; if (full && !s.nFull && !s.eFull) say('Nerve full. Crimes?', 6000); s.nFull = full; }
      s.torn = T;
    }, { edit: false });
  }
  // The chain from Mentat's War board (or All in one) when it runs on this page or another tab
  // (the user's request, 2026-12-18): it reads the faction's chain from your Mentat server every
  // few seconds, fresher than our own reads, and saves us those calls. torn.com's localStorage
  // ('mentat.chain') and a page event ('mentat-chain'); fresh for 45 s.
  let mChain = null;
  const takeMChain = txt => { try { const m = typeof txt === 'string' ? JSON.parse(txt) : txt; if (m && m.v === 1 && typeof m.at === 'number' && (!mChain || m.at >= mChain.at)) mChain = m; } catch (e) { /* not ours */ } };
  document.addEventListener('mentat-chain', e => takeMChain(e.detail));
  const readMChain = () => { try { takeMChain(localStorage.getItem('mentat.chain')); } catch (e) { /* private mode */ } };
  readMChain();
  const mChainFresh = () => !!(mChain && Date.now() - mChain.at < 45 * SEC);
  // What Torn is doing right now (for drawing), with timers run out taken into account.
  function tornView(t) {
    const T = ui.torn && key ? (tornNow || S.torn) : null;
    const mc = mChainFresh() ? (mChain.current > 0 && mChain.until > Date.now() ? { n: mChain.current, left: mChain.until - Date.now() } : null) : undefined;
    if (!T || t - T.at > 15 * MIN) return { kind: '', chain: mc || null };
    const kind = tornKind({ torn: T }, t);
    const chain = mc !== undefined ? mc : T.chain && T.chain.until > t ? { n: T.chain.n, left: T.chain.until - t } : null;
    return { kind, place: T.place, left: T.until ? Math.max(0, T.until - t) : 0, energy: T.energy, nerve: T.nerve, chain };
  }

  // ---- Lines ----
  const LINES = {
    happy: ['mrrp!', 'Life is good', '*purrs*', 'Pet me?', 'Best human', '*slow blink*'],
    ok: ['mrow', '*stretches*', '*tail flick*', '...', 'Got any plushies?', 'Mug that guy?', '*stares at wall*'],
    hungry: ['Food?', 'Feed me', 'Bowl is empty', '*stares at bowl*', 'Starving here'],
    grumpy: ['Hmph', 'Bored', 'Play with me', '*knocks a cup off the desk*'],
    scruffy: ['Brush me?', 'I feel gross', 'Hairball...'],
    sleepy: ['*yawn*', 'Sleepy', 'Lights off?'],
    sick: ['I feel sick', 'Medicine?', '*sniffle*'],
    sleep: ['Zzz', '*snores*'],
    flying: ['Window seat!', 'Are we there yet?', '*clings to you*', 'Turbulence!'],
    abroad: ['Ooh, new smells', 'Buy me something', 'Souvenir?', 'Fancy'],
    hospital: ["I'll sit with you", '*licks your bandage*', 'Who did this?', 'Get well soon'],
    jail: ["I'll dig us out", 'Bail us out', '*rattles bars*'],
    chain: ['Chain! Chain!', 'Hit hit hit', 'Go go go'],
    panic: ['Chain timer!', 'HIT SOMEONE'],
    energy: ['Energy full. Gym?', 'Go lift'],
    nerve: ['Nerve full. Crimes?'],
  };
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---- Little helpers ----
  const dur = ms => {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
  };
  const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---- The box ----
  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
/* The egg: 270 × 370, widest 58% of the way down. Everything sits inside the curve. */
.panel { position: fixed; z-index: 99990; width: 270px; height: 370px; border-radius: 50% 50% 50% 50% / 58% 58% 42% 42%; color: var(--ink);
  background:
    radial-gradient(ellipse 12% 6% at var(--hx, 20%) var(--hy, 22%), rgba(255,255,255,.95), rgba(255,255,255,.35) 45%, rgba(255,255,255,0) 100%),
    radial-gradient(ellipse 52% 38% at calc(var(--hx, 20%) + 10%) calc(var(--hy, 22%) + 4%), rgba(255,255,255,.50), rgba(255,255,255,0) 72%),
    radial-gradient(ellipse 58% 14% at 50% 97%, rgba(255,255,255,.30), rgba(255,255,255,0) 75%),
    radial-gradient(ellipse 85% 75% at 40% 36%, rgba(0,0,0,0) 52%, rgba(0,0,0,.16) 80%, rgba(0,0,0,.34) 100%),
    linear-gradient(160deg, var(--s1) 10%, var(--s2) 90%);
  box-shadow: inset -12px -16px 26px rgba(0,0,0,.22), inset 10px 12px 20px rgba(255,255,255,.32), inset 0 0 0 1.5px rgba(0,0,0,.14), 0 2px 3px rgba(0,0,0,.25);
  font-size: 12px; user-select: none; -webkit-user-select: none; touch-action: none; overflow: hidden; cursor: grab;
  transform-origin: 50% 55%; transition: transform .18s ease-out; will-change: transform; }
.top { position: absolute; top: 22px; left: 0; right: 0; text-align: center; pointer-events: none; }
.top b { display: block; font-size: 14px; letter-spacing: .5px; text-shadow: var(--emb); max-width: 124px; margin: 0 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.top b.long { font-size: 12px; letter-spacing: .2px; }
.meta { display: block; font-size: 10.5px; opacity: .78; margin-top: 1px; text-shadow: var(--emb); }
.xp { width: 78px; height: 5px; margin: 4px auto 0; background: rgba(0,0,0,.18); border-radius: 3px; overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,.35), 0 1px 0 rgba(255,255,255,.4); }
.xp i { display: block; height: 100%; background: linear-gradient(#ffe27a, #e0a524); width: 0; }
.nub { position: absolute; top: 40px; width: 21px; height: 21px; border-radius: 50%; border: 0; color: var(--ink); font-size: 13px; line-height: 19px; padding: 0; cursor: pointer;
  background: radial-gradient(ellipse 70% 55% at 45% 28%, var(--kh), rgba(255,255,255,0) 70%), var(--kb);
  box-shadow: 0 2px 0 var(--ke), 0 3px 5px rgba(0,0,0,.3), inset 0 -2px 3px rgba(0,0,0,.15); transition: transform .06s, box-shadow .06s; }
.nub:active { transform: translateY(2px); box-shadow: 0 0 0 var(--ke), 0 1px 2px rgba(0,0,0,.3), inset 0 -1px 2px rgba(0,0,0,.15); }
.nub.l { left: 66px; } .nub.r { right: 66px; }
.bezel { position: absolute; top: 70px; left: 33px; width: 204px; height: 156px; padding: 6px; border-radius: 16px; background: linear-gradient(#1b1e24, #343843);
  box-shadow: inset 0 4px 8px rgba(0,0,0,.75), inset 0 -1px 1px rgba(255,255,255,.14), 0 -2px 3px rgba(0,0,0,.22), 0 2px 1px rgba(255,255,255,.55), 0 0 0 3px rgba(0,0,0,.06); }
.glass { position: absolute; inset: 0; border-radius: 6px; pointer-events: none;
  background: linear-gradient(150deg, rgba(255,255,255,.22) 0%, rgba(255,255,255,.07) 30%, rgba(255,255,255,0) 31%, rgba(255,255,255,0) 70%, rgba(255,255,255,.05) 100%);
  box-shadow: inset 0 3px 6px rgba(0,0,0,.35), inset 0 0 0 1px rgba(0,0,0,.35); }
.stage { position: relative; width: 192px; height: 144px; border-radius: 6px; overflow: hidden; background: #000; }
.stage canvas { display: block; width: 192px; height: 144px; image-rendering: pixelated; image-rendering: crisp-edges; cursor: pointer; }
.say { position: absolute; left: 50%; top: 5px; transform: translateX(-50%); max-width: 180px; background: #fff; color: #222; border-radius: 8px; padding: 3px 7px; font-size: 11px; line-height: 1.3; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.3); opacity: 0; transition: opacity .25s; pointer-events: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.say.on { opacity: 1; }
.say.big { background: #f2c94c; font-weight: 600; }
.lower { position: absolute; top: 229px; left: 0; right: 0; display: flex; flex-direction: column; align-items: center; }
.chips { display: flex; justify-content: center; flex-wrap: nowrap; gap: 4px; width: 236px; height: 15px; overflow: hidden; }
.chip { background: var(--chip); color: var(--ink); border-radius: 8px; padding: 0 7px; font-size: 10px; line-height: 15px; text-decoration: none; white-space: nowrap; border: 0; cursor: default; box-shadow: inset 0 1px 2px rgba(0,0,0,.25), 0 1px 0 rgba(255,255,255,.35); }
a.chip, button.chip { cursor: pointer; }
.chip.warn { background: linear-gradient(#e0565e, #b8363e); color: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.3); }
.chip.upd { background: linear-gradient(#45a463, #27693d); color: #fff; font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.3); }
.bars { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 4px 6px; align-items: center; width: 212px; margin-top: 2px; font-size: 10px; }
.bars span { opacity: .8; text-shadow: var(--emb); }
.bar { height: 7px; background: rgba(0,0,0,.18); border-radius: 4px; overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,.4), 0 1px 0 rgba(255,255,255,.4); }
.bar i { display: block; height: 100%; border-radius: 4px; transition: width .4s; box-shadow: inset 0 2px 1px rgba(255,255,255,.45), inset 0 -1px 1px rgba(0,0,0,.2); }
.acts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; width: 204px; margin-top: 5px; }
.acts.two { grid-template-columns: repeat(2, 1fr); }
.acts.r2 { width: 140px; margin-top: 5px; grid-template-columns: repeat(2, 1fr); }
.acts.hide { visibility: hidden; }
.btn { color: var(--ink); border: 0; border-radius: 13px; height: 25px; padding: 0 2px; font-size: 11.5px; font-weight: 600; cursor: pointer; text-align: center; text-shadow: var(--emb);
  background: radial-gradient(ellipse 80% 70% at 50% 18%, var(--kh), rgba(255,255,255,0) 72%), var(--kb);
  box-shadow: 0 3px 0 var(--ke), 0 4px 6px rgba(0,0,0,.28), inset 0 -2px 3px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.7);
  transition: transform .06s, box-shadow .06s; margin-bottom: 3px; }
.btn:hover { filter: brightness(1.05); }
.btn:active { transform: translateY(3px); box-shadow: 0 0 0 var(--ke), 0 1px 2px rgba(0,0,0,.28), inset 0 -1px 2px rgba(0,0,0,.12), inset 0 1px 0 rgba(255,255,255,.6); }
.btn.hot { --kb: #e5684f; --ke: #a5402d; color: #fff; text-shadow: 0 -1px 0 rgba(0,0,0,.3); }
.btn.go { --kb: #52a457; --ke: #2f6b33; color: #fff; text-shadow: 0 -1px 0 rgba(0,0,0,.3); }
.btn:disabled { opacity: .45; cursor: default; }
/* Wardrobe / album / settings: a second screen over the egg's middle. */
.sheet { position: absolute; left: 36px; top: 70px; width: 198px; height: 248px; border-radius: 16px; background: #1f2127; color: #ebe8e3; display: none; flex-direction: column; box-shadow: inset 0 2px 6px rgba(0,0,0,.6); cursor: default; overflow: hidden; }
.sheet.on { display: flex; }
.sheet .btn { background: #2d3039; color: #ebe8e3; border: 1px solid #3b3e48; box-shadow: none; text-shadow: none; border-radius: 8px; padding: 0 6px; height: 26px; margin: 0; font-weight: 500; }
.tabs { display: flex; gap: 1px; padding: 4px 4px 0; align-items: center; }
.tab { flex: 1; background: none; border: 0; border-bottom: 2px solid transparent; color: #a9a6a0; font-size: 10px; padding: 5px 0; cursor: pointer; }
.prow { display: flex; align-items: center; gap: 5px; margin-bottom: 5px; }
.prow canvas { flex: none; width: 36px; height: 24px; image-rendering: pixelated; background: #f1e4cf; border-radius: 5px; border: 2px solid #3b3e48; box-sizing: border-box; }
.ptxt { flex: 1; min-width: 0; line-height: 1.2; }
.pname { display: flex; align-items: center; gap: 4px; min-width: 0; }
.pname b { flex: 0 1 auto; min-width: 0; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pname .plv { flex: none; font-size: 9px; line-height: 13px; color: #f2c94c; background: #2d3039; border-radius: 6px; padding: 0 4px; }
.ptxt > span { display: block; font-size: 9.5px; color: #8f8b85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sheet .btn.mini { flex: none; height: 22px; padding: 0 6px; font-size: 10.5px; }
.sheet .btn.go { background: #3d6b3a; border-color: #58904f; }
.tab.on { color: #ebe8e3; border-color: #f2c94c; }
.iconbtn { background: none; border: 0; color: #c9c5bf; font-size: 13px; line-height: 1; padding: 2px 4px; cursor: pointer; border-radius: 6px; }
.body { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 6px 8px 8px; }
.row { display: flex; align-items: center; gap: 5px; margin-bottom: 6px; flex-wrap: wrap; }
.slot { color: #a9a6a0; font-size: 11px; margin: 6px 0 4px; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; }
.item { background: #2d3039; border: 1px solid #3b3e48; color: #ebe8e3; border-radius: 7px; padding: 5px 3px; font-size: 10.5px; cursor: pointer; text-align: center; }
.item.on { border-color: #f2c94c; background: #3a3524; }
.item:disabled { color: #77736d; cursor: default; }
.souv { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
.souv div { text-align: center; font-size: 9px; color: #a9a6a0; line-height: 1.15; }
.souv img { width: 100%; max-width: 44px; aspect-ratio: 2 / 1; object-fit: contain; display: block; margin: 0 auto 2px; background: #2d3039; border-radius: 6px; padding: 2px; box-sizing: border-box; }
.souv .no img { opacity: .25; filter: grayscale(1); }
.stats { color: #b3afa8; font-size: 10.5px; line-height: 1.55; margin-top: 8px; }
details.how { margin-top: 8px; border-top: 1px solid #2d3039; padding-top: 6px; }
details.how summary { cursor: pointer; font-size: 11px; color: #ebe8e3; list-style: none; }
details.how summary::-webkit-details-marker { display: none; }
details.how summary::before { content: '▸ '; color: #f2c94c; }
details.how[open] summary::before { content: '▾ '; }
details.how p { color: #b3afa8; font-size: 10.5px; line-height: 1.45; margin: 4px 0 0; }
input { width: 100%; background: #15161a; color: #ebe8e3; border: 1px solid #3b3e48; border-radius: 6px; padding: 5px 6px; font-size: 12px; }
.note { color: #8f8b85; font-size: 10px; line-height: 1.4; margin: 4px 0 8px; }
.err { color: #ff9a9a; font-size: 11px; margin: 2px 0 6px; }
label.tg { display: flex; align-items: center; gap: 6px; margin: 4px 0 8px; cursor: pointer; font-size: 11.5px; }
.swatches { display: flex; gap: 6px; margin-bottom: 8px; }
.sw { width: 22px; height: 28px; border-radius: 50% 50% 50% 50% / 58% 58% 42% 42%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.sw.on { border-color: #f2c94c; }
.swatches { flex-wrap: wrap; }
.sw.pick { position: relative; display: block; background: conic-gradient(#f66, #fc6, #9e6, #6cf, #a7f, #f6c, #f66); overflow: hidden; }
.sw.pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; padding: 0; border: 0; }
.trails { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; margin-bottom: 4px; }
.trail { position: relative; display: block; background: #2d3039; border: 1px solid #3b3e48; border-radius: 7px; padding: 3px 2px 2px; cursor: pointer; color: #a9a6a0; font-size: 9px; line-height: 1.2; text-align: center; overflow: hidden; }
.trail.on { border-color: #f2c94c; background: #3a3524; color: #ebe8e3; }
.trail canvas { display: block; width: 100%; max-width: 48px; height: auto; aspect-ratio: var(--ar, 30 / 11); margin: 0 auto 2px; image-rendering: pixelated; border-radius: 3px; }
.trail span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.trail input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; padding: 0; border: 0; }
.coats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-bottom: 4px; }
.coat { background: #2d3039; border: 1px solid #3b3e48; border-radius: 7px; padding: 3px 1px 2px; cursor: pointer; color: #a9a6a0; font-size: 9px; line-height: 1.2; }
.coat.on { border-color: #f2c94c; background: #3a3524; color: #ebe8e3; }
.coat canvas { display: block; width: 100%; max-width: 38px; height: auto; aspect-ratio: 32 / 20; margin: 0 auto 1px; image-rendering: pixelated; }
.eye { width: 18px; height: 18px; border-radius: 50%; border: 2px solid #3b3e48; cursor: pointer; padding: 0; box-shadow: inset 0 0 0 3px #1f2127; }
.eye.on { border-color: #f2c94c; }
.bubble { position: fixed; z-index: 99990; width: 54px; height: 66px; border-radius: 50% 50% 50% 50% / 58% 58% 42% 42%; color: var(--ink);
  background:
    radial-gradient(ellipse 14% 7% at 22% 24%, rgba(255,255,255,.95), rgba(255,255,255,0) 100%),
    radial-gradient(ellipse 55% 40% at 36% 24%, rgba(255,255,255,.5), rgba(255,255,255,0) 72%),
    radial-gradient(ellipse 85% 75% at 40% 36%, rgba(0,0,0,0) 52%, rgba(0,0,0,.18) 82%, rgba(0,0,0,.34) 100%),
    linear-gradient(160deg, var(--s1) 10%, var(--s2) 90%);
  box-shadow: inset -4px -6px 9px rgba(0,0,0,.22), inset 3px 4px 7px rgba(255,255,255,.3), inset 0 0 0 1px rgba(0,0,0,.14), 0 2px 3px rgba(0,0,0,.25);
  display: none; align-items: center; justify-content: center; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none; }
.bubble canvas { width: 42px; height: 27px; image-rendering: pixelated; margin-top: 6px; background: #f1e4cf; border-radius: 6px; box-shadow: 0 0 0 3px #23262d, inset 0 2px 3px rgba(0,0,0,.3), 0 2px 0 3px rgba(255,255,255,.4); }
/* The shadow on the "table" under the egg. */
.namebox { position: absolute; left: 36px; top: 70px; width: 198px; height: 248px; border-radius: 16px; background: #1f2127; color: #ebe8e3; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 9px; padding: 14px; cursor: default; box-shadow: inset 0 2px 6px rgba(0,0,0,.6); text-align: center; }
.namebox.on { display: flex; }
.namebox canvas { width: 96px; height: 60px; image-rendering: pixelated; background: #f1e4cf; border-radius: 8px; }
.namebox b { font-size: 13px; }
.namebox .note { margin: 0; min-height: 14px; }
.linkbtn { background: none; border: 0; color: #9fc7ff; font-size: 11px; cursor: pointer; text-decoration: underline; padding: 0; }
.namebox input { text-align: center; font-size: 13px; }
.namebox .btn { background: #4c9a50; color: #fff; text-shadow: none; box-shadow: 0 2px 0 #2f6b33; width: 100%; height: 28px; border-radius: 9px; margin: 0; }
/* The chain shout (the user's request, 2026-12-18): a giant bubble over the egg when the chain
   timer is at 1:30 or less, letters bouncing and juddering. Clicks go straight through it. */
.shout { position: fixed; z-index: 99996; pointer-events: none; width: min(440px, calc(100vw - 16px)); box-sizing: border-box; background: #fff; color: #111; border: 5px solid #111; border-radius: 30px; padding: 12px 16px 14px; box-shadow: 0 12px 34px rgba(0,0,0,.55); text-align: center; font: 900 36px/1.08 'Arial Black', Impact, 'Segoe UI', system-ui, sans-serif; letter-spacing: 1px; word-break: break-all; display: none; transform-origin: var(--tail, 50%) 100%; }
.shout.on { display: block; animation: shoutIn .38s cubic-bezier(.2, 1.7, .4, 1) both, shoutShake .11s .38s infinite; }
.shout.out { display: block; animation: shoutOut .35s ease-in both; }
.shout::before, .shout::after { content: ''; position: absolute; left: var(--tail, 50%); width: 0; height: 0; border-style: solid; transform: translateX(-50%); }
.shout::before { bottom: -32px; border-width: 30px 16px 0 16px; border-color: #111 transparent transparent transparent; }
.shout::after { bottom: -21px; border-width: 21px 10px 0 10px; border-color: #fff transparent transparent transparent; }
.shout .b { display: inline-block; animation: shoutBounce .55s ease-in-out infinite; }
.shout .j { display: inline-block; animation: shoutJit .15s steps(2) infinite; text-shadow: 2px 2px 0 #111, -1px -1px 0 #111, 1px -1px 0 #111, -1px 1px 0 #111; }
@keyframes shoutIn { 0% { transform: scale(.2) rotate(-8deg); opacity: 0; } 100% { transform: scale(1) rotate(0); opacity: 1; } }
@keyframes shoutOut { to { transform: scale(.6) rotate(6deg); opacity: 0; } }
@keyframes shoutShake { 0% { translate: 0 0; } 25% { translate: -3px 1px; } 50% { translate: 2px -2px; } 75% { translate: -1px 2px; } 100% { translate: 0 0; } }
@keyframes shoutBounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
@keyframes shoutJit { 0% { transform: translate(1px, -1px) rotate(-6deg) scale(1.05); } 50% { transform: translate(-1px, 1px) rotate(6deg) scale(.95); } 100% { transform: translate(1px, 1px) rotate(-3deg); } }
@media (prefers-reduced-motion: reduce) { .shout.on { animation: none; } .shout .b, .shout .j { animation: none; } }
.floor { position: fixed; z-index: 99989; pointer-events: none; border-radius: 50%; background: radial-gradient(closest-side, rgba(0,0,0,.42), rgba(0,0,0,.18) 60%, rgba(0,0,0,0)); transition: transform .18s ease-out; }
@media (prefers-reduced-motion: reduce) { .panel, .floor { transition: none; } }
.bubble .dot { position: absolute; top: 4px; right: 6px; width: 11px; height: 11px; border-radius: 50%; background: #e5484d; border: 2px solid #fff; display: none; }
.bubble .dot.on { display: block; }
`;
  // Shell colours: light, dark, text, key, key edge.
  const hexRgb = h => { const n = parseInt(String(h).slice(1), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbHex = a => `#${a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, t) => { const B = hexRgb(b); return rgbHex(hexRgb(a).map((v, i) => v + (B[i] - v) * t)); };
  const lum = h => { const [r, g, b] = hexRgb(h).map(v => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  // A whole shell from one colour: light and dark ends, text, key and key edge.
  function shellFrom(base) {
    return lum(base) < 0.3
      ? [mix(base, '#ffffff', 0.28), mix(base, '#000000', 0.25), '#eeece8', mix(base, '#ffffff', 0.18), mix(base, '#000000', 0.45)]
      : [mix(base, '#ffffff', 0.62), base, mix(base, '#000000', 0.78), mix(base, '#ffffff', 0.75), mix(base, '#000000', 0.16)];
  }
  const SHELLS = {
    lilac: ['#e8defb', '#a48ddc', '#2b2340', '#efe8fd', '#9580c9'], mint: ['#d6f4e6', '#72c4a2', '#1d3a2e', '#e3f8ee', '#5fae8d'],
    peach: ['#ffe4d3', '#ee9c77', '#4a2a1c', '#fff0e6', '#d9845f'], sky: ['#d9ecfd', '#7daee6', '#1c2f48', '#e8f3fe', '#6a99d1'],
    lemon: ['#fff6c9', '#e8c84f', '#433812', '#fffadf', '#cfae35'], night: ['#626979', '#2a2e37', '#eeece8', '#565d6c', '#1c1f25'],
    pink: shellFrom('#ec8fb6'), cherry: shellFrom('#de5a55'), tangerine: shellFrom('#f2933a'), teal: shellFrom('#3fb6ae'),
    snow: ['#ffffff', '#cdd2da', '#2a2e36', '#ffffff', '#aab0ba'], forest: shellFrom('#3f7d4f'), navy: shellFrom('#2f4a7d'),
  };
  const host = document.createElement('div');
  host.id = 'toulouse-a-gotchi';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  const panel = el('div', 'panel');
  const top = el('div', 'top');
  const title = el('b', '', 'Toulouse');
  const meta = el('span', 'meta');
  const xpBar = el('div', 'xp'); const xpFill = el('i'); xpBar.appendChild(xpFill);
  top.append(title, meta, xpBar);
  const moreBtn = el('button', 'nub l', '⋯'); moreBtn.title = 'Wardrobe, album, settings';
  const minBtn = el('button', 'nub r', '–'); minBtn.title = 'Minimise';
  const bezel = el('div', 'bezel');
  const stage = el('div', 'stage');
  const cv = el('canvas'); cv.width = 64; cv.height = 48;
  const sayBox = el('div', 'say');
  stage.append(cv, el('div', 'glass'), sayBox);
  bezel.appendChild(stage);
  const lower = el('div', 'lower');
  const chips = el('div', 'chips');
  const bars = el('div', 'bars');
  const BAR_DEF = [['food', 'Food', '#ee8a4a'], ['fun', 'Fun', '#e86fa8'], ['clean', 'Clean', '#5bb6ef'], ['rest', 'Rest', '#9b87f5']];
  const barEls = {};
  for (const [k, label, col] of BAR_DEF) {
    const b = el('div', 'bar'); const i = el('i'); i.style.background = col; b.appendChild(i);
    bars.append(el('span', '', label), b);
    barEls[k] = i;
  }
  const acts = el('div', 'acts');
  const acts2 = el('div', 'acts r2');
  lower.append(chips, bars, acts, acts2);
  const sheet = el('div', 'sheet');
  const namebox = el('div', 'namebox');
  panel.append(top, moreBtn, minBtn, bezel, lower, sheet, namebox);
  // Keys typed in our inputs stay with us (Torn's pages have their own shortcuts).
  for (const ev of ['keydown', 'keyup', 'keypress']) root.addEventListener(ev, e => { if (e.target && e.target.tagName === 'INPUT') e.stopPropagation(); });

  const bubble = el('div', 'bubble');
  const bcv = el('canvas'); bcv.width = 32; bcv.height = 20;
  const bdot = el('i', 'dot');
  bubble.append(bcv, bdot);
  const floor = el('div', 'floor');
  // The chain shout: built once, letter by letter (each bounces in a wave and judders on its own).
  const SHOUT_TEXT = 'CHAiAiAiAiAiAiAiAiAiAiAiAiAiAiAiANNNNNNNNN!!!!';
  const SHOUT_COLS = ['#ff3b3b', '#ff9f1c', '#ffd60a', '#ff5ec4'];
  const shout = el('div', 'shout');
  shout.setAttribute('aria-hidden', 'true');
  [...SHOUT_TEXT].forEach((ch, i) => {
    const b = el('span', 'b'); b.style.animationDelay = `${-(i * 0.06) % 0.55}s`;
    const j = el('span', 'j', ch); j.style.color = SHOUT_COLS[i % SHOUT_COLS.length];
    j.style.animationDelay = `${-Math.random() * 0.3}s`; j.style.animationDuration = `${(0.1 + Math.random() * 0.1).toFixed(2)}s`;
    b.appendChild(j); shout.appendChild(b);
  });
  root.append(floor, panel, bubble, shout);
  let shoutUntil = 0, nextShout = 0;
  // Above the egg (or the small egg when minimised), as wide as it can be, its tail pointing down at it.
  function showShout(t) {
    shout.className = 'shout on';
    const r = (ui.open ? panel : bubble).getBoundingClientRect();
    const w = shout.offsetWidth, h = shout.offsetHeight;
    const cx = r.left + r.width / 2;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, cx - w / 2));
    const top = Math.max(8, r.top + (ui.open ? 70 : 6) - h - 30);
    shout.style.left = `${left}px`; shout.style.top = `${top}px`;
    shout.style.setProperty('--tail', `${Math.max(28, Math.min(w - 28, cx - left))}px`);
    shoutUntil = t + 4500;
  }
  document.body.appendChild(host);
  const ctx = cv.getContext('2d');
  // The chain scream (the user's request, 2026-12-18): at 1:00 on the chain timer the screen
  // zooms in on his face, shaking, mouth wide open. The scene is drawn here first, then blown up.
  const zoomCv = document.createElement('canvas'); zoomCv.width = 64; zoomCv.height = 48;
  const zctx = zoomCv.getContext('2d');
  let screamUntil = 0, screamAt = 0, nextScream = 0;
  const SCREAM_MS = 2600;
  const bctx = bcv.getContext('2d');

  // ---- Speech ----
  let sayUntil = 0;
  let nextIdle = now() + 20 * SEC;
  function say(text, ms = 4000, big = false) {
    sayBox.textContent = text;
    sayBox.className = `say on${big ? ' big' : ''}`;
    sayUntil = now() + ms;
    nextIdle = now() + 40 * SEC + Math.random() * 50 * SEC;
  }

  // ---- Animation state ----
  let anim = null; // { kind: 'eat'|'treat'|'brush'|'pet'|'med'|'refuse'|'yawn', until, t0 }
  let parts = []; // floating hearts / sparks: { kind, x, y, vx, vy, until }
  let game = null; // the laser game
  let blinkUntil = 0, nextBlink = 0, lookDir = '', lookUntil = 0, nextLook = 0;
  const flyX = e => (e < 3300 ? -6 + (e / 3300) * 44 : 38 + (e - 3300) / 60);
  // Idle animations: after a quiet spell, one that suits his mood and where he is.
  let nextIdleAnim = now() + 15 * SEC;
  const IDLE_MS = { dance: 3600, lick: 3000, wash: 2600, butterfly: 5600, yawn: 1500, play: 3400 };
  function idleAnim(t) {
    const tv = tornView(t);
    const m = mood(S);
    let pool = [];
    if (tv.kind === 'flying') pool = [];
    else if (guestShown(t) && !['hospital', 'jail'].includes(tv.kind) && !['sick', 'hungry', 'sleep'].includes(m)) pool = ['play', 'play', 'dance', 'lick'];
    else if (tv.kind === 'hospital' || tv.kind === 'jail') pool = ['lick', 'wash'];
    else if (m === 'happy') pool = ['dance', 'dance', 'butterfly', 'lick', 'wash'];
    else if (m === 'ok') pool = ['dance', 'butterfly', 'lick', 'wash'];
    else if (m === 'grumpy' || m === 'scruffy') pool = ['lick', 'wash'];
    else if (m === 'sleepy') pool = ['yawn', 'lick'];
    if (!pool.length) return;
    const k = pick(pool);
    start(k, IDLE_MS[k]);
    if (k === 'dance') { for (let i = 0; i < 4; i++) parts.push({ kind: 'note', alt: i % 2, x: CX + (i % 2 ? 28 : 2), y: CY + 8, vx: (i % 2 ? 3 : -3), vy: -7, t0: t + i * 800, until: t + 1500 + i * 800 }); if (Math.random() < 0.5) say(pick(['♪ ♫', '*dances*', 'mrrp mrrp ♪']), 2500); }
    if (k === 'play') burst('heart', 3, 32, 16);
    if (k === 'butterfly') setTimeout(() => { if (anim && anim.kind === 'butterfly') say(pick(['Butterfly!', 'So close', '!!']), 1800); }, 3150);
  }
  let mode = 'main'; // 'main' | 'feed' | 'game'
  function start(kind, ms) { anim = { kind, t0: now(), until: now() + ms }; }
  function burst(kind, n, x, y) {
    const t = now();
    for (let i = 0; i < n; i++) parts.push({ kind, x: x + (Math.random() * 16 - 8), y: y + Math.random() * 4, vx: (Math.random() - 0.5) * 3, vy: -6 - Math.random() * 6, t0: t + i * 120, until: t + 1300 + i * 120 });
  }

  // ---- Actions ----
  function act(name, arg) {
    nextIdleAnim = Math.max(nextIdleAnim, now() + 25 * SEC);
    if (name === 'feed') return commit(s => {
      if (s.asleep) return say('Zzz');
      if (arg === 'treat') {
        if (s.treats <= 0) return say(`No treats. Next in ${dur(s.treatAt + 2 * HOUR - now())}`);
        if (s.food >= 98) { start('refuse', 1200); return say('Full'); }
        if (s.treats === 3) s.treatAt = now();
        s.treats--; s.food = clamp(s.food + 8); s.fun = clamp(s.fun + 12); s.count.treats++;
        addXp(s, 2); dayBonus(s); start('treat', 2000); say(pick(['Fishy!', 'Yum', 'More?']));
      } else {
        if (s.food >= 95) { start('refuse', 1200); return say('Full'); }
        s.food = clamp(s.food + 30); s.count.fed++;
        addXp(s, 2); dayBonus(s); start('eat', 2400); say(pick(['Om nom', 'Crunch crunch', 'Finally']));
      }
      setMode('main');
    });
    if (name === 'clean') return commit(s => {
      if (s.asleep) return say('Zzz');
      if (!s.hairballs.length && s.clean >= 95) return say('Already clean');
      s.clean = clamp(s.clean + 45); s.hairballs = []; s.count.cleans++;
      addXp(s, 3); dayBonus(s); start('brush', 1800); say(pick(['*purrs*', 'Ahh', 'So shiny']));
    });
    if (name === 'lights') return commit(s => {
      s.lightsOff = !s.lightsOff;
      if (s.lightsOff && s.rest < 95) { s.asleep = true; say('Night night'); }
      else if (s.lightsOff) say("Can't sleep");
      else if (s.asleep) { s.asleep = false; say(s.rest < 50 ? 'Hmph' : '*stretches*'); }
    });
    if (name === 'med') return commit(s => {
      if (!s.sick) return say('Not sick');
      s.sick = false; s.neglect = 0; s.count.meds++;
      addXp(s, 3); dayBonus(s); start('med', 1800); say('Yuck');
    });
    if (name === 'pet') return commit(s => {
      const t = now();
      s.count.pets++;
      if (t - s.petAt > 2 * MIN) { s.fun = clamp(s.fun + 3); s.petAt = t; }
      if (t - s.petXpAt > 10 * MIN) { s.petXpAt = t; addXp(s, 1); dayBonus(s); }
      if (tornView(t).kind === 'hospital' && t - s.petAt < 50) s.fun = clamp(s.fun + 3);
      start('pet', 1400);
      burst('heart', 3, 32, 14);
      if (!s.asleep) say(pick(['prrrr', '*purrs*', 'mrrp', '*head bonk*']), 2500);
    });
    if (name === 'play') return commit(s => {
      if (s.asleep) return say('Zzz');
      if (s.sick) return say('Too sick to play');
      if (s.rest < 10) return say('Too tired');
      startGame();
    });
  }

  // ---- The laser game: tap Pounce when the dot is in front of his paws. Five rounds, faster each time ----
  const ZONE = [25, 38];
  const SPEEDS = [0.42, 0.55, 0.7, 0.85, 1.05]; // back-and-forth trips a second
  function startGame() {
    game = { round: 0, hits: 0, t0: now(), phase: 'run', jumpAt: 0, result: '' };
    setMode('game');
    say('Tap Pounce when the dot is by the paws', 3500);
  }
  function dotX(t) {
    const p = ((t - game.t0) / 1000) * SPEEDS[game.round];
    const tri = 1 - Math.abs((p % 1) * 2 - 1);
    return 4 + tri * 54;
  }
  function pounce() {
    if (!game || game.phase !== 'run') return;
    const t = now();
    const x = dotX(t) + 1;
    const hit = x >= ZONE[0] && x <= ZONE[1];
    game.phase = 'jump';
    game.jumpAt = t;
    game.dot = x;
    game.hit = hit;
    if (hit) { game.hits++; burst('heart', 2, 32, 26); say(pick(['Got it!', 'Gotcha', 'Mine!']), 1200); } else say(pick(['Missed', 'Too slow', 'Where did it go?']), 1200);
    setTimeout(() => {
      if (!game) return;
      game.round++;
      if (game.round >= SPEEDS.length) return endGame();
      game.phase = 'run';
      game.t0 = now() - Math.random() * 1500;
    }, 900);
  }
  function endGame(quit = false) {
    if (!game) return;
    const hits = game.hits, rounds = game.round;
    game = null;
    setMode('main');
    if (quit && !rounds) return;
    commit(s => {
      s.fun = clamp(s.fun + hits * 6 + (hits === 5 ? 10 : 0));
      s.rest = clamp(s.rest - 5);
      s.count.games++;
      if (hits >= 3) s.count.wins++;
      addXp(s, hits * 2 + 1);
      dayBonus(s);
    });
    say(quit ? `${hits}/${rounds}` : hits === 5 ? '5/5! Perfect!' : `${hits}/5`, 3500, hits === 5);
    if (hits >= 3) start('pet', 1400);
  }

  // ---- Drawing ----
  const CX = 16, CY = 10;
  const FLY_X = 23, FLY_Y = 14;
  // On a playdate both cats fly (the user's request, 2026-12-27): yours ahead and above, the visitor behind and below.
  const FLY_GUEST = { x: 12, y: 27 };
  const flyAt = gv => (gv ? { x: 33, y: 5 } : { x: FLY_X, y: FLY_Y });
  const onFlyer = (p, x, y) => x >= p.x - 5 && x <= p.x + 28 && y >= p.y - 2 && y <= p.y + 17;
  // Chain warnings (shout, scream, panic) only for a chain above 10 hits (the user's rule, 2026-12-18).
  const warnChain = ch => !!ch && ch.n > 10;
  let previewFly = 0;
  const flyPose = (s, t, tv) => tv.kind === 'flying' && !s.asleep && !game;
  function faceFor(s, t, tv) {
    const m = mood(s);
    const L = { pose: s.asleep ? 'loaf' : 'sit', eyes: 'open', mouth: 'w', blush: false, sick: s.sick, tail: Math.floor(t / 700) % 2, outfit: s.outfit, over: {}, coat: s.coat || 'grey', eyeCol: s.eyeCol || 'green' };
    if (m === 'happy') { L.blush = true; }
    if (m === 'hungry') { L.eyes = 'sad'; L.mouth = 'frown'; }
    if (m === 'grumpy') { L.eyes = 'grumpy'; L.mouth = 'flat'; L.tail = Math.floor(t / 300) % 2; }
    if (m === 'scruffy') { L.eyes = 'half'; L.mouth = 'flat'; }
    if (m === 'sleepy') { L.eyes = 'half'; L.tail = 0; }
    if (m === 'sick') { L.eyes = 'half'; L.mouth = 'flat'; L.over.thermo = true; L.over.sweat = true; L.tail = 0; }
    if (m === 'sleep') { L.eyes = 'shut'; L.mouth = 'w'; }
    if (tv.kind === 'hospital') { L.over.bandage = true; if (!s.asleep) L.eyes = 'sad'; }
    if (tv.kind === 'jail' && !s.asleep && m !== 'sick') { L.eyes = 'grumpy'; L.mouth = 'flat'; }
    if (tv.kind === 'flying') { L.over.pillow = true; }
    if (tv.chain && !s.asleep) { L.over.flag = true; if (warnChain(tv.chain) && tv.chain.left < 60 * SEC) { L.eyes = 'wide'; L.mouth = 'o'; L.over.sweat = true; } }
    if (t < screamUntil && !s.asleep) { L.eyes = 'yell'; L.mouth = 'scream'; L.blush = false; L.over.sweat = false; }
    if (!s.asleep && L.eyes === 'open') {
      if (t < blinkUntil) L.eyes = 'blink';
      else if (t < lookUntil) L.eyes = lookDir;
      else if (guestShown(t) && Math.floor(t / 2600) % 3 === 0) L.eyes = 'lookR';
    }
    if (anim && t < anim.until && !s.asleep) {
      const k = anim.kind;
      if (k === 'eat' || k === 'treat') { L.eyes = 'happy'; L.mouth = Math.floor((t - anim.t0) / 220) % 2 ? 'chompA' : 'chompB'; L.blush = true; }
      if (k === 'brush') { L.eyes = 'happy'; L.mouth = 'w'; L.blush = true; }
      if (k === 'pet') { L.eyes = (t - anim.t0) < 700 ? 'heart' : 'happy'; L.mouth = 'open'; L.blush = true; }
      if (k === 'med') { L.eyes = 'squint'; L.mouth = 'tongue'; }
      if (k === 'refuse') { L.eyes = 'grumpy'; L.mouth = 'flat'; }
      if (k === 'yawn') { L.eyes = 'shut'; L.mouth = 'yawn'; }
      const e = t - anim.t0;
      if (k === 'dance') {
        const beat = Math.floor(e / 330);
        L.eyes = 'happy'; L.mouth = 'open'; L.blush = true; L.tail = beat % 2;
        L.dx = beat % 2 ? 2 : -2; L.dy = (e % 330) < 140 ? -2 : 0;
      }
      if (k === 'play') {
        const beat = Math.floor(e / 420);
        L.eyes = 'happy'; L.mouth = 'open'; L.blush = true; L.tail = beat % 2;
        L.dy = beat % 2 === 0 && (e % 420) < 210 ? -3 : 0;
      }
      if (k === 'lick') {
        const lick = Math.floor(e / 260) % 2;
        L.eyes = 'shut'; L.mouth = lick ? 'tongue' : 'w'; L.paw = { x: 9, y: 13 + (lick ? 0 : 1) };
      }
      if (k === 'wash') {
        const a = e / 180;
        L.eyes = 'shut'; L.mouth = 'w'; L.paw = { x: 6 + Math.round(Math.cos(a)), y: 8 + Math.round(Math.sin(a)) };
      }
      if (k === 'butterfly') {
        const bx = flyX(e);
        if (e > 3100 && e < 3550) { L.dy = -Math.round(Math.sin(((e - 3100) / 450) * Math.PI) * 4); L.eyes = 'wide'; L.mouth = 'open'; }
        else if (e >= 3550) { L.eyes = e < 4300 ? 'blink' : 'lookR'; L.mouth = 'w'; }
        else L.eyes = bx < 24 ? 'lookL' : bx > 40 ? 'lookR' : 'open';
      }
    }
    if (game) {
      const x = game.phase === 'run' ? dotX(t) : game.dot;
      L.eyes = x < 24 ? 'lookL' : x > 40 ? 'lookR' : 'open';
      L.mouth = game.phase === 'jump' && game.hit ? 'open' : 'w';
      if (t < blinkUntil && game.phase !== 'run') L.eyes = 'blink';
    }
    return L;
  }
  // The visiting cat: looks at yours, blinks on its own beat, joins in with dancing and playing.
  function guestLook(t, v) {
    const o = v.other;
    const L = { pose: 'sit', eyes: 'lookL', mouth: 'w', blush: true, tail: Math.floor((t + 350) / 800) % 2, coat: o.coat, eyeCol: o.eyeCol, outfit: o.outfit || {}, over: {} };
    if ((t % 4300) < 160) L.eyes = 'blink';
    else if (Math.floor(t / 3100) % 3 === 1) L.eyes = 'open';
    if (anim && t < anim.until && (anim.kind === 'dance' || anim.kind === 'play')) { L.eyes = 'happy'; L.mouth = 'open'; }
    if (S.asleep) { L.eyes = 'half'; L.mouth = 'w'; }
    return L;
  }
  function guestDy(t) {
    if (!anim || t >= anim.until) return 0;
    const e = t - anim.t0;
    if (anim.kind === 'play') { const beat = Math.floor(e / 420); return beat % 2 === 1 && (e % 420) < 210 ? -3 : 0; }
    if (anim.kind === 'dance') return (e % 330) < 140 ? -2 : 0;
    return 0;
  }
  function room(c, s, t, tv) {
    const dark = s.lightsOff;
    const hourUTC = new Date(t).getUTCHours();
    const night = dark || hourUTC < 6 || hourUTC >= 20;
    if (tv.kind === 'flying') {
      const sky = c.createLinearGradient(0, 0, 0, 48);
      sky.addColorStop(0, night ? '#1b2a52' : '#7fc3ef'); sky.addColorStop(1, night ? '#3a4d80' : '#d5eefb');
      c.fillStyle = sky; c.fillRect(0, 0, 64, 48);
      // Flying (awake): clouds rush past; asleep, he naps on a cloud.
      const zoom = !s.asleep && !game;
      const sh = (t / (zoom ? 22 : 90)) % 90;
      for (const [x0, y0] of [[0, 6], [40, 16], [70, 30], [20, 38]]) spr(c, PROP.cloud, Math.round(((x0 - sh) % 90 + 90) % 90 - 16), y0);
      if (zoom) {
        c.fillStyle = night ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.7)';
        for (const [x0, y0, w] of [[10, 10, 5], [55, 24, 4], [35, 41, 6], [80, 33, 3]]) c.fillRect(Math.round(((x0 - sh * 2.4) % 90 + 90) % 90 - 10), y0, w, 1);
      } else for (const x of guestShown(t) ? [0, 31] : [CX]) { spr(c, PROP.cloud, x + 8, CY + 33); spr(c, PROP.cloud, x + 14, CY + 34); }
      return;
    }
    let wall = '#f1e4cf', floor = '#d6bf9b', line = '#bfa47c';
    if (tv.kind === 'abroad' && SOUVENIR[tv.place]) wall = SOUVENIR[tv.place].wall;
    if (tv.kind === 'hospital') { wall = '#dff1ec'; floor = '#c2ddd5'; line = '#a6c6bc'; }
    if (tv.kind === 'jail') { wall = '#bdbab3'; floor = '#8f8c85'; line = '#77746e'; }
    c.fillStyle = wall; c.fillRect(0, 0, 64, 38);
    c.fillStyle = floor; c.fillRect(0, 38, 64, 10);
    c.fillStyle = line; c.fillRect(0, 38, 64, 1);
    if (tv.kind === 'hospital') spr(c, PROP.cross, 53, 6);
    else if (tv.kind === 'abroad' && SOUVENIR[tv.place]) {
      // A shelf with the newest souvenir from here (Torn's own picture).
      c.fillStyle = '#b58a5a'; c.fillRect(46, 17, 18, 2);
      const got = (SOUVENIR_ITEMS[tv.place] || []).filter(([id]) => s.items && s.items[id]).sort((a, b) => s.items[b[0]] - s.items[a[0]]);
      const im = got.length ? shelfImg(got[0][0]) : null;
      if (im && im.complete && im.naturalWidth) { c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(im, 25, 0, 50, 50, 49, 4, 13, 13); c.imageSmoothingEnabled = false; }
    } else if (tv.kind !== 'jail') {
      // A window: day or night by Torn time.
      c.fillStyle = '#8b6a45'; c.fillRect(3, 5, 14, 13);
      c.fillStyle = night ? '#24305a' : '#a8dcf6'; c.fillRect(4, 6, 12, 11);
      c.fillStyle = '#8b6a45'; c.fillRect(9, 6, 1, 11); c.fillRect(4, 11, 12, 1);
      if (night) { c.fillStyle = '#f3e6a0'; c.fillRect(13, 7, 2, 2); c.fillStyle = '#ffffff'; c.fillRect(6, 8, 1, 1); c.fillRect(11, 14, 1, 1); }
      else { c.fillStyle = '#ffffff'; c.fillRect(5, 8, 3, 1); c.fillRect(11, 13, 4, 1); }
    }
  }
  function draw() {
    const t0 = now();
    if (t0 < screamUntil) {
      // Draw the scene off-screen, then show the face blown up (in, hold with a shake, out).
      drawScene(zctx);
      const e = t0 - screamAt, k = Math.min(1, e / 250, (screamUntil - t0) / 300);
      const z = 1 + 1.5 * Math.max(0, k);
      const tvz = t0 < previewFly ? { kind: 'flying' } : tornView(t0);
      const flying = flyPose(S, t0, tvz);
      const fp = flyAt(guestShown(t0));
      const fx = flying ? fp.x + 21 : CX + 16, fy = flying ? fp.y + 9 : CY + 11; // the middle of his face
      const w = 64 / z, h = 48 / z;
      const j = k > 0.6 ? () => Math.round((Math.random() - 0.5) * 3) : () => 0;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 64, 48);
      ctx.drawImage(zoomCv, Math.max(0, Math.min(64 - w, fx - w / 2)), Math.max(0, Math.min(48 - h, fy - h / 2)), w, h, j(), j(), 64, 48);
      return;
    }
    drawScene(ctx);
  }
  function drawScene(ctx) {
    const t = now();
    const s = S;
    let tv = tornView(t);
    // Preview flight (Wardrobe): looks like a flight for a few seconds.
    if (t < previewFly) tv = { ...tv, kind: 'flying', place: tv.place || 'Japan' };
    const c = ctx;
    c.clearRect(0, 0, 64, 48);
    room(c, s, t, tv);
    if (tv.kind !== 'flying') for (const i of s.hairballs) spr(c, PROP.hairball, SLOTS[i], 39, false, catPal(s.coat, s.eyeCol));
    if (game) {
      spr(c, PROP.paw, ZONE[0] + 1, 42); spr(c, PROP.paw, ZONE[1] - 5, 42);
      if (game.phase === 'run') spr(c, PROP.dot, Math.round(dotX(t)), 42);
      else if (!game.hit) spr(c, PROP.dot, Math.round(game.dot), 42);
    }
    const busy = anim && t < anim.until;
    if (busy && (anim.kind === 'eat' || anim.kind === 'treat' || anim.kind === 'refuse')) {
      const full = (t - anim.t0) < (anim.until - anim.t0) * 0.6;
      spr(c, anim.kind === 'treat' ? PROP.fish : full ? PROP.bowlFull : PROP.bowl, 4, 38);
    }
    if (busy && anim.kind === 'med') spr(c, PROP.pill, 8, 40);
    const L = faceFor(s, t, tv);
    let y = CY;
    if (game && game.phase === 'jump') { const p = (t - game.jumpAt) / 350; if (p < 1) y -= Math.round(Math.sin(p * Math.PI) * 4); }
    if (flyPose(s, t, tv)) {
      // Flying: the trail streams out behind, then the cat, bobbing.
      const gv = guestShown(t);
      const fp = flyAt(gv);
      if (gv) {
        // The visitor flies along on its own beat, on its owner's flying body and trail.
        const o = gv.other, gt = t + 230;
        const gy = FLY_GUEST.y + Math.round(Math.sin(gt / 160) * 1.5);
        drawTrail(c, gt, FLY_GUEST.x + 1, gy + 2, o.trail || 'rainbow', o.trailColor, o.shell || shellColors()[1]);
        drawFlyer(c, FLY_GUEST.x, gy, guestLook(t, gv), gt, o.flyBody || 'xanax');
      }
      const by = fp.y + Math.round(Math.sin(t / 160) * 1.5);
      drawTrail(c, t, fp.x + 1, by + 2, s.trail || 'rainbow', s.trailColor, shellColors()[1]);
      drawFlyer(c, fp.x, by, L, t, s.flyBody || 'xanax');
    } else {
      // A playdate: the visitor sits on the right, your cat moves over to the left.
      const gv = guestShown(t);
      // In the air (yours asleep on a cloud) the visitor lies on a cloud beside it.
      if (gv) drawCat(c, 31 - (L.dx || 0), CY + guestDy(t), Object.assign(guestLook(t, gv), tv.kind === 'flying' ? { pose: 'loaf' } : {}));
      drawCat(c, (gv ? 0 : CX) + (L.dx || 0), y + (L.dy || 0), L);
    }
    if (busy && anim.kind === 'butterfly') {
      const e = t - anim.t0;
      const by = e < 3300 ? 15 + Math.sin(e / 300) * 5 : 15 - (e - 3300) / 90;
      spr(c, Math.floor(e / 140) % 2 ? PROP.flyB : PROP.flyA, Math.round(flyX(e)), Math.round(by));
    }
    if (tv.kind === 'jail') {
      c.fillStyle = '#5d636e';
      for (let x = 3; x < 64; x += 8) c.fillRect(x, 0, 2, 48);
      c.fillRect(0, 4, 64, 2); c.fillRect(0, 40, 64, 2);
      c.fillStyle = '#8a909a';
      for (let x = 3; x < 64; x += 8) c.fillRect(x, 0, 1, 48);
    }
    if (s.lightsOff) { c.fillStyle = 'rgba(8,12,38,0.62)'; c.fillRect(0, 0, 64, 48); }
    if (s.asleep) {
      const p = (t / 900) % 3;
      spr(c, PROP.zs, 46, 17 - Math.floor(p * 2));
      if (p > 1) spr(c, PROP.z, 51, 9 - Math.floor((p - 1) * 2));
    }
    if (busy && anim.kind === 'brush') {
      for (let i = 0; i < 4; i++) { const a = (t - anim.t0) / 250 + i * 1.6; spr(c, PROP.spark, Math.round(CX + 15 + Math.cos(a) * 16), Math.round(CY + 18 + Math.sin(a) * 11)); }
    }
    // Thought bubble: energy or nerve full (not while asleep, flying, in hospital or jail).
    if (!s.asleep && !game && !['flying', 'hospital', 'jail'].includes(tv.kind)) {
      const eFull = tv.energy && tv.energy.max && tv.energy.cur >= tv.energy.max;
      const nFull = tv.nerve && tv.nerve.max && tv.nerve.cur >= tv.nerve.max;
      if (eFull || nFull) {
        c.fillStyle = '#ffffff'; c.fillRect(48, 3, 13, 8); c.fillRect(49, 2, 11, 10);
        c.fillRect(46, 12, 2, 2); c.fillRect(44, 15, 1, 1);
        spr(c, eFull ? PROP.dumbbell : PROP.mask, eFull ? 50 : 50, 5);
      }
    }
    parts = parts.filter(p => t < p.until);
    for (const p of parts) {
      if (t < p.t0) continue;
      const a = (t - p.t0) / 1000;
      spr(c, p.kind === 'heart' ? PROP.heart : p.kind === 'note' ? (p.alt ? PROP.note2 : PROP.note) : PROP.spark, Math.round(p.x + p.vx * a), Math.round(p.y + p.vy * a));
    }
    // The minimised bubble: his face.
    if (!ui.open) {
      bctx.clearRect(0, 0, 32, 20);
      const B = Object.assign({}, L, { pose: 'sit' });
      bctx.save(); bctx.translate(0, -1); drawCat(bctx, 0, 0, B); bctx.restore();
    }
  }

  // ---- The panel's text and buttons ----
  function setMode(m) { mode = m; renderActs(); }
  function button(text, fn, cls = '') { const b = el('button', `btn ${cls}`, text); b.addEventListener('click', e => { e.stopPropagation(); fn(); }); return b; }
  // Two rows of buttons: three across the egg's wide part, two below where it narrows.
  function renderActs() {
    acts.replaceChildren();
    acts2.replaceChildren();
    acts.className = 'acts';
    acts2.className = 'acts r2';
    if (mode === 'game') {
      acts.classList.add('two');
      acts.append(button('Pounce!', pounce, 'go'), button('Quit', () => endGame(true)));
      acts2.classList.add('hide');
      return;
    }
    if (mode === 'feed') {
      acts.append(button('Kibble', () => act('feed', 'kibble')), button(`Treat ×${S.treats}`, () => act('feed', 'treat')), button('Back', () => setMode('main')));
      acts2.classList.add('hide');
      return;
    }
    acts.append(
      button('Feed', () => setMode('feed')),
      button('Play', () => act('play')),
      button('Clean', () => act('clean'), S.hairballs.length >= 2 ? 'hot' : ''),
    );
    const lights = button(S.lightsOff ? 'Wake' : 'Sleep', () => act('lights'));
    lights.title = S.lightsOff ? 'Lights on' : 'Lights off';
    acts2.append(lights, S.sick ? button('Meds', () => act('med'), 'hot') : button('Pet', () => act('pet')));
  }
  let lastActsKey = '';
  function render() {
    const t = now();
    const s = S;
    title.textContent = petName(s);
    title.className = petName(s).length > 11 ? 'long' : '';
    bubble.title = petName(s);
    meta.textContent = `Day ${Math.floor((t - s.born) / DAY) + 1} · Lv ${s.level}`;
    if (!s.named && !namebox.classList.contains('on')) openNaming();
    const a = xpFor(s.level), b = xpFor(s.level + 1);
    xpFill.style.width = `${Math.min(100, ((s.xp - a) / (b - a)) * 100)}%`;
    for (const [k] of BAR_DEF) barEls[k].style.width = `${s[k]}%`;
    const tv = tornView(t);
    chips.replaceChildren();
    const chip = (text, href, warn) => { const c = el(href ? 'a' : 'span', `chip${warn ? ' warn' : ''}`, text); if (href) { c.href = href; } chips.appendChild(c); return c; };
    if (updateReady()) {
      const u = chip(`Update to ${upd.latest}`, UPD.install);
      u.classList.add('upd'); u.target = '_blank'; u.rel = 'noopener';
      const x = el('button', 'chip', '✕'); x.title = 'Hide until the next version';
      x.addEventListener('click', e => { e.stopPropagation(); upd.dismissed = upd.latest; store.set('upd', upd); render(); });
      chips.appendChild(x);
    }
    if (tv.kind === 'flying') chip(`✈ ${tv.place || '…'}${tv.left ? ` · ${dur(tv.left)}` : ''}`);
    if (tv.kind === 'abroad') chip(`In ${tv.place || 'a foreign country'}`);
    if (tv.kind === 'hospital') chip(`Hospital${tv.left ? ` · ${dur(tv.left)}` : ''}`);
    if (tv.kind === 'jail') chip(`Jail${tv.left ? ` · ${dur(tv.left)}` : ''}`);
    if (tv.chain) chip(`Chain ${tv.chain.n.toLocaleString()} · ${mmss(tv.chain.left)}`, null, warnChain(tv.chain) && tv.chain.left < 60 * SEC).dataset.chain = '1';
    if (tv.energy && tv.energy.max && tv.energy.cur >= tv.energy.max) chip('Energy full', 'https://www.torn.com/gym.php');
    if (tv.nerve && tv.nerve.max && tv.nerve.cur >= tv.nerve.max) chip('Nerve full', 'https://www.torn.com/page.php?sid=crimes');
    // Playdates: a choice to make, invites waiting, the visitor here now.
    const openFriends = c => { c.style.cursor = 'pointer'; c.addEventListener('click', e => { e.stopPropagation(); openSheet('friends'); }); };
    if (PD.choice) { const c = chip('Pick a cat to keep', null, true); openFriends(c); }
    const inc = PD.state && PD.state.incoming ? PD.state.incoming.length : 0;
    if (inc) { const c = chip(inc === 1 ? `${PD.state.incoming[0].from.name} wants to play` : `${inc} playdate invites`); c.classList.add('upd'); openFriends(c); }
    const gvc = visitNow(t);
    if (gvc) { const c = chip(`${gvc.other.name} · ${dur(local(gvc.endAt) - t)}`); openFriends(c); }
    if (s.sick) chip('Sick', null, true);
    const k = `${mode}|${s.sick}|${s.lightsOff}|${s.treats}|${s.hairballs.length >= 2}`;
    if (k !== lastActsKey) { lastActsKey = k; renderActs(); }
    bdot.className = `dot${needsCare(s) || updateReady() || inc || PD.choice ? ' on' : ''}`;
    const sh = shellColors();
    const dk = lum(sh[0]) < 0.45;
    for (const e of [panel, bubble]) {
      e.style.setProperty('--s1', sh[0]); e.style.setProperty('--s2', sh[1]); e.style.setProperty('--ink', sh[2]);
      e.style.setProperty('--kb', sh[3]); e.style.setProperty('--ke', sh[4]);
      e.style.setProperty('--kh', dk ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.85)');
      e.style.setProperty('--emb', dk ? '0 -1px 0 rgba(0,0,0,.55)' : '0 1px 0 rgba(255,255,255,.55)');
      e.style.setProperty('--chip', dk ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.13)');
    }
    if (sheet.classList.contains('on')) renderSheet();
  }

  const shellColors = () => (ui.shell === 'custom' ? shellFrom(ui.shellColor || '#a48ddc') : SHELLS[ui.shell] || SHELLS.lilac);

  // ---- Naming (a new pet) ----
  function openNaming() {
    closeSheet();
    namebox.replaceChildren();
    const pc = el('canvas'); pc.width = 32; pc.height = 20;
    drawCat(pc.getContext('2d'), 0, -1, { pose: 'sit', eyes: 'happy', mouth: 'open', blush: true, tail: 0, coat: S.coat || 'grey', eyeCol: S.eyeCol || 'green', outfit: {}, over: {} });
    const inp = el('input'); inp.maxLength = NAME_MAX; inp.placeholder = 'Toulouse'; inp.autocomplete = 'off'; inp.spellcheck = false;
    const done = () => {
      const name = cleanName(inp.value) || 'Toulouse';
      namebox.classList.remove('on'); lower.style.visibility = '';
      commit(c => { c.name = name; c.named = true; });
      say(`Hello! I'm ${name}`, 5000, true);
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(); });
    namebox.append(pc, el('b', '', 'Name your new cat'), inp, button('Done', done));
    // A new device: bring your saved cat from the server instead.
    if (SERVER_OK && !pdSession) {
      const note = el('div', 'note');
      const link = el('button', 'linkbtn', 'Already have a cat? Sign in');
      link.addEventListener('click', async () => {
        if (!key) { note.textContent = 'Add your API key in Settings first (⋯ after naming).'; return; }
        link.disabled = true; note.textContent = 'Signing in…';
        await pdLogin();
        link.disabled = false;
        if (!namebox.classList.contains('on')) return;
        note.textContent = PD.err || (pdSession ? 'No saved cat yet: name this one.' : '');
      });
      namebox.append(link, note);
    }
    namebox.classList.add('on');
    lower.style.visibility = 'hidden';
    setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (e) { /* PDA */ } }, 50);
  }

  // ---- Wardrobe, album, settings ----
  let sheetTab = 'wardrobe';
  const howOpen = {}; // which How-it-works notes are open (kept while the Album redraws)
  let resetArmed = 0;
  function openSheet(tab) { sheetTab = tab; sheet.classList.add('on'); lower.style.visibility = 'hidden'; renderSheet(true); }
  function closeSheet() { sheet.classList.remove('on'); if (!namebox.classList.contains('on')) lower.style.visibility = ''; }
  function renderSheet(force = false) {
    const focused = root.activeElement && root.activeElement.tagName === 'INPUT';
    if (focused && !force) return;
    // Rebuilding keeps the scroll position on the same tab (tapping a choice mustn't jump to the top).
    const old = sheet.querySelector('.body');
    const keepScroll = old && sheet.dataset.tab === sheetTab ? old.scrollTop : 0;
    sheet.dataset.tab = sheetTab;
    sheet.replaceChildren();
    const tabs = el('div', 'tabs');
    for (const [id, label] of [['wardrobe', 'Wardrobe'], ['friends', 'Friends'], ['album', 'Album'], ['settings', 'Settings']]) {
      const b = el('button', `tab${sheetTab === id ? ' on' : ''}`, label);
      b.addEventListener('click', () => { sheetTab = id; renderSheet(true); });
      tabs.appendChild(b);
    }
    const close = el('button', 'iconbtn', '✕');
    close.addEventListener('click', closeSheet);
    tabs.appendChild(close);
    const body = el('div', 'body');
    sheet.append(tabs, body);
    const s = S;
    if (sheetTab === 'wardrobe') {
      body.appendChild(el('div', 'slot', 'Coat'));
      const cg = el('div', 'coats');
      for (const [id, c] of Object.entries(COATS)) {
        const b = el('button', `coat${(s.coat || 'grey') === id ? ' on' : ''}`);
        const pc = el('canvas'); pc.width = 32; pc.height = 20;
        drawCat(pc.getContext('2d'), 0, -1, { pose: 'sit', eyes: 'open', mouth: 'w', tail: 0, coat: id, eyeCol: c.eyes, outfit: {}, over: {} });
        b.append(pc, el('span', '', c.name));
        b.addEventListener('click', () => commit(x => { x.coat = id; x.eyeCol = c.eyes; }));
        cg.appendChild(b);
      }
      body.appendChild(cg);
      body.appendChild(el('div', 'slot', 'Eyes'));
      const eg = el('div', 'swatches');
      for (const [id, col] of Object.entries(EYE_COLS)) {
        const b = el('button', `eye${(s.eyeCol || 'green') === id ? ' on' : ''}`);
        b.style.background = id === 'odd' ? `linear-gradient(90deg, ${EYE_COLS.blue} 50%, ${EYE_COLS.yellow} 50%)` : col;
        b.title = id === 'odd' ? 'Odd eyes' : id[0].toUpperCase() + id.slice(1);
        b.addEventListener('click', () => commit(x => { x.eyeCol = id; }));
        eg.appendChild(b);
      }
      body.appendChild(eg);
      body.appendChild(el('div', 'slot', 'Shell'));
      const sw = el('div', 'swatches');
      const cur = ui.shell || 'lilac';
      for (const [id, c] of Object.entries(SHELLS)) {
        const b = el('button', `sw${cur === id ? ' on' : ''}`);
        b.style.background = `linear-gradient(165deg, ${c[0]}, ${c[1]})`;
        b.title = id[0].toUpperCase() + id.slice(1);
        b.addEventListener('click', () => { ui.shell = id; saveUi(); render(); renderSheet(true); });
        sw.appendChild(b);
      }
      // Any colour: the system colour picker, previewed live on the egg.
      const pick = el('label', `sw pick${cur === 'custom' ? ' on' : ''}`);
      pick.title = 'Any colour';
      if (cur === 'custom') pick.style.background = `linear-gradient(165deg, ${shellColors()[0]}, ${shellColors()[1]})`;
      const ci = el('input'); ci.type = 'color'; ci.value = ui.shellColor || '#a48ddc';
      ci.addEventListener('input', () => { ui.shell = 'custom'; ui.shellColor = ci.value; render(); pick.style.background = `linear-gradient(165deg, ${shellColors()[0]}, ${shellColors()[1]})`; });
      ci.addEventListener('change', () => { ui.shell = 'custom'; ui.shellColor = ci.value; saveUi(); render(); renderSheet(true); });
      pick.appendChild(ci);
      sw.appendChild(pick);
      body.appendChild(sw);
      // Flying body: the Torn item he rides on when you fly (kept with the cat, so on every device).
      body.appendChild(el('div', 'slot', 'Flying body'));
      const fb = el('div', 'trails');
      const curB = s.flyBody === 'cash' ? 'donator' : s.flyBody || 'xanax';
      for (const [id, label] of FLY_BODY_NAMES) {
        const b = el('button', `trail${curB === id ? ' on' : ''}`);
        b.title = label;
        const bc = el('canvas'); bc.width = 36; bc.height = 22; bc.style.setProperty('--ar', '36 / 22');
        const x3 = bc.getContext('2d');
        x3.fillStyle = '#7fc3ef'; x3.fillRect(0, 0, 36, 22);
        drawFlyer(x3, 10, 2, { coat: s.coat || 'grey', eyeCol: s.eyeCol || 'green', eyes: 'open' }, 0, id);
        b.append(bc, el('span', '', label));
        b.addEventListener('click', () => commit(x => { x.flyBody = id; }).then(() => renderSheet(true)));
        fb.appendChild(b);
      }
      body.appendChild(fb);
      // Flight trail: what streams out behind him when you fly (kept with the cat, so on every device).
      body.appendChild(el('div', 'slot', 'Flight trail'));
      const tg = el('div', 'trails');
      const curT = s.trail || 'rainbow';
      for (const [id, label] of TRAILS) {
        const b = el(id === 'custom' ? 'label' : 'button', `trail${curT === id ? ' on' : ''}`);
        b.title = label;
        const tc = el('canvas'); tc.width = 30; tc.height = 11;
        const x2 = tc.getContext('2d');
        x2.fillStyle = '#7fc3ef'; x2.fillRect(0, 0, 30, 9);
        drawTrail(x2, 0, 29, 1, id, s.trailColor, shellColors()[1]);
        b.append(tc, el('span', '', label));
        if (id === 'custom') {
          const ci = el('input'); ci.type = 'color'; ci.value = s.trailColor || '#e86fa8';
          ci.addEventListener('change', () => commit(x => { x.trail = 'custom'; x.trailColor = ci.value; }).then(() => renderSheet(true)));
          b.appendChild(ci);
        } else b.addEventListener('click', () => commit(x => { x.trail = id; }).then(() => renderSheet(true)));
        tg.appendChild(b);
      }
      body.appendChild(tg);
      const pr = el('div', 'row');
      pr.append(button('Preview flight', () => { previewFly = now() + 6 * SEC; closeSheet(); }));
      body.appendChild(pr);
      for (const [slot, label] of [['hat', 'Head'], ['neck', 'Neck'], ['face', 'Face']]) {
        body.appendChild(el('div', 'slot', label));
        const grid = el('div', 'grid');
        for (const o of OUTFITS.filter(x => x.slot === slot)) {
          const ok = unlocked(s, o);
          const b = el('button', `item${s.outfit[slot] === o.id ? ' on' : ''}`, ok ? o.name : o.lv ? `Lv ${o.lv}` : `${o.flights} flights`);
          b.disabled = !ok;
          if (!ok) b.title = o.name;
          b.addEventListener('click', () => commit(c => { c.outfit[slot] = c.outfit[slot] === o.id ? '' : o.id; }));
          grid.appendChild(b);
        }
        body.appendChild(grid);
      }
    } else if (sheetTab === 'friends') {
      renderFriends(body);
    } else if (sheetTab === 'album') {
      const all = COUNTRIES.flatMap(c => (SOUVENIR_ITEMS[c] || []).map(([id, name]) => ({ id, name, c })));
      const n = all.filter(x => s.items && s.items[x.id]).length;
      body.appendChild(el('div', 'slot', `Souvenirs ${n}/${all.length}`));
      const g = el('div', 'souv');
      for (const x of all) {
        const got = !!(s.items && s.items[x.id]);
        const d = el('div', got ? '' : 'no');
        const im = el('img'); im.src = itemImg(x.id); im.alt = ''; im.loading = 'lazy';
        d.append(im, document.createTextNode(got ? x.name : x.c));
        d.title = `${x.name} · ${x.c}${got ? '' : ' (not yet)'}`;
        g.appendChild(d);
      }
      body.appendChild(g);
      const C = s.count;
      const st = el('div', 'stats');
      for (const line of [
        `Age ${(n => `${n} day${n === 1 ? '' : 's'}`)(Math.floor((now() - s.born) / DAY) + 1)} · Level ${s.level} · ${Math.floor(s.xp)} XP`,
        `Fed ${C.fed} · Treats ${C.treats} · Brushed ${C.cleans}`,
        `Games ${C.games} (${C.wins} won) · Pets ${C.pets}`,
        `Flights ${C.flights} · Hospital ${C.hosp} · Jail ${C.jail}`,
        `Playdates ${C.playdates || 0} · Pals ${Object.keys(s.pals || {}).length}`,
      ]) st.appendChild(el('div', '', line));
      body.appendChild(st);
      // How it works (the user's request, 2026-12-14), with this cat's own numbers.
      const nextLv = s.level + 1, need = xpFor(nextLv);
      const unlock = OUTFITS.filter(o => o.lv === nextLv).map(o => o.name).join(', ');
      const later = OUTFITS.filter(o => o.lv && o.lv > s.level).sort((a, b) => a.lv - b.lv)[0];
      const howTo = (id, title, lines) => {
        const d = el('details', 'how');
        d.open = !!howOpen[id];
        d.addEventListener('toggle', () => { howOpen[id] = d.open; });
        d.appendChild(el('summary', '', title));
        for (const l of lines) d.appendChild(el('p', '', l));
        body.appendChild(d);
      };
      howTo('lv', 'How to level up', [
        `Next: Lv ${nextLv} at ${need.toLocaleString()} XP (${Math.max(0, Math.ceil(need - s.xp)).toLocaleString()} to go)${unlock ? ` · unlocks ${unlock}` : later ? ` · next unlock: ${later.name} at Lv ${later.lv}` : ''}.`,
        'XP: feed 2 · brush 3 · medicine 3 · laser game 2 a hit, +1 · pet 1 (every 10 min) · first care of the day +5 · landing abroad 5 · new souvenir 10 · playdate 8.',
        'Care that isn\'t needed (full, already clean) earns nothing.',
        `Pilot cap: after 10 flights together (${Math.min(10, C.flights)} so far).`,
      ]);
      howTo('souv', 'How souvenirs work', [
        `Land in a country with ${petName(s)}: the first time you get its Torn flower, then a plushie on each trip after (Hawaii and Japan only have a flower).`,
        'Needs Torn status on (Settings) and a Torn page open while you\'re abroad.',
      ]);
    } else {
      body.appendChild(el('div', 'slot', 'Name'));
      const nr = el('div', 'row');
      const ni = el('input'); ni.maxLength = NAME_MAX; ni.value = petName(s); ni.autocomplete = 'off'; ni.spellcheck = false;
      ni.style.flex = '1'; ni.style.width = 'auto'; ni.style.minWidth = '0';
      const rename = () => {
        const name = cleanName(ni.value);
        if (!name || name === petName(S)) { ni.value = petName(S); return; }
        commit(c => { c.name = name; c.named = true; }).then(() => { renderSheet(true); say(`I'm ${name} now!`, 4000, true); });
      };
      ni.addEventListener('keydown', e => { if (e.key === 'Enter') rename(); });
      nr.append(ni, button('Rename', rename));
      body.appendChild(nr);
      body.appendChild(el('div', 'slot', 'Torn status'));
      const lab = el('label', 'tg');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = ui.torn; cb.style.width = 'auto';
      cb.addEventListener('change', () => { ui.torn = cb.checked; saveUi(); render(); if (ui.torn) pollTorn(true); });
      lab.append(cb, document.createTextNode('React to my Torn status'));
      body.appendChild(lab);
      const lab2 = el('label', 'tg');
      const cb2 = el('input'); cb2.type = 'checkbox'; cb2.checked = ui.chainShout !== false; cb2.style.width = 'auto';
      cb2.addEventListener('change', () => { ui.chainShout = cb2.checked; saveUi(); if (!cb2.checked) { shout.className = 'shout'; shoutUntil = 0; } });
      lab2.append(cb2, document.createTextNode('Chain shout at 1:30'));
      body.appendChild(lab2);
      const lab3 = el('label', 'tg');
      const cb3 = el('input'); cb3.type = 'checkbox'; cb3.checked = ui.chainScream !== false; cb3.style.width = 'auto';
      cb3.addEventListener('change', () => { ui.chainScream = cb3.checked; saveUi(); if (!cb3.checked) screamUntil = 0; });
      lab3.append(cb3, document.createTextNode('Chain scream face'));
      body.appendChild(lab3);
      body.appendChild(el('div', 'note', 'Check chain every'));
      const ce = el('div', 'row');
      for (const [v, label] of CHAIN_EVERY) ce.appendChild(mini(label, () => { ui.chainEvery = v; saveUi(); renderSheet(true); }, chainEvery() === v ? 'go' : ''));
      body.appendChild(ce);
      body.appendChild(el('div', 'note', "Mentat's War board chain is used instead when it's open."));
      if (pdaKey) body.appendChild(el('div', 'note', "Using Torn PDA's API key."));
      else {
        const inp = el('input'); inp.type = 'password'; inp.placeholder = key ? 'Key saved (paste to replace)' : 'Your Torn API key'; inp.autocomplete = 'off';
        const row = el('div', 'row');
        row.style.marginTop = '4px';
        const save = button('Save', async () => {
          const v = inp.value.trim();
          if (!/^[A-Za-z0-9]{16}$/.test(v)) { tornErr = 'A Torn API key is 16 letters and digits.'; renderSheet(true); return; }
          key = v; await store.set('key', key); tornErr = ''; inp.value = '';
          await pollTorn(true); renderSheet(true);
        });
        row.append(save);
        if (key) row.append(button('Remove', async () => { key = ''; tornNow = null; await store.set('key', ''); await store.set('torn', null); commit(c => { c.torn = null; }); renderSheet(true); }));
        body.append(inp, row);
        body.appendChild(el('div', 'note', 'Read once a minute from api.torn.com: your status, bars and travel. Kept on this device only.'));
      }
      if (tornErr) body.appendChild(el('div', 'err', tornErr));
      body.appendChild(el('div', 'slot', 'Box'));
      const r2 = el('div', 'row');
      r2.append(button('Reset position', () => { ui.pos = null; saveUi(); place(); }));
      r2.append(button(resetArmed > now() ? (pdSession ? 'All devices? Tap again' : 'Sure? Tap again') : 'Start over', () => {
        if (resetArmed > now()) { resetArmed = 0; S = newCat(); store.set('cat', S); closeSheet(); render(); return; }
        resetArmed = now() + 4000; renderSheet(true);
      }, resetArmed > now() ? 'hot' : ''));
      body.appendChild(r2);
      body.appendChild(el('div', 'slot', `Version ${VERSION}`));
      const r3 = el('div', 'row');
      r3.append(button(updBusy ? 'Checking…' : 'Check for updates', async () => { updMsg = ''; await checkUpdate(true); updMsg = !UPD.meta ? 'No update address set.' : updErr ? updErr : updateReady() ? '' : `Up to date.`; renderSheet(true); }));
      if (updateReady() || (upd.latest && newer(upd.latest, VERSION))) { const a = el('a', 'btn', `Install ${upd.latest}`); a.href = UPD.install; a.target = '_blank'; a.rel = 'noopener'; a.style.cssText = 'display:inline-flex;align-items:center;text-decoration:none;height:26px'; r3.append(a); }
      body.appendChild(r3);
      if (updMsg) body.appendChild(el('div', 'note', updMsg));
    }
    body.scrollTop = keepScroll;
  }

  // ---- Friends: playdates, pals, the cloud save ----
  function petRow(c, extra, buttons) {
    const row = el('div', 'prow');
    const pc = el('canvas'); pc.width = 32; pc.height = 20;
    drawCat(pc.getContext('2d'), 0, -1, { pose: 'sit', eyes: 'open', mouth: 'w', tail: 0, coat: c.coat, eyeCol: c.eyeCol, outfit: c.outfit || {}, over: {} });
    // The frame: the owner's egg colour (none from older copies of the script).
    if (/^#[0-9a-f]{6}$/i.test(c.shell || '')) pc.style.borderColor = c.shell;
    const txt = el('div', 'ptxt');
    // The name gives way first: the level always shows.
    const top = el('div', 'pname');
    top.append(el('b', '', c.name || '?'), el('span', 'plv', `Lv ${c.level || 1}`));
    txt.append(top, el('span', '', extra || c.owner || ''));
    row.append(pc, txt, ...buttons);
    return row;
  }
  const mini = (text, fn, cls = '') => button(text, fn, `mini ${cls}`);
  function renderFriends(body) {
    const st = PD.state;
    if (!SERVER_OK) {
      body.append(el('div', 'slot', 'Playdates'), el('div', 'note', "Playdates and the cloud save use the Mentat server. Install this script from the Mentat page to use them."));
      return;
    }
    if (!pdSession) {
      body.append(el('div', 'slot', 'Playdates & cloud save'), el('div', 'note', `Sign in to keep ${petName(S)} on all your devices and invite other players' cats over to play.`));
      const r = el('div', 'row');
      const b = button(PD.busy ? 'Signing in…' : 'Sign in', pdLogin, 'go');
      b.disabled = PD.busy;
      r.append(b);
      body.appendChild(r);
      body.appendChild(el('div', 'note', "Your API key goes to the server once so it can ask Torn who you are. It isn't kept."));
      if (PD.err) body.appendChild(el('div', 'err', PD.err));
      return;
    }
    if (PD.err) body.appendChild(el('div', 'err', PD.err));
    if (PD.msg) body.appendChild(el('div', 'note', PD.msg));
    if (PD.choice) {
      const sv = PD.choice.data;
      body.appendChild(el('div', 'slot', 'Which cat do you keep?'));
      body.appendChild(el('div', 'note', 'This device has a different cat from the one saved for you. The other one is replaced on every device.'));
      body.appendChild(petRow(card(S), `This device · Day ${days(S)}`, [mini('Keep', () => keepCat('local'), 'go')]));
      body.appendChild(petRow({ ...card(sv), shell: '' }, `Saved · Day ${days(sv)}`, [mini('Keep', () => keepCat('server'), 'go')]));
      return;
    }
    if (!st) { body.appendChild(el('div', 'note', 'Loading…')); return; }
    const v = visitNow();
    if (v) {
      body.appendChild(el('div', 'slot', 'Playdate'));
      body.appendChild(petRow(v.other, `Here · ${dur(local(v.endAt) - now())} left`, [mini('End', () => pdAct('pets/end', { id: v.id }))]));
    }
    if (st.incoming.length) {
      body.appendChild(el('div', 'slot', 'Invites for you'));
      for (const i of st.incoming) body.appendChild(petRow(i.from, null, [mini('Yes', () => pdAct('pets/answer', { id: i.id, accept: true }), 'go'), mini('No', () => pdAct('pets/answer', { id: i.id, accept: false }))]));
    }
    if (st.outgoing.length) {
      body.appendChild(el('div', 'slot', 'Waiting for'));
      for (const o of st.outgoing) body.appendChild(petRow(o.to, null, [mini('Cancel', () => pdAct('pets/end', { id: o.id }))]));
    }
    const busyWith = new Set([...st.outgoing.map(o => o.to.pid), ...st.incoming.map(i => i.from.pid)]);
    const inviteBtn = c => { const b = mini('Invite', () => pdAct('pets/invite', { to: c.pid }, `Invited ${c.name}.`)); b.disabled = busyWith.has(c.pid) || !!v; return b; };
    body.appendChild(el('div', 'slot', 'Pals'));
    if (st.pals.length) for (const c of st.pals) body.appendChild(petRow(c, null, [inviteBtn(c)]));
    else body.appendChild(el('div', 'note', 'Cats you have playdates with show up here.'));
    body.appendChild(el('div', 'slot', 'Faction'));
    const palIds = new Set(st.pals.map(c => c.pid));
    const fac = st.faction.filter(c => !palIds.has(c.pid));
    if (fac.length) for (const c of fac) body.appendChild(petRow(c, null, [inviteBtn(c)]));
    else body.appendChild(el('div', 'note', st.faction.length ? 'Your faction mates with cats are all pals already.' : 'No faction mates with a cat yet.'));
    body.appendChild(el('div', 'slot', 'By player ID'));
    const r = el('div', 'row');
    const inp = el('input'); inp.inputMode = 'numeric'; inp.placeholder = 'Torn player ID'; inp.autocomplete = 'off';
    inp.style.flex = '1'; inp.style.width = 'auto'; inp.style.minWidth = '0';
    const go = () => {
      const id = Number(String(inp.value).replace(/\D/g, ''));
      if (!id) { PD.err = 'Enter a Torn player ID.'; return renderSheet(true); }
      pdAct('pets/invite', { to: id }, 'Invite sent.');
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const ib = button('Invite', go); ib.disabled = !!v;
    r.append(inp, ib);
    body.appendChild(r);
    body.appendChild(el('div', 'slot', 'Cloud save'));
    body.appendChild(el('div', 'note', `${petName(S)} is saved on the server${st.me && st.me.owner ? ` for ${st.me.owner}` : ''}, so every device you sign in on has the same cat.`));
    const r2 = el('div', 'row');
    r2.append(button('Sign out', pdLogout));
    body.appendChild(r2);
  }

  // ---- Open / minimise / drag ----
  function place() {
    const W = window.innerWidth, H = window.innerHeight;
    const pw = 270, ph = 370;
    let p = ui.pos;
    if (!p) p = { x: 12, y: Math.max(8, H - ph - 70) };
    const elt = ui.open ? panel : bubble;
    const w = ui.open ? pw : 54, h = ui.open ? ph : 66;
    const x = Math.max(4, Math.min(W - w - 4, p.x)), y = Math.max(4, Math.min(H - h - 4, p.y));
    elt.style.left = `${x}px`; elt.style.top = `${y}px`;
    panel.style.display = ui.open ? 'block' : 'none';
    bubble.style.display = ui.open ? 'none' : 'flex';
    // The shadow it casts, a little below, as if it floats over the page.
    const fw = ui.open ? 200 : 42, fh = ui.open ? 26 : 9;
    Object.assign(floor.style, { width: `${fw}px`, height: `${fh}px`, left: `${x + (w - fw) / 2}px`, top: `${y + h - fh * 0.35}px` });
  }
  // Mouse over the egg: it turns a little toward the pointer and the glint slides with it.
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let dragging = false;
  function tilt(px, py) {
    panel.style.transform = px || py ? `perspective(900px) rotateX(${(-py * 10).toFixed(2)}deg) rotateY(${(px * 12).toFixed(2)}deg)` : '';
    panel.style.setProperty('--hx', `${(20 + px * 18).toFixed(1)}%`);
    panel.style.setProperty('--hy', `${(22 + py * 10).toFixed(1)}%`);
    floor.style.transform = px || py ? `translateX(${(-px * 12).toFixed(1)}px) scaleX(${(1 - Math.abs(px) * 0.08).toFixed(3)})` : '';
  }
  panel.addEventListener('pointermove', e => {
    if (still || dragging || e.pointerType !== 'mouse') return;
    const r = panel.getBoundingClientRect();
    tilt(Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5)), Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5)));
  });
  panel.addEventListener('pointerleave', () => tilt(0, 0));
  function drag(handle, onTap) {
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, id = null;
    handle.addEventListener('pointerdown', e => {
      if (handle !== bubble && e.target.closest && e.target.closest('button, a, input, canvas, .sheet')) return;
      id = e.pointerId; moved = false; sx = e.clientX; sy = e.clientY;
      const elt = ui.open ? panel : bubble;
      ox = parseFloat(elt.style.left) || 0; oy = parseFloat(elt.style.top) || 0;
      dragging = true; tilt(0, 0);
      handle.setPointerCapture(id);
    });
    handle.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      moved = true;
      ui.pos = { x: ox + dx, y: oy + dy };
      place();
    });
    const up = e => {
      if (e.pointerId !== id) return;
      id = null; dragging = false;
      if (moved) saveUi(); else if (onTap) onTap();
    };
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', () => { id = null; dragging = false; });
  }
  drag(panel);
  drag(bubble, () => { ui.open = true; saveUi(); place(); render(); });
  minBtn.addEventListener('click', () => { tilt(0, 0); ui.open = false; closeSheet(); if (game) endGame(true); saveUi(); place(); });
  moreBtn.addEventListener('click', () => namebox.classList.contains('on') ? null : (sheet.classList.contains('on') ? closeSheet() : openSheet(sheetTab)));
  const petGuest = (x, y) => { burst('heart', 2, x, y); say(pick(['*purrs at you*', 'mrrp?', '*head bonk*']), 2000); };
  cv.addEventListener('click', e => {
    if (game) return pounce();
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 64, y = ((e.clientY - r.top) / r.height) * 48;
    const gv = guestShown(now());
    const hx = gv ? 0 : CX;
    const tvc = now() < previewFly ? { kind: 'flying' } : tornView(now());
    if (flyPose(S, now(), tvc)) {
      if (onFlyer(flyAt(gv), x, y)) act('pet');
      else if (gv && onFlyer(FLY_GUEST, x, y)) petGuest(FLY_GUEST.x + 18, FLY_GUEST.y);
    }
    else if (x >= hx + 3 && x <= hx + 29 && y >= CY + 2 && y <= CY + 31) act('pet');
    else if (gv && x >= 34 && x <= 60 && y >= CY + 2 && y <= CY + 31) petGuest(47, 14);
  });
  window.addEventListener('resize', place);

  // ---- Clock ----
  let lastFrame = 0, lastCommit = 0, lastPoll = 0, lastUpd = 0, lastPd = 0, lastVisit = null, panicFor = -1, lastMRead = 0, lastChip = 0;
  function frame() {
    const t = now();
    const visible = !document.hidden;
    const fps = game ? 30 : now() < screamUntil ? 24 : ui.open ? 10 : 3;
    if (visible && t - lastFrame >= 1000 / fps) {
      lastFrame = t;
      if (!S.asleep && !game) {
        if (t > nextBlink) { blinkUntil = t + 160; nextBlink = t + 2500 + Math.random() * 3500; }
        if (t > nextLook) { lookDir = Math.random() < 0.5 ? 'lookL' : 'lookR'; lookUntil = t + 1200; nextLook = t + 8000 + Math.random() * 9000; }
        if (S.rest < 35 && !anim && Math.random() < 0.002) start('yawn', 1500);
        if (ui.open && t > nextIdleAnim && (!anim || t > anim.until) && !sheet.classList.contains('on')) { idleAnim(t); nextIdleAnim = t + (guestShown(t) ? 10 * SEC + Math.random() * 12 * SEC : 25 * SEC + Math.random() * 35 * SEC); }
      }
      const tvp = tornView(t);
      if (warnChain(tvp.chain) && tvp.chain.left < 60 * SEC && panicFor !== tvp.chain.n) { panicFor = tvp.chain.n; say(pick(LINES.panic), 5000, true); }
      if (sayUntil && t > sayUntil) { sayBox.className = 'say'; sayUntil = 0; }
      if (t - lastMRead > 2 * SEC) { lastMRead = t; readMChain(); } // the War board in another tab
      // The chain chip counts down every second (and appears or goes as soon as the chain does).
      if (ui.open && t - lastChip > SEC) {
        lastChip = t;
        const ch = tornView(t).chain;
        const cc = chips.querySelector('[data-chain]');
        if (!!cc !== !!ch) render();
        else if (cc) { cc.textContent = `Chain ${ch.n.toLocaleString()} · ${mmss(ch.left)}`; cc.classList.toggle('warn', warnChain(ch) && ch.left < 60 * SEC); }
      }
      // The chain shout: at 1:30 or less on the chain timer, now and every 15 s while it stays there.
      const tvc = tornView(t);
      if (ui.chainShout !== false && warnChain(tvc.chain) && tvc.chain.left > 0 && tvc.chain.left <= 90 * SEC) {
        if (t >= nextShout) {
          showShout(t); nextShout = t + 15 * SEC;
          // The face with the shout (the user's request, 2026-12-18): the scream, as long as the bubble shows.
          if (ui.chainScream !== false && !S.asleep) { screamAt = t; screamUntil = t + 4500; nextScream = t + 15 * SEC; say('AAAAAAAAAAAA!!!', 3000, true); }
        }
      } else nextShout = 0;
      // The chain scream: at 1:00 or less, now and every 15 s while it stays there.
      if (ui.chainScream !== false && warnChain(tvc.chain) && tvc.chain.left > 0 && tvc.chain.left <= 60 * SEC && !S.asleep) {
        if (t >= nextScream) { screamAt = t; screamUntil = t + SCREAM_MS; nextScream = t + 15 * SEC; say('AAAAAAAAAAAA!!!', 2400, true); }
      } else nextScream = 0;
      if (shoutUntil && t > shoutUntil) { shout.className = 'shout out'; shoutUntil = 0; setTimeout(() => { if (!shoutUntil) shout.className = 'shout'; }, 380); }
      if (ui.open && !sayUntil && t > nextIdle && !game) {
        const tv = tornView(t);
        const m = mood(S);
        const gvl = guestShown(t);
        const pool = gvl && !S.asleep && !tv.chain ? VISIT_LINES.map(l => l.split('{n}').join(gvl.other.name)).concat(tv.kind === 'flying' ? LINES.flying : []) : tv.chain ? (warnChain(tv.chain) && tv.chain.left < 60 * SEC ? LINES.panic : LINES.chain) : tv.kind && LINES[tv.kind] && !S.asleep ? LINES[tv.kind] : LINES[m];
        say(pick(pool), 4000);
      }
      draw();
    }
    if (visible && t - lastCommit > 15 * SEC) {
      lastCommit = t;
      commit(s => { s.seenAt = now(); }, { edit: false });
    }
    if (visible && t - lastPoll > 5 * SEC) { lastPoll = t; pollTorn(); } // during a chain as set in Settings, else every minute (the cache decides)
    if (visible && t - lastUpd > 10 * MIN) { lastUpd = t; checkUpdate(); }
    // Playdates and the cloud save: once a minute, every 20 s while Friends is open.
    if (visible && SERVER_OK && pdSession && t - lastPd > (sheet.classList.contains('on') && sheetTab === 'friends' ? 20 * SEC : MIN)) { lastPd = t; pdPoll(); }
    const vNow = visitNow(t);
    if (vNow) lastVisit = vNow;
    else if (lastVisit) { say(`Bye ${lastVisit.other.name}!`, 4000); lastVisit = null; }
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastCommit = 0; lastPoll = 0; lastUpd = 0; lastPd = 0; } });

  // First visit after a long time: say so.
  const awayMs = now() - S.seenAt;
  await commit(s => { s.seenAt = now(); }, { edit: false });
  place();
  renderActs();
  render();
  place();
  if (!S.named) { if (!namebox.classList.contains('on')) openNaming(); }
  else if (S.count.fed + S.count.pets + S.count.games === 0 && now() - S.born < 5 * MIN) say(`Hello! I'm ${petName(S)}`, 5000, true);
  else if (awayMs > 6 * HOUR) say(needsCare(S) ? 'You were gone ages' : 'Missed you', 4500);
  if (DEV) DEV.tg = { screamNow: () => { screamAt = now(); screamUntil = now() + 60 * SEC; }, shoutNow: () => showShout(now()), FLY_BODIES, drawFlyer, drawTrail, TRAILS, preview: () => { previewFly = now() + 60 * SEC; }, get PD() { return PD; }, pdPoll, visitNow, cloudPush, get cloud() { return cloud; }, tilt, idle: k => { start(k, IDLE_MS[k]); }, idleAnim, COATS, catPal,  get S() { return S; }, commit, act, say, draw, render, drawCat, spr, PAL, EYES, MOUTHS, OUTFITS, SOUVENIR, COUNTRIES, PROP, OVER, startGame, pounce, faceFor, simulate, checkUpdate, get upd() { return upd; }, setTorn: T => { tornNow = T; commit(s => { s.torn = T; }); }, pollTorn };
  requestAnimationFrame(frame);
})();
