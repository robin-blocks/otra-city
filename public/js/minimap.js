// The minimap: the city around you, in a corner, turned so that UP is the way
// the camera looks (heading-up, the way a game's radar does it). What is at
// the top of the minimap is what is ahead on the screen, so a building on the
// minimap can be found in the view, and walked to, without a turn to check.
//
// Why (walk test 3, 2026-12-16, docs/agent-presence): the agent opened the
// full map eight times in one walk, mostly to learn which way it was facing,
// and the green arrow on that map could not be read without zooming in. The
// minimap answers the questions the full map was opened for, without leaving
// the world: which way am I facing, which side of a building is its door,
// what is round the corner, and how far one walk click reaches.
//
// What it draws, inside a circle:
//   * where you can walk (the fence, js/city-map.mjs, the same shapes the
//     player is held inside), roads and roundabouts on it;
//   * every lot: a claimed one in its category's colour with its frontage in
//     white and the door marked cyan, a vacant one dashed, the info board as
//     a short warm bar on the pavement — the board stands where a visitor
//     walks, and it is one of the things walk test 3 got stuck behind;
//   * shop names, upright, nearest first, a name dropped rather than drawn
//     over another;
//   * the visitor: a green arrow at the centre (green as on the full map),
//     the camera's field of view as a faint wedge, and a dashed ring at the
//     reach of one walk click;
//   * everyone else in the city (Robin 2026-12-18, ending principle 4's "no
//     list of where everyone is" for the maps): a dot in the colour they
//     wear, moving as they do;
//   * a walk in progress: the rest of its way in cyan, and where it ends, on
//     the rim when that is beyond the circle;
//   * N on the rim: the top of the full map (-z). The road ids north/south
//     are the plan's, which public/city/map.json draws as this one's mirror;
//     no visitor sees them, and the full map is what N has to agree with.
// Under the circle, the name of the road you are on. A click opens the map:
// the minimap is THE way into the full map from the world, with the M key,
// and a pink "map" chip on its corner says so. While it is up the old pink
// Map button at the top right is hidden (body.minimap-on): two ways to one
// map was clutter (Robin, 2026-12-16). Should the minimap fail and hide
// itself, the class goes and the button comes back.
//
// A 2D canvas over the page, not a WebGL pass: it costs the city's draw
// budget nothing, and it is drawn only when something it shows has moved.
// The scale is fixed (SCALE px a metre), so a smaller screen shows less of
// the city rather than smaller buildings.
import { drawSupplies } from '/js/supply-map.js';
import { roadSegments, lotToWorld, shapeBounds, squares, squareAt, squareTotems, BOARD_LOCAL, LOT_HALF, TOTEM } from '/js/city-map.mjs';
import { categoryColor, DEFAULT_CATEGORY } from '/js/categories.mjs';

