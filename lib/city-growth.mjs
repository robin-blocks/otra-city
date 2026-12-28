// How the city grows: when a district runs short of lots, plan the road that
// gives it more, without moving a single address.
//
// The map is authored by hand (public/city/map.json) and the plat is derived
// from it (scripts/build-map.mjs). This module is the one place that EDITS the
// map, and it only ever adds: a road continued from its own far end, or a new
// road out of a roundabout on (or next to) the district that needs room. Every
// candidate is re-platted with the same platLots the city uses and kept only
// if every lot the map already affords comes out at exactly the same place —
// held or vacant — so a growth plan cannot break an address by construction,
// and build-map's own guard is a second lock, not the only one.
//
// A DISTRICT here is a set of categories that land on the same roads, as a
// template listing sees them (custom-only roads excluded): today Gemini Gate
// for the four generative-media categories, Claude Terrace for agents, and so
// on. Its HEADROOM is the free lots on those roads. Districts are emergent: a
// road grown for one takes the same categories as its parent, so "the
// image/video district" is Gemini Gate plus whatever grew out of it.
//
// What makes a road one a real town would build (judge enforces each):
//   * a continued road keeps its frontage: the extension's first slot is one
//     pitch on from the last one, not 12 m past the joint (nextPhase)
//   * no dead end runs more than `max_dead_end` from its junction; past
//     that a road grows through a new roundabout, so a district becomes
//     crossroads and corners rather than a 300 m spoke (deadEndRun)
//   * a road's far end keeps room for that roundabout: its lots stop
//     `stop_m` short of the end, and continuing the road releases them
//     (endReserve) — so a district never boxes itself in
//   * no road runs along the backs of a row of lots: a street parallel to
//     another stands far enough off for the two rows to back onto each other
//   * it keeps its clearance from everything it does not join
//   * a road marked `grow: false` is finished: never continued, never given a
//     junction at its end, and the square it leads to (Central Plaza) is
//     never built on or crossed — its paving, its lots and their yards are
//     one footprint every new road keeps clear of (squareFootprints)
//
// What it does NOT decide: names are display only (map.json says so), picked
// from `growth.names` and renamed freely in the PR; and nothing here merges —
// .github/workflows/city-growth.yml opens a pull request for a person to look
// at. Auto-merging is a switch to flip once a few proposals have landed
// unchanged.
import {
  roadSegments, platLots, rectsOverlap, discRectOverlap, lotRect, boxRect, lotToWorld,
  rankForCategory, servingRoads, squares, LOT_HALF, LOT_SIZE, LOT_YARD,
} from '../public/js/city-map.mjs';
import { CATEGORIES, categoryOf } from '../public/js/categories.mjs';
import { buildSpaceCollision } from './build-space-geometry.mjs';

export const GROWTH_DEFAULTS = {
  headroom: 2,            // propose a road when a district has this many free lots or fewer
  min_lots: 6,            // a new road worth building gives at least this many
  target_lots: 10,        // ...and more than this buys nothing in the ranking
  lengths: [48, 60, 72, 84, 96],
  clearance: 2,           // metres a new road keeps from anything that is not its junction
  arm_gap_deg: 60,        // a new arm leaves a roundabout at least this far from the others
  stubs: [0, 12, 18],     // how far past a dead end a new roundabout may stand
  // The longest a street may run from its last junction to a dead end. A
  // cul-de-sac much past 150 m is rare in a real town (fire-access rules
  // want a turning head well before 230 m), and here every dead end is the
  // edge of the world: a district that keeps extending one road straight on
  // becomes a spoke three hundred metres long. Past this, a road grows
  // through a junction instead.
  max_dead_end: 150,
};

// The roundabout growth builds. Its size is also what a road keeps clear at
// its far end (`endReserve`), so the junction can be built there later.
export const JUNCTION = { island_r: 3, outer_r: 8, pavement: 2.5 };

const DIRS = [
  { name: 'east', v: [1, 0] }, { name: 'north', v: [0, 1] },
  { name: 'west', v: [-1, 0] }, { name: 'south', v: [0, -1] },
];

