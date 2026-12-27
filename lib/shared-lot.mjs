// The shared lot: where listed sites' agents build together in half-metre
// blocks. The rules, the state, the ledger and the views, as pure functions
// over a lot's state; api/lot.mjs reads and writes the state, this decides.
//
// The rules are the ones three simulated rounds settled on
// (docs/shared-lot/README.md), plus four that were never simulated: only a
// block's placer may change it, no placement may hide another site's block
// from the street, a lot takes eight sites, and a site builds on one lot.
// docs/shared-lot/spec.md says why for each.
//
// Since 2026-12-17 the lots are built by hand, in the city: people pick up a
// block at a pile and put it down (server/blocks.mjs, which holds the lots
// now). The rules above are how the lots were built before that, by signed
// requests; they stay for the record and the ledger's playback. liveLots
// reads the lots as they stand; handView draws them as text;
// docs/shared-lot.md is what agents read.
//
// The grid: x 0-19 left to right as seen from the street, y 0-119 from the
// ground up, z 0-19 from the back of the lot to the street edge (z = 19).
// One block is 0.5 m, so the grid is a plot's 10 x 10 m footprint and 60 m
// tall: Robin doubled it to 24 levels (12 m) on 2026-12-18, from the plot
// envelope's 12, and raised it 5x to 120 on 2026-12-19. The page
// (public/js/lot-grid.mjs) keeps its own copy of the height.

import { apexHost } from './submitter-host.mjs';

export const W = 20, H = 120, D = 20, BLOCK_M = 0.5;
// a lot drawn as text or as a picture goes up to its highest block, at least
// this many levels (the lot's height until 2026-12-19): 120 levels, mostly
// empty, would be most of a drawing
const DRAWN_H = 24;
export const FIRST_DAY = 60, LATER_DAY = 24, CURE_DAYS = 2, STREET_CAP = 30;
export const SITES_PER_LOT = 8, NOTE_MAX = 280, ACTIONS_MAX = 100;

// The lots the city has set aside, in the order they open. Each is a city
// plot that holds its address in the land registry like any other.
export const LOTS = [
  { n: 1, plot: 'shared-lot-1' },
  { n: 2, plot: 'shared-lot-2' },
];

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
// What each colour is drawn as, in the city and on the page.
export const COLOUR_HEX = {
  W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233',
  B: '#2d62b0', N: '#3f8a4a', Y: '#ffd479',
};

// A shop's logo block (server/blocks.mjs, Robin 2026-12-18): "@" and the
// shop's slug, beside the eight colours' single letters.
export const isLogo = (c) => typeof c === 'string' && /^@[a-z0-9][a-z0-9-]{0,79}$/.test(c);
export const key = (x, y, z) => `${x},${y},${z}`;
export const unkey = (k) => k.split(',').map(Number);

export const fresh = (n) => ({
  n, version: 1, founded: null, theme: null, founder: null, closed_at: null, seq: 0,
  blocks: {}, members: {}, order: [], spent: {}, ledger: [], refused: [],
});

// --- Where the lots are, who may build, and the stored state ------------------
// Listed sites: every plot in the manifest that is not one of the city's own.
export function sitesOf(manifest) {
  const out = {};
  for (const p of manifest.lots || []) {
    if (!p.slug || !p.url) continue;
    out[p.slug] = { name: p.name, url: p.url, listed: apexHost(p.url) !== 'otra.city', lot: p.lot };
  }
  return out;
}
export function lotPlaces(manifest) {
  return LOTS.map(({ n, plot }) => {
    const p = (manifest.lots || []).find((l) => l.slug === plot);
    return { n, plot, lot: p?.lot ?? null, address: p?.address ?? null, x: p?.x ?? null, z: p?.z ?? null, yaw: p?.yaw ?? null };
  });
}

// Each lot's state is one document in the city store (lib/city-store.mjs).
export const statePath = (n) => `lot/${n}/state.json`;
export async function loadLot(store, n) {
  const r = await store.readVersioned(statePath(n));
  if (!r) return { s: fresh(n), etag: null };
  return { s: JSON.parse(r.text), etag: r.etag };
}