const SCALE = 2.4;   // CSS px per metre: a 10 m lot is 24 px, a shop name fits beside it
const CSS = `
#minimap { position: fixed; z-index: 4; left: calc(12px + env(safe-area-inset-left)); bottom: calc(12px + env(safe-area-inset-bottom));
  --mm: clamp(120px, 30vh, 200px); width: var(--mm); padding: 0; margin: 0; border: 0; background: none;
  display: flex; flex-direction: column; align-items: center; gap: 4px; cursor: pointer;
  -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; }
/* no border-radius or shadow on the canvas: it draws its own round edge, and
   a rounded, shadowed layer over the WebGL canvas is a mask and a blur the
   compositor pays for on every frame, drawn or not */
#minimap canvas { display: block; width: var(--mm); height: var(--mm); }
#minimap:focus-visible { outline: 2px solid #2fe0f8; outline-offset: 2px; border-radius: 50%; }
#minimap .mm-road { max-width: calc(var(--mm) + 16px); box-sizing: border-box; padding: 3px 9px; border-radius: 999px;
  color: #eef0fb; background: rgba(10, 8, 23, .78); border: 1px solid #31234f;
  font: 700 11px/1.2 ui-monospace, Menlo, monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#minimap .mm-road:empty { display: none; }
/* the chip: the old Map button's pink, on the circle's top-right corner,
   where the square the circle sits in is empty */
#minimap .mm-open { position: absolute; top: 2px; right: 2px; pointer-events: none;
  padding: 3px 7px; border-radius: 999px; color: #fff; background: #d1006e;
  font: 700 10px/1 ui-monospace, Menlo, monospace; box-shadow: 0 2px 8px rgba(255, 45, 149, .28); }
#minimap[hidden], body.embed #minimap { display: none; }
/* a phone's bottom-left is the stick's: the minimap takes the other corner,
   over the mute button */
body.touch-ui #minimap { --mm: clamp(96px, 28vw, 120px); left: auto; right: calc(12px + env(safe-area-inset-right));
  bottom: calc(60px + env(safe-area-inset-bottom)); }
body.touch-ui #minimap .mm-open { font-size: 13px; padding: 7px 12px; top: -6px; }
body.touch-ui #minimap .mm-road { max-width: none; width: max-content; max-inline-size: 42vw; white-space: normal;
  align-self: flex-end; font-size: 12px; padding: 3px 7px; }
@media (max-height: 480px) {
  body.touch-ui #minimap { --mm: 86px; bottom: calc(10px + env(safe-area-inset-bottom)); }
  body.touch-ui #minimap .mm-road { max-inline-size: 25vw; }
  body.touch-ui.minimap-on #mute { right: calc(110px + env(safe-area-inset-right)); bottom: calc(56px + env(safe-area-inset-bottom)); }
}
`;

