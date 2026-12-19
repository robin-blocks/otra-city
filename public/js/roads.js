// Every road in the city, rendered from /city/map.json in one box-and-
// emissive language: asphalt strips, raised pavements (0.3 m, walkable),
// centre dashes, warm lamps, roundabouts with pavement bands and an island
// (lit edge, a lamp column or a totem, a chevron board facing each arm),
// plazas, bays, zebra crossings, directional signs, bollards, a kerb
// block across every dead end — and a STREET NAME PLATE at every junction and
// road end: the British pattern, a white plate with black capitals on two
// black posts, low enough to read from the pavement.
//
// The boulevard is a road like any other now (street.js draws only the lots),
// so it grows, junctions and takes its lamps from the same rules as the ring
// around the stadium. WHERE things stand is decided in js/city-map.mjs, which
// the map check runs in node: a lamp cannot end up in a spawn point here
// without the check having failed first.
//
// Furniture is instanced (js/geom.js): one draw call per kind of thing,
// however long the road network gets. A lit lamp registers a light SOURCE
// with the city's light pool (js/lights.js) rather than owning a PointLight;
// the pool lights whichever sources the visitor is nearest.
import * as THREE from 'three';
import {
  roadSegments, roadLamps, roundaboutArcs, roundaboutLamps, bayLamps, baySigns, bayOpensSouth,
  namePlates, deadEnds, islandChevrons, squareLamps, squareTotems, squareNotices, squareGlows, PLATE, SIGN, CHEVRON, TOTEM, NOTICE, postsOf, plateYaw,
} from '/js/city-map.mjs';
import { createInstancer, mergedQuads } from '/js/geom.js';

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...opts });
const emat = (color, intensity, base = 0x0d0a14) =>
  new THREE.MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.7 });

const PAVE_H = 0.3;      // pavement height
const ROAD_TOP = 0.01;   // asphalt top (box at y -0.05, 0.12 thick)
// The island kerb is deliberately TALLER than the avatar's 0.35 m step: a
// 0.3 m kerb let visitors walking the centre line climb onto the island and
// jam against the planter, instead of flowing around it the way a roundabout
// is meant to be walked. Dead-end kerb blocks used the same height, to stop
// you at the end of the world; there is no end of the world now (Polydance
// OTRA-1, 2026-12-19), so they are a step, 2 cm proud of the pavement.
const ISLAND_H = 0.45;
const DEAD_END_H = PAVE_H + 0.02;
// PLATE and SIGN (their sizes, and where their two posts stand) come from
// js/city-map.mjs, so the map check measures the posts this file builds.

// Directional boards and the roundabout totem: the city's neon style.
function boardTexture(lines, color) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#0d0a14';
  x.fillRect(0, 0, 512, 256);
  x.strokeStyle = color;
  x.lineWidth = 6;
  x.strokeRect(9, 9, 494, 238);
  x.fillStyle = color;
  let px = 64;
  x.font = `700 ${px}px Menlo, monospace`;
  while (x.measureText(lines[0] || '').width > 450 && px > 24) {
    px -= 4;
    x.font = `700 ${px}px Menlo, monospace`;
  }
  x.fillText(lines[0] || '', 30, 110);
  x.fillStyle = '#e9edf6';
  x.font = '28px Menlo, monospace';
  x.fillText(lines[1] || '', 30, 190);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A street name plate: off-white, a thin black border, the name in black
// capitals in a plain bold face. One texture per road, shared by its plates.
function plateTexture(name, sub) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const x = c.getContext('2d');
  x.fillStyle = '#f1f1ea';
  x.fillRect(0, 0, 1024, 192);
  x.strokeStyle = '#141414';
  x.lineWidth = 8;
  x.strokeRect(16, 16, 992, 160);
  x.fillStyle = '#141414';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const text = String(name).toUpperCase();
  const face = (px) => `700 ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  let px = sub ? 88 : 104;
  x.font = face(px);
  while (x.measureText(text).width > 900 && px > 40) {
    px -= 4;
    x.font = face(px);
  }
  x.fillText(text, 512, sub ? 84 : 100);
  // the community the street is named for, the way a plate carries its district
  if (sub) {
    x.font = `500 34px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    x.fillText(String(sub), 512, 146);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// The chevron board on a roundabout island: white chevrons on black, pointing