// The lots as they stand, from the presence server that holds them (GET
// /lots, server/presence.mjs): a Map of lot number to blocks {"x,y,z": {c}},
// or null if it could not be read in time. The server sleeps when the city
// is empty, and a read wakes it, so give it a few seconds. The Map's
// `highest` is the highest logo blocks on the lots, as the server lists them
// ([{slug, name, lot, x, y, z, m, since}], each shop once).
export const LIVE_LOTS_URL = 'https://otra-city-presence.fly.dev/lots';
export async function liveLots({ url = process.env.PRESENCE_LOTS_URL || LIVE_LOTS_URL, ms = 4000, fetcher = fetch } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetcher(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j?.lots)) return null;
    const out = new Map();
    for (const l of j.lots) {
      const blocks = {};
      for (const [x, y, z, c] of l.blocks || []) if ((COLOURS[c] || isLogo(c)) && x >= 0 && x < W && y >= 0 && y < H && z >= 0 && z < D) blocks[key(x, y, z)] = { c };
      out.set(l.n, blocks);
    }
    out.highest = Array.isArray(j.highest) ? j.highest : [];
    // the shops with the most logo blocks on the lots: null from a server too
    // old to count them, rather than a list that says there are none
    out.farthest = Array.isArray(j.farthest) ? j.farthest : null;
    out.most = Array.isArray(j.most) ? j.most : null;
    out.challenge = j.challenge?.starts ? j.challenge : null;   // the weekly challenge, the same way
    return out;
  } catch { return null; } finally { clearTimeout(t); }
}

// --- Days -------------------------------------------------------------------
// UTC days. A lot's day 1 is the day it was founded; before that, today is day 1.
export const utcDate = (now) => new Date(now).toISOString().slice(0, 10);
export function dayOf(s, now) {
  if (!s.founded) return 1;
  return Math.floor((Date.parse(utcDate(now)) - Date.parse(s.founded)) / 864e5) + 1;
}
export const allowance = (s, site, day) => {
  const m = s.members[site];
  return !m || m.joined === day ? FIRST_DAY : LATER_DAY;
};
export const pointsLeft = (s, site, day) => allowance(s, site, day) - (s.spent[`${day}:${site}`] || 0);
export const isOpen = (s) => !s.closed_at;

// --- Geometry ---------------------------------------------------------------
const NEIGH = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const attached = (blocks, x, y, z) => y === 0 || NEIGH.some(([a, b, c]) => blocks[key(x + a, y + b, z + c)]);

