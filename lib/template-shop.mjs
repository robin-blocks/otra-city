// The city's own shopfront: the building a listing gets when it sends no
// build of its own. A directory submission is a url, a name, a sentence and a
// category — the same payload PromptFrenzy's directory takes — and the city
// turns it into a walkable shop on the category's road.
//
// v3 is a generator, not a building. v2 was one box with three hats (a
// parapet, a strip over the door, or neither), the same neon outline on every
// one, and the category's hue unless the listing sent a colour — and since
// roads ARE categories, a road was the same shop repeated. Every outside
// listing takes this path, so the template is what the city looks like. v3
// draws each shop from independent choices, all seeded from the slug:
//
//   massing    seven silhouettes: a block, a block with a tower bay, a second
//              storey, a stepped gable, a vault, an arcade with a porch, a
//              pavilion under a heavy roof with a totem in its yard
//   windows    a pair, a floor-to-head picture window, slits, a grid of panes,
//              a clerestory band — or a poster case in place of one bay
//   neon       the outline v2 gave everyone is now one of seven schemes, and
//              one of them is none at all
//   sign       four treatments (lib/template-atlas.mjs SIGN_STYLES), on the
//              fascia, on the roof, on a tower, in a gable
//   scheme     the body is no longer always the dark of the category: night,
//              ink, painted, paper, brick — and an unsent accent is the
//              category's hue moved a little, so neighbours differ
//   roof       the listing's logo built on the roof, a category mark, a mast
//              with a beacon, a tank, plant, a garden, a skylight
//   interior   shop, gallery, lab, lounge
//
// A listing's `colors`, `logo` and `images` still win wherever they apply;
// the seed only decides what the listing did not.
//
// Deterministic: the same inputs always produce the same bytes, so a template
// build can be regenerated when the template improves (`template.version` in
// plot.json says which one a plot was built with) and a dry run's verdict is
// the verdict. `avoid` is the one input that is not the listing's own: the
// massings and schemes already standing next door, so two neighbours never
// share a silhouette. It is recorded with the design, for the same reason.
//
// Everything below is built to public/docs/plot-spec.json: the 10x10x6
// envelope, the door standard (3 m rough opening at x = 0, two 1.25 m panels
// parked in the wall depth, sill and floor at 0.25 m), full 0..1 UVs on every
// media quad, no two same-facing faces on one plane, four materials, three
// lights or fewer, textures within 1024 px. It is validated by the same
// validator every submission meets — a template that failed it would be the
// city rejecting its own building — and scripts/template-check.mjs walks the
// choices above (every massing with every window layout and neon scheme,
// every roof on every massing, the rest in rotation, then a few hundred slugs
// with nothing pinned) and holds each shop it builds to it.
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsEmissiveStrength, KHRLightsPunctual } from '@gltf-transform/extensions';
import { categoryOf, hsl, DEFAULT_CATEGORY } from '../public/js/categories.mjs';
import { buildAtlas, ATLAS_SIZE, REGIONS, SIGN_STYLES } from './template-atlas.mjs';
import { voxeliseLogo, markRows } from './logo-voxels.mjs';

export const TEMPLATE_ID = 'shopfront';
export const TEMPLATE_VERSION = 3;

export const MASSINGS = ['block', 'step', 'upper', 'gable', 'vault', 'arcade', 'pavilion'];
export const WINDOWS = ['pair', 'picture', 'slits', 'grid', 'band'];
export const NEONS = ['outline', 'eave', 'frames', 'columns', 'corner', 'base', 'none'];
export const SCHEMES = ['night', 'ink', 'paint', 'paper', 'brick'];
export const INTERIORS = ['shop', 'gallery', 'lab', 'lounge'];
export const ROOFS = ['none', 'logo', 'icon', 'mast', 'tank', 'units', 'garden', 'skylight'];
export const SECONDARIES = ['tint', 'analog', 'complement', 'warm'];
export { SIGN_STYLES };
// `variant` in plot.json is the massing: the one word that says what kind of
// building this is. (v2's variants were shop / tower / awning.)
export const VARIANTS = MASSINGS;

// The picture quads a template build carries, in the order images fill them:
// pic_1 is the one the street sees, pic_2 the wall facing the door inside.
export const PICTURE_NODES = ['pic_1', 'pic_2'];

// ------------------------------------------------------------------ seeding
function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // FNV's high bits barely move for strings that differ late, and every axis
  // below hashes "<slug>/<axis>": finish with an avalanche so two axes of one
  // slug are independent draws.
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
const draw = (slug, axis) => fnv(`${slug}/${axis}`);
const unit = (slug, axis) => draw(slug, axis) / 0x100000000;
const pick = (slug, axis, list) => list[draw(slug, axis) % list.length];

/** A weighted choice that skips anything `banned` (unless that leaves nothing). */
function wpick(slug, axis, weights, banned = []) {
  let entries = Object.entries(weights).filter(([k, w]) => w > 0 && !banned.includes(k));
  if (!entries.length) entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = unit(slug, axis) * total;
  for (const [k, w] of entries) { r -= w; if (r < 0) return k; }
  return entries[entries.length - 1][0];
}

const BASE_HEIGHT = { step: 3.6, upper: 3.5, gable: 3.4, vault: 3.4, arcade: 4.3, pavilion: 3.6 };

/**
 * Every choice a shop is built from. `overrides` pins any of them (the check
 * suite walks the whole space with it; a rebuild passes back what was stored);
 * `avoid` is `{ massing: [...], scheme: [...] }` from the lots next door.
 */
export function pickDesign(slug, { hasLogo = false, customBody = false, avoid = {}, overrides = {} } = {}) {
  const s = String(slug);
  const o = overrides || {};
  const has = (list, v) => v !== undefined && list.includes(v);
  const d = {};

  d.massing = has(MASSINGS, o.massing) ? o.massing
    // a gable and a vault are cousins, so between them they get a little less
    // of the street than two unrelated massings would
    : wpick(s, 'massing', { block: 1, step: 1, upper: 1, gable: 0.75, vault: 0.75, arcade: 1, pavilion: 1 }, avoid.massing || []);
  const m = d.massing;
  d.mirror = typeof o.mirror === 'boolean' ? o.mirror : (draw(s, 'mirror') & 1) === 1;
  d.windows = has(WINDOWS, o.windows) ? o.windows : pick(s, 'windows', WINDOWS);

  // A listing that sent its own body colour keeps it: the scheme is theirs.
  d.scheme = customBody ? 'custom' : has(SCHEMES, o.scheme) ? o.scheme
    : wpick(s, 'scheme', { night: 3, ink: 2, paint: 2, brick: 2, paper: 1 }, avoid.scheme || []);
  const pale = d.scheme === 'paper' || d.scheme === 'paint';
  d.neon = has(NEONS, o.neon) ? o.neon : wpick(s, 'neon', pale
    ? { none: 2, frames: 2, eave: 2, base: 1, corner: 1 }
    : { outline: 2, eave: 2, frames: 2, columns: 1, corner: 2, base: 1 });
  d.sign = has(SIGN_STYLES, o.sign) ? o.sign : pick(s, 'sign', SIGN_STYLES);
  d.secondary = has(SECONDARIES, o.secondary) ? o.secondary : pick(s, 'secondary', SECONDARIES);
  d.interior = has(INTERIORS, o.interior) ? o.interior : pick(s, 'interior', INTERIORS);

  // An arcade IS its setback; anything else may stand back from the kerb for
  // a forecourt with awnings and planters, one time in three.
  d.setback = m === 'arcade' ? 1.5 : [0, 0.75].includes(o.setback) ? o.setback
    : pick(s, 'setback', [0, 0, 0.75]);
  d.height = m === 'block' ? ([4.3, 4.6].includes(o.height) ? o.height : pick(s, 'height', [4.3, 4.6]))
    : BASE_HEIGHT[m];
  d.offset = typeof o.offset === 'boolean' ? o.offset : (draw(s, 'offset') & 1) === 1;   // upper only
  d.canopy = typeof o.canopy === 'boolean' ? o.canopy : (draw(s, 'canopy') % 3) === 0;

  // Where the name goes. Only the low block has the headroom for a billboard
  // on its roof; everything else has one place a fascia fits.
  const billboardOk = m === 'block' && d.height === 4.3;
  d.signAt = !billboardOk ? 'fascia' : ['fascia', 'roof'].includes(o.signAt) ? o.signAt
    : pick(s, 'signAt', ['fascia', 'fascia', 'roof']);

  // Where the picture the street sees goes: up beside the sign (v2's place),
  // in a poster case that takes the place of one bay's windows, on the tower,
  // or on the totem.
  d.pic = m === 'step' ? 'tower' : m === 'pavilion' ? 'totem'
    : m !== 'block' || d.signAt === 'roof' ? 'case'
      : ['high', 'case'].includes(o.pic) ? o.pic : pick(s, 'pic', ['high', 'case']);

  // What stands on the roof — or, under a gable or a vault, in it.
  let roofs;
  if (m === 'step') roofs = { none: 1 };
  else if (m === 'gable' || m === 'vault') roofs = { icon: 3, skylight: 2, none: 1, ...(hasLogo ? { logo: 6 } : {}) };
  else if (m === 'upper' && !d.offset) roofs = { mast: 2, none: 1 };
  else if (d.signAt === 'roof') roofs = { mast: 1, none: 1 };
  else {
    roofs = { icon: 3, mast: 2, units: 1, garden: 2, skylight: 1, none: 1, ...(hasLogo ? { logo: 8 } : {}) };
    if (m !== 'block' || d.height === 4.3) roofs.tank = 2;   // a tank needs 1.4 m of sky
  }
  d.roof = has(ROOFS, o.roof) && roofs[o.roof] ? o.roof : wpick(s, 'roof', roofs);
  d.spin = typeof o.spin === 'boolean' ? o.spin : (draw(s, 'spin') % 3) === 0;
  return d;
}

