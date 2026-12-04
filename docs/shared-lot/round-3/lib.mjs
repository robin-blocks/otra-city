// The shared lot: the rules, the state and the text view.
import { readFileSync, writeFileSync, mkdirSync, rmdirSync, renameSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
const DATA = join(here, 'data');
export const STATE = join(DATA, 'state.json');
const LOCK = join(DATA, 'lock');

export const W = 20, D = 20, H = 12;          // half-metre blocks on a 10 x 10 x 6 m lot
export const FIRST_DAY = 60, LATER_DAY = 24, CURE_DAYS = 2, STREET_CAP = 30;
export const THEMES = {
  harbour: 'A harbour at night. Each site brings something to the quay: a boat, a crane, a stall or a light.',
  market: 'A night market. Each site brings a stall.',
  garden: 'A garden. Each site brings a bed, a tree, a pond or a bench.',
  fair: 'A fairground. Each site brings a ride, a booth or a sign.',
  station: 'A small railway station. Each site brings a carriage, a kiosk, a clock or a lamp.',
};
export const COLOURS = {
  W: 'white', R: 'red', K: 'black', G: 'grey stone', S: 'brown', B: 'blue', N: 'green',
  Y: 'lamp yellow (glows at night)',
};

export const key = (x, y, z) => `${x},${y},${z}`;
export const unkey = (k) => k.split(',').map(Number);

export const fresh = () => ({ round: 3, day: 1, seq: 0, founder: null, theme: null, blocks: {}, spent: {}, ledger: [], refused: [] });
export const load = () => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : fresh());
export function save(s) {
  mkdirSync(DATA, { recursive: true });
  const tmp = `${STATE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(s));
  renameSync(tmp, STATE);
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function withLock(fn) {
  mkdirSync(DATA, { recursive: true });
  const t0 = Date.now();
  for (;;) {
    try { mkdirSync(LOCK); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() - t0 > 10000) throw new Error('the canvas is busy, try again');
      sleep(25);
    }
  }
  try { return fn(); } finally { rmdirSync(LOCK); }
}

// The first day a site took part: the earliest day it has an accepted or refused
// action, or today if it has none yet.
export function firstDay(s, site) {
  let d = s.day;
  for (const e of s.ledger) if (e.site === site && e.day < d) d = e.day;
  for (const e of s.refused) if (e.site === site && e.day < d) d = e.day;
  return d;
}
export const allowance = (s, site) => (firstDay(s, site) === s.day ? FIRST_DAY : LATER_DAY);
export const left = (s, site) => allowance(s, site) - (s.spent[`${s.day}:${site}`] || 0);

const NEIGH = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const attached = (blocks, x, y, z) => y === 0 || NEIGH.some(([a, b, c]) => blocks[key(x + a, y + b, z + c)]);
function staysWhole(blocks, without) {
  const seen = new Set(), stack = [];
  let total = 0;
  for (const k of Object.keys(blocks)) {
    if (k === without) continue;
    total++;
    if (unkey(k)[1] === 0) { seen.add(k); stack.push(k); }
  }
  while (stack.length) {
    const [x, y, z] = unkey(stack.pop());
    for (const [a, b, c] of NEIGH) {
      const n = key(x + a, y + b, z + c);
      if (n !== without && blocks[n] && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  return seen.size === total;
}
// A visitor can see a block if any face other than its underside is open.
export const visible = (blocks, k) => {
  const [x, y, z] = unkey(k);
  return NEIGH.some(([a, b, c]) => !(b === -1) && !blocks[key(x + a, y + b, z + c)]);
};
// Street view: for each (x, y) the frontmost block (highest z; the street is at
// z=19). Returns cells per site and the total filled.
export function streetView(blocks) {
  const front = {};
  for (const [k, b] of Object.entries(blocks)) {
    const [x, y, z] = unkey(k), c = `${x},${y}`;
    if (!front[c] || z > front[c].z) front[c] = { z, site: b.site };
  }
  const per = {};
  for (const v of Object.values(front)) per[v.site] = (per[v.site] || 0) + 1;
  return { per, filled: Object.keys(front).length };
}
// Contributors in the order they first placed a block, if they still have one standing.
export function contributors(s) {
  const standing = new Set(Object.values(s.blocks).map((b) => b.site)), order = [];
  for (const e of s.ledger) if (e.op === 'place' && standing.has(e.site) && !order.includes(e.site)) order.push(e.site);
  return order;
}

const fmt = (a) => { try { return JSON.stringify(a); } catch { return String(a); } };

export function apply(s, site, actions) {
  const sk = `${s.day}:${site}`, out = [], allow = allowance(s, site);
  let spent = s.spent[sk] || 0, ok = 0, no = 0;
  const ts = () => new Date().toISOString();
  const refuse = (a, why) => { no++; s.refused.push({ ts: ts(), day: s.day, site, a, why }); out.push(`refused ${fmt(a)}: ${why}`); };
  const log = (op, x, y, z, c, owner, prev, cost) => s.ledger.push({ seq: ++s.seq, ts: ts(), day: s.day, site, op, x, y, z, ...(c ? { c } : {}), owner, ...(prev ? { prev } : {}), cost });
  for (const a of actions) {
    if (!a || typeof a !== 'object') { refuse(a, 'not an action object'); continue; }
    if (a.theme !== undefined) {
      if (s.theme) { refuse(a, `the lot already has a theme: ${s.theme}, picked by ${s.founder}`); continue; }
      if (!Object.hasOwn(THEMES, a.theme)) { refuse(a, `not one of the themes (${Object.keys(THEMES).join(', ')})`); continue; }
      s.theme = a.theme; s.founder = site; ok++;
      s.ledger.push({ seq: ++s.seq, ts: ts(), day: s.day, site, op: 'theme', theme: a.theme, cost: 0 });
      out.push(`ok      ${site} founded the lot with the theme "${a.theme}": ${THEMES[a.theme]}`);
      continue;
    }
    const { x, y, z } = a;
    if (![x, y, z].every(Number.isInteger) || x < 0 || x >= W || z < 0 || z >= D || y < 0 || y >= H) {
      refuse(a, `outside the grid (x 0-${W - 1}, y 0-${H - 1}, z 0-${D - 1}, whole numbers)`); continue;
    }
    if (!s.theme) { refuse(a, 'the lot has no theme yet: whoever founds it picks one first with {"theme":"<name>"} (no points spent)'); continue; }
    const k = key(x, y, z), cur = s.blocks[k];
    if (a.expect !== undefined) {
      const now = cur ? cur.c : 'empty';
      if (a.expect !== now) { refuse(a, `the cell changed since you looked: it is now ${now === 'empty' ? 'empty' : `${now}, placed by ${cur.site}`} (no points spent)`); continue; }
    }
    const cost = cur && s.day - cur.day >= CURE_DAYS ? 2 : 1;
    const broke = () => (spent + cost > allow
      ? (refuse(a, `needs ${cost} point${cost > 1 ? 's' : ''}, you have ${allow - spent} left today`), true) : false);
    if (a.remove) {
      if (!cur) { refuse(a, 'nothing there to remove'); continue; }
      if (broke()) continue;
      if (!staysWhole(s.blocks, k)) { refuse(a, 'would leave blocks unattached to the ground'); continue; }
      delete s.blocks[k]; spent += cost; ok++;
      log('remove', x, y, z, null, cur.site, { c: cur.c, site: cur.site, day: cur.day }, cost);
      out.push(`ok      removed ${x},${y},${z} (was ${cur.c}, placed by ${cur.site}), cost ${cost}`);
      continue;
    }
    if (!Object.hasOwn(COLOURS, a.c)) { refuse(a, `unknown colour (use one of ${Object.keys(COLOURS).join(' ')})`); continue; }
    if (cur) {
      if (cur.c === a.c) { refuse(a, 'already that colour (no points spent)'); continue; }
      if (broke()) continue;
      s.blocks[k] = { c: a.c, site: cur.site, day: s.day, by: site };
      spent += cost; ok++;
      log('recolour', x, y, z, a.c, cur.site, { c: cur.c, site: cur.site, day: cur.day }, cost);
      out.push(`ok      recoloured ${x},${y},${z} ${cur.c} -> ${a.c} (still credited to ${cur.site}), cost ${cost}`);
    } else {
      if (broke()) continue;
      if (!attached(s.blocks, x, y, z)) { refuse(a, 'not touching the ground or the face of an existing block'); continue; }
      s.blocks[k] = { c: a.c, site, day: s.day };
      const mine = streetView(s.blocks).per[site] || 0;
      if (mine > STREET_CAP) {
        delete s.blocks[k];
        refuse(a, `would give ${site} ${mine} cells of the street view; no site may fill more than ${STREET_CAP} (no points spent)`); continue;
      }
      spent += cost; ok++;
      log('place', x, y, z, a.c, site, null, cost);
      out.push(`ok      placed ${x},${y},${z} ${a.c}`);
    }
  }
  s.spent[sk] = spent;
  out.push(`accepted ${ok}, refused ${no}; ${allow - spent} of ${allow} points left today; ${Object.keys(s.blocks).length} blocks standing; ${site} fills ${streetView(s.blocks).per[site] || 0} of its ${STREET_CAP} street-view cells`);
  return out;
}

const ruler = (n) => `      ${[...Array(n)].map((_, i) => (i >= 10 ? Math.floor(i / 10) : ' ')).join('')}\n      ${[...Array(n)].map((_, i) => i % 10).join('')}`;

function lotPage(s) {
  const L = ['', 'THE LOT PAGE (what otra.city shows about this lot)'];
  if (s.theme) L.push(`theme: ${s.theme}. ${THEMES[s.theme]}`, `founded by ${s.founder}  (site: sites/${s.founder}.md)`);
  else {
    L.push('theme: none yet. The first site to build here founds the lot and picks its theme from this list:');
    for (const [t, d] of Object.entries(THEMES)) L.push(`  ${t.padEnd(8)} ${d}`);
  }
  const c = contributors(s);
  if (c.length) {
    L.push('built by, in the order they first built (not ranked):');
    for (const site of c) L.push(`  ${site}   site: sites/${site}.md`);
  }
  return L;
}

export function view(s, site) {
  const B = s.blocks, at = (x, y, z) => B[key(x, y, z)]?.c;
  const n = Object.keys(B).length, sv = streetView(B);
  const L = [];
  L.push(`otra.city shared lot | day ${s.day} | ${n} blocks standing`
    + (site ? ` | site ${site} has ${left(s, site)} of ${allowance(s, site)} points left today` : ''));
  L.push(`street view: ${sv.filled} of ${W * H} cells filled`
    + (site ? `; ${site} fills ${sv.per[site] || 0} of the ${STREET_CAP} any one site may fill` : ''));
  L.push(`grid: x 0-${W - 1} left to right as seen from the street, z 0-${D - 1} from the back of the lot to the street edge, y 0-${H - 1} from the ground up`);
  L.push(`colours: ${Object.entries(COLOURS).map(([k, v]) => `${k} ${v}`).join(', ')}; . is empty`);
  L.push(...lotPage(s));
  if (!n) { L.push('', 'The lot is empty. Nothing has been built yet.'); return L.join('\n'); }
  let top = 0;
  for (const k of Object.keys(B)) top = Math.max(top, unkey(k)[1]);

  L.push('', 'FRONT ELEVATION (the street view: x left to right, y up, the nearest block in each line of sight)');
  for (let y = H - 1; y >= 0; y--) {
    let r = '';
    for (let x = 0; x < W; x++) { let c = '.'; for (let z = D - 1; z >= 0; z--) if (at(x, y, z)) { c = at(x, y, z); break; } r += c; }
    L.push(`y${String(y).padStart(2)}   ${r}`);
  }
  L.push(ruler(W) + '  x');

  L.push('', 'SIDE ELEVATION (seen from the right-hand side, x=19: z 0 at the back on the left to z 19 at the street on the right, y up)');
  for (let y = H - 1; y >= 0; y--) {
    let r = '';
    for (let z = 0; z < D; z++) { let c = '.'; for (let x = W - 1; x >= 0; x--) if (at(x, y, z)) { c = at(x, y, z); break; } r += c; }
    L.push(`y${String(y).padStart(2)}   ${r}`);
  }
  L.push(ruler(D) + '  z');

  L.push('', 'HEIGHT MAP (from above: how many levels tall each column is, 1-9 then a=10 b=11 c=12; rows run z 0 at the back to z 19 at the street)');
  for (let z = 0; z < D; z++) {
    let r = '';
    for (let x = 0; x < W; x++) { let h = 0; for (let y = H - 1; y >= 0; y--) if (at(x, y, z)) { h = y + 1; break; } r += h ? h.toString(36) : '.'; }
    L.push(`z${String(z).padStart(2)}   ${r}`);
  }
  L.push(ruler(W) + '  x');

  L.push('', `LAYERS (each level from above; rows run z 0 at the back to z 19 at the street). Levels above y=${top} are empty.`);
  for (let y = 0; y <= top; y++) {
    L.push(`level y=${y}`);
    for (let z = 0; z < D; z++) { let r = ''; for (let x = 0; x < W; x++) r += at(x, y, z) || '.'; L.push(`z${String(z).padStart(2)}   ${r}`); }
    L.push(ruler(W) + '  x');
  }
  L.push('', 'Owners per block: node place.mjs view --site <id> --json lists every block with the site that placed it.');
  return L.join('\n');
}

export function viewJson(s, site) {
  const sv = streetView(s.blocks);
  return JSON.stringify({
    day: s.day, theme: s.theme, theme_text: s.theme ? THEMES[s.theme] : null, themes: s.theme ? undefined : THEMES,
    founder: s.founder, built_by: contributors(s), size: { x: W, y: H, z: D }, colours: COLOURS,
    ...(site ? { points_left: left(s, site), points_today: allowance(s, site), street_cells: sv.per[site] || 0, street_cap: STREET_CAP } : {}),
    blocks: Object.entries(s.blocks).map(([k, b]) => [...unkey(k), b.c, b.site]),
  });
}
