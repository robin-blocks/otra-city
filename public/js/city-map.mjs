// The geometry of the map, shared by the browser and by node.
//
// One module answers every "where is it?" question so the two sides cannot
// disagree: the road renderer (js/roads.js) and the walkable fence (js/world.js)
// import it in the browser; the plat (scripts/build-map.mjs), the manifest
// builder (scripts/build-manifest.mjs) and the submit API import the same file
// in node. It depends on nothing — not even three.
//
// Coordinates: metres, x east, z north ON THE PLAN (map.html draws z up),
// y up. The rendered city is that plan's mirror image — three.js's +z points
// at the viewer — so walking east down the boulevard, the +z lots are on your
// right. "Left" and "right" below are the plan's: the sides of a walk drawn
// with z up. A road is a chain of named nodes walked from its first node to
// its last. Every junction is a roundabout, which trims the roads
// that meet it by its outer radius; a plain node in the middle of a chain is
// a JOINT the road runs straight through (a chain bends only at a
// roundabout — the renderer draws a road as straight boxes, and the map check
// holds the map to that). A LOT is a 10 x 10 m envelope whose
// centre sits one pavement plus five metres off the road axis and whose front
// (+z in the plot's own frame) faces the road; its yaw is the rotation.y the
// client gives the plot container. Lot numbers are ADDRESSES: slot k along
// the chain is number 2k+1 on the left and 2k+2 on the right (or k+1 when only
// one side bears lots), and a slot a junction swallows leaves a gap rather
// than renumbering everything after it. The chain origin is the end that
// never moves — the stadium roundabout for the boulevard — so a road that
// grows at its far end keeps every address it has already handed out.

// City furniture, dimensioned here rather than in the renderer so the map
// check measures the posts that are actually built. A plate or a board rides
// TWO posts, at its own ends (`spread`) and behind its face (`back`): a post
// on the centre line ran through the lettering of every directional sign, and
// posts at 0.62 cut the first and last letter of every street name.
export const PLATE = { w: 1.6, h: 0.3, y: 0.95, post: 1.15, spread: 0.8, back: 0.05, r: 0.03 };
export const SIGN = { w: 1.6, h: 0.8, y: 2.0, post: 2.4, spread: 0.68, back: 0.06, r: 0.05 };
// The chevron board on a roundabout island, one facing each arm, `inset`
// inside the island kerb (see islandChevrons).
export const CHEVRON = { w: 1.4, h: 0.45, y: 0.95, post: 1.15, spread: 0.55, back: 0.08, r: 0.03, inset: 0.45 };
// The lamp column in the middle of a roundabout island: taller than a street
// lamp, so it lights the whole carriageway ring and its heads show down every
// arm (see roundaboutLamps).
export const ISLAND_LAMP_H = 5.6;
/** The two posts of a plate or a board whose face looks along `yaw`. */
export function postsOf(spec, at, yaw) {
  const wx = Math.cos(yaw);
  const wz = -Math.sin(yaw);
  const bx = -Math.sin(yaw) * spec.back;
  const bz = -Math.cos(yaw) * spec.back;
  return [-spec.spread, spec.spread].map((s) => ({ x: at[0] + wx * s + bx, z: at[1] + wz * s + bz, r: spec.r }));
}
/** The rotation.y that makes a plate's face look toward `face`. */
export const plateYaw = (p) => Math.atan2(p.face[0], p.face[1]);

export const LOT_SIZE = 10;
export const LOT_HALF = LOT_SIZE / 2;
export const LOT_PITCH = 12;
// Walkable ground BEHIND a lot: an alley, so a visitor who steps off the
// pavement between two buildings can get round the back of them. The lot fence
// used to be a metre wider than the lot on all four sides, which is not enough
// ground to stand on. `lot_yard` in map.json overrides it.
//
// This is NOT what connects one street to the next — see FENCE_FILL.
export const LOT_YARD = 2.5;

// The city is not a union of strips with the space between them out of bounds.
//
// That is what it was, and it is why walking behind a building met an
// invisible wall: the fence was road corridors, roundabouts, plazas, lots and
// venues, and the ground between any two of them belonged to nothing. The
// obvious repair — one outer boundary around everything — is worse, because
// this city is a long boulevard meeting a ring and not a blob: a hull would
// hand a visitor forty metres of blank ground south of the boulevard where
// there is nothing to walk to, and put the edge of the world somewhere
// arbitrary.
//
// So the fence is the union CLOSED: dilate it by this radius and erode it
// back. A gap between two built things narrower than twice this fills in and
// becomes walkable; a straight edge with nothing beyond it does not move.
// That is exactly "if there is a route through, you can walk it", and it needs
// no rule about which rows face which — the boulevard's north side and
// Frontier Mews' south side connect because they are close, not because
// anybody said so.
//
// And then it stopped being a wall at all (2026-12-19, Polydance OTRA-1).
// Central Plaza stands 33 m from the next street, past what any closing
// radius here would fill, and the ground between looked like every other bit
// of ground: Robin walked across it and hit nothing he could see. Blank
// ground turned out to be better than an invisible wall, so a visitor now
// walks anywhere nothing solid stops them, out past the last lot into the
// fog if they like. The fence is the city's footprint: what the minimap and
// the plan draw as ground, what sizes the ground plane, and what the map
// checks hold arrivals and "Walk there" routes to. It no longer stops anyone.
export const FENCE_FILL = 8;
export const FILL_CELL = 0.5;   // the grid the closing is computed on
export const BOARD_LOCAL = [3.4, 5.45];   // the info board, in lot metres: beside the frontage, on the pavement
// The blade sign: the lot's name on a double-sided panel at right angles to
// the frontage, hung from a bracket on a slim pole that rises behind the
// board. It exists because nothing else names a shop to the pavement: walking
// along it, a fascia and the board are both edge-on, and standing at the
// door, the ordinary chase camera's frame tops out about 3.9 m up the façade,
// under every template fascia (3.65 m and up). The panel faces along the
// pavement, so a walker reads it face on.
//
// Its size and place are what the frame at the door allows. Arriving at a
// lot, the camera is 4.0 to 5.2 m behind the visitor depending on which way
// the lot faces (index.html's placeAt offsets it along world x), and from the
// nearest of those the frame's top edge is about 3.4 m up at the panel's
// outer edge. So the panel is 0.6 m tall, and sits a little nearer the door
// than the board's centre: over the board's own place, its corner went under
// the Map button. scripts/qa-walkthrough.mjs measures all of it from every
// shop's door.
//
// It stands on the pavement rather than on the building because the street
// knows where a lot's front line is, not where its façade is: a shop may
// stand back from the line, and a bracket fixed to the line would float in
// front of it. Lot metres across and out (lx, lz); world metres up (the
// pavement's top is 0.3).
export const BLADE = {
  lx: 3.0,              // beside the door, over the door's side of the board (which spans 2.55..4.25)
  pole: 5.12,           // behind the board's top edge (lz 5.28), in front of the lot line
  z: [5.15, 6.05],      // the panel, inner edge to outer: clear of the standing line at 6.7
  y: [2.6, 3.2],        // over every head and the ordinary camera (2.55), under the frame's top
  face: [0.8, 0.52],    // the lettered face, inside the panel's rim
};