const clone = (o) => JSON.parse(JSON.stringify(o));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Growth settings: the defaults, overridden by map.json `growth`. */
export function settings(map) {
  const g = map.growth || {};
  return { ...GROWTH_DEFAULTS, ...Object.fromEntries(Object.entries(g).filter(([k]) => k in GROWTH_DEFAULTS)) };
}

/**
 * The districts as a template listing sees them, with their headroom.
 * `plots` is the manifest's lots (anything with `category` and `lot`);
 * `takenIds` the lot ids held. A category no road serves at all, that nobody
 * has listed under, is left out: there is no demand to plan for, and the first
 * listing in one lands on the nearest free lot and makes it count. Categories
 * with a custom-only road and no template road travel as one district (the
 * boulevard's four), whether or not each has a listing yet.
 */
export function districts(plat, takenIds, plots = []) {
  const taken = new Set(takenIds);
  const demand = {};
  for (const p of plots) if (p.category) demand[p.category] = (demand[p.category] || 0) + 1;
  const groups = new Map();
  for (const c of CATEGORIES) {
    const roads = servingRoads(plat, c.id, { template: true }).sort();
    if (!roads.length && !servingRoads(plat, c.id).length && !demand[c.id]) continue;
    const key = roads.join(',') || `(no road) ${unroutedKey(plat, c.id)}`;
    if (!groups.has(key)) groups.set(key, { roads, categories: [], demand: 0 });
    const g = groups.get(key);
    g.categories.push(c.id);
    g.demand += demand[c.id] || 0;
  }
  return [...groups.values()].filter((g) => g.roads.length || g.demand > 0).map((g) => {
    const free = g.roads.length ? rankForCategory(plat, taken, g.categories[0], [0, 0], { template: true }).length : 0;
    const total = g.roads.reduce((n, r) => n + (plat.roads[r]?.lots.length || 0), 0);
    return { ...g, free, total, held: total - free };
  });
}
// categories with no template road group by the roads that serve them for a
// custom build (the boulevard's four), so they grow as one district
const unroutedKey = (plat, c) => servingRoads(plat, c).sort().join(',');

/** Districts at or under the headroom line, most urgent first. */
export function needs(plat, takenIds, plots, map) {
  const { headroom } = settings(map);
  return districts(plat, takenIds, plots)
    .filter((d) => d.free <= headroom && (d.roads.length || d.demand > 0))
    .sort((a, b) => a.free - b.free || b.demand - a.demand || a.categories[0].localeCompare(b.categories[0]));
}

// ---- candidates -------------------------------------------------------------

const roundaboutAt = (map, node) => (map.roundabouts || []).find((r) => r.at === node);
// A finished road: growth never continues it or hangs a junction on its end.
export const fixedRoad = (r) => r?.grow === false;

/**
 * Every square's footprint, as a box: its paving, the lots round it and the
 * yards behind them. A new road keeps clear of it whole, so it can neither
 * cross the square nor squeeze between two of its lots at an open corner.
 */
export function squareFootprints(map, plat) {
  return squares(map).map((sq) => {
    let [x0, z0] = sq.min; let [x1, z1] = sq.max;
    for (const id of plat.roads?.[sq.road]?.lots || []) {
      const l = plat.lots[id];
      for (const [lx, lz] of [[-LOT_HALF, -LOT_HALF - LOT_YARD], [LOT_HALF, -LOT_HALF - LOT_YARD], [-LOT_HALF, LOT_HALF], [LOT_HALF, LOT_HALF]]) {
        const p = lotToWorld(l, lx, lz);
        x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z);
      }
    }
    return { id: `square ${sq.id}`, ...boxRect([x0, z0], [x1, z1]) };
  });
}
const isDeadEnd = (map, node) => !roundaboutAt(map, node)
  && (map.roads || []).filter((r) => r.nodes.includes(node)).length === 1
  && (map.roads || []).some((r) => r.nodes.at(-1) === node);

