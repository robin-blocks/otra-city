// The city's record, read back: everything as it stood at any moment, from
// the lines the presence server keeps (docs/agent-presence/first-event.md,
// "Recording everything"; Robin, 2026-12-17: "I also want the event to be
// replayable, so can we make sure we're logging everything for that?").
//
// Three append-only files a day, JSON lines in time order:
//   talk/<day>.jsonl          a line said (server/presence.mjs)
//   lots/history/<day>.jsonl  a block picked up or put down (server/blocks.mjs),
//                             on a lot, a pile or a shop's spot (logo blocks)
//   record/<day>.jsonl        people: who came and went, where they stood,
//                             the names they wore (server/record.mjs)
// Read together, merged by time, a talk line is marked {ev:'say'} and a
// building line {ev:'build'}; the record's own lines carry their `ev`.
//
// No DOM and no node: the presence server uses this to start a replay at
// any moment, the build check to prove a replay rebuilds the city exactly,
// and the replay page can use it to play one.

export const cellKey = (x, y, z) => `${x},${y},${z}`;

export function emptyState() {
  return { at: null, people: new Map(), lots: new Map(), piles: new Map(), shops: new Map() };
}

const blocksOf = (list) => new Map((list || []).map(([x, y, z, c]) => [cellKey(x, y, z), c]));
const person = (p) => ({ id: p.id, p: p.p, name: p.name ?? null, site: p.site ?? null, hold: p.hold ?? null });
function placeOf(s, where) {
  const [map, k] = where?.lot !== undefined ? [s.lots, where.lot] : where?.pile !== undefined ? [s.piles, where.pile]
    : where?.shop !== undefined ? [s.shops, where.shop] : [];
  if (!map) return null;
  if (!map.has(k)) map.set(k, new Map());
  return map.get(k);
}

// Everything as it stands: replaces what was known (people, or lots and piles).
function here(s, line) {
  if (line.people) s.people = new Map(line.people.map((p) => [p.id, person(p)]));
  if (line.lots) s.lots = new Map(line.lots.map((l) => [l.n, blocksOf(l.blocks)]));
  if (line.piles) s.piles = new Map(line.piles.map((p) => [p.id, blocksOf(p.blocks)]));
  if (line.shops) s.shops = new Map(line.shops.map((p) => [p.slug, blocksOf(p.blocks)]));
}

// One line of the merged record, applied. Every change sets or clears, so
// applying a line twice, or a line already reflected in a `here` before it,
// changes nothing.
export function apply(s, line) {
  if (!line || typeof line.at !== 'string') return s;
  s.at = line.at;
  switch (line.ev) {
    case 'here': here(s, line); break;
    case 'arrive': s.people.set(line.id, person(line)); break;
    case 'leave': s.people.delete(line.id); break;
    case 'name': {
      const m = s.people.get(line.id);
      if (m) { m.name = line.name ?? null; m.site = line.site ?? null; }
      break;
    }
    case 'pos': {
      const m = s.people.get(line.id);
      if (m) m.p = line.p;
      break;
    }
    case 'build': {
      const holder = line.who ? s.people.get(line.who.id) : null;
      const k = cellKey(line.x, line.y, line.z);
      if (line.act === 'here') here(s, line);
      else if (line.act === 'take') { placeOf(s, line.where)?.delete(k); if (holder) holder.hold = line.c; }
      else if (line.act === 'put' || line.act === 'return') { placeOf(s, line.where)?.set(k, line.c); if (holder) holder.hold = null; }
      else if (line.act === 'lost' || line.act === 'home') { if (holder) holder.hold = null; }
      else if (line.act === 'stock') placeOf(s, line.where)?.set(k, line.c);
      else if (line.act === 'gone') { if (line.where?.shop !== undefined) s.shops.delete(line.where.shop); }
      else if (line.act === 'refill') for (const [pile, x, y, z, c] of line.added || []) placeOf(s, { pile })?.set(cellKey(x, y, z), c);
      break;
    }
    default: break;   // a line said changes nothing that stands
  }
  return s;
}

// The state as one `here` line: what a replay starting at `at` begins with.
export function hereLine(s, at = s.at) {
  const list = (m) => [...m].map(([k, c]) => [...k.split(',').map(Number), c]);
  return {
    at, ev: 'here',
    people: [...s.people.values()].map((m) => ({ id: m.id, p: m.p, ...(m.name ? { name: m.name } : {}),
      ...(m.site ? { site: m.site } : {}), ...(m.hold ? { hold: m.hold } : {}) })),
    lots: [...s.lots].map(([n, b]) => ({ n, blocks: list(b) })),
    piles: [...s.piles].map(([id, b]) => ({ id, blocks: list(b) })),
    shops: [...s.shops].map(([slug, b]) => ({ slug, blocks: list(b) })),
  };
}

// Several sources of lines, each in time order, as one in time order. Each
// source is an (async) iterable of parsed lines; ties keep source order.
export async function* mergeByTime(sources) {
  const its = sources.map((src) => src[Symbol.asyncIterator]?.() ?? src[Symbol.iterator]());
  const heads = await Promise.all(its.map((it) => it.next()));
  for (;;) {
    let best = -1;
    for (let i = 0; i < heads.length; i++) {
      if (heads[i].done) continue;
      if (best < 0 || heads[i].value.at < heads[best].value.at) best = i;
    }
    if (best < 0) return;
    yield heads[best].value;
    heads[best] = await its[best].next();
  }
}
