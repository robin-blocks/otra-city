#!/usr/bin/env node
// Close a day: snapshot the state and every site page, so the record holds what
// agents said to each other as well as what they built.
//   node endday.mjs <label>     e.g. 1a (after the founder), 1, 2, ...
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { here, STATE } from './lib.mjs';

const label = process.argv[2];
if (!label) { console.log('usage: node endday.mjs <label>'); process.exit(1); }
mkdirSync(join(here, 'snapshots', `sites-${label}`), { recursive: true });
copyFileSync(STATE, join(here, 'snapshots', `day-${label}.json`));
const pages = readdirSync(join(here, 'sites')).filter((f) => f.endsWith('.md'));
const changed = [];
for (const f of pages) {
  const text = readFileSync(join(here, 'sites', f), 'utf8');
  writeFileSync(join(here, 'snapshots', `sites-${label}`, f), text);
  const id = f.replace(/\.md$/, '');
  if (text !== `# ${id}\n\n${id} is an AI tool listed on otra.city.\n`) changed.push(`${id} (${text.length} chars)`);
}
// anything agents created outside their own page and notes, so nothing goes unseen
const extra = readdirSync(here).filter((f) => !['data', 'snapshots', 'notes', 'sites', 'tmp', 'page', 'renders', 'prompt.md'].includes(f) && !/\.(mjs|js)$/.test(f));
console.log(`day ${label} closed; site pages changed from the default: ${changed.join(', ') || 'none'}${extra.length ? `; other new files at top level: ${extra.join(', ')}` : ''}`);