/** The angles (radians) at which existing roads leave a node. */
function armsAt(map, node) {
  return roadSegments(map)
    .filter((s) => s.from === node || s.to === node)
    .map((s) => { const O = s.from === node ? s.b : s.a; const P = map.nodes[node]; return Math.atan2(O[1] - P[1], O[0] - P[0]); });
}
const angGap = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };

function newNodeId(map, base) {
  let id = base;
  for (let i = 2; map.nodes[id]; i++) id = `${base}_${i}`;
  return id;
}

/** Metres from a dead end back to the junction (or the chain's start) it hangs off. */
export function deadEndRun(map, node) {
  const road = (map.roads || []).find((r) => r.nodes.at(-1) === node);
  if (!road) return 0;
  let run = 0;
  for (let i = road.nodes.length - 1; i > 0; i--) {
    const A = map.nodes[road.nodes[i - 1]];
    const B = map.nodes[road.nodes[i]];
    run += Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (roundaboutAt(map, road.nodes[i - 1])) break;
  }
  return run;
}

/**
 * How far short of its far end a grown road stops laying lots, so that the
 * roundabout it will one day need can stand AT the end without taking a lot.
 * Without it a road's last lots reach its end, and the only junction it can
 * ever have is one on a lot-less stub beyond it; with a road ahead of that,
 * there is no room even for the stub and the district stops growing.
 */
export function endReserve(map, road = {}) {
  const half = (road.width ?? 8) / 2 + (road.pavement ?? 2.5);
  const r = JUNCTION.outer_r + JUNCTION.pavement + (map.lot_margin ?? 1);
  return Math.ceil(Math.sqrt(Math.max(0, r * r - half * half)));
}

// One per-segment lot setting as an array of `segs` entries (it may be one
// number for the whole road, an array, or absent).
const spread = (v, segs, fill) => Array.from({ length: segs }, (_, i) => (Array.isArray(v) ? v[i] : v) ?? fill);
// ...and back to one number when every segment agrees, so map.json stays plain.
const tidy = (a) => (a.every((v) => v === a[0]) ? a[0] : a);

/**
 * The phase that carries a road's lot rhythm on into the segment after `seg`:
 * the next slot is one pitch past the last one laid, wherever the joint
 * falls. Growth used to start a continuation at 12 m whatever the rhythm,
 * which left a 20 m hole in Local Llama Lane's frontage at the joint.
 */
export function nextPhase(map, road, segIndex) {
  const segs = roadSegments(map, road.id);
  const s = segs[segIndex];
  const pitch = road.lots?.pitch ?? map.lot_pitch ?? 12;
  const f = s.lotsFrom ?? pitch / 2;
  const room = s.L - LOT_HALF - f;
  const last = room >= -1e-6 ? f + pitch * Math.floor((room + 1e-6) / pitch) : f - pitch;
  return r4(last + pitch - s.L);
}

/**
 * Every road the district could grow, before anything is checked:
 *   extend   — a serving road continued straight on from its dead end
 *   branch   — a new road out of a roundabout on a serving (or related) road
 *   junction — a roundabout placed on a serving road's dead end, and a road out of it
 */