// ------------------------------------------------------------------ colour
function hueOf(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  if (max - min < 0.06) return null;                     // a grey has no hue to build on
  const dl = max - min;
  const h = max === r ? ((g - b) / dl) % 6 : max === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
  return (h * 60 + 360) % 360;
}
const lumOf = (hex) => {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};
const wrap = (h) => ((h % 360) + 360) % 360;

/**
 * The colours a shop is built from. A listing's own `accent` and `primary`
 * are used exactly as sent; what it did not send comes from its category's
 * hue, moved by up to 26 degrees so a road of one category is a family of
 * colours rather than one colour, and from the scheme.
 */
function colours(slug, cat, { color, primaryColor, scheme, secondary }) {
  let hue = color ? hueOf(color) : null;
  let accent = color;
  if (!accent) {
    hue = wrap(cat.hue + (unit(slug, 'hue') * 2 - 1) * 26);
    accent = hsl(hue, 0.95, 0.6);
  }
  if (hue === null) hue = cat.hue;
  const side = (draw(slug, 'side') & 1) ? 1 : -1;
  const sec = secondary === 'analog' ? hsl(wrap(hue + 42 * side), 0.9, 0.68)
    : secondary === 'complement' ? hsl(wrap(hue + 180), 0.85, 0.72)
      : secondary === 'warm' ? '#ffe2b0' : null;        // 'tint': the atlas mixes the accent toward white
  const out = { accent, secondary: sec, primary: null, trim: null, inner: null, ground: null };
  if (scheme === 'custom') {
    out.primary = primaryColor;
    // a pale body of the listing's own choosing still needs a dark for its sign
    if (lumOf(primaryColor) > 0.42) { out.ground = hsl(hue, 0.35, 0.11); out.trim = hsl(hue, 0.3, 0.16); }
  } else if (scheme === 'ink') {
    out.primary = hsl(hue, 0.18, 0.18);
    out.inner = hsl(hue, 0.28, 0.3);
    out.trim = hsl(hue, 0.3, 0.3);
    out.ground = hsl(hue, 0.3, 0.07);
  } else if (scheme === 'paint') {
    const bh = wrap(hue + (side > 0 ? 150 : -32));
    out.primary = hsl(bh, 0.46, 0.44);
    out.inner = hsl(bh, 0.3, 0.34);
    out.trim = '#efe9dc';
    out.ground = hsl(bh, 0.4, 0.1);
  } else if (scheme === 'paper') {
    out.primary = hsl(hue, 0.18, 0.76);
    out.inner = hsl(hue, 0.14, 0.5);
    out.trim = hsl(hue, 0.3, 0.15);
    out.ground = hsl(hue, 0.35, 0.1);
  } else if (scheme === 'brick') {
    const bh = 8 + unit(slug, 'brick') * 14;
    out.primary = hsl(bh, 0.5, 0.36);
    out.inner = hsl(bh + 12, 0.3, 0.34);
    out.trim = '#e6d8be';
    out.ground = hsl(bh, 0.4, 0.09);
  } else {
    out.primary = hsl(hue, 0.34, 0.26);                  // night: v2's body, on this shop's hue
  }
  return out;
}

// ---------------------------------------------------------------- geometry
// Axis-aligned boxes and single quads, accumulated per material into one
// primitive each, so a whole facade is one draw call. Winding is glTF's
// counter-clockwise-from-outside. Structure samples the atlas at a single
// palette cell — every vertex of every face of a box shares one UV, which is
// what lets a shop be one colour-mapped mesh with no unwrapping. Art quads get
// the full 0..1 box of their region, with v = 0 along the top edge, where glTF
// (and the client, flipY = false) expects the top of the image.
class MeshBuf {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.idx = []; }

  get empty() { return this.idx.length === 0; }

  face(verts, n, uvs) {
    const base = this.pos.length / 3;
    for (const p of verts) this.pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 4; i++) this.nrm.push(n[0], n[1], n[2]);
    for (const t of uvs) this.uv.push(t[0], t[1]);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A box whose every face samples one palette cell. */
  box([x0, y0, z0], [x1, y1, z1], uv) {
    const flat = [uv, uv, uv, uv];
    this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], flat);
    this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], flat);
    this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], flat);
    this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], flat);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], flat);
    this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], flat);
  }

  /** A quad in the plane z = z facing +z, carrying a region's UVs. */
  quadZ([x0, y0], [x1, y1], z, [u0, vTop, u1, vBot]) {
    this.face(
      [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1],
      [[u0, vBot], [u1, vBot], [u1, vTop], [u0, vTop]],
    );
  }
}

const mm = (v) => Math.round(v * 1000) / 1000;

// A design is drawn once, in "canonical" coordinates, and a mirrored shop is
// the same drawing with x negated — which is why every box and quad goes
// through here rather than straight into a MeshBuf. Art is never flipped: a
// quad moves to the other side of the building and keeps its UVs, so a
// mirrored shop's sign still reads left to right.
class Kit {
  constructor(mirror, atlas) {
    this.mirror = mirror;
    this.atlas = atlas;
    this.bufs = {};
  }

  buf(name) { return (this.bufs[name] ??= new MeshBuf()); }

  /** A world x for a canonical x. */
  px(x) { return this.mirror ? -x : x; }

  box(name, [x0, y0, z0], [x1, y1, z1], key) {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
    const [a, b] = this.mirror ? [-x1, -x0] : [x0, x1];
    this.buf(name).box([mm(a), mm(y0), mm(z0)], [mm(b), mm(y1), mm(z1)], this.atlas.cell(key));
  }

  quad(name, [x0, y0], [x1, y1], z, uv) {
    const [a, b] = this.mirror ? [-x1, -x0] : [x0, x1];
    this.buf(name).quadZ([mm(a), mm(y0)], [mm(b), mm(y1)], mm(z), uv);
  }

  /** Boxes straight into a buffer in ITS OWN frame — a spun prop's geometry
   *  is centred on its node, and pixel art is never mirrored. */
  raw(name, a, b, key) {
    this.buf(name).box(a.map(mm), b.map(mm), this.atlas.cell(key));
  }
}