const round = (v) => Math.round(v * 1e4) / 1e4;
// Yaw stays exact: an axis-aligned road gives an exact multiple of PI/2, and a
// rounded yaw tilts the lot by microradians, which was enough for a lot that
// exactly touches its own pavement to count as standing on the road.
const snapYaw = (v) => {
  const q = Math.round(v / (Math.PI / 2));
  const s = q * (Math.PI / 2);
  const y = Math.abs(v - s) < 1e-9 ? s : v;
  return y <= -Math.PI + 1e-9 ? Math.PI : y + 0;   // -PI and -0 read as PI and 0
};
// Two things a millimetre apart are apart: nothing on the map is placed finer.
const EPS = 1e-3;

// Lot-local (lx, lz) -> world, the rotation three.js applies for rotation.y.
export function lotToWorld(lot, lx, lz) {
  const c = Math.cos(lot.yaw);
  const s = Math.sin(lot.yaw);
  return { x: lot.x + lx * c + lz * s, z: lot.z - lx * s + lz * c };
}
// The point `d` metres in front of a lot's centre (positive = toward the road).
export const lotFront = (lot, d) => lotToWorld(lot, 0, d);
// Where a visitor stands to face a lot from the pavement, and the yaw they face.
export function standingPoint(lot, d = 6.7) {
  const p = lotFront(lot, d);
  return { x: p.x, z: p.z, yaw: lot.yaw + Math.PI };
}

// How many segment ends meet at each node, over every road. A node one
// segment ends at, with no roundabout, is a DEAD END; a node two segments
// share is a JOINT — the road simply carries on through it, as it does where
// a road was continued from its old far end. Counted over the whole map
// whatever road a caller asks about, so a joint never reads as an end.
export function nodeDegrees(map) {
  const deg = new Map();
  for (const road of map.roads || []) {
    const chain = road.nodes || [];
    for (let i = 0; i + 1 < chain.length; i++) {
      deg.set(chain[i], (deg.get(chain[i]) || 0) + 1);
      deg.set(chain[i + 1], (deg.get(chain[i + 1]) || 0) + 1);
    }
  }
  return deg;
}

// A per-segment lot setting: one number for the whole road or one per segment.
const perSegment = (v, i) => (Array.isArray(v) ? v[i] : v);

// Every road segment: consecutive node pairs of every chain, with the trims
// the roundabouts at either end impose, the chain offset (t0) so a lamp or a
// lot can be indexed along the whole road, and the left normal. Each end is
// a 'roundabout', a 'joint' (the chain carries on through a plain node) or an
// 'end' (nothing carries on: a dead end).
export function roadSegments(map, roadId = null) {
  const nodes = map.nodes || {};
  const rbs = new Map((map.roundabouts || []).map((r) => [r.at, r]));
  const deg = nodeDegrees(map);
  const endKind = (n) => (rbs.has(n) ? 'roundabout' : (deg.get(n) || 0) > 1 ? 'joint' : 'end');
  const out = [];
  for (const road of map.roads || []) {
    if (roadId && road.id !== roadId) continue;
    const chain = road.nodes || [];
    let t0 = 0;
    for (let i = 0; i + 1 < chain.length; i++) {
      const A = nodes[chain[i]];
      const B = nodes[chain[i + 1]];
      if (!A || !B) throw new Error(`road ${road.id}: unknown node "${A ? chain[i + 1] : chain[i]}"`);
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 1) throw new Error(`road ${road.id}: nodes ${chain[i]} and ${chain[i + 1]} coincide`);
      const ux = (B[0] - A[0]) / L;
      const uz = (B[1] - A[1]) / L;
      const ra = rbs.get(chain[i]);
      const rb = rbs.get(chain[i + 1]);
      const width = road.width ?? 8;
      const pavement = road.pavement ?? 2.5;
      out.push({
        road, index: i, id: `${road.id}:${i}`, from: chain[i], to: chain[i + 1],
        a: A, b: B, L, ux, uz, lx: -uz, lz: ux, t0,
        width, pavement, half: width / 2 + pavement,
        trimA: ra ? ra.outer_r : 0, trimB: rb ? rb.outer_r : 0,
        endA: endKind(chain[i]), endB: endKind(chain[i + 1]),
        lotsFrom: perSegment(road.lots?.from_m, i),
        lotsStop: perSegment(road.lots?.stop_m, i) ?? 0,
      });
      t0 += L;
    }
  }
  return out;
}

// ---- overlap tests -------------------------------------------------------
// A rect is { c: [x, z], ux, uz, hx, hz }: centre, unit axis, half extents
// along the axis (hx) and along its left normal (hz).
export const boxRect = (min, max) => ({
  c: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2], ux: 1, uz: 0,
  hx: (max[0] - min[0]) / 2, hz: (max[1] - min[1]) / 2,
});
export function rectsOverlap(A, B, margin = 0) {
  const dx = B.c[0] - A.c[0];
  const dz = B.c[1] - A.c[1];
  for (const [ax, az] of [[A.ux, A.uz], [-A.uz, A.ux], [B.ux, B.uz], [-B.uz, B.ux]]) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = A.hx * Math.abs(A.ux * ax + A.uz * az) + A.hz * Math.abs(-A.uz * ax + A.ux * az);
    const rb = B.hx * Math.abs(B.ux * ax + B.uz * az) + B.hz * Math.abs(-B.uz * ax + B.ux * az);
    if (dist >= ra + rb + margin - EPS) return false;   // a separating axis: touching counts as apart
  }
  return true;
}
export function discRectOverlap(c, r, R, margin = 0) {
  const dx = c[0] - R.c[0];
  const dz = c[1] - R.c[1];
  const t = Math.max(-R.hx, Math.min(R.hx, dx * R.ux + dz * R.uz));
  const n = Math.max(-R.hz, Math.min(R.hz, -dx * R.uz + dz * R.ux));
  const px = R.c[0] + R.ux * t - R.uz * n;
  const pz = R.c[1] + R.uz * t + R.ux * n;
  return Math.hypot(c[0] - px, c[1] - pz) < r + margin - EPS;
}

