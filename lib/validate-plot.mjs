import { isFacebook } from './facebook.mjs';
// Shared plot validation — the ONE implementation the API endpoint, CI, and
// the local CLI all call, so "passes locally" always means "passes remotely".
import { NodeIO, getBounds, MathUtils } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { readFileSync } from 'node:fs';
import { CATEGORY_IDS, DEFAULT_CATEGORY } from '../public/js/categories.mjs';
import { isLinkedIn } from './linkedin.mjs';

export const SPEC = JSON.parse(
  readFileSync(new URL('../public/docs/plot-spec.json', import.meta.url)));

let ioPromise = null;
function getIO() {
  ioPromise ??= (async () => new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() }))();
  return ioPromise;
}

// `about`: the longer text a listing page shows under its sentence. The one
// number, here, so the contract, the OpenAPI file and the docs can be held to
// it (scripts/api-check.mjs) rather than each repeating their own.
export const ABOUT_MAX = 1000;
export const CHANGELOG_MAX = 300;
// every control character but the newline that separates two paragraphs
const ABOUT_CTRL = /[\u0000-\u0009\u000b-\u001f\u007f]/;

export function validateIdentity(plot) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  check('slug', typeof plot.slug === 'string' && /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(plot.slug),
    plot.slug ? `"${plot.slug}"` : 'missing (lowercase letters/digits/hyphens, 3-40 chars)');
  check('name', typeof plot.name === 'string' && plot.name.length > 0 && plot.name.length <= 24,
    plot.name ? `"${plot.name}" (${plot.name.length}/24)` : 'missing');
  check('tagline', typeof plot.tagline === 'string' && plot.tagline.length <= 80,
    typeof plot.tagline === 'string' ? `${plot.tagline.length}/80 chars`
      : 'missing — send a tagline (<= 80 chars), or a description and the city derives one');
  // The directory fields, in PromptFrenzy's AI-directory shape so one payload
  // lists a project in both. Category is what places a plot: every road that
  // takes listings serves one or more categories, and an unset one is `other`.
  const cat = plot.category;
  const catOk = cat === undefined || CATEGORY_IDS.includes(cat);
  check('category', catOk, cat === undefined
    ? `none — placed as "${DEFAULT_CATEGORY}"; set one of ${CATEGORY_IDS.join(', ')} to land beside your kind`
    : catOk ? `"${cat}"` : `"${cat}" is not a category — one of ${CATEGORY_IDS.join(', ')}`);
  const desc = plot.description;
  check('description', desc === undefined || (typeof desc === 'string' && desc.length <= 200),
    desc === undefined ? 'none (optional, <= 200 chars — shown on your listing page)'
      : typeof desc === 'string' ? `${desc.length}/200 chars` : 'must be a string');
  // Plain text and nothing else: the listing page escapes it and never links
  // a url inside it, so the only shape worth checking is its length and that
  // it is text. Never on the building — the sign and the board stay short.
  const about = plot.about;
  const aboutOk = about === undefined || (typeof about === 'string' && about.length > 0 &&
    about.length <= ABOUT_MAX && !ABOUT_CTRL.test(about));
  check('about', aboutOk, about === undefined
    ? `none (optional, <= ${ABOUT_MAX} chars of plain text: what it does, who it is for, how to start — your listing page shows it under your sentence)`
    : typeof about !== 'string' ? 'must be a string'
      : !about.length ? 'empty — leave it out, or say what the project does'
        : about.length > ABOUT_MAX ? `${about.length}/${ABOUT_MAX} chars — shorten it`
          : ABOUT_CTRL.test(about) ? 'plain text only — no control characters except the newline between paragraphs'
            : `${about.length}/${ABOUT_MAX} chars`);
  const PRICING = ['free', 'freemium', 'paid', 'subscription'];
  check('pricing', plot.pricing === undefined || PRICING.includes(plot.pricing),
    plot.pricing === undefined ? 'none (optional)' : PRICING.includes(plot.pricing) ? `"${plot.pricing}"`
      : `"${plot.pricing}" — one of ${PRICING.join(', ')}`);
  const tags = plot.tags;
  const tagsOk = tags === undefined || (Array.isArray(tags) && tags.length <= 5 &&
    tags.every((t) => typeof t === 'string' && /^[a-z0-9][a-z0-9-]{0,23}$/.test(t)));
  check('tags', tagsOk, tags === undefined ? 'none (optional, up to 5, lowercase-hyphen)'
    : tagsOk ? tags.join(', ') : 'up to 5 tags, each lowercase letters/digits/hyphens, <= 24 chars');
  // What a VISITOR may do with the glb and media. The licence the CITY needs is
  // granted by submitting (docs/submission.md, plot-spec.json `terms`) and is not
  // this field; this one is the submitter's own terms for everyone else, stored
  // and displayed verbatim. Never verified and never enforced — declaring
  // CC-BY-4.0 changes nothing the city does — so the only check is that it is a
  // short single-line string, because it goes on a page.
  const lic = plot.license;
  const licOk = lic === undefined ||
    (typeof lic === 'string' && lic.length > 0 && lic.length <= 64 && !/[\n\r]/.test(lic));
  check('license', licOk, lic === undefined
    ? 'none (optional) — your files stay all rights reserved'
    : licOk ? `"${lic}" (shown on your listing page, not enforced)`
      : 'one line, <= 64 chars — an SPDX id (CC-BY-4.0, MIT, CC0-1.0) or a short phrase');
  // `changelog`: where the newest line on the shop's board comes from
  // (lib/changelog.mjs) — an RSS or Atom feed, or a GitHub repo for its
  // releases. `false` turns off the feed the city would otherwise find on
  // the page. Read on a schedule, never during this request.
  const log = plot.changelog;
  const logOk = log === undefined || log === false ||
    (typeof log === 'string' && log.length <= CHANGELOG_MAX && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}([/?#]\S*)?$/i.test(log));
  check('changelog', logOk, log === undefined
    ? 'none (optional) — the city shows the newest entry of the feed your page links, if it links one'
    : log === false ? 'off — no changelog line on your board'
      : logOk ? `${log} (its newest entry goes on your board and listing page)`
        : `an https url of an RSS or Atom feed or a GitHub repo (<= ${CHANGELOG_MAX} chars), or false to turn it off`);
  // `linkedin` (lib/linkedin.mjs): the submit path stores what was pasted in
  // one form first, so a plot.json holds only that form.
  check('facebook', plot.facebook === undefined || isFacebook(plot.facebook),
    plot.facebook === undefined ? 'none (optional)' : isFacebook(plot.facebook) ? plot.facebook :
      'Use a public https://www.facebook.com/name/ or profile.php?id=123456 URL, or omit it');
  const li = plot.linkedin;
  const liOk = li === undefined || isLinkedIn(li);
  check('linkedin', liOk, li === undefined
    ? 'none (optional) — your LinkedIn company page, or your profile for a one-person project: your listing page links it, ' +
      'and it is the page otra.city tags if it features your shop on LinkedIn'
    : liOk ? `${li} (linked from your listing page)`
      : typeof li !== 'string' ? 'must be a string: a LinkedIn page url'
        : `${li.slice(0, 80)} is not a LinkedIn page — send https://www.linkedin.com/company/<name>/ ` +
          '(or /showcase/, or /in/<name>/ for a one-person project), or leave it out');
  const urlOk = typeof plot.url === 'string' &&
    (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}([/?#].*)?$/i.test(plot.url) ||
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?([/?#].*)?$/i.test(plot.url)); // local test rigs only
  check('url', urlOk, plot.url || 'missing (https URL required)');
  check('type', plot.type === 'shop' || plot.type === 'freeform', String(plot.type));
  check('builder', typeof plot.builder === 'string' && plot.builder.length <= 60, plot.builder || 'missing');
  // optional: which lot the plot asks for. Whether that lot exists and is
  // free is the submit API's and CI's business (they hold the map and the
  // registry); this is only the shape, so a typo fails at the same table.
  const lotOk = plot.lot === undefined || (typeof plot.lot === 'string' && /^[a-z][a-z0-9-]*-\d+$/.test(plot.lot));
  check('lot id', lotOk, plot.lot === undefined ? 'none — a listing is placed by the city: Central Plaza first while it has a free lot, then the road for its category (the lot line below says where)'
    : lotOk ? `"${plot.lot}" requested` : `"${plot.lot}" is not a lot id (like boulevard-14 — see GET /api/plots vacant[])`);
  const anims = plot.anims || [];
  check('anims', Array.isArray(anims) && anims.length <= SPEC.animations.max_per_plot &&
    anims.every((a) => ['spinner', 'bobber', 'blinker', 'pulse', 'ticker'].includes(a.type) && typeof a.node === 'string'),
    `${anims.length}/${SPEC.animations.max_per_plot} declared`);
  return { checks, ok: checks.every((c) => c.ok) };
}

// Manifest media declarations — shape-checked so a typo'd binding fails at
// submission instead of silently doing nothing in the client.
export function validateMediaDecl(plot, bundledNames = []) {
  const checks = [];
  const check = (n, ok, d) => checks.push({ name: n, ok, detail: d });
  const m = plot.media || {};
  const rel = (f) => typeof f === 'string' && /^media\/[a-z0-9._-]+$/i.test(f);
  const bundled = (f) => bundledNames.includes((f || '').split('/').pop());
  const fileOk = (f) => rel(f) && bundled(f);

  if (m.audio !== undefined) {
    check('media.audio', fileOk(m.audio?.file),
      fileOk(m.audio?.file) ? m.audio.file : `file must be "media/<name>" and included in the bundle (got ${m.audio?.file})`);
  }
  const screens = m.screens || [];
  check('media.screens', Array.isArray(screens) && screens.length <= 2 &&
    screens.every((s) => /^screen_[12]$/.test(s?.node) && fileOk(s?.file) && s.file.endsWith('.mp4')),
    `${screens.length}/2 — nodes screen_1/screen_2, bundled .mp4`);
  const pictures = m.pictures || [];
  check('media.pictures', Array.isArray(pictures) && pictures.length <= 6 &&
    pictures.every((p) => /^pic_[1-6]$/.test(p?.node) && fileOk(p?.file) &&
      /\.(png|jpe?g|webp)$/i.test(p.file)),
    `${pictures.length}/6 — nodes pic_1..pic_6, bundled png/jpg/webp`);
  if (m.feed !== undefined) {
    const f = m.feed || {};
    const src = [f.url, f.file].filter(Boolean).length;
    const ok = f.node === 'panel_live' && src === 1 &&
      (!f.url || /^https:\/\//.test(f.url)) &&
      (!f.file || fileOk(f.file)) &&
      (f.interval_s === undefined || f.interval_s >= 60);
    check('media.feed', ok,
      ok ? (f.url || f.file) : 'needs node "panel_live", exactly one of url (https) | file (bundled json), interval_s >= 60');
  }
  return { checks, ok: checks.every((c) => c.ok) };
}

export async function validateGlb(bytes, { requireDoor = false } = {}) {
  const B = SPEC.budgets;
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });

  check('file size', bytes.length <= B.max_glb_bytes,
    `${(bytes.length / 1024).toFixed(1)} KiB (max ${B.max_glb_bytes / 1024 / 1024} MiB)`);

  let tris = 0;
  let prims = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      prims += 1;
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : prim.getAttribute('POSITION').getCount();
      tris += count / 3;
    }
  }
  check('triangles', tris <= B.max_triangles, `${tris} (max ${B.max_triangles}), ${prims} draw calls`);

  const nMats = root.listMaterials().length;
  check('materials', nMats <= B.max_materials,
    `${nMats} (max ${B.max_materials}): ${root.listMaterials().map((m) => m.getName()).join(', ')}`);

  let emisMax = 0;
  for (const m of root.listMaterials()) {
    const ext = m.getExtension('KHR_materials_emissive_strength');
    emisMax = Math.max(emisMax, ext ? ext.getEmissiveStrength() : 1);
  }
  check('emissive', emisMax <= B.max_emissive_strength, `max strength ${emisMax} (cap ${B.max_emissive_strength})`);

  let texOk = true;
  const texDetails = [];
  for (const tex of root.listTextures()) {
    const size = tex.getSize();
    const px = size ? Math.max(...size) : Infinity;
    if (px > B.max_texture_px) texOk = false;
    texDetails.push(`${tex.getName() || 'tex'} ${size ? size.join('x') : '??'}`);
  }
  check('textures', texOk, `${texDetails.join('; ') || 'none'} (max ${B.max_texture_px}px)`);

  const externalTex = root.listTextures().filter((t) => t.getURI());
  const externalBuf = root.listBuffers().filter((b) => b.getURI() && !b.getURI().startsWith('data:'));
  check('self-contained', externalTex.length + externalBuf.length === 0,
    externalTex.length + externalBuf.length === 0 ? 'no external URIs' : 'HAS EXTERNAL URIS');

  const used = root.listExtensionsUsed().map((e) => e.extensionName);
  const rogue = used.filter((e) => !B.allowed_extensions.includes(e));
  check('extensions', rogue.length === 0, rogue.length ? `banned: ${rogue.join(', ')}` : used.join(', ') || 'none');

  let nLights = 0;
  for (const node of root.listNodes()) {
    if (node.getExtension('KHR_lights_punctual')) nLights += 1;
  }
  check('lights', nLights <= B.max_lights, `${nLights} punctual (max ${B.max_lights})`);

  const env = SPEC.envelope;
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const { min, max } = getBounds(scene);
  const e = env.epsilon_m;
  const inBox = min.every((v, i) => v >= env.gltf_bbox.min[i] - e) &&
    max.every((v, i) => v <= env.gltf_bbox.max[i] + e);
  check('footprint', inBox,
    `min [${min.map((v) => v.toFixed(2))}] max [${max.map((v) => v.toFixed(2))}]`);

  const names = root.listNodes().map((n) => n.getName());
  const hasDoors = SPEC.door_standard.nodes.every((n) => names.includes(n));
  check('door nodes', requireDoor ? hasDoors : true,
    hasDoors ? 'door_panel_L/R present' : requireDoor ? 'MISSING' : 'absent (free-form plot)');

  return { checks, ok: checks.every((c) => c.ok), tris, doc };
}

// Walkability probe: voxelized flood-fill from the street edge.
export async function probeWalkability(bytes, { door = false } = {}) {
  const A = SPEC.avatar;
  const CELL = 0.25;
  const N = 40;
  const BAND_LO = A.max_step_height_m + 0.05;
  const BAND_HI = A.min_headroom_m - 0.2;
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  const isDoorPanel = (name) => SPEC.door_standard.nodes.includes(name);
  const xf = (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
  const tris = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || isDoorPanel(node.getName())) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idxAcc = prim.getIndices();
      const count = idxAcc ? idxAcc.getCount() : pos.getCount();
      const get = (i) => xf(m, pos.getElement(idxAcc ? idxAcc.getScalar(i) : i, [0, 0, 0]));
      for (let i = 0; i + 2 < count; i += 3) tris.push([get(i), get(i + 1), get(i + 2)]);
    }
  }
  const blocked = new Uint8Array(N * N);
  const floor = new Uint8Array(N * N);
  const ix = (v) => Math.floor((v + 5) / CELL);
  for (const t of tris) {
    const lo = [0, 1, 2].map((a) => Math.min(...t.map((p) => p[a])));
    const hi = [0, 1, 2].map((a) => Math.max(...t.map((p) => p[a])));
    const inBand = hi[1] > BAND_LO && lo[1] < BAND_HI;
    const inFloor = lo[1] <= A.max_step_height_m + 0.02;
    if (!inBand && !inFloor) continue;
    for (let x = Math.max(0, ix(lo[0])); x <= Math.min(N - 1, ix(hi[0])); x++) {
      for (let z = Math.max(0, ix(lo[2])); z <= Math.min(N - 1, ix(hi[2])); z++) {
        if (inBand) blocked[z * N + x] = 1;
        if (inFloor) floor[z * N + x] = 1;
      }
    }
  }
  const seen = new Uint8Array(N * N);
  const queue = [];
  const doorHalf = SPEC.door_standard.clear_opening_m[0] / 2;
  for (let x = 0; x < N; x++) {
    const wx = -5 + (x + 0.5) * CELL;
    if (door && Math.abs(wx) > doorHalf) continue;
    const k = (N - 1) * N + x;
    if (!blocked[k]) {
      seen[k] = 1;
      queue.push(k);
    }
  }
  const seeded = queue.length;
  while (queue.length) {
    const k = queue.pop();
    const x = k % N;
    const z = (k - x) / N;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nx >= N || nz < 0 || nz >= N) continue;
      const nk = nz * N + nx;
      if (!seen[nk] && !blocked[nk]) {
        seen[nk] = 1;
        queue.push(nk);
      }
    }
  }
  let deepest = 0;
  let supported = 0;
  for (let k = 0; k < N * N; k++) {
    if (!seen[k]) continue;
    if (floor[k]) supported += 1;
    deepest = Math.max(deepest, (N - 1 - Math.floor(k / N)) * CELL);
  }
  const area = supported * CELL * CELL;
  const checks = [
    { name: 'entry', ok: seeded > 0, detail: `${seeded} open cells at the street edge` },
    { name: 'depth', ok: deepest >= (door ? 3.0 : 1.0), detail: `${deepest.toFixed(2)} m reachable (min ${door ? 3 : 1} m)` },
    { name: 'area', ok: area >= (door ? 8 : 4), detail: `${area.toFixed(1)} m² walkable (min ${door ? 8 : 4} m²)` },
  ];
  return { checks, ok: checks.every((c) => c.ok) };
}

