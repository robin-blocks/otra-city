// The way along the roads from where you stand to a spot, as the points a
// body walks through: "Walk there" on the map (docs/agent-presence/design.md,
// Robin 2026-12-16). The map gives the roads, every junction in the city is a
// roundabout, and a road's middle is clear of everything the city puts on its
// pavements (lamps, boards, signs), so the way is:
//
//   from where you stand, straight onto the nearest road;
//   along road middles, node to node, by the shortest way;
//   round each roundabout on its carriageway ring, clear of the island and
//     its totem, the short way round;
//   off the road, straight to the spot.
//
// A SQUARE (city-map.mjs: an apron with lots round it, Central Plaza) is open
// ground, so a walk from one spot in it to another goes straight across it
// rather than out to its road and back; and any leg that starts or ends in
// one steps round its totem and whatever else it declares standing in it
// (`furniture`, city-map.mjs squareObstacles).
//
// No navigation mesh, and nothing about colliders: the first and last legs
// are straight. The first was always short, until a visitor could stand
// anywhere (2026-12-19, Polydance OTRA-1): from the dark behind a row of shops
// it runs into the back of one. A leg that stops getting closer plans its way
// round once, as a click walk does (js/player.js wayRound), and a walk that
// is still stuck gives up as 'blocked', which is what a person would see.
import { roadSegments, squareObstacles, squareAt } from './city-map.mjs';

const ARC_STEP = 0.45;   // radians between points round a roundabout
// How far a walk keeps from what stands in a square, beyond its own reach: a
// body's half-width (js/player.js radius) and room to spare.
const CLEAR = 0.28 + 0.35;

// Everything the search needs, built once per map.
export function roadGraph(map) {
  const segs = roadSegments(map);
  const rbs = new Map((map.roundabouts || []).map((r) => [r.at, r]));
  const adj = new Map();
  const link = (a, b, s) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, seg: s });
  };
  for (const s of segs) { link(s.from, s.to, s); link(s.to, s.from, s); }
  const obstacles = squareObstacles(map).map((o) => ({ x: o.x, z: o.z, r: o.r + CLEAR }));
  return { map, segs, rbs, adj, nodes: map.nodes, obstacles };
}

// The points to walk through from p to q, q last, stepping round any
// obstacle (a circle) the straight leg would walk into: by two corners of the
// square that holds the circle, on the side the leg already passes. A leg
// that starts or ends inside a circle is left as it is.
export function around(obstacles, p, q, depth = 0) {
  const dx = q.x - p.x, dz = q.z - p.z;
  const L = Math.hypot(dx, dz);
  if (L < 1e-6 || depth > 3) return [q];
  const ux = dx / L, uz = dz / L;
  for (const o of obstacles || []) {
    if (Math.hypot(p.x - o.x, p.z - o.z) < o.r || Math.hypot(q.x - o.x, q.z - o.z) < o.r) continue;
    const t = Math.max(0, Math.min(L, (o.x - p.x) * ux + (o.z - p.z) * uz));
    const cx = p.x + ux * t, cz = p.z + uz * t;
    if (Math.hypot(cx - o.x, cz - o.z) >= o.r) continue;
    let nx = -uz, nz = ux;
    if ((cx - o.x) * nx + (cz - o.z) * nz < 0) { nx = -nx; nz = -nz; }
    const R = o.r + 0.05;
    const w1 = { x: o.x + (nx - ux) * R, z: o.z + (nz - uz) * R };
    const w2 = { x: o.x + (nx + ux) * R, z: o.z + (nz + uz) * R };
    return [...around(obstacles, p, w1, depth + 1), ...around(obstacles, w1, w2, depth + 1), ...around(obstacles, w2, q, depth + 1)];
  }
  return [q];
}

// The nearest point on a road's walkable middle (between the roundabouts'
// rings), over every segment or the ones of one road.
export function nearestOnRoad(g, x, z, roadId = null) {
  let best = null;
  for (const s of g.segs) {
    if (roadId && s.road.id !== roadId) continue;
    const lo = s.trimA, hi = s.L - s.trimB;
    if (hi <= lo) continue;
    const t = Math.max(lo, Math.min(hi, (x - s.a[0]) * s.ux + (z - s.a[1]) * s.uz));
    const px = s.a[0] + s.ux * t, pz = s.a[1] + s.uz * t;
    const d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { seg: s, t, x: px, z: pz, d };
  }
  return best;
}