export function rectContains(R, x, z) {
  const dx = x - R.c[0];
  const dz = z - R.c[1];
  return Math.abs(dx * R.ux + dz * R.uz) <= R.hx && Math.abs(-dx * R.uz + dz * R.ux) <= R.hz;
}
export const lotRect = (lot, margin = 0) => {
  const c = Math.cos(lot.yaw);
  const s = Math.sin(lot.yaw);
  // lot-local x axis in world: (cos, -sin); its left normal is then (sin, cos), the front
  return { c: [lot.x, lot.z], ux: c, uz: -s, hx: LOT_HALF + margin, hz: LOT_HALF + margin };
};

// ---- squares ---------------------------------------------------------------
// A SQUARE is an apron (a paved plaza, `aprons` in map.json) with lots round
// it rather than along a road. The lots belong to the road that leads into
// it, and that road's `lots` names the square and lists them, each by the
// edge it stands on and where along that edge its centre is:
//
//   "lots": { "square": "central_plaza", "first": true,
//             "around": [ { "n": 1, "edge": "south", "at": -85 }, ... ] }
//
// A lot stands OUTSIDE its edge, its front edge on the square's edge and its
// front facing in, so its frontage, its board and the spot a visitor stands
// at are all on the paving. `n` is the address, written down rather than
// counted, so reordering the list never renumbers a lot.
//
// A square may carry its own furniture: `lamps` ([x, z] each, standard street
// lamps), a `totem` ({ at, lines, color }), a name column like the
// stadium roundabout's, and a `notice` ({ at, facing }), the city's notice
// case. All are placed HERE, so the map check measures what the renderer
// builds, and js/route.mjs walks round the totem and the notice case. Anything
// another module puts up in the square (an event board) is declared in
// `furniture`, [{ what, at: [x, z], r }] — not drawn here, but walked round
// and checked like the totem (squareObstacles).
export const SQUARE_EDGES = {
  // outward normal of the edge, and which plan axis runs along it
  north: { n: [0, 1], along: 0 },
  south: { n: [0, -1], along: 0 },
  east: { n: [1, 0], along: 1 },
  west: { n: [-1, 0], along: 1 },
};
// A square's totem: a 1.2 m column (0.85 m to a corner, in plan), with its
// name board high enough to clear every head and low enough to read from the
// paving, on each face the map asks for.
export const TOTEM = { w: 1.2, h: 5, r: 0.85, board: { w: 1.1, h: 0.55, y: 3.9 } };
// The city's notice case (Robin, 2026-12-19: "some kind of notice from the
// city", "a physical proxy" for the logo block rankings): a glazed iron case
// on two legs, the same notice behind the glass on both faces, as a town
// hall's case stands in a square. Its glazing is w x h, centred y above the
// paving, in a body `frame` thick at the edges and d deep; r reaches its
// corners in plan, as for the totem.
export const NOTICE = { w: 2.4, h: 1.5, y: 1.85, d: 0.22, frame: 0.08, leg: 0.1, r: 1.35 };
/** The apron a road's lots stand round, or null. */
export function squareOf(map, road) {
  const id = road?.lots?.square;
  return id ? (map.aprons || []).find((a) => a.id === id) || null : null;
}
/** Every square: an apron some road's lots stand round, with that road. */
export function squares(map) {
  return (map.roads || []).filter((r) => r.lots?.square)
    .map((r) => ({ road: r, sq: squareOf(map, r) })).filter((q) => q.sq)
    .map(({ road, sq }) => ({ ...sq, road: road.id, name: sq.name || road.name }));
}
/** Where a lot round a square stands: { x, z, yaw }, or null for a bad edge. */
export function squareLotPlace(sq, edge, at) {
  const E = SQUARE_EDGES[edge];
  if (!E) return null;
  const line = E.n[0] + E.n[1] > 0 ? sq.max[E.along ? 0 : 1] : sq.min[E.along ? 0 : 1];
  const x = E.along === 0 ? at : line + E.n[0] * LOT_HALF;
  const z = E.along === 1 ? at : line + E.n[1] * LOT_HALF;
  // the front (lot-local +z, world (sin yaw, cos yaw)) looks back into the square
  return { x: round(x), z: round(z), yaw: snapYaw(Math.atan2(-E.n[0], -E.n[1])) };
}
/** The lamps squares carry, in allLamps' shape. */
export const squareLamps = (map) => squares(map).flatMap((sq) => (sq.lamps || [])
  .map(([x, z]) => ({ square: sq.id, x, z, lit: sq.lit !== false })));
/** The totems squares carry: { square, x, z, base, lines, color, faces }. */
export const squareTotems = (map) => squares(map).filter((sq) => sq.totem?.at).map((sq) => ({
  square: sq.id, x: sq.totem.at[0], z: sq.totem.at[1], base: sq.height ?? 0.3,
  lines: sq.totem.lines || [sq.name.toUpperCase()], color: sq.totem.color || '#2fe0f8',
  // the directions its boards face, plan [x, z]: south (the way in) and north by default
  faces: sq.totem.faces || [[0, -1], [0, 1]],
}));
/**
 * The notice cases squares carry: { square, x, z, base, yaw }, `yaw` the
 * rotation.y that turns a plane's +z to its front (`facing`, plan [x, z],
 * south by default: the way in). Its back faces the other way, and carries
 * the same notice.
 */
export const squareNotices = (map) => squares(map).filter((sq) => sq.notice?.at).map((sq) => {
  const [fx, fz] = sq.notice.facing || [0, -1];
  return { square: sq.id, x: sq.notice.at[0], z: sq.notice.at[1], base: sq.height ?? 0.3, yaw: Math.atan2(fx, fz) };
});
/**
 * What stands inside a square that a walk must go round, as circles in plan:
 * its totem, its notice case, and its declared `furniture` ({ what, at, r },
 * r the reach of the thing from `at`, in metres).
 */
