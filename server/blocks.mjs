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
// seen from the street, y 0-11 up, z 0-19 from the back of the lot to the
// street edge, in 0.5 m blocks; grid (x, y, z) sits at lot-local
// (-4.75 + x/2, 0.25 + y/2, -4.75 + z/2), turned by the lot's yaw like a plot.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import { W, H, D, BLOCK_M, LOTS } from '../lib/shared-lot.mjs';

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

// The piles: a stepped heap of 56 blocks, 6 x 6 at the bottom, 4 x 4, then
// 2 x 2 on top, on open ground beside each lot at the boulevard's west end.
// Grid (x, y, z) of a pile sits at pile-local (-1.25 + x/2, 0.25 + y/2,
// -1.25 + z/2).
export const PILE = { w: 6, h: 3, d: 6 };
export const PILES = [
  { id: 'pile-1', name: 'the block pile by Shared Lot 1', x: -57.5, z: 9, yaw: 0 },
  { id: 'pile-2', name: 'the block pile by Shared Lot 2', x: -57.5, z: -9, yaw: 0 },
];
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
  const half = kind === 'lot' ? 5 : (PILE.w * BLOCK_M) / 2;
  return toWorld(place, -half + BLOCK_M / 2 + x * BLOCK_M, BLOCK_M / 2 + y * BLOCK_M, -half + BLOCK_M / 2 + z * BLOCK_M);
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
  const lots = new Map(LOTS.map(({ n }) => [n, { n, place: null, blocks: new Map() }]));
  const piles = new Map(PILES.map((p) => [p.id, { ...p, blocks: new Map() }]));

  // --- kept state ---------------------------------------------------------------
  const statePath = dir ? join(dir, 'state.json') : '';
  let dirty = null;
  function load() {
    if (!statePath) return false;
    try {
      const s = JSON.parse(readFileSync(statePath, 'utf8'));
      for (const [n, l] of Object.entries(s.lots || {})) {
        const lot = lots.get(Number(n));
        if (lot) lot.blocks = new Map(Object.entries(l.blocks || {}).filter(([k, c]) => lotCellOk(...unkey(k)) && CODES.includes(c)));
      }
      for (const [id, p] of Object.entries(s.piles || {})) {
        const pile = piles.get(id);
        if (pile) pile.blocks = new Map(Object.entries(p.blocks || {}).filter(([k, c]) => pileCellOk(...unkey(k)) && CODES.includes(c)));
      }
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
        lots: Object.fromEntries([...lots].map(([n, l]) => [n, { blocks: Object.fromEntries(l.blocks) }])),
        piles: Object.fromEntries([...piles].map(([id, p]) => [id, { blocks: Object.fromEntries(p.blocks) }])),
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
        const s = snapshot();
        keep({ at: line.at, act: 'here', lots: s.lots.map(({ n, blocks }) => ({ n, blocks })), piles: s.piles.map(({ id, blocks }) => ({ id, blocks })) });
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
  function refill() {
    const changes = [];
    for (const pile of piles.values()) {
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
  const loaded = load();
  if (!loaded) refill();
  const refilling = setInterval(() => { const ch = refill(); if (ch.length) onRefill?.(ch); }, REFILL_MS);
  refilling.unref?.();

  // --- where things are -----------------------------------------------------------
  // The lots' places come from the city's plot index, read by the presence
  // server with the listings: [{slug, x, z, yaw}].
  function setPlaces(manifestLots) {
    for (const { n, plot } of LOTS) {
      const p = manifestLots.find((l) => l.slug === plot);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) lots.get(n).place = { x: p.x, z: p.z, yaw: p.yaw || 0 };
    }
  }
  function spot(at) {
    if (at && Number.isInteger(at.lot) && lots.has(at.lot)) {
      const lot = lots.get(at.lot);
      return lot.place ? { kind: 'lot', thing: lot, place: lot.place, ok: lotCellOk, name: `Shared Lot ${lot.n}` } : null;
    }
    if (at && typeof at.pile === 'string' && piles.has(at.pile)) {
      const pile = piles.get(at.pile);
      return { kind: 'pile', thing: pile, place: pile, ok: pileCellOk, name: 'the pile' };
    }
    return null;
  }
  const atOf = (s) => (s.kind === 'lot' ? { lot: s.thing.n } : { pile: s.thing.id });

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
    if (me.hold) return { ok: false, why: `your hands are full: you carry a ${COLOUR_NAMES[me.hold]} block` };
    const c = s.thing.blocks.get(k);
    if (!c) return { ok: false, why: 'there is no block there' };
    if (s.thing.blocks.has(key(x, y + 1, z))) return { ok: false, why: 'another block sits on it' };
    if (s.kind === 'lot' && !allRest(s.thing.blocks, k)) return { ok: false, why: 'blocks would be left hanging in the air without it' };
    s.thing.blocks.delete(k);
    me.hold = c;
    me.holdFrom = s.kind === 'pile' ? s.thing.id : null;
    const at = new Date(now()).toISOString();
    keep({ at, act: 'take', who: who(me), where: atOf(s), x, y, z, c });
    save();
    return { ok: true, change: { at: atOf(s), x, y, z, c: null }, c,
      said: `picked up a ${COLOUR_NAMES[c]} block from ${s.name}` };
  }

  function put(me, msg, people = []) {
    const r = check(me, msg);
    if (r.why) return { ok: false, why: r.why };
    const { s, k, centre } = r;
    const { x, y, z } = msg;
    if (!me.hold) return { ok: false, why: 'your hands are empty: pick up a block first' };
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
    save();
    const how = y === 0 ? 'on the ground' : below ? `on a ${COLOUR_NAMES[below]} block` : `against a ${COLOUR_NAMES[beside]} block`;
    return { ok: true, change: { at: atOf(s), x, y, z, c }, said: `put a ${COLOUR_NAMES[c]} block ${how}, on ${s.name}` };
  }

  // Someone who leaves with a block in their hands: it goes back on a pile
  // (the one it came from if there is room), never left in the street.
  function letGo(me) {
    if (!me?.hold) return null;
    const c = me.hold;
    me.hold = null;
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

  // Everything as it stands, for a page arriving in the city and for the
  // read-only HTTP view.
  function snapshot() {
    return {
      reach: REACH_M,
      lots: [...lots.values()].map((l) => ({ n: l.n, place: l.place, blocks: [...l.blocks].map(([k, c]) => [...unkey(k), c]) })),
      piles: [...piles.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, yaw: p.yaw, blocks: [...p.blocks].map(([k, c]) => [...unkey(k), c]) })),
    };
  }

  return {
    setPlaces, take, put, letGo, snapshot, refill,
    onRefill: (fn) => { onRefill = fn; },
    flush() { if (dirty) write(); },
    stop() { clearInterval(refilling); clearTimeout(dirty); },
  };
}