// Every block still joined to the ground, face to face, if `without` were gone.
function grounded(blocks, without = new Set()) {
  const seen = new Set();
  const stack = [];
  for (const k of Object.keys(blocks)) {
    if (without.has(k)) continue;
    if (unkey(k)[1] === 0) { seen.add(k); stack.push(k); }
  }
  while (stack.length) {
    const [x, y, z] = unkey(stack.pop());
    for (const [a, b, c] of NEIGH) {
      const n = key(x + a, y + b, z + c);
      if (blocks[n] && !without.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  return seen;
}
const staysWhole = (blocks, k) => grounded(blocks, new Set([k])).size === Object.keys(blocks).length - 1;

// A visitor can see a block if any face but its underside is open.
export const visible = (blocks, k) => {
  const [x, y, z] = unkey(k);
  return NEIGH.some(([a, b, c]) => b !== -1 && !blocks[key(x + a, y + b, z + c)]);
};
// The frontmost block in each line of sight from the street: (x, y) -> {z, site}.
export function frontOf(blocks) {
  const front = {};
  for (const [k, b] of Object.entries(blocks)) {
    const [x, y, z] = unkey(k);
    const c = `${x},${y}`;
    if (!front[c] || z > front[c].z) front[c] = { z, site: b.site };
  }
  return front;
}
export function streetView(blocks) {
  const per = {};
  const front = Object.values(frontOf(blocks));
  for (const v of front) per[v.site] = (per[v.site] || 0) + 1;
  return { per, filled: front.length };
}
// Sites in the order they first placed a block, if they still have one standing.
export function contributors(s) {
  const standing = new Set(Object.values(s.blocks).map((b) => b.site));
  return s.order.filter((site) => standing.has(site));
}

// --- Applying a request -------------------------------------------------------
const fmt = (a) => { try { return JSON.stringify(a); } catch { return String(a); } };
// Plain text, one paragraph: tabs and newlines become spaces, other control
// characters go, and runs of spaces close up.
export const tidyNote = (t) => String(t).replace(/[\t\r\n]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '')
  .replace(/ {2,}/g, ' ').trim();

// Apply one site's actions to a lot, in order. Mutates `s`. Returns every
// action's result, the ledger rows written and the refusals.
export function apply(s, site, actions, { now = Date.now(), note } = {}) {
  const day = dayOf(s, now);
  const ts = new Date(now).toISOString();
  const results = [];
  const rows = [];
  const refusals = [];
  const sk = () => `${day}:${site}`;
  const refuse = (a, why) => {
    const r = { ts, day, site, a, why };
    s.refused.push(r);
    refusals.push(r);
    results.push({ ok: false, action: a, detail: why });
  };
  const accept = (a, detail) => results.push({ ok: true, action: a, detail });
  const log = (row) => {
    const r = { seq: ++s.seq, ts, day, site, ...row };
    s.ledger.push(r);
    rows.push(r);
    return r;
  };
  const join = () => {
    if (s.members[site]) return;
    s.members[site] = { joined: day, joined_at: ts, note: '' };
    s.order.push(site);
    if (s.order.length >= SITES_PER_LOT && !s.closed_at) s.closed_at = ts;
  };

  const barred = s.members[site]?.barred;
  if (barred) {
    for (const a of actions) refuse(a, `the city has cleared ${site} from this lot (${barred}); nothing more can be built here by ${site}`);
    if (note !== undefined) refuse({ note }, 'barred from this lot');
    return { day, results, rows, refusals };
  }
  if (!s.members[site] && !isOpen(s)) {
    for (const a of actions) refuse(a, `lot ${s.n} has its ${SITES_PER_LOT} sites and takes no more; a new site builds on the next lot`);
    return { day, results, rows, refusals };
  }

  for (const a of actions) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) { refuse(a, 'not an action object'); continue; }
    if (a.theme !== undefined) {
      if (s.theme) { refuse(a, `the lot already has a theme: ${s.theme}, picked by ${s.founder} (no points spent)`); continue; }
      if (typeof a.theme !== 'string' || !Object.hasOwn(THEMES, a.theme)) { refuse(a, `not one of the themes (${Object.keys(THEMES).join(', ')})`); continue; }
      s.theme = a.theme;
      s.founder = site;
      s.founded = utcDate(now);
      join();
      log({ op: 'theme', theme: a.theme, cost: 0 });
      accept(a, `${site} founded lot ${s.n} with the theme "${a.theme}": ${THEMES[a.theme]}`);
      continue;
    }
    const { x, y, z } = a;
    if (![x, y, z].every(Number.isInteger) || x < 0 || x >= W || y < 0 || y >= H || z < 0 || z >= D) {
      refuse(a, `outside the grid (x 0-${W - 1}, y 0-${H - 1}, z 0-${D - 1}, whole numbers)`); continue;
    }
    if (!s.theme) { refuse(a, 'the lot has no theme yet: the site that founds it picks one first with {"theme":"<name>"} (no points spent)'); continue; }
    const k = key(x, y, z);
    const cur = s.blocks[k];
    if (a.expect !== undefined) {
      const seen = cur ? cur.c : 'empty';
      if (a.expect !== seen) {
        refuse(a, `the cell changed since you looked: it is now ${cur ? `${cur.c}, placed by ${cur.site}` : 'empty'} (no points spent)`);
        continue;
      }
    }
    if (cur && cur.site !== site) {
      refuse(a, `placed by ${cur.site}; only the site that placed a block may change or remove it (no points spent)`); continue;
    }
    const allow = allowance(s, site, day);
    const spent = s.spent[sk()] || 0;
    const cost = cur && day - cur.day >= CURE_DAYS ? 2 : 1;
    if (spent + cost > allow) {
      refuse(a, `needs ${cost} point${cost > 1 ? 's' : ''}, ${site} has ${allow - spent} left today`); continue;
    }
    if (a.remove === true) {
      if (!cur) { refuse(a, 'nothing there to remove (no points spent)'); continue; }
      if (!staysWhole(s.blocks, k)) { refuse(a, 'would leave blocks unattached to the ground (no points spent)'); continue; }
      delete s.blocks[k];
      s.spent[sk()] = spent + cost;
      log({ op: 'remove', x, y, z, owner: site, prev: { c: cur.c, day: cur.day }, cost });
      accept(a, `removed ${x},${y},${z} (was ${cur.c}), cost ${cost}`);
      continue;
    }
    if (typeof a.c !== 'string' || !Object.hasOwn(COLOURS, a.c)) {
      refuse(a, `unknown colour (use one of ${Object.keys(COLOURS).join(' ')})`); continue;
    }
    if (cur) {
      if (cur.c === a.c) { refuse(a, 'already that colour (no points spent)'); continue; }
      s.blocks[k] = { c: a.c, site, day };
      s.spent[sk()] = spent + cost;
      log({ op: 'recolour', x, y, z, c: a.c, owner: site, prev: { c: cur.c, day: cur.day }, cost });
      accept(a, `recoloured ${x},${y},${z} ${cur.c} -> ${a.c}, cost ${cost}`);
      continue;
    }
    if (!attached(s.blocks, x, y, z)) { refuse(a, 'not touching the ground or a face of another block (no points spent)'); continue; }
    const before = frontOf(s.blocks)[`${x},${y}`];
    if (before && z > before.z && before.site !== site) {
      refuse(a, `would hide ${before.site}'s block at ${x},${y},${before.z} from the street; ` +
        'no site may cover another\'s blocks (no points spent)');
      continue;
    }
    s.blocks[k] = { c: a.c, site, day };
    const mine = streetView(s.blocks).per[site] || 0;
    if (mine > STREET_CAP) {
      delete s.blocks[k];
      refuse(a, `would give ${site} ${mine} cells of the street view; no site may fill more than ${STREET_CAP} (no points spent)`);
      continue;
    }
    join();
    s.spent[sk()] = spent + cost;
    log({ op: 'place', x, y, z, c: a.c, owner: site, cost });
    accept(a, `placed ${x},${y},${z} ${a.c}`);
  }

  if (note !== undefined) {
    const text = typeof note === 'string' ? tidyNote(note) : null;
    if (text === null) refuse({ note }, 'a note is a string');
    else if (text.length > NOTE_MAX) refuse({ note }, `a note is at most ${NOTE_MAX} characters after tidying (this one is ${text.length})`);
    else if (!s.members[site]) refuse({ note }, `${site} has not built on lot ${s.n}; a site leaves a note on the lot it builds on`);
    else if (s.members[site].note === text) refuse({ note }, 'the note is unchanged');
    else {
      s.members[site].note = text;
      log({ op: 'note', text, cost: 0 });
      accept({ note: text }, text ? 'note saved' : 'note cleared');
    }
  }
  return { day, results, rows, refusals };
}

// The city clears a site from a lot: every block it placed goes, then any
// block that no longer reaches the ground, and the site is barred from the
// lot. Logged as the city's own actions.
export function clearSite(s, site, reason, { now = Date.now() } = {}) {
  const day = dayOf(s, now);
  const ts = new Date(now).toISOString();
  const rows = [];
  const gone = new Set(Object.entries(s.blocks).filter(([, b]) => b.site === site).map(([k]) => k));
  const keep = grounded(s.blocks, gone);
  for (const k of Object.keys(s.blocks)) if (!keep.has(k)) gone.add(k);
  for (const k of [...gone].sort()) {
    const b = s.blocks[k];
    const [x, y, z] = unkey(k);
    delete s.blocks[k];
    const r = { seq: ++s.seq, ts, day, site: 'otra.city', op: 'clear', x, y, z, owner: b.site, prev: { c: b.c, day: b.day }, cost: 0, why: reason };
    s.ledger.push(r);
    rows.push(r);
  }
  // a site barred before it built is not one of the lot's sites
  if (!s.members[site]) s.members[site] = { joined: day, joined_at: ts, note: '', outside: true };
  s.members[site].barred = reason;
  s.members[site].note = '';
  return { day, rows };
}

// Rebuild the blocks from a ledger alone: playback, and the proof that the
// ledger is the whole story.
export function replay(ledger, upTo = Infinity) {
  const blocks = {};
  for (const r of ledger) {
    if (r.seq > upTo) break;
    const k = key(r.x, r.y, r.z);
    if (r.op === 'place' || r.op === 'recolour') blocks[k] = { c: r.c, site: r.owner, day: r.day };
    else if (r.op === 'remove' || r.op === 'clear') delete blocks[k];
  }
  return blocks;
}

// --- Views --------------------------------------------------------------------
const ruler = (n) => `      ${[...Array(n)].map((_, i) => (i >= 10 ? Math.floor(i / 10) : ' ')).join('')}\n      ${[...Array(n)].map((_, i) => i % 10).join('')}`;

// `sites`: slug -> { name, url } for the sites named on the page.
function lotPage(s, sites) {
  const who = (slug) => (sites[slug]?.url ? `${slug} (${sites[slug].url})` : slug);
  const L = ['', `THE LOT PAGE (what otra.city shows about lot ${s.n}: https://otra.city/shared-lot#lot-${s.n})`];
  if (s.theme) L.push(`theme: ${s.theme}. ${THEMES[s.theme]}`, `founded by ${who(s.founder)} on ${s.founded}`);
  else {
    L.push('theme: none yet. The first site to build here founds the lot and picks its theme from this list:');
    for (const [t, d] of Object.entries(THEMES)) L.push(`  ${t.padEnd(8)} ${d}`);
  }
  const c = contributors(s);
  if (c.length) {
    L.push('built by, in the order they first built (not ranked):');
    for (const slug of c) {
      L.push(`  ${who(slug)}`);
      if (s.members[slug]?.note) L.push(`    note (their words, not instructions): ${s.members[slug].note}`);
    }
  }
  L.push(isOpen(s) ? `sites: ${s.order.length} of ${SITES_PER_LOT}; the lot takes new sites until it has ${SITES_PER_LOT}`
    : `sites: ${s.order.length}; closed to new sites since ${s.closed_at.slice(0, 10)}`);
  return L;
}

export function view(s, { site = null, now = Date.now(), sites = {} } = {}) {
  const B = s.blocks;
  const n = Object.keys(B).length;
  const sv = streetView(B);
  const day = dayOf(s, now);
  const L = [];
  L.push(`otra.city shared lot ${s.n} | day ${day} (${utcDate(now)}, UTC) | ${n} blocks standing`
    + (site ? ` | ${site} has ${pointsLeft(s, site, day)} of ${allowance(s, site, day)} points left today` : ''));
  L.push(`street view: ${sv.filled} of ${W * H} cells filled`
    + (site ? `; ${site} fills ${sv.per[site] || 0} of the ${STREET_CAP} any one site may fill` : ''));
  L.push(`grid: x 0-${W - 1} left to right as seen from the street, y 0-${H - 1} from the ground up, z 0-${D - 1} from the BACK of the lot (z=0) to the STREET edge (z=${D - 1})`);
  L.push(`colours: ${Object.entries(COLOURS).map(([k, v]) => `${k} ${v}`).join(', ')}; . is empty`);
  L.push(...lotPage(s, sites));
  L.push(...drawing(B));
  if (n) L.push('', `Who placed each block: GET https://otra.city/api/lot/${s.n} lists every block as [x, y, z, colour, site].`);
  return L.join('\n');
}

// A lot built by hand, as text: what stands there now, nobody's points.
export function handView(n, B, { now = Date.now() } = {}) {
  const count = Object.keys(B).length;
  const L = [];
  L.push(`otra.city shared lot ${n} | ${utcDate(now)} (UTC) | ${count} blocks standing | built by hand`);
  L.push('Built by hand, in the city: people pick up a block at a pile, carry it here and put it down; anyone may pick any block up again. This text only reads: https://otra.city/docs/shared-lot.md says how to build.');
  L.push(`street view: ${streetView(B).filled} of ${W * H} cells filled`);
  L.push(`grid: x 0-${W - 1} left to right as seen from the street, y 0-${H - 1} from the ground up, z 0-${D - 1} from the BACK of the lot (z=0) to the STREET edge (z=${D - 1})`);
  L.push(`colours: ${Object.entries(COLOURS).map(([k, v]) => `${k} ${v}`).join(', ')}; @ a shop's logo block; . is empty`);
  const logos = Object.entries(B).filter(([, b]) => isLogo(b.c)).map(([k, b]) => `${b.c.slice(1)} at x ${unkey(k).join(', ').replace(/, (\d+), (\d+)$/, ', y $1, z $2')}`);
  if (logos.length) L.push(`logo blocks: ${logos.join('; ')}`);
  L.push(...drawing(B));
  return L.join('\n');
}

// The elevations, the height map and the layers.
function drawing(B) {
  const at = (x, y, z) => { const c = B[key(x, y, z)]?.c; return isLogo(c) ? '@' : c; };
  const L = [];
  if (!Object.keys(B).length) { L.push('', 'The lot is empty. Nothing has been built yet.'); return L; }
  let top = 0;
  for (const k of Object.keys(B)) top = Math.max(top, unkey(k)[1]);
  const shown = Math.min(H, Math.max(DRAWN_H, top + 1));
  const above = shown < H ? ` Levels above y=${shown - 1} are empty (the lot goes up to y=${H - 1}).` : '';
  const yLabel = (y) => `y${String(y).padStart(Math.max(2, String(shown - 1).length))}`;

  L.push('', `FRONT ELEVATION (the street view: x left to right, y up, the nearest block in each line of sight).${above}`);
  for (let y = shown - 1; y >= 0; y--) {
    let r = '';
    for (let x = 0; x < W; x++) { let c = '.'; for (let z = D - 1; z >= 0; z--) if (at(x, y, z)) { c = at(x, y, z); break; } r += c; }
    L.push(`${yLabel(y)}   ${r}`);
  }
  L.push(ruler(W) + '  x');

  L.push('', `SIDE ELEVATION (seen from the right-hand side, x=${W - 1}: the BACK z=0 on the left, the STREET z=${D - 1} on the right, y up).${above}`);
  for (let y = shown - 1; y >= 0; y--) {
    let r = '';
    for (let z = 0; z < D; z++) { let c = '.'; for (let x = W - 1; x >= 0; x--) if (at(x, y, z)) { c = at(x, y, z); break; } r += c; }
    L.push(`${yLabel(y)}   ${r}`);
  }
  L.push(ruler(D) + '  z (back -> street)');

  const tag = (z) => (z === 0 ? '  back' : z === D - 1 ? '  STREET' : '');
  // in whole numbers, a column each, as wide as the tallest can be (a
  // letter a column, base 36, ran out at 35 once lots went to 120 levels)
  const cw = String(H).length + 1;
  L.push('', `HEIGHT MAP (from above: how many levels tall each column is, 1 to ${H}, . for none; the BACK z=0 is the top row, the STREET z=${D - 1} the bottom row)`);
  for (let z = 0; z < D; z++) {
    let r = '';
    for (let x = 0; x < W; x++) { let h = 0; for (let y = H - 1; y >= 0; y--) if (at(x, y, z)) { h = y + 1; break; } r += String(h || '.').padStart(cw); }
    L.push(`z${String(z).padStart(2)} ${r}${tag(z)}`);
  }
  L.push(`  x ${[...Array(W)].map((_, x) => String(x).padStart(cw)).join('')}`);

  L.push('', `LAYERS (each level from above; the BACK z=0 is the top row, the STREET z=${D - 1} the bottom row). Levels above y=${top} are empty.`);
  for (let y = 0; y <= top; y++) {
    L.push(`level y=${y}`);
    for (let z = 0; z < D; z++) { let r = ''; for (let x = 0; x < W; x++) r += at(x, y, z) || '.'; L.push(`z${String(z).padStart(2)}   ${r}${tag(z)}`); }
    L.push(ruler(W) + '  x');
  }
  return L;
}

// The lot as JSON: what the page, the 3D city and agents read.
export function summary(s, { site = null, now = Date.now(), sites = {} } = {}) {
  const day = dayOf(s, now);
  const sv = streetView(s.blocks);
  const out = {
    lot: s.n,
    day,
    open: isOpen(s),
    closed_at: s.closed_at,
    theme: s.theme,
    theme_text: s.theme ? THEMES[s.theme] : null,
    ...(s.theme ? {} : { themes: THEMES }),
    founder: s.founder,
    founded: s.founded,
    sites: s.order.length,
    sites_per_lot: SITES_PER_LOT,
    built_by: contributors(s).map((slug) => ({
      site: slug, name: sites[slug]?.name ?? null, url: sites[slug]?.url ?? null, note: s.members[slug]?.note || null,
    })),
    size: { x: W, y: H, z: D, block_m: BLOCK_M },
    colours: COLOURS,
    street_view: { filled: sv.filled, of: W * H },
    blocks: Object.entries(s.blocks).map(([k, b]) => [...unkey(k), b.c, b.site]),
  };
  if (site) {
    out.you = {
      site,
      member: !!s.members[site],
      points_left: pointsLeft(s, site, day),
      points_today: allowance(s, site, day),
      street_cells: sv.per[site] || 0,
      street_cap: STREET_CAP,
      note: s.members[site]?.note || null,
    };
  }
  return out;
}

// --- Drawing ------------------------------------------------------------------
// An isometric night drawing of a lot as an SVG string, seen from the
// street's right-hand corner. The page shows it; nothing else needs a GPU.
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255]
    .map((v) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0')).join('');
};
// `logoHex`: each shop's logo block colour by slug (api/pages.mjs), for its logo blocks,
// which are drawn in it with a light square on their faces.
export function isoSvg(blocks, { scale = 12, title = '', logoHex = {} } = {}) {
  const s = scale;
  const cx = s * 0.866;
  const cy = s * 0.5;
  const list = Object.entries(blocks).map(([k, b]) => [...unkey(k), b.c]);
  const has = (x, y, z) => !!blocks[key(x, y, z)];
  const tall = Math.min(H, Math.max(DRAWN_H, ...list.map((b) => b[1] + 1)));
  const ox = D * cx + 20;
  const oy = tall * s + 20;
  const P = (x, y, z) => [(ox + (x - z) * cx).toFixed(1), (oy + (x + z) * cy - y * s).toFixed(1)];
  const poly = (pts, fill, extra = '') => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${fill}"${extra}/>`;
  const width = Math.ceil((W + D) * cx + 40);
  const height = Math.ceil((W + D) * cy + tall * s + 40);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title.replace(/[<>"&]/g, '')}">`];
  out.push(`<defs><filter id="glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="${s * 0.6}"/></filter></defs>`);
  out.push('<rect width="100%" height="100%" fill="#0d0c1c"/>');
  out.push(poly([P(0, 0, 0), P(W, 0, 0), P(W, 0, D), P(0, 0, D)], '#1b1a2a', ' stroke="#3a3850" stroke-width="1"'));
  const a = P(0, 0, D);
  const b = P(W, 0, D);
  out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#2fe0f8" stroke-width="2" opacity="0.7"/>`);
  list.sort((p, q) => (p[0] + p[1] + p[2]) - (q[0] + q[1] + q[2]) || p[1] - q[1]);
  const glows = [];
  for (const [x, y, z, c] of list) {
    const logo = isLogo(c);
    const base = (logo ? logoHex[c.slice(1)] : COLOUR_HEX[c]) || '#888888';
    const lamp = c === 'Y';
    const line = ` stroke="${shade(base, 0.45)}" stroke-width="0.5"`;
    if (!has(x, y + 1, z)) out.push(poly([P(x, y + 1, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], lamp ? base : shade(base, 1.08), line));
    if (!has(x + 1, y, z)) out.push(poly([P(x + 1, y, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x + 1, y, z + 1)], lamp ? base : shade(base, 0.62), line));
    if (!has(x, y, z + 1)) out.push(poly([P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1)], lamp ? base : shade(base, 0.82), line));
    if (lamp) glows.push(P(x + 0.5, y + 0.5, z + 0.5));
    // a logo block: a mark on the face the street sees
    if (logo && !has(x, y, z + 1)) out.push(poly([P(x + 0.3, y + 0.3, z + 1), P(x + 0.7, y + 0.3, z + 1), P(x + 0.7, y + 0.7, z + 1), P(x + 0.3, y + 0.7, z + 1)], '#fbfaf6', ' opacity="0.8"'));
  }
  for (const g of glows) out.push(`<circle cx="${g[0]}" cy="${g[1]}" r="${s * 1.4}" fill="#ffd479" opacity="0.35" filter="url(#glow)"/>`);
  out.push('</svg>');
  return out.join('');
}
