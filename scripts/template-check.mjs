// Every shop the template can build, held to the validator every submission
// meets — `node scripts/template-check.mjs`.
//
// lib/template-shop.mjs draws a shopfront from independent choices seeded by
// the slug. A choice that only goes wrong in combination with another — a neon
// post standing in a planter, a fitting in the plinth's footprint — would
// reach the street as a listing whose own dry run fails for a reason its
// submitter cannot fix. So this walks the space: every massing with every
// window layout and neon scheme, each crossed with the options that move
// geometry (setback, mirror, picture, sign position, roof, interior), with and
// without pictures and a logo. Each build must pass the same four checks the
// submit endpoint runs: budgets and envelope, the door's walkability, no
// coincident same-facing faces, full UVs on media nodes.
//
// It also draws 400 slugs with nothing pinned and reports how the choices
// fall, because a generator that passes every check and still hands half the
// street the same massing has not done its job.
import {
  buildTemplate, pickDesign, MASSINGS, WINDOWS, NEONS, SCHEMES, INTERIORS, SIGN_STYLES,
} from '../lib/template-shop.mjs';
import { validateGlb, probeWalkability, probeSurfaces, validateIdentity } from '../lib/validate-plot.mjs';
import { encodePNG } from '../lib/pixel-canvas.mjs';

const quick = process.argv.includes('--quick');
let built = 0;
const failures = [];

// a logo the voxeliser can read: a ring with a bar through it, on transparency
function testLogo() {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - 31.5, y - 31.5);
      const ink = (r > 18 && r < 28) || (Math.abs(y - 31.5) < 4 && Math.abs(x - 31.5) < 30);
      if (ink) px.set([255, 255, 255, 255], (y * n + x) * 4);
    }
  }
  return encodePNG(n, n, px);
}
const LOGO = testLogo();

async function check(label, opts) {
  let t;
  try {
    t = buildTemplate({
      slug: 'template-check', category: 'agents', name: 'Template Check', tagline: 'every shop the city can build',
      builder: 'the check suite', url: 'https://example.com', ...opts,
    });
  } catch (e) {
    failures.push(`${label}: threw ${e.message}`);
    return null;
  }
  const glb = await t.write();
  built += 1;
  const plot = { anims: t.anims };
  const results = [
    await validateGlb(glb, { requireDoor: true }),
    await probeWalkability(glb, { door: true }),
    await probeSurfaces(glb, { plot }),
  ];
  const id = validateIdentity({
    slug: 'template-check', name: 'Template Check', tagline: '', url: 'https://example.com', type: 'shop',
    builder: 'x', anims: t.anims,
  });
  results.push({ checks: id.checks.filter((c) => c.name === 'anims') });
  for (const r of results) {
    for (const c of r.checks) if (!c.ok) failures.push(`${label}: ${c.name} — ${c.detail}`);
  }
  return t;
}

const label = (d) => Object.entries(d).map(([a, v]) => `${a}=${v}`).join(' ');

// --- 1. the cross product of the three axes that shape the facade ----------
for (const massing of MASSINGS) {
  for (const windows of WINDOWS) {
    for (const neon of NEONS) {
      const base = { massing, windows, neon };
      // every other axis gets each of its values at least once per facade, in
      // rotation rather than as a further product
      const n = quick ? 2 : 8;
      for (let i = 0; i < n; i++) {
        const design = {
          ...base,
          mirror: i % 2 === 1,
          setback: [0, 0.75][(i >> 1) % 2],
          scheme: SCHEMES[i % SCHEMES.length],
          interior: INTERIORS[i % INTERIORS.length],
          sign: SIGN_STYLES[i % SIGN_STYLES.length],
          pic: ['high', 'case'][(i >> 2) % 2],
          signAt: ['fascia', 'roof'][(i + (i >> 2)) % 2],
          height: [4.3, 4.6][(i >> 1) % 2],
          offset: i % 3 === 0,
          canopy: i % 2 === 0,
          spin: i % 4 === 0,
        };
        await check(label(design), { design, images: i % 3, logo: i % 4 === 3 ? LOGO : null });
      }
    }
  }
}

