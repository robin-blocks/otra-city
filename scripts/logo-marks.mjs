// Logo marks: give every template shop built from a logo its mark as rows of
// # and . in plot.json (`template.mark`), for its logo block in the city
// (js/logo-blocks.js; docs/agent-presence/design.md, "Logo blocks").
//
// A shop built since logo blocks came in has its mark from the build itself
// (api/submit.mjs, scripts/rebuild-shopfronts.mjs). A shop built before it
// has only its logo's url: this fetches the logo again, as a rebuild would,
// and turns it into the same grid the shop's glb was built from. Nothing
// else in plot.json changes, and the glb is not touched. A logo that can no
// longer be read leaves the shop as it is: its block then wears its letters,
// as a shop with no logo does.
//
//   node scripts/logo-marks.mjs            # shops with a logo and no mark
//   node scripts/logo-marks.mjs --all      # every shop with a logo, again
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchAsset } from '../lib/fetch-asset.mjs';
import { imageKind } from '../lib/site-meta.mjs';
import { voxeliseLogo, markRows } from '../lib/logo-voxels.mjs';

const HERE = new URL('..', import.meta.url).pathname;
const PLOTS = join(HERE, 'public', 'plots');
const LOGO_MAX = 2 << 20;   // as scripts/rebuild-shopfronts.mjs
const all = process.argv.includes('--all');

let marked = 0;
let left = 0;
for (const slug of readdirSync(PLOTS).sort()) {
  const file = join(PLOTS, slug, 'plot.json');
  if (!existsSync(file)) continue;
  const plot = JSON.parse(readFileSync(file, 'utf8'));
  const t = plot.template;
  if (plot.type !== 'shop' || !t || t.logo !== 'voxel' || !t.logo_url) continue;
  if (t.mark && !all) continue;
  let rows = null;
  try {
    const buf = await fetchAsset(t.logo_url, { maxBytes: LOGO_MAX, label: 'logo' });
    const px = imageKind(buf) === 'png' ? voxeliseLogo(buf) : null;
    rows = px ? markRows(px) : null;
  } catch (e) {
    console.log(`  ${slug}: logo not read (${e.message})`);
  }
  if (!rows) { left += 1; console.log(`  ${slug}: no mark: its block wears its letters`); continue; }
  plot.template = { ...t, mark: rows };
  writeFileSync(file, `${JSON.stringify(plot, null, 2)}\n`);
  marked += 1;
  console.log(`  ${slug}: ${rows[0].length} x ${rows.length} mark`);
}
console.log(`logo marks: ${marked} written, ${left} left with letters`);