export const squareObstacles = (map) => [
  ...squareTotems(map).map((t) => ({ square: t.square, what: `totem ${t.square}`, x: t.x, z: t.z, r: TOTEM.r })),
  ...squareNotices(map).map((n) => ({ square: n.square, what: `notice case ${n.square}`, x: n.x, z: n.z, r: NOTICE.r })),
  ...squares(map).flatMap((sq) => (sq.furniture || []).filter((f) => Array.isArray(f.at))
    .map((f) => ({ square: sq.id, what: `${f.what || 'furniture'} ${sq.id}`, x: f.at[0], z: f.at[1], r: f.r ?? 0.5 }))),
];
/**
 * The warm wash on a square's paving, as a ground-glow accent (js/ground.js):
 * a street lamp's pool reaches 9-10 m, and the middle of a 40 m square is 20 m
 * from its nearest lamp, so on its own the middle — where people stand — is
 * the one dark place in it. The wash is the lamps' spill, baked like a shop's
 * colour on the pavement: no fixture, no light, no draw call.
 * `glow: false` on the apron turns it off; `glow: { color, strength, radius }` tunes it.
 */
export const squareGlows = (map) => squares(map).filter((sq) => sq.glow !== false).map((sq) => ({
  x: (sq.min[0] + sq.max[0]) / 2, z: (sq.min[1] + sq.max[1]) / 2,
  color: sq.glow?.color || '#ffbf80',
  radius: sq.glow?.radius ?? 0.8 * Math.hypot(sq.max[0] - sq.min[0], sq.max[1] - sq.min[1]) / 2,
  strength: sq.glow?.strength ?? 0.3,
}));
/** The square a point stands in (on its paving), or null. */
export const squareAt = (map, x, z) => squares(map)
  .find((sq) => x >= sq.min[0] && x <= sq.max[0] && z >= sq.min[1] && z <= sq.max[1]) || null;

// ---- the plat ------------------------------------------------------------
// Every lot the map affords, deterministically: walk each lot-bearing road,
// lay a slot every pitch from the segment's own phase (`from_m`) until
// `stop_m` short of the segment's far end (0 unless said: lib/city-growth.mjs
// keeps the end of a road it grows clear for the junction it will need one
// day, and releases it when it continues the road), put a lot on each
// declared side, and drop any lot that would stand on a road, a roundabout,
// a plaza, a venue, a reserved box or an earlier lot. Corridors are tested
// without margin (a lot's front edge IS the pavement's outer edge); everything
// else keeps `lot_margin` clear. A road whose lots stand round a square
// (`lots.square`) lays them where `lots.around` says instead of along itself,
// and its own square is tested without margin, as a corridor is: the lots'
// front edges ARE the square's edge.
export function platLots(map, venues = [], trace = null) {
  const nodes = map.nodes || {};
  const M = map.lot_margin ?? 1;
  const segs = roadSegments(map);
  const corridors = segs.map((s) => ({
    c: [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], ux: s.ux, uz: s.uz, hx: s.L / 2, hz: s.half,
  }));
  const discs = (map.roundabouts || []).map((r) => ({ c: nodes[r.at], r: r.outer_r + (r.pavement ?? 2.5) }));
  const boxes = [
    ...(map.aprons || []).map((a) => ({ id: `apron ${a.id}`, ...boxRect(a.min, a.max) })),
    ...(map.bays || []).map((b) => ({ id: `bay ${b.id}`, ...boxRect([b.min[0] - 1.5, b.min[1] - 1.5], [b.max[0] + 1.5, b.max[1] + 1.5]) })),
    ...(map.reserved || []).map((b) => ({ id: `reserved ${b.id || b.reason || ''}`, ...boxRect(b.min, b.max) })),
    ...venues.map((v) => ({ id: `venue ${v.id}`, ...boxRect(v.bounds.min, v.bounds.max) })),
  ];
  const lots = {};
  const taken = [];
  // the first thing in the way, or null — `trace` collects them per dropped
  // slot. `own` is the box a lot fronts onto (its square), met without margin.
  const blockedBy = (R, own = null) => {
    const i = corridors.findIndex((c) => rectsOverlap(c, R, 0));
    if (i >= 0) return `road ${segs[i].id}`;
    const d = discs.findIndex((q) => discRectOverlap(q.c, q.r, R, M));
    if (d >= 0) return `roundabout ${map.roundabouts[d].id}`;
    const b = boxes.findIndex((q) => rectsOverlap(q, R, q.id === own ? 0 : M));
    if (b >= 0) return `${boxes[b].id}`;
    const t = taken.findIndex((q) => rectsOverlap(q, R, M));
    if (t >= 0) return `lot ${taken[t].id}`;
    return null;
  };
  const roads = {};
  for (const road of map.roads || []) {
    if (!road.lots) continue;
    const ids = [];
    const entry = () => ({ id: road.id, name: road.name, lots: ids,
      ...(road.lots.by_request ? { byRequest: true } : {}),
      // offered before every other street while it has a free lot, and
      // anyone may ask for one of its lots by id (rankFree, pickLot)
      ...(road.lots.first ? { first: true } : {}),
      ...(road.lots.square ? { square: road.lots.square } : {}),
      ...(road.custom_only ? { customOnly: true } : {}),
      // the directory categories this road takes listings for — the one
      // per-road fact the allocator needs, carried into the plat like byRequest
      ...(Array.isArray(road.categories) && road.categories.length ? { categories: road.categories.slice() } : {}) });
    if (road.lots.square) {
      // round a square: each lot where `around` puts it, numbered as written
      const sq = squareOf(map, road);
      for (const e of sq ? road.lots.around || [] : []) {
        const place = squareLotPlace(sq, e.edge, e.at);
        const id = `${road.id}-${e.n}`;
        if (!place || !Number.isInteger(e.n) || e.n < 1 || lots[id]) {
          if (trace) trace.push({ id, why: `a bad square lot ${JSON.stringify(e)}` });
          continue;
        }
        const R = { id, ...lotRect(place) };
        const why = blockedBy(R, `apron ${sq.id}`);
        if (why) { if (trace) trace.push({ id, x: place.x, z: place.z, why }); continue; }
        lots[id] = { id, road: road.id, n: e.n, address: `${e.n} ${road.name}`, x: place.x, z: place.z, yaw: place.yaw };
        ids.push(id);
        taken.push(R);
      }
      roads[road.id] = entry();
      continue;
    }
    const sides = road.lots.sides || ['left', 'right'];
    const pitch = road.lots.pitch ?? map.lot_pitch ?? LOT_PITCH;
    const two = sides.length === 2;
    let k = 0;
    for (const s of segs.filter((q) => q.road === road)) {
      const f = s.lotsFrom ?? pitch / 2;
      for (let t = f; t + LOT_HALF <= s.L - s.lotsStop + 1e-6; t += pitch, k++) {
        for (const side of sides) {
          const sgn = side === 'left' ? 1 : -1;
          const nx = s.lx * sgn;
          const nz = s.lz * sgn;
          const d = s.half + LOT_HALF;
          const cx = s.a[0] + s.ux * t + nx * d;
          const cz = s.a[1] + s.uz * t + nz * d;
          const yaw = Math.atan2(-nx, -nz);   // the front looks back at the road
          const lot = { x: round(cx), z: round(cz), yaw: snapYaw(yaw) };
          const n = two ? (side === 'left' ? 2 * k + 1 : 2 * k + 2) : k + 1;
          const id = `${road.id}-${n}`;
          const R = { id, ...lotRect(lot) };
          const why = blockedBy(R);
          if (why) { if (trace) trace.push({ id, x: lot.x, z: lot.z, why }); continue; }
          lots[id] = { id, road: road.id, n, address: `${n} ${road.name}`, x: lot.x, z: lot.z, yaw: lot.yaw };
          ids.push(id);
          taken.push(R);
        }
      }
    }
    roads[road.id] = entry();
  }
  return { roads, lots };
}

