import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allLamps } from '../public/js/city-map.mjs';
import { SIDE, sideLayout, PILES } from '../public/js/build-spaces.mjs';
import { createBuilding, cellCentre, RESTOCK_MS } from '../server/blocks.mjs';
import manifest from '../public/plots/index.json' with { type: 'json' };
import plat from '../public/city/lots.json' with { type: 'json' };
import map from '../public/city/map.json' with { type: 'json' };

// The map currently has cardinal roads. Include the pickup apron in each test.
const boxes = [];
function reserve(id, x, z, w, d, yaw = 0) {
  if (Math.abs(Math.sin(yaw)) > 0.5) [w, d] = [d, w];
  for (const b of boxes) {
    assert(Math.abs(b.x - x) >= w + b.w - 1e-6 || Math.abs(b.z - z) >= d + b.d - 1e-6, id + ' overlaps ' + b.id);
  }
  boxes.push({ id, x, z, w, d });
}
for (const l of Object.values(plat.lots)) reserve(l.id, l.x, l.z, 5, 5);
const lamps = allLamps(map);
const start = boxes.length;
for (const l of Object.values(plat.lots)) {
  const {pad, pickup} = sideLayout(l);
  reserve('side/' + l.id, pad.x + Math.sin(pad.yaw) * 0.5, pad.z + Math.cos(pad.yaw) * 0.5, SIDE.half, 2.5, pad.yaw);
  assert(!lamps.some(p => Math.hypot(p.x - pickup.x, p.z - pickup.z) < 1), l.id + ' pickup behind lamp');
  assert(Math.abs(Math.hypot(pickup.x - pad.x, pickup.z - pad.z) - 2.5) < 1e-6);
}
for (const p of PILES) reserve(p.id, p.x, p.z, 1.8, 1.8);
for (const r of map.roads) for (let i = 1; i < r.nodes.length; i++) {
  const [x, z] = map.nodes[r.nodes[i - 1]], [u, v] = map.nodes[r.nodes[i]];
  const half = r.width / 2 + r.pavement;
  for (const b of boxes.slice(start)) {
    assert(Math.abs(b.x - (x + u) / 2) >= (Math.abs(x - u) / 2 || half) + b.w - 1e-6 ||
      Math.abs(b.z - (z + v) / 2) >= (Math.abs(z - v) / 2 || half) + b.d - 1e-6, b.id + ' overlaps ' + r.name);
  }
}
console.log(start, 'spaces and', PILES.length, 'supplies clear of roads and plots');
let now = Date.now();
const dir = mkdtempSync(join(tmpdir(), 'build-spaces-'));
function startServer() {
  const game = createBuilding({dir, now: () => now, log() {}});
  game.setPlaces(manifest.lots);
  return game;
}
let game = startServer();
try {
  const { sides, shops } = game.snapshot();
  assert.equal(sides.length, manifest.lots.length);
  const [a,b] = sides;
  const user = {id:'a', placed:true};
  function act(method, target, x, y, z) {
    now += 500;
    const at = target.n ? {lot:target.n} : target.id ? {pile:target.id} : {shop:target.slug};
    user.p = cellCentre(target.n ? 'lot' : target.id ? 'pile' : 'shop', target.place || target, x,y,z);
    user.p[0] += 1;
    return game[method](user, {at,x,y,z}, [user]);
  }
  assert(act('take', shops.find(s => s.slug === a.slug), 0,0,0).ok);
  assert(!act('put', shops.find(s => s.slug === b.slug), 0,0,0).ok);
  assert.equal(user.hold, '@' + a.slug);
  for (const v of [[3,0,0],[0,0,8],[0,24,0],[0,0,-1]]) assert.match(act('put', a, ...v).why, /outside/);
  assert(act('put', b, 1,0,7).ok);
  assert.deepEqual(game.snapshot().sides.find(s => s.n === b.n).blocks, [[1,0,7,'@' + a.slug]]);
  assert(act('take', shops.find(s => s.slug === b.slug), 0,0,0).ok);
  assert(act('put', b, 2,0,7).ok);
  const home = shops.find(s => s.slug === a.slug);
  const [wx, , wz] = cellCentre('lot', b.place, 1,0,7);
  const leaders = game.farthest();
  assert.deepEqual(leaders.map(e => e.slug), [a.slug, b.slug]);
  assert.equal(leaders[0].m, +Math.hypot(wx - home.x, wz - home.z).toFixed(3));
  assert.equal(leaders[1].m, 0.901);
  assert.deepEqual(game.highest(), []);
  assert.deepEqual(game.most(), []);
  assert.deepEqual(game.challenge().standings, []);
  assert(act('take', PILES.at(-1), 0,0,0).ok);
  assert(act('put', b, 1,1,7).ok);
  game.flush(); game.stop();
  game = startServer();
  assert.deepEqual(game.farthest(), leaders);
  const saved = game.snapshot().sides.find(s => s.n === b.n).blocks;
  assert.equal(saved.length, 3);
  assert.deepEqual(saved.filter(c => c[1] === 0).map(c => c[3]).sort(), ['@' + a.slug, '@' + b.slug].sort());
  now += RESTOCK_MS;
  assert(game.restock().some(c => c.at.shop === a.slug));
  // Stacking at the same x/z cannot boost distance. Equal distances
  // favour the first placement, and a shop only occupies one place.
  assert(act('take', home, 0,0,0).ok);
  assert(act('put', b, 1,2,7).ok);
  assert.deepEqual(game.farthest(), leaders);
  assert(act('take', b, 1,2,7).ok);
  assert(act('put', a, 1,0,7).ok);
  user.id = 'b';
  assert(act('take', b, 1,1,7).ok);
  assert(act('put', PILES.at(-1), 0,0,0).ok);
  assert(act('take', b, 1,0,7).ok);
  assert.equal(user.hold, '@' + a.slug);
  assert.deepEqual(game.farthest().map(e => [e.slug, e.m]), [[b.slug, 0.901], [a.slug, 0.75]]);
  assert(act('put', home, 0,0,0).ok);
  for (const side of sides.slice(2, 6)) {
    assert(act('take', shops.find(s => s.slug === side.slug), 0,0,0).ok);
    assert(act('put', side, 1,0,0).ok);
  }
  assert.deepEqual(game.farthest().map(e => e.slug), sides.slice(2, 5).map(s => s.slug));
  console.log('Passed placement, limits, mixed logos, rankings, restart, restock and public editing');
} finally { game.stop(); rmSync(dir, {recursive:true}); }
