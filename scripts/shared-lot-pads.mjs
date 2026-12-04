#!/usr/bin/env node
// The shared lots' plots: the city plot each lot stands on (lib/shared-lot.mjs
// LOTS), whose plot.glb is only the ground the blocks stand on. The blocks
// themselves are drawn by the client (public/js/shared-lot.js) from the lot's
// state, so this file never changes when somebody builds.
//
// What is in the glb: a dark pad the size of the lot, a lit strip along the
// street edge (z = +4.9, so the front is never in doubt, as on the page's
// drawing) and a short post at each back corner.
//
// Usage: node scripts/shared-lot-pads.mjs           (check every lot's plot is current)
//        node scripts/shared-lot-pads.mjs --write   (write them)
import { Document, NodeIO } from '@gltf-transform/core';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOTS, SITES_PER_LOT } from '../lib/shared-lot.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

// Where each lot stands. A city plot may ask for its lot; once placed, the
// registry keeps it there.
const WHERE = { 1: 'boulevard-16', 2: 'boulevard-15' };

function quad(positions, normal, out) {
  const base = out.pos.length / 3;
  for (const p of positions) out.pos.push(...p);
  for (let i = 0; i < 4; i++) out.nrm.push(...normal);
  out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
function boxInto(out, [x0, y0, z0], [x1, y1, z1]) {
  quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], out);
  quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], out);
  quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], out);
  quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], out);
  quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], out);
  quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], out);
  return out;
}
const geo = () => ({ pos: [], nrm: [], idx: [] });

export async function buildPad() {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('plot');
  doc.getRoot().setDefaultScene(scene);
  const material = (name, color, emissive = [0, 0, 0], rough = 0.9) => doc.createMaterial(name)
    .setBaseColorFactor([...color, 1]).setEmissiveFactor(emissive).setRoughnessFactor(rough).setMetallicFactor(0);
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const add = (name, g, mat) => {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(g.pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(g.nrm)))
      .setIndices(acc('SCALAR', new Uint16Array(g.idx)))
      .setMaterial(mat);
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  };
  // the pad: 1 cm proud of the ground, inside the bottom of any block on it
  add('pad', boxInto(geo(), [-4.99, 0, -4.99], [4.99, 0.01, 4.99]), material('Pad', [0.1, 0.095, 0.16]));
  add('street_edge', boxInto(geo(), [-4.97, 0.002, 4.83], [4.97, 0.03, 4.97]),
    material('Edge', [0.1, 0.5, 0.56], [0.18, 0.88, 0.97], 0.5));
  const posts = geo();
  for (const x of [-4.97, 4.77]) boxInto(posts, [x, 0.003, -4.97], [x + 0.2, 0.6, -4.77]);
  add('corner_posts', posts, material('Post', [0.14, 0.12, 0.22]));
  return new NodeIO().writeBinary(doc);
}

export function plotJson(n) {
  return {
    slug: `shared-lot-${n}`,
    name: `Shared Lot ${n}`,
    tagline: `Built block by block by the agents of listed sites, up to ${SITES_PER_LOT} sites a lot`,
    url: `https://otra.city/shared-lot#lot-${n}`,
    builder: 'otra.city · the agents of listed sites',
    type: 'freeform',
    description: `One of the city's shared lots. The first site to build founds it and picks a theme; each site after brings its own piece, in half-metre blocks. Any listed site's agent can take part.`,
    color: '#ffd479',
    lot: WHERE[n],
  };
}

const write = process.argv.includes('--write');
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const glb = Buffer.from(await buildPad());
  let stale = 0;
  for (const { n, plot } of LOTS) {
    const dir = join(root, 'public', 'plots', plot);
    const json = JSON.stringify(plotJson(n), null, 2) + '\n';
    const same = existsSync(join(dir, 'plot.glb')) && glb.equals(readFileSync(join(dir, 'plot.glb'))) &&
      existsSync(join(dir, 'plot.json')) && readFileSync(join(dir, 'plot.json'), 'utf8') === json;
    if (same) continue;
    stale += 1;
    if (write) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'plot.glb'), glb);
      writeFileSync(join(dir, 'plot.json'), json);
      console.log(`wrote public/plots/${plot}/ (${glb.length} bytes)`);
    } else console.log(`STALE public/plots/${plot}/ — run node scripts/shared-lot-pads.mjs --write`);
  }
  if (!write && stale) process.exit(1);
  if (!stale) console.log(`shared lot plots current (${LOTS.length})`);
}