// ---------------------------------------------------------------- surfaces
// Two defects that make a plot look broken but that no other check catches:
//
//   1. COINCIDENT SAME-FACING FACES. Voxel plots are built from overlapping
//      boxes, so a trim strip laid on a wall often shares that wall's exact
//      plane. Two faces at the same depth pointing the same way have no
//      winner: the GPU picks per fragment and the surface shimmers as the
//      camera moves. (Opposite-facing coincident faces are fine — back-face
//      culling hides one of them, which is what normalize-plots enforces.)
//   2. MEDIA NODES WITHOUT FULL UVs. The client swaps a video/canvas/image
//      texture onto pic_*/screen_*/panel_live, so a quad UV-mapped to an
//      atlas cell shows one magnified corner of the feed instead of the feed.
//      A node carrying a `ticker` animation is exempt in u: a marquee is
//      deliberately a moving window onto a wide strip.
const SURF = { coincidentM: 0.001, minAreaM2: 1e-4, minPenetrationM: 0.0005 };

const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vlen = (a) => Math.hypot(a[0], a[1], a[2]);
const xform = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

// every triangle in world space, with a back-reference for anything that wants
// to edit it (the ingest normalizer does)
export function collectFaces(doc) {
  const faces = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    const name = node.getName();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const blended = prim.getMaterial()?.getAlphaMode() !== 'OPAQUE';
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i + 2 < count; i += 3) {
        const v = [0, 1, 2].map((k) =>
          xform(m, pos.getElement(idx ? idx.getScalar(i + k) : i + k, [0, 0, 0])));
        const c = vcross(vsub(v[1], v[0]), vsub(v[2], v[0]));
        const l = vlen(c);
        if (l < 1e-12) continue;
        const n = [c[0] / l, c[1] / l, c[2] / l];
        faces.push({ node, prim, first: i, v, n, area: l / 2, name, blended, uid: faces.length });
      }
    }
  }
  return faces;
}

