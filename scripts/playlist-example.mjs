#!/usr/bin/env node
// The playlist example: a small stage whose plot.glb carries three keyframe
// clips, the two controls that change them and a title plate. It is published
// at /docs/playlist-example.glb (+ .json) as a plot that passes every check, so
// an agent building a playlist has a working one to open, and
// scripts/api-check.mjs builds variants of it to prove each playlist check
// fails the way the report says it does.
//
// The three performers cover the three ways a clip moves geometry:
//   orbit  — a node's rotation (LINEAR, quaternion keys)
//   bounce — a node's translation (CUBICSPLINE) and scale (LINEAR)
//   sway   — a skin: a column bent by three joints
// and each is an entry's `node`, so only the one playing is shown.
//
// Usage: node scripts/playlist-example.mjs           (check the published copy is current)
//        node scripts/playlist-example.mjs --write   (rebuild it)
import { Document, NodeIO } from '@gltf-transform/core';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STAGE_Z = -1.5;
const STAGE_TOP = 0.4;
// the console stands front-LEFT: the city's info board is on the pavement in
// front of the right-hand side (BOARD_LOCAL in js/city-map.mjs, x 3.4), and a
// click reaches the first thing it meets
const CONSOLE_X = -3.0;

function quad(positions, normal, out) {
  const base = out.pos.length / 3;
  for (const p of positions) out.pos.push(...p);
  for (let i = 0; i < 4; i++) out.nrm.push(...normal);
  // glTF UVs start top-left: the first two corners are the bottom edge
  out.uv.push(0, 1, 1, 1, 1, 0, 0, 0);
  out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function boxInto(out, w, h, d, [cx, cy, cz]) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], out);
  quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], out);
  quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], out);
  quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], out);
  quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], out);
  quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], out);
  return out;
}

const geo = () => ({ pos: [], nrm: [], uv: [], idx: [] });

function quatY(deg) {
  const h = (deg * Math.PI) / 360;
  return [0, Math.sin(h), 0, Math.cos(h)];
}
function quatZ(deg) {
  const h = (deg * Math.PI) / 360;
  return [0, 0, Math.sin(h), Math.cos(h)];
}

