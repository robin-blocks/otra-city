#!/usr/bin/env node
// Render a snapshot to PNGs I can look at: node render.mjs snapshots/day-3.json out/day-3
//   writes <out>-right.png, <out>-left.png and <out>-sites.png
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { here } from './lib.mjs';

const require = createRequire(import.meta.url); // resolves sharp from the repo's node_modules
const sharp = require('sharp');
const { isoSvg } = require(join(here, 'iso.js'));

export const SITE_COLOURS = {
  patchbay: '#ff7a3d', tidepool: '#4dabf7', quillcraft: '#cc5de8', ferrous: '#51cf66', 'lumen-desk': '#fcc419',
  kestrel: '#20c997', saltbox: '#f8f9fa', cobble: '#a9746e', semaphore: '#ff6b6b', driftwood: '#f06595',
};

const [snap, out] = process.argv.slice(2);
const s = JSON.parse(readFileSync(snap, 'utf8'));
const blocks = Object.entries(s.blocks).map(([k, b]) => [...k.split(',').map(Number), b.c, b.site]);
mkdirSync(dirname(out), { recursive: true });
const label = `day ${s.day} · ${blocks.length} blocks`;
for (const [name, opts] of [['right', {}], ['left', { flip: true }], ['sites', { bySite: true, siteColours: SITE_COLOURS }]]) {
  const svg = isoSvg(blocks, { ...opts, label: `${label} · ${name === 'sites' ? 'coloured by site' : `from the street's ${name}`}` });
  await sharp(Buffer.from(svg)).png().toFile(`${out}-${name}.png`);
}
console.log(`wrote ${out}-{right,left,sites}.png (${blocks.length} blocks)`);