// exact intersection area of two convex polygons (Sutherland-Hodgman)
function clipArea(A, B) {
  let poly = A.slice();
  const s = ((B[1][0] - B[0][0]) * (B[2][1] - B[0][1]) -
    (B[1][1] - B[0][1]) * (B[2][0] - B[0][0])) >= 0 ? 1 : -1;
  for (let i = 0; i < 3 && poly.length; i++) {
    const p0 = B[i];
    const p1 = B[(i + 1) % 3];
    const ex = p1[0] - p0[0];
    const ey = p1[1] - p0[1];
    const inside = (q) => s * ((q[0] - p0[0]) * ey - (q[1] - p0[1]) * ex) <= 0;
    const out = [];
    for (let j = 0; j < poly.length; j++) {
      const cur = poly[j];
      const prev = poly[(j + poly.length - 1) % poly.length];
      if (inside(cur) !== inside(prev)) {
        const d1 = (prev[0] - p0[0]) * ey - (prev[1] - p0[1]) * ex;
        const d2 = (cur[0] - p0[0]) * ey - (cur[1] - p0[1]) * ex;
        const t = d1 / (d1 - d2);
        out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
      }
      if (inside(cur)) out.push(cur);
    }
    poly = out;
  }
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const q = poly[i];
    const r = poly[(i + 1) % poly.length];
    a += q[0] * r[1] - r[0] * q[1];
  }
  return Math.abs(a) / 2;
}