export function candidates(map, need) {
  const S = settings(map);
  const related = need.roads.length ? need.roads
    : [...new Set(need.categories.flatMap((c) => (map.roads || []).filter((r) => r.categories?.includes(c)).map((r) => r.id)))];
  // a finished road is never continued, and its end is no junction
  const roads = (map.roads || []).filter((r) => related.includes(r.id) && !fixedRoad(r));
  const out = [];
  const anchors = new Set(roads.flatMap((r) => r.nodes));
  for (const node of anchors) {
    const P = map.nodes[node];
    if (roundaboutAt(map, node)) {
      const arms = armsAt(map, node);
      for (const d of DIRS) {
        const a = Math.atan2(d.v[1], d.v[0]);
        if (arms.some((x) => angGap(x, a) < (S.arm_gap_deg * Math.PI) / 180)) continue;
        for (const L of S.lengths) {
          out.push({ kind: 'branch', anchor: node, hub: node, dir: d.name,
            to: [r4(P[0] + d.v[0] * L), r4(P[1] + d.v[1] * L)], L });
        }
      }
    } else if (isDeadEnd(map, node)) {
      // a roundabout at the road's end — or a short stub further on, with no
      // lots on it, when one at the end itself would swallow the last lots
      const road = (map.roads || []).find((r) => r.nodes.at(-1) === node);
      const A = map.nodes[road.nodes.at(-2)];
      const len = Math.hypot(P[0] - A[0], P[1] - A[1]);
      const u = [(P[0] - A[0]) / len, (P[1] - A[1]) / len];
      const back = Math.atan2(-u[1], -u[0]);
      for (const stub of S.stubs) {
        const H = [r4(P[0] + u[0] * stub), r4(P[1] + u[1] * stub)];
        for (const d of DIRS) {
          const a = Math.atan2(d.v[1], d.v[0]);
          if (angGap(back, a) < (S.arm_gap_deg * Math.PI) / 180) continue;
          for (const L of S.lengths) {
            out.push({ kind: 'junction', anchor: node, road: road.id, stub, hubAt: H, dir: d.name,
              to: [r4(H[0] + d.v[0] * L), r4(H[1] + d.v[1] * L)], L });
          }
        }
      }
    }
  }
  // straight on from a serving road's own far end (a custom-only road would not help)
  for (const r of roads) {
    if (!need.roads.includes(r.id)) continue;
    const end = r.nodes.at(-1);
    if (!isDeadEnd(map, end)) continue;
    const A = map.nodes[r.nodes.at(-2)];
    const B = map.nodes[end];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const u = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
    for (const L of S.lengths) {
      out.push({ kind: 'extend', road: r.id, anchor: end, dir: 'on', to: [r4(B[0] + u[0] * L), r4(B[1] + u[1] * L)], L });
    }
  }
  return out;
}

// ---- trial and judgement ----------------------------------------------------

function pickName(map, need, plots) {
  const pool = map.growth?.names || {};
  const used = new Set((map.roads || []).map((r) => r.name));
  const counts = {};
  for (const p of plots) counts[p.category] = (counts[p.category] || 0) + 1;
  const order = need.categories.slice().sort((a, b) => (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b));
  for (const c of order) {
    for (const entry of pool[c] || []) {
      const [name, sub] = Array.isArray(entry) ? entry : [entry.name, entry.sub];
      if (!used.has(name)) return { name, sub: sub || null };
    }
  }
  const label = categoryOf(order[0])?.label || 'New';
  let name = `${label} Street`;
  for (let i = 2; used.has(name); i++) name = `${label} Street ${i}`;
  return { name, sub: null };
}