/** A wall rectangle with rectangular holes, as the fewest boxes that tile it. */
function wallBoxes(x0, x1, y0, y1, holes) {
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h.x0, h.x1]).filter((v) => v > x0 && v < x1)])]
    .sort((a, b) => a - b);
  const cols = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i]; const b = xs[i + 1]; const mid = (a + b) / 2;
    let spans = [[y0, y1]];
    for (const h of holes) {
      if (mid < h.x0 || mid > h.x1) continue;
      spans = spans.flatMap(([s0, s1]) => {
        if (h.y1 <= s0 || h.y0 >= s1) return [[s0, s1]];
        const out = [];
        if (h.y0 > s0) out.push([s0, h.y0]);
        if (h.y1 < s1) out.push([h.y1, s1]);
        return out;
      });
    }
    const key = JSON.stringify(spans);
    const last = cols[cols.length - 1];
    if (last && last.key === key) last.b = b;
    else cols.push({ a, b, spans, key });
  }
  return cols.flatMap((c) => c.spans.map(([s0, s1]) => [c.a, s0, c.b, s1]));
}

/** The glazing for one bay: holes in canonical x within [a, b]. */
function windowHoles(layout, [a, b], Hb) {
  const w = b - a;
  if (w < 0.55) return [];
  const cap = Hb - 0.35;
  const hole = (x0, x1, y0, y1) => ({ x0: mm(x0), x1: mm(x1), y0, y1: mm(y1) });
  if (layout === 'picture') return [hole(a, b, 0.5, Math.min(3.2, cap))];
  if (layout === 'band') return [hole(a, b, 2.25, Math.min(3.05, cap))];
  if (layout === 'slits') {
    const n = Math.max(1, Math.floor((w + 0.35) / 0.85));
    const sw = 0.5;
    const gap = n > 1 ? (w - n * sw) / (n - 1) : 0;
    const off = n > 1 ? 0 : (w - sw) / 2;
    return Array.from({ length: n }, (_, i) =>
      hole(a + off + i * (sw + gap), a + off + i * (sw + gap) + sw, 0.7, Math.min(3.25, cap)));
  }
  if (layout === 'grid') {
    const n = Math.max(1, Math.floor((w + 0.2) / 0.95));
    const pw = 0.75; const g = 0.2;
    const s = a + (w - (n * pw + (n - 1) * g)) / 2;
    return [[1.15, 1.9], [2.1, 2.85]].flatMap(([y0, y1]) =>
      Array.from({ length: n }, (_, i) => hole(s + i * (pw + g), s + i * (pw + g) + pw, y0, y1)));
  }
  return [hole(a, b, 1.2, Math.min(3.0, cap))];
}

// --------------------------------------------------------------- pixel art
// What stands on a roof when the listing sent no logo: a mark for its
// category, cut from blocks the same way a logo is. Rows read top to bottom.
const ICONS = {
  frame: ['#########', '#.......#', '#.....#.#', '#..#....#', '#.###.#.#', '#########'],
  play: ['#########', '#.......#', '#..#....#', '#..###..#', '#..#....#', '#.......#', '#########'],
  bars: ['......#..', '..#...#..', '..#.#.#..', '#.#.#.#.#', '#.#.#.#.#', '#.#.#.#.#'],
  letter: ['..###..', '.#...#.', '#.....#', '#######', '#.....#', '#.....#'],
  robot: ['....#....', '.#######.', '.#.....#.', '.#.#.#.#.', '.#.....#.', '.#.###.#.', '.#######.'],
  bubble: ['.#######.', '#.......#', '#.#.#.#.#', '#.......#', '.#######.', '...##....', '..#......'],
  code: ['..#...#.#..', '.#...#...#.', '#....#....#', '.#..#....#.', '..#.#...#..'],
  check: ['........#', '.......##', '#.....##.', '##...##..', '.##.##...', '..###....', '...#.....'],
  chart: ['......##', '......##', '...##.##', '...##.##', '##.##.##', '##.##.##', '########'],
  mic: ['..###..', '..###..', '#.###.#', '#.###.#', '.#####.', '...#...', '..###..'],
  star: ['....#....', '...###...', '#########', '.#######.', '..#####..', '.###.###.', '##.....##'],
  gem: ['...#...', '..###..', '.#####.', '#######', '.#####.', '..###..', '...#...'],
  bolt: ['....##', '...##.', '..##..', '.#####', '...##.', '..##..', '.##...'],
};
const CATEGORY_ICONS = {
  'image-generation': ['frame', 'star'],
  'video-generation': ['play', 'bolt'],
  'text-generation': ['letter', 'gem'],
  'audio-generation': ['bars', 'star'],
  'prompt-tools': ['star', 'bolt'],
  agents: ['robot', 'bolt'],
  chatbots: ['bubble', 'gem'],
  'code-assist': ['code', 'bolt'],
  productivity: ['check', 'gem'],
  'data-analysis': ['chart', 'gem'],
  'voice-cloning': ['mic', 'bars'],
  other: ['gem', 'star', 'bolt'],
};

/** A bitmap as the same { cols, rows, runs } a voxelised logo is. */
function bitmapRuns(rowsOf) {
  const cols = Math.max(...rowsOf.map((r) => r.length));
  const runs = [];
  rowsOf.forEach((row, gy) => {
    let gx = 0;
    while (gx < row.length) {
      if (row[gx] !== '#') { gx++; continue; }
      let len = 1;
      while (gx + len < row.length && row[gx + len] === '#') len++;
      runs.push([gx, gy, len]);
      gx += len;
    }
  });
  return { cols, rows: rowsOf.length, runs };
}

// ------------------------------------------------------------------ design
// Dimensions in metres, glTF axes: x across the frontage, y up, +z toward the
// street. Walls are 0.25 m thick. The front wall's street face is the facade
// line, z = 4.75, less the setback; the 0.25 m in front of that is the signage
// zone, where fascias and neon live.
const FACADE = 4.75;     // the facade line, and the half-width of a full body
const BACK = -4.75;
const T = 0.25;          // wall thickness
const SILL = 0.25;       // floor top / door sill
const DOOR_HALF = 1.5;   // 3 m rough opening
const DOOR_TOP = SILL + 3;
const PROUD = 0.04;      // how far lit panels stand off the wall (> 2 mm rule)
const SIGN_ASPECT = REGIONS.sign[3] / REGIONS.sign[2];   // type is never stretched
const PIC_ASPECT = REGIONS.plate[3] / REGIONS.plate[2];  // an og:image's shape
const SKY = 5.95;        // nothing is built above this (the envelope is 6)

