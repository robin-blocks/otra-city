// Shared by presence, both maps and the street. Local +z faces the street.
export const SIDE = { w: 3, d: 8, h: 24, half: 0.75, halfDepth: 2, y: 0.3 };
export const sideCellOk = (x, y, z) => [x, y, z].every(Number.isInteger) &&
  x >= 0 && x < SIDE.w && y >= 0 && y < SIDE.h && z >= 0 && z < SIDE.d;

export function sideLayout(l) {
  const yaw = l.yaw || 0;
  const dx = (l.lot || l.id) === 'central-plaza-11' ? 6 : -6;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (dz) => ({ x: l.x + dx * c + dz * s, z: l.z - dx * s + dz * c, yaw });
  return { pad: at(2), pickup: at(4.5) };
}

// Approach points face the nearest pavement, including vertical roads.
export const PILES = [
  ['1', 'Shared Lot 1', -57.5, 9, 0, -1],
  ['2', 'Shared Lot 2', -57.5, -9, 0, 1],
  ['3', 'Artificial Intelligence Street', -245, 121, 1, 0],
  ['4', 'Local Llama Lane', -60, -142, -1, 0],
  ['5', 'Cursor Close', -26, -55, 0, 1],
  ['6', 'Frontier Mews', -12, 55, 0, -1],
  ['7', 'AI Agents Alley', 151, 138, -1, 0],
  ['8', 'Midjourney Mile', 239, 56, 0, -1],
  ['9', 'Local Models Mews', 151, -136, -1, 0],
  // #366 extended Data Science Drive through the old pile. Keep its id and
  // blocks, but put its pickup in the open courtyard behind the northern row.
  ['10', 'Data Science Drive', -215, -20, 1, 0],
].map(([id, label, x, z, dx, dz]) => ({
  id: 'pile-' + id, name: 'the block pile by ' + label, x, z, yaw: 0, dx, dz,
}));
