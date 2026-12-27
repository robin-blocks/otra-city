// Building by hand (docs/agent-presence/design.md, "Building by hand"; Robin,
// 2026-12-17): the shared lots' blocks and the block piles beside them, kept
// by the presence server because it already knows where everybody stands.
//
// What a body can do, and nothing else:
// - carry one block at a time;
// - pick up a block from a pile or a lot, anyone's, if its hands are empty,
//   nothing sits on the block, nothing would be left hanging without it, and
//   it is within reach;
// - put the block it carries on a lot (or back on a pile), on the ground or
//   against a face of another block, within reach, where nobody is standing.
// Nothing on a lot is anyone's: no owners, no points, no covering rule. These
// are rules of nature (what a body can lift and reach, what rests on what),
// not rules of conduct.
//
// Every block picked up or put down is kept, who and when, in an append-only
// history (a JSON line each, a file a day), so the city's building can be
// played back: each day's file starts with every lot and pile as they stand,
// and a top-up lists the blocks it added. The lots and piles as they stand are kept in one file,
// rewritten after each change, so a restart (Fly stops the machine when the
// city is empty) loses nothing.
//
// The grid is the shared lot's (lib/shared-lot.mjs): x 0-19 left to right as
// seen from the street, y 0-119 up, z 0-19 from the back of the lot to the
// street edge, in 0.5 m blocks; grid (x, y, z) sits at lot-local
// (-4.75 + x/2, 0.25 + y/2, -4.75 + z/2), turned by the lot's yaw like a plot.
//
// Logo blocks (Robin, 2026-12-18): every shop has one block in its own
// colour with its logo on it, in front of its public building space.
// A side grid uses { lot: "side/<address-id>" }. Anyone may pick it
// up and put it on a lot like any block. Once one of a shop's logo blocks
// is put on a lot, the shop puts out another RESTOCK_MS later, if its spot
// is still empty then. A logo block never goes on a pile: put on its own
// shop's spot it goes back to the shop (into the shop, when there is one
// there already), and someone who leaves the city carrying one takes it
// home. A logo block's code is "@" and the shop's slug ("@sleepzly"); the
// eight colours are single letters. A shop's spot is a one-cell grid,
// (0, 0, 0), at {shop: slug}.
import { PILES, SIDE, sideCellOk, sideLayout } from '../public/js/build-spaces.mjs';
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import { W, H, D, BLOCK_M, LOTS } from '../lib/shared-lot.mjs';
import { weekOf, iso } from '../lib/challenge.mjs';

export const REACH_M = 3;          // from your hands to the block, as the page shows it
const REACH_SLACK_M = 0.6;         // the server's allowance for a body still moving
const HANDS_M = 1.2;               // hands above the feet
const BODY_R = 0.3, BODY_H = 1.8;  // a person, for "someone is standing there"
const ACT_BURST = 4, ACT_EVERY_MS = 400;
const REFILL_MS = 10 * 60e3;
export const COLOUR_NAMES = {
  W: 'white', R: 'red', K: 'black', G: 'grey', S: 'brown', B: 'blue', N: 'green', Y: 'lamp yellow',
};
const CODES = Object.keys(COLOUR_NAMES);

export const SPOT_Y = 0.3;          // the pavement's top (PAVE_H in public/js/roads.js)
export const HIGHEST_N = 3;         // the highest logo blocks the city lists (Robin, 2026-12-18)
export const MOST_N = 3;            // and the shops with the most on the lots (Robin, 2026-12-19)
export const STANDINGS_N = 10;      // the weekly challenge's standings (lib/challenge.mjs)
const WINNERS_KEPT = 52, WINNERS_SENT = 8;
export const RESTOCK_MS = 10 * 60e3;
const RESTOCK_EVERY_MS = 15e3;
export const isLogo = (c) => typeof c === 'string' && /^@[a-z0-9][a-z0-9-]{0,79}$/.test(c);
export const logoOf = (slug) => `@${slug}`;
export const shopOf = (c) => (isLogo(c) ? c.slice(1) : null);
export const isCode = (c) => CODES.includes(c) || isLogo(c);
const shopCellOk = (x, y, z) => x === 0 && y === 0 && z === 0;