// Shortest way between two nodes, over the road graph (Dijkstra; the city is
// a few dozen nodes, so a plain scan for the next one is enough).
function shortest(g, starts, goals) {
  const dist = new Map();
  const prev = new Map();
  const done = new Set();
  for (const [n, d] of starts) {
    if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); prev.set(n, null); }
  }
  for (;;) {
    let n = null; let nd = Infinity;
    for (const [k, d] of dist) if (!done.has(k) && d < nd) { n = k; nd = d; }
    if (n === null) break;
    done.add(n);
    for (const { to, seg } of g.adj.get(n) || []) {
      const d = nd + seg.L;
      if (d < (dist.get(to) ?? Infinity)) { dist.set(to, d); prev.set(to, n); }
    }
  }
  let best = null;
  for (const [n, extra] of goals) {
    const d = (dist.get(n) ?? Infinity) + extra;
    if (!best || d < best.d) best = { n, d };
  }
  if (!best || !Number.isFinite(best.d)) return null;
  const chain = [];
  for (let n = best.n; n != null; n = prev.get(n)) chain.unshift(n);
  return chain;
}

// Round a roundabout from the arm that points at `from` to the arm that
// points at `to` (each a point the arm runs towards), on the carriageway
// halfway between the island and the outer kerb, the short way round.
function roundabout(r, c, from, to) {
  const R = (r.island_r + r.outer_r) / 2;
  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
  const a1 = Math.atan2(to[1] - c[1], to[0] - c[0]);
  const sweep = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push({ x: c[0] + R * Math.cos(a), z: c[1] + R * Math.sin(a) });
  }
  return out;
}

// The way from (fx, fz) to (tx, tz). `toRoad` names the road the destination
// is on (a lot's own road), so a spot is never reached from the road behind
// it. Returns { points, length }, the points ending at the destination, or
// null if there is no road to walk.
export function routeTo(g, fx, fz, tx, tz, { toRoad = null } = {}) {
  const from = { x: fx, z: fz };
  const sq = squareAt(g.map, fx, fz);
  if (sq && squareAt(g.map, tx, tz)?.id === sq.id) {
    // across the square it stands in, not out to its road and back
    return measured(fx, fz, around(g.obstacles, from, { x: tx, z: tz }));
  }
  const A = nearestOnRoad(g, fx, fz);
  const B = nearestOnRoad(g, tx, tz, toRoad) || nearestOnRoad(g, tx, tz);
  if (!A || !B) return null;
  const pts = [];
  if (A.seg === B.seg) {
    pts.push({ x: A.x, z: A.z }, { x: B.x, z: B.z });
  } else {
    const nodes = shortest(g,
      [[A.seg.from, A.t], [A.seg.to, A.seg.L - A.t]],
      [[B.seg.from, B.t], [B.seg.to, B.seg.L - B.t]]);
    if (!nodes) return null;
    // where each node is approached from and left towards
    const seq = [[A.x, A.z], ...nodes.map((n) => g.nodes[n]), [B.x, B.z]];
    pts.push({ x: A.x, z: A.z });
    nodes.forEach((n, i) => {
      const r = g.rbs.get(n);
      if (r) pts.push(...roundabout(r, g.nodes[n], seq[i], seq[i + 2]));
      else pts.push({ x: g.nodes[n][0], z: g.nodes[n][1] });
    });
    pts.push({ x: B.x, z: B.z });
  }
  // the legs on and off the road step round a square's totem when they
  // cross one (nothing anywhere else: then these are the legs as they were)
  const onto = around(g.obstacles, from, pts[0]);
  const off = around(g.obstacles, pts[pts.length - 1], { x: tx, z: tz });
  return measured(fx, fz, [...onto, ...pts.slice(1), ...off]);
}

// Drop points closer than 0.5 m to the one before (a start already on the
// road, a destination on the middle line), and measure the way from (fx, fz).
function measured(fx, fz, pts) {
  const way = [];
  for (const p of pts) {
    const q = way[way.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.5) way.push(p);
  }
  let length = Math.hypot(way[0].x - fx, way[0].z - fz);
  for (let i = 1; i < way.length; i++) length += Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z);
  return { points: way, length };
}