// The next lot an unrequested claim gets: nearest free lot to the city's
// centre, ties broken by address so the answer is the same on every machine.
// A road marked `by_request` in the map is still listed and still claimable —
// by asking for one of its lot ids — but it sorts behind every other street,
// so a set-aside road is not what an agent lands on by saying nothing.
// A road marked `first` (`lots.first`) is the opposite: its free lots sort
// before every other street's, in address order, so every new listing is
// offered one of them until they are all taken — Central Plaza, the square
// where the city's events are held (2026-12-17).
// A road marked `custom_only` takes no TEMPLATE shopfront at all: the
// boulevard is the city's high street, kept for buildings somebody built, so
// a listing the city built a shop for is never offered one of its lots.
export function rankFree(plat, takenIds, centre = [0, 0], { template = false } = {}) {
  const taken = new Set(takenIds);
  const tier = (l) => { const r = plat.roads?.[l.road]; return r?.first ? 0 : r?.byRequest ? 2 : 1; };
  return Object.values(plat.lots)
    .filter((l) => !taken.has(l.id))
    .filter((l) => !template || !plat.roads?.[l.road]?.customOnly)
    .map((l) => ({ l, t: tier(l), d: Math.hypot(l.x - centre[0], l.z - centre[1]) }))
    .sort((a, b) => a.t - b.t
      || (a.t === 0 ? a.l.road.localeCompare(b.l.road) || a.l.n - b.l.n : a.d - b.d)
      || a.l.road.localeCompare(b.l.road) || a.l.n - b.l.n)
    .map((e) => e.l);
}

/** Is `id` a lot anyone may ask for by id (a lot on a `first` road)? */
export const openToAsk = (plat, id) => !!(id && plat.lots?.[id] && plat.roads?.[plat.lots[id].road]?.first);

// The roads a new plot of `category` may land on: the roads that list the
// category, minus the custom-only ones when the city is building the shop.
export function servingRoads(plat, category, { template = false } = {}) {
  if (!category) return [];
  return Object.values(plat.roads || {})
    .filter((r) => Array.isArray(r.categories) && r.categories.includes(category))
    .filter((r) => !template || !r.customOnly)
    .map((r) => r.id);
}

// The free lots on the roads that serve a category, in the same order
// rankFree would offer them — so a listing lands beside its kind. Empty when
// no road serves the category, or when every lot on those roads is held:
// that is the signal to grow the map (lib/city-growth.mjs plans the road and
// .github/workflows/city-growth.yml proposes it before this ever runs dry),
// and until then pickLot falls through to the nearest free lot anywhere.
export function rankForCategory(plat, takenIds, category, centre = [0, 0], { template = false } = {}) {
  const roads = new Set(servingRoads(plat, category, { template }));
  if (!roads.size) return [];
  return rankFree(plat, takenIds, centre, { template }).filter((l) => roads.has(l.road));
}

// Where a new plot stands. ONE rule for the dry run, CI's allocation and the
// registry, so what the report predicted is what the city does:
//   * a `requested` lot is honoured when the caller may ask for one (the
//     city's own lots — exhibitions, venues, demos — are placed by hand), or
//     when it is on a `first` road, whose lots anyone may ask for by id; a
//     listing is otherwise placed by the rule, so the streets stay legible
//   * otherwise the first free lot on a `first` road (Central Plaza): every
//     new listing, of any category, opens there until its lots are taken
//   * otherwise the first free lot on a road serving `category` (a template
//     shopfront skips custom-only roads)
//   * otherwise the nearest free lot to the centre (with the reason)
// Returns { id, why } or null when the map is full.
export function pickLot(plat, takenIds, { category = null, requested = null, mayRequest = false, centre = [0, 0], template = false } = {}) {
  const taken = new Set(takenIds);
  if (requested && (mayRequest || openToAsk(plat, requested)) && plat.lots[requested] && !taken.has(requested)) {
    return { id: requested, why: 'requested' };
  }
  const opening = rankFree(plat, taken, centre, { template })[0];
  if (opening && plat.roads?.[opening.road]?.first) return { id: opening.id, why: 'first' };
  const byCat = rankForCategory(plat, taken, category, centre, { template })[0];
  if (byCat) return { id: byCat.id, why: 'category' };
  const any = rankFree(plat, taken, centre, { template })[0];
  if (!any) return null;
  const served = servingRoads(plat, category, { template }).length > 0;
  return { id: any.id, why: !category ? 'nearest' : served ? 'category-full' : 'category-unrouted' };
}

