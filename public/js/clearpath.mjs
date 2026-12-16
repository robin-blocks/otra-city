// The shortest clear way to a spot you pointed at (docs/agent-presence/design.md:
// "the body walks there by the shortest clear path").
//
// A click on the ground used to walk in a straight line and give up at the
// first thing in the way. Walk test 3 (docs/agent-presence/walk-test-3.md) lost
// about a dozen moves at one shop corner, where an info board's post and a
// blade sign's pole stand closer to the shopfront than a body is wide: a person
// with keys steps round them on the kerb side; a click walk pressed into them
// and stopped.
//
// So a walk plans first, on a grid of the ground round the start and the spot:
// a cell is shut if anything solid at body height comes within `inflate` of its
// centre, which is the body's half-width plus half a cell's diagonal, so a way
// through open cells keeps the whole body clear. The page fills the grid from
// the colliders' own triangles (js/player.js), so a door recess or the gap
// between two posts is as open as it really is; this module only knows
// triangles and cells, which keeps it testable without a scene.
//
// Pure: no three.js, no DOM.

export const CELL = 0.2;       // metres a side
export const MARGIN = 6;       // room round the start and the spot to find a way in
const SNAP_START = 1.5;        // how far a start inside the shut zone may step out
const SNAP_GOAL = 1.0;         // how far a spot by a wall may move to stand clear

// An empty grid covering the start, the spot and `margin` round both.
export function planGrid(ax, az, bx, bz, { margin = MARGIN, cell = CELL } = {}) {
  const minX = Math.min(ax, bx) - margin;
  const minZ = Math.min(az, bz) - margin;
  const w = Math.ceil((Math.max(ax, bx) + margin - minX) / cell) + 1;
  const h = Math.ceil((Math.max(az, bz) + margin - minZ) / cell) + 1;
  // 0 not yet asked, 1 shut, 2 open (and inside the walkable world)
  return { minX, minZ, maxX: minX + (w - 1) * cell, maxZ: minZ + (h - 1) * cell, cell, w, h, cells: new Uint8Array(w * h) };
}

const cx = (g, i) => g.minX + i * g.cell;
const cz = (g, j) => g.minZ + j * g.cell;

// Squared distance from (px, pz) to the segment a-b.
function segD2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L = dx * dx + dz * dz;
  let t = L > 0 ? ((px - ax) * dx + (pz - az) * dz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

// Shut every cell whose centre is within `r` of a triangle's footprint on the
// ground. A wall's triangles stand on edge and their footprint is a line;
// that is the common case, and it costs a strip of cells.
export function blockTriangle(g, ax, az, bx, bz, qx, qz, r) {
  const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, qx) - r - g.minX) / g.cell));
  const i1 = Math.min(g.w - 1, Math.floor((Math.max(ax, bx, qx) + r - g.minX) / g.cell));
  const j0 = Math.max(0, Math.ceil((Math.min(az, bz, qz) - r - g.minZ) / g.cell));
  const j1 = Math.min(g.h - 1, Math.floor((Math.max(az, bz, qz) + r - g.minZ) / g.cell));
  if (i0 > i1 || j0 > j1) return;
  const r2 = r * r;
  const area = (bx - ax) * (qz - az) - (bz - az) * (qx - ax);
  for (let j = j0; j <= j1; j++) {
    const pz = cz(g, j);
    for (let i = i0; i <= i1; i++) {
      const k = j * g.w + i;
      if (g.cells[k] === 1) continue;
      const px = cx(g, i);
      let inside = false;
      if (area !== 0) {
        const s1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
        const s2 = (qx - bx) * (pz - bz) - (qz - bz) * (px - bx);
        const s3 = (ax - qx) * (pz - qz) - (az - qz) * (px - qx);
        inside = area > 0 ? s1 >= 0 && s2 >= 0 && s3 >= 0 : s1 <= 0 && s2 <= 0 && s3 <= 0;
      }
      if (inside
        || segD2(px, pz, ax, az, bx, bz) <= r2
        || segD2(px, pz, bx, bz, qx, qz) <= r2
        || segD2(px, pz, qx, qz, ax, az) <= r2) g.cells[k] = 1;
    }
  }
}

// Is cell (i, j) open? Cells the triangles left alone are asked of the
// walkable world once, when a search first reaches them.
function open(g, i, j, free) {
  if (i < 0 || j < 0 || i >= g.w || j >= g.h) return false;
  const k = j * g.w + i;
  const s = g.cells[k];
  if (s === 0) {
    const ok = !free || free(cx(g, i), cz(g, j));
    g.cells[k] = ok ? 2 : 1;
    return ok;
  }
  return s === 2;
}

// The open cell nearest (x, z), no further than `within`, or null.
function nearestOpen(g, x, z, within, free) {
  const fi = (x - g.minX) / g.cell, fj = (z - g.minZ) / g.cell;
  const ri = Math.round(fi), rj = Math.round(fj);
  if (open(g, ri, rj, free)) return [ri, rj];
  const n = Math.ceil(within / g.cell);
  let best = null, bd = Infinity;
  for (let dj = -n; dj <= n; dj++) {
    for (let di = -n; di <= n; di++) {
      const i = ri + di, j = rj + dj;
      const d = Math.hypot(cx(g, i) - x, cz(g, j) - z);
      if (d <= within && d < bd && open(g, i, j, free)) { bd = d; best = [i, j]; }
    }
  }
  return best;
}