// The piles: a stepped heap of 56 blocks, 6 x 6 at the bottom, 4 x 4, then
// 2 x 2 on top, on open ground beside each lot at the boulevard's west end.
// Grid (x, y, z) of a pile sits at pile-local (-1.25 + x/2, 0.25 + y/2,
// -1.25 + z/2).
export const PILE = { w: 6, h: 3, d: 6 };
export { PILES };
export const pileCellOk = (x, y, z) =>
  [x, y, z].every(Number.isInteger) && x >= 0 && z >= 0 && x < PILE.w && z < PILE.d &&
  y >= 0 && y < PILE.h && y <= Math.min(x, PILE.w - 1 - x, z, PILE.d - 1 - z);
const lotCellOk = (x, y, z) =>
  [x, y, z].every(Number.isInteger) && x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D;

const key = (x, y, z) => `${x},${y},${z}`;
const unkey = (k) => k.split(',').map(Number);
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// Lot-local or pile-local to the world, as three.js turns a plot: rotation
// about y by yaw, then the position.
function toWorld(place, lx, ly, lz) {
  const c = Math.cos(place.yaw || 0), s = Math.sin(place.yaw || 0);
  return [place.x + lx * c + lz * s, ly, place.z - lx * s + lz * c];
}
export function cellCentre(kind, place, x, y, z) {
  if (kind === 'lot' && place.side) {
    return toWorld(place, (x + 0.5) * BLOCK_M - SIDE.half, SIDE.y + (y + 0.5) * BLOCK_M, (z + 0.5) * BLOCK_M - SIDE.halfDepth);
  }
  const half = kind === 'lot' ? 5 : kind === 'shop' ? BLOCK_M / 2 : (PILE.w * BLOCK_M) / 2;
  const base = kind === 'shop' ? SPOT_Y : 0;
  return toWorld(place, -half + BLOCK_M / 2 + x * BLOCK_M, base + BLOCK_M / 2 + y * BLOCK_M, -half + BLOCK_M / 2 + z * BLOCK_M);
}

// Distance from someone's hands to the nearest point of a block.
export function reachTo(p, centre) {
  const hand = [p[0], p[1] + HANDS_M, p[2]];
  const h = BLOCK_M / 2;
  let d2 = 0;
  for (let i = 0; i < 3; i++) {
    const e = Math.max(0, Math.abs(hand[i] - centre[i]) - h);
    d2 += e * e;
  }
  return Math.sqrt(d2);
}