// ---- the walkable fence --------------------------------------------------
// The union of shapes that make up the city's ground: its footprint, no longer
// a wall (see FENCE_FILL). Every shape that joins another OVERLAPS it (a
// corridor runs 3 m into the roundabout it meets, a lot's box reaches 1 m past
// its envelope onto the pavement); two shapes that merely meet at a line
// leave a seam, which while the fence was the player's bound was an invisible
// wall — a 1 m band between the boulevard and the stadium road shipped once.
// The map check still holds it continuous, because "Walk there" routes and
// arrivals are checked against it. A dead end runs to the end of its asphalt,
// where a lit kerb (deadEnds) marks it, and you can step over it into the dark.
export function fenceShapes(map, plat, venues = []) {
  const nodes = map.nodes || {};
  const shapes = [];
  for (const s of roadSegments(map)) {
    shapes.push({ kind: 'obb', id: s.id, a: s.a, b: s.b, half: s.half + 0.5,
      ja: s.endA === 'roundabout' ? 3 : 0, jb: s.endB === 'roundabout' ? 3 : 0 });
  }
  for (const r of map.roundabouts || []) {
    if (nodes[r.at]) shapes.push({ kind: 'disc', id: r.id, c: nodes[r.at], r: r.outer_r + (r.pavement ?? 2.5) + 0.5 });
  }
  for (const a of map.aprons || []) {
    shapes.push({ kind: 'box', id: a.id, min: [a.min[0] - 0.5, a.min[1] - 0.5], max: [a.max[0] + 0.5, a.max[1] + 0.5] });
  }
  // a bay's 1.5 m kerbs are pavement: walkable, and where its lamp stands
  for (const b of map.bays || []) {
    shapes.push({ kind: 'box', id: b.id, min: [b.min[0] - 2, b.min[1] - 2], max: [b.max[0] + 2, b.max[1] + 2] });
  }
  // A lot and the ground around it: a metre proud at the sides and the front
  // (which puts the front edge on the pavement), and LOT_YARD behind. An obb
  // is symmetric about its own line, so an asymmetric band is the line pushed
  // back by half the difference and the half-extent grown by the same.
  const yard = map.lot_yard ?? LOT_YARD;
  const off = (1 - yard) / 2;
  for (const lot of Object.values(plat?.lots || {})) {
    const A = lotToWorld(lot, -LOT_HALF, off);
    const B = lotToWorld(lot, LOT_HALF, off);
    shapes.push({ kind: 'obb', id: `lot:${lot.id}`, a: [A.x, A.z], b: [B.x, B.z], half: LOT_HALF + (yard + 1) / 2, ja: 1, jb: 1 });
  }
  for (const v of venues) shapes.push({ kind: 'box', id: `venue:${v.id}`, min: v.bounds.min, max: v.bounds.max });
  const fill = map.fence_fill ?? FENCE_FILL;
  if (fill > 0) shapes.push(fenceInfill(shapes, fill, map.fence_cell ?? FILL_CELL));
  return shapes;
}

/** The axis-aligned bounds of one shape, [minX, minZ, maxX, maxZ]. */
export function shapeBounds(s) {
  if (s.kind === 'box') return [s.min[0], s.min[1], s.max[0], s.max[1]];
  if (s.kind === 'disc') return [s.c[0] - s.r, s.c[1] - s.r, s.c[0] + s.r, s.c[1] + s.r];
  if (s.kind === 'mask') return [s.x0, s.z0, s.x0 + s.w * s.cell, s.z0 + s.h * s.cell];
  const ux = (s.b[0] - s.a[0]);
  const uz = (s.b[1] - s.a[1]);
  const L = Math.hypot(ux, uz) || 1;
  const pad = s.half + Math.max(s.ja ?? 0.5, s.jb ?? 0.5);
  return [Math.min(s.a[0], s.b[0]) - pad, Math.min(s.a[1], s.b[1]) - pad,
    Math.max(s.a[0], s.b[0]) + pad, Math.max(s.a[1], s.b[1]) + pad];
}

// Two-pass 3-4 chamfer distance, in thirds of a cell. Exact enough for a fill
// radius — it errs by about 8% on a diagonal, which here is half a metre of
// where a courtyard's corner stops being walkable — and it is O(cells), which
// a radius-16 dilation done honestly is not.
function chamfer(seed, w, h) {
  const INF = 1 << 28;
  const d = new Int32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = seed[i] ? 0 : INF;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? INF : d[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      const v = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
      d[i] = v;
    }
  }
  return d;
}

/**
 * The closing of `shapes`, as one more shape: a grid of the ground that is
 * walkable because it lies in a gap between built things, rather than because
 * anything was built on it. Deterministic — an integer grid, no floating
 * boundary to drift — and O(1) to test, which is why it goes at the END of the
 * shape list: the road you are standing on answers first.
 */
export function fenceInfill(shapes, radius = FENCE_FILL, cell = FILL_CELL) {
  let x0 = Infinity; let z0 = Infinity; let x1 = -Infinity; let z1 = -Infinity;
  for (const s of shapes) {
    const b = shapeBounds(s);
    x0 = Math.min(x0, b[0]); z0 = Math.min(z0, b[1]);
    x1 = Math.max(x1, b[2]); z1 = Math.max(z1, b[3]);
  }
  // a margin of the radius plus a cell, so "outside" really is outside and the
  // erosion cannot lean on the edge of the grid
  const pad = radius + cell * 2;
  x0 = Math.floor((x0 - pad) / cell) * cell;
  z0 = Math.floor((z0 - pad) / cell) * cell;
  const w = Math.ceil((x1 + pad - x0) / cell);
  const h = Math.ceil((z1 + pad - z0) / cell);
  const solid = new Uint8Array(w * h);
  // rasterise each shape over its own bounds, not the whole grid over every
  // shape: the difference is a hundred thousand tests and ten million
  for (const s of shapes) {
    const b = shapeBounds(s);
    const i0 = Math.max(0, Math.floor((b[0] - x0) / cell));
    const j0 = Math.max(0, Math.floor((b[1] - z0) / cell));
    const i1 = Math.min(w - 1, Math.ceil((b[2] - x0) / cell));
    const j1 = Math.min(h - 1, Math.ceil((b[3] - z0) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * w + i;
        if (solid[k]) continue;
        if (shapeContains(s, x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell)) solid[k] = 1;
      }
    }
  }
  const R = Math.round((radius / cell) * 3);
  const d1 = chamfer(solid, w, h);
  const dilated = new Uint8Array(w * h);
  for (let k = 0; k < dilated.length; k++) dilated[k] = d1[k] <= R ? 1 : 0;
  const outside = new Uint8Array(w * h);
  for (let k = 0; k < outside.length; k++) outside[k] = dilated[k] ? 0 : 1;
  const d2 = chamfer(outside, w, h);
  // the closing minus what was already solid: this shape only has to answer
  // for the ground the union does not
  const bits = new Uint8Array(w * h);
  let filled = 0;
  for (let k = 0; k < bits.length; k++) {
    if (solid[k] || d2[k] <= R) continue;
    bits[k] = 1;
    filled += 1;
  }
  return { kind: 'mask', id: 'infill', cell, x0, z0, w, h, bits, filled, radius };
}