// separating-axis test that requires real penetration, so triangles merely
// sharing an edge (every quad, every voxel seam) are not reported
function penetrates(A, B) {
  for (const T of [A, B]) {
    for (let i = 0; i < 3; i++) {
      const p = T[i];
      const q = T[(i + 1) % 3];
      let ax = [-(q[1] - p[1]), q[0] - p[0]];
      const l = Math.hypot(ax[0], ax[1]);
      if (l < 1e-9) continue;
      ax = [ax[0] / l, ax[1] / l];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of A) { const s = v[0] * ax[0] + v[1] * ax[1]; a0 = Math.min(a0, s); a1 = Math.max(a1, s); }
      for (const v of B) { const s = v[0] * ax[0] + v[1] * ax[1]; b0 = Math.min(b0, s); b1 = Math.max(b1, s); }
      if (Math.min(a1, b1) - Math.max(a0, b0) < SURF.minPenetrationM) return false;
    }
  }
  return true;
}

// The plane a face lies on: its normal direction, and how far along that normal
// it sits. Faces are "the same plane" when those offsets are within
// COINCIDENT_M — a distance test, not a bucket: Draco's ~0.3 mm position
// rounding would otherwise shuffle faces across bucket edges on every export,
// so a plot could never settle.
export const normalKey = (n) =>
  `${Math.round(n[0] * 1000)},${Math.round(n[1] * 1000)},${Math.round(n[2] * 1000)}`;
export const planeOffset = (f) => vdot(f.n, f.v[0]);
export const COINCIDENT_M = SURF.coincidentM;
export const MIN_FACE_AREA_M2 = SURF.minAreaM2;

// Project same-normal faces into that plane's 2D basis, so overlap is a flat
// polygon question. Sets p2 (corners), bb2 (bounds) and d (offset) per face.
export function projectFaces(list, n) {
  const up = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let e1 = vcross(n, up);
  const l1 = vlen(e1);
  e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
  const e2 = vcross(n, e1);
  for (const f of list) {
    f.p2 = f.v.map((p) => [vdot(p, e1), vdot(p, e2)]);
    f.bb2 = [Math.min(...f.p2.map((q) => q[0])), Math.min(...f.p2.map((q) => q[1])),
      Math.max(...f.p2.map((q) => q[0])), Math.max(...f.p2.map((q) => q[1]))];
    f.d = planeOffset(f);
  }
  return list;
}

// Do two projected faces cover common ground? (Touching along an edge does not
// count — every quad and every voxel seam does that.)
export function facesOverlap(a, b) {
  if (a.bb2[2] < b.bb2[0] || b.bb2[2] < a.bb2[0] ||
    a.bb2[3] < b.bb2[1] || b.bb2[3] < a.bb2[1]) return 0;
  if (!penetrates(a.p2, b.p2)) return 0;
  const area = clipArea(a.p2, b.p2);
  return area < SURF.minAreaM2 ? 0 : area;
}