export function createBuilding({ dir = '', now = () => Date.now(), log = console.log } = {}) {
  // a lot's `since`: when each logo block on it was put where it is (ms),
  // so the highest are listed first come, first listed
  const lots = new Map(LOTS.map(({ n }) => [n, { n, place: null, blocks: new Map(), since: new Map() }]));
  const piles = new Map(PILES.map((p) => [p.id, { ...p, blocks: new Map() }]));
  // slug -> { slug, name, place: the spot's {x, z, yaw} or null until the
  // city's plot index is read, blocks: its one cell, due: when it puts out
  // another (ms) or null }
  const shops = new Map();
  // the weekly challenge: when the week being played began (ms), and the
  // weeks that are over, newest first: {starts, ends, winner, top}
  let week = null;
  let winners = [];
  const shopName = (slug) => shops.get(slug)?.name || slug;
  // what a block is called: "red", "Sleepzly logo"; with its article
  const nameOf = (c) => (isLogo(c) ? `${shopName(shopOf(c))} logo` : COLOUR_NAMES[c] || 'odd');
  const aOf = (c) => `${/^[aeiou]/i.test(nameOf(c)) ? 'an' : 'a'} ${nameOf(c)}`;

  // --- kept state ---------------------------------------------------------------
  const statePath = dir ? join(dir, 'state.json') : '';
  let dirty = null;
  const savedPiles = new Set();
  function sideLot(n) {
    if (!lots.has(n)) lots.set(n, { n, side: true, place: null, blocks: new Map(), since: new Map() });
    return lots.get(n);
  }
  function load() {
    if (!statePath) return false;
    try {
      const s = JSON.parse(readFileSync(statePath, 'utf8'));
      for (const [n, l] of Object.entries(s.lots || {})) {
        const lot = n.startsWith('side/') ? sideLot(n) : lots.get(Number(n));
        if (!lot) continue;
        lot.blocks = new Map(Object.entries(l.blocks || {}).filter(([k, c]) => (lot.side ? sideCellOk : lotCellOk)(...unkey(k)) && isCode(c)));
        lot.since = new Map(Object.entries(l.since || {}).filter(([k, t]) => isLogo(lot.blocks.get(k)) && Number.isFinite(t)));
        for (const [k, c] of lot.blocks) if (isLogo(c) && !lot.since.has(k)) lot.since.set(k, 0);
      }
      for (const [id, p] of Object.entries(s.piles || {})) {
        savedPiles.add(id);
        const pile = piles.get(id);
        if (pile) pile.blocks = new Map(Object.entries(p.blocks || {}).filter(([k, c]) => pileCellOk(...unkey(k)) && CODES.includes(c)));
      }
      // A spot left empty with nothing due was emptied by someone still
      // carrying its block when the server stopped: that block went with
      // them, so the shop puts out another in its own time.
      for (const [slug, sh] of Object.entries(s.shops || {})) {
        if (!isLogo(logoOf(slug))) continue;
        const blocks = new Map(Object.entries(sh.blocks || {}).filter(([k, c]) => shopCellOk(...unkey(k)) && c === logoOf(slug)));
        shops.set(slug, { slug, name: sh.name || slug, place: null, blocks,
          due: Number.isFinite(sh.due) ? sh.due : blocks.size ? null : now() + RESTOCK_MS });
      }
      if (Number.isFinite(s.challenge?.week)) week = s.challenge.week;
      if (Array.isArray(s.challenge?.winners)) winners = s.challenge.winners.filter((w) => w?.starts && w?.ends);
      return true;
    } catch (e) {
      if (e.code !== 'ENOENT') log(`building state not read: ${e.message}`);
      return false;
    }
  }
  function write() {
    clearTimeout(dirty);
    dirty = null;
    {
      const s = {
        version: 1, at: new Date(now()).toISOString(),
        lots: Object.fromEntries([...lots].map(([n, l]) => [n, { blocks: Object.fromEntries(l.blocks), since: Object.fromEntries(l.since) }])),
        piles: Object.fromEntries([...piles].map(([id, p]) => [id, { blocks: Object.fromEntries(p.blocks) }])),
        shops: Object.fromEntries([...shops].map(([slug, sh]) => [slug, { name: sh.name, blocks: Object.fromEntries(sh.blocks), due: sh.due }])),
        challenge: { week, winners },
      };
      try {
        mkdirSync(dir, { recursive: true });
        writeFileSync(statePath + '.tmp', JSON.stringify(s));
        renameSync(statePath + '.tmp', statePath);
      } catch (e) { log(`building state not written: ${e.message}`); }
    }
  }
  function save() {
    if (!statePath) return;
    clearTimeout(dirty);
    dirty = setTimeout(write, 300);
  }
  // The history: only ever added to. Each day's file, and each start of the
  // server, begins with every lot and pile as they stand, so the building
  // can be played back from any day without the days before it.
  let keptDay = null;
  function keep(line) {
    const day = line.at.slice(0, 10);
    if (day !== keptDay) {
      keptDay = day;
      if (line.act !== 'here') {
        keep({ at: line.at, act: 'here', ...recordedWorld() });
      }
    }
    const json = JSON.stringify(line);
    log('BUILD ' + json);
    if (!dir) return;
    try {
      mkdirSync(join(dir, 'history'), { recursive: true });
      appendFileSync(join(dir, 'history', `${line.at.slice(0, 10)}.jsonl`), json + '\n');
    } catch (e) { log(`building history not written: ${e.message}`); }
  }

  // --- piles ---------------------------------------------------------------------
  // Topped up to full, bottom layer first, with the eight colours mixed evenly.
  const pileCells = [];
  for (let y = 0; y < PILE.h; y++) for (let x = 0; x < PILE.w; x++) for (let z = 0; z < PILE.d; z++) {
    if (pileCellOk(x, y, z)) pileCells.push([x, y, z]);
  }
  function refill(initial = false) {
    const changes = [];
    for (const pile of piles.values()) {
      if (initial && savedPiles.has(pile.id)) continue;
      for (const [x, y, z] of pileCells) {
        const k = key(x, y, z);
        if (pile.blocks.has(k)) continue;
        if (y > 0 && !pile.blocks.has(key(x, y - 1, z))) continue;
        const c = CODES[randomInt(CODES.length)];
        pile.blocks.set(k, c);
        changes.push({ at: { pile: pile.id }, x, y, z, c });
      }
    }
    if (changes.length) {
      keep({ at: new Date(now()).toISOString(), act: 'refill', blocks: changes.length,
        added: changes.map(({ at, x, y, z, c }) => [at.pile, x, y, z, c]) });
      save();
    }
    return changes;
  }
  let onRefill = null;
  load();
  refill(true);
  const refilling = setInterval(() => { const ch = refill(); if (ch.length) onRefill?.(ch); }, REFILL_MS);
  refilling.unref?.();

  // --- shops' logo blocks --------------------------------------------------------
  // A shop puts out a logo block on its spot: when it first comes to the
  // city, and RESTOCK_MS after one of its logo blocks went onto a lot, if
  // the spot is still empty then (one back on it since, and it needs none).
  function stock(sh, why) {
    const c = logoOf(sh.slug);
    sh.blocks.set(key(0, 0, 0), c);
    sh.due = null;
    keep({ at: new Date(now()).toISOString(), act: 'stock', where: { shop: sh.slug }, x: 0, y: 0, z: 0, c, why });
    save();
    return { at: { shop: sh.slug }, x: 0, y: 0, z: 0, c };
  }
  function restock() {
    const t = now();
    const changes = [];
    for (const sh of shops.values()) {
      if (sh.due == null || sh.due > t || !sh.place) continue;
      if (sh.blocks.size) { sh.due = null; save(); continue; }
      changes.push(stock(sh, 'restock'));
    }
    return changes;
  }
  const restocking = setInterval(() => { const ch = restock(); if (ch.length) onRefill?.(ch); }, RESTOCK_EVERY_MS);
  restocking.unref?.();

  // --- where things are -----------------------------------------------------------
  // The lots' places, and the shops, come from the city's plot index, read by
  // the presence server with the listings: [{slug, type, name, x, z, yaw}].
  // Every shop there has a spot; a shop new to the city puts its logo block
  // out at once. A shop gone from the index takes its spot (and the block on
  // it) away; its logo blocks on the lots stay. Returns {moved, changes}:
  // whether any place changed (pages need everything again) and the blocks
  // that came or went.
  const samePlace = (a, b) => !!a && !!b && a.x === b.x && a.z === b.z && a.yaw === b.yaw;
  function setPlaces(manifestLots) {
    roll();
    let moved = false;
    const changes = [];
    for (const { n, plot } of LOTS) {
      const p = manifestLots.find((l) => l.slug === plot);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) {
        const place = { x: p.x, z: p.z, yaw: p.yaw || 0 };
        if (!samePlace(place, lots.get(n).place)) moved = true;
        lots.get(n).place = place;
      }
    }
    const listed = manifestLots.filter((l) => (l?.type === 'shop' || l?.type === 'freeform') && isLogo(logoOf(l.slug || '')) &&
      Number.isFinite(l.x) && Number.isFinite(l.z));
    if (!listed.length) return { moved, changes };   // a city with no shops is a misread index
    const seen = new Set();
    const active = new Set();
    for (const l of listed) {
      seen.add(l.slug);
      const { pad, pickup: place } = sideLayout(l);
      const side = sideLot('side/' + (l.lot || l.slug));
      active.add(side.n);
      if (side.slug !== l.slug || !samePlace(pad, side.place)) moved = true;
      side.place = { ...pad, side: true };
      side.slug = l.slug;
      side.name = l.name || l.slug;
      let sh = shops.get(l.slug);
      const isNew = !sh;
      if (isNew) { sh = { slug: l.slug, name: l.name || l.slug, place: null, blocks: new Map(), due: null }; shops.set(l.slug, sh); }
      if (!samePlace(place, sh.place)) moved = true;
      sh.place = place;
      if (l.name && sh.name !== l.name) { sh.name = l.name; moved = true; save(); }
      if (isNew) changes.push(stock(sh, 'new'));
    }
    for (const side of lots.values()) {
      if (side.side && !active.has(side.n)) side.place = null;
    }
    for (const [slug, sh] of [...shops]) {
      if (seen.has(slug)) continue;
      shops.delete(slug);
      moved = true;
      keep({ at: new Date(now()).toISOString(), act: 'gone', where: { shop: slug } });
      if (sh.blocks.size) changes.push({ at: { shop: slug }, x: 0, y: 0, z: 0, c: null });
      save();
    }
    return { moved, changes };
  }
  function spot(at) {
    if (at && lots.has(at.lot)) {
      const lot = lots.get(at.lot);
      return lot.place ? { kind: 'lot', thing: lot, place: lot.place, ok: lot.side ? sideCellOk : lotCellOk, name: lot.side ? `the building space beside ${lot.name}` : `Shared Lot ${lot.n}` } : null;
    }
    if (at && typeof at.pile === 'string' && piles.has(at.pile)) {
      const pile = piles.get(at.pile);
      return { kind: 'pile', thing: pile, place: pile, ok: pileCellOk, name: 'the pile' };
    }
    if (at && typeof at.shop === 'string' && shops.has(at.shop)) {
      const sh = shops.get(at.shop);
      return sh.place ? { kind: 'shop', thing: sh, place: sh.place, ok: shopCellOk, name: `the pavement outside ${sh.name}` } : null;
    }
    return null;
  }
  const atOf = (s) => (s.kind === 'lot' ? { lot: s.thing.n } : s.kind === 'shop' ? { shop: s.thing.slug } : { pile: s.thing.id });

  // Every block still rests on the ground, through the blocks it touches, if
  // `gone` were taken away.
  function allRest(blocks, gone) {
    const left = new Set([...blocks.keys()].filter((k) => k !== gone));
    const seen = new Set();
    const todo = [...left].filter((k) => unkey(k)[1] === 0);
    for (const k of todo) seen.add(k);
    while (todo.length) {
      const [x, y, z] = unkey(todo.pop());
      for (const [dx, dy, dz] of FACES) {
        const n = key(x + dx, y + dy, z + dz);
        if (left.has(n) && !seen.has(n)) { seen.add(n); todo.push(n); }
      }
    }
    return seen.size === left.size;
  }

  // --- acting -------------------------------------------------------------------
  // `me` is the presence server's client: {id, p, placed, observe, tag, hold}.
  // `people` is every client, for "someone is standing there". Returns
  // {ok:true, change, said} or {ok:false, why}.
  function paced(me) {
    const t = now();
    me.acts = Math.min(ACT_BURST, (me.acts ?? ACT_BURST) + (t - (me.actRefilled ?? t)) / ACT_EVERY_MS);
    me.actRefilled = t;
    if (me.acts < 1) return false;
    me.acts -= 1;
    return true;
  }
  function who(me) {
    return { id: me.id, ...(me.tag?.name ? { name: me.tag.name } : {}), ...(me.tag?.site ? { site: me.tag.site } : {}) };
  }
  function check(me, msg) {
    roll();
    if (!me || me.observe) return { why: 'a camera has no hands' };
    if (!me.placed) return { why: 'not in the city yet' };
    const s = spot(msg?.at);
    if (!s) return { why: 'no such lot or pile here' };
    const { x, y, z } = msg;
    if (!s.ok(x, y, z)) return { why: `outside ${s.name}` };
    const centre = cellCentre(s.kind, s.place, x, y, z);
    if (reachTo(me.p, centre) > REACH_M + REACH_SLACK_M) return { why: `out of reach: come within ${REACH_M} m` };
    if (!paced(me)) return { why: 'too fast' };
    return { s, centre, k: key(x, y, z) };
  }

  function take(me, msg) {
    const r = check(me, msg);
    if (r.why) return { ok: false, why: r.why };
    const { s, k } = r;
    const { x, y, z } = msg;
    if (me.hold) return { ok: false, why: `your hands are full: you carry ${aOf(me.hold)} block` };
    const c = s.thing.blocks.get(k);
    if (!c) return { ok: false, why: 'there is no block there' };
    if (s.thing.blocks.has(key(x, y + 1, z))) return { ok: false, why: 'another block sits on it' };
    if (s.kind === 'lot' && !allRest(s.thing.blocks, k)) return { ok: false, why: 'blocks would be left hanging in the air without it' };
    s.thing.blocks.delete(k);
    s.thing.since?.delete(k);
    me.hold = c;
    me.holdFrom = s.kind === 'pile' ? s.thing.id : null;
    const at = new Date(now()).toISOString();
    keep({ at, act: 'take', who: who(me), where: atOf(s), x, y, z, c });
    save();
    return { ok: true, change: { at: atOf(s), x, y, z, c: null }, c,
      said: `picked up ${aOf(c)} block from ${s.name}` };
  }

  function put(me, msg, people = []) {
    const r = check(me, msg);
    if (r.why) return { ok: false, why: r.why };
    const { s, k, centre } = r;
    const { x, y, z } = msg;
    if (!me.hold) return { ok: false, why: 'your hands are empty: pick up a block first' };
    const held = me.hold;
    if (isLogo(held) && s.kind === 'pile') {
      return { ok: false, why: `a logo block goes on a lot, or back to its shop (${shopName(shopOf(held))}), not on a pile` };
    }
    if (s.kind === 'shop') {
      const sh = s.thing;
      if (held !== logoOf(sh.slug)) {
        return { ok: false, why: isLogo(held)
          ? `that spot is ${sh.name}'s: ${aOf(held)} block goes back to ${shopName(shopOf(held))}, or on a lot`
          : `that spot is for ${sh.name}'s logo block: put ${aOf(held)} block on a lot or a pile` };
      }
      // one out already: this one goes back into the shop
      if (sh.blocks.has(k)) {
        me.hold = null;
        me.holdFrom = null;
        keep({ at: new Date(now()).toISOString(), act: 'home', who: who(me), where: atOf(s), c: held });
        return { ok: true, change: null, said: `took the ${sh.name} logo block back into ${sh.name}: it has one out already` };
      }
    }
    if (s.thing.blocks.has(k)) return { ok: false, why: 'there is a block there already' };
    const below = y > 0 ? s.thing.blocks.get(key(x, y - 1, z)) : null;
    const beside = FACES.map(([dx, dy, dz]) => s.thing.blocks.get(key(x + dx, y + dy, z + dz))).find(Boolean);
    if (y > 0 && !below && !beside) return { ok: false, why: 'it would hang in the air: put it on the ground or against another block' };
    if (s.kind === 'pile' && y > 0 && !below) return { ok: false, why: 'a pile is a heap: put it on top of another block' };
    const h = BLOCK_M / 2;
    for (const o of people) {
      if (!o.placed || o.observe) continue;
      const dx = Math.max(0, Math.abs(o.p[0] - centre[0]) - h);
      const dz = Math.max(0, Math.abs(o.p[2] - centre[2]) - h);
      const overlapY = o.p[1] < centre[1] + h && o.p[1] + BODY_H > centre[1] - h;
      if (dx * dx + dz * dz < BODY_R * BODY_R && overlapY) {
        return { ok: false, why: o === me ? 'you are standing there' : 'someone is standing there' };
      }
    }
    const c = me.hold;
    s.thing.blocks.set(k, c);
    me.hold = null;
    me.holdFrom = null;
    const at = new Date(now()).toISOString();
    keep({ at, act: 'put', who: who(me), where: atOf(s), x, y, z, c });
    if (s.kind === 'shop') {
      s.thing.due = null;
      save();
      return { ok: true, change: { at: atOf(s), x, y, z, c }, said: `put the ${s.thing.name} logo block back outside ${s.thing.name}` };
    }
    // a logo block on a lot: its shop puts out another in a while, if its
    // spot is empty then
    if (s.kind === 'lot' && isLogo(c)) s.thing.since.set(k, now());
    const sh = s.kind === 'lot' ? shops.get(shopOf(c)) : null;
    if (sh && !sh.blocks.size && sh.due == null) sh.due = now() + RESTOCK_MS;
    save();
    const how = y === 0 ? 'on the ground' : below ? `on ${aOf(below)} block` : `against ${aOf(beside)} block`;
    const change = { at: atOf(s), x, y, z, c };
    if (sh?.due) change.restock_at = new Date(sh.due).toISOString();
    return { ok: true, change, said: `put ${aOf(c)} block ${how}, on ${s.name}` };
  }

  // Someone who leaves with a block in their hands: it goes back on a pile
  // (the one it came from if there is room), never left in the street.
  function letGo(me) {
    if (!me?.hold) return null;
    const c = me.hold;
    me.hold = null;
    // a logo block goes home: onto its shop's spot, or into the shop when
    // there is one out already
    if (isLogo(c)) {
      const sh = shops.get(shopOf(c));
      const at = new Date(now()).toISOString();
      if (!sh) { keep({ at, act: 'lost', who: who(me), c }); return null; }
      if (sh.blocks.size || !sh.place) { keep({ at, act: 'home', who: who(me), where: { shop: sh.slug }, c }); return null; }
      sh.blocks.set(key(0, 0, 0), c);
      sh.due = null;
      keep({ at, act: 'return', who: who(me), where: { shop: sh.slug }, x: 0, y: 0, z: 0, c });
      save();
      return { at: { shop: sh.slug }, x: 0, y: 0, z: 0, c };
    }
    const order = [...piles.values()].sort((a, b) => (b.id === me.holdFrom) - (a.id === me.holdFrom));
    for (const pile of order) {
      for (const [x, y, z] of pileCells) {
        const k = key(x, y, z);
        if (pile.blocks.has(k) || (y > 0 && !pile.blocks.has(key(x, y - 1, z)))) continue;
        pile.blocks.set(k, c);
        keep({ at: new Date(now()).toISOString(), act: 'return', who: who(me), where: { pile: pile.id }, x, y, z, c });
        save();
        return { at: { pile: pile.id }, x, y, z, c };
      }
    }
    keep({ at: new Date(now()).toISOString(), act: 'lost', who: who(me), c });
    return null;
  }

  // The highest logo blocks on the lots (Robin, 2026-12-18: "some sort of
  // incentive to build and place your logo block as high as possible"):
  // each shop once, at its highest block, highest first; at the same
  // height, the one put there first. y is the layer, 0 on the ground; `m`
  // is the height of its top in metres.
  function highest(n = HIGHEST_N) { return tallest(n); }
  // `from` and `to` (ms) keep only the blocks put where they are in between.
  function tallest(n, from = -Infinity, to = Infinity) {
    const best = new Map();
    for (const lot of lots.values()) {
      if (lot.side) continue;
      for (const [k, c] of lot.blocks) {
        if (!isLogo(c)) continue;
        const [x, y, z] = unkey(k);
        const since = lot.since.get(k) ?? 0;
        if (since < from || since >= to) continue;
        const slug = shopOf(c);
        const b = best.get(slug);
        if (!b || y > b.y || (y === b.y && since < b.since)) best.set(slug, { slug, lot: lot.n, x, y, z, since });
      }
    }
    return [...best.values()]
      .sort((a, b) => b.y - a.y || a.since - b.since || (a.slug < b.slug ? -1 : 1))
      .slice(0, n)
      .map((b) => ({ ...b, name: shopName(b.slug), m: (b.y + 1) * BLOCK_M, since: b.since ? new Date(b.since).toISOString() : null }));
  }

  // The shops with the most logo blocks on the lots (Robin, 2026-12-19: "the
  // top three with the highest number of logo blocks, because it's possible
  // to place multiple logo blocks"): each shop once, by how many of its
  // blocks stand on the shared lots, all lots together; a block being
  // carried, on a pile or back at its shop is not on a lot. At the same
  // count, the one that had that many first: its blocks there now were all
  // put by `since`, the time the last of them went where it is.
  function most(n = MOST_N) {
    const by = new Map();
    for (const lot of lots.values()) {
      if (lot.side) continue;
      for (const [k, c] of lot.blocks) {
        if (!isLogo(c)) continue;
        const slug = shopOf(c);
        const b = by.get(slug) || by.set(slug, { slug, count: 0, lots: new Set(), since: 0 }).get(slug);
        b.count += 1;
        b.lots.add(lot.n);
        b.since = Math.max(b.since, lot.since.get(k) ?? 0);
      }
    }
    return [...by.values()]
      .sort((a, b) => b.count - a.count || a.since - b.since || (a.slug < b.slug ? -1 : 1))
      .slice(0, n)
      .map((b) => ({ slug: b.slug, name: shopName(b.slug), count: b.count, lots: [...b.lots].sort((x, y) => x - y),
        since: b.since ? new Date(b.since).toISOString() : null }));
  }

  // The Long Haul uses the current footprint of each placed logo. Round
  // away rotation noise before comparing equal distances on opposite streets.
  function farthest() {
    const best = new Map();
    for (const lot of lots.values()) {
      if (!lot.place) continue;
      for (const [k, since] of lot.since) {
        const slug = shopOf(lot.blocks.get(k));
        const home = shops.get(slug)?.place;
        if (!home) continue;
        const [x, y, z] = unkey(k);
        const [wx, , wz] = cellCentre('lot', lot.place, x, y, z);
        const mm = Math.round(1000 * Math.hypot(wx - home.x, wz - home.z));
        const prior = best.get(slug);
        if (!prior || mm > prior.mm || (mm === prior.mm && since < prior.since)) {
          best.set(slug, { slug, lot: lot.n, x, y, z, mm, since });
        }
      }
    }
    return [...best.values()]
      .sort((a, b) => b.mm - a.mm || a.since - b.since || a.slug.localeCompare(b.slug))
      .slice(0, 3)
      .map(({ mm, since, ...entry }) => ({ ...entry, name: shopName(entry.slug),
        m: mm / 1000, since: since ? new Date(since).toISOString() : null }));
  }

  // The weekly challenge (lib/challenge.mjs). When a week is over, who won it
  // is settled before anything else moves: every take, put and look calls this
  // first. The server sleeps while the city is empty, and nothing moves then
  // either, so a week that ended in its sleep is settled just as exactly when
  // it wakes; so is each of several.
  function roll() {
    const { from } = weekOf(now());
    if (week === null) { week = from; save(); return; }
    while (week < from) {
      const { from: starts, to: ends } = weekOf(week);
      const top = tallest(HIGHEST_N, starts, ends);
      const over = { starts: iso(starts), ends: iso(ends), winner: top[0] || null, top };
      week = ends;
      winners = [over, ...winners].slice(0, WINNERS_KEPT);
      keep({ at: iso(now()), act: 'week', ...over });
      save();
    }
  }
  function challenge() {
    roll();
    const { from, to } = weekOf(week);
    return { starts: iso(from), ends: iso(to), standings: tallest(STANDINGS_N, from, to),
      winners: winners.slice(0, WINNERS_SENT).map(({ starts, ends, winner }) => ({ starts, ends, winner })) };
  }

  // The recorder starts before the manifest has placed the side grids.
  // Include saved blocks even while their street coordinates are unknown.
  function recordedWorld() {
    const blocks = t => [...t.blocks].map(([k, c]) => [...unkey(k), c]);
    return {
      lots: [...lots.values()].map(l => ({ n: l.n, blocks: blocks(l) })),
      piles: [...piles.values()].map(p => ({ id: p.id, blocks: blocks(p) })),
      shops: [...shops.values()].map(s => ({ slug: s.slug, blocks: blocks(s) })),
    };
  }

  // Everything as it stands, for a page arriving in the city and for the
  // read-only HTTP view.
  function grids(side) {
    return [...lots.values()].filter(l => !!l.side === side && (!side || l.place)).map(l => ({
      n: l.n, place: l.place, ...(side ? { slug: l.slug, name: l.name } : {}),
      blocks: [...l.blocks].map(([k, c]) => [...unkey(k), c]),
    }));
  }
  function snapshot() {
    return {
      reach: REACH_M,
      lots: grids(false),
      sides: grids(true),
      piles: [...piles.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, blocks: [...p.blocks].map(([k, c]) => [...unkey(k), c]) })),
      // each shop's spot: where it is, its logo block if it is there, and
      // when the shop puts out another if it is not
      shops: [...shops.values()].map((sh) => ({ slug: sh.slug, name: sh.name, ...(sh.place || { x: null, z: null, yaw: 0 }),
        blocks: [...sh.blocks].map(([k, c]) => [...unkey(k), c]), restock_at: sh.due ? new Date(sh.due).toISOString() : null })),
      highest: highest(),
      most: most(),
      farthest: farthest(),
      challenge: challenge(),
    };
  }

  return {
    setPlaces, take, put, letGo, snapshot, recordedWorld, refill, restock, highest, most, farthest, challenge,
    onRefill: (fn) => { onRefill = fn; },
    flush() { if (dirty) write(); },
    stop() { clearInterval(refilling); clearInterval(restocking); clearTimeout(dirty); },
  };
}
