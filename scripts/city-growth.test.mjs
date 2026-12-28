import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCandidate, compactness, judge, nextPhase, plan, settings } from '../lib/city-growth.mjs';
import { buildSpaceCollision } from '../lib/build-space-geometry.mjs';
import { platLots } from '../public/js/city-map.mjs';

// Reduced, permanent regression for #366. Continuing the street releases its
// old end reserve, placing 12 Data Science Drive on shared pile 10.
const base = {
  nodes: { start: [-234, 0], end: [-234, -84] },
  roads: [{ id: 'data-science', name: 'Data Science Drive', categories: ['other'], kind: 'street',
    nodes: ['start', 'end'], width: 8, pavement: 2.5, lamps_every: 12,
    lots: { sides: ['left', 'right'], from_m: 16, stop_m: 10 } }],
  roundabouts: [{ id: 'start', at: 'start', island_r: 3, outer_r: 8, pavement: 2.5, lamps: 4 }],
  bays: [], aprons: [],
};
const need = { categories: ['other'], roads: ['data-science'], free: 0 };

test('reject the shared pile collision before proposing a road and find a safe alternative', () => {
  const plat = platLots(base);
  assert.equal(buildSpaceCollision(base, plat), null);
  const candidate = { kind: 'extend', road: 'data-science', anchor: 'end', dir: 'on', to: [-234, -144], L: 60 };
  const bad = applyCandidate(base, need, candidate, { name: 'Data Science Drive', from_m: 4 });
  assert.match(buildSpaceCollision(bad.map, platLots(bad.map)), /pile-10 overlaps data-science-12/);
  const rejected = judge(base, bad, bad.roadId, candidate, [], settings(base));
  assert.equal(rejected.ok, false);
  assert.match(rejected.why, /pile-10 overlaps data-science-12/);
  const result = plan(base, need);
  assert(result.best);
  assert(result.rejected.some(r => /pile-10 overlaps/.test(r.why)));
  for (const option of result.options) assert.equal(buildSpaceCollision(option.map, platLots(option.map)), null);
  const after = platLots(result.best.map);
  for (const [id, lot] of Object.entries(plat.lots)) assert.deepEqual(after.lots[id], lot);
  assert(result.best.gained.length >= settings(base).min_lots);
});

test('prefer infill over outward growth for equal capacity', () => {
  const map = { nodes: { a: [0, 0], b: [100, 100] } };
  const plat = { lots: { a: { x: 5, z: 5 }, b: { x: 95, z: 95 } } };
  const inside = compactness(map, plat, { nodes: { ...map.nodes, c: [45, 60] } }, [{ x: 45, z: 55 }, { x: 60, z: 55 }]);
  const outside = compactness(map, plat, { nodes: { ...map.nodes, c: [150, 100] } }, [{ x: 125, z: 95 }, { x: 140, z: 95 }]);
  assert.equal(inside.footprint, 0);
  assert(outside.footprint > inside.footprint);
  const result = plan(base, need);
  const b = result.best;
  const target = settings(base).target_lots;
  const peers = result.options.filter(o => o.blocks === b.blocks && Math.min(o.gained.length, target) === Math.min(b.gained.length, target));
  assert.equal(b.footprint, Math.min(...peers.map(o => o.footprint)));
});

// The ten-round simulation may deliberately choose only infill now. Exercise
// extension frontage directly, so we do not lose the continuation invariant.
test('a safe continuation keeps both rows one pitch apart across the joint', () => {
  const m = structuredClone(base);
  m.nodes.start[0] = m.nodes.end[0] = 500;
  const plat = platLots(m);
  const r = m.roads[0];
  const c = { kind: 'extend', road: r.id, anchor: 'end', dir: 'on', to: [500, -144], L: 60 };
  const built = applyCandidate(m, need, c, { name: r.name, from_m: nextPhase(m, r, 0) });
  const result = judge(m, built, r.id, c, [], settings(m));
  assert.equal(result.ok, true, result.why);
  const after = result.plat;
  for (const [id, l] of Object.entries(plat.lots)) assert.deepEqual(after.lots[id], l);
  for (const side of [-1, 1]) {
    const old = Object.values(plat.lots).filter(l => Math.sign(l.x - 500) === side);
    const added = result.gained.map(id => after.lots[id]).filter(l => Math.sign(l.x - 500) === side);
    assert(old.length && added.length);
    assert.equal(Math.min(...old.map(l => l.z)) - Math.max(...added.map(l => l.z)), 12);
  }
});
