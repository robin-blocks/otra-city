// The shared lots' blocks, and the block piles beside them: what people have
// built by hand (server/blocks.mjs, docs/agent-presence/design.md "Building
// by hand"). Each lot is a city plot whose plot.glb is only its pad.
//
// The presence server holds the blocks as they stand and tells every page
// what changes: `set(snapshot)` takes all of it on arriving, `apply(changes)`
// each block picked up or put down. A page with no presence server (an
// embed, a full house, the server asleep) asks the city's API instead, once
// at load and again every few minutes.
//
// Every block of every lot and pile is one instance of one of two meshes: lit
// blocks (lamp yellow, which glows) and the rest, tinted per instance. Two
// draw calls whatever is built, and both are colliders: a block stops an
// avatar like any wall, except that a body steps up onto a single block
// (`userData.step`, js/player.js). `cellAt(hit)` says which lot or pile and
// which grid cell a ray hit.
//
// The grid is x 0-19 left to right as seen from the street, y 0-119 up, z 0-19
// from the back of the lot to the street edge; a plot's street side is +z in
// its own frame, so grid (x, y, z) sits at lot-local
// (-4.75 + x/2, 0.25 + y/2, -4.75 + z/2). A pile's grid is 6 x 3 x 6, a
// stepped heap, at pile-local (-1.25 + x/2, 0.25 + y/2, -1.25 + z/2).
//
// Logo blocks (js/logo-blocks.js): each shop's spot on the pavement outside
// it is a third kind of place, {shop: slug}, one cell (0, 0, 0) standing on
// the pavement; a logo block anywhere ("@slug") is drawn by the logo blocks'
// own mesh, one draw call for all of them, and a faint square in the shop's
// colour marks every shop's spot, which shows when its block is out.
import * as THREE from 'three';
import { isLogo, slugOf } from './logo-blocks.js';
import { createPads } from './build-pads.js';
import { SIDE } from './build-spaces.mjs';
import { LOT_GRID } from './lot-grid.mjs';

const BLOCK = 0.5;
// the lot's grid is in js/lot-grid.mjs (its height is lib/shared-lot.mjs's H)
export { LOT_GRID };
export const PILE_GRID = { w: 6, h: 3, d: 6, half: 1.5 };
// a shop's spot: one block, on the pavement (server/blocks.mjs SPOT_Y)
export const SHOP_GRID = { w: 1, h: 1, d: 1, half: 0.25, y: 0.3 };
export const shopCellOk = (x, y, z) => x === 0 && y === 0 && z === 0;
export const pileCellOk = (x, y, z) => x >= 0 && z >= 0 && x < 6 && z < 6 && y >= 0 && y < 3 && y <= Math.min(x, 5 - x, z, 5 - z);
export const lotCellOk = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 20 && y < LOT_GRID.h && z < 20;
const HEX = { W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233', B: '#2d62b0', N: '#3f8a4a' };
const REFRESH_MS = 3 * 60e3;
const SELF_LIT = 0.22;
const RIM = [0.13, 0.13, 0.15];   // the light at each block's edges, any colour

async function fetchLots(timeoutMs) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch('/api/lot?blocks=1', { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return [];
    return (await r.json()).lots || [];
  } catch { return []; }
}

// Each nearby shop has its own deadline. Paint only when the time or
// spinner changes, including after returning from the map or a hidden tab.
const FRAMES = 12;
const RESTOCK_MS = 10 * 60e3; // server/blocks.mjs, for older live updates
function respawnMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 424;
  canvas.height = 80;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  return new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false });
}