// --- 2. every roof on every massing that can carry it ----------------------
for (const massing of MASSINGS) {
  for (const roof of ['none', 'logo', 'icon', 'mast', 'tank', 'units', 'garden', 'skylight']) {
    for (const variant of [0, 1, 2, 3]) {
      const design = {
        massing, roof, mirror: variant % 2 === 1, spin: variant < 2, offset: variant < 2,
        height: variant % 2 ? 4.6 : 4.3, signAt: 'fascia', setback: variant === 3 ? 0.75 : 0,
      };
      for (const category of ['agents', 'code-assist', 'audio-generation']) {
        await check(`${label(design)} ${category}`, { design, category, logo: LOGO, images: 2, slug: `roof-${variant}-${category}` });
      }
    }
  }
}

// --- 3. nothing pinned: what four hundred listings actually get -------------
const tally = {};
const count = (axis, v) => { ((tally[axis] ??= {})[v] ??= 0); tally[axis][v] += 1; };
const N = quick ? 60 : 400;
const cats = ['image-generation', 'video-generation', 'agents', 'other', 'productivity', 'code-assist'];
for (let i = 0; i < N; i++) {
  const slug = `listing-${i}-${(i * 2654435761 >>> 0).toString(36)}`;
  const t = await check(`slug ${slug}`, {
    slug, category: cats[i % cats.length], images: i % 3, logo: i % 5 === 0 ? LOGO : null,
    color: i % 7 === 0 ? '#22d3ee' : null, primaryColor: i % 11 === 0 ? '#2d5064' : null,
  });
  if (!t) continue;
  for (const axis of ['massing', 'windows', 'neon', 'scheme', 'sign', 'interior', 'roof', 'setback', 'pic']) count(axis, t.design[axis]);
}

// determinism: the same inputs are the same bytes
{
  const a = await buildTemplate({ slug: 'same', category: 'agents', name: 'Same' }).write();
  const b = await buildTemplate({ slug: 'same', category: 'agents', name: 'Same' }).write();
  if (!a.equals(b)) failures.push('determinism: two builds of the same inputs differ');
}
// neighbours: a massing next door is never repeated
for (let i = 0; i < 200; i++) {
  const slug = `n-${i}`;
  const free = pickDesign(slug).massing;
  const d = pickDesign(slug, { avoid: { massing: [free] } });
  if (d.massing === free) failures.push(`avoid: ${slug} repeated the massing it was told to avoid`);
}

console.log(`template-check: ${built} shops built`);
for (const [axis, values] of Object.entries(tally)) {
  console.log(`  ${axis.padEnd(9)} ${Object.entries(values).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${Math.round((n / N) * 100)}%`).join(', ')}`);
}
const massings = Object.values(tally.massing || {});
if (massings.length < MASSINGS.length) failures.push(`spread: only ${massings.length} of ${MASSINGS.length} massings were ever drawn`);
if (Math.max(...massings) / N > 0.3) failures.push(`spread: one massing took ${Math.round((Math.max(...massings) / N) * 100)}% of the street`);

if (failures.length) {
  const seen = new Map();
  for (const f of failures) {
    const what = f.replace(/^[^:]*: /, '').replace(/[\d.]+ m²/g, 'N m²').replace(/\d+ coincident/, 'N coincident');
    if (!seen.has(what)) seen.set(what, []);
    seen.get(what).push(f);
  }
  console.error(`\ntemplate-check: ${failures.length} FAILURES in ${seen.size} kinds`);
  for (const [what, list] of [...seen].slice(0, 25)) console.error(`  x${list.length}  ${what}\n        e.g. ${list[0].slice(0, 260)}`);
  process.exit(1);
}
console.log('template-check: every shop passes the validator');