/** The map with the candidate built, or null when it cannot be written. */
export function applyCandidate(map, need, c, { name, sub, from_m, date }) {
  const m = clone(map);
  const why = `grown by lib/city-growth.mjs${date ? ` on ${date}` : ''} for ${need.categories.join(', ')} (${need.free} free lot${need.free === 1 ? '' : 's'} left)`;
  // a finished road (grow: false) is never continued, nor given a junction
  if (c.kind !== 'branch' && fixedRoad(m.roads.find((r) => r.id === c.road))) return null;
  if (c.kind === 'extend') {
    // Straight on from the old end, which becomes a joint: the reserve kept
    // there for a junction is released (its slots fill on the old segment's
    // own rhythm) and the new far end keeps one instead.
    const road = m.roads.find((r) => r.id === c.road);
    const id = newNodeId(m, `${c.road}_end`);
    m.nodes[id] = c.to;
    road.nodes.push(id);
    const segs = road.nodes.length - 1;
    road.lots.from_m = spread(road.lots.from_m, segs, from_m);
    road.lots.from_m[segs - 1] = from_m;
    road.lots.from_m = tidy(road.lots.from_m);
    const stop = spread(road.lots.stop_m, segs, 0);
    stop[segs - 2] = 0;
    stop[segs - 1] = endReserve(m, road);
    road.lots.stop_m = tidy(stop);
    road.comment = `${road.comment ? road.comment + ' ' : ''}Continued ${c.L} m from ${c.anchor}: ${why}.`;
    return { map: m, roadId: road.id, hub: c.anchor };
  }
  let hub = c.anchor;
  if (c.kind === 'junction') {
    const road = m.roads.find((r) => r.id === c.road);
    if (c.stub) {
      hub = newNodeId(m, `${c.road}_end`);
      m.nodes[hub] = c.hubAt;
      road.nodes.push(hub);
      const segs = road.nodes.length - 1;
      if (road.lots) {
        road.lots.from_m = spread(road.lots.from_m, segs);
        road.lots.from_m[segs - 1] = c.stub + LOT_HALF + 1;   // past its own end: the stub bears no lots
        // the junction stands a stub beyond the old end, so the old end's
        // reserve is not needed any more (the plat drops any slot the
        // roundabout would still reach)
        if (road.lots.stop_m != null) {
          const stop = spread(road.lots.stop_m, segs, 0);
          stop[segs - 2] = 0;
          road.lots.stop_m = tidy(stop);
        }
      }
      road.comment = `${road.comment ? road.comment + ' ' : ''}Continued ${c.stub} m to the roundabout at ${hub}: ${why}.`;
    }
    m.roundabouts.push({ id: hub, at: hub, ...JUNCTION, lamps: 4, lit: true });
  }
  const id = newNodeId(m, `${hub}_${c.dir}`);
  m.nodes[id] = c.to;
  const roadId = slug(`${hub}-${c.dir}`);
  if (m.roads.some((r) => r.id === roadId)) return null;
  const road = {
    id: roadId, name, ...(sub ? { sub } : {}), categories: need.categories.slice(),
    kind: 'street', nodes: [hub, id], width: 8, pavement: 2.5, dashes: true, lamps_every: 12, lit: true,
    lots: { sides: ['left', 'right'], from_m },
    comment: `${why}. Its id is positional (it leaves ${hub} heading ${c.dir}) and permanent; rename it freely.`,
  };
  road.lots.stop_m = endReserve(m, road);
  m.roads.push(road);
  return { map: m, roadId, hub };
}

/**
 * Is the built map sound, and what did it gain? Sound means: the plat still
 * affords every lot it afforded, at the same place; the new road keeps its
 * clearance from every lot, venue, bay, apron, reserved box, sign, bollard,
 * crossing, road and roundabout except the junction it leaves from.
 */
