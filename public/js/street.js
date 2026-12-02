// Lot furniture, driven by the street manifest (/plots/index.json) which CI
// generates from the plat, the land registry and every accepted plot.json:
// an information board at every claimed lot, and a pad, a marker and a board
// at every VACANT lot, each board naming the lot and linking to the claim
// page for exactly that lot. The roads themselves are js/roads.js; where a
// lot stands is the manifest's word (x, z, yaw), decided by the plat.
//
// Every board is batched, claimed or vacant: the hardware is instanced (posts,
// glowing cubes, backings, and a vacant lot's pad, strips and marker) and the
// faces share one atlas texture per 64 boards, merged into one mesh, so a
// click still resolves to the one board that was hit. A claimed board used to
// be four meshes of its own (post, cube, backing, face), which made every
// listing four more draw calls in any view that could see it — and the
// stadium's match view, which looks down the avenue, sees a dozen of them
// with a match budget to keep (scripts/venue-check.mjs, MATCH_CALLS). Now the
// whole street costs the same dozen or so draw calls at forty lots or four
// hundred: one more per 64 boards.
import * as THREE from 'three';
import { lotToWorld, BOARD_LOCAL, LOT_HALF } from '/js/city-map.mjs';
import { createInstancer, mergedQuads } from '/js/geom.js';

export { LOT_HALF };

const BOARD_W = 512;
const BOARD_H = 320;
const ATLAS_COLS = 8;   // 8 x 8 boards of 512 x 320 = 4096 x 2560, inside every GPU's texture cap

const mat = (color, opts = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...opts });
const emat = (color, intensity, base = 0x0d0a14) =>
  new THREE.MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.7 });

// Draw one board into a context at (ox, oy), 512 x 320.
//
// The layout is a table rather than a stack of guessed baselines: a header
// strip carrying the ADDRESS, a hairline, the name, the tagline, then two
// footer lines. Every row auto-fits its own width, so a long road name or a
// long builder shrinks instead of running under the border — the address used
// to be squeezed into the top-right corner against the name, which is what it
// looked like: squeezed.
//
// The tagline gets a BOX rather than a row: `y` is its first baseline and
// `bottom` the last one it may use, and `drawBlock` picks the largest size
// that fits the wrap inside it. Two fixed lines at one fixed size held about
// 62 characters while the spec lets a tagline be 80, so the board was cutting
// sentences the city had accepted — the two numbers now agree by construction.
const ROW = {
  padX: 30, right: 482,
  address: { y: 44, px: 20, min: 13 },
  rule: 62,
  title: { y: 116, px: 46, min: 22 },
  subtitle: { y: 158, bottom: 224, px: 24, min: 16, lead: 1.34 },
  foot1: { y: 250, px: 20, min: 14 },
  foot2: { y: 288, px: 22, min: 15 },
};