export function buildTemplate({
  slug, category, color = null, images = 0,
  name = '', tagline = '', builder = '', url = '', logo = null, primaryColor = null,
  avoid = null, design = null,
} = {}) {
  const cat = categoryOf(category) || categoryOf(DEFAULT_CATEGORY);
  const logoPixels = logo ? voxeliseLogo(logo) : null;
  const d = pickDesign(slug, {
    hasLogo: !!logoPixels, customBody: !!primaryColor, avoid: avoid || {}, overrides: design || {},
  });
  const col = colours(String(slug), cat, { color, primaryColor, scheme: d.scheme, secondary: d.secondary });
  let host = '';
  try { host = url ? new URL(url).host.replace(/^www\./, '') : ''; } catch { host = ''; }

  const atlas = buildAtlas({
    name, tagline, builder, host, category: cat.id, logoPixels, signStyle: d.sign,
    primary: col.primary, accent: col.accent, secondary: col.secondary,
    trim: col.trim, inner: col.inner, ground: col.ground,
  });
  const k = new Kit(d.mirror, atlas);
  const region = (n) => atlas.uv(n);
  const FULL_UV = [0, 0, 1, 1];
  const anims = [];
  const lights = [];
  const nodeAt = {};        // node name -> translation, for the one prop that spins

  const m = d.massing;
  const Hb = d.height;                       // top of the walls
  const zF = FACADE - d.setback;             // the front wall's street face
  const zI = zF - T;                         // and its inner face
  const bx0 = -FACADE;
  const bx1 = m === 'pavilion' ? 2.5 : FACADE;
  const roofT = m === 'pavilion' ? 0.9 : T;
  const roofTop = Hb + roofT;
  // the front-most structural plane: the roof edge, and what a fascia hangs on
  const zE = m === 'arcade' ? FACADE : m === 'pavilion' && d.setback ? zF + 0.5 : zF;
  const rx0 = bx0 + T;                       // the room
  const rx1 = bx1 - T;
  const zWall = BACK + T + 0.02;             // art on the back wall

  // A picture node must carry FULL 0..1 UVs — the client maps the image across
  // the whole quad — so it cannot also show a region of the atlas. With a
  // picture: a media node. Without: the same rectangle as art, showing the "a
  // picture goes here" plate.
  const picture = (i, [x0, y0], [x1, y1], z) => {
    if (i < images) k.quad(PICTURE_NODES[i], [x0, y0], [x1, y1], z, FULL_UV);
    else k.quad('panel', [x0, y0], [x1, y1], z, region('plate'));
  };
  /** The name: a backer that stands off `z`, and the sign on it. */
  const signOn = (cx, y0, w, z) => {
    const h = w * SIGN_ASPECT;
    k.box('voxel', [cx - w / 2 - 0.1, y0 - 0.1, z], [cx + w / 2 + 0.1, y0 + h + 0.1, z + 0.1], 'trim');
    k.quad('sign', [cx - w / 2, y0], [cx + w / 2, y0 + h], z + 0.14, region('sign'));
    return y0 + h + 0.1;
  };

  // ------------------------------------------------------------- the shell
  // Side and back walls stop at the front wall's back face so no two boxes
  // share a plane facing the same way.
  k.box('voxel', [bx0, 0, BACK], [bx0 + T, Hb, zI], 'wall');
  k.box('voxel', [bx1 - T, 0, BACK], [bx1, Hb, zI], 'wall');
  k.box('voxel', [rx0, 0, BACK], [rx1, Hb, BACK + T], 'wall_dark');
  const gabled = m === 'gable' || m === 'vault';
  k.box('voxel', [bx0, Hb, BACK], [m === 'pavilion' ? FACADE : bx1, roofTop, zE], gabled ? 'wall' : 'trim');
  k.box('voxel', [rx0, 0, BACK + T], [rx1, SILL, zI], 'floor');

  // The front wall: the door, and whatever glazing the bays carry. The link
  // plaque hangs beside the door on the left bay, so glazing that comes down
  // to the floor starts clear of it.
  const lowSill = d.windows === 'picture' || d.windows === 'slits';
  const bayL = [bx0 + 0.4, lowSill ? -2.45 : -1.85];
  const bayR = [1.85, bx1 - 0.4];
  const winL = windowHoles(d.windows, bayL, Hb);
  const winR = d.pic === 'case' ? [] : windowHoles(d.windows, bayR, Hb);
  const windows = [...winL, ...winR];
  const door = { x0: -DOOR_HALF, x1: DOOR_HALF, y0: 0, y1: DOOR_TOP };
  for (const [x0, y0, x1, y1] of wallBoxes(bx0, bx1, 0, Hb, [door, ...windows])) {
    k.box('voxel', [x0, y0, zI], [x1, y1, zF], 'wall');
  }
  // glass sits in the middle of the wall depth: coplanar with neither face
  for (const w of windows) k.box('glass', [w.x0, w.y0, zI + 0.1], [w.x1, w.y1, zF - 0.1], 'white');
  /** One bay's glazing as a single extent, for a sill or an awning. */
  const extent = (holes) => (holes.length ? {
    x0: Math.min(...holes.map((h) => h.x0)), x1: Math.max(...holes.map((h) => h.x1)),
    y0: Math.min(...holes.map((h) => h.y0)), y1: Math.max(...holes.map((h) => h.y1)),
  } : null);
  const bays = [extent(winL), extent(winR)].filter(Boolean);

  // the sill that carries the step out to the kerb; a shop that stands back
  // has a forecourt the full width of the lot instead
  if (d.setback) {
    k.box('voxel', [-DOOR_HALF, 0, zI], [DOOR_HALF, SILL, zF], 'floor_walk');
    k.box('voxel', [-FACADE, 0, zF], [FACADE, SILL, 4.99], 'floor_walk');
  } else {
    k.box('voxel', [-DOOR_HALF, 0, zI], [DOOR_HALF, SILL, 4.99], 'floor_walk');
  }
  // door: two panels parked in the wall depth, meeting at x = 0. Never
  // mirrored — L is the panel on -X whichever way the shop faces.
  k.raw('doorL', [-1.25, SILL, zI + 0.05], [0, DOOR_TOP, zF - 0.05], 'counter');
  k.raw('doorR', [0, SILL, zI + 0.05], [1.25, DOOR_TOP, zF - 0.05], 'counter');
  // the lintel over the door, the one thing every shop has that pulses
  k.box('lintel', [-DOOR_HALF, DOOR_TOP + 0.1, zF], [DOOR_HALF, DOOR_TOP + 0.3, zF + 0.15], 'accent');
  anims.push({ type: 'pulse', node: 'lintel', period: mm(2.2 + unit(slug, 'pulse') * 1.4), depth: 0.35 });
  // the plaque beside the door, at hand height — the client makes any link_*
  // node interactable and opens the plot's url
  k.quad('link', [-2.3, 0.62], [-1.6, 0.97], zF + PROUD, region('link'));

  // --------------------------------------------------------------- neon
  // `edge` is the lit line along the top of a run of wall; each massing calls
  // it for its own roofline, so one scheme draws seven different outlines.
  const N = d.neon;
  const lined = N === 'outline' || N === 'eave' || N === 'corner';
  const edge = (x0, x1, y, z, h = 0.15) => {
    if (!lined) return;
    const a = N === 'corner' ? Math.min(x0, 0) : x0;
    const b = N === 'corner' ? Math.min(x1, 0) : x1;
    k.box('neon', [a, y, z], [b, y + h, z + 0.15], 'accent');
  };
  /** A vertical lit line. `side` is -1 for the left of the building. */
  const post = (x0, x1, y0, y1, z, side) => {
    if (N === 'outline' || (N === 'corner' && side < 0)) k.box('neon', [x0, y0, z], [x1, y1, z + 0.15], 'accent');
  };

  // the base roofline and the corners, on the front-most plane
  const eaveTop = roofTop;
  if (!gabled) {
    post(bx0, bx0 + 0.2, SILL, eaveTop + 0.15, zE, -1);
    if (m !== 'pavilion') post(bx1 - 0.2, bx1, SILL, eaveTop + 0.15, zE, 1);
    if (m === 'step') edge(-1.75, bx1 - 0.2, eaveTop, zE);
    else edge(bx0 + 0.2, (m === 'pavilion' ? FACADE : bx1 - 0.2), eaveTop, zE);
  } else {
    post(bx0, bx0 + 0.2, SILL, roofTop, zE, -1);
    post(bx1 - 0.2, bx1, SILL, roofTop, zE, 1);
  }
  if (lined) {
    // a line under each bay's glass, so the frontage is lit at waist height
    for (const b of bays) k.box('neon', [b.x0, b.y0 - 0.12, zF], [b.x1, b.y0 - 0.04, zF + 0.15], 'secondary');
  } else if (N !== 'frames') {
    for (const b of bays) k.box('voxel', [b.x0 - 0.05, b.y0 - 0.1, zF], [b.x1 + 0.05, b.y0, zF + 0.06], 'trim');
  }
  if (N === 'frames') {
    // Everything fixed to the wall has its back in the wall's plane, so two
    // such things may touch but never overlap: the four bars of a frame meet
    // at their ends, and a framed window has no separate sill.
    const t = 0.07;
    for (const w of windows) {
      k.box('neon', [w.x0 - t, w.y0 - t, zF], [w.x0, w.y1 + t, zF + 0.08], 'accent');
      k.box('neon', [w.x1, w.y0 - t, zF], [w.x1 + t, w.y1 + t, zF + 0.08], 'accent');
      k.box('neon', [w.x0, w.y1, zF], [w.x1, w.y1 + t, zF + 0.08], 'accent');
      k.box('neon', [w.x0, w.y0 - t, zF], [w.x1, w.y0, zF + 0.08], 'accent');
    }
    k.box('neon', [-DOOR_HALF - t, SILL, zF], [-DOOR_HALF, DOOR_TOP, zF + 0.08], 'secondary');
    k.box('neon', [DOOR_HALF, SILL, zF], [DOOR_HALF + t, DOOR_TOP, zF + 0.08], 'secondary');
  }
  if (N === 'columns') {
    // four lit bars: the corners full height, the door jambs to the lintel
    const zc = m === 'arcade' ? FACADE : zF;
    k.box('neon', [bx0 + 0.1, SILL, zc], [bx0 + 0.24, Hb - 0.05, zc + 0.15], 'accent');
    if (m !== 'pavilion') k.box('neon', [bx1 - 0.24, SILL, zc], [bx1 - 0.1, Hb - 0.05, zc + 0.15], 'accent');
    k.box('neon', [-DOOR_HALF - 0.1, SILL, zF], [-DOOR_HALF, DOOR_TOP + 0.3, zF + 0.15], 'secondary');
    k.box('neon', [DOOR_HALF, SILL, zF], [DOOR_HALF + 0.1, DOOR_TOP + 0.3, zF + 0.15], 'secondary');
  }
  if (N === 'base') {
    // a glow along the foot of the building, either side of the door
    const y = d.setback ? SILL : 0.05;
    k.box('neon', [bx0, y, zF], [-DOOR_HALF, y + 0.08, zF + 0.1], 'accent');
    k.box('neon', [DOOR_HALF, y, zF], [bx1, y + 0.08, zF + 0.1], 'accent');
  }

  // ------------------------------------------------------------ the massing
  // What makes each silhouette, the sign, and the picture the street sees.
  let pad = null;           // where a roof feature may stand: { x0, x1, z, y, h }
  let emblem = null;        // or, under a gable, where a mark goes: { y0, y1, w }
  const poster = () => {
    // a poster case in place of the right bay's glazing, at eye level
    const w = Math.min(2.4, bx1 - 0.45 - 1.9);
    const h = w * PIC_ASPECT;
    k.box('voxel', [1.9 - 0.08, 1.35 - 0.08, zF], [1.9 + w + 0.08, 1.35 + h + 0.08, zF + 0.03], 'trim');
    picture(0, [1.9, 1.35], [1.9 + w, 1.35 + h], zF + 0.05);
    if (N === 'frames') {
      k.box('neon', [1.9 - 0.15, 1.35 - 0.15, zF], [1.9 - 0.08, 1.35 + h + 0.15, zF + 0.08], 'accent');
      k.box('neon', [1.9 + w + 0.08, 1.35 - 0.15, zF], [1.9 + w + 0.15, 1.35 + h + 0.15, zF + 0.08], 'accent');
    }
  };

  if (m === 'block') {
    if (d.signAt === 'roof') {
      // a billboard standing on the roof's front edge
      const w = 4.6;
      const y0 = roofTop + 0.35;
      k.box('voxel', [-1.6, roofTop, zF - 0.26], [-1.48, y0 - 0.1, zF - 0.14], 'trim');
      k.box('voxel', [1.48, roofTop, zF - 0.26], [1.6, y0 - 0.1, zF - 0.14], 'trim');
      signOn(0, y0, w, zF - 0.3);
      pad = { x0: 3.2, x1: 4.5, z: zF - 1.2, y: roofTop, h: SKY - roofTop };
    } else {
      signOn(0, DOOR_TOP + 0.4, Hb < 4.5 ? 4.8 : 5.2, zF);
      pad = { x0: -4.3, x1: 4.3, z: zF, y: roofTop, h: SKY - roofTop };
    }
    if (d.pic === 'case') poster();
    else picture(0, [2.85, 3.55], [4.35, 4.34], zF + PROUD);
    if (d.canopy && !d.setback) {
      k.box('neon', [-2.6, DOOR_TOP + 0.3, zF + 0.15], [2.6, DOOR_TOP + 0.4, 4.99], 'secondary');
    }
  } else if (m === 'step') {
    // a tower bay on the left, a low wing with the name standing on it
    const tx1 = -1.75;
    const tTop = 5.55;
    k.box('voxel', [bx0, roofTop, zF - 4], [tx1, tTop, zF], 'wall');
    k.box('voxel', [bx0, tTop, zF - 4.1], [tx1 + 0.1, tTop + 0.25, zF], 'trim');
    post(bx0, bx0 + 0.2, roofTop + 0.15, tTop + 0.25, zF, -1);
    post(tx1 - 0.2, tx1, roofTop + 0.15, tTop + 0.25, zF, 1);
    edge(bx0, tx1, tTop + 0.25, zF);
    // lit slits in the tower's flank, seen across the wing's roof
    for (const z of [zF - 1.2, zF - 2.3, zF - 3.4]) {
      k.box('neon', [tx1, roofTop + 0.4, z], [tx1 + 0.04, tTop - 0.3, z + 0.35], 'lit');
    }
    // between the tower's two corner posts, not under them
    const w = 2.4;
    const h = w * PIC_ASPECT;
    const y0 = roofTop + 0.18;
    k.box('voxel', [-4.52, y0 - 0.07, zF], [-4.45 + w + 0.07, y0 + h + 0.07, zF + 0.03], 'trim');
    picture(0, [-4.45, y0], [-4.45 + w, y0 + h], zF + 0.05);
    const sy = roofTop + 0.35;
    k.box('voxel', [-0.1, roofTop, zF - 0.26], [0.02, sy - 0.1, zF - 0.14], 'trim');
    k.box('voxel', [2.98, roofTop, zF - 0.26], [3.1, sy - 0.1, zF - 0.14], 'trim');
    signOn(1.5, sy, 4.6, zF - 0.3);
  } else if (m === 'upper') {
    // a second storey, set back behind a ledge, with the name across it
    const ux0 = d.offset ? bx0 : -3.25;
    const ux1 = d.offset ? 1.75 : 3.25;
    const zU = zF - 0.75;
    const uTop = 5.55;
    k.box('voxel', [ux0, roofTop, zU - 3.5], [ux1, uTop, zU], 'wall');
    k.box('voxel', [ux0 - (d.offset ? 0 : 0.15), uTop, zU - 3.6], [ux1 + 0.15, uTop + 0.25, zU], 'trim');
    k.box('voxel', [bx0, roofTop, zF - 0.2], [bx1, roofTop + 0.2, zF], 'trim');      // the ledge's kerb
    post(ux0, ux0 + 0.15, roofTop, uTop, zU, -1);
    post(ux1 - 0.15, ux1, roofTop, uTop, zU, 1);
    edge(ux0, ux1, uTop + 0.25, zU);
    const cx = (ux0 + ux1) / 2;
    signOn(cx, roofTop + 0.6, 5.2, zU);
    // a lit slit either side of the name
    k.box('neon', [ux0 + 0.22, roofTop + 0.5, zU], [ux0 + 0.44, uTop - 0.35, zU + 0.04], 'lit');
    k.box('neon', [ux1 - 0.44, roofTop + 0.5, zU], [ux1 - 0.22, uTop - 0.35, zU + 0.04], 'lit');
    poster();
    pad = d.offset
      ? { x0: 2.05, x1: 4.55, z: zF - 0.3, y: roofTop, h: SKY - roofTop }
      : { x0: 3.5, x1: 4.6, z: zF - 1.4, y: roofTop, h: SKY - roofTop };
  } else if (gabled) {
    // a stepped roof, gable to the street: straight for a gable, an arc for a
    // vault. Six courses take it to the top of the envelope.
    const hw = m === 'gable' ? [4.75, 4.05, 3.35, 2.65, 1.95, 1.25] : [4.75, 4.6, 4.3, 3.85, 3.15, 1.9];
    const sh = 0.375;
    hw.forEach((w, i) => {
      const y = roofTop + i * sh;
      k.box('voxel', [-w, y, BACK], [w, y + sh, zF], 'wall');
      // each tread carries a lit line on its front edge
      const next = hw[i + 1] ?? 0;
      const top = y + sh;
      if (i < hw.length - 1) {
        edge(-w, -next, top, zF - 0.15, 0.1);
        edge(next, w, top, zF - 0.15, 0.1);
      } else {
        edge(-w, w, top, zF - 0.15, 0.08);
      }
    });
    signOn(0, roofTop + 0.2, 4.2, zF);
    emblem = { y0: roofTop + 1.2, y1: roofTop + 2.1, w: m === 'gable' ? 1.1 : 1.9 };
    poster();
  } else if (m === 'arcade') {
    // the wall stands back under its own roof; a beam on four columns carries
    // the name out at the building line
    k.box('voxel', [-FACADE, 3.45, FACADE - T], [FACADE, Hb, FACADE], 'wall');
    for (const [x0, x1] of [[-4.75, -4.35], [-2.25, -1.85], [1.85, 2.25], [4.35, 4.75]]) {
      k.box('voxel', [x0, SILL, FACADE - 0.4], [x1, 3.45, FACADE], 'wall');
    }
    if (N === 'columns') {
      for (const x of [-2.05, 2.05]) k.box('neon', [x - 0.07, SILL, FACADE], [x + 0.07, 3.4, FACADE + 0.15], 'accent');
    }
    signOn(0, 3.5, 5.2, FACADE);
    poster();
    pad = { x0: -4.3, x1: 4.3, z: FACADE, y: roofTop, h: SKY - roofTop };
  } else {
    // pavilion: a narrow body under a deep roof that runs on over a side
    // yard, where a totem carries the picture
    k.box('voxel', [FACADE - T, 0, zF - T], [FACADE, Hb, zF], 'wall');               // the yard's one column
    const tz = zF - 1.1;
    k.box('voxel', [2.95, 0, tz], [4.55, 3.3, tz + T], 'trim');
    const w = 1.4;
    const h = w * PIC_ASPECT;
    picture(0, [3.05, 2.4], [3.05 + w, 2.4 + h], tz + T + 0.05);
    for (let i = 0; i < 4; i++) {
      k.box('neon', [3.15, 0.5 + i * 0.45, tz + T], [4.35, 0.6 + i * 0.45, tz + T + 0.05], i % 2 ? 'secondary' : 'accent');
    }
    // a tree at the back of the yard
    k.box('voxel', [3.2, 0, zF - 4.2], [4.4, 0.45, zF - 3.0], 'counter');
    k.box('voxel', [3.7, 0.45, zF - 3.7], [3.9, 1.5, zF - 3.5], 'counter');
    k.box('voxel', [3.2, 1.5, zF - 4.2], [4.4, 2.5, zF - 3.0], 'plant');
    k.box('voxel', [3.45, 2.5, zF - 3.95], [4.15, 3.0, zF - 3.25], 'plant_dark');
    signOn(0, Hb + 0.08, 4.3, zE);
    pad = { x0: -4.3, x1: 4.3, z: zE, y: roofTop, h: SKY - roofTop };
  }

  // --------------------------------------------------------- the forecourt
  // A shop that stands back gets awnings over its glass and planters at its
  // corners. (An arcade's forecourt is its porch.)
  if (d.setback && m !== 'arcade') {
    for (const b of bays) {
      if (b.y1 > 3.28) continue;
      k.box('voxel', [b.x0 - 0.15, 3.34, zF], [b.x1 + 0.15, 3.46, zF + 0.8], 'awning');
      k.box('voxel', [b.x0 - 0.15, 3.16, zF + 0.72], [b.x1 + 0.15, 3.34, zF + 0.8], 'awning');
    }
    // clear of the corner posts and the foot-of-the-wall glow, which stand
    // on the same paving
    for (const x of [bx0 + 0.3, bx1 - 1.2]) {
      if (m === 'pavilion' && x > 0) continue;
      k.box('voxel', [x, SILL, zF + 0.2], [x + 0.9, SILL + 0.4, zF + 0.7], 'counter');
      k.box('voxel', [x + 0.08, SILL + 0.4, zF + 0.26], [x + 0.42, SILL + 0.85, zF + 0.64], 'plant');
      k.box('voxel', [x + 0.48, SILL + 0.4, zF + 0.26], [x + 0.82, SILL + 0.7, zF + 0.64], 'plant_dark');
    }
  }

  // ---------------------------------------------------------------- inside
  // The room reads as occupied through the windows, which is the whole point
  // of having windows. Whatever the fittings, the middle is kept clear from
  // the door to the back wall, and nothing stands against that wall's foot.
  const wide = rx1 >= 4;                        // a pavilion has no right-hand side to furnish
  const zMax = zI - 2.2;                        // fittings stop short of the front wall
  const fit = d.interior;
  if (fit === 'shop') {
    k.box('voxel', [-4.5, SILL, -2.9], [-2.9, SILL + 0.95, Math.min(0.9, zI - 3.6)], 'counter');
    k.box('neon', [-4.5, SILL + 0.95, -2.9], [-2.9, SILL + 1.0, Math.min(0.9, zI - 3.6)], 'accent_dim');
    if (wide) {
      const stock = ['stock_a', 'stock_b', 'stock_c'];
      [1.15, 2.05, 2.95].filter((y) => y + 0.7 < Hb).forEach((shelfY, si) => {
        k.box('voxel', [3.05, shelfY, -3.0], [4.5, shelfY + 0.08, Math.min(1.8, zMax)], 'counter');
        for (let i = 0; i < 4; i++) {
          const z0 = -2.8 + i * 1.1;
          if (z0 + 0.72 > Math.min(1.8, zMax)) break;
          k.box('voxel', [3.25, shelfY + 0.08, z0], [4.3, shelfY + 0.55, z0 + 0.72], stock[(si + i) % stock.length]);
        }
      });
    }
  } else if (fit === 'gallery') {
    // plinths down one side, each with something lit on it, and a bench
    const xs = wide ? 3.4 : -3.9;
    ['accent', 'secondary', 'accent_dim'].forEach((key, i) => {
      const z = -3.0 + i * 1.9;
      if (z + 0.7 > (wide ? zMax : zI - 3.0)) return;      // on the left, stop short of the plinth
      k.box('voxel', [xs, SILL, z], [xs + 0.7, SILL + 0.9, z + 0.7], 'counter');
      k.box('neon', [xs + 0.15, SILL + 0.9, z + 0.15], [xs + 0.55, SILL + 1.3 + (i % 2) * 0.25, z + 0.55], key);
    });
    if (wide) k.box('voxel', [-4.3, SILL, -3.2], [-3.7, SILL + 0.45, -1.0], 'stock_c');
  } else if (fit === 'lab') {
    // benches along the walls with screens on them
    const desk = (x0, x1, faceRight) => {
      k.box('voxel', [x0, SILL, -3.4], [x1, SILL + 0.78, Math.min(-0.2, zMax)], 'counter');
      [-3.1, -2.0, -0.95].forEach((z, i) => {
        if (z + 0.6 > Math.min(-0.2, zMax)) return;
        const sx = faceRight ? x0 + 0.12 : x1 - 0.2;
        k.box('neon', [sx, SILL + 0.88, z], [sx + 0.08, SILL + 1.36, z + 0.6], i % 2 ? 'secondary' : 'lit');
      });
    };
    desk(-4.5, -3.65, true);
    if (wide) desk(3.65, 4.5, false);
  } else {
    // lounge: a corner sofa, a low table with a lit top, a standing lamp
    k.box('voxel', [-4.5, SILL, -4.3], [-3.7, SILL + 0.45, -1.6], 'stock_c');
    k.box('voxel', [-3.7, SILL, -4.3], [-1.9, SILL + 0.45, -3.5], 'stock_c');
    k.box('voxel', [-4.5, SILL + 0.45, -4.3], [-4.2, SILL + 0.95, -1.6], 'counter');
    k.box('voxel', [-3.2, SILL, -2.7], [-2.2, SILL + 0.38, -1.9], 'counter');
    k.box('neon', [-3.1, SILL + 0.38, -2.6], [-2.3, SILL + 0.42, -2.0], 'accent_dim');
    if (wide) {
      k.box('voxel', [4.0, SILL, -3.9], [4.12, SILL + 1.7, -3.78], 'counter');
      k.box('neon', [3.86, SILL + 1.7, -4.04], [4.26, SILL + 2.05, -3.64], 'glow');
    }
  }

  // The card facing the door, on the left of the back wall — what the kerb
  // board says, said again where someone who came in can read it — and the
  // second picture beside it. Both shrink to fit a low room.
  const artTop = Hb - 0.15;
  const panelW = Math.min(3.2, (artTop - 1.3) / (REGIONS.panel[3] / REGIONS.panel[2]));
  const panelH = panelW * (REGIONS.panel[3] / REGIONS.panel[2]);
  k.quad('panel', [-4.3, 1.3], [-4.3 + panelW, 1.3 + panelH], zWall, region('panel'));
  {
    const x0 = -4.3 + panelW + 0.3;
    const room = rx1 - 0.2 - x0;
    const w = Math.min(4.0, room, (artTop - 1.3) / PIC_ASPECT);
    const h = w * PIC_ASPECT;
    const px = x0 + (room - w) / 2;
    picture(1, [px, 1.3], [px + w, 1.3 + h], zWall);
  }

  // The plinth stands just inside the left window: it keeps the back wall
  // clear, and it puts the mark where someone walking past can see it lit
  // through the glass. The logo itself goes on the ROOF when the design says
  // so; the plinth then carries the flat mark.
  const plinthTop = SILL + 0.55;
  const PX = -2.6;
  const PZ = zI - 1.9;
  k.box('voxel', [PX - 0.9, SILL, PZ - 0.9], [PX + 0.9, plinthTop, PZ + 0.9], 'counter');
  k.box('neon', [PX - 0.95, plinthTop, PZ - 0.95], [PX + 0.95, plinthTop + 0.06, PZ + 0.95], 'accent');

  /** Pixel art as blocks: a logo's runs or an icon's, standing at world cx. */
  const blocks = (name, art, cx, yTop, z0, z1, cell, key) => {
    const ox = cx - (art.cols * cell) / 2;
    for (const [gx, gy, len] of art.runs) {
      k.raw(name, [ox + gx * cell, yTop - (gy + 1) * cell, z0], [ox + (gx + len) * cell, yTop - gy * cell, z1], key);
    }
  };
  const logoOnRoof = !!logoPixels && d.roof === 'logo';
  if (logoPixels && !logoOnRoof) {
    const cell = Math.min(1.7 / logoPixels.rows, 2.3 / logoPixels.cols, (Hb - plinthTop - 0.6) / logoPixels.rows);
    blocks('logo', logoPixels, k.px(PX), plinthTop + 0.3 + logoPixels.rows * cell, PZ - 0.15, PZ + 0.15, cell, 'accent');
  } else {
    // the flat mark on a board, standing ON the neon cap so its underside is
    // not in the cap's plane
    const s = 1.3;
    const y = plinthTop + 0.06;
    k.box('voxel', [PX - s / 2 - 0.06, y, PZ - 0.02], [PX + s / 2 + 0.06, y + s + 0.12, PZ + 0.1], 'trim');
    k.quad('panel', [PX - s / 2, y + 0.06], [PX + s / 2, y + 0.06 + s], PZ - 0.06, region('logo'));
  }

  // a neon skirting along the back wall, so the room carries the accent, and
  // the ceiling light — a panel, a pair of strips, or three pendants
  k.box('neon', [rx0 + 0.05, SILL, BACK + T], [rx1 - 0.05, SILL + 0.08, BACK + T + 0.06], 'accent');
  const ceiling = pick(slug, 'ceiling', ['panel', 'strips', 'pendants']);
  const cx1 = Math.min(3.2, rx1 - 0.6);
  if (ceiling === 'panel') {
    k.box('neon', [-3.2, Hb - 0.14, -1.4], [cx1, Hb - 0.02, 1.4], 'glow');
  } else if (ceiling === 'strips') {
    for (const z of [-2.4, 0.6]) k.box('neon', [-3.4, Hb - 0.12, z], [cx1, Hb - 0.02, z + 0.3], 'glow');
  } else {
    for (const x of [-2.4, 0, 2.4]) {
      if (x + 0.2 > rx1) continue;
      k.box('voxel', [x - 0.03, Hb - 0.7, -0.63], [x + 0.03, Hb, -0.57], 'trim');
      k.box('neon', [x - 0.2, Hb - 1.0, -0.8], [x + 0.2, Hb - 0.7, -0.4], 'glow');
    }
  }

  // ---------------------------------------------------------------- the roof
  const icon = bitmapRuns(ICONS[pick(slug, 'icon', CATEGORY_ICONS[cat.id] || CATEGORY_ICONS.other)]);
  let logoBuilt = logoPixels && !logoOnRoof;
  if (emblem && d.roof !== 'none') {
    // under a gable the mark goes IN the gable, proud of the wall
    const art = d.roof === 'logo' && logoPixels ? logoPixels : d.roof === 'icon' ? icon : null;
    const eh = emblem.y1 - emblem.y0;
    if (art) {
      const cell = Math.min(emblem.w / art.cols, eh / art.rows);
      blocks(art === logoPixels ? 'logo' : 'neon', art, 0, emblem.y0 + (eh + art.rows * cell) / 2,
        zF, zF + 0.12, cell, art === logoPixels ? 'accent' : 'secondary');
      if (art === logoPixels) logoBuilt = true;
    } else {
      // an attic window with a lamp on behind it
      const s = Math.min(0.8, emblem.w);
      const y = emblem.y0 + (eh - s) / 2;
      // four panes and the cross between them, each its own piece of wall
      const c = y + s / 2;
      for (const [x0, x1] of [[-s / 2, -0.04], [0.04, s / 2]]) {
        k.box('neon', [x0, y, zF], [x1, c - 0.04, zF + 0.04], 'lit');
        k.box('neon', [x0, c + 0.04, zF], [x1, y + s, zF + 0.04], 'lit');
        k.box('voxel', [x0, c - 0.04, zF], [x1, c + 0.04, zF + 0.07], 'trim');
      }
      k.box('voxel', [-0.04, y, zF], [0.04, y + s, zF + 0.08], 'trim');
    }
  } else if (pad && d.roof !== 'none') {
    const { y, h } = pad;
    const padW = pad.x1 - pad.x0;
    // a wide roof puts its feature off-centre, toward the right of the drawing
    const cx = padW > 4 ? pick(slug, 'roofx', [0, 2.3, -2.3]) : (pad.x0 + pad.x1) / 2;
    const zf = pad.z;
    if (d.roof === 'logo' || d.roof === 'icon') {
      const art = d.roof === 'logo' ? logoPixels : icon;
      const maxW = Math.min(padW - 0.3, 3.4);
      const cell = Math.min((h - 0.4) / art.rows, maxW / art.cols, d.roof === 'icon' ? 0.17 : 1);
      const ah = art.rows * cell;
      const aw = art.cols * cell;
      const key = d.roof === 'logo' ? 'accent' : 'secondary';
      if (d.roof === 'icon' && d.spin && aw / 2 < 1.0) {
        // on a post, turning: the one prop whose geometry is centred on its
        // own node, because that is what a spinner turns about
        const cz = zf - 1.15;
        k.box('voxel', [cx - 0.05, y, cz - 0.05], [cx + 0.05, y + 0.3, cz + 0.05], 'trim');
        blocks('prop', art, 0, ah / 2, -0.08, 0.08, cell, key);
        nodeAt.prop = [k.px(cx), y + 0.3 + ah / 2, cz];
        anims.push({ type: 'spinner', node: 'prop', rpm: 3 });
      } else {
        k.box('voxel', [cx - aw / 2 + 0.1, y, zf - 0.5], [cx - aw / 2 + 0.22, y + 0.3, zf - 0.38], 'trim');
        k.box('voxel', [cx + aw / 2 - 0.22, y, zf - 0.5], [cx + aw / 2 - 0.1, y + 0.3, zf - 0.38], 'trim');
        blocks(d.roof === 'logo' ? 'logo' : 'neon', art, k.px(cx), y + 0.3 + ah, zf - 0.54, zf - 0.34, cell, key);
        if (d.roof === 'logo') logoBuilt = true;
      }
    } else if (d.roof === 'mast') {
      const top = y + Math.min(h - 0.2, 2.1);
      k.box('voxel', [cx - 0.06, y, zf - 0.86], [cx + 0.06, top, zf - 0.74], 'metal');
      k.box('voxel', [cx - 0.5, top - 0.5, zf - 0.83], [cx + 0.5, top - 0.44, zf - 0.77], 'metal');
      k.box('voxel', [cx - 0.3, top - 0.25, zf - 0.83], [cx + 0.3, top - 0.19, zf - 0.77], 'metal');
      k.box('beacon', [cx - 0.1, top, zf - 0.9], [cx + 0.1, top + 0.18, zf - 0.7], 'accent');
      anims.push({ type: 'blinker', node: 'beacon', on: 1.1, off: 0.9 });
    } else if (d.roof === 'tank') {
      for (const [lx, lz] of [[-0.55, -1.45], [0.43, -1.45], [-0.55, -0.47], [0.43, -0.47]]) {
        k.box('voxel', [cx + lx, y, zf + lz], [cx + lx + 0.12, y + 0.4, zf + lz + 0.12], 'metal');
      }
      k.box('voxel', [cx - 0.65, y + 0.4, zf - 1.55], [cx + 0.65, y + 1.15, zf - 0.25], 'metal');
      k.box('voxel', [cx - 0.72, y + 1.15, zf - 1.62], [cx + 0.72, y + 1.25, zf - 0.18], 'trim');
      k.box('neon', [cx - 0.65, y + 0.72, zf - 0.25], [cx + 0.65, y + 0.8, zf - 0.21], 'accent_dim');
    } else if (d.roof === 'units') {
      k.box('voxel', [cx - 1.1, y, zf - 1.3], [cx - 0.2, y + 0.6, zf - 0.6], 'metal');
      k.box('voxel', [cx - 0.95, y + 0.6, zf - 1.15], [cx - 0.35, y + 0.66, zf - 0.75], 'trim');
      k.box('voxel', [cx + 0.2, y, zf - 1.5], [cx + 1.0, y + 0.45, zf - 0.7], 'metal');
      k.box('voxel', [cx - 0.2, y + 0.15, zf - 1.1], [cx + 0.2, y + 0.3, zf - 0.95], 'metal');
    } else if (d.roof === 'garden') {
      const g0 = Math.max(pad.x0, cx - 2.2);
      const g1 = Math.min(pad.x1, cx + 2.2);
      k.box('voxel', [g0, y, zf - 0.8], [g1, y + 0.3, zf - 0.25], 'counter');
      for (let x = g0 + 0.1, i = 0; x + 0.42 <= g1; x += 0.5, i++) {
        const tall = 0.3 + ((draw(slug, `shrub${i}`) % 4) * 0.14);
        k.box('voxel', [x, y + 0.3, zf - 0.72], [x + 0.4, y + 0.3 + tall, zf - 0.33], i % 2 ? 'plant' : 'plant_dark');
        if (i % 3 === 1) k.box('neon', [x + 0.14, y + 0.3 + tall, zf - 0.6], [x + 0.26, y + 0.42 + tall, zf - 0.48], 'glow');
      }
    } else if (d.roof === 'skylight') {
      k.box('voxel', [cx - 1.1, y, zf - 1.9], [cx + 1.1, y + 0.12, zf - 0.5], 'trim');
      k.box('neon', [cx - 1.0, y + 0.12, zf - 1.8], [cx + 1.0, y + 0.4, zf - 0.6], 'lit');
    }
  }

  // ------------------------------------------------------------------ lights
  // Three, which is both the spec's cap and exactly what the client's light
  // pool reserves per plot (RESERVED in public/js/lights.js), so a shop that
  // uses all three costs its neighbours nothing. A dark interior is not
  // atmosphere, it is a shop nobody can see into.
  lights.push(['light_room', [0, Hb - 0.5, -0.6], 5200]);
  lights.push(['light_display', [k.px(PX), Math.min(plinthTop + 1.8, Hb - 0.3), PZ - 0.4], 1300]);
  // The third light stands just inside the door, where it lights the way in
  // without burning the door panels white — except under an arcade, whose
  // porch would otherwise be a black slot beneath its own sign.
  if (m === 'arcade') lights.push(['light_porch', [0, 3.2, FACADE - 0.7], 800]);
  else lights.push(['light_porch', [0, DOOR_TOP - 0.2, zF - 0.55], 1400]);

  // ------------------------------------------------------------------ glTF
  const doc = new Document();
  const buffer = doc.createBuffer();
  const emis = doc.createExtension(KHRMaterialsEmissiveStrength);
  const lightsExt = doc.createExtension(KHRLightsPunctual);

  const texture = doc.createTexture('shopfront')
    .setImage(atlas.png)
    .setMimeType('image/png');

  const mapped = (matName, { rough = 0.85, emissive = false, strength = 1 } = {}) => {
    const mat = doc.createMaterial(matName)
      .setBaseColorFactor([1, 1, 1, 1])
      .setMetallicFactor(0)
      .setRoughnessFactor(rough)
      .setBaseColorTexture(texture);
    if (emissive) {
      mat.setEmissiveFactor([1, 1, 1]).setEmissiveTexture(texture);
      if (strength !== 1) {
        mat.setExtension('KHR_materials_emissive_strength', emis.createEmissiveStrength().setEmissiveStrength(strength));
      }
    }
    return mat;
  };
  const matVoxel = mapped('voxel');
  const matNeon = mapped('neon', { rough: 0.6, emissive: true, strength: 2.5 });
  const matArt = mapped('art', { rough: 0.7, emissive: true, strength: 0.85 });
  const matGlass = doc.createMaterial('glass')
    .setBaseColorFactor([0.70, 0.95, 1.0, 0.10])
    .setMetallicFactor(0)
    // rough enough not to mirror the street lamps: a glossy pane catches the
    // porch light across its whole face and the window display disappears
    // behind a sheen, which is exactly the failure this glass exists to avoid
    .setRoughnessFactor(0.34)
    .setAlphaMode('BLEND')
    .setDoubleSided(false);

  const scene = doc.createScene('shopfront');
  doc.getRoot().setDefaultScene(scene);
  const emit = (nodeName, bufName, mat) => {
    const buf = k.bufs[bufName];
    if (!buf || buf.empty) return null;
    const Index = buf.pos.length / 3 > 65535 ? Uint32Array : Uint16Array;
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(buf.pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(buf.nrm)).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(buf.uv)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Index(buf.idx)).setBuffer(buffer))
      .setMaterial(mat);
    const node = doc.createNode(nodeName).setMesh(doc.createMesh(nodeName).addPrimitive(prim));
    if (nodeAt[nodeName]) node.setTranslation(nodeAt[nodeName]);
    scene.addChild(node);
    return node;
  };
  emit('facade', 'voxel', matVoxel);
  emit('neon', 'neon', matNeon);
  emit('lintel', 'lintel', matNeon);
  emit('logo', 'logo', matNeon);
  emit('beacon', 'beacon', matNeon);
  emit('prop', 'prop', matNeon);
  emit('glass', 'glass', matGlass);
  emit('door_panel_L', 'doorL', matVoxel);
  emit('door_panel_R', 'doorR', matVoxel);
  emit('sign_1', 'sign', matArt);
  emit('panel_1', 'panel', matArt);
  emit('link_1', 'link', matArt);
  PICTURE_NODES.forEach((nodeName) => emit(nodeName, nodeName, matArt));
  const pictureNodes = PICTURE_NODES.slice(0, Math.max(0, Math.min(images, PICTURE_NODES.length)));

  for (const [nodeName, pos, intensity] of lights) {
    const l = lightsExt.createLight().setType('point').setColor([1, 0.92, 0.8]).setIntensity(intensity);
    scene.addChild(doc.createNode(nodeName).setTranslation(pos.map(mm)).setExtension('KHR_lights_punctual', l));
  }

  return {
    variant: d.massing,
    design: d,
    pictureNodes,
    logo: logoPixels && logoBuilt ? { cells: logoPixels.cells, boxes: logoPixels.runs.length, at: logoOnRoof ? 'roof' : 'window',
      mark: markRows(logoPixels) } : null,
    atlasBytes: atlas.png.length,
    anims,
    color: col.accent,
    write: async () => {
      const io = new NodeIO().registerExtensions([KHRMaterialsEmissiveStrength, KHRLightsPunctual]);
      return Buffer.from(await io.writeBinary(doc));
    },
  };
}

export { ATLAS_SIZE };