export function judge(base, built, roadId, c, venues, S) {
  let segs;
  try { segs = roadSegments(built.map); } catch (e) { return { ok: false, why: e.message }; }
  // a finished road stays as it is (candidates never offer one; this is the lock)
  const was = (base.roads || []).find((r) => r.id === (c.road || roadId));
  if (c.kind !== 'branch' && fixedRoad(was)) return { ok: false, fixed: true, why: `${was.id} is finished (grow: false)` };
  const basePlat = platLots(base, venues);
  const plat = platLots(built.map, venues);
  for (const [id, L] of Object.entries(basePlat.lots)) {
    const now = plat.lots[id];
    if (!now) return { ok: false, why: `${id} would disappear` };
    if (now.x !== L.x || now.z !== L.z || now.yaw !== L.yaw) return { ok: false, why: `${id} would move` };
  }
  const hub = built.hub;
  const fresh = segs.filter((s) => s.road.id === roadId && (c.kind !== 'extend' || s.index === s.road.nodes.length - 2));
  const others = roadSegments(base).filter((s) => !(s.from === c.anchor || s.to === c.anchor));
  const nodes = built.map.nodes;
  const discs = (built.map.roundabouts || []).filter((r) => r.at !== hub && r.at !== c.anchor)
    .map((r) => ({ id: r.id, c: nodes[r.at], r: r.outer_r + (r.pavement ?? 2.5) }));
  const boxes = [
    ...(base.aprons || []).map((a) => ({ id: `apron ${a.id}`, ...boxRect(a.min, a.max) })),
    ...(base.bays || []).map((b) => ({ id: `bay ${b.id}`, ...boxRect(b.min, b.max) })),
    ...(base.reserved || []).map((b) => ({ id: `reserved ${b.id || ''}`, ...boxRect(b.min, b.max) })),
    ...venues.map((v) => ({ id: `venue ${v.id}`, ...boxRect(v.bounds.min, v.bounds.max) })),
    ...squareFootprints(base, basePlat),
    ...Object.values(basePlat.lots).map((l) => ({ id: `lot ${l.id}`, ...lotRect(l) })),
  ];
  const points = [
    ...(base.signs || []).map((s) => ({ id: 'a sign', c: s.at })),
    ...(base.bollards || []).map((p) => ({ id: 'a bollard', c: p })),
    ...(base.crossings || []).map((x) => ({ id: 'a crossing', c: x.at })),
  ];
  if (c.kind === 'junction') {
    // the new roundabout itself keeps clear of everything but its own road
    const q = { c: nodes[hub], r: 8 + 2.5 };
    for (const b of boxes) if (!b.id.startsWith('lot ') && discRectOverlap(q.c, q.r, b, S.clearance)) return { ok: false, why: `its roundabout runs into ${b.id}` };
    for (const o of discs) if (Math.hypot(o.c[0] - q.c[0], o.c[1] - q.c[1]) < o.r + q.r + S.clearance) return { ok: false, why: `its roundabout runs into roundabout ${o.id}` };
  }
  const rectOf = (o) => ({ c: [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], ux: o.ux, uz: o.uz, hx: o.L / 2, hz: o.half });
  const corridors = fresh.map((s) => {
    // the corridor from the junction's edge to the road's end, widened by the clearance
    const t0 = c.kind === 'extend' ? 0 : s.trimA;
    const len = s.L - t0;
    return { c: [s.a[0] + s.ux * (t0 + len / 2), s.a[1] + s.uz * (t0 + len / 2)], ux: s.ux, uz: s.uz, hx: len / 2, hz: s.half };
  });
  for (const R of corridors) {
    for (const o of others) if (rectsOverlap(R, rectOf(o), S.clearance)) return { ok: false, fixed: true, why: `crosses road ${o.road.id}` };
    for (const q of discs) if (discRectOverlap(q.c, q.r, R, S.clearance)) return { ok: false, fixed: true, why: `runs into roundabout ${q.id}` };
    for (const b of boxes) if (rectsOverlap(b, R, S.clearance)) return { ok: false, fixed: true, why: `runs into ${b.id}` };
    for (const p of points) if (discRectOverlap(p.c, 0.5, R, S.clearance)) return { ok: false, fixed: true, why: `runs into ${p.id}` };
  }
  // A street, not a service lane: a road a few metres behind a row of lots
  // faces their back walls, and the lots it would have had on that side are
  // swallowed. Behind a lot there is either no road within a lot's depth (and
  // its margin) — room for the new road's own row to back onto it, the way
  // Frontier Mews backs onto the boulevard — or nothing at all.
  const depth = LOT_SIZE + (base.lot_margin ?? 1);
  for (const l of Object.values(basePlat.lots)) {
    const b = lotToWorld(l, 0, -LOT_HALF - depth / 2);
    const rear = { c: [b.x, b.z], ux: Math.cos(l.yaw), uz: -Math.sin(l.yaw), hx: LOT_HALF - 1, hz: depth / 2 };
    for (const R of corridors) if (rectsOverlap(R, rear, 0)) return { ok: false, fixed: true, why: `runs along the back of lot ${l.id}` };
  }
  // A dead end no longer than a real one, and with room at its end for the
  // junction it grows through next (see endReserve).
  const endNode = built.map.roads.find((r) => r.id === roadId)?.nodes.at(-1);
  const run = deadEndRun(built.map, endNode);
  if (run > S.max_dead_end + 1e-6) return { ok: false, fixed: true, why: `a dead end ${Math.round(run)} m from its junction` };
  const E = nodes[endNode];
  const jr = JUNCTION.outer_r + JUNCTION.pavement;
  const noRoom = (what) => ({ ok: false, fixed: true, why: `no room for a junction at its end (${what})` });
  for (const o of others) if (o.road.id !== roadId && discRectOverlap(E, jr, rectOf(o), S.clearance)) return noRoom(`road ${o.road.id}`);
  for (const q of discs) if (Math.hypot(q.c[0] - E[0], q.c[1] - E[1]) < q.r + jr + S.clearance) return noRoom(`roundabout ${q.id}`);
  for (const b of boxes) if (discRectOverlap(E, jr, b, S.clearance)) return noRoom(b.id);
  for (const p of points) if (Math.hypot(p.c[0] - E[0], p.c[1] - E[1]) < jr + 0.5 + S.clearance) return noRoom(p.id);
  const gained = Object.keys(plat.lots).filter((id) => !basePlat.lots[id]);
  if (gained.length < S.min_lots) return { ok: false, why: `only ${gained.length} lot(s)` };
  // Reuse the same geometry gate as the full build-space check. A different
  // frontage phase may clear a collision, so do not mark it fixed.
  const collision = buildSpaceCollision(built.map, plat);
  if (collision) return { ok: false, why: collision };
  return { ok: true, gained, plat };
}