// Does the straight line a-b cross only open cells? Walks every cell the
// line touches (a supercover), so it never slips between two diagonal ones.
export function clearLine(g, ax, az, bx, bz, free) {
  let i = Math.round((ax - g.minX) / g.cell), j = Math.round((az - g.minZ) / g.cell);
  const ti = Math.round((bx - g.minX) / g.cell), tj = Math.round((bz - g.minZ) / g.cell);
  const di = Math.abs(ti - i), dj = Math.abs(tj - j);
  const si = ti > i ? 1 : -1, sj = tj > j ? 1 : -1;
  let err = di - dj;
  for (let n = 1 + di + dj; n > 0; n--) {
    if (!open(g, i, j, free)) return false;
    if (err > 0) { i += si; err -= 2 * dj; }
    else if (err < 0) { j += sj; err += 2 * di; }
    else if (n > 1) {
      // exactly through a corner: the two cells beside it must be open too
      if (!open(g, i + si, j, free) || !open(g, i, j + sj, free)) return false;
      i += si; j += sj; err += 2 * (di - dj); n--;
    }
  }
  return true;
}

// A binary heap of cell keys by priority.
class Heap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pri) {
    const { k, p } = this;
    let n = k.length;
    k.push(key); p.push(pri);
    while (n > 0) {
      const up = (n - 1) >> 1;
      if (p[up] <= pri) break;
      k[n] = k[up]; p[n] = p[up]; n = up;
    }
    k[n] = key; p[n] = pri;
  }
  pop() {
    const { k, p } = this;
    const top = k[0];
    const lk = k.pop(), lp = p.pop();
    if (k.length) {
      let n = 0;
      for (;;) {
        const a = 2 * n + 1, b = a + 1;
        let m = n, mp = lp;
        if (a < k.length && p[a] < mp) { m = a; mp = p[a]; }
        if (b < k.length && p[b] < mp) { m = b; mp = p[b]; }
        if (m === n) break;
        k[n] = k[m]; p[n] = p[m]; n = m;
      }
      k[n] = lk; p[n] = lp;
    }
    return top;
  }
}

// The way from (sx, sz) to (gx, gz) through open cells: a list of points to
// walk through, the last one the spot (moved to stand clear if it was by a
// wall), the start left out. A single point means the straight line is clear.
// Null if there is no way inside the grid, or the start or the spot is too
// deep in the shut zone to step out of.
//
// `free(x, z)` is the walkable world (a fence the body may not cross).
export function findWay(g, sx, sz, gx, gz, { free = null } = {}) {
  const s = nearestOpen(g, sx, sz, SNAP_START, free);
  const t = nearestOpen(g, gx, gz, SNAP_GOAL, free);
  if (!s || !t) return null;
  const goalOpen = s && Math.round((gx - g.minX) / g.cell) === t[0] && Math.round((gz - g.minZ) / g.cell) === t[1];
  const end = goalOpen ? { x: gx, z: gz } : { x: cx(g, t[0]), z: cz(g, t[1]) };
  const startOpen = Math.round((sx - g.minX) / g.cell) === s[0] && Math.round((sz - g.minZ) / g.cell) === s[1];
  // already clear all the way
  if (startOpen && clearLine(g, sx, sz, end.x, end.z, free)) return [end];

  const W = g.w, N = W * g.h;
  const start = s[1] * W + s[0], goal = t[1] * W + t[0];
  const cost = new Float32Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const D = Math.SQRT2;
  const hx = (k) => {
    const di = Math.abs((k % W) - t[0]), dj = Math.abs(((k / W) | 0) - t[1]);
    return (Math.max(di, dj) + (D - 1) * Math.min(di, dj));
  };
  const heap = new Heap();
  cost[start] = 0;
  heap.push(start, hx(start));
  let found = false;
  while (heap.size) {
    const k = heap.pop();
    if (done[k]) continue;
    if (k === goal) { found = true; break; }
    done[k] = 1;
    const i = k % W, j = (k / W) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (!open(g, ni, nj, free)) continue;
        // no cutting a corner past a shut cell
        if (di && dj && (!open(g, i + di, j, free) || !open(g, i, j + dj, free))) continue;
        const nk = nj * W + ni;
        if (done[nk]) continue;
        const c = cost[k] + (di && dj ? D : 1);
        if (c < cost[nk]) { cost[nk] = c; from[nk] = k; heap.push(nk, c + hx(nk)); }
      }
    }
  }
  if (!found) return null;

  // the cells, start to spot
  const cellsOnWay = [];
  for (let k = goal; k !== -1; k = from[k]) cellsOnWay.push({ x: cx(g, k % W), z: cz(g, (k / W) | 0) });
  cellsOnWay.reverse();
  cellsOnWay[cellsOnWay.length - 1] = end;

  // Pull the string: from each corner, go straight to the furthest point
  // still in clear sight, so the way is a few straight legs, not a staircase.
  const way = [];
  let from0 = startOpen ? { x: sx, z: sz } : cellsOnWay[0];
  if (!startOpen) way.push(cellsOnWay[0]);
  let a = 0;
  while (a < cellsOnWay.length - 1) {
    let b = cellsOnWay.length - 1;
    while (b > a + 1 && !clearLine(g, from0.x, from0.z, cellsOnWay[b].x, cellsOnWay[b].z, free)) b--;
    way.push(cellsOnWay[b]);
    from0 = cellsOnWay[b];
    a = b;
  }
  return way;
}

// How long a way is from (sx, sz), in metres.
export function wayLength(sx, sz, way) {
  let L = 0, x = sx, z = sz;
  for (const p of way) { L += Math.hypot(p.x - x, p.z - z); x = p.x; z = p.z; }
  return L;
}
