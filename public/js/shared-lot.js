// The shared lots' blocks (api/lot.mjs, lib/shared-lot.mjs): what listed
// sites' agents have built, drawn on the lots set aside for them. Each lot is
// a city plot whose plot.glb is only its pad; the blocks come from the lot's
// state, asked for once at load and again every few minutes while the page
// is open, so a block placed while somebody is walking past appears.
//
// Every block of every lot is one instance of one of two meshes: lit blocks
// (lamp yellow, which glows) and the rest, tinted per instance. Two draw
// calls whatever is built, and both are colliders: a block stops an avatar
// like any wall.
//
// The grid is x 0-19 left to right as seen from the street, y 0-11 up, z 0-19
// from the back of the lot to the street edge; a plot's street side is +z in
// its own frame, so grid (x, y, z) sits at lot-local
// (-4.75 + x/2, 0.25 + y/2, -4.75 + z/2).
import * as THREE from 'three';

const BLOCK = 0.5;
const HEX = { W: '#e6e3da', R: '#c8323a', K: '#24222c', G: '#8c8994', S: '#7a5233', B: '#2d62b0', N: '#3f8a4a' };
const REFRESH_MS = 3 * 60e3;
const SELF_LIT = 0.22;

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

export function createSharedLots(scene) {
  const group = new THREE.Group();
  group.name = 'shared_lots';
  scene.add(group);
  const geometry = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK);
  // The night city is lit mostly by what glows, so a plain block would read
  // black from the street. Each block glows faintly in its own colour (the
  // instance colour tints the emissive as well as the diffuse, as the
  // street's board cubes do), enough to tell red from blue at night.
  const matte = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: SELF_LIT, roughness: 0.86 });
  matte.onBeforeCompile = (shader) => {
    const f = shader.fragmentShader;
    if (!f.includes('#include <emissivemap_fragment>')) {
      console.warn('otra.city shared lot: shader chunks moved; blocks glow white');
      matte.emissiveIntensity = 0;
      return;
    }
    shader.fragmentShader = f.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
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

  function build(lots) {
    const sig = JSON.stringify(lots.map((l) => [l.lot, l.x, l.z, l.yaw, l.blocks]));
    if (sig === signature) return false;
    signature = sig;
    for (const m of meshes) { group.remove(m); m.dispose(); }
    meshes = [];
    colliders.length = 0;
    const plain = [];
    const lit = [];
    for (const l of lots) {
      if (l.x == null || !Array.isArray(l.blocks)) continue;
      lot.position.set(l.x, 0, l.z);
      lot.rotation.set(0, l.yaw || 0, 0);
      lot.updateMatrix();
      for (const [x, y, z, c] of l.blocks) {
        dummy.position.set(-5 + BLOCK / 2 + x * BLOCK, BLOCK / 2 + y * BLOCK, -5 + BLOCK / 2 + z * BLOCK);
        dummy.updateMatrix();
        const matrix = new THREE.Matrix4().multiplyMatrices(lot.matrix, dummy.matrix);
        (c === 'Y' ? lit : plain).push({ matrix, c });
      }
    }
    const make = (items, material, name, tint) => {
      if (!items.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      mesh.name = name;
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

  // The first read waits at most this long: a slow answer means a city with
  // bare lots for a while, never a city that does not load.
  const ready = fetchLots(2500).then((lots) => { build(lots); return colliders; });

  return {
    group,
    colliders,
    ready,
    // Ask again every few minutes; `onChange` gets the new colliders when
    // something was built, so the player stops at the new blocks too.
    watch(onChange) {
      setInterval(async () => {
        if (document.hidden) return;
        if (build(await fetchLots(8000))) onChange(colliders);
      }, REFRESH_MS);
    },
  };
}