// Greedy word wrap at the context's current font. A word too long for a line
// of its own is broken rather than allowed to run off the board: a tagline is
// free text, and one 90-character url would otherwise overhang the border.
function wrapText(x, text, W) {
  const lines = [];
  let cur = '';
  for (let word of String(text || '').trim().split(/\s+/).filter(Boolean)) {
    while (x.measureText(word).width > W) {
      let cut = word.length;
      while (cut > 1 && x.measureText(word.slice(0, cut)).width > W) cut -= 1;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const test = cur ? `${cur} ${word}` : word;
    if (cur && x.measureText(test).width > W) { lines.push(cur); cur = word; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

// Fit `text` into the block `spec` describes: the largest size at or below
// `px` whose wrap fits between the first baseline and `bottom`. Smaller type
// buys lines as well as width, so the search is over both at once. Only if
// even `min` overruns is the last line cut with an ellipsis — for a tagline
// inside the spec's 80-character cap that never happens.
function drawBlock(x, text, spec, W, fill) {
  let px = spec.px;
  let lead = 0;
  let max = 1;
  let lines = [];
  for (;;) {
    x.font = `${px}px Menlo, monospace`;
    lead = Math.round(px * spec.lead);
    max = 1 + Math.max(0, Math.floor((spec.bottom - spec.y) / lead));
    lines = wrapText(x, text, W);
    if (lines.length <= max || px <= spec.min) break;
    px -= 2;
  }
  if (lines.length > max) {
    lines = lines.slice(0, max);
    let last = lines[max - 1];
    while (last && x.measureText(`${last}…`).width > W) last = last.slice(0, -1);
    lines[max - 1] = `${last}…`;
  }
  x.fillStyle = fill;
  lines.forEach((t, i) => x.fillText(t, ROW.padX, spec.y + i * lead));
}

function drawBoard(x, ox, oy, { address, title, subtitle, foot1, foot2, color, foot1Color = '#8a86a0' }) {
  const W = ROW.right - ROW.padX;
  // shrink-to-fit: the widest size at or below `px` that holds `text` in W
  const fit = (text, weight, spec) => {
    let px = spec.px;
    x.font = `${weight}${px}px Menlo, monospace`;
    while (px > spec.min && x.measureText(text).width > W) {
      px -= 2;
      x.font = `${weight}${px}px Menlo, monospace`;
    }
    return px;
  };
  const line = (text, weight, spec, fill, y = spec.y) => {
    if (!text) return;
    fit(text, weight, spec);
    x.fillStyle = fill;
    x.fillText(text, ROW.padX, y);
  };
  x.save();
  x.translate(ox, oy);
  x.textAlign = 'left';
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#0d0a14';
  x.fillRect(0, 0, BOARD_W, BOARD_H);
  x.strokeStyle = color;
  x.lineWidth = 6;
  x.strokeRect(9, 9, 494, 302);

  line(address, '', ROW.address, '#8a86a0');
  x.strokeStyle = color;
  x.globalAlpha = 0.45;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(ROW.padX, ROW.rule);
  x.lineTo(ROW.right, ROW.rule);
  x.stroke();
  x.globalAlpha = 1;

  line(title, '700 ', ROW.title, color);

  // the tagline fills its box and stops at `bottom`, so the footer never
  // moves and never collides with it
  drawBlock(x, subtitle, ROW.subtitle, W, '#e9edf6');

  line(foot1, '', ROW.foot1, foot1Color);
  line(foot2, '', ROW.foot2, '#2fe0f8');
  x.restore();
}

// What a claimed lot's board says. When the project shipped something in
// the last month (its changelog, api/changelog.mjs), the line under the
// tagline says what, in the shop's colour, instead of who built the board.
const FRESH_MS = 30 * 86400e3;
const clipLine = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
function newsLine(latest, now = Date.now()) {
  const t = Date.parse(latest?.date);
  if (!latest?.title || !Number.isFinite(t) || now - t > FRESH_MS) return null;
  const d = Math.max(0, Math.floor((now - t) / 86400e3));
  return `NEW · ${clipLine(latest.title, 40)} · ${d === 0 ? 'today' : `${d}d ago`}`;
}
const claimedFields = (plot, color) => {
  const news = newsLine(plot.latest);
  return {
    address: (plot.address || '').toUpperCase(),
    title: plot.name,
    subtitle: plot.tagline,
    foot1: news || `built by ${plot.builder || 'unknown'}`,
    ...(news ? { foot1Color: color } : {}),
    foot2: `otra.city/s/${plot.slug}`,
    color,
  };
};
// and what it says once the inspector has served a notice to quit: the site
// has stayed dead for two days, and the board says so in the city's words
const shortDate = (iso) => {
  const d = new Date(String(iso).length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const noticeFields = (plot) => ({
  address: `NOTICE TO QUIT · ${(plot.address || '').toUpperCase()}`,
  title: plot.name,
  subtitle: `this site has not answered since ${shortDate(plot.notice.since)}. Eviction on ${shortDate(plot.notice.evict_on)} unless it comes back`,
  foot1: 'by order of the city inspector',
  foot2: `otra.city/lot/${plot.lot}`,
  color: NOTICE_RED,
});
const NOTICE_RED = '#ff4d4d';

// The NOTICE TO QUIT pasted on a shop's door. Its words are the same on every
// door, so every placard in the city shares ONE material and ONE small
// texture, made on first use: a street with notices costs one material more
// than a street without, however many are posted. The dates are on the board.
let placardMat = null;
export function noticePlacard() {
  if (!placardMat) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = '#f4efe2';
    x.fillRect(0, 0, 256, 160);
    x.strokeStyle = '#c4161c';
    x.lineWidth = 8;
    x.strokeRect(6, 6, 244, 148);
    x.fillStyle = '#c4161c';
    x.textAlign = 'center';
    x.font = '700 34px Menlo, monospace';
    x.fillText('NOTICE', 128, 54);
    x.fillText('TO QUIT', 128, 92);
    x.fillStyle = '#2a2633';
    x.font = '15px Menlo, monospace';
    x.fillText('this site has stopped', 128, 120);
    x.fillText('answering — see the board', 128, 140);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    placardMat = new THREE.MeshBasicMaterial({ map: t });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), placardMat);
  m.name = 'notice_to_quit';
  return m;
}

// and what a free one says: the id an agent types, and where to type it
const vacantFields = (v) => ({
  address: (v.address || '').toUpperCase(),
  title: 'VACANT LOT',
  subtitle: 'your project could stand here',
  foot1: `lot ${v.lot}`,
  foot2: `otra.city/claim?lot=${v.lot}`,
  color: '#47f2ff',
});

// The board's frame in world space: on the pavement beside the frontage,
// tilted back a little, facing the road like the plot does.
function boardFrame(lot) {
  const p = lotToWorld(lot, ...BOARD_LOCAL);
  const o = new THREE.Object3D();
  o.rotation.order = 'YXZ';
  o.position.set(p.x, 1.34, p.z);
  o.rotation.set(-0.3, lot.yaw, 0);
  o.updateMatrix();
  return { x: p.x, z: p.z, matrix: o.matrix.clone() };
}

// A claimed board's cube glows in its plot's own colour, so the colour is the
// instance's and this material puts it on the EMISSIVE: three applies an
// instance colour to the diffuse, which for a near-black base is invisible.
// The base keeps its own colour, so a cube is what emat(accent, …) drew.
//
// The city caps every emissive's peak at 1.2 (EMISSIVE_PEAK, index.html), and
// it caps a MATERIAL: one shared by every cube would be capped once, for all of
// them, by white. So the same rule is applied here, per plot, before the colour
// goes in: a bright accent is held to a 1.2 peak, a dark one keeps the full 1.8.
const CUBE_GLOW = 1.8;
const EMISSIVE_PEAK = 1.2;
const cubeGlow = (accent) => accent.clone().multiplyScalar(
  Math.min(CUBE_GLOW, EMISSIVE_PEAK / Math.max(accent.r, accent.g, accent.b, 1e-6)));
function instanceGlowMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x0d0a14, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.7 });
  m.onBeforeCompile = (shader) => {
    const f = shader.fragmentShader;
    if (!f.includes('#include <color_fragment>') || !f.includes('#include <emissivemap_fragment>')) {
      console.warn('otra.city street: shader chunks moved; board cubes glow white');
      return;
    }
    shader.fragmentShader = f
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
  };
  m.customProgramCacheKey = () => 'otra-city-instance-glow';
  return m;
}

// Every claimed lot's board at once: hardware into the street's instancer,
// faces returned for the atlas. Sizes and materials are the ones each board
// used to build for itself, so the street looks as it did.
function claimedBoards(inst, lots) {
  const unit = new THREE.BoxGeometry(1, 1, 1);
  inst.kind('plot_post', unit, new THREE.MeshStandardMaterial({ color: 0x241f38 }), { collide: true });
  inst.kind('plot_cube', unit, instanceGlowMaterial());
  const faces = [];
  for (const plot of lots) {
    const accent = new THREE.Color(plot.notice ? NOTICE_RED : plot.color || '#47f2ff');
    const f = boardFrame(plot);
    inst.add('plot_post', { x: f.x, y: 0.48, z: f.z, sx: 0.16, sy: 0.95, sz: 0.16 });
    inst.add('plot_cube', { x: f.x, y: 1.0, z: f.z, sx: 0.18, sy: 0.18, sz: 0.18, color: cubeGlow(accent) });
    inst.add('backing', { x: f.x, y: 1.34, z: f.z, ry: plot.yaw, rx: -0.3, sx: 1.78, sy: 1.16, sz: 0.06 });
    faces.push({
      matrix: f.matrix,
      fields: plot.notice ? noticeFields(plot) : claimedFields(plot, '#' + accent.getHexString()),
      // the slug is what the visit counter files a click under (index.html)
      link: { name: plot.name, url: plot.url, slug: plot.slug },
    });
  }
  return faces;
}

// Board faces, any number: one atlas texture and one merged mesh per 64.
function boardAtlases(parent, interactables, faces, prefix) {
  const per = ATLAS_COLS * ATLAS_COLS;
  for (let start = 0; start < faces.length; start += per) {
    const chunk = faces.slice(start, start + per);
    const cols = Math.min(ATLAS_COLS, chunk.length);
    const rows = Math.ceil(chunk.length / cols);
    const c = document.createElement('canvas');
    c.width = cols * BOARD_W;
    c.height = rows * BOARD_H;
    const x = c.getContext('2d');
    const quads = chunk.map((b, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      drawBoard(x, col * BOARD_W, row * BOARD_H, b.fields);
      // atlas cell -> uv; v = 1 is the canvas top
      return { matrix: b.matrix, w: 1.7, h: 1.06, dz: 0.036, uv: [col / cols, 1 - (row + 1) / rows, (col + 1) / cols, 1 - row / rows] };
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mesh = new THREE.Mesh(mergedQuads(quads), new THREE.MeshBasicMaterial({ map: tex }));
    mesh.name = `${prefix}:${start / per}`;
    const links = chunk.map((b) => b.link);
    // the link for whichever quad a ray hit: two triangles per quad, in order
    mesh.userData.linkAt = (faceIndex) => links[Math.floor(faceIndex / 2)] || null;
    parent.add(mesh);
    interactables.push(mesh);
  }
}

// Everything a vacant lot shows, for every vacant lot at once: hardware into
// the street's instancer, faces returned for the atlas.
function vacantLots(inst, vacant, surface) {
  const animated = [];
  const faces = [];
  if (!vacant.length) return { animated, faces };
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const cyan = 0x47f2ff;
  inst.kind('pad', unit, surface(mat(0x1b1926), { wet: 0.6 }), { collide: true });
  inst.kind('strip', unit, emat(cyan, 1.1));
  inst.kind('post', unit, mat(0x241f38), { collide: true });
  inst.kind('marker', unit, emat(cyan, 1.6), { collide: true, dynamic: true });
  inst.kind('board_post', unit, mat(0x241f38), { collide: true });
  inst.kind('board_cube', unit, emat(cyan, 1.8));
  const at = (lot, lx, ly, lz, extra = {}) => {
    const p = lotToWorld(lot, lx, lz);
    return { x: p.x, y: ly, z: p.z, ry: lot.yaw, ...extra };
  };
  for (const v of vacant) {
    inst.add('pad', at(v, 0, 0.01, 0, { sx: 10, sy: 0.1, sz: 10 }));
    for (const lz of [-5, 5]) inst.add('strip', at(v, 0, 0.09, lz, { sx: 10, sy: 0.05, sz: 0.1 }));
    for (const lx of [-5, 5]) inst.add('strip', at(v, lx, 0.09, 0, { sx: 0.1, sy: 0.05, sz: 10 }));
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      inst.add('post', at(v, sx * 4.8, 0.3, sz * 4.8, { sx: 0.18, sy: 0.5, sz: 0.18 }));
    }
    const mi = inst.add('marker', at(v, 0, 1.9, 0, { sx: 0.45, sy: 0.45, sz: 0.45 }));
    animated.push({ index: mi, lot: v });
    const f = boardFrame(v);
    inst.add('board_post', { x: f.x, y: 0.48, z: f.z, ry: v.yaw, sx: 0.16, sy: 0.95, sz: 0.16 });
    inst.add('board_cube', { x: f.x, y: 1.0, z: f.z, ry: v.yaw, sx: 0.18, sy: 0.18, sz: 0.18 });
    inst.add('backing', { x: f.x, y: 1.34, z: f.z, ry: v.yaw, rx: -0.3, sx: 1.78, sy: 1.16, sz: 0.06 });
    faces.push({ matrix: f.matrix, fields: vacantFields(v), link: { name: `vacant lot ${v.lot}`, url: v.claim } });
  }
  return { animated, faces };
}

// `surface`: js/ground.js's patch for ground materials, for the vacant pads.
// Optional, like buildRoads' — a page that does not pass one is unchanged.
// Each shop's newest changelog line (api/changelog.mjs). Asked for beside
// the manifest and never waited on for long: a slow or missing answer means
// boards without the line, not a city that does not load.
async function latestLines() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch('/api/changelog', { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return {};
    return (await r.json()).entries || {};
  } catch { return {}; }
}

export async function loadStreet(scene, { surface = (m) => m } = {}) {
  const [manifest, latest] = await Promise.all([
    fetch('/plots/index.json?t=' + Date.now()).then((r) => r.json()),
    latestLines(),
  ]);
  // on the lot itself, so the map card (js/overview.js) can say it too
  for (const p of manifest.lots) if (latest[p.slug]) p.latest = latest[p.slug];
  const g = new THREE.Group();
  g.name = 'street';
  scene.add(g);
  const colliders = [];
  const interactables = [];
  const sources = [];   // lamps are the roads' now; kept so callers need not care

  // one instancer for the whole street: a kind is one draw call however many
  // lots use it, and a kind nobody used (no vacant lots, say) draws nothing
  const inst = createInstancer(g, colliders);
  inst.kind('backing', new THREE.BoxGeometry(1, 1, 1), mat(0x241f38, { roughness: 0.8 }));
  const plotFaces = claimedBoards(inst, manifest.lots);
  const vac = vacantLots(inst, manifest.vacant || [], surface);
  const meshes = inst.flush();
  boardAtlases(g, interactables, plotFaces, 'plot_boards');
  boardAtlases(g, interactables, vac.faces, 'vacant_boards');
  const marker = meshes.marker || null;
  const dummy = new THREE.Object3D();

  let t = 0;
  return {
    manifest,
    group: g,
    colliders,
    interactables,
    sources,
    get vacant() { return manifest.vacant || []; },
    update(dt) {
      t += dt;
      if (!marker) return;
      for (const m of vac.animated) {
        dummy.position.set(m.lot.x, 1.9 + Math.sin(t * 1.4) * 0.08, m.lot.z);
        dummy.rotation.set(0, t * 0.8, 0);
        dummy.scale.setScalar(0.45);
        dummy.updateMatrix();
        marker.setMatrixAt(m.index, dummy.matrix);
      }
      marker.instanceMatrix.needsUpdate = true;
    },
  };
}