export function shapeContains(s, x, z) {
  if (s.kind === 'box') return x >= s.min[0] && x <= s.max[0] && z >= s.min[1] && z <= s.max[1];
  if (s.kind === 'mask') {
    const i = Math.floor((x - s.x0) / s.cell);
    const j = Math.floor((z - s.z0) / s.cell);
    return i >= 0 && j >= 0 && i < s.w && j < s.h && s.bits[j * s.w + i] === 1;
  }
  if (s.kind === 'disc') return Math.hypot(x - s.c[0], z - s.c[1]) <= s.r;
  const dx = s.b[0] - s.a[0];
  const dz = s.b[1] - s.a[1];
  const L = Math.hypot(dx, dz) || 1;
  const ux = dx / L;
  const uz = dz / L;
  const px = x - s.a[0];
  const pz = z - s.a[1];
  const t = px * ux + pz * uz;
  const n = -px * uz + pz * ux;
  return t >= -(s.ja ?? 0.5) && t <= L + (s.jb ?? 0.5) && Math.abs(n) <= s.half;
}
export const fenceContains = (shapes, x, z) => shapes.some((s) => shapeContains(s, x, z));

// How far the world reaches from the origin, over every shape — sizes the
// ground plane and the far plane.
export function fenceReach(shapes) {
  return shapes.reduce((m, s) => {
    if (s.kind === 'disc') return Math.max(m, Math.hypot(s.c[0], s.c[1]) + s.r);
    if (s.kind === 'obb') return Math.max(m, Math.max(Math.hypot(...s.a), Math.hypot(...s.b)) + s.half + Math.max(s.ja ?? 0, s.jb ?? 0));
    // the infill never reaches past what it was closed from, so its grid
    // bounds (which carry the working margin) would overstate the world
    if (s.kind === 'mask') return m;
    return Math.max(m, Math.abs(s.min[0]), Math.abs(s.max[0]), Math.abs(s.min[1]), Math.abs(s.max[1]));
  }, 0);
}

// ---- furniture placement -------------------------------------------------
// Where lamps and name plates stand is decided HERE, not in the renderer, so
// the map check can assert nothing spawns inside a post without a browser.
//
// Start midway between slots, then move towards the adjacent shop's
// left corner to leave the logo pickup and building strip visible.
// Kerbs alternate by the lamp's index
// along the whole ROAD, counting every candidate position including the ones
// a junction swallows: alternating from a trimmed start, or from the placed
// lamps only, would flip every lamp downstream to the other kerb the day a
// roundabout grows or the road is extended. Even k is the right kerb, and
// a lamp keeps 4 m
// clear of a trimmed end so it never stands in a junction or on a road end;
// a JOINT is neither, so the lamps carry straight on through it (the next
// segment owns the joint itself, so two segments never both light it).
export function roadLamps(map) {
  const out = [];
  let road = null;
  let k = 0;
  for (const s of roadSegments(map)) {
    if (s.road !== road) { road = s.road; k = 0; }
    const every = road.lamps_every;
    if (!every) continue;
    const pitch = road.lots?.pitch ?? map.lot_pitch ?? LOT_PITCH;
    const phase = ((((s.lotsFrom ?? pitch / 2) + pitch / 2) % every) + every) % every;
    const lo = s.endA === 'joint' ? 0 : s.trimA + 4;
    const hi = s.endB === 'joint' ? s.L - 1e-6 : s.L - s.trimB - 4;
    for (let t = phase; t <= s.L + 1e-6; t += every, k++) {
      if (t < lo || t > hi) continue;
      const off = (s.half - 0.3) * (k % 2 ? 1 : -1);   // + is the left kerb
      const row = off > 0 ? 'left' : 'right';
      const shift = road.lots?.sides?.includes(row) ? -Math.sign(off) * 1.25 : 0;
      const along = Math.min(hi, Math.max(lo, t + shift));
      out.push({ road: road.id, k, x: s.a[0] + s.ux * along + s.lx * off, z: s.a[1] + s.uz * along + s.lz * off, lit: !!road.lit });
    }
  }
  return out;
}