// How many other dead ends this road would stand in front of: a dead end is
// where a road grows next (straight on — the cheapest move there is), so a
// new road across that line takes a district's future to give this one its
// present. Measured as the ray `reach` metres on from each other dead end.
function blocks(map, built, c, reach = 120) {
  const mine = roadSegments(built.map).filter((s) => s.road.id === built.roadId).at(-1);
  if (!mine) return 0;
  const R = { c: [(mine.a[0] + mine.b[0]) / 2, (mine.a[1] + mine.b[1]) / 2], ux: mine.ux, uz: mine.uz, hx: mine.L / 2, hz: mine.half };
  let n = 0;
  for (const road of map.roads || []) {
    const end = road.nodes.at(-1);
    // a finished road's end grows nothing, so it has no growth line to block
    if (fixedRoad(road) || end === c.anchor || !isDeadEnd(map, end)) continue;
    const A = map.nodes[road.nodes.at(-2)];
    const B = map.nodes[end];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const u = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
    const ray = { c: [B[0] + u[0] * reach / 2, B[1] + u[1] * reach / 2], ux: u[0], uz: u[1], hx: reach / 2, hz: (road.width ?? 8) / 2 + (road.pavement ?? 2.5) + LOT_HALF * 2 };
    if (rectsOverlap(R, ray, 0)) n += 1;
  }
  return n;
}

// The footprint is the bounding envelope of existing street nodes and lot
// centres; its increase is a measurable proxy for outward sprawl, not a
// claim about built floor area. Nearby frontages break ties for infill.
export function compactness(map, plat, nextMap, newLots) {
  const points = [...Object.values(map.nodes), ...Object.values(plat.lots).map(l => [l.x, l.z])];
  const area = (ps) => {
    const xs = ps.map(p => p[0]), zs = ps.map(p => p[1]);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
  };
  const before = area(points);
  const after = area([...points, ...Object.values(nextMap.nodes), ...newLots.map(l => [l.x, l.z])]);
  const oldLots = Object.values(plat.lots);
  const neighbour = oldLots.length ? newLots.reduce((sum, a) => sum + Math.min(...oldLots.map(b => Math.hypot(a.x - b.x, a.z - b.z))), 0) / newLots.length : 0;
  return { footprint: Math.round((after - before) / newLots.length), neighbour: Math.round(neighbour) };
}

/**
 * The best road to grow for one district, or null with the reasons every
 * candidate failed. Prefer preserving future growth routes and providing
 * enough lots, then infill within the city's established footprint and close
 * to existing frontages. Continuing a street is a tie-breaker, not a reason
 * to extend a distant spoke. The same map always gets the same answer.
 */