// left, the British pattern. One texture for every board in the city.
function chevronTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 164;   // the board's 1.4 x 0.45 m
  const x = c.getContext('2d');
  x.fillStyle = '#0b0b0d';
  x.fillRect(0, 0, 512, 164);
  x.strokeStyle = '#f4f4ee';
  x.lineWidth = 30;
  x.lineJoin = 'miter';
  x.lineCap = 'butt';
  for (let i = 0; i < 4; i++) {
    const x0 = 62 + i * 112;
    x.beginPath();
    x.moveTo(x0 + 58, 18);
    x.lineTo(x0, 82);
    x.lineTo(x0 + 58, 146);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Non-indexed geometries with the same attributes, as one: every island's
// lit edge is one draw call however many roundabouts the city grows.
function mergeFlat(geoms) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const n = geoms.reduce((m, g) => m + g.getAttribute(name).array.length, 0);
    const a = new Float32Array(n);
    let o = 0;
    for (const g of geoms) { a.set(g.getAttribute(name).array, o); o += g.getAttribute(name).array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, 3));
  }
  out.computeBoundingSphere();
  return out;
}

// A raised arc band (pavement around a roundabout) with a flat top and walls.
// Non-indexed so normals are flat per face; angles in the xz plane. A full
// ring is closed already, so `caps: false` leaves out the two end faces that
// would otherwise sit back to back inside it.
function bandGeometry(r0, r1, a0, a1, h, { caps = true } = {}) {
  const N = Math.max(4, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 64));
  const P = [];
  const pt = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
  const tri = (a, b, c) => P.push(...a, ...b, ...c);
  for (let i = 0; i < N; i++) {
    const s = a0 + ((a1 - a0) * i) / N;
    const e = a0 + ((a1 - a0) * (i + 1)) / N;
    const i0 = pt(r0, s, h), o0 = pt(r1, s, h), i1 = pt(r0, e, h), o1 = pt(r1, e, h);
    tri(i0, o1, o0); tri(i0, i1, o1);                                  // top (+y)
    const ob0 = pt(r1, s, 0), ob1 = pt(r1, e, 0);
    tri(ob0, o0, ob1); tri(o0, o1, ob1);                               // outer wall
    const ib0 = pt(r0, s, 0), ib1 = pt(r0, e, 0);
    tri(ib0, ib1, i0); tri(i0, ib1, i1);                               // inner wall
  }
  const cap = (a, flip) => {
    const I0 = pt(r0, a, 0), I1 = pt(r0, a, h), O0 = pt(r1, a, 0), O1 = pt(r1, a, h);
    if (flip) { tri(I0, I1, O0); tri(I1, O1, O0); } else { tri(I0, O0, I1); tri(I1, O0, O1); }
  };
  if (caps) {
    cap(a0, true);
    cap(a1, false);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}

