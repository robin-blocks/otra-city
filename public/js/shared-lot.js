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
// The grid is x 0-19 left to right as seen from the street, y 0-23 up, z 0-19
// from the back of the lot to the street edge; a plot's street side is +z in
// its own frame, so grid (x, y, z) sits at lot-local
// (-4.75 + x/2, 0.25 + y/2, -4.75 + z/2). A pile's grid is 6 x 3 x 6, a
// stepped heap, at pile-local (-1.25 + x/2, 0.25 + y/2, -1.25 + z/2).
import * as THREE from 'three';

const BLOCK = 0.5;
// the height is lib/shared-lot.mjs's H: change both together
export const LOT_GRID = { w: 20, h: 24, d: 20, half: 5 };
export const PILE_GRID = { w: 6, h: 3, d: 6, half: 1.5 };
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

export function createSharedLots(scene, { live = null } = {}) {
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
  const colliders = [];
  const colours = Object.fromEntries(Object.entries(HEX).map(([k, v]) => [k, new THREE.Color(v)]));
  const dummy = new THREE.Object3D();
  const lot = new THREE.Object3D();
  let meshes = [];
  let signature = '';
  // What stands where: lot number or pile id -> {kind, place, blocks}, where
  // place is {x, z, yaw} and blocks is a Map of "x,y,z" -> colour code.
  const things = new Map();
  const id = (at) => (at.lot != null ? `lot:${at.lot}` : `pile:${at.pile}`);
  let changed = null;     // the page's: new colliders after a change
  let heardLive = false;  // once the presence server has spoken, the API is not asked

  function build() {
    const sig = JSON.stringify([...things].map(([k, t]) => [k, t.place, [...t.blocks]]));
    if (sig === signature) return false;
    signature = sig;
    for (const m of meshes) { group.remove(m); m.dispose(); }
    meshes = [];
    colliders.length = 0;
    const plain = [];
    const lit = [];
    for (const t of things.values()) {
      if (!t.place) continue;
      const half = t.kind === 'lot' ? LOT_GRID.half : PILE_GRID.half;
      lot.position.set(t.place.x, 0, t.place.z);
      lot.rotation.set(0, t.place.yaw || 0, 0);
      lot.updateMatrix();
      for (const [k, c] of t.blocks) {
        const [x, y, z] = k.split(',').map(Number);
        dummy.position.set(-half + BLOCK / 2 + x * BLOCK, BLOCK / 2 + y * BLOCK, -half + BLOCK / 2 + z * BLOCK);
        dummy.updateMatrix();
        const matrix = new THREE.Matrix4().multiplyMatrices(lot.matrix, dummy.matrix);
        (c === 'Y' ? lit : plain).push({ matrix, c, cell: { at: t.at, x, y, z, c } });
      }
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
    return true;
  }

  // Everything as it stands, from the presence server ({lots, piles}) or the
  // city's API ([{lot, x, z, yaw, blocks}]).
  function set(snapshot) {
    heardLive = true;
    things.clear();
    for (const l of snapshot.lots || []) {
      const at = { lot: l.n };
      things.set(id(at), { kind: 'lot', at, place: l.place, blocks: new Map(l.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
    for (const p of snapshot.piles || []) {
      const at = { pile: p.id };
      things.set(id(at), { kind: 'pile', at, name: p.name, place: { x: p.x, z: p.z, yaw: p.yaw || 0 }, blocks: new Map(p.blocks.map(([x, y, z, c]) => [`${x},${y},${z}`, c])) });
    }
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
  function apply(changes) {
    for (const ch of changes || []) {
      const t = things.get(id(ch.at));
      if (!t) continue;
      const k = `${ch.x},${ch.y},${ch.z}`;
      if (ch.c) t.blocks.set(k, ch.c); else t.blocks.delete(k);
    }
    if (build()) changed?.(colliders);
  }
  if (live) {
    live.on('blocks', set);
    live.on('block', (m) => apply(m.changes));
  }

  // The first read waits at most this long: a slow answer means a city with
  // bare lots for a while, never a city that does not load.
  const ready = fetchLots(2500).then((lots) => { setFromApi(lots); return colliders; });

  return {
    group,
    colliders,
    ready,
    set,
    apply,
    // The lots and piles: [{kind, at, name?, place, blocks}].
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