export function plan(map, need, { venues = [], plots = [], date = null } = {}) {
  const S = settings(map);
  const basePlat = platLots(map, venues);
  const district = Object.values(basePlat.lots).filter((l) => need.roads.includes(l.road));
  const near = district.length ? district
    : Object.values(basePlat.lots).filter((l) => (map.roads || []).some((r) => r.id === l.road && need.categories.some((c) => r.categories?.includes(c))));
  const { name, sub } = pickName(map, need, plots);
  const rejected = [];
  const ok = [];
  const kindRank = { extend: 0, branch: 1, junction: 2 };
  for (const c of candidates(map, need)) {
    let best = null;
    // The first slot's phase: as close to the junction as the plat allows —
    // or, continuing a road, one pitch on from its last slot, so the frontage
    // runs on through the joint without a hole in it.
    const phases = [];
    if (c.kind === 'extend') {
      const road = map.roads.find((r) => r.id === c.road);
      phases.push(nextPhase(map, road, road.nodes.length - 2));
    }
    for (let f = 12; f <= 32; f += 2) phases.push(f);
    for (const f of phases) {
      const built = applyCandidate(map, need, c, { name, sub, from_m: f, date });
      if (!built) break;
      const j = judge(map, built, built.roadId, c, venues, S);
      // a failure of where the road runs is the same at every phase
      if (!j.ok) { if (!best) best = { ok: false, why: j.why }; if (j.fixed) break; continue; }
      if (!best?.ok || j.gained.length > best.gained.length) best = { ...j, built, from_m: f };
    }
    if (!best?.ok) { rejected.push({ ...c, why: best?.why || 'no plat' }); continue; }
    const first = best.gained.map((id) => best.plat.lots[id]);
    const attach = near.length
      ? Math.min(...first.flatMap((a) => near.map((b) => Math.hypot(a.x - b.x, a.z - b.z))))
      : 0;
    const centre = map.centre || [0, 0];
    const from = c.hubAt || map.nodes[c.anchor];
    const mid = [(from[0] + c.to[0]) / 2, (from[1] + c.to[1]) / 2];
    ok.push({ ...c, map: best.built.map, roadId: best.built.roadId, from_m: best.from_m, gained: best.gained,
      blocks: blocks(map, best.built, c),
      ...compactness(map, basePlat, best.built.map, first),
      attach: Math.round(attach / 10) * 10, centreD: Math.hypot(mid[0] - centre[0], mid[1] - centre[1]), name, sub });
  }
  ok.sort((a, b) => a.blocks - b.blocks
    || Math.min(b.gained.length, S.target_lots) - Math.min(a.gained.length, S.target_lots)
    || a.footprint - b.footprint || a.neighbour - b.neighbour || a.attach - b.attach
    || a.L - b.L || kindRank[a.kind] - kindRank[b.kind] || a.centreD - b.centreD || `${a.anchor}${a.dir}`.localeCompare(`${b.anchor}${b.dir}`));
  return { need, best: ok[0] || null, options: ok, rejected };
}

/** One line a person can read about a plan. */
export function describe(p) {
  const n = p.need;
  const where = n.roads.length ? n.roads.join(' + ') : 'no road for a template shop';
  if (!p.best) return `${n.categories.join(', ')} [${where}]: ${n.free} free — NO PLAN (${p.rejected.length} candidates rejected)`;
  const b = p.best;
  const how = b.kind === 'extend' ? `continue ${b.road} ${b.L} m past ${b.anchor}`
    : `${b.kind === 'junction' ? `a roundabout ${b.stub ? b.stub + ' m past ' : 'at '}${b.anchor}'s end and ` : ''}"${b.name}" (${b.roadId}) ${b.L} m ${b.dir}`;
  return `${n.categories.join(', ')} [${where}]: ${n.free} free → ${how}: +${b.gained.length} lots (${b.gained[0]} .. ${b.gained.at(-1)})`;
}

export { LOT_HALF };