function paintRespawn(badge, frame, now) {
  const state = badge.userData;
  const seconds = Math.max(0, Math.ceil((state.due - now) / 1000));
  if (state.seconds === seconds && state.frame === frame) return;
  state.seconds = seconds;
  state.frame = frame;
  const map = badge.material.map;
  const ctx = map.image.getContext('2d');
  ctx.clearRect(0, 0, 424, 80);
  ctx.fillStyle = '#100d24';
  ctx.strokeStyle = '#49dcec';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(3, 5, 418, 70, 24);
  ctx.fill();
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillStyle = '#f2f6ff';
  ctx.fillText(seconds ? 'Respawn in' : 'Respawning…', seconds ? 77 : 108, 40, 230);
  if (seconds) {
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    ctx.font = 'bold 38px monospace';
    ctx.fillStyle = '#49dcec';
    ctx.fillText(clock, 286, 40, 118);
  }
  for (let i = 0; i < FRAMES; i++) {
    const a = (frame - i) * 2 * Math.PI / FRAMES;
    ctx.fillStyle = `rgba(73, 220, 236, ${1 - i / FRAMES})`;
    ctx.beginPath();
    ctx.arc(42 + 19 * Math.cos(a), 40 + 19 * Math.sin(a), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  map.needsUpdate = true;
}

export function createSharedLots(scene, { live = null, logos = null } = {}) {
  const group = new THREE.Group();
  group.name = 'shared_lots';
  scene.add(group);
  const geometry = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK);
  // The night city is lit mostly by what glows, so a plain block would read
  // black from the street. Each block glows faintly in its own colour (the
  // instance colour tints the emissive as well as the diffuse, as the
  // street's board cubes do), enough to tell red from blue at night.
  // A black or brown block glows too little to see at night, though: in the
  // Christmas tree run (docs/agent-presence/tree-run-1.md) an agent lost its
  // own black trunk in the dark. So every block's faces also carry a faint
  // light rim, the same whatever its colour: a stack shows its blocks, and a
  // dark block its shape.
  const matte = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: SELF_LIT, roughness: 0.86 });
  matte.onBeforeCompile = (shader) => {
    const f = shader.fragmentShader, v = shader.vertexShader;
    if (!f.includes('#include <emissivemap_fragment>') || !v.includes('#include <uv_vertex>')) {
      console.warn('otra.city shared lot: shader chunks moved; blocks glow white');
      matte.emissiveIntensity = 0;
      return;
    }
    shader.vertexShader = 'varying vec2 vFaceUv;\n' + v.replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvFaceUv = uv;');
    shader.fragmentShader = 'varying vec2 vFaceUv;\n' + f.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;' +
      `\n\tfloat rimAt = max(abs(vFaceUv.x - 0.5), abs(vFaceUv.y - 0.5)) * 2.0;` +
      `\n\ttotalEmissiveRadiance += vec3(${RIM.join(', ')}) * smoothstep(0.82, 0.95, rimAt);`);
  };
  matte.customProgramCacheKey = () => 'otra-city-shared-lot-block';
  // a whole face lit, not a neon strip: bright enough to read as a lamp at
  // night, dim enough that the bloom keeps it yellow instead of white
  const lamp = new THREE.MeshStandardMaterial({ color: 0x3a2c0c, emissive: 0xffc35a, emissiveIntensity: 0.8, roughness: 0.6 });
  const spotGeometry = new THREE.PlaneGeometry(BLOCK + 0.1, BLOCK + 0.1).rotateX(-Math.PI / 2).translate(0, 0.012, 0);
  const spotMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false });
  const drawPads = createPads();
  const spotColour = new THREE.Color();
  const colliders = [];
  const colours = Object.fromEntries(Object.entries(HEX).map(([k, v]) => [k, new THREE.Color(v)]));
  const dummy = new THREE.Object3D();
  const lot = new THREE.Object3D();
  let meshes = [];
  let signature = '';
  // What stands where: lot number or pile id -> {kind, place, blocks}, where
  // place is {x, z, yaw} and blocks is a Map of "x,y,z" -> colour code.
  const things = new Map();
  const id = (at) => (at.lot != null ? `lot:${at.lot}` : at.pile != null ? `pile:${at.pile}` : `shop:${at.shop}`);
  let highest = null;     // the highest logo blocks, as the server lists them: null until it has
  const onHighest = new Set();
  let most = null;        // the shops with the most logo blocks on the lots, the same way
  const onMost = new Set();
  let farthest = null;
  const onFarthest = new Set();
  let challenge = null;   // the weekly building challenge, the same way
  const onChallenge = new Set();
  const heard = (m) => {
    if (Array.isArray(m.highest)) { highest = m.highest; for (const fn of onHighest) fn(highest); }
    if (Array.isArray(m.farthest)) { farthest = m.farthest; for (const fn of onFarthest) fn(farthest); }
    if (Array.isArray(m.most)) { most = m.most; for (const fn of onMost) fn(most); }
    if (Array.isArray(m.challenge?.standings)) { challenge = m.challenge; for (const fn of onChallenge) fn(challenge); }
  };
  let changed = null;     // the page's: new colliders after a change
  let heardLive = false;  // once the presence server has spoken, the API is not asked

  const waiting = new THREE.Group();
  waiting.name = 'logo_respawns';
  group.add(waiting);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const badges = new Map();
  const sight = new THREE.Line3();
  const nearest = new THREE.Vector3();
  function updateRespawns(playerPos, camera, time, now = Date.now()) {
    if (!waiting.children.length) return;
    const frame = reducedMotion.matches ? 0 : Math.floor(time * FRAMES) % FRAMES;
    for (const badge of waiting.children) {
      badge.position.y = SHOP_GRID.y + BLOCK / 2;
      // The shop arrival camera starts 10 m behind the visitor. Use the
      // visitor for proximity and the camera only for legibility.
      badge.visible = badge.position.distanceToSquared(playerPos) < 100;
      if (!badge.visible) continue;
      paintRespawn(badge, frame, now);
      // Keep the countdown inside the gap and below a tower's frontage.
      const height = Math.min(badge.userData.onPad ? 0.245 : Infinity,
        Math.max(0.22, badge.position.distanceTo(camera.position) * 0.043));
      const width = height * 424 / 80;
      badge.scale.set(width, height, 1);
      // Lift the badge when the chase camera looks through our own avatar.
      // Keep normal depth testing so shop walls still hide it.
      if (!badge.userData.onPad && camera.position.distanceToSquared(playerPos) > 4) {
        sight.set(camera.position, badge.position);
        sight.start.y = sight.end.y = playerPos.y;
        sight.closestPointToPoint(playerPos, true, nearest);
        if (nearest.distanceTo(playerPos) < 0.35 + width / 2) {
          badge.position.y = Math.max(badge.position.y, playerPos.y + 1.6 + height / 2);
        }
      }
    }
  }

  let topLayer = -1;
  let celebrate = null;
  function build(record = null) {
    const sig = JSON.stringify([...things].map(([k, t]) => [k, t.place, t.restockAt, [...t.blocks]]));
    if (sig === signature) return false;
    signature = sig;
    for (const m of meshes) { group.remove(m); m.dispose(); if (m.userData.ownGeometry) m.geometry.dispose(); }
    meshes = [];
    colliders.length = 0;
    for (const [slug, badge] of badges) {
      const shop = things.get(id({ shop: slug }));
      if (shop?.restockAt && !shop.blocks.size) continue;
      waiting.remove(badge);
      badge.material.map.dispose();
      badge.material.dispose();
      badges.delete(slug);
    }
    drawPads(things.values(), group, meshes, colliders);
    topLayer = -1;
    const plain = [];
    const lit = [];
    const logo = [];
    const spots = [];
    const sideSlugs = new Set([...things.values()].filter(t => t.kind === 'side').map(t => t.slug));
    for (const t of things.values()) {
      if (!t.place) continue;
      const half = t.kind === 'side' ? SIDE.half : t.kind === 'lot' ? LOT_GRID.half : t.kind === 'shop' ? SHOP_GRID.half : PILE_GRID.half;
      lot.position.set(t.place.x, t.kind === 'side' ? SIDE.y : t.kind === 'shop' ? SHOP_GRID.y : 0, t.place.z);
      lot.rotation.set(0, t.place.yaw || 0, 0);
      lot.updateMatrix();
      for (const [k, c] of t.blocks) {
        const [x, y, z] = k.split(',').map(Number);
        dummy.position.set(-half + BLOCK / 2 + x * BLOCK, BLOCK / 2 + y * BLOCK, -(t.kind === 'side' ? SIDE.halfDepth : half) + BLOCK / 2 + z * BLOCK);
        dummy.updateMatrix();
        const matrix = new THREE.Matrix4().multiplyMatrices(lot.matrix, dummy.matrix);
        if (t.kind === 'lot') {
          topLayer = Math.max(topLayer, y);
          if (record && record.at.lot === t.at.lot && record.x === x && record.y === y && record.z === z) {
            celebrate?.(new THREE.Vector3().setFromMatrixPosition(matrix));
          }
        }
        (isLogo(c) ? logo : c === 'Y' ? lit : plain).push({ matrix, c, cell: { at: t.at, x, y, z, c } });
      }
      if (t.restockAt && !t.blocks.size) {
        let badge = badges.get(t.at.shop);
        if (!badge) {
          badge = new THREE.Sprite(respawnMaterial());
          badge.visible = false;
          badge.raycast = () => {}; // the empty spot can still take its logo back
          badges.set(t.at.shop, badge);
          waiting.add(badge);
        }
        badge.position.copy(lot.position);
        badge.userData.onPad = sideSlugs.has(t.at.shop);
        badge.userData.due = Date.parse(t.restockAt);
      }
      if (t.kind === 'shop') spots.push({ matrix: lot.matrix.clone(), slug: t.at.shop });
    }
    const make = (items, material, name, tint) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      mesh.name = name;
      // a body steps up onto one block (js/player.js); a ray that hits one
      // says which (cellAt)
      mesh.userData.step = BLOCK;
      mesh.userData.cells = items.map((it) => it.cell);
      items.forEach((it, i) => {
        mesh.setMatrixAt(i, it.matrix);
        if (tint) mesh.setColorAt(i, colours[it.c] || colours.G);
      });
      mesh.computeBoundingSphere();
      group.add(mesh);
      colliders.push(mesh);
      meshes.push(mesh);
    };
    make(plain, matte, 'shared_lot_blocks', true);
    make(lit, lamp, 'shared_lot_lamps', false);
    // every logo block, each reading its shop's tile
    if (logo.length && logos) {
      const mesh = new THREE.InstancedMesh(logos.geometryFor(logo.map((it) => slugOf(it.c)), BLOCK), logos.material, logo.length);
      mesh.name = 'logo_blocks';
      mesh.userData.step = BLOCK;
      mesh.userData.ownGeometry = true;
      mesh.userData.cells = logo.map((it) => it.cell);
      logo.forEach((it, i) => mesh.setMatrixAt(i, it.matrix));
      mesh.computeBoundingSphere();
      group.add(mesh);
      colliders.push(mesh);
      meshes.push(mesh);
    }
    // every shop's spot: a faint square of its colour on the pavement
    if (spots.length && logos) {
      const mesh = new THREE.InstancedMesh(spotGeometry, spotMaterial, spots.length);
      mesh.name = 'logo_spots';
      spots.forEach((sp, i) => { mesh.setMatrixAt(i, sp.matrix); mesh.setColorAt(i, spotColour.set(logos.hex(sp.slug))); });
      mesh.computeBoundingSphere();
      mesh.raycast = () => {};   // a mark on the ground, not a thing
      group.add(mesh);
      meshes.push(mesh);
    }
    return true;
  }

  // Everything as it stands, from the presence server ({lots, piles}) or the
  // city's API ([{lot, x, z, yaw, blocks}]).
  function set(snapshot) {
    heardLive = true;
    things.clear();
    for (const l of snapshot.sides || []) {
      const at = { lot: l.n };
      things.set(id(at), { kind: 'side', at, slug: l.slug, name: l.name, place: l.place,
        blocks: new Map(l.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    for (const l of snapshot.lots || []) {
      const at = { lot: l.n };
      things.set(id(at), { kind: 'lot', at, place: l.place, blocks: new Map(l.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    for (const p of snapshot.piles || []) {
      const at = { pile: p.id };
      things.set(id(at), { kind: 'pile', at, name: p.name, place: { x: p.x, z: p.z, yaw: p.yaw || 0 }, blocks: new Map(p.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    for (const sh of snapshot.shops || []) {
      if (sh.x == null || sh.z == null) continue;
      const at = { shop: sh.slug };
      things.set(id(at), { kind: 'shop', at, name: sh.name, restockAt: sh.restock_at || null,
        place: { x: sh.x, z: sh.z, yaw: sh.yaw || 0 }, blocks: new Map(sh.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    heard(snapshot);
    if (build()) changed?.(colliders);
  }
  function setFromApi(lots) {
    if (heardLive) return false;
    things.clear();
    for (const l of lots) {
      if (l.x == null || !Array.isArray(l.blocks)) continue;
      const at = { lot: l.lot };
      things.set(id(at), { kind: 'lot', at, place: { x: l.x, z: l.z, yaw: l.yaw || 0 }, blocks: new Map(l.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    return build();
  }
  // Blocks picked up (c null) or put down, anywhere.
  function apply(changes, record = null) {
    for (const ch of changes || []) {
      const t = things.get(id(ch.at));
      if (!t) continue;
      const k = `${ch.x},${ch.y},${ch.z}`;
      if (ch.c) t.blocks.set(k, ch.c); else t.blocks.delete(k);
      // Another placement of the same logo never restarts an existing wait.
      if ((t.kind === 'lot' || t.kind === 'side') && isLogo(ch.c)) {
        const shop = things.get(id({ shop: slugOf(ch.c) }));
        if (shop && !shop.blocks.size) {
          shop.restockAt = ch.restock_at || shop.restockAt || new Date(Date.now() + RESTOCK_MS).toISOString();
        }
      } else if (t.kind === 'shop' && ch.c) {
        t.restockAt = null;
      }
    }
    if (build(record)) changed?.(colliders);
  }
  if (live) {
    live.on('blocks', set);
    live.on('block', (m) => {
      // The server sends one placement per act and omits unchanged rankings.
      // Compare against the preceding world, before updating either list.
      const record = m.by && m.changes.find(ch => {
        if (!ch.c || !Number.isInteger(ch.at.lot)) return false;
        if (ch.y > topLayer) return true;
        const slug = slugOf(ch.c);
        return slug && ((m.highest?.[0]?.slug === slug && highest?.[0]?.slug !== slug) ||
          (m.most?.[0]?.slug === slug && most?.[0]?.slug !== slug));
      });
      apply(m.changes, record);
      heard(m);
    });
  }

  // The first read waits at most this long: a slow answer means a city with
  // bare lots for a while, never a city that does not load.
  const ready = fetchLots(2500).then((lots) => { setFromApi(lots); return colliders; });

  return {
    group,
    colliders,
    // Subscribe after initial snapshots and queued changes have been applied.
    onRecord(fn) { celebrate = fn; },
    ready,
    updateRespawns,
    set,
    apply,
    // The highest logo blocks on the lots, each shop once: [{slug, name, lot,
    // x, y, z, m, since}], or null until the server has said (an older server
    // never does, and with no server there are no logo blocks to list);
    // `onHighest(fn)` hears it once it is known and at each change, until the
    // function it returns is called.
    get highest() { return highest; },
    onHighest(fn) { onHighest.add(fn); if (highest) fn(highest); return () => onHighest.delete(fn); },
    get farthest() { return farthest; },
    onFarthest(fn) { onFarthest.add(fn); if (farthest) fn(farthest); return () => onFarthest.delete(fn); },
    // The shops with the most logo blocks on the lots, each shop once:
    // [{slug, name, count, lots, since}], or null until the server has said;
    // `onMost(fn)` as `onHighest`.
    get most() { return most; },
    onMost(fn) { onMost.add(fn); if (most) fn(most); return () => onMost.delete(fn); },
    // The weekly building challenge: {starts, ends, standings, winners}, or
    // null until the server has said; `onChallenge(fn)` as `onHighest`.
    get challenge() { return challenge; },
    onChallenge(fn) { onChallenge.add(fn); if (challenge) fn(challenge); return () => onChallenge.delete(fn); },
    // The lots, piles and shops' spots: [{kind, at, name?, place, blocks}].
    get things() { return [...things.values()]; },
    thing: (at) => things.get(id(at)) || null,
    has: (at, x, y, z) => !!things.get(id(at))?.blocks.has(`${x},${y},${z}`),
    colourAt: (at, x, y, z) => things.get(id(at))?.blocks.get(`${x},${y},${z}`) || null,
    // The lot or pile and the grid cell of the block a ray hit, or null.
    cellAt(hit) {
      const cells = hit?.object?.userData?.cells;
      return cells && hit.instanceId != null ? cells[hit.instanceId] || null : null;
    },
    // `onChange` gets the new colliders whenever a block is picked up or put
    // down, so the body stops at (and climbs) what stands now. Without a
    // presence server the API is asked every few minutes.
    watch(onChange) {
      changed = onChange;
      setInterval(async () => {
        if (document.hidden || heardLive) return;
        if (setFromApi(await fetchLots(8000))) onChange(colliders);
      }, REFRESH_MS);
    },
  };
}