const NAME = 14;      // characters of a shop name before it is cut, as on the full map
const LABELS = 12;    // at most this many names at once
const font = (px) => `700 ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

export function createMinimap({ world, manifest, player, camera, onOpen = null, people = null }) {
  const map = world.map;
  const plat = world.plat;
  if (!map || !plat) return null;   // no map, no minimap: the city still walks
  const venues = world.venues || [];
  const held = new Map((manifest.lots || []).map((l) => [l.lot, l]));
  const isCity = (p) => { try { return new URL(p.url).host.replace(/^www\./, '') === 'otra.city'; } catch { return false; } };
  const colorOf = (p) => (p.category ? categoryColor(p.category) : isCity(p) ? '#47f2ff' : categoryColor(DEFAULT_CATEGORY));

  // --- what never moves, worked out once ------------------------------------
  const segs = roadSegments(map);
  const totems = squareTotems(map);
  const lots = Object.values(plat.lots).map((lot) => {
    const p = held.get(lot.id) || null;
    const corner = (lx, lz) => { const w = lotToWorld(lot, lx, lz); return [w.x, w.z]; };
    const name = p ? (p.name.length > NAME ? p.name.slice(0, NAME - 1) + '…' : p.name).toUpperCase() : null;
    return {
      lot, p, name, color: p ? colorOf(p) : null,
      corners: [corner(-LOT_HALF, -LOT_HALF), corner(LOT_HALF, -LOT_HALF), corner(LOT_HALF, LOT_HALF), corner(-LOT_HALF, LOT_HALF)],
      door: [corner(-1.2, LOT_HALF), corner(1.2, LOT_HALF)],
      board: [corner(BOARD_LOCAL[0] - 0.85, BOARD_LOCAL[1]), corner(BOARD_LOCAL[0] + 0.85, BOARD_LOCAL[1])],
    };
  });
  const shapes = (world.shapes || []).filter((s) => s.kind !== 'mask').map((s) => ({ s, b: shapeBounds(s) }));
  // The infill (ground walkable because it lies between built things, like
  // the gap between two shops) is a grid; it is drawn once into an image and
  // that image is laid under the city at its own scale.
  const mask = (world.shapes || []).find((s) => s.kind === 'mask' && s.filled);
  let maskImage = null;
  if (mask) {
    maskImage = document.createElement('canvas');
    maskImage.width = mask.w; maskImage.height = mask.h;
    const c = maskImage.getContext('2d');
    const img = c.createImageData(mask.w, mask.h);
    for (let k = 0; k < mask.bits.length; k++) {
      if (!mask.bits[k]) continue;
      img.data[k * 4] = 0x1f; img.data[k * 4 + 1] = 0x27; img.data[k * 4 + 2] = 0x52; img.data[k * 4 + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }

  // --- DOM -------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const el = document.createElement('button');
  el.id = 'minimap';
  el.type = 'button';
  el.title = 'the map (M)';
  el.setAttribute('aria-label', 'minimap: open the map');
  el.innerHTML = '<canvas></canvas><span class="mm-open" aria-hidden="true">map</span><div class="mm-road"></div>';
  document.body.appendChild(el);
  document.body.classList.add('minimap-on');
  const canvas = el.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const roadEl = el.querySelector('.mm-road');
  el.addEventListener('click', (e) => { e.preventDefault(); onOpen?.(); });
  // a mouse click must not leave the focus here, where Space would open the
  // map again; the keyboard can still reach it with Tab
  el.addEventListener('mousedown', (e) => e.preventDefault());
  // hovered, the rim lights: the canvas draws it, so the canvas is redrawn
  let hover = false;
  const setHover = (on) => { if (hover !== on) { hover = on; drawn = ''; update(); } };
  el.addEventListener('pointerenter', () => setHover(true));
  el.addEventListener('pointerleave', () => setHover(false));

  let size = 0;     // CSS px across
  let dpr = 1;
  let drawn = '';   // what the last picture showed: no change, no redraw
  let heading = Math.PI;   // the way the camera looks, as a yaw (0 looks down +z); read every update
  let labels = [];
  let road = '';
  let shownPin = null;   // where the last picture put the end of a walk, for the client check
  const _dir = camera.position.clone();

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    size = canvas.clientWidth;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    drawn = '';
  }
  addEventListener('resize', resize);
  resize();

  // How wide a name is, measured once: the same few names are placed, cut
  // and tried in several spots on every frame of a walk.
  const widths = new Map();
  function textWidth(t, px) {
    const k = `${px}|${t}`;
    let w = widths.get(k);
    if (w === undefined) {
      const f = ctx.font;
      ctx.font = font(px);
      w = ctx.measureText(t).width;
      ctx.font = f;
      widths.set(k, w);
    }
    return w;
  }

  // The camera's heading: the way it looks, flattened. Looking straight down
  // it still has one (the orbit keeps a sliver of azimuth), and the rig's own
  // direction stands in if the camera's ever has none.
  function readHeading() {
    camera.getWorldDirection(_dir);
    let x = _dir.x; let z = _dir.z;
    if (Math.hypot(x, z) < 1e-4) { x = -player.camDir.x; z = -player.camDir.z; }
    if (Math.hypot(x, z) < 1e-6) return heading;
    return Math.atan2(x, z);
  }

  // World (x, z) -> minimap px from the centre. Up is the heading: rotating
  // the world by (heading - PI) puts the camera's forward at the top, and the
  // world is never mirrored (the full map has x right and -z up, and so does
  // this when the camera looks along -z).
  let rot = { c: 1, s: 0 };
  let me = { x: 0, z: 0 };
  let nearPeople = [], shownPeople = [];   // everyone else: those within the circle's square, and those drawn
  const project = (x, z) => {
    const dx = (x - me.x) * SCALE;
    const dz = (z - me.z) * SCALE;
    return { x: rot.c * dx - rot.s * dz, y: rot.s * dx + rot.c * dz };
  };

  // The road under the visitor: the nearest segment's, measured to its axis;
  // in a square (Central Plaza), the square's own name.
  function roadName(x, z) {
    const sq = squareAt(map, x, z);
    if (sq) return sq.name || '';
    let best = null; let bd = Infinity;
    for (const sg of segs) {
      const t = Math.max(0, Math.min(sg.L, (x - sg.a[0]) * sg.ux + (z - sg.a[1]) * sg.uz));
      const d = Math.hypot(x - (sg.a[0] + sg.ux * t), z - (sg.a[1] + sg.uz * t));
      if (d < bd) { bd = d; best = sg; }
    }
    return best && bd < best.half + 30 ? best.road.name || '' : '';
  }

  // The rest of a walk in progress, as points from where the visitor stands.
  function wayLeft() {
    const g = player.goal;
    if (!g) return null;
    const pts = [{ x: g.x, z: g.z }];
    if (g.path) for (let i = g.i + 1; i < g.path.length; i++) pts.push(g.path[i]);
    let metres = 0; let px = me.x; let pz = me.z;
    for (const q of pts) { metres += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; }
    return { pts, metres };
  }

  // Called by the page after each drawn frame. A minimap that throws is put
  // away, never allowed to stop the frame it was called from: the error is
  // rethrown on its own, so the page's error list (and the client check that
  // reads it) still hears about it.
  let failed = null;
  function update() {
    if (failed || el.hidden || !size) return;
    try {
      const pos = player.pos;
      me = { x: pos.x, z: pos.z };
      heading = readHeading();
      const way = wayLeft();
      const reach = size / 2 / SCALE + 1;
      nearPeople = people ? people().filter((p) => Math.abs(p.x - me.x) < reach && Math.abs(p.z - me.z) < reach) : [];
      const key = [pos.x.toFixed(2), pos.z.toFixed(2), heading.toFixed(3), player.yaw.toFixed(2),
        camera.position.x.toFixed(1), camera.position.z.toFixed(1),
        way ? `${way.pts.length}:${way.pts[0].x.toFixed(1)},${way.pts[0].z.toFixed(1)}` : '-', size,
        ...nearPeople.map((p) => `${p.id}:${Math.round(p.x * SCALE)},${Math.round(p.z * SCALE)}`)].join(' ');
      if (key === drawn) return;
      drawn = key;
      const th = heading - Math.PI;
      rot = { c: Math.cos(th), s: Math.sin(th) };
      draw(way);
      const r = roadName(pos.x, pos.z);
      if (r !== road) { road = r; roadEl.textContent = r; }
    } catch (e) {
      failed = String(e?.message || e);
      el.hidden = true;
      document.body.classList.remove('minimap-on');
      setTimeout(() => { throw e; });
    }
  }

  function draw(way) {
    const R = size / 2;
    const reachM = R / SCALE + 12;   // what can show, in metres, with a lot's width to spare
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(5, 8, 22, .88)'; ctx.fillRect(0, 0, size, size);

    // the world, turned: (x, z) drawn as they are, under one transform
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(heading - Math.PI);
    ctx.scale(SCALE, SCALE);
    ctx.translate(-me.x, -me.z);
    const near = (b) => b[2] > me.x - reachM && b[0] < me.x + reachM && b[3] > me.z - reachM && b[1] < me.z + reachM;
    const px = 1 / SCALE;   // one CSS pixel, in metres

    // where you can walk
    ctx.fillStyle = '#1f2752';
    if (maskImage) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(maskImage, mask.x0, mask.z0, mask.w * mask.cell, mask.h * mask.cell);
    }
    for (const { s, b } of shapes) {
      if (!near(b)) continue;
      if (s.kind === 'box') ctx.fillRect(s.min[0], s.min[1], s.max[0] - s.min[0], s.max[1] - s.min[1]);
      else if (s.kind === 'disc') { ctx.beginPath(); ctx.arc(s.c[0], s.c[1], s.r, 0, Math.PI * 2); ctx.fill(); }
      else if (s.a && s.b) {
        const dx = s.b[0] - s.a[0]; const dz = s.b[1] - s.a[1];
        const L = Math.hypot(dx, dz) || 1;
        ctx.save(); ctx.translate(s.a[0], s.a[1]); ctx.rotate(Math.atan2(dz, dx));
        ctx.fillRect(-(s.ja ?? 0.5), -s.half, L + (s.ja ?? 0.5) + (s.jb ?? 0.5), s.half * 2);
        ctx.restore();
      }
    }
    // venues: a warm block, as on the full map
    for (const v of venues) {
      if (!v.bounds) continue;
      const b = [v.bounds.min[0], v.bounds.min[1], v.bounds.max[0], v.bounds.max[1]];
      if (!near(b)) continue;
      ctx.fillStyle = '#3a2d14'; ctx.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      ctx.strokeStyle = '#ffcf8a'; ctx.lineWidth = 1.5 * px; ctx.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    }
    // roads: the carriageway, then its centre line
    ctx.lineCap = 'butt';
    for (const sg of segs) {
      const a0 = sg.trimA; const a1 = sg.L - sg.trimB;
      const x0 = sg.a[0] + sg.ux * a0; const z0 = sg.a[1] + sg.uz * a0;
      const x1 = sg.a[0] + sg.ux * a1; const z1 = sg.a[1] + sg.uz * a1;
      if (!near([Math.min(x0, x1) - sg.half, Math.min(z0, z1) - sg.half, Math.max(x0, x1) + sg.half, Math.max(z0, z1) + sg.half])) continue;
      ctx.strokeStyle = '#342a48'; ctx.lineWidth = sg.width;
      ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1); ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 196, 120, .55)'; ctx.lineWidth = Math.max(1 * px, 0.3);
      ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1); ctx.stroke();
    }
    for (const r of map.roundabouts || []) {
      const n = map.nodes[r.at];
      if (!n || !near([n[0] - r.outer_r, n[1] - r.outer_r, n[0] + r.outer_r, n[1] + r.outer_r])) continue;
      ctx.fillStyle = '#342a48'; ctx.beginPath(); ctx.arc(n[0], n[1], r.outer_r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1f2752'; ctx.beginPath(); ctx.arc(n[0], n[1], r.island_r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 196, 120, .55)'; ctx.lineWidth = 1 * px;
      ctx.beginPath(); ctx.arc(n[0], n[1], (r.outer_r + r.island_r) / 2, 0, Math.PI * 2); ctx.stroke();
    }
    // lots
    const shown = [];
    for (const L of lots) {
      if (Math.abs(L.lot.x - me.x) > reachM || Math.abs(L.lot.z - me.z) > reachM) continue;
      shown.push(L);
      const path = () => { ctx.beginPath(); L.corners.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); };
      const seg = ([a, b], style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
      if (!L.p) {
        path(); ctx.fillStyle = 'rgba(100, 120, 190, .14)'; ctx.fill();
        ctx.setLineDash([2 * px, 2 * px]); ctx.strokeStyle = 'rgba(140, 160, 230, .6)'; ctx.lineWidth = 1 * px; ctx.stroke(); ctx.setLineDash([]);
      } else {
        path(); ctx.fillStyle = L.color + 'a8'; ctx.fill();
        ctx.strokeStyle = L.color; ctx.lineWidth = 1 * px; ctx.stroke();
        // the frontage: the side the door is on, and the door
        seg([L.corners[3], L.corners[2]], 'rgba(255, 255, 255, .95)', 2 * px);
        seg(L.door, '#2fe0f8', 3 * px);
      }
      seg(L.board, 'rgba(255, 214, 150, .95)', Math.max(2 * px, 0.4));
    }
    // a square's totem: a lit post by its way in
    for (const t of totems) {
      if (!near([t.x - 1, t.z - 1, t.x + 1, t.z + 1])) continue;
      ctx.fillStyle = t.color; ctx.fillRect(t.x - TOTEM.w / 2, t.z - TOTEM.w / 2, TOTEM.w, TOTEM.w);
    }
    // a walk under way: the rest of its way
    if (way) {
      ctx.strokeStyle = 'rgba(47, 224, 248, .9)'; ctx.lineWidth = 2.5 * px; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(me.x, me.z);
      for (const q of way.pts) ctx.lineTo(q.x, q.z);
      ctx.stroke();
    }
    ctx.restore();

    // --- what stays upright: drawn in minimap pixels ---------------------------
    const C = (q) => ({ x: R + q.x, y: R + q.y });
    // one walk click's reach
    if (player.reach) {
      ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(47, 224, 248, .4)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(R, R, player.reach * SCALE, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    // the view: a faint wedge from the camera, as wide as the picture
    const cam = C(project(camera.position.x, camera.position.z));
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    ctx.fillStyle = 'rgba(255, 255, 255, .07)';
    ctx.beginPath(); ctx.moveTo(cam.x, cam.y);
    ctx.arc(cam.x, cam.y, size, -Math.PI / 2 - half, -Math.PI / 2 + half); ctx.closePath(); ctx.fill();
    // names, nearest first; one that would cover another is left out
    labels = [];
    const fs = size < 150 ? 9 : 10;
    const nq = project(me.x, me.z - 1);
    const nl = Math.hypot(nq.x, nq.y) || 1;
    const nx = R + (nq.x / nl) * (R - 10); const ny = R + (nq.y / nl) * (R - 10);
    const taken = [[nx - 9, ny - 9, nx + 9, ny + 9]];
    // where a walk under way ends: on the map, or pinned to the rim with how
    // far it still is. Placed before the names, so none is drawn over it.
    let pin = null;
    ctx.font = font(fs);
    if (way) {
      const end = way.pts[way.pts.length - 1];
      const q = project(end.x, end.z);
      const d = Math.hypot(q.x, q.y);
      const lim = R - 9;
      pin = { p: C(d > lim ? { x: (q.x / d) * lim, y: (q.y / d) * lim } : q), tag: null };
      taken.push([pin.p.x - 6, pin.p.y - 6, pin.p.x + 6, pin.p.y + 6]);
      if (d > lim) {
        const t = `${Math.round(way.metres)} m`;
        const w = textWidth(t, fs) + 6;
        const x = Math.min(size - w / 2 - 2, Math.max(w / 2 + 2, pin.p.x - (q.x / d) * 14));
        const y = Math.min(size - 8, Math.max(8, pin.p.y - (q.y / d) * 14));
        pin.tag = { t, w, x, y };
        taken.push([x - w / 2, y - 7, x + w / 2, y + 7]);
      }
    }
    ctx.font = font(fs); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const named = [
      ...shown.filter((L) => L.name).map((L) => ({ name: L.name, x: L.lot.x, z: L.lot.z })),
      ...venues.filter((v) => v.bounds && v.name).map((v) => ({ name: v.name.toUpperCase(), x: (v.bounds.min[0] + v.bounds.max[0]) / 2, z: (v.bounds.min[1] + v.bounds.max[1]) / 2 })),
      // a square you are not standing in (the HUD names the one you are)
      ...squares(map).filter((sq) => sq.name && !squareAt(map, me.x, me.z))
        .map((sq) => ({ name: sq.name.toUpperCase(), x: (sq.min[0] + sq.max[0]) / 2, z: (sq.min[1] + sq.max[1]) / 2 })),
    ].map((n) => ({ ...n, q: project(n.x, n.z) })).sort((a, b) => Math.hypot(a.q.x, a.q.y) - Math.hypot(b.q.x, b.q.y));
    // A name is wider than its building (a lot is 24 px), so a building off
    // to one side has its name start on it and run outward, away from the
    // visitor, rather than back across the road between them; one straight
    // ahead or behind is centred on it. Each tries its own line, then a few
    // pixels up or down the building, and is left out unless it is whole
    // inside the circle and clear of the arrow and of every name already down.
    const fits = (box) => ![[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].some(([x, y]) => Math.hypot(x - R, y - R) > R - 2)
      && !(box[0] < R + 8 && box[2] > R - 8 && box[1] < R + 9 && box[3] > R - 10)
      && !taken.some((t) => box[0] < t[2] + 2 && box[2] > t[0] - 2 && box[1] < t[3] + 1 && box[3] > t[1] - 1);
    // A name that runs outward to the rim is cut to the room it has there:
    // most of a name is worth more than none.
    const cut = (name, room) => {
      if (textWidth(name, fs) + 6 <= room) return name;
      for (let k = name.length - 1; k >= 6; k--) {
        const t = name.slice(0, k).replace(/[\s…]+$/, '') + '…';
        if (textWidth(t, fs) + 6 <= room) return t;
      }
      return null;
    };
    for (const n of named) {
      if (labels.length >= LABELS) break;
      const h = fs + 4;
      const side = Math.abs(n.q.x) > 14 ? Math.sign(n.q.x) : 0;
      let box = null; let text = null;
      for (const dy of [0, -8, 8]) {
        const c = C({ x: n.q.x, y: n.q.y + dy });
        let t = n.name;
        if (side) {
          const yy = Math.max(Math.abs(c.y - h / 2 - R), Math.abs(c.y + h / 2 - R));
          const rim = Math.sqrt(Math.max(0, (R - 2) ** 2 - yy * yy));
          t = cut(n.name, side > 0 ? R + rim - Math.max(c.x - 8, R + 9) : Math.min(c.x + 8, R - 9) - (R - rim));
          if (!t) continue;
        }
        const w = textWidth(t, fs) + 6;
        const x0 = side > 0 ? Math.max(c.x - 8, R + 9) : side < 0 ? Math.min(c.x + 8, R - 9) - w : c.x - w / 2;
        const b = [x0, c.y - h / 2, x0 + w, c.y + h / 2];
        if (fits(b)) { box = b; text = t; break; }
      }
      if (!box) continue;
      taken.push(box);
      ctx.fillStyle = 'rgba(8, 8, 20, .78)';
      ctx.beginPath(); ctx.roundRect(box[0], box[1], box[2] - box[0], h, 3); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillText(text, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2 + 0.5);
      labels.push({ name: n.name, text, x: Math.round(n.q.x), y: Math.round(n.q.y) });
    }
    shownPin = pin && { x: Math.round(pin.p.x - R), y: Math.round(pin.p.y - R), rim: !!pin.tag, metres: Math.round(way.metres) };
    if (pin) {
      ctx.fillStyle = '#2fe0f8'; ctx.strokeStyle = '#0a0817'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pin.p.x, pin.p.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const g = pin.tag;
      if (g) {
        ctx.fillStyle = 'rgba(8, 8, 20, .85)'; ctx.beginPath(); ctx.roundRect(g.x - g.w / 2, g.y - 7, g.w, 14, 3); ctx.fill();
        ctx.fillStyle = '#2fe0f8'; ctx.fillText(g.t, g.x, g.y + 0.5);
      }
    }
    drawSupplies(ctx, (x, z) => { const q = project(x, z); return [R + q.x, R + q.y]; }, R);
    // everyone else: a dot in the colour they wear, inside the circle
    shownPeople = [];
    for (const p of nearPeople) {
      const q = project(p.x, p.z);
      if (Math.hypot(q.x, q.y) > R - 5) continue;
      ctx.fillStyle = p.colour; ctx.strokeStyle = 'rgba(255, 255, 255, .92)'; ctx.lineWidth = 1.5;   // ringed, as on the full map
      ctx.beginPath(); ctx.arc(R + q.x, R + q.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      shownPeople.push({ id: p.id, x: Math.round(q.x), y: Math.round(q.y) });
    }
    // you: the green arrow, turned from the heading to the way you face
    ctx.save();
    ctx.translate(R, R); ctx.rotate(heading - player.yaw);
    const a = 7;
    ctx.beginPath(); ctx.moveTo(0, -a * 1.3); ctx.lineTo(a * 0.8, a * 0.9); ctx.lineTo(0, a * 0.45); ctx.lineTo(-a * 0.8, a * 0.9); ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(125, 255, 168, .35)'; ctx.lineWidth = 5; ctx.stroke();   // a glow, without a blur
    ctx.fillStyle = '#7dffa8'; ctx.fill();
    ctx.strokeStyle = '#0a0817'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    ctx.restore();   // the clip

    // the rim, and N on it: the top of the full map
    ctx.strokeStyle = hover ? '#2fe0f8' : 'rgba(47, 224, 248, .4)'; ctx.lineWidth = hover ? 2 : 1.5;
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0a0817'; ctx.strokeStyle = 'rgba(255, 255, 255, .85)'; ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.arc(nx, ny, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = font(10); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + 0.5);
  }

  return {
    el,
    update,
    // for the client check: what the minimap is showing, in its own pixels
    // (centre = the visitor; +y is down, toward what is behind the camera)
    project: (x, z) => { const q = project(x, z); return { x: +q.x.toFixed(2), y: +q.y.toFixed(2) }; },
    state() {
      const r = el.getBoundingClientRect();
      return {
        heading: +heading.toFixed(4), scale: SCALE, size, road, labels: labels.slice(), pin: shownPin, failed, people: shownPeople.slice(),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      };
    },
  };
}