// Options exist for the checks: each moves one thing somewhere the validator
// must catch. The published example uses none of them.
//   bouncePeak   the bounce clip's top, in metres (6.5 leaves the lot upward)
//   swayX        where the skinned column stands (4.5 bends it out of the side)
//   controls     false drops clip_prev and clip_next
export function buildPlaylistExample({ bouncePeak = 2.1, swayX = 0, controls = true } = {}) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('plot');
  doc.getRoot().setDefaultScene(scene);

  const material = (name, color, emissive = [0, 0, 0], rough = 0.85) => doc.createMaterial(name)
    .setBaseColorFactor([...color, 1]).setEmissiveFactor(emissive).setRoughnessFactor(rough).setMetallicFactor(0);
  const stage = material('Stage', [0.07, 0.06, 0.12]);
  const glow = material('Glow', [0.1, 0.55, 0.62], [0.18, 0.88, 0.97], 0.4);
  const amber = material('Amber', [0.6, 0.38, 0.12], [1, 0.62, 0.2], 0.5);
  const plateMat = material('Plate', [0.06, 0.09, 0.14]);

  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const mesh = (name, g, mat, extra = {}) => {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(g.pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(g.nrm)))
      .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(g.uv)))
      .setIndices(acc('SCALAR', new Uint16Array(g.idx)))
      .setMaterial(mat);
    for (const [k, v] of Object.entries(extra)) prim.setAttribute(k, v);
    return doc.createMesh(name).addPrimitive(prim);
  };
  const node = (name, m = null, t = [0, 0, 0]) => {
    const n = doc.createNode(name).setTranslation(t);
    if (m) n.setMesh(m);
    return n;
  };

  // ---- the static set: floor, stage, rim, console, backboard
  const set = node('set');
  scene.addChild(set);
  set.addChild(node('floor', mesh('floor', boxInto(geo(), 9.8, 0.1, 9.8, [0, 0.05, 0]), stage)));
  set.addChild(node('stage', mesh('stage', boxInto(geo(), 4.4, 0.3, 4.4, [0, 0.25, STAGE_Z]), stage)));
  const rim = geo();
  boxInto(rim, 4.4, 0.06, 0.06, [0, 0.43, STAGE_Z + 2.23]);
  set.addChild(node('stage_rim', mesh('stage_rim', rim, amber)));
  set.addChild(node('console', mesh('console', boxInto(geo(), 1.6, 0.9, 0.5, [CONSOLE_X, 0.55, 3.0]), stage)));
  set.addChild(node('backboard', mesh('backboard', boxInto(geo(), 1.7, 1.7, 0.08, [CONSOLE_X, 0.95, 2.7]), stage)));

  // ---- the controls and the plate the city writes the title on
  if (controls) {
    scene.addChild(node('clip_prev', mesh('clip_prev', boxInto(geo(), 0.5, 0.12, 0.3, [CONSOLE_X - 0.4, 1.06, 3.0]), amber)));
    scene.addChild(node('clip_next', mesh('clip_next', boxInto(geo(), 0.5, 0.12, 0.3, [CONSOLE_X + 0.4, 1.06, 3.0]), amber)));
  }
  const plate = geo();
  quad([[CONSOLE_X - 0.75, 1.2, 2.745], [CONSOLE_X + 0.75, 1.2, 2.745], [CONSOLE_X + 0.75, 1.7, 2.745],
    [CONSOLE_X - 0.75, 1.7, 2.745]], [0, 0, 1], plate);
  scene.addChild(node('clip_title', mesh('clip_title', plate, plateMat)));

  // ---- performer 1: three blocks orbiting the stage's centre
  const orbit = node('performer_orbit', null, [0, 1.8, STAGE_Z]);
  const ring = node('orbit_ring');
  orbit.addChild(ring);
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3;
    ring.addChild(node(`orbit_block_${k + 1}`,
      mesh(`orbit_block_${k + 1}`, boxInto(geo(), 0.5, 0.5, 0.5, [Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2]), glow)));
  }
  scene.addChild(orbit);

  // ---- performer 2: a block that bounces and squashes
  const bounce = node('performer_bounce');
  const cube = node('bounce_cube', mesh('bounce_cube', boxInto(geo(), 0.8, 0.8, 0.8, [0, 0, 0]), glow), [0, STAGE_TOP + 0.4, STAGE_Z]);
  bounce.addChild(cube);
  scene.addChild(bounce);

  // ---- performer 3: a column bent by a three-joint skin
  const sway = node('performer_sway');
  const base = [swayX, STAGE_TOP, STAGE_Z];
  const jRoot = node('sway_root', null, base);
  const jMid = node('sway_mid', null, [0, 1, 0]);
  const jTip = node('sway_tip', null, [0, 1, 0]);
  jRoot.addChild(jMid);
  jMid.addChild(jTip);
  sway.addChild(jRoot);
  const col = geo();
  const joints = [];
  const weights = [];
  const half = 0.18;
  const levels = 7;                       // every 0.5 m up a 3 m column
  const corners = [[-half, half], [half, half], [half, -half], [-half, -half]];   // x, z — front, then clockwise
  const sides = [[0, 1, [0, 0, 1]], [1, 2, [1, 0, 0]], [2, 3, [0, 0, -1]], [3, 0, [-1, 0, 0]]];
  const skinAt = (y) => {
    const f = Math.min(2, y);
    const j = Math.min(1, Math.floor(f));
    const u = f - j;
    return [[j, j + 1, 0, 0], [1 - u, u, 0, 0]];
  };
  const vert = (x, y, z, n, u, v) => {
    col.pos.push(base[0] + x, base[1] + y, base[2] + z);
    col.nrm.push(...n);
    col.uv.push(u, v);
    const [j, w] = skinAt(y);
    joints.push(...j);
    weights.push(...w);
  };
  for (const [a, b, n] of sides) {
    const first = col.pos.length / 3;
    for (let l = 0; l < levels; l++) {
      const y = l * 0.5;
      vert(corners[a][0], y, corners[a][1], n, 0, 1 - l / (levels - 1));
      vert(corners[b][0], y, corners[b][1], n, 1, 1 - l / (levels - 1));
    }
    for (let l = 0; l < levels - 1; l++) {
      const i = first + l * 2;
      col.idx.push(i, i + 1, i + 3, i, i + 3, i + 2);
    }
  }
  const capTop = col.pos.length / 3;
  for (const [cx, cz] of [[-half, half], [half, half], [half, -half], [-half, -half]]) vert(cx, 3, cz, [0, 1, 0], cx > 0 ? 1 : 0, cz > 0 ? 1 : 0);
  col.idx.push(capTop, capTop + 1, capTop + 2, capTop, capTop + 2, capTop + 3);
  const colMesh = mesh('sway_body', col, glow, {
    JOINTS_0: acc('VEC4', new Uint16Array(joints)),
    WEIGHTS_0: acc('VEC4', new Float32Array(weights)),
  });
  const ibm = new Float32Array(48);
  [0, 1, 2].forEach((k) => {
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -base[0], -(base[1] + k), -base[2], 1], k * 16);
  });
  const skin = doc.createSkin('sway_skin').addJoint(jRoot).addJoint(jMid).addJoint(jTip)
    .setSkeleton(jRoot).setInverseBindMatrices(acc('MAT4', ibm));
  sway.addChild(node('sway_body', colMesh).setSkin(skin));
  scene.addChild(sway);

  // ---- the clips
  const clip = (name, tracks) => {
    const anim = doc.createAnimation(name);
    for (const { target, path, times, values, type, interp = 'LINEAR' } of tracks) {
      const sampler = doc.createAnimationSampler()
        .setInput(acc('SCALAR', new Float32Array(times)))
        .setOutput(acc(type, new Float32Array(values)))
        .setInterpolation(interp);
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel()
        .setTargetNode(target).setTargetPath(path).setSampler(sampler));
    }
    return anim;
  };
  clip('orbit', [{
    target: ring, path: 'rotation', type: 'VEC4',
    times: [0, 1.5, 3, 4.5, 6], values: [0, 90, 180, 270, 360].flatMap(quatY),
  }]);
  const low = STAGE_TOP + 0.4;
  // CUBICSPLINE keys are [in-tangent, value, out-tangent]; flat tangents ease in and out
  const hop = (y) => [0, 0, 0, 0, y, STAGE_Z, 0, 0, 0];
  clip('bounce', [
    { target: cube, path: 'translation', type: 'VEC3', interp: 'CUBICSPLINE',
      times: [0, 0.6, 1.2], values: [...hop(low), ...hop(bouncePeak), ...hop(low)] },
    { target: cube, path: 'scale', type: 'VEC3',
      times: [0, 0.15, 0.6, 1.05, 1.2], values: [1.2, 0.8, 1.2, 0.95, 1.1, 0.95, 0.95, 1.1, 0.95, 0.95, 1.1, 0.95, 1.2, 0.8, 1.2] },
  ]);
  const swing = (deg) => [0, deg, 0, -deg, 0].flatMap(quatZ);
  clip('sway', [
    { target: jRoot, path: 'rotation', type: 'VEC4', times: [0, 1, 2, 3, 4], values: swing(8) },
    { target: jMid, path: 'rotation', type: 'VEC4', times: [0, 1, 2, 3, 4], values: swing(14) },
    { target: jTip, path: 'rotation', type: 'VEC4', times: [0, 1, 2, 3, 4], values: swing(18) },
  ]);

  const plot = {
    slug: 'playlist-example',
    name: 'Playlist example',
    tagline: 'Three clips on one stage; the amber blocks change them.',
    url: 'https://example.com',
    builder: 'otra.city (scripts/playlist-example.mjs)',
    type: 'freeform',
    category: 'video-generation',
    playlist: [
      { clip: 'orbit', title: 'Orbit', node: 'performer_orbit' },
      { clip: 'bounce', title: 'Bounce', node: 'performer_bounce' },
      { clip: 'sway', title: 'Sway', node: 'performer_sway' },
    ],
  };
  return { doc, plot };
}

export async function playlistExampleGlb(opts) {
  const { doc, plot } = buildPlaylistExample(opts);
  return { glb: Buffer.from(await new NodeIO().writeBinary(doc)), plot };
}

const here = join(fileURLToPath(new URL('..', import.meta.url)));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { glb, plot } = await playlistExampleGlb();
  const json = JSON.stringify(plot, null, 2) + '\n';
  const glbPath = join(here, 'public/docs/playlist-example.glb');
  const jsonPath = join(here, 'public/docs/playlist-example.json');
  if (process.argv.includes('--write')) {
    writeFileSync(glbPath, glb);
    writeFileSync(jsonPath, json);
    console.log(`wrote public/docs/playlist-example.glb (${(glb.length / 1024).toFixed(1)} KiB) and .json`);
  } else {
    const same = existsSync(glbPath) && existsSync(jsonPath) &&
      glb.equals(readFileSync(glbPath)) && json === readFileSync(jsonPath, 'utf8');
    console.log(same ? 'playlist example is current'
      : 'playlist example is STALE — run node scripts/playlist-example.mjs --write');
    if (!same) process.exit(1);
  }
}
