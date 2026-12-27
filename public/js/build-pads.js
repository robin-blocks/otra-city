import * as THREE from 'three';
import { SIDE } from './build-spaces.mjs';

// The slab continues the pavement one metre past the last buildable row.
// Draw the entire grid into one texture shared by every address.
export function createPads() {
  const canvas = document.createElement('canvas');
  canvas.width = SIDE.w * 64;
  canvas.height = (SIDE.d + 2) * 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#414855';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < SIDE.w; i++) for (let j = 0; j < SIDE.d; j++) {
    ctx.fillStyle = '#73978f';
    ctx.fillRect(i * 64, j * 64, 64, 64);
    ctx.fillStyle = '#344853';
    ctx.fillRect(i * 64 + 1, j * 64 + 1, 62, 62);
  }
  ctx.strokeStyle = '#78ffdc';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, canvas.width - 6, SIDE.d * 64 - 6);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const slab = new THREE.BoxGeometry(1.5, SIDE.y, 5).translate(0, SIDE.y / 2, 0.5);
  // Only the upper face uses the grid. Sample the dark pickup apron elsewhere.
  const uv = slab.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (slab.attributes.normal.getY(i) < 1) uv.setXY(i, 0.5, 0.1);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const beacon = new THREE.BoxGeometry(0.58, 0.58, 0.58);
  const amber = new THREE.MeshStandardMaterial({ color: 0xffbc55, emissive: 0xff9e24, emissiveIntensity: 1.2 });
  const base = new THREE.BoxGeometry(3.6, 0.12, 3.6);
  const paving = new THREE.MeshBasicMaterial({ color: 0x464759 });
  const matrix = new THREE.Matrix4();
  return function draw(things, group, meshes, colliders) {
    const sides = [], piles = [];
    for (const t of things) {
      if (t.kind === 'side') sides.push(t.place);
      if (t.kind === 'pile') piles.push(t.place);
    }
    function batch(name, geometry, mat, places, y, turn = 0) {
      if (!places.length) return;
      const mesh = new THREE.InstancedMesh(geometry, mat, places.length);
      mesh.name = name;
      places.forEach((p, i) => mesh.setMatrixAt(i, matrix.makeRotationY(p.yaw + turn).setPosition(p.x, y, p.z)));
      group.add(mesh);
      meshes.push(mesh);
      if (name === 'building_pads') colliders.push(mesh);
      else mesh.raycast = () => {};
    }
    batch('building_pads', slab, material, sides, 0);
    batch('supply_cubes', beacon, amber, piles, 2.8, Math.PI / 4);
    batch('pile_paving', base, paving, piles, -0.05);
  };
}
