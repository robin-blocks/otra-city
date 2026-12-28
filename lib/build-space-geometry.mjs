// Shared geometry gate for city growth and the full build-space check. The
// current map has cardinal roads. Include the pickup apron in each test.
import { allLamps, LOT_HALF } from '../public/js/city-map.mjs';
import { SIDE, sideLayout, PILES } from '../public/js/build-spaces.mjs';

export function buildSpaceCollision(map, plat, piles = PILES) {
  const boxes = [];
  function reserve(id, x, z, w, d, yaw = 0) {
    if (Math.abs(Math.sin(yaw)) > 0.5) [w, d] = [d, w];
    for (const b of boxes) {
      if (Math.abs(b.x - x) < w + b.w - 1e-6 && Math.abs(b.z - z) < d + b.d - 1e-6) return `${id} overlaps ${b.id}`;
    }
    boxes.push({ id, x, z, w, d });
    return null;
  }
  for (const l of Object.values(plat.lots)) {
    const hit = reserve(l.id, l.x, l.z, LOT_HALF, LOT_HALF);
    if (hit) return hit;
  }
  const lamps = allLamps(map);
  const start = boxes.length;
  for (const l of Object.values(plat.lots)) {
    const { pad, pickup } = sideLayout(l);
    const hit = reserve('side/' + l.id, pad.x + Math.sin(pad.yaw) * 0.5, pad.z + Math.cos(pad.yaw) * 0.5, SIDE.half, 2.5, pad.yaw);
    if (hit) return hit;
    if (lamps.some(p => Math.hypot(p.x - pickup.x, p.z - pickup.z) < 1)) return `${l.id} pickup behind lamp`;
  }
  for (const p of piles) {
    const hit = reserve(p.id, p.x, p.z, 1.8, 1.8);
    if (hit) return hit;
  }
  for (const r of map.roads) for (let i = 1; i < r.nodes.length; i++) {
    const [x, z] = map.nodes[r.nodes[i - 1]], [u, v] = map.nodes[r.nodes[i]];
    const half = r.width / 2 + r.pavement;
    for (const b of boxes.slice(start)) {
      if (Math.abs(b.x - (x + u) / 2) < (Math.abs(x - u) / 2 || half) + b.w - 1e-6 &&
          Math.abs(b.z - (z + v) / 2) < (Math.abs(z - v) / 2 || half) + b.d - 1e-6) return `${b.id} overlaps ${r.name}`;
    }
  }
  return null;
}