// `surface` is js/ground.js's patch for ground materials (wet, and carrying the
// city's baked light). A page that does not pass one gets the plain materials.
export function buildRoads(scene, world, { surface = (m) => m } = {}) {
  const map = world.map;
  const g = new THREE.Group();
  g.name = 'roads';
  scene.add(g);
  const colliders = [];
  const interactables = [];
  const sources = [];   // light sources for the city's light pool (js/lights.js)
  if (!map) return { group: g, colliders, interactables, sources, accents: [], lamps: 0, plates: 0 };
  const nodes = map.nodes || {};

  const M = {
    asphalt: surface(mat(0x17161c)),
    paving: surface(mat(0x24222c, { roughness: 0.85 }), { wet: 0.75 }),   // a pavement drains better than a road
    dark: mat(0x241f38),
    dash: emat(0xffbf80, 0.5),
    stripe: emat(0xd8dbe8, 0.25, 0x2a2a32),
    head: emat(0xffbf80, 2.5),
    band: emat(0x47f2ff, 1.4),
    totem: mat(0x1b1730, { roughness: 0.8 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf1f1ea, roughness: 0.6 }),
    post: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.8 }),
  };
  const inst = createInstancer(g, colliders);
  const unit = new THREE.BoxGeometry(1, 1, 1);
  inst.kind('asphalt', unit, M.asphalt, { collide: true });
  inst.kind('paving', unit, M.paving, { collide: true });
  inst.kind('kerb', unit, M.paving, { collide: true });
  inst.kind('dash', unit, M.dash);
  inst.kind('stripe', unit, M.stripe);
  inst.kind('lamp_post', unit, M.dark, { collide: true });
  inst.kind('lamp_head', unit, M.head);
  inst.kind('sign_post', unit, M.dark, { collide: true });
  inst.kind('plate_post', unit, M.post, { collide: true });
  inst.kind('plate_body', unit, M.plate, { collide: true });
  inst.kind('bollard', new THREE.CylinderGeometry(1, 1, 1, 10), M.dark, { collide: true });
  inst.kind('bollard_cap', unit, M.band);

  const box = (key, x, y, z, ry, sx, sy, sz) => inst.add(key, { x, y, z, ry, sx, sy, sz });
  const yawOf = (ux, uz) => Math.atan2(-uz, ux);   // rotation.y that aligns local +x with (ux, uz)

  function lamp(l) {
    if (l.island) {
      // the column in the middle of a roundabout: a cross-arm on top with a
      // head at each end, so it shows down whichever arm you come in on
      const h = l.h;
      box('lamp_post', l.x, h / 2, l.z, 0, 0.2, h, 0.2);
      box('lamp_post', l.x, h, l.z, 0, 1.5, 0.1, 0.1);
      box('lamp_post', l.x, h, l.z, 0, 0.1, 0.1, 1.5);
      for (const [dx, dz] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
        box('lamp_head', l.x + dx, h - 0.12, l.z + dz, 0, 0.34, 0.14, 0.34);
      }
      if (l.lit) sources.push({ position: new THREE.Vector3(l.x, h - 0.15, l.z), color: 0xffbf80, intensity: 60, distance: 30, decay: 2 });
      return;
    }
    box('lamp_post', l.x, 1.65, l.z, 0, 0.14, 3.3, 0.14);
    box('lamp_head', l.x, 3.37, l.z, 0, 0.34, 0.14, 0.34);
    if (l.lit) sources.push({ position: new THREE.Vector3(l.x, 3.4, l.z), color: 0xffbf80, intensity: 40, distance: 26, decay: 2 });
  }
  function sign(at, yaw, lines, color) {
    const [x, z] = at;
    // posts at the board's ends, set back behind it: nothing in front of the text
    for (const p of postsOf(SIGN, at, yaw)) {
      box('sign_post', p.x, SIGN.post / 2, p.z, yaw, 2 * SIGN.r, SIGN.post, 2 * SIGN.r);
    }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(SIGN.w, SIGN.h),
      new THREE.MeshBasicMaterial({ map: boardTexture(lines, color) }));
    face.position.set(x, SIGN.y, z);
    face.rotation.y = yaw;
    g.add(face);
    const back = new THREE.Mesh(new THREE.BoxGeometry(SIGN.w + 0.08, SIGN.h + 0.08, 0.06), M.dark);
    back.position.copy(face.position);
    back.rotation.y = yaw;
    back.translateZ(-0.04);
    g.add(back);
  }

  // ---- roads: every segment of every chain, trimmed at its roundabouts ---
  for (const s of roadSegments(map)) {
    const ax = s.a[0] + s.ux * s.trimA;
    const az = s.a[1] + s.uz * s.trimA;
    const L = s.L - s.trimA - s.trimB;
    if (L <= 0.1) continue;
    const cx = ax + s.ux * (L / 2);
    const cz = az + s.uz * (L / 2);
    const ry = yawOf(s.ux, s.uz);
    const w = s.width;
    const pv = s.pavement;
    box('asphalt', cx, -0.05, cz, ry, L, 0.12, w);
    for (const side of [-1, 1]) {
      const off = (w / 2 + pv / 2) * side;
      box('paving', cx + s.lx * off, PAVE_H / 2, cz + s.lz * off, ry, L, PAVE_H, pv);
    }
    if (s.road.dashes) {
      for (let t = 2.25; t < L - 1; t += 4.5) box('dash', ax + s.ux * t, 0.02, az + s.uz * t, ry, 0.9, 0.03, 0.16);
    }
  }
  const roadLampList = roadLamps(map);
  for (const l of roadLampList) lamp(l);
  // a kerb block across every dead end, with a lit edge: the end of a road is
  // a thing you can see at night (the nearest lamp is a pitch away and the
  // block is the pavement's colour). It was taller than a step, a wall at the
  // edge of the walkable world; since 2026-12-19 a visitor may walk off the
  // end of a road into the dark (Polydance OTRA-1), so it is a step up, a
  // little proud of the pavement it crosses (level with it, the two tops
  // share a depth and shimmer; the walkthrough's depth check caught it), and
  // under the body's lowest ray (js/player.js rayHeights), so it is stepped
  // onto, not walked into.
  for (const e of deadEnds(map)) {
    box('kerb', e.at[0] - e.ux * 0.3, DEAD_END_H / 2, e.at[1] - e.uz * 0.3, yawOf(e.ux, e.uz), 0.6, DEAD_END_H, e.width);
    box('bollard_cap', e.at[0] - e.ux * 0.3, DEAD_END_H + 0.02, e.at[1] - e.uz * 0.3, yawOf(e.ux, e.uz), 0.14, 0.04, e.width - 0.3);
  }

  // ---- roundabouts ---------------------------------------------------------
  // The island kerb is taller than a step (ISLAND_H), so the island is a wall
  // standing in the road, and at night it was a dark one: walking a road's
  // centre line you met it before you saw it. It is marked the way the dead
  // ends are — a lit edge round the top of the kerb, in the same colour —
  // with a chevron board facing each arm and a lamp column in the middle
  // (roundaboutLamps). Edges and chevron faces are merged across the city,
  // one draw call each; the boards' posts and backs are instanced.
  let rbLamps = 0;
  const edges = [];
  const chevrons = [];
  for (const r of map.roundabouts || []) {
    const C = nodes[r.at];
    if (!C) continue;
    const [cx, cz] = C;
    const ri = r.island_r;
    const ro = r.outer_r;
    const pv = r.pavement ?? 2.5;
    const ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 64), M.asphalt);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(cx, ROAD_TOP + 0.002, cz);   // 2 mm above the arms: no coplanar fight
    g.add(ring);
    colliders.push(ring);
    const island = new THREE.Mesh(new THREE.CylinderGeometry(ri, ri, ISLAND_H, 48), M.paving);
    island.position.set(cx, ISLAND_H / 2, cz);
    g.add(island);
    colliders.push(island);
    const planter = new THREE.Mesh(new THREE.CylinderGeometry(ri - 0.8, ri - 0.8, 0.5, 48), M.dark);
    planter.position.set(cx, ISLAND_H + 0.25, cz);
    g.add(planter);
    colliders.push(planter);
    // 8 cm of light wrapped over the kerb's top edge, 2 cm proud of its face
    // (the kerb is a 48-gon, this a 64-gon: its flats clear the kerb's corners)
    const edge = bandGeometry(ri - 0.1, ri + 0.02, 0, Math.PI * 2, 0.08, { caps: false });
    edge.translate(cx, ISLAND_H - 0.05, cz);
    edges.push(edge);
    for (const c of islandChevrons(map, r)) {
      const yaw = plateYaw(c);   // the board's face looks down the arm
      for (const q of postsOf(CHEVRON, c.at, yaw)) {
        box('plate_post', q.x, CHEVRON.post / 2, q.z, yaw, 2 * CHEVRON.r, CHEVRON.post, 2 * CHEVRON.r);
      }
      box('sign_post', c.at[0] - c.face[0] * 0.025, CHEVRON.y, c.at[1] - c.face[1] * 0.025, yaw, CHEVRON.w + 0.06, CHEVRON.h + 0.06, 0.04);
      const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(c.at[0], CHEVRON.y, c.at[1]);
      chevrons.push({ matrix: m, w: CHEVRON.w, h: CHEVRON.h });
    }
    // the arms cut the pavement ring; what is left are arcs between them
    for (const [a0, a1] of roundaboutArcs(map, r)) {
      const band = new THREE.Mesh(bandGeometry(ro, ro + pv, a0, a1, PAVE_H), M.paving);
      band.position.set(cx, 0, cz);
      g.add(band);
      colliders.push(band);
    }
    for (const l of roundaboutLamps(map, r)) { lamp(l); rbLamps += 1; }
    if (r.totem) {
      const t = r.totem;
      const totem = new THREE.Mesh(new THREE.BoxGeometry(1.2, 7, 1.2), M.totem);
      totem.position.set(cx, ISLAND_H + 0.5 + 3.5, cz);
      g.add(totem);
      colliders.push(totem);
      for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        box('bollard_cap', cx + sx * 0.62, ISLAND_H + 0.5 + 3.5, cz + sz * 0.62, 0, 0.06, 6.6, 0.06);
      }
      box('bollard_cap', cx, ISLAND_H + 0.5 + 7.05, cz, 0, 1.4, 0.12, 1.4);
      // a board on the face that looks back down the boulevard
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5),
        new THREE.MeshBasicMaterial({ map: boardTexture(t.lines || [], t.color || '#2fe0f8') }));
      face.position.set(cx - 0.61, ISLAND_H + 0.5 + 5.2, cz);
      face.rotation.y = -Math.PI / 2;
      g.add(face);
    }
  }
  if (edges.length) {
    const mesh = new THREE.Mesh(mergeFlat(edges), M.band);
    mesh.name = 'island-edges';
    g.add(mesh);
  }
  if (chevrons.length) {
    const mesh = new THREE.Mesh(mergedQuads(chevrons), new THREE.MeshBasicMaterial({ map: chevronTexture() }));
    mesh.name = 'island-chevrons';
    g.add(mesh);
  }

  // ---- plazas + bays -------------------------------------------------------
  for (const a of map.aprons || []) {
    const h = a.height ?? PAVE_H;
    box('paving', (a.min[0] + a.max[0]) / 2, h / 2, (a.min[1] + a.max[1]) / 2, 0, a.max[0] - a.min[0], h, a.max[1] - a.min[1]);
  }
  for (const b of map.bays || []) {
    const w = b.max[0] - b.min[0];
    const d = b.max[1] - b.min[1];
    const cx = (b.min[0] + b.max[0]) / 2;
    const cz = (b.min[1] + b.max[1]) / 2;
    box('asphalt', cx, -0.05, cz, 0, w, 0.12, d);
    // kerb on three sides (the side facing the road stays open)
    const openSouth = bayOpensSouth(b);
    box('paving', b.min[0] - 0.75, PAVE_H / 2, cz, 0, 1.5, PAVE_H, d);
    box('paving', b.max[0] + 0.75, PAVE_H / 2, cz, 0, 1.5, PAVE_H, d);
    box('paving', cx, PAVE_H / 2, openSouth ? b.max[1] + 0.75 : b.min[1] - 0.75, 0, w + 3, PAVE_H, 1.5);
    for (let x = b.min[0] + 1; x < b.max[0]; x += 2) box('stripe', x, 0.02, cz, 0, 1.2, 0.03, 0.16);
  }
  // the label and the lamp are placed by the shared module, so the map check sees them
  for (const s of baySigns(map)) sign(s.at, s.yaw, [s.label, ''], '#ffbf80');
  for (const l of bayLamps(map)) lamp(l);

  // ---- squares: lamps at the edges, a name totem by the way in -------------
  // A square's paving is an apron (above). Its lamps are street lamps, and
  // its totem is the stadium totem's language — a dark column with lit
  // corners and a neon name board — built from kinds the city already draws,
  // so a square costs one draw call: its boards' faces, merged.
  const sqLamps = squareLamps(map);
  for (const l of sqLamps) lamp(l);
  for (const t of squareTotems(map)) {
    const y0 = t.base;
    box('sign_post', t.x, y0 + TOTEM.h / 2, t.z, 0, TOTEM.w, TOTEM.h, TOTEM.w);
    const e = TOTEM.w / 2 + 0.02;
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      box('bollard_cap', t.x + sx * e, y0 + TOTEM.h / 2, t.z + sz * e, 0, 0.06, TOTEM.h - 0.4, 0.06);
    }
    box('bollard_cap', t.x, y0 + TOTEM.h + 0.05, t.z, 0, TOTEM.w + 0.2, 0.12, TOTEM.w + 0.2);
    const quads = t.faces.map(([fx, fz]) => {
      const L = Math.hypot(fx, fz) || 1;
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(fx / L, fz / L))
        .setPosition(t.x + (fx / L) * (TOTEM.w / 2 + 0.01), y0 + TOTEM.board.y, t.z + (fz / L) * (TOTEM.w / 2 + 0.01));
      return { matrix: m, w: TOTEM.board.w, h: TOTEM.board.h };
    });
    const faces = new THREE.Mesh(mergedQuads(quads), new THREE.MeshBasicMaterial({ map: boardTexture(t.lines, t.color) }));
    faces.name = `totem:${t.square}`;
    g.add(faces);
  }
  // A square's notice case: a black iron body on two legs under a little
  // roof, a lamp strip lighting the glass from under the roof. Its notice is
  // drawn by js/notice-case.js, which knows what is on it; the body is the
  // kinds the city already draws, so it costs no draw call of its own.
  for (const n of squareNotices(map)) {
    const { w, h, y, d, frame, leg } = NOTICE;
    const ux = Math.cos(n.yaw);
    const uz = -Math.sin(n.yaw);
    const bottom = y - h / 2 - frame;
    for (const side of [-1, 1]) {
      const along = side * (w / 2 - 0.2);
      box('plate_post', n.x + ux * along, n.base + bottom / 2, n.z + uz * along, n.yaw, leg, bottom, leg);
    }
    box('plate_post', n.x, n.base + y, n.z, n.yaw, w + 2 * frame, h + 2 * frame, d);
    const top = y + h / 2 + frame;
    box('plate_post', n.x, n.base + top + 0.05, n.z, n.yaw, w + 0.36, 0.1, d + 0.3);
    for (const side of [-1, 1]) {
      const nx = Math.sin(n.yaw) * side * (d / 2 + 0.06);
      const nz = Math.cos(n.yaw) * side * (d / 2 + 0.06);
      box('lamp_head', n.x + nx, n.base + top - 0.01, n.z + nz, n.yaw, w, 0.03, 0.05);
    }
  }

  // ---- crossings, directional signs, bollards ----------------------------
  for (const c of map.crossings || []) {
    const [x, z] = c.at;
    const along = c.axis === 'z';   // pedestrians walk along z, stripes run along x
    const n = Math.floor(c.span / 1.1);
    for (let i = 0; i < n; i++) {
      const off = -c.span / 2 + 0.55 + i * 1.1;
      if (along) box('stripe', x, 0.025, z + off, 0, c.width, 0.03, 0.5);
      else box('stripe', x + off, 0.025, z, 0, 0.5, 0.03, c.width);
    }
  }
  for (const s of map.signs || []) sign(s.at, s.yaw ?? 0, s.lines || [], s.color || '#2fe0f8');
  for (const [x, z] of map.bollards || []) {
    box('bollard', x, PAVE_H + 0.45, z, 0, 0.12, 0.9, 0.12);
    box('bollard_cap', x, PAVE_H + 0.8, z, 0, 0.28, 0.06, 0.28);
  }

  // ---- street name plates --------------------------------------------------
  // Two posts, one plate, the name on both faces. Faces are merged per road
  // (one texture, one draw call each); the posts and plate bodies are
  // instanced with everything else.
  const plates = namePlates(map);
  const quadsByRoad = new Map();
  const dummy = new THREE.Object3D();
  for (const p of plates) {
    const yaw = plateYaw(p);                         // a plane's +z faces `face`
    for (const q of postsOf(PLATE, p.at, yaw)) {
      box('plate_post', q.x, PLATE.post / 2, q.z, yaw, 2 * PLATE.r, PLATE.post, 2 * PLATE.r);
    }
    box('plate_body', p.at[0], PLATE.y, p.at[1], yaw, PLATE.w, PLATE.h, 0.03);
    const list = quadsByRoad.get(p.road) || quadsByRoad.set(p.road, []).get(p.road);
    for (const flip of [0, Math.PI]) {
      dummy.position.set(p.at[0], PLATE.y, p.at[1]);
      dummy.rotation.set(0, yaw + flip, 0);
      dummy.updateMatrix();
      list.push({ matrix: dummy.matrix.clone(), w: PLATE.w, h: PLATE.h, dz: 0.017 });
    }
  }
  for (const [roadId, quads] of quadsByRoad) {
    const road = (map.roads || []).find((r) => r.id === roadId);
    const mesh = new THREE.Mesh(mergedQuads(quads), new THREE.MeshBasicMaterial({ map: plateTexture(road?.name || roadId, road?.sub) }));
    mesh.name = `plates:${roadId}`;
    g.add(mesh);
  }

  inst.flush();
  // `accents`: ground-glow washes the page bakes with the lamps (a square's middle)
  return { group: g, colliders, interactables, sources, accents: squareGlows(map), lamps: roadLampList.length + rbLamps + sqLamps.length, plates: plates.length };
}
