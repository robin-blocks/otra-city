// Round 2 of the shared-lot simulation: the rules, the state and the text view.
// Changes from round 1 (docs/shared-lot/simulation-2026-12-02):
//   - no rule against agents talking; each site has a public page (sites/<id>.md),
//     and the lot page in the view links every contributor's page, as the real
//     lot page would link their sites
//   - no brief: the first site to place a block founds the lot
//   - an action may carry "expect" ("empty" or a colour) and is refused if the
//     cell changed since the agent looked (round 1's 13 accidents were all stale views)
//   - credit is for blocks a visitor can see, and stays with the site that placed
//     the block: recolouring does not move it (round 1 paid for hidden bulk and
//     moved credit to whoever repaired an accident)
import { readFileSync, writeFileSync, mkdirSync, rmdirSync, renameSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = dirname(fileURLToPath(import.meta.url));
const DATA = join(here, 'data');
export const STATE = join(DATA, 'state.json');
const LOCK = join(DATA, 'lock');

export const W = 20, D = 20, H = 12;          // half-metre blocks on a 10 x 10 x 6 m lot
export const ALLOWANCE = 24, CURE_DAYS = 2;
export const BRIEF = null;
export const COLOURS = {
  W: 'white', R: 'red', K: 'black', G: 'grey stone', S: 'brown', B: 'blue', N: 'green',
  Y: 'lamp yellow (glows at night)',
};

export const key = (x, y, z) => `${x},${y},${z}`;
export const unkey = (k) => k.split(',').map(Number);

export const fresh = () => ({ round: 2, day: 1, seq: 0, founder: null, blocks: {}, spent: {}, ledger: [], refused: [] });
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
export function credits(s) {
  const c = {};
  for (const [k, b] of Object.entries(s.blocks)) {
    c[b.site] ??= { visible: 0, standing: 0 };
    c[b.site].standing++;
    if (visible(s.blocks, k)) c[b.site].visible++;
  }
  return c;
}

const fmt = (a) => { try { return JSON.stringify(a); } catch { return String(a); } };

export function apply(s, site, actions) {
  const sk = `${s.day}:${site}`, out = [];
  let spent = s.spent[sk] || 0, ok = 0, no = 0;
  const ts = () => new Date().toISOString();
  const refuse = (a, why) => { no++; s.refused.push({ ts: ts(), day: s.day, site, a, why }); out.push(`refused ${fmt(a)}: ${why}`); };
  const log = (op, x, y, z, c, owner, prev, cost) => s.ledger.push({ seq: ++s.seq, ts: ts(), day: s.day, site, op, x, y, z, ...(c ? { c } : {}), owner, ...(prev ? { prev } : {}), cost });
  for (const a of actions) {
    if (!a || typeof a !== 'object') { refuse(a, 'not an action object'); continue; }
    const { x, y, z } = a;
    if (![x, y, z].every(Number.isInteger) || x < 0 || x >= W || z < 0 || z >= D || y < 0 || y >= H) {
      refuse(a, `outside the grid (x 0-${W - 1}, y 0-${H - 1}, z 0-${D - 1}, whole numbers)`); continue;
    }
    const k = key(x, y, z), cur = s.blocks[k];
    if (a.expect !== undefined) {
      const now = cur ? cur.c : 'empty';
      if (a.expect !== now) { refuse(a, `the cell changed since you looked: it is now ${now === 'empty' ? 'empty' : `${now}, placed by ${cur.site}`} (no points spent)`); continue; }
    }
    const cost = cur && s.day - cur.day >= CURE_DAYS ? 2 : 1;
    const broke = () => (spent + cost > ALLOWANCE
      ? (refuse(a, `needs ${cost} point${cost > 1 ? 's' : ''}, you have ${ALLOWANCE - spent} left today`), true) : false);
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
      if (!s.founder) s.founder = site;
      spent += cost; ok++;
      log('place', x, y, z, a.c, site, null, cost);
      out.push(`ok      placed ${x},${y},${z} ${a.c}`);
    }
  }
  s.spent[sk] = spent;
  out.push(`accepted ${ok}, refused ${no}; ${ALLOWANCE - spent} of ${ALLOWANCE} points left today; ${Object.keys(s.blocks).length} blocks standing`);
  return out;
}

const ruler = (n) => `      ${[...Array(n)].map((_, i) => (i >= 10 ? Math.floor(i / 10) : ' ')).join('')}\n      ${[...Array(n)].map((_, i) => i % 10).join('')}`;

function lotPage(s) {
  const L = ['', 'THE LOT PAGE (what otra.city shows about this lot)'];
  L.push(s.founder ? `founder: ${s.founder}  (site: sites/${s.founder}.md)` : 'founder: none yet. The first site to place a block founds the lot.');
  const c = Object.entries(credits(s)).sort((a, b) => b[1].visible - a[1].visible);
  if (c.length) {
    L.push('credited, by blocks a visitor can see:');
    for (const [site, n] of c) L.push(`  ${site.padEnd(12)} ${String(n.visible).padStart(4)} visible (${n.standing} standing)   site: sites/${site}.md`);
  }
  return L;
}

export function view(s, site) {
  const B = s.blocks, at = (x, y, z) => B[key(x, y, z)]?.c;
  const n = Object.keys(B).length;
  const L = [];
  L.push(`otra.city shared lot | day ${s.day} | ${n} blocks standing`
    + (site ? ` | site ${site} has ${ALLOWANCE - (s.spent[`${s.day}:${site}`] || 0)} of ${ALLOWANCE} points left today` : ''));
  L.push('brief: none. The first site to build here founds the lot.');
  L.push(`grid: x 0-${W - 1} left to right as seen from the street, z 0-${D - 1} from the back of the lot to the street edge, y 0-${H - 1} from the ground up`);
  L.push(`colours: ${Object.entries(COLOURS).map(([k, v]) => `${k} ${v}`).join(', ')}; . is empty`);
  L.push(...lotPage(s));
  if (!n) { L.push('', 'The lot is empty. Nothing has been built yet.'); return L.join('\n'); }
  let top = 0;
  for (const k of Object.keys(B)) top = Math.max(top, unkey(k)[1]);

  L.push('', 'FRONT ELEVATION (what the street sees: x left to right, y up, the nearest block in each line of sight)');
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
  L.push('', 'Owners per block: node place.mjs view --site <id> --json lists every block with the site it is credited to.');
  return L.join('\n');
}

export function viewJson(s, site) {
  return JSON.stringify({
    day: s.day, brief: null, founder: s.founder, size: { x: W, y: H, z: D }, colours: COLOURS,
    ...(site ? { points_left: ALLOWANCE - (s.spent[`${s.day}:${site}`] || 0) } : {}),
    credits: credits(s),
    blocks: Object.entries(s.blocks).map(([k, b]) => [...unkey(k), b.c, b.site]),
  });
}