// Faces sharing a normal, bucketed into a coarse 2D grid so overlap tests stay
// local. Both the check below and the ingest normalizer walk these groups.
export function planeGroups(faces) {
  const CELL = 0.5;
  const byNormal = new Map();
  for (const f of faces) {
    if (f.area < SURF.minAreaM2) continue;
    const k = normalKey(f.n);
    if (!byNormal.has(k)) byNormal.set(k, []);
    byNormal.get(k).push(f);
  }
  const groups = [];
  for (const list of byNormal.values()) {
    if (list.length < 2) continue;
    projectFaces(list, list[0].n);
    const cells = new Map();
    for (const f of list) {
      f.cells = [];
      for (let cx = Math.floor(f.bb2[0] / CELL); cx <= Math.floor(f.bb2[2] / CELL); cx++) {
        for (let cy = Math.floor(f.bb2[1] / CELL); cy <= Math.floor(f.bb2[3] / CELL); cy++) {
          const k = `${cx}:${cy}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(f);
          f.cells.push(k);
        }
      }
    }
    groups.push({ faces: list, cells });
  }
  return groups;
}

// pairs of faces on the same plane, pointing the same way, that actually
// overlap — the geometry that shimmers
export function findCoincidentFaces(doc, faces = null) {
  const all = (faces || collectFaces(doc));
  const pairs = [];
  const seen = new Set();
  for (const { cells } of planeGroups(all)) {
    for (const bucket of cells.values()) {
      const list = bucket.slice().sort((a, b) => a.d - b.d);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length && list[j].d - list[i].d <= SURF.coincidentM; j++) {
          const A = list[i];
          const B = list[j];
          const pk = A.uid < B.uid ? `${A.uid}_${B.uid}` : `${B.uid}_${A.uid}`;
          if (seen.has(pk)) continue;
          seen.add(pk);
          const area = facesOverlap(A, B);
          if (!area) continue;
          pairs.push({ a: A, b: B, area });
        }
      }
    }
  }
  return pairs;
}

const MEDIA_NODE = /^(pic_[1-6]|screen_[12]|panel_live)$/;

export async function probeSurfaces(bytes, { plot = null } = {}) {
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const pairs = findCoincidentFaces(doc);
  const checks = [];
  const area = pairs.reduce((s, p) => s + p.area, 0);
  const worst = new Map();
  for (const p of pairs) {
    const k = [p.a.name, p.b.name].sort().join(' + ');
    worst.set(k, (worst.get(k) || 0) + p.area);
  }
  const top = [...worst].sort((x, y) => y[1] - x[1]).slice(0, 3)
    .map(([k, v]) => `${k} ${v.toFixed(2)} m²`).join('; ');
  checks.push({
    name: 'coplanar faces',
    ok: pairs.length === 0,
    detail: pairs.length
      ? `${pairs.length} coincident same-facing pairs, ${area.toFixed(2)} m² — these shimmer (${top})`
      : 'none — no surface fights for the same depth',
  });

  const tickers = new Set((plot?.anims || [])
    .filter((a) => a.type === 'ticker').map((a) => a.node));
  const bad = [];
  const seen = [];
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName();
    const mesh = node.getMesh();
    if (!mesh || !MEDIA_NODE.test(name)) continue;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const prim of mesh.listPrimitives()) {
      const uv = prim.getAttribute('TEXCOORD_0');
      if (!uv) continue;
      for (let i = 0; i < uv.getCount(); i++) {
        const e = uv.getElement(i, [0, 0]);
        u0 = Math.min(u0, e[0]); u1 = Math.max(u1, e[0]);
        v0 = Math.min(v0, e[1]); v1 = Math.max(v1, e[1]);
      }
    }
    if (!Number.isFinite(u0)) {
      bad.push(`${name} has no UVs`);
      continue;
    }
    seen.push(name);
    const fullV = v0 <= 0.002 && v1 >= 0.998;
    const fullU = u0 <= 0.002 && u1 >= 0.998;
    if (tickers.has(name)) {
      // marquee: a window onto a wide strip, but it must start at u=0 and use
      // the full height, or the scroll reveals letterboxing
      if (!fullV || u0 > 0.002 || u1 - u0 < 0.02) {
        bad.push(`${name} (ticker) u ${u0.toFixed(3)}..${u1.toFixed(3)} v ${v0.toFixed(3)}..${v1.toFixed(3)}`);
      }
    } else if (!fullU || !fullV) {
      bad.push(`${name} u ${u0.toFixed(3)}..${u1.toFixed(3)} v ${v0.toFixed(3)}..${v1.toFixed(3)}`);
    }
  }
  checks.push({
    name: 'media uvs',
    ok: bad.length === 0,
    detail: bad.length
      ? `not full 0..1 (the client maps video/feed/pictures over the whole quad): ${bad.join(', ')}`
      : `${seen.length} media node(s) carry full 0..1 UVs`,
  });

  return { checks, ok: checks.every((c) => c.ok), pairs: pairs.length, area };
}

// ---------------------------------------------------------------- playlist
//
// Keyframe clips from the plot's own glb, listed in plot.json `playlist`,
// played by the city one at a time and changed by a visitor with two nodes in
// the build (clip_prev / clip_next). Nothing is fetched from anywhere else:
// the clips are bytes of the one glb, so every budget above already covers
// them, and what was checked is what plays.
//
// What is new is MOTION, and the rule motion has always had: it stays inside
// the lot. The `anims` capabilities keep it there by their caps; a keyframe
// clip can do anything, so each clip is played through here — node transforms,
// skins and morph targets — and every moving vertex is measured against the
// envelope at evenly spaced times. The one thing sampling can miss is a swing
// that leaves and comes back between two samples; at 240 samples a clip that
// lasts 120 s is posed every half second.
const PL = SPEC.playlist;
const PL_CONTROLS = PL.controls;
const PL_MAX_SAMPLES = 240;
const PL_MIN_SAMPLES = 60;
// vertex evaluations per clip before the sample count thins out (never below
// PL_MIN_SAMPLES): a 50,000-triangle plot that animates all of itself must
// still validate inside the submit function's time
const PL_WORK = 8e6;
const PL_CTRL = /[\u0000-\u001f\u007f]/;

// column-major 4x4, the glTF layout
function m4mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}
const M4_ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// a sampler, read once into flat arrays: `perKey` numbers per keyframe (4 for
// a rotation, 3 for translation/scale, one per morph target for weights)
function readSampler(sampler) {
  const input = sampler.getInput();
  const output = sampler.getOutput();
  const interp = sampler.getInterpolation() || 'LINEAR';
  const keys = input.getCount();
  const times = new Float64Array(keys);
  for (let i = 0; i < keys; i++) times[i] = input.getScalar(i);
  const size = output.getElementSize();
  const n = output.getCount();
  const flat = new Float64Array(n * size);
  const el = [];
  for (let i = 0; i < n; i++) {
    output.getElement(i, el);
    for (let k = 0; k < size; k++) flat[i * size + k] = el[k];
  }
  const cubic = interp === 'CUBICSPLINE';
  return { times, flat, cubic, step: interp === 'STEP', perKey: Math.round(n * size / keys / (cubic ? 3 : 1)) };
}

function slerp(a, b, u) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  let ka = 1 - u;
  let kb = u * s;
  if (d < 0.9995) {
    const th = Math.acos(Math.min(1, d));
    const sn = Math.sin(th);
    ka = Math.sin((1 - u) * th) / sn;
    kb = (Math.sin(u * th) / sn) * s;
  }
  return [0, 1, 2, 3].map((k) => ka * a[k] + kb * b[k]);
}

function sampleAt(r, t, rotation) {
  const { times, flat, perKey: P, cubic } = r;
  const at = (key, part = 1) => {
    const base = cubic ? (key * 3 + part) * P : key * P;
    return Array.from(flat.subarray(base, base + P));
  };
  const last = times.length - 1;
  if (last <= 0 || t <= times[0]) return at(0);
  if (t >= times[last]) return at(last);
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid; else hi = mid;
  }
  const td = times[hi] - times[lo];
  const u = td > 0 ? (t - times[lo]) / td : 0;
  if (r.step) return at(lo);
  if (cubic) {
    const u2 = u * u;
    const u3 = u2 * u;
    const v0 = at(lo, 1); const b0 = at(lo, 2); const a1 = at(hi, 0); const v1 = at(hi, 1);
    const out = v0.map((_, k) => (2 * u3 - 3 * u2 + 1) * v0[k] + (u3 - 2 * u2 + u) * td * b0[k] +
      (-2 * u3 + 3 * u2) * v1[k] + (u3 - u2) * td * a1[k]);
    if (rotation) {
      const l = Math.hypot(...out) || 1;
      return out.map((v) => v / l);
    }
    return out;
  }
  const a = at(lo);
  const b = at(hi);
  return rotation ? slerp(a, b, u) : a.map((v, k) => v + (b[k] - v) * u);
}

const clipDuration = (anim) => anim.listSamplers()
  .reduce((m, s) => Math.max(m, s.getInput()?.getMax([])?.[0] ?? 0), 0);

// Play each clip through and measure what moves. Returns, per clip, the
// furthest any moving vertex reached and the worst excursion past the envelope.
function measureClips(doc, anims) {
  const root = doc.getRoot();
  const nodes = root.listNodes();
  const index = new Map(nodes.map((n, i) => [n, i]));
  const parent = nodes.map((n) => {
    const p = n.getParentNode();
    return p ? index.get(p) : -1;
  });
  const rest = nodes.map((n) => ({ t: n.getTranslation(), r: n.getRotation(), s: n.getScale() }));
  const restWeights = nodes.map((n) => {
    const w = n.getWeights();
    return w.length ? w : (n.getMesh()?.getWeights() || []);
  });
  const env = SPEC.envelope;
  const eps = env.epsilon_m;
  const lo = env.gltf_bbox.min.map((v) => v - eps);
  const hi = env.gltf_bbox.max.map((v) => v + eps);
  const prims = new Map();      // node index -> geometry read once, shared by every clip
  const geometry = (i) => {
    if (prims.has(i)) return prims.get(i);
    const list = [];
    for (const prim of nodes[i].getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const n = pos.getCount();
      const p = new Float64Array(n * 3);
      const el = [];
      for (let v = 0; v < n; v++) { pos.getElement(v, el); p[v * 3] = el[0]; p[v * 3 + 1] = el[1]; p[v * 3 + 2] = el[2]; }
      const sets = [];
      for (let s = 0; prim.getAttribute(`JOINTS_${s}`); s++) {
        const J = prim.getAttribute(`JOINTS_${s}`);
        const W = prim.getAttribute(`WEIGHTS_${s}`);
        if (!W) break;
        const j = new Uint32Array(n * 4);
        const w = new Float64Array(n * 4);
        for (let v = 0; v < n; v++) {
          J.getElement(v, el); for (let k = 0; k < 4; k++) j[v * 4 + k] = el[k];
          W.getElement(v, el); for (let k = 0; k < 4; k++) w[v * 4 + k] = el[k];
        }
        sets.push({ j, w });
      }
      const targets = prim.listTargets().map((tg) => {
        const d = tg.getAttribute('POSITION');
        if (!d) return null;
        const a = new Float64Array(n * 3);
        for (let v = 0; v < n; v++) { d.getElement(v, el); a[v * 3] = el[0]; a[v * 3 + 1] = el[1]; a[v * 3 + 2] = el[2]; }
        return a;
      });
      list.push({ n, p, sets, targets });
    }
    prims.set(i, list);
    return list;
  };

  const results = [];
  for (const anim of anims) {
    const duration = clipDuration(anim);
    const channels = anim.listChannels()
      .filter((c) => c.getTargetNode() && c.getSampler() && index.has(c.getTargetNode()))
      .map((c) => ({ i: index.get(c.getTargetNode()), path: c.getTargetPath(), r: readSampler(c.getSampler()) }));
    const trs = new Set(channels.filter((c) => c.path !== 'weights').map((c) => c.i));
    const morphed = new Set(channels.filter((c) => c.path === 'weights').map((c) => c.i));
    // does a node's world transform move in this clip?
    const moves = new Array(nodes.length);
    const moving = (i) => {
      if (i < 0) return false;
      if (moves[i] === undefined) moves[i] = trs.has(i) || moving(parent[i]);
      return moves[i];
    };
    const meshes = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node.getMesh()) continue;
      const skin = node.getSkin();
      const joints = skin ? skin.listJoints().map((j) => index.get(j)) : null;
      const moved = morphed.has(i) || (joints ? joints.some(moving) : moving(i));
      if (!moved) continue;
      let ibm = null;
      if (skin) {
        const acc = skin.getInverseBindMatrices();
        ibm = joints.map((_, k) => (acc ? acc.getElement(k, []) : M4_ID));
      }
      meshes.push({ i, joints, ibm, geo: geometry(i) });
    }
    const verts = meshes.reduce((s, m) => s + m.geo.reduce((a, g) => a + g.n, 0), 0);
    const samples = verts ? Math.max(PL_MIN_SAMPLES, Math.min(PL_MAX_SAMPLES, Math.floor(PL_WORK / verts))) : 0;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let worst = null;
    for (let s = 0; s < samples; s++) {
      const t = samples > 1 ? (duration * s) / (samples - 1) : 0;
      const pose = rest.map((r) => ({ t: r.t, r: r.r, s: r.s }));
      const weights = restWeights.slice();
      for (const c of channels) {
        const v = sampleAt(c.r, t, c.path === 'rotation');
        if (c.path === 'translation') pose[c.i].t = v;
        else if (c.path === 'rotation') pose[c.i].r = v;
        else if (c.path === 'scale') pose[c.i].s = v;
        else if (c.path === 'weights') weights[c.i] = v;
      }
      const world = new Array(nodes.length);
      const worldOf = (i) => {
        if (!world[i]) {
          const local = MathUtils.compose(pose[i].t, pose[i].r, pose[i].s, new Array(16));
          world[i] = parent[i] < 0 ? local : m4mul(worldOf(parent[i]), local);
        }
        return world[i];
      };
      for (const m of meshes) {
        const w = weights[m.i] || [];
        const xf = m.joints ? m.joints.map((j, k) => m4mul(worldOf(j), m.ibm[k])) : null;
        const M = m.joints ? null : worldOf(m.i);
        for (const g of m.geo) {
          const p = [0, 0, 0];
          const q = [0, 0, 0];
          for (let v = 0; v < g.n; v++) {
            p[0] = g.p[v * 3]; p[1] = g.p[v * 3 + 1]; p[2] = g.p[v * 3 + 2];
            for (let k = 0; k < g.targets.length; k++) {
              const d = g.targets[k];
              if (!d || !w[k]) continue;
              p[0] += w[k] * d[v * 3]; p[1] += w[k] * d[v * 3 + 1]; p[2] += w[k] * d[v * 3 + 2];
            }
            if (xf) {
              q[0] = 0; q[1] = 0; q[2] = 0;
              for (const set of g.sets) {
                for (let k = 0; k < 4; k++) {
                  const wt = set.w[v * 4 + k];
                  if (!wt) continue;
                  const J = xf[set.j[v * 4 + k]];
                  if (!J) continue;
                  q[0] += wt * (J[0] * p[0] + J[4] * p[1] + J[8] * p[2] + J[12]);
                  q[1] += wt * (J[1] * p[0] + J[5] * p[1] + J[9] * p[2] + J[13]);
                  q[2] += wt * (J[2] * p[0] + J[6] * p[1] + J[10] * p[2] + J[14]);
                }
              }
            } else {
              q[0] = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12];
              q[1] = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13];
              q[2] = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
            }
            for (let a = 0; a < 3; a++) {
              if (q[a] < min[a]) min[a] = q[a];
              if (q[a] > max[a]) max[a] = q[a];
              const over = q[a] < lo[a] ? lo[a] - q[a] : q[a] > hi[a] ? q[a] - hi[a] : 0;
              if (over > (worst?.over ?? 0)) worst = { over, axis: a, value: q[a], t };
            }
          }
        }
      }
    }
    results.push({ name: anim.getName(), duration, samples, verts, min, max, worst, channels: channels.length });
  }
  return results;
}

// a mesh under this node whose UVs span the whole 0..1 square — what the city
// needs on a quad it draws onto
function fullUvs(node) {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  let meshes = 0;
  node.traverse((n) => {
    const mesh = n.getMesh();
    if (!mesh) return;
    meshes += 1;
    for (const prim of mesh.listPrimitives()) {
      const uv = prim.getAttribute('TEXCOORD_0');
      if (!uv) continue;
      for (let i = 0; i < uv.getCount(); i++) {
        const e = uv.getElement(i, [0, 0]);
        u0 = Math.min(u0, e[0]); u1 = Math.max(u1, e[0]);
        v0 = Math.min(v0, e[1]); v1 = Math.max(v1, e[1]);
      }
    }
  });
  if (!meshes) return { ok: false, why: 'has no mesh' };
  if (!Number.isFinite(u0)) return { ok: false, why: 'has no UVs' };
  const ok = u0 <= 0.002 && u1 >= 0.998 && v0 <= 0.002 && v1 >= 0.998;
  return { ok, why: ok ? '' : `UVs u ${u0.toFixed(3)}..${u1.toFixed(3)} v ${v0.toFixed(3)}..${v1.toFixed(3)}, not the full 0..1 square` };
}

const hasMesh = (node) => {
  let found = false;
  node.traverse((n) => { if (n.getMesh()) found = true; });
  return found;
};
const AXES = ['x', 'y', 'z'];
const fmt = (v) => v.map((x) => x.toFixed(2)).join(', ');

// { checks, ok, declared } — `declared` is false when the plot has no
// playlist, in which case the one check is advisory and always passes.
export async function validatePlaylist(plot, bytes) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  const anims = root.listAnimations();
  const named = anims.map((a) => a.getName()).filter(Boolean);
  const quoted = (list) => list.map((n) => `"${n}"`).join(', ');
  const list = plot?.playlist;

  if (list === undefined) {
    check('playlist', true, anims.length
      ? `none — your glb carries ${anims.length} animation(s)` +
        `${named.length ? ` (${quoted(named.slice(0, 6))}${named.length > 6 ? ', …' : ''})` : ''} and none of them plays: ` +
        'list them in `playlist` and the city plays them one at a time, changed with clip_prev / clip_next nodes'
      : 'none (optional: keyframe clips in your glb, played one at a time and changed with clip_prev / clip_next nodes — plot-spec.json `playlist`)');
    return { checks, ok: true, declared: false };
  }

  // ---- shape
  const problems = [];
  if (!Array.isArray(list) || !list.length) {
    problems.push('must be a non-empty array of { clip, title?, node? }');
  } else {
    if (list.length > PL.max_clips) problems.push(`${list.length} clips — at most ${PL.max_clips}`);
    list.forEach((e, k) => {
      const at = `entry ${k + 1}`;
      if (!e || typeof e !== 'object' || Array.isArray(e)) { problems.push(`${at} is not an object`); return; }
      const extra = Object.keys(e).filter((f) => !['clip', 'title', 'node'].includes(f));
      if (extra.length) problems.push(`${at}: unknown field ${quoted(extra)} — an entry has only clip, title and node`);
      if (typeof e.clip !== 'string' || !e.clip) problems.push(`${at}: clip must be the name of an animation in plot.glb`);
      if (e.title !== undefined && (typeof e.title !== 'string' || !e.title.trim() ||
        e.title.length > PL.title_max || PL_CTRL.test(e.title))) {
        problems.push(`${at}: title must be one line of 1-${PL.title_max} chars`);
      }
      if (e.node !== undefined && (typeof e.node !== 'string' || !e.node)) problems.push(`${at}: node must be the name of a node in plot.glb`);
    });
    const seen = new Set();
    for (const e of list) {
      if (typeof e?.clip !== 'string') continue;
      if (seen.has(e.clip)) problems.push(`"${e.clip}" is listed twice`);
      seen.add(e.clip);
    }
  }
  if (problems.length) {
    check('playlist', false, problems.slice(0, 3).join('; ') + (problems.length > 3 ? ` (+${problems.length - 3} more)` : ''));
    return { checks, ok: false, declared: true };
  }
  check('playlist', true, `${list.length}/${PL.max_clips} clips: ${list.map((e) => e.title || e.clip).join(' · ')}`);

  // ---- clips: each one exists, runs a sane length, and fights nothing
  const byName = new Map(anims.filter((a) => a.getName()).map((a) => [a.getName(), a]));
  const nodeNames = new Set(root.listNodes().map((n) => n.getName()));
  const animNodes = new Set((Array.isArray(plot.anims) ? plot.anims : []).map((a) => a?.node).filter(Boolean));
  const [minS, maxS] = PL.clip_seconds;
  const issues = [];
  const parts = [];
  const found = [];
  for (const e of list) {
    const anim = byName.get(e.clip);
    if (!anim) {
      issues.push(`"${e.clip}" is not an animation in plot.glb (it has ${named.length ? quoted(named) : 'none'})`);
      continue;
    }
    found.push(anim);
    const dur = clipDuration(anim);
    const nch = anim.listChannels().length;
    if (!(dur >= minS && dur <= maxS)) issues.push(`"${e.clip}" runs ${dur.toFixed(2)} s — a clip runs ${minS}-${maxS} s`);
    if (nch > PL.max_channels_per_clip) issues.push(`"${e.clip}" has ${nch} channels — at most ${PL.max_channels_per_clip}`);
    if (e.node !== undefined && !nodeNames.has(e.node)) issues.push(`node "${e.node}" (shown with "${e.clip}") is not in plot.glb`);
    for (const ch of anim.listChannels()) {
      const target = ch.getTargetNode()?.getName();
      if (target && animNodes.has(target)) {
        issues.push(`"${target}" is moved by "${e.clip}" and also has an anims capability — one would undo the other; pick one`);
        animNodes.delete(target);
      }
    }
    if (e.node && animNodes.has(e.node)) {
      issues.push(`"${e.node}" is shown and hidden by the playlist and also has an anims capability — pick one`);
      animNodes.delete(e.node);
    }
    parts.push(`${e.clip} ${dur.toFixed(1)} s`);
  }
  const unused = named.filter((n) => !list.some((e) => e.clip === n));
  check('clips', !issues.length, issues.length
    ? issues.slice(0, 3).join('; ') + (issues.length > 3 ? ` (+${issues.length - 3} more)` : '')
    : `${parts.join(', ')} (${minS}-${maxS} s each)` +
      (unused.length ? ` — ${unused.length} more in the glb never play${unused.length > 1 ? '' : 's'}: ${quoted(unused.slice(0, 4))}` : ''));

  // ---- controls
  const byNode = new Map(root.listNodes().map((n) => [n.getName(), n]));
  const ctl = [];
  const ctlIssues = [];
  if (list.length > 1) {
    const missing = [];
    for (const name of [PL_CONTROLS.previous, PL_CONTROLS.next]) {
      const node = byNode.get(name);
      if (!node) missing.push(name);
      else if (!hasMesh(node)) ctlIssues.push(`${name} has no mesh, so there is nothing to click`);
      else ctl.push(name);
    }
    if (missing.length) {
      ctlIssues.unshift(`${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not in plot.glb — with ${list.length} clips a visitor ` +
        `needs ${PL_CONTROLS.previous} and ${PL_CONTROLS.next}, nodes with a mesh, to change them`);
    }
  }
  const plate = byNode.get(PL_CONTROLS.title);
  const plateUv = plate ? fullUvs(plate) : null;
  if (plateUv && !plateUv.ok) ctlIssues.push(`${PL_CONTROLS.title} ${plateUv.why} — the city draws the title over the whole quad`);
  check('clip controls', !ctlIssues.length, ctlIssues.length ? ctlIssues.join('; ')
    : (list.length > 1 ? ctl.join(' + ') : 'one clip: it loops, there is nothing to change') +
      (plate ? ` + ${PL_CONTROLS.title} (the title is drawn there)` : list.length > 1 ? ` (no ${PL_CONTROLS.title}: a visitor who changes the clip sees its title in the toast)` : ''));

  // ---- motion: inside the lot, every clip, the whole way through
  const joints = new Set();
  for (const skin of root.listSkins()) for (const j of skin.listJoints()) joints.add(j);
  const measured = measureClips(doc, found);
  const out = measured.filter((m) => m.worst);
  const env = SPEC.envelope.gltf_bbox;
  const motionIssues = out.map((m) => {
    const a = m.worst.axis;
    const edge = a === 1 ? `${env.min[1]}-${env.max[1]} m up` : `±${env.max[a]} m`;
    return `"${m.name}" reaches ${AXES[a]} = ${m.worst.value.toFixed(2)} m at ${m.worst.t.toFixed(2)} s — the lot is ${edge} on ${AXES[a]}`;
  });
  if (joints.size > PL.max_joints) motionIssues.push(`${joints.size} joints across the glb's skins — at most ${PL.max_joints}`);
  const moved = measured.filter((m) => m.verts);
  const reach = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const m of moved) {
    for (let a = 0; a < 3; a++) {
      reach.min[a] = Math.min(reach.min[a], m.min[a]);
      reach.max[a] = Math.max(reach.max[a], m.max[a]);
    }
  }
  check('clip motion', !motionIssues.length, motionIssues.length ? motionIssues.slice(0, 3).join('; ')
    : moved.length
      ? `inside the lot through every clip (${moved.reduce((s, m) => s + m.samples, 0)} poses measured; ` +
        `what moves reaches min [${fmt(reach.min)}] max [${fmt(reach.max)}])${joints.size ? `, ${joints.size}/${PL.max_joints} joints` : ''}`
      : 'nothing visible moves in these clips');

  return { checks, ok: checks.every((c) => c.ok), declared: true };
}

// ---------------------------------------------------------------- media probes
//
// The published caps include an audio duration (90 s) and a screen resolution
// (1280x720). Nothing enforced either of them: the API checked extensions and
// byte sizes, CI checked neither, and submission.md listed "durations,
// resolution" among the mechanical gates. These read them.
//
// mp4 and m4a are both ISO base media files, so the numbers are a few box
// headers away and need no ffmpeg — which matters, because this has to run
// inside the submit function as well as in CI. mp3 and ogg are not ISO BMFF
// and stay size-checked only; that is stated in the check's own detail rather
// than left for a submitter to discover.
//
// AN UNREADABLE FILE IS NOT A REJECTION. A probe that cannot parse a file
// returns null and the check passes with "not probed": the browser is the real
// arbiter of playability, and a parser bug here must never be the thing that
// stops an honest plot from landing.
function* isoBoxes(buf, start, end) {
  let off = start;
  while (off + 8 <= end) {
    let size = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    let header = 8;
    if (size === 1) {                       // 64-bit extended size
      if (off + 16 > end) return;
      size = Number(buf.readBigUInt64BE(off + 8));
      header = 16;
    } else if (size === 0) {
      size = end - off;                     // "to end of file"
    }
    if (size < header || off + size > end) return;
    yield { type, start: off + header, end: off + size };
    off += size;
  }
}

const findBox = (buf, box, type) => {
  for (const b of isoBoxes(buf, box.start, box.end)) if (b.type === type) return b;
  return null;
};

// { duration_s, width, height, tracks: { video, audio } } — or null if this is
// not an ISO base media file we can read.
export function probeIsoBmff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  const root = { start: 0, end: buf.length };
  if (!findBox(buf, root, 'ftyp')) return null;
  const moov = findBox(buf, root, 'moov');
  if (!moov) return null;

  let duration_s = null;
  const mvhd = findBox(buf, moov, 'mvhd');
  if (mvhd) {
    const v = buf[mvhd.start];
    const [tsOff, durOff] = v === 1 ? [20, 24] : [12, 16];
    if (mvhd.start + durOff + (v === 1 ? 8 : 4) <= mvhd.end) {
      const timescale = buf.readUInt32BE(mvhd.start + tsOff);
      const dur = v === 1
        ? Number(buf.readBigUInt64BE(mvhd.start + durOff))
        : buf.readUInt32BE(mvhd.start + durOff);
      if (timescale > 0 && dur > 0 && dur !== 0xffffffff) duration_s = dur / timescale;
    }
  }

  let width = 0;
  let height = 0;
  const tracks = { video: 0, audio: 0 };
  for (const trak of isoBoxes(buf, moov.start, moov.end)) {
    if (trak.type !== 'trak') continue;
    const mdia = findBox(buf, trak, 'mdia');
    const hdlr = mdia && findBox(buf, mdia, 'hdlr');
    const kind = hdlr && hdlr.start + 12 <= hdlr.end
      ? buf.toString('latin1', hdlr.start + 8, hdlr.start + 12) : '';
    if (kind === 'vide') tracks.video += 1;
    if (kind === 'soun') tracks.audio += 1;
    const tkhd = findBox(buf, trak, 'tkhd');
    // width/height are the last 8 bytes of tkhd in both versions, 16.16 fixed
    if (kind === 'vide' && tkhd && tkhd.end - tkhd.start >= 8) {
      width = Math.max(width, Math.round(buf.readUInt32BE(tkhd.end - 8) / 65536));
      height = Math.max(height, Math.round(buf.readUInt32BE(tkhd.end - 4) / 65536));
    }
  }
  return { duration_s, width, height, tracks };
}

// Duration/resolution checks for a whole bundle: { "name.ext": Buffer }.
// Only files the manifest actually binds are judged against a role's caps.
export function probeMediaFiles(plot, files) {
  const M = SPEC.media;
  const checks = [];
  const base = (f) => (f || '').split('/').pop();
  const m = plot?.media || {};
  const audioName = base(m.audio?.file);
  const screenNames = new Set((m.screens || []).map((s) => base(s.file)));
  const [maxW, maxH] = M.screens.max_resolution;
  const maxAudio = M.ambient_audio.max_duration_s;

  for (const [name, buf] of Object.entries(files || {})) {
    const ext = name.split('.').pop().toLowerCase();
    const isAudio = name === audioName;
    const isScreen = screenNames.has(name);
    if (!isAudio && !isScreen) continue;                 // pictures/feed: nothing timed to check

    if (isAudio && ext !== 'm4a') {
      checks.push({ name: `probe ${name}`, ok: true,
        detail: `.${ext} is not an ISO container — size-checked only, duration not probed (cap is ${maxAudio} s; use m4a to have it verified)` });
      continue;
    }
    const info = probeIsoBmff(buf);
    if (!info) {
      checks.push({ name: `probe ${name}`, ok: true,
        detail: 'not probed — could not read the container (validated on size and extension only)' });
      continue;
    }
    const secs = info.duration_s;
    if (isAudio) {
      const ok = secs === null || secs <= maxAudio + 0.5;
      checks.push({ name: `probe ${name}`, ok,
        detail: secs === null ? 'duration not readable; size and format OK'
          : ok ? `${secs.toFixed(1)} s of ${maxAudio} s`
            : `${secs.toFixed(1)} s — over the ${maxAudio} s ambient-audio cap` });
      continue;
    }
    const fits = !info.width || !info.height || (info.width <= maxW && info.height <= maxH);
    const res = info.width && info.height ? `${info.width}x${info.height}` : 'resolution not readable';
    checks.push({ name: `probe ${name}`, ok: fits,
      detail: fits
        ? `${res}${secs === null ? '' : `, ${secs.toFixed(1)} s`} (max ${maxW}x${maxH})` +
          (info.tracks.audio ? ' — carries an audio track; screens always play silent' : '')
        : `${res} — over the ${maxW}x${maxH} screen cap` });
  }
  return { checks, ok: checks.every((c) => c.ok) };
}