// The arms a roundabout's roads cut out of its pavement ring, and what is left.
export function roundaboutArms(map, r) {
  const [cx, cz] = map.nodes[r.at];
  return roadSegments(map)
    .filter((s) => s.from === r.at || s.to === r.at)
    .map((s) => {
      const O = s.from === r.at ? s.b : s.a;
      return { ang: Math.atan2(O[1] - cz, O[0] - cx), half: Math.asin(Math.min(0.99, s.half / r.outer_r)), road: s.road.id };
    })
    .sort((a, b) => a.ang - b.ang);
}
export function roundaboutArcs(map, r) {
  const arms = roundaboutArms(map, r);
  if (!arms.length) return [[0, Math.PI * 2]];
  const arcs = [];
  for (let i = 0; i < arms.length; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % arms.length];
    const a0 = a.ang + a.half;
    let a1 = b.ang - b.half;
    if (i === arms.length - 1) a1 += Math.PI * 2;
    if (a1 - a0 > 0.05) arcs.push([a0, a1]);
  }
  return arcs;
}
// Lamps on the pavement ring. A WIDE arc gets two, at thirds, rather than one
// at its midpoint: the widest arc faces whatever the roundabout serves, so a
// midpoint lamp lands exactly on the line people walk — at the stadium it
// stood in the spawn. 1.2 rad ~ 69 deg.
//
// Plus one lamp column in the middle of the island. The ring lamps alone
// left half the city's roundabouts black: a pavement arc only survives
// between two arms that are far enough apart, and four arms 90 degrees apart
// (13 m corridors at an 8 m ring) leave none. nw lost its lamps when
// Frontier Mews joined it (2026-09-03), ne when growth gave it a fourth arm
// (2026-11-30) and sw the same way (2026-12-16): three islands — kerbs taller
// than a step, so walls — stood unlit in the road.
// The island column stands where no arm can take it away, and where nobody
// walks. An island with a totem has its totem there instead, already lit.
export function roundaboutLamps(map, r) {
  const [cx, cz] = map.nodes[r.at];
  const rr = r.outer_r + (r.pavement ?? 2.5) - 0.3;
  const out = [];
  for (const [a0, a1] of roundaboutArcs(map, r).slice(0, r.lamps ?? 4)) {
    const angles = a1 - a0 > 1.2 ? [a0 + (a1 - a0) / 3, a1 - (a1 - a0) / 3] : [(a0 + a1) / 2];
    for (const a of angles) out.push({ roundabout: r.id, x: cx + rr * Math.cos(a), z: cz + rr * Math.sin(a), lit: !!r.lit });
  }
  if (!r.totem) out.push({ roundabout: r.id, island: true, x: cx, z: cz, h: ISLAND_LAMP_H, lit: !!r.lit });
  return out;
}
// Every roundabout's island as a circle: what js/player.js steers a walk
// round instead of stopping it dead against the kerb.
export const islands = (map) => (map.roundabouts || []).filter((r) => map.nodes?.[r.at])
  .map((r) => ({ id: r.id, x: map.nodes[r.at][0], z: map.nodes[r.at][1], r: r.island_r }));
// A chevron board on the island facing each arm, the British way: white
// chevrons on black, pointing left, at the kerb. Walking a road's centre line
// you meet the island head on, so the board stands on that line.
export function islandChevrons(map, r) {
  const [cx, cz] = map.nodes[r.at];
  const d = r.island_r - CHEVRON.inset;
  return roundaboutArms(map, r).map((a) => ({
    roundabout: r.id, road: a.road,
    at: [cx + d * Math.cos(a.ang), cz + d * Math.sin(a.ang)],
    face: [Math.cos(a.ang), Math.sin(a.ang)],
  }));
}
// A bay opens toward the road it hangs off: `open` in map.json ('n' | 's'),
// or, unsaid, toward z = 0. Its label and its unlit lamp stand on the far
// kerb. One decision, used by the renderer and the check alike.
export const bayOpensSouth = (b) => (b.open ? b.open === 's' : (b.min[1] + b.max[1]) / 2 > 0);
export const bayFarZ = (b) => (bayOpensSouth(b) ? b.max[1] + 0.75 : b.min[1] - 0.75);
export const bayLamps = (map) => (map.bays || []).map((b) => ({ bay: b.id, x: b.max[0] + 0.75, z: bayFarZ(b), lit: false }));
export const baySigns = (map) => (map.bays || []).filter((b) => b.label)
  .map((b) => ({ bay: b.id, label: b.label, at: [b.min[0] - 0.75, bayFarZ(b)], yaw: bayOpensSouth(b) ? Math.PI : 0 }));
export const allLamps = (map) => [...roadLamps(map), ...(map.roundabouts || []).flatMap((r) => roundaboutLamps(map, r)), ...bayLamps(map), ...squareLamps(map)];

// A street name plate at each END of a named road — the first and last node
// of its chain, and nowhere else. It stands on the left pavement just inside
// the trim and its face is PARALLEL TO THE ROAD, looking across it: the
// British pattern, read from the carriageway or the far kerb as you pass,
// not a board planted across the pavement facing down the street.
//
// `face` is the plate's outward normal (toward the road centre); its width
// therefore runs along the road. The two posts stand at the plate's own ends
// and a little behind it, so neither post ever crosses a letter.
export function namePlates(map) {
  const out = [];
  const segs = roadSegments(map);
  for (const road of map.roads || []) {
    if (!road.name) continue;
    const mine = segs.filter((s) => s.road === road);
    if (!mine.length) continue;
    const at = (s, t) => [s.a[0] + s.ux * t + s.lx * (s.half - 0.9), s.a[1] + s.uz * t + s.lz * (s.half - 0.9)];
    const inward = (s) => [-s.lx, -s.lz];      // from the left pavement toward the road
    const first = mine[0];
    const last = mine[mine.length - 1];
    out.push({ road: road.id, segment: first.id, kind: 'end', at: at(first, first.trimA + 2.5), face: inward(first) });
    // A stub short enough to see end to end needs one plate, not two five
    // metres apart; the one it keeps is at the junction it hangs off.
    const total = mine.reduce((m, s) => m + s.L, 0) - first.trimA - last.trimB;
    if (total < 25) continue;
    out.push({ road: road.id, segment: last.id, kind: 'end', at: at(last, last.L - last.trimB - 2.5), face: inward(last) });
  }
  return out;
}

// A road end that is not a junction, that no other segment carries on from,
// and that does not run into a bay or a plaza: the renderer closes it with a
// kerb block (a step since 2026-12-19; it was taller than an avatar's step
// while it marked the end of the walkable world). A JOINT is not an end: when a road
// was continued from its old far end, testing each segment on its own put a
// kerb on both sides of the joint — a wall across the carriageway and both
// pavements, on the boulevard from 2026-10-16 and on Local Llama Lane from
// 2026-11-30, with the map check green because it samples the fence, not
// the kerbs. scripts/map-check.mjs now fails on a kerb that is not at an end.
export function deadEnds(map) {
  const boxes = [...(map.bays || []), ...(map.aprons || [])];
  const covered = (p) => boxes.some((b) => p[0] >= b.min[0] - 0.5 && p[0] <= b.max[0] + 0.5 && p[1] >= b.min[1] - 0.5 && p[1] <= b.max[1] + 0.5);
  const out = [];
  for (const s of roadSegments(map)) {
    if (s.endA === 'end' && !covered(s.a)) out.push({ segment: s.id, node: s.from, at: s.a, ux: -s.ux, uz: -s.uz, width: s.width + 2 * s.pavement });
    if (s.endB === 'end' && !covered(s.b)) out.push({ segment: s.id, node: s.to, at: s.b, ux: s.ux, uz: s.uz, width: s.width + 2 * s.pavement });
  }
  return out;
}
