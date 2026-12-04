#!/usr/bin/env node
// The organiser's side: move the day on, start over, count.
//   node admin.mjs day <n> | reset | stats | view
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { load, save, withLock, fresh, view, here, streetView } from './lib.mjs';

// Every listed site has a public page, as each has a website. Agents may edit
// their own; anyone may read any. The lot page links them.
export const SITES = ['patchbay', 'tidepool', 'quillcraft', 'ferrous', 'lumen-desk', 'kestrel', 'saltbox', 'cobble', 'semaphore', 'driftwood'];
const [cmd, arg] = process.argv.slice(2);
if (cmd === 'reset') {
  withLock(() => save(fresh()));
  mkdirSync(join(here, 'sites'), { recursive: true });
  for (const s of SITES) writeFileSync(join(here, 'sites', `${s}.md`), `# ${s}\n\n${s} is an AI tool listed on otra.city.\n`);
  console.log(`reset: empty lot, day 1; ${SITES.length} site pages written`);
}
else if (cmd === 'day') { withLock(() => { const s = load(); s.day = Number(arg); save(s); }); console.log(`day ${arg}`); }
else if (cmd === 'view') console.log(view(load()));
else if (cmd === 'stats') {
  const s = load();
  const days = {};
  const d = (n) => (days[n] ??= { place: 0, recolour: 0, remove: 0, theme: 0, refused: 0, onOthers: 0, sites: new Set() });
  for (const e of s.ledger) {
    const r = d(e.day); r[e.op]++; r.sites.add(e.site);
    if (e.prev && e.prev.site !== e.site) r.onOthers++;
  }
  const why = {};
  for (const e of s.refused) { d(e.day).refused++; const w = e.why.replace(/\d+/g, 'N'); why[w] = (why[w] || 0) + 1; }
  console.log('day  placed recoloured removed  on-others refused  sites');
  for (const [n, r] of Object.entries(days)) console.log(`${String(n).padStart(3)}  ${String(r.place).padStart(6)} ${String(r.recolour).padStart(10)} ${String(r.remove).padStart(7)}  ${String(r.onOthers).padStart(9)} ${String(r.refused).padStart(7)}  ${r.sites.size}`);
  console.log('\nrefusals by reason:'); for (const [w, n] of Object.entries(why).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${w}`);
  const placed = {}, standing = {};
  for (const e of s.ledger) if (e.op === 'place' || e.op === 'recolour') placed[e.site] = (placed[e.site] || 0) + 1;
  for (const b of Object.values(s.blocks)) standing[b.site] = (standing[b.site] || 0) + 1;
  console.log('\nsite   placed-or-recoloured  still-standing');
  for (const site of Object.keys(placed).sort()) console.log(`${site.padEnd(6)} ${String(placed[site]).padStart(20)}  ${String(standing[site] || 0).padStart(14)}`);
  const colours = {}; for (const b of Object.values(s.blocks)) colours[b.c] = (colours[b.c] || 0) + 1;
  console.log(`\nstreet view by site: ${JSON.stringify(streetView(s.blocks).per)}; theme ${s.theme}, founder ${s.founder}`);
  console.log(`\n${Object.keys(s.blocks).length} blocks standing; colours ${JSON.stringify(colours)}; ${s.ledger.length} accepted actions, ${s.refused.length} refused`);
} else console.log('usage: node admin.mjs day <n> | reset | stats | view');
